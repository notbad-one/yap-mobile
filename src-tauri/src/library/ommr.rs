use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use reqwest::{Client, StatusCode, Url};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::{
    cover,
    external_tools::ommr::{normalize_url, Configuration, LocalServer, MetadataSource, Mode},
};
use tokio::{
    sync::Mutex,
    time::{sleep_until, Instant},
};

use super::{connect, queries, LibraryResult, Tags};

mod providers;
use providers::Sources;

const PAGE_SIZE: i64 = 48;
const REQUEST_INTERVAL: Duration = Duration::from_millis(1200);
static DEEZER_NEXT: Mutex<Option<Instant>> = Mutex::const_new(None);

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct EnrichTrackResult {
    pub updated: bool,
    pub wrote_file: bool,
    pub permission_denied: bool,
    pub write_error: Option<String>,
    pub search_error: Option<String>,
    pub searched_query: Option<String>,
    pub path: Option<String>,
}

#[derive(Default)]
pub(super) struct Worker {
    revision: AtomicU64,
    next_request: Mutex<Option<Instant>>,
}

impl Worker {
    pub(super) fn schedule(
        self: &Arc<Self>,
        app: AppHandle,
        database: PathBuf,
        writer: Arc<Mutex<()>>,
        config: Configuration,
        force: bool,
    ) {
        let revision = self.revision.fetch_add(1, Ordering::Relaxed) + 1;
        let enabled = config.primary != MetadataSource::Off;
        let _ = app.emit("library:release-progress", Option::<()>::None);
        let _ = app.emit("library:metadata-running", enabled);
        if !enabled {
            return;
        }
        let worker = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            let result = async {
                if worker.revision.load(Ordering::Relaxed) != revision {
                    return Ok(());
                }
                let resolver = Sources::configured(&app, config.clone()).await?;
                if resolver.order.is_empty() {
                    return Ok(());
                }
                {
                    let _writer = writer.lock().await;
                    if worker.revision.load(Ordering::Relaxed) != revision {
                        return Ok(());
                    }
                    connect(&database)?.execute("DELETE FROM metadata_log", [])?;
                }
                let _ = app.emit("library:metadata-log", ());
                let result = worker
                    .enrich(&app, &database, &writer, revision, &resolver, None, force)
                    .await;
                let current = || worker.revision.load(Ordering::Relaxed) == revision;
                {
                    let _writer = writer.lock().await;
                    if !current() {
                        return Ok(());
                    }
                    let mut db = connect(&database)?;
                    let tx = db.transaction()?;
                    super::versions::rebuild(&tx)?;
                    tx.execute("UPDATE catalog_state SET revision=revision+1", [])?;
                    tx.commit()?;
                }
                let _ = app.emit("library:metadata", ());
                let catalog =
                    super::catalog::warm_scan(&app, config, resolver.token, current).await;
                result.map(|_| ()).and(catalog)
            }
            .await;
            if worker.revision.load(Ordering::Relaxed) == revision {
                let _ = app.emit("library:release-progress", Option::<()>::None);
                let _ = app.emit("library:metadata-running", false);
                if let Err(error) = result {
                    eprintln!("Metadata search: {error}");
                    let _ = app.emit("library:metadata-error", ());
                }
            }
        });
    }

    pub(super) async fn enrich_track(
        &self,
        app: &AppHandle,
        database: &Path,
        writer: &Mutex<()>,
        config: Configuration,
        id: i64,
        force: bool,
    ) -> LibraryResult<EnrichTrackResult> {
        if config.primary == MetadataSource::Off {
            return Ok(EnrichTrackResult::default());
        }
        let resolver = Sources::configured(app, config).await?;
        if resolver.order.is_empty() {
            return Ok(EnrichTrackResult::default());
        }
        let revision = self.revision.load(Ordering::Relaxed);
        let outcome = self
            .enrich(app, database, writer, revision, &resolver, Some(id), force)
            .await?;
        if outcome.updated {
            let _ = app.emit("library:metadata", ());
        }
        Ok(outcome)
    }

    async fn enrich(
        &self,
        app: &AppHandle,
        database: &Path,
        writer: &Mutex<()>,
        revision: u64,
        resolver: &Sources,
        download: Option<i64>,
        force: bool,
    ) -> LibraryResult<EnrichTrackResult> {
        let current = || download.is_some() || self.revision.load(Ordering::Relaxed) == revision;
        let mut cursor = 0;
        let mut consecutive_errors = 0;
        let mut last_update = Instant::now();
        let mut changed = Vec::new();
        let mut statuses = Vec::new();
        let mut outcome = EnrichTrackResult::default();
        let mut permission_notified = false;
        while current() {
            let rows = read_page(database, cursor, download)?;
            if rows.is_empty() {
                break;
            }
            for (id, path, original, source_video_id, downloaded_cover) in rows {
                cursor = id;
                if !current() {
                    return Ok(outcome);
                }
                if outcome.path.is_none() && download.is_some() {
                    outcome.path = Some(path.clone());
                }
                let mut tags: Tags = serde_json::from_str(&original)?;
                let mut artwork = tags.cover_url.clone();
                let track_path = Path::new(&path);
                let mut attempts = Vec::new();
                let status = if !track_path.is_file() {
                    "unavailable"
                } else if !force
                    && !tags.missing_catalog_fields()
                    && (tags.cover_url.is_some()
                        || downloaded_cover
                        || cover::extract_cover(track_path).is_some())
                {
                    "unchanged"
                } else {
                    let input = Lookup::new(&tags, track_path, source_video_id.as_deref());
                    if download.is_some() && outcome.searched_query.is_none() {
                        let query = if input.artist.is_empty() {
                            input.title.clone()
                        } else if input.title.is_empty() {
                            input.artist.clone()
                        } else {
                            format!("{} — {}", input.artist, input.title)
                        };
                        if !query.is_empty() {
                            outcome.searched_query = Some(query);
                        }
                    }
                    if input.reference.is_none()
                        && (input.title.is_empty()
                            || [&input.title, &input.artist, &input.album]
                                .iter()
                                .any(|field| {
                                    field.len() > 1024 || field.contains(char::is_control)
                                }))
                    {
                        "missing"
                    } else {
                        let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs() as i64;
                        let mut found = false;
                        let mut date_origin = if tags
                            .release_date
                            .as_deref()
                            .and_then(release_date)
                            .is_some()
                        {
                            DateOrigin::Local
                        } else {
                            DateOrigin::Track
                        };
                        let mut last_error = None;
                        for &source in &resolver.order {
                            if !current() {
                                return Ok(outcome);
                            }
                            if !resolver.enabled(app, source) || !resolver.supports(source, &input)
                            {
                                continue;
                            }
                            let key = resolver.cache_key(source, &input)?;
                            let mut next = match source {
                                MetadataSource::Deezer => DEEZER_NEXT.lock().await,
                                MetadataSource::Itunes => super::catalog::ITUNES_NEXT.lock().await,
                                MetadataSource::MusicBrainz => {
                                    super::catalog::BRAINZ_NEXT.lock().await
                                }
                                _ => self.next_request.lock().await,
                            };
                            if !current() {
                                return Ok(outcome);
                            }
                            let cache = cached(&connect(database)?, &key, now, download.is_some() || force)?;
                            let used_cache = cache.is_some();
                            let result = if let Some(track) = cache {
                                Ok(track)
                            } else {
                                if download.is_none() {
                                    let _writer = writer.lock().await;
                                    if !current() {
                                        return Ok(outcome);
                                    }
                                    let pending = attempts
                                        .iter()
                                        .cloned()
                                        .chain([Attempt::new(
                                            source,
                                            "searching",
                                            false,
                                            Vec::new(),
                                        )])
                                        .collect::<Vec<_>>();
                                    write_log(&connect(database)?, id, "searching", &pending)?;
                                    let _ = app.emit("library:metadata-log", ());
                                }
                                let result = resolver
                                    .resolve(app, source, &input, &mut next, &current)
                                    .await;
                                if !current() {
                                    return Ok(outcome);
                                }
                                if !resolver.enabled(app, source) {
                                    attempts.push(Attempt::new(
                                        source,
                                        "cancelled",
                                        false,
                                        Vec::new(),
                                    ));
                                    continue;
                                }
                                if let Ok(track) = &result {
                                    let _writer = writer.lock().await;
                                    if !current() {
                                        return Ok(outcome);
                                    }
                                    connect(database)?.execute(
                                        "INSERT OR REPLACE INTO resolver_cache VALUES (?1, ?2, ?3)",
                                        params![key, now, serde_json::to_string(&track)?],
                                    )?;
                                }
                                result
                            };
                            drop(next);
                            match result {
                                Ok(Some(track)) => {
                                    if found
                                        && (!providers::artists_agree(&track, &tags.artists)
                                            || !providers::titles_agree(&track, &tags.name))
                                    {
                                        attempts.push(Attempt::new(
                                            source,
                                            "mismatch",
                                            used_cache,
                                            track.catalogs.clone(),
                                        ));
                                        continue;
                                    }
                                    attempts.push(Attempt::new(
                                        source,
                                        "found",
                                        used_cache,
                                        track.catalogs.clone(),
                                    ));
                                    let no_real_artists =
                                        tags.artists.iter().all(|a| is_placeholder_artist(a));
                                    let overwrite_identity = !found
                                        && (source_video_id.is_some()
                                            || tags.fallback_title
                                            || no_real_artists);
                                    found = true;
                                    let replace_name = overwrite_identity
                                        || split_title_artist(strip_lookup_noise(&tags.name))
                                            .is_some_and(|(p, _)| {
                                                no_real_artists
                                                    || expand_artist_credits(p).iter().any(|c| {
                                                        tags.artists
                                                            .iter()
                                                            .any(|a| a.eq_ignore_ascii_case(c))
                                                    })
                                            });
                                    track.apply_with_options(
                                        &mut tags,
                                        &mut date_origin,
                                        overwrite_identity,
                                        replace_name,
                                    );
                                    if download.is_some()
                                        && tags.album.is_some()
                                        && !tags.artists.is_empty()
                                        && tags.release_date.is_some()
                                        && tags.cover_url.is_some()
                                    {
                                        break;
                                    }
                                }
                                Ok(None) => attempts.push(Attempt::new(
                                    source,
                                    "missing",
                                    used_cache,
                                    Vec::new(),
                                )),
                                Err(error)
                                    if error.downcast_ref::<reqwest::Error>().is_some_and(
                                        |error| {
                                            matches!(
                                                error.status(),
                                                Some(
                                                    StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND
                                                )
                                            )
                                        },
                                    ) =>
                                {
                                    attempts.push(Attempt::new(
                                        source,
                                        "missing",
                                        false,
                                        Vec::new(),
                                    ))
                                }
                                Err(error) => {
                                    attempts.push(Attempt::new(source, "error", false, Vec::new()));
                                    last_error = Some(error);
                                }
                            }
                        }
                        if found {
                            consecutive_errors = 0;
                            super::edits::apply(&connect(database)?, &path, &mut tags)?;
                            artwork.clone_from(&tags.cover_url);
                            let metadata = serde_json::to_string(&tags)?;
                            let needs_file_cover = force
                                && tags.cover_url.is_some()
                                && cover::extract_cover(track_path).is_none();
                            if metadata != original || download.is_some() || needs_file_cover {
                                changed.push((
                                    id,
                                    path,
                                    original,
                                    metadata,
                                    tags,
                                    true,
                                ));
                                "updated"
                            } else {
                                "unchanged"
                            }
                        } else if let Some(error) = last_error {
                            consecutive_errors += 1;
                            eprintln!("Metadata track {id}: {error}");
                            if download.is_some() {
                                outcome.search_error = Some(error.to_string());
                            }
                            "error"
                        } else {
                            consecutive_errors = 0;
                            "missing"
                        }
                    }
                };
                if status != "unavailable" && current() {
                    if let Some(url) = artwork.as_deref() {
                        super::catalog::cache_artwork(database, url).await;
                    }
                }
                statuses.push((id, status, attempts));
                if statuses.len() >= PAGE_SIZE as usize
                    || last_update.elapsed() >= Duration::from_secs(5)
                    || consecutive_errors >= 3
                {
                    let batch = publish(
                        app,
                        database,
                        writer,
                        &current,
                        std::mem::take(&mut changed),
                        std::mem::take(&mut statuses),
                        download.is_some(),
                    )
                    .await?;
                    outcome.updated |= batch.updated;
                    outcome.wrote_file |= batch.wrote_file;
                    outcome.permission_denied |= batch.permission_denied;
                    if batch.write_error.is_some() {
                        outcome.write_error = batch.write_error;
                    }
                    if download.is_none() && outcome.permission_denied && !permission_notified {
                        permission_notified = true;
                        let _ = app.emit("library:metadata-permission-denied", ());
                    }
                    last_update = Instant::now();
                }
                if consecutive_errors >= 3 {
                    return Err("Metadata search failed on three consecutive tracks".into());
                }
            }
            if download.is_some() {
                break;
            }
        }
        let batch = publish(
            app,
            database,
            writer,
            &current,
            changed,
            statuses,
            download.is_some(),
        )
        .await?;
        outcome.updated |= batch.updated;
        outcome.wrote_file |= batch.wrote_file;
        outcome.permission_denied |= batch.permission_denied;
        if batch.write_error.is_some() {
            outcome.write_error = batch.write_error;
        }
        if download.is_none() && outcome.permission_denied && !permission_notified {
            let _ = app.emit("library:metadata-permission-denied", ());
        }
        Ok(outcome)
    }
}

async fn configured_resolver(
    app: &AppHandle,
    config: Configuration,
) -> LibraryResult<Option<Resolver>> {
    let (url, local) = match config.mode {
        Mode::Off => return Ok(None),
        Mode::Remote => (
            normalize_url(config.url.as_deref().unwrap_or_default())?,
            false,
        ),
        Mode::Local => {
            let Some(url) = app.state::<LocalServer>().endpoint(app).await? else {
                return Ok(None);
            };
            (url, true)
        }
    };
    Ok(Some(Resolver::new(&url, local, config.sources()?)?))
}

type CatalogRow = (i64, String, String, Option<String>, bool);
type ResolvedRow = (i64, String, String, String, Tags, bool);

fn read_page(
    database: &Path,
    cursor: i64,
    download: Option<i64>,
) -> LibraryResult<Vec<CatalogRow>> {
    let db = connect(database)?;
    let mut statement = db.prepare(
        "SELECT t.id, t.path, t.metadata, y.video_id, y.cover IS NOT NULL FROM track t
         LEFT JOIN external_download y ON y.track_id=t.id
         WHERE t.id>?1 AND EXISTS (SELECT 1 FROM source WHERE track_id=t.id)
           AND (?3 IS NULL OR t.id=?3)
         ORDER BY t.id LIMIT ?2",
    )?;
    let rows = statement.query_map(params![cursor, PAGE_SIZE, download], |row| {
        Ok((
            row.get(0)?,
            row.get(1)?,
            row.get(2)?,
            row.get(3)?,
            row.get(4)?,
        ))
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn cached(
    db: &Connection,
    key: &str,
    now: i64,
    ignore_null: bool,
) -> LibraryResult<Option<Option<Track>>> {
    let response: Option<String> = db
        .query_row(
            "SELECT response FROM resolver_cache WHERE query=?1
         AND (?3 = 0 OR response <> 'null')
         AND checked >= ?2 - CASE WHEN response='null' THEN 86400 ELSE 2592000 END",
            params![key, now, i64::from(ignore_null)],
            |row| row.get(0),
        )
        .optional()?;
    Ok(response.and_then(|value| serde_json::from_str(&value).ok()))
}

async fn publish(
    app: &AppHandle,
    database: &Path,
    writer: &Mutex<()>,
    current: &(impl Fn() -> bool + Sync),
    rows: Vec<ResolvedRow>,
    statuses: Vec<(i64, &'static str, Vec<Attempt>)>,
    rebuild_versions: bool,
) -> LibraryResult<EnrichTrackResult> {
    if rows.is_empty() && statuses.is_empty() {
        return Ok(EnrichTrackResult::default());
    }
    let _writer = writer.lock().await;
    if !current() {
        return Ok(EnrichTrackResult::default());
    }
    let mut db = connect(database)?;
    let mut file_stamps = std::collections::HashMap::new();
    let mut outcome = EnrichTrackResult {
        updated: !rows.is_empty(),
        ..EnrichTrackResult::default()
    };
    if rebuild_versions || rows.iter().any(|(_, _, _, _, _, write_row)| *write_row) {
        for (id, path, _, _, tags, write_row) in &rows {
            if !rebuild_versions && !*write_row {
                continue;
            }
            if outcome.path.is_none() {
                outcome.path = Some(path.clone());
            }
            let resolved_cover = tags.cover_url.as_deref().and_then(|url| {
                db.query_row(
                    "SELECT bytes FROM resolver_artwork WHERE url=?1",
                    [url],
                    |row| row.get::<_, Vec<u8>>(0),
                )
                .optional()
                .ok()
                .flatten()
            });
            let cover_bytes = resolved_cover.clone().or_else(|| {
                db.query_row(
                    "SELECT cover FROM external_download WHERE track_id=?1",
                    [*id],
                    |row| row.get::<_, Option<Vec<u8>>>(0),
                )
                .optional()
                .ok()
                .flatten()
                .flatten()
            });
            match super::write_tags_and_stat(
                Path::new(path),
                tags,
                cover_bytes.as_deref(),
                resolved_cover.is_some(),
            ) {
                Ok(stat) => {
                    outcome.wrote_file = true;
                    file_stamps.insert(*id, stat);
                }
                Err(error) => {
                    if error.is_permission_denied() {
                        outcome.permission_denied = true;
                    }
                    outcome.write_error = Some(error.message().to_owned());
                }
            }
        }
    }
    let tx = db.transaction()?;
    for (id, status, attempts) in &statuses {
        write_log(&tx, *id, status, attempts)?;
    }
    let mut updated = false;
    let mut updated_paths = Vec::new();
    for (id, path, original, metadata, tags, _) in rows {
        let changed = if let Some((stamp, size)) = file_stamps.get(&id) {
            tx.execute(
                "UPDATE track SET metadata=?2, stamp=?4, size=?5 WHERE id=?1 AND metadata=?3
                 AND EXISTS (SELECT 1 FROM source WHERE track_id=track.id)",
                params![id, metadata, original, stamp, size],
            )? > 0
        } else {
            tx.execute(
                "UPDATE track SET metadata=?2 WHERE id=?1 AND metadata=?3
                 AND EXISTS (SELECT 1 FROM source WHERE track_id=track.id)",
                params![id, metadata, original],
            )? > 0
        };
        if changed {
            queries::index(&tx, id, &path, &tags)?;
            updated_paths.push(path);
            updated = true;
        }
    }
    if updated {
        if rebuild_versions {
            super::versions::rebuild(&tx)?;
        }
        tx.execute("UPDATE catalog_state SET revision=revision+1", [])?;
    }
    tx.commit()?;
    if updated {
        if let Ok(cache) = app.path().app_cache_dir() {
            let covers = cache.join("covers");
            for path in &updated_paths {
                cover::invalidate_path_cache(&covers, Path::new(path));
            }
        }
    }
    if !statuses.is_empty() {
        let _ = app.emit("library:metadata-log", ());
    }
    if updated {
        let _ = app.emit("library:metadata", ());
    }
    outcome.updated |= updated;
    Ok(outcome)
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Attempt {
    source: MetadataSource,
    status: String,
    cached: bool,
    catalogs: Vec<String>,
}

impl Attempt {
    fn new(source: MetadataSource, status: &str, cached: bool, catalogs: Vec<String>) -> Self {
        Self {
            source,
            status: status.into(),
            cached,
            catalogs,
        }
    }
}

fn write_log(db: &Connection, id: i64, status: &str, attempts: &[Attempt]) -> LibraryResult<()> {
    db.prepare_cached(
        "INSERT OR REPLACE INTO metadata_log (track_id, status, attempts) VALUES (?1, ?2, ?3)",
    )?
    .execute(params![id, status, serde_json::to_string(attempts)?])?;
    Ok(())
}

#[derive(Serialize)]
struct Lookup {
    title: String,
    artist: String,
    #[serde(skip)]
    artists: Vec<String>,
    artist_is_channel: bool,
    album: String,
    reference: Option<(&'static str, String)>,
    duration: Option<f64>,
}

fn strip_lookup_noise(value: &str) -> &str {
    crate::external_tools::music_metadata::strip_video_labels(value).0
}

fn split_title_artist(value: &str) -> Option<(&str, &str)> {
    [" - ", " — ", " – "]
        .into_iter()
        .filter_map(|sep| value.split_once(sep))
        .min_by_key(|(artist, _)| artist.len())
        .filter(|(artist, title)| {
            !artist.trim().is_empty()
                && !title.trim().is_empty()
                && !artist.trim().chars().all(|c| c.is_ascii_digit())
        })
}

fn is_placeholder_artist(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return true;
    }
    let lower = trimmed.to_ascii_lowercase();
    let lower_uni = trimmed.to_lowercase();
    matches!(
        lower_uni.as_str(),
        "unknown"
            | "unknown artist"
            | "artist"
            | "various"
            | "various artists"
            | "неизвестен"
            | "неизвестный"
            | "неизвестный исполнитель"
            | "без исполнителя"
    ) || lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.contains("vk.com")
        || lower.contains("t.me/")
        || lower == "t.me"
        || lower.contains("youtube.com")
        || lower.contains("youtu.be")
        || lower.contains("soundcloud.com")
        || trimmed.starts_with('@')
}

fn expand_artist_credits(raw: &str) -> Vec<String> {
    if is_placeholder_artist(raw) {
        return Vec::new();
    }
    let mut out = Vec::new();
    for segment in raw.split(['&', '/']) {
        for credit in crate::external_tools::music_metadata::split_credits(segment) {
            let trimmed = credit.trim();
            if !is_placeholder_artist(trimmed)
                && !out
                    .iter()
                    .any(|existing: &String| existing.eq_ignore_ascii_case(trimmed))
            {
                out.push(trimmed.to_owned());
            }
        }
    }
    out
}

impl Lookup {
    fn new(tags: &Tags, path: &Path, source_video_id: Option<&str>) -> Self {
        let filename = path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or("");
        let guessed_file = split_title_artist(strip_lookup_noise(filename));
        let clean_name = strip_lookup_noise(&tags.name);
        let mut artists = Vec::new();
        for entry in &tags.artists {
            for credit in expand_artist_credits(entry) {
                if artists.len() < 12
                    && !artists
                        .iter()
                        .any(|existing: &String| existing.eq_ignore_ascii_case(&credit))
                {
                    artists.push(credit);
                }
            }
        }
        let had_placeholder_artists = !tags.artists.is_empty() && artists.is_empty();
        let name_split = split_title_artist(clean_name);
        let split_matches_artist = name_split.is_some_and(|(prefix, _)| {
            expand_artist_credits(prefix).iter().any(|p| {
                artists
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(p))
            })
        });
        let guessed_name = (source_video_id.is_some()
            || tags.fallback_title
            || artists.is_empty()
            || tags.name == filename
            || split_matches_artist)
            .then_some(name_split)
            .flatten();
        let artist = if let Some((parsed_artist, _)) = guessed_name {
            let parsed = expand_artist_credits(parsed_artist);
            let lead = parsed
                .first()
                .map(String::as_str)
                .unwrap_or_else(|| parsed_artist.trim())
                .to_owned();
            for credit in parsed.into_iter().rev() {
                if !artists
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(&credit))
                {
                    artists.insert(0, credit);
                }
            }
            lead
        } else {
            let existing = artists
                .first()
                .map(String::as_str)
                .or_else(|| {
                    tags.album_artist
                        .as_deref()
                        .map(str::trim)
                        .filter(|name| !is_placeholder_artist(name))
                })
                .or_else(|| {
                    guessed_file
                        .map(|(artist, _)| artist.trim())
                        .filter(|name| !is_placeholder_artist(name))
                })
                .unwrap_or("")
                .to_owned();
            if artists.is_empty() && !existing.is_empty() {
                for credit in expand_artist_credits(&existing) {
                    if !artists
                        .iter()
                        .any(|a| a.eq_ignore_ascii_case(&credit))
                    {
                        artists.push(credit);
                    }
                }
            }
            existing
        };
        let title = if let Some((_, parsed_title)) = guessed_name {
            parsed_title
        } else if tags.fallback_title || tags.name == filename {
            guessed_file.map_or(clean_name, |(_, title)| title)
        } else {
            clean_name
        };
        let reference = tags
            .isrc
            .as_deref()
            .filter(|isrc| !isrc.trim().is_empty())
            .map(|isrc| ("isrc", isrc.trim().to_owned()))
            .or_else(|| source_video_id.map(|id| (concat!("you", "tube_id"), id.to_owned())));
        let artist_is_channel = (source_video_id.is_some()
            && guessed_name.is_none()
            && guessed_file.is_none()
            && tags.album.is_none())
            || had_placeholder_artists;
        Self {
            title: title.trim().to_owned(),
            artist,
            artists,
            artist_is_channel,
            album: tags.album.as_deref().unwrap_or("").trim().to_owned(),
            reference,
            duration: tags.duration,
        }
    }
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Track {
    title: String,
    artists: Option<Vec<Artist>>,
    album: Option<Album>,
    release_date: String,
    duration_ms: Option<u64>,
    disc_number: Option<u32>,
    track_number: Option<u32>,
    genres: Option<Vec<String>>,
    images: Option<Vec<Artwork>>,
    isrc: String,
    provider_data: Option<ProviderData>,
    album_artist: Option<String>,
    catalogs: Vec<String>,
}

#[derive(Deserialize, Serialize)]
struct Artist {
    name: String,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Album {
    title: String,
    release_date: String,
    verified_date: bool,
    images: Option<Vec<Artwork>>,
    #[serde(rename = "type")]
    kind: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Artwork {
    url: String,
}

#[derive(Deserialize, Serialize)]
struct ProviderData {
    deezer: Option<Deezer>,
    #[serde(flatten, skip_serializing)]
    other: std::collections::BTreeMap<String, serde_json::Value>,
}

#[derive(Deserialize, Serialize)]
struct Deezer {
    catalog: Option<DeezerCatalog>,
}

#[derive(Deserialize, Serialize)]
struct DeezerCatalog {
    album: Option<DeezerAlbum>,
}

#[derive(Deserialize, Serialize)]
struct DeezerAlbum {
    title: Option<String>,
    artist: Option<Artist>,
}

#[derive(Deserialize)]
struct Resolution {
    track: Option<Track>,
}

#[derive(Deserialize)]
struct Search {
    results: Option<Vec<SearchResult>>,
}

#[derive(Deserialize)]
struct SearchResult {
    title: String,
    artists: Option<Vec<Artist>>,
}

fn clean(value: &str) -> Option<String> {
    let value = value.trim();
    (!value.is_empty()).then(|| value.to_owned())
}

fn fill(field: &mut Option<String>, value: Option<String>) {
    if field.as_deref().is_none_or(|value| value.trim().is_empty()) && value.is_some() {
        *field = value;
    }
}

impl Tags {
    fn missing_catalog_fields(&self) -> bool {
        self.fallback_title
            || self.is_single.is_none()
            || release_date(self.release_date.as_deref().unwrap_or_default())
                .is_none_or(|(date, _)| date.len() < 10)
            || self.name.trim().is_empty()
            || self.artists.is_empty()
            || self.year.is_none()
            || self.disc_number.is_none()
            || self.track_number.is_none()
            || self.duration.is_none()
            || [
                &self.album,
                &self.album_artist,
                &self.release_date,
                &self.genre,
                &self.isrc,
            ]
            .iter()
            .any(|field| field.as_deref().is_none_or(|value| value.trim().is_empty()))
    }
}

fn release_date(value: &str) -> Option<(String, u16)> {
    let parsed = value.trim().parse::<lofty::tag::items::Timestamp>().ok()?;
    let year = parsed.year;
    if year == 0 {
        return None;
    }
    let date = match (parsed.month, parsed.day) {
        (Some(month), Some(day)) => format!("{year:04}-{month:02}-{day:02}"),
        (Some(month), None) => format!("{year:04}-{month:02}"),
        _ => format!("{year:04}"),
    };
    Some((date, year))
}

fn release_name(value: &str) -> String {
    let name = value.trim().to_lowercase();
    name.strip_suffix(" - single")
        .or_else(|| name.strip_suffix(" - ep"))
        .unwrap_or(&name)
        .to_owned()
}

fn release_is_single(kind: &str) -> Option<bool> {
    match kind.trim().to_ascii_lowercase().as_str() {
        "single" => Some(true),
        "album" | "ep" | "compilation" => Some(false),
        _ => None,
    }
}

#[derive(Clone, Copy, Eq, Ord, PartialEq, PartialOrd)]
enum DateOrigin {
    Track,
    Edition,
    VerifiedEdition,
    Local,
}

impl Track {
    fn matches_duration(&self, duration: Option<f64>) -> bool {
        self.matches_duration_within(duration, 3.0)
    }

    fn matches_duration_within(&self, duration: Option<f64>, tolerance_secs: f64) -> bool {
        duration
            .zip(self.duration_ms)
            .is_some_and(|(local, remote)| {
                local > 0.0 && (local - remote as f64 / 1000.0).abs() <= tolerance_secs
            })
    }

    #[cfg(test)]
    fn fill(self, tags: &mut Tags, date_origin: &mut DateOrigin) {
        self.apply(tags, date_origin, false);
    }

    fn apply(self, tags: &mut Tags, date_origin: &mut DateOrigin, overwrite_identity: bool) {
        self.apply_with_options(tags, date_origin, overwrite_identity, overwrite_identity);
    }

    fn apply_with_options(
        self,
        tags: &mut Tags,
        date_origin: &mut DateOrigin,
        overwrite_identity: bool,
        replace_name: bool,
    ) {
        let album = self.album.unwrap_or_default();
        if (overwrite_identity || replace_name || tags.fallback_title || tags.name.trim().is_empty())
            && !self.title.trim().is_empty()
        {
            tags.name = self.title.trim().to_owned();
            tags.fallback_title = false;
        }
        let artists = self
            .artists
            .unwrap_or_default()
            .into_iter()
            .filter_map(|artist| clean(&artist.name))
            .collect::<Vec<_>>();
        if !artists.is_empty() && (overwrite_identity || tags.artists.is_empty()) {
            tags.artists = artists;
        }
        let clean_album = clean(&album.title);
        if overwrite_identity {
            if let Some(new_album) = &clean_album {
                tags.album = Some(new_album.clone());
            }
        }
        let local_album = tags.album.as_deref().unwrap_or_default().trim();
        let matching_edition =
            local_album.is_empty() || release_name(local_album) == release_name(&album.title);
        let local_single =
            tags.is_single == Some(true) && release_name(local_album) == release_name(&self.title);
        fill(&mut tags.album, clean_album);
        if matching_edition {
            let native_album = self
                .provider_data
                .and_then(|data| data.deezer)
                .and_then(|data| data.catalog)
                .and_then(|catalog| catalog.album)
                .filter(|native| {
                    native
                        .title
                        .as_deref()
                        .is_some_and(|title| release_name(title) == release_name(&album.title))
                });
            let single = album
                .kind
                .as_deref()
                .and_then(release_is_single)
                .or_else(|| {
                    album
                        .title
                        .trim()
                        .to_lowercase()
                        .ends_with(" - single")
                        .then_some(true)
                });
            tags.is_ep |= tags.is_single.is_none()
                && album
                    .kind
                    .as_deref()
                    .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("ep"));
            tags.is_single = tags.is_single.or(single);
            let album_artist = native_album
                .and_then(|native| native.artist)
                .and_then(|artist| clean(&artist.name));
            fill(&mut tags.album_artist, self.album_artist.or(album_artist));
            tags.disc_number = tags
                .disc_number
                .or(self.disc_number.filter(|number| *number > 0));
            tags.track_number = tags
                .track_number
                .or(self.track_number.filter(|number| *number > 0));
        }
        if matching_edition || (local_single && album.title.trim().is_empty()) {
            let edition_date = release_date(&album.release_date);
            let origin = if edition_date.is_none() {
                DateOrigin::Track
            } else if album.verified_date {
                DateOrigin::VerifiedEdition
            } else {
                DateOrigin::Edition
            };
            if let Some((date, year)) = edition_date.or_else(|| release_date(&self.release_date)) {
                let previous = tags.release_date.as_deref().and_then(release_date);
                if tags.year.is_none_or(|known| known == year)
                    && previous.as_ref().is_none_or(|(known, known_year)| {
                        *known_year == year
                            && (known.len() < date.len()
                                || (known.len() == date.len() && origin > *date_origin))
                    })
                {
                    tags.release_date = Some(date);
                    tags.year = Some(year);
                    *date_origin = origin;
                }
            }
        }
        tags.duration = tags.duration.or(self
            .duration_ms
            .filter(|ms| *ms > 0)
            .map(|ms| ms as f64 / 1000.0));
        fill(&mut tags.isrc, clean(&self.isrc));
        if let Some(genres) = self.genres {
            if tags.genres.is_empty() {
                tags.genres.extend(tags.genre.iter().cloned());
            }
            let mut known = tags
                .genres
                .iter()
                .flat_map(|genre| genre.split([',', ';']))
                .map(|genre| genre.trim().to_lowercase())
                .collect::<std::collections::HashSet<_>>();
            tags.genres.extend(
                genres
                    .iter()
                    .flat_map(|genre| genre.split([',', ';']))
                    .filter_map(clean)
                    .filter(|genre| known.insert(genre.to_lowercase())),
            );
            if tags.genre.is_none() {
                tags.genre = tags.genres.first().cloned();
            }
        }
        let images = album.images.into_iter().chain(self.images).flatten();
        let cover = images
            .filter_map(|image| Url::parse(&image.url).ok())
            .find(|url| {
                url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
            })
            .map(String::from);
        if matching_edition {
            fill(&mut tags.cover_url, cover);
        }
    }
}

struct Resolver {
    base: String,
    cache_scope: String,
    sources: String,
    client: Client,
}

fn resolver_client(local: bool) -> reqwest::Result<Client> {
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(45));
    if local {
        client.no_proxy().build()
    } else {
        client.build()
    }
}

impl Resolver {
    fn new(url: &str, local: bool, sources: String) -> LibraryResult<Self> {
        let base = normalize_url(url)?;
        Ok(Self {
            cache_scope: if local { "local".into() } else { base.clone() },
            base,
            sources,
            client: resolver_client(local)?,
        })
    }

    async fn resolve(
        &self,
        input: &Lookup,
        next: &mut Option<Instant>,
        current: &(impl Fn() -> bool + Sync),
    ) -> LibraryResult<Option<Track>> {
        if let Some((key, value)) = &input.reference {
            let result: Resolution = self
                .get("resolve", &[(*key, value.as_str())], next, current)
                .await?;
            return Ok(result.track);
        }
        let inferred_artist = input.artist.is_empty();
        let mut artist = input.artist.clone();
        if inferred_artist {
            if input.duration.is_none() {
                return Ok(None);
            }
            let response: Search = self
                .get(
                    "search",
                    &[("q", &input.title), ("limit", "8")],
                    next,
                    current,
                )
                .await?;
            let mut names = response
                .results
                .unwrap_or_default()
                .into_iter()
                .filter(|track| track.title.trim().to_lowercase() == input.title.to_lowercase())
                .filter_map(|track| track.artists?.into_iter().next())
                .map(|artist| artist.name)
                .collect::<Vec<_>>();
            names.sort_by_cached_key(|name| name.to_lowercase());
            names.dedup_by(|a, b| a.to_lowercase() == b.to_lowercase());
            if names.len() != 1 {
                return Ok(None);
            }
            artist = names.remove(0);
        }
        let mut query = vec![("artist", artist.as_str()), ("title", input.title.as_str())];
        if !input.album.is_empty() {
            query.push(("album", &input.album));
        }
        let result: Resolution = self.get("resolve", &query, next, current).await?;
        Ok(result.track.filter(|track| {
            let normalized = |value: &str| {
                value
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .to_lowercase()
            };
            normalized(&track.title) == normalized(&input.title)
                && track.artists.as_ref().is_some_and(|artists| {
                    let artist = normalized(&artist);
                    artists
                        .iter()
                        .any(|credit| normalized(&credit.name) == artist)
                })
                && (track.matches_duration(input.duration)
                    || (!inferred_artist
                        && (track.duration_ms.is_none_or(|ms| ms == 0)
                            || input.duration.is_none())))
        }))
    }

    async fn get<T: DeserializeOwned>(
        &self,
        route: &str,
        query: &[(&str, &str)],
        next: &mut Option<Instant>,
        current: &(impl Fn() -> bool + Sync),
    ) -> LibraryResult<T> {
        const LIMIT: usize = 2 * 1024 * 1024;
        let sources = (!self.sources.is_empty()).then_some(("sources", self.sources.as_str()));
        let sources = sources.as_slice();
        let mut retries = 0;
        let mut backoff = 3;
        loop {
            while let Some(time) = next.filter(|time| *time > Instant::now()) {
                if !current() {
                    return Err("OMMR scan replaced".into());
                }
                sleep_until(time.min(Instant::now() + Duration::from_secs(1))).await;
            }
            if !current() {
                return Err("OMMR scan replaced".into());
            }
            let response = self
                .client
                .get(format!("{}/v1/{route}", self.base))
                .query(query)
                .query(&sources)
                .send()
                .await;
            *next = Some(Instant::now() + REQUEST_INTERVAL);
            let mut response = response?;
            if response.status() == StatusCode::TOO_MANY_REQUESTS
                || response.status() == StatusCode::SERVICE_UNAVAILABLE
            {
                let retry = response
                    .headers()
                    .get(reqwest::header::RETRY_AFTER)
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| value.parse::<u64>().ok())
                    .unwrap_or(backoff)
                    .clamp(2, 86_400);
                *next = Some(Instant::now() + Duration::from_secs(retry));
                if retries < 2 && retry <= 120 {
                    retries += 1;
                    backoff = (backoff * 2).min(120);
                    continue;
                }
            }
            response = response.error_for_status()?;
            let mut body = Vec::new();
            while let Some(chunk) = response.chunk().await? {
                if body.len() + chunk.len() > LIMIT {
                    return Err("OMMR response too large".into());
                }
                body.extend_from_slice(&chunk);
            }
            return Ok(serde_json::from_slice(&body)?);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_genres_and_prefers_the_actual_single_release_date() {
        let mut tags = Tags {
            name: "Party With The Boys".into(),
            album: Some("Party With The Boys".into()),
            genre: Some("Hip-Hop/Rap".into()),
            ..Tags::default()
        };
        let first: Track = serde_json::from_str(
            r#"{
            "title": "Party With The Boys",
            "album": {"title": "Party With The Boys", "release_date": "2026-10-29"},
            "genres": ["hip-hop/rap", "Trap"]
        }"#,
        )
        .unwrap();
        let second: Track = serde_json::from_str(r#"{
            "title": "Party With The Boys",
            "album": {"title": "Party With The Boys - Single", "release_date": "2026-11-13T08:00:00Z", "verified_date":true},
            "genres": ["Trap", "Southern Hip Hop"]
        }"#).unwrap();
        let mut date_origin = DateOrigin::Track;
        first.fill(&mut tags, &mut date_origin);
        second.fill(&mut tags, &mut date_origin);
        assert_eq!(tags.release_date.as_deref(), Some("2026-11-13"));
        assert_eq!(tags.is_single, Some(true));
        assert_eq!(tags.album.as_deref(), Some("Party With The Boys"));
        assert_eq!(tags.genres, ["Hip-Hop/Rap", "Trap", "Southern Hip Hop"]);
    }

    #[test]
    fn does_not_replace_local_date_or_release_type_with_another_edition() {
        let mut tags = Tags {
            name: "Track".into(),
            album: Some("Album".into()),
            release_date: Some("2024-09-06".into()),
            year: Some(2024),
            is_single: Some(false),
            ..Tags::default()
        };
        let single: Track = serde_json::from_str(
            r#"{
            "title": "Track",
            "album": {"title": "Track - Single", "release_date": "2024-06-01", "type":"single"}
        }"#,
        )
        .unwrap();
        single.fill(&mut tags, &mut DateOrigin::Local);
        assert_eq!(tags.release_date.as_deref(), Some("2024-09-06"));
        assert_eq!(tags.is_single, Some(false));
    }

    #[tokio::test]
    async fn retries_throttled_requests_using_retry_after() {
        use std::{
            io::{BufRead, BufReader, Write},
            net::TcpListener,
            thread,
        };

        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", server.local_addr().unwrap());
        let responder = thread::spawn(move || {
            let mut last_request = None;
            for response in [
                "HTTP/1.1 429 Too Many Requests\r\nRetry-After: 2\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                "HTTP/1.1 200 OK\r\nContent-Length: 14\r\nConnection: close\r\n\r\n{\"track\":null}",
            ] {
                let (mut socket, _) = server.accept().unwrap();
                let mut reader = BufReader::new(&mut socket);
                let mut request = String::new();
                reader.read_line(&mut request).unwrap();
                assert!(request.starts_with("GET /v1/resolve?isrc=TEST00000001 "));
                loop {
                    let mut header = String::new();
                    if reader.read_line(&mut header).unwrap() == 0 || header == "\r\n" {
                        break;
                    }
                }
                let now = Instant::now();
                if let Some(previous) = last_request {
                    assert!(now - previous >= Duration::from_secs(2));
                }
                last_request = Some(now);
                socket.write_all(response.as_bytes()).unwrap();
            }
        });

        let resolver = Resolver::new(&url, false, String::new()).unwrap();
        let tags = Tags {
            isrc: Some("TEST00000001".into()),
            ..Tags::default()
        };
        let input = Lookup::new(&tags, Path::new("/music/song.opus"), None);
        let mut next = None;
        let result = resolver.resolve(&input, &mut next, &|| true).await.unwrap();
        responder.join().unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn production_search_projection_and_resolve_preserve_local_tags() {
        let search: Search = serde_json::from_str(
            r#"{"results":[{"title":"Песня","artists":[{"name":"Артист"}],"album":"Релиз"}]}"#,
        )
        .unwrap();
        assert_eq!(search.results.unwrap()[0].title, "Песня");

        let mut tags = Tags {
            name: "Артист - Песня".into(),
            fallback_title: true,
            genre: Some("Локальный жанр".into()),
            ..Tags::default()
        };
        let input = Lookup::new(&tags, Path::new("/music/Артист - Песня.opus"), None);
        assert_eq!(
            (input.artist.as_str(), input.title.as_str()),
            ("Артист", "Песня")
        );

        let resolved: Resolution = serde_json::from_str(r#"{"track":{"title":"Песня","artists":[{"name":"Артист"}],"album":{"title":"Релиз","release_date":"2026-02-17"},"genres":["Поп"],"track_number":3}}"#).unwrap();
        resolved
            .track
            .unwrap()
            .fill(&mut tags, &mut DateOrigin::Local);
        assert_eq!(tags.name, "Песня");
        assert_eq!(tags.album.as_deref(), Some("Релиз"));
        assert_eq!(tags.release_date.as_deref(), Some("2026-02-17"));
        assert_eq!(tags.genre.as_deref(), Some("Локальный жанр"));
    }

    #[test]
    fn youtube_download_lookup_parses_artist_title_and_overwrites_channel_identity() {
        let mut tags = Tags {
            name: "Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)".into(),
            artists: vec!["OfficialUploaderChannel".into()],
            duration: Some(213.0),
            ..Tags::default()
        };
        let input = Lookup::new(&tags, Path::new("/music/audio.m4a"), Some("dQw4w9WgXcQ"));
        assert_eq!(input.artist, "Rick Astley");
        assert_eq!(input.title, "Never Gonna Give You Up");
        assert!(input.artists.iter().any(|a| a == "Rick Astley"));

        let resolved: Resolution = serde_json::from_str(
            r#"{"track":{"title":"Never Gonna Give You Up","artists":[{"name":"Rick Astley"}],"album":{"title":"Whenever You Need Somebody","release_date":"1987-11-16"},"genres":["Pop"],"track_number":1}}"#,
        )
        .unwrap();
        resolved
            .track
            .unwrap()
            .apply(&mut tags, &mut DateOrigin::Track, true);
        assert_eq!(tags.name, "Never Gonna Give You Up");
        assert_eq!(tags.artists, ["Rick Astley"]);
        assert_eq!(tags.album.as_deref(), Some("Whenever You Need Somebody"));
        assert_eq!(tags.release_date.as_deref(), Some("1987-11-16"));
    }

    #[test]
    fn splits_multi_artists_and_ignores_placeholders_and_embedded_title_prefixes() {
        let embedded = Tags {
            name: "MACAN - Asphalt 8 (Official Audio)".into(),
            artists: vec!["MACAN, SCIRENA".into()],
            ..Tags::default()
        };
        let input = Lookup::new(&embedded, Path::new("/music/track01.mp3"), None);
        assert_eq!(input.artist, "MACAN");
        assert_eq!(input.title, "Asphalt 8");
        assert_eq!(input.artists, ["MACAN", "SCIRENA"]);

        let placeholder = Tags {
            name: "8 миля".into(),
            artists: vec!["vk.com/music_channel".into()],
            duration: Some(115.0),
            ..Tags::default()
        };
        let p_input = Lookup::new(&placeholder, Path::new("/music/8m.mp3"), None);
        assert_eq!(p_input.artist, "");
        assert!(p_input.artists.is_empty());
        assert!(p_input.artist_is_channel);
    }
}

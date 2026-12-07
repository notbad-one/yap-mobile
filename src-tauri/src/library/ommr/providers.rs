use super::*;
use crate::{
    external_tools::{enabled::tool_enabled, install::Tool},
    genius,
};

pub(super) struct Sources {
    pub(super) order: Vec<MetadataSource>,
    ommr: LibraryResult<Option<Resolver>>,
    pub(super) token: Option<String>,
    client: Client,
}

impl Sources {
    pub(super) async fn configured(app: &AppHandle, config: Configuration) -> LibraryResult<Self> {
        use MetadataSource::*;
        let primary = config.primary;
        let ommr = if tool_enabled(app, Tool::Ommr) && primary != Off {
            configured_resolver(app, config).await
        } else {
            Ok(None)
        };
        let token = if genius::tool_enabled(app) && primary != Off {
            genius::access_token(app).await.unwrap_or_else(|error| {
                eprintln!("Genius credential store: {error:?}");
                None
            })
        } else {
            None
        };
        let mut order = Vec::new();
        for source in [primary, Ommr, Genius, Deezer, Itunes, MusicBrainz] {
            let available = match source {
                Ommr => !matches!(&ommr, Ok(None)),
                Genius => token.is_some(),
                Deezer | Itunes | MusicBrainz => true,
                Auto | Off => false,
            };
            if primary != Off && available && !order.contains(&source) {
                order.push(source);
            }
        }
        let client = Client::builder()
            .user_agent(concat!(
                "yet-another-player/",
                env!("CARGO_PKG_VERSION"),
                " (https://github.com/BADtochka/yet-another-player)"
            ))
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(4))
            .timeout(Duration::from_secs(12))
            .build()?;
        Ok(Self {
            order,
            ommr,
            token,
            client,
        })
    }

    pub(super) fn enabled(&self, app: &AppHandle, source: MetadataSource) -> bool {
        match source {
            MetadataSource::Ommr => tool_enabled(app, Tool::Ommr),
            MetadataSource::Genius => genius::tool_enabled(app),
            _ => true,
        }
    }

    pub(super) fn supports(&self, source: MetadataSource, input: &Lookup) -> bool {
        if source == MetadataSource::Ommr && input.reference.is_some() {
            return true;
        }
        let valid = !input.title.is_empty()
            && [&input.title, &input.artist, &input.album]
                .iter()
                .all(|field| field.len() <= 1024 && !field.contains(char::is_control));
        valid
            && (!input.artist.is_empty()
                || source == MetadataSource::Ommr
                || (matches!(
                    source,
                    MetadataSource::Deezer | MetadataSource::Itunes | MetadataSource::MusicBrainz
                ) && input.duration.is_some()))
    }

    pub(super) fn cache_key(
        &self,
        source: MetadataSource,
        input: &Lookup,
    ) -> LibraryResult<String> {
        if source == MetadataSource::Genius {
            // Retry misses from the previous Genius title and artist matching rules.
            return Ok(serde_json::to_string(&(
                "metadata",
                source,
                2,
                &input.artists,
                input,
            ))?);
        }
        if matches!(
            source,
            MetadataSource::Deezer | MetadataSource::Itunes | MetadataSource::MusicBrainz
        ) {
            return Ok(serde_json::to_string(&("metadata", source, 4, input))?);
        }
        let ommr = self.ommr.as_ref().ok().and_then(Option::as_ref);
        let scope = if source == MetadataSource::Ommr {
            ommr.map(|resolver| (&resolver.cache_scope, &resolver.sources))
        } else {
            None
        };
        Ok(serde_json::to_string(&("metadata", source, scope, input))?)
    }

    pub(super) async fn resolve(
        &self,
        app: &AppHandle,
        source: MetadataSource,
        input: &Lookup,
        next: &mut Option<Instant>,
        current: &(impl Fn() -> bool + Sync),
    ) -> LibraryResult<Option<Track>> {
        let available = || current() && self.enabled(app, source);
        match source {
            MetadataSource::Ommr => {
                let Some(resolver) = self.ommr.as_ref().map_err(|err| err.to_string())? else {
                    return Ok(None);
                };
                let mut track = resolver.resolve(input, next, &available).await?;
                if let Some(track) = &mut track {
                    if let Some(data) = &track.provider_data {
                        track.catalogs.extend(
                            data.other
                                .iter()
                                .filter(|(_, record)| !record.is_null())
                                .map(|(name, _)| name.clone()),
                        );
                        if data.deezer.is_some() {
                            track.catalogs.push("deezer".into());
                        }
                    }
                }
                Ok(track)
            }
            MetadataSource::Genius => {
                wait(next, &available, REQUEST_INTERVAL).await?;
                let Some(token) = &self.token else {
                    return Ok(None);
                };
                let song = genius::metadata(token, &input.title, &input.artists)
                    .await
                    .map_err(|error| format!("Genius: {error:?}"))?;
                Ok(song.map(genius_track))
            }
            MetadataSource::Deezer => {
                let query_title = strip_feat(&input.title);
                let mut candidate = None;
                if !input.artist.is_empty() {
                    let term = format!("{} {}", input.artist, query_title);
                    wait(next, &available, Duration::from_millis(250)).await?;
                    let response: DeezerSearchResults = self
                        .read(
                            self.client
                                .get("https://api.deezer.com/search")
                                .query(&[("q", term.as_str()), ("limit", "20")])
                                .send()
                                .await?,
                        )
                        .await?;
                    candidate = response
                        .data
                        .unwrap_or_default()
                        .into_iter()
                        .map(|song| {
                            let id = song.id;
                            let album_id = song.album.as_ref().map(|a| a.id);
                            let track = Track::from(song);
                            (id, album_id, track)
                        })
                        .filter(|(_, _, track)| matches_identity(track, input))
                        .min_by_key(|(_, _, track)| {
                            (!matching_album(track, input), duration_diff_ms(track, input.duration))
                        });
                    if candidate.is_none() {
                        if let Some(alt_artist) = input
                            .artists
                            .iter()
                            .find(|a| !a.eq_ignore_ascii_case(&input.artist))
                        {
                            let alt_term = format!("{} {}", alt_artist, query_title);
                            wait(next, &available, Duration::from_millis(250)).await?;
                            let response: DeezerSearchResults = self
                                .read(
                                    self.client
                                        .get("https://api.deezer.com/search")
                                        .query(&[("q", alt_term.as_str()), ("limit", "20")])
                                        .send()
                                        .await?,
                                )
                                .await?;
                            candidate = response
                                .data
                                .unwrap_or_default()
                                .into_iter()
                                .map(|song| {
                                    let id = song.id;
                                    let album_id = song.album.as_ref().map(|a| a.id);
                                    let track = Track::from(song);
                                    (id, album_id, track)
                                })
                                .filter(|(_, _, track)| matches_identity(track, input))
                                .min_by_key(|(_, _, track)| {
                                    (!matching_album(track, input), duration_diff_ms(track, input.duration))
                                });
                        }
                    }
                }
                if candidate.is_none()
                    && !query_title.trim().is_empty()
                    && input.duration.is_some()
                {
                    wait(next, &available, Duration::from_millis(250)).await?;
                    let response: DeezerSearchResults = self
                        .read(
                            self.client
                                .get("https://api.deezer.com/search")
                                .query(&[("q", query_title), ("limit", "20")])
                                .send()
                                .await?,
                        )
                        .await?;
                    candidate = response
                        .data
                        .unwrap_or_default()
                        .into_iter()
                        .enumerate()
                        .map(|(rank, song)| {
                            let id = song.id;
                            let album_id = song.album.as_ref().map(|a| a.id);
                            let track = Track::from(song);
                            (rank, id, album_id, track)
                        })
                        .filter(|(_, _, _, track)| matches_title_and_tight_duration(track, input))
                        .min_by_key(|(rank, _, _, track)| {
                            (!matches_identity(track, input), *rank)
                        })
                        .map(|(_, id, album_id, track)| (id, album_id, track));
                }
                let Some((track_id, album_id, mut track)) = candidate else {
                    return Ok(None);
                };
                wait(next, &available, Duration::from_millis(250)).await?;
                if let Ok(resp) = self
                    .client
                    .get(format!("https://api.deezer.com/track/{track_id}"))
                    .send()
                    .await
                {
                    if let Ok(detail) = self.read::<DeezerTrackDetail>(resp).await {
                        detail.apply_to(&mut track);
                    }
                }
                if let Some(aid) = album_id {
                    wait(next, &available, Duration::from_millis(250)).await?;
                    if let Ok(resp) = self
                        .client
                        .get(format!("https://api.deezer.com/album/{aid}"))
                        .send()
                        .await
                    {
                        if let Ok(album) = self.read::<DeezerAlbumDetail>(resp).await {
                            album.apply_to(&mut track);
                        }
                    }
                }
                track.catalogs = vec!["deezer".into()];
                Ok(Some(track))
            }
            MetadataSource::Itunes => {
                wait(next, &available, Duration::from_millis(3100)).await?;
                let query_title = strip_feat(&input.title);
                let mut candidate = None;
                if !input.artist.is_empty() {
                    let term = format!("{} {}", input.artist, query_title);
                    let response: ItunesResults = self
                        .read(
                            self.client
                                .get("https://itunes.apple.com/search")
                                .query(&[("term", term.as_str()), ("entity", "song"), ("limit", "20")])
                                .send()
                                .await?,
                        )
                        .await?;
                    candidate = response
                        .results
                        .into_iter()
                        .map(|song| (song.collection_id, Track::from(song)))
                        .filter(|(_, track)| matches_identity(track, input))
                        .rev()
                        .max_by_key(|(_, track)| matching_album(track, input));

                    if candidate.is_none()
                        && (query_title.chars().any(is_cyrillic)
                            || input.artist.chars().any(is_cyrillic))
                    {
                        wait(next, &available, Duration::from_millis(3100)).await?;
                        let response: ItunesResults = self
                            .read(
                                self.client
                                    .get("https://itunes.apple.com/search")
                                    .query(&[
                                        ("term", term.as_str()),
                                        ("country", "RU"),
                                        ("entity", "song"),
                                        ("limit", "20"),
                                    ])
                                    .send()
                                    .await?,
                            )
                            .await?;
                        candidate = response
                            .results
                            .into_iter()
                            .map(|song| (song.collection_id, Track::from(song)))
                            .filter(|(_, track)| matches_identity(track, input))
                            .rev()
                            .max_by_key(|(_, track)| matching_album(track, input));
                    }
                }
                if candidate.is_none()
                    && !query_title.trim().is_empty()
                    && input.duration.is_some()
                {
                    wait(next, &available, Duration::from_millis(3100)).await?;
                    let response: ItunesResults = self
                        .read(
                            self.client
                                .get("https://itunes.apple.com/search")
                                .query(&[("term", query_title), ("entity", "song"), ("limit", "20")])
                                .send()
                                .await?,
                        )
                        .await?;
                    candidate = response
                        .results
                        .into_iter()
                        .map(|song| (song.collection_id, Track::from(song)))
                        .filter(|(_, track)| matches_title_and_tight_duration(track, input))
                        .min_by_key(|(_, track)| {
                            (!matches_identity(track, input), duration_diff_ms(track, input.duration))
                        });
                }
                let Some((collection_id, mut track)) = candidate else {
                    return Ok(None);
                };
                if let (Some(id), Some(album)) = (collection_id, &mut track.album) {
                    // The song search can report a different date than the collection lookup.
                    track.release_date.clear();
                    wait(next, &available, Duration::from_millis(3100)).await?;
                    let lookup = async {
                        let id_query = id.to_string();
                        let response: ItunesReleaseResults = self
                            .read(
                                self.client
                                    .get("https://itunes.apple.com/lookup")
                                    .query(&[("id", id_query.as_str())])
                                    .send()
                                    .await?,
                            )
                            .await?;
                        Ok::<_, super::super::LibraryError>(response.results.into_iter().find(
                            |release| {
                                release.wrapper_type == "collection" && release.collection_id == id
                            },
                        ))
                    }
                    .await;
                    match lookup {
                        Ok(Some(release)) => {
                            album.release_date = release.release_date;
                            album.verified_date = true;
                        }
                        Ok(None) => {}
                        Err(error) => eprintln!("iTunes release {id}: {error}"),
                    }
                }
                Ok(Some(track))
            }
            MetadataSource::MusicBrainz => {
                let quote = |value: &str| value.replace('\\', "\\\\").replace('"', "\\\"");
                let mut found = None;
                if !input.artist.is_empty() {
                    wait(next, &available, REQUEST_INTERVAL).await?;
                    let query = format!(
                        "recording:\"{}\" AND artist:\"{}\"",
                        quote(strip_feat(&input.title)),
                        quote(&input.artist)
                    );
                    let response: BrainzResults = self
                        .read(
                            self.client
                                .get("https://musicbrainz.org/ws/2/recording/")
                                .query(&[("query", query.as_str()), ("fmt", "json"), ("limit", "12")])
                                .send()
                                .await?,
                        )
                        .await?;
                    found = response
                        .recordings
                        .into_iter()
                        .map(|recording| recording.track(input))
                        .filter(|track| matches_identity(track, input))
                        .rev()
                        .max_by_key(|track| matching_album(track, input));
                }
                if found.is_none() && input.duration.is_some() {
                    wait(next, &available, REQUEST_INTERVAL).await?;
                    let query = format!("recording:\"{}\"", quote(strip_feat(&input.title)));
                    let response: BrainzResults = self
                        .read(
                            self.client
                                .get("https://musicbrainz.org/ws/2/recording/")
                                .query(&[("query", query.as_str()), ("fmt", "json"), ("limit", "12")])
                                .send()
                                .await?,
                        )
                        .await?;
                    found = response
                        .recordings
                        .into_iter()
                        .map(|recording| recording.track(input))
                        .filter(|track| matches_title_and_tight_duration(track, input))
                        .min_by_key(|track| {
                            (!matches_identity(track, input), duration_diff_ms(track, input.duration))
                        });
                }
                Ok(found)
            }
            _ => Ok(None),
        }
    }

    async fn read<T: DeserializeOwned>(&self, response: reqwest::Response) -> LibraryResult<T> {
        let mut response = response.error_for_status()?;
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            if body.len() + chunk.len() > 2 * 1024 * 1024 {
                return Err("Metadata response too large".into());
            }
            body.extend_from_slice(&chunk);
        }
        Ok(serde_json::from_slice(&body)?)
    }
}

async fn wait(
    next: &mut Option<Instant>,
    available: &(impl Fn() -> bool + Sync),
    interval: Duration,
) -> LibraryResult<()> {
    while let Some(time) = next.filter(|time| *time > Instant::now()) {
        if !available() {
            return Err("Metadata search cancelled".into());
        }
        sleep_until(time.min(Instant::now() + Duration::from_secs(1))).await;
    }
    if !available() {
        return Err("Metadata search cancelled".into());
    }
    *next = Some(Instant::now() + interval);
    Ok(())
}

fn strip_feat(text: &str) -> &str {
    let lower = text.to_ascii_lowercase();
    for sep in [" (feat.", " (ft.", " [feat.", " [ft.", " feat.", " ft."] {
        if let Some(pos) = lower.find(sep) {
            let trimmed = text[..pos].trim();
            if !trimmed.is_empty() {
                return trimmed;
            }
        }
    }
    text
}

fn matches_identity(track: &Track, input: &Lookup) -> bool {
    let normalization = |text: &str| {
        text.chars()
            .filter(|character| character.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect::<String>()
    };
    let track_title = normalization(&track.title);
    let input_title = normalization(&input.title);
    let base_track_title = normalization(strip_feat(&track.title));
    let base_input_title = normalization(strip_feat(&input.title));
    let title_matches = (!input_title.is_empty() && track_title == input_title)
        || (!base_input_title.is_empty() && base_track_title == base_input_title);

    let artist_matches = track.artists.as_ref().is_some_and(|artists| {
        let mut expected = vec![normalization(&input.artist)];
        for candidate in &input.artists {
            let norm = normalization(candidate);
            if !norm.is_empty() && !expected.contains(&norm) {
                expected.push(norm);
            }
        }
        expected.retain(|item| !item.is_empty());
        artists.iter().any(|artist| {
            let norm = normalization(&artist.name);
            if norm.is_empty() {
                return false;
            }
            if expected.iter().any(|item| *item == norm) {
                return true;
            }
            artist
                .name
                .split([',', ';', '&'])
                .map(normalization)
                .any(|part| !part.is_empty() && expected.iter().any(|item| *item == part))
                || expected.iter().any(|item| {
                    item.chars().count() >= 3 && (norm.contains(item) || item.contains(&norm))
                })
        })
    });

    title_matches
        && artist_matches
        && (input.duration.is_none()
            || track.duration_ms.is_none()
            || track.matches_duration_within(input.duration, 15.0))
}

fn matches_title_and_tight_duration(track: &Track, input: &Lookup) -> bool {
    let normalization = |text: &str| {
        text.chars()
            .filter(|character| character.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect::<String>()
    };
    let track_title = normalization(&track.title);
    let input_title = normalization(&input.title);
    let base_track_title = normalization(strip_feat(&track.title));
    let base_input_title = normalization(strip_feat(&input.title));
    let title_matches = (!input_title.is_empty() && track_title == input_title)
        || (!base_input_title.is_empty() && base_track_title == base_input_title);
    title_matches && track.matches_duration_within(input.duration, 4.0)
}

fn duration_diff_ms(track: &Track, duration: Option<f64>) -> u64 {
    match (duration, track.duration_ms) {
        (Some(local), Some(remote)) if local > 0.0 => {
            ((local * 1000.0) - remote as f64).abs().round() as u64
        }
        _ => u64::MAX,
    }
}

fn matching_album(track: &Track, input: &Lookup) -> bool {
    track
        .album
        .as_ref()
        .is_some_and(|album| release_name(&album.title) == release_name(&input.album))
}

fn genius_track(song: genius::MetadataSong) -> Track {
    let album_artist = song
        .album
        .as_ref()
        .and_then(|album| album.artist.as_ref())
        .map(|artist| artist.name.clone());
    Track {
        title: song.title,
        artists: Some(vec![Artist {
            name: song.artist_names,
        }]),
        album: song.album.map(|album| Album {
            title: album.name,
            ..Album::default()
        }),
        release_date: song.release_date.unwrap_or_default(),
        album_artist,
        ..Track::default()
    }
}

fn is_cyrillic(ch: char) -> bool {
    matches!(ch, '\u{0400}'..='\u{04FF}')
}

#[derive(Deserialize)]
struct DeezerSearchResults {
    #[serde(default)]
    data: Option<Vec<DeezerSearchTrack>>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct DeezerSearchTrack {
    id: u64,
    title: String,
    duration: Option<u64>,
    artist: Option<Artist>,
    album: Option<DeezerSearchAlbum>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct DeezerSearchAlbum {
    id: u64,
    title: String,
    cover_xl: Option<String>,
    cover_big: Option<String>,
    cover_medium: Option<String>,
}

impl DeezerSearchAlbum {
    fn best_cover(&self) -> Option<String> {
        self.cover_xl
            .as_deref()
            .or(self.cover_big.as_deref())
            .or(self.cover_medium.as_deref())
            .map(str::trim)
            .filter(|url| url.starts_with("https://"))
            .map(str::to_owned)
    }
}

impl From<DeezerSearchTrack> for Track {
    fn from(song: DeezerSearchTrack) -> Self {
        let images = song
            .album
            .as_ref()
            .and_then(DeezerSearchAlbum::best_cover)
            .map(|url| vec![Artwork { url }]);
        Self {
            title: song.title,
            artists: song.artist.map(|artist| vec![artist]),
            album: song.album.map(|album| Album {
                title: album.title,
                images: images.clone(),
                ..Album::default()
            }),
            duration_ms: song.duration.filter(|&d| d > 0).map(|d| d * 1000),
            images,
            ..Self::default()
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct DeezerTrackDetail {
    title: String,
    duration: Option<u64>,
    track_position: Option<u32>,
    disk_number: Option<u32>,
    release_date: String,
    isrc: String,
    contributors: Option<Vec<Artist>>,
}

impl DeezerTrackDetail {
    fn apply_to(self, track: &mut Track) {
        if !self.title.trim().is_empty() {
            track.title = self.title.trim().to_owned();
        }
        if let Some(contributors) = self.contributors.filter(|c| !c.is_empty()) {
            track.artists = Some(contributors);
        }
        if let Some(duration) = self.duration.filter(|&d| d > 0) {
            track.duration_ms = Some(duration * 1000);
        }
        track.track_number = self.track_position.or(track.track_number);
        track.disc_number = self.disk_number.or(track.disc_number);
        if !self.release_date.trim().is_empty() {
            track.release_date = self.release_date.trim().to_owned();
        }
        if !self.isrc.trim().is_empty() {
            track.isrc = self.isrc.trim().to_owned();
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct DeezerAlbumDetail {
    title: String,
    record_type: Option<String>,
    release_date: String,
    artist: Option<Artist>,
    cover_xl: Option<String>,
    cover_big: Option<String>,
    genres: Option<DeezerGenres>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct DeezerGenres {
    data: Option<Vec<DeezerGenre>>,
}

#[derive(Deserialize)]
struct DeezerGenre {
    name: String,
}

impl DeezerAlbumDetail {
    fn apply_to(self, track: &mut Track) {
        let cover = self
            .cover_xl
            .as_deref()
            .or(self.cover_big.as_deref())
            .map(str::trim)
            .filter(|url| url.starts_with("https://"))
            .map(|url| vec![Artwork { url: url.to_owned() }]);
        if let Some(images) = &cover {
            track.images = Some(images.clone());
        }
        if let Some(artist) = self.artist.and_then(|a| clean(&a.name)) {
            track.album_artist = Some(artist);
        }
        let album = track.album.get_or_insert_with(Album::default);
        if !self.title.trim().is_empty() {
            album.title = self.title.trim().to_owned();
        }
        if let Some(kind) = self.record_type.filter(|k| !k.trim().is_empty()) {
            album.kind = Some(kind);
        }
        if !self.release_date.trim().is_empty() {
            album.release_date = self.release_date.trim().to_owned();
            album.verified_date = true;
        }
        if cover.is_some() {
            album.images = cover;
        }
        if let Some(genres) = self.genres.and_then(|g| g.data) {
            let names: Vec<_> = genres
                .into_iter()
                .filter_map(|g| clean(&g.name))
                .collect();
            if !names.is_empty() {
                track.genres = Some(names);
            }
        }
    }
}

#[derive(Deserialize)]
struct ItunesResults {
    results: Vec<ItunesTrack>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct ItunesTrack {
    collection_id: Option<u64>,
    track_name: String,
    artist_name: String,
    collection_name: String,
    collection_artist_name: Option<String>,
    release_date: String,
    artwork_url100: Option<String>,
    track_time_millis: Option<u64>,
    track_number: Option<u32>,
    disc_number: Option<u32>,
    primary_genre_name: String,
}

impl From<ItunesTrack> for Track {
    fn from(song: ItunesTrack) -> Self {
        let images = song
            .artwork_url100
            .filter(|url| !url.trim().is_empty())
            .map(|url| vec![Artwork { url }]);
        Self {
            title: song.track_name,
            artists: Some(vec![Artist {
                name: song.artist_name,
            }]),
            album: Some(Album {
                title: song.collection_name,
                images: images.clone(),
                ..Album::default()
            }),
            album_artist: song.collection_artist_name.filter(|v| !v.trim().is_empty()),
            release_date: song
                .release_date
                .split('T')
                .next()
                .unwrap_or_default()
                .into(),
            duration_ms: song.track_time_millis,
            track_number: song.track_number,
            disc_number: song.disc_number,
            genres: Some(vec![song.primary_genre_name]),
            images,
            ..Self::default()
        }
    }
}

#[derive(Deserialize)]
struct ItunesReleaseResults {
    results: Vec<ItunesRelease>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ItunesRelease {
    collection_id: u64,
    wrapper_type: String,
    #[serde(default)]
    release_date: String,
}

#[derive(Deserialize)]
struct BrainzResults {
    recordings: Vec<Recording>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "kebab-case")]
struct Recording {
    title: String,
    artist_credit: Vec<Artist>,
    length: Option<u64>,
    first_release_date: String,
    releases: Vec<Release>,
    tags: Vec<BrainzTag>,
    isrcs: Vec<String>,
}

#[derive(Deserialize)]
struct Release {
    title: String,
    date: Option<String>,
    status: Option<String>,
    #[serde(rename = "release-group")]
    group: Option<BrainzReleaseGroup>,
}

#[derive(Deserialize)]
struct BrainzReleaseGroup {
    #[serde(rename = "primary-type")]
    kind: Option<String>,
}

#[derive(Deserialize)]
struct BrainzTag {
    name: String,
    count: i32,
}

impl Recording {
    fn track(self, input: &Lookup) -> Track {
        let release = self
            .releases
            .into_iter()
            .filter(|release| {
                (release.status.as_deref() == Some("Official") && input.album.is_empty())
                    || release_name(&release.title) == release_name(&input.album)
            })
            .min_by_key(|release| release.date.clone().unwrap_or_else(|| "9999".into()));
        Track {
            title: self.title,
            artists: Some(self.artist_credit),
            album: release.map(|release| Album {
                kind: release.group.and_then(|group| group.kind),
                title: release.title,
                release_date: release.date.unwrap_or_default(),
                ..Album::default()
            }),
            duration_ms: self.length,
            release_date: self.first_release_date,
            genres: Some(
                self.tags
                    .into_iter()
                    .filter(|tag| tag.count > 0)
                    .take(5)
                    .map(|tag| tag.name)
                    .collect(),
            ),
            isrc: self.isrcs.into_iter().next().unwrap_or_default(),
            ..Track::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup() -> Lookup {
        Lookup {
            title: "Harder, Better, Faster, Stronger".into(),
            artist: "Daft Punk".into(),
            artists: vec!["Daft Punk".into()],
            album: "Discovery".into(),
            reference: None,
            duration: Some(224.0),
        }
    }

    #[test]
    fn itunes_matches_punctuation_variants_without_matching_remixes() {
        let response: ItunesResults = serde_json::from_str(r#"{"results":[
            {"trackName":"Harder Better Faster Stronger","artistName":"Daft Punk","collectionName":"Discovery",
             "releaseDate":"2001-02-26T08:00:00Z","trackTimeMillis":224000,"primaryGenreName":"Electronic"},
            {"trackName":"Harder Better Faster Stronger (Remix)","artistName":"Daft Punk","trackTimeMillis":224000}
        ]}"#).unwrap();
        let mut tracks = response.results.into_iter().map(Track::from);
        let mut tags = Tags::default();
        let song = tracks.next().unwrap();
        assert!(matches_identity(&song, &lookup()));
        assert!(!matches_identity(&tracks.next().unwrap(), &lookup()));
        song.fill(&mut tags, &mut DateOrigin::Track);
        assert_eq!(tags.release_date.as_deref(), Some("2001-02-26"));
        assert_eq!(tags.genres, ["Electronic"]);
    }

    #[test]
    fn musicbrainz_keeps_the_date_of_the_matching_release() {
        let result: BrainzResults = serde_json::from_str(
            r#"{"recordings":[{
            "title":"Harder, Better, Faster, Stronger", "length":224000,
            "artist-credit":[{"name":"Daft Punk"}], "first-release-date":"2001",
            "releases":[{"title":"Discovery","date":"2001-03-12","status":"Official"},
                        {"title":"Compilation","date":"2000-01-01","status":"Official"}],
            "tags":[{"name":"electronic","count":3},{"name":"unpopular","count":0}],
            "isrcs":["GBDUW0000065"]
        }]}"#,
        )
        .unwrap();
        let song = result
            .recordings
            .into_iter()
            .next()
            .unwrap()
            .track(&lookup());
        let mut tags = Tags::default();
        assert!(matches_identity(&song, &lookup()));
        song.fill(&mut tags, &mut DateOrigin::Track);
        assert_eq!(tags.release_date.as_deref(), Some("2001-03-12"));
        assert_eq!(tags.genres, ["electronic"]);
        assert_eq!(tags.isrc.as_deref(), Some("GBDUW0000065"));
    }

    #[test]
    fn matches_feat_variants_and_multi_artist_credits_without_matching_remixes() {
        let input = Lookup {
            title: "Despacito ft. Daddy Yankee".into(),
            artist: "Luis Fonsi".into(),
            artists: vec!["Luis Fonsi".into(), "LuisFonsiVEVO".into()],
            album: String::new(),
            reference: None,
            duration: Some(229.0),
        };
        let matched = Track {
            title: "Despacito (feat. Daddy Yankee)".into(),
            artists: Some(vec![Artist {
                name: "Luis Fonsi & Daddy Yankee".into(),
            }]),
            duration_ms: Some(229000),
            ..Track::default()
        };
        let remix = Track {
            title: "Despacito (Remix)".into(),
            artists: Some(vec![Artist {
                name: "Luis Fonsi & Daddy Yankee".into(),
            }]),
            duration_ms: Some(229000),
            ..Track::default()
        };
        assert!(matches_identity(&matched, &input));
        assert!(!matches_identity(&remix, &input));

        let slightly_longer = Track {
            title: "Despacito (feat. Daddy Yankee)".into(),
            artists: Some(vec![Artist {
                name: "Luis Fonsi & Daddy Yankee".into(),
            }]),
            duration_ms: Some(238_000),
            ..Track::default()
        };
        assert!(matches_identity(&slightly_longer, &input));
        assert!(matches_title_and_tight_duration(&matched, &input));
        assert!(!matches_title_and_tight_duration(&slightly_longer, &input));
    }

    #[test]
    fn deezer_track_and_album_payloads_map_to_full_catalog_metadata() {
        let search: DeezerSearchResults = serde_json::from_str(
            r#"{"data":[{
                "id":809,
                "title":"красивое",
                "duration":134,
                "artist":{"name":"cardinparis"},
                "album":{"id":901,"title":"красивое","cover_xl":"https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg"}
            }]}"#,
        )
        .unwrap();
        let mut track = Track::from(search.data.unwrap_or_default().into_iter().next().unwrap());
        let detail: DeezerTrackDetail = serde_json::from_str(
            r#"{
                "title":"красивое",
                "duration":134,
                "track_position":1,
                "disk_number":1,
                "release_date":"2026-11-13",
                "isrc":"RUAGW2647056",
                "contributors":[{"name":"cardinparis"},{"name":"LOVV66"}]
            }"#,
        )
        .unwrap();
        detail.apply_to(&mut track);
        let album: DeezerAlbumDetail = serde_json::from_str(
            r#"{
                "title":"красивое",
                "record_type":"single",
                "release_date":"2026-11-13",
                "artist":{"name":"cardinparis"},
                "cover_xl":"https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg",
                "genres":{"data":[{"name":"Rap/Hip Hop"}]}
            }"#,
        )
        .unwrap();
        album.apply_to(&mut track);

        let mut tags = Tags {
            name: "Video".into(),
            artists: vec!["Channel".into()],
            ..Tags::default()
        };
        let mut date_origin = DateOrigin::Track;
        track.apply(&mut tags, &mut date_origin, true);
        assert_eq!(tags.name, "красивое");
        assert_eq!(tags.artists, ["cardinparis", "LOVV66"]);
        assert_eq!(tags.album.as_deref(), Some("красивое"));
        assert_eq!(tags.album_artist.as_deref(), Some("cardinparis"));
        assert_eq!(tags.is_single, Some(true));
        assert_eq!(tags.release_date.as_deref(), Some("2026-11-13"));
        assert_eq!(tags.isrc.as_deref(), Some("RUAGW2647056"));
        assert_eq!(tags.genres, ["Rap/Hip Hop"]);
        assert_eq!(
            tags.cover_url.as_deref(),
            Some("https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg")
        );
    }
}

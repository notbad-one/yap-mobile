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
                ) && (input.duration.is_some() || input.reference.is_some())))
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
            return Ok(serde_json::to_string(&("metadata", source, 7, input))?);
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
                    let q_artist = query_artist_name(&input.artist);
                    let term = format!("{q_artist} {query_title}");
                    wait(next, &available, Duration::from_millis(250)).await?;
                    let response: DeezerSearchResults = self
                        .read(
                            self.send_with_retry(
                                || {
                                    self.client
                                        .get("https://api.deezer.com/search")
                                        .query(&[("q", term.as_str()), ("limit", "20")])
                                },
                                next,
                                &available,
                            )
                            .await?,
                        )
                        .await?;
                    if response.error.is_some() && response.data.is_none() {
                        return Err("Deezer search rate limited".into());
                    }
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
                        .filter(|(_, _, track)| matches_search_track(track, input))
                        .min_by_key(|(_, _, track)| {
                            (!matching_album(track, input), duration_diff_ms(track, input.duration))
                        });
                    if candidate.is_none() {
                        for alt in input
                            .artists
                            .iter()
                            .map(|a| query_artist_name(a))
                            .filter(|a| !a.is_empty() && !a.eq_ignore_ascii_case(&q_artist))
                            .take(2)
                        {
                            let alt_term = format!("{alt} {query_title}");
                            wait(next, &available, Duration::from_millis(250)).await?;
                            let response: DeezerSearchResults = self
                                .read(
                                    self.send_with_retry(
                                        || {
                                            self.client
                                                .get("https://api.deezer.com/search")
                                                .query(&[("q", alt_term.as_str()), ("limit", "20")])
                                        },
                                        next,
                                        &available,
                                    )
                                    .await?,
                                )
                                .await?;
                            if response.error.is_some() && response.data.is_none() {
                                return Err("Deezer search rate limited".into());
                            }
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
                                .filter(|(_, _, track)| matches_search_track(track, input))
                                .min_by_key(|(_, _, track)| {
                                    (!matching_album(track, input), duration_diff_ms(track, input.duration))
                                });
                            if candidate.is_some() {
                                break;
                            }
                        }
                    }
                }
                if candidate.is_none()
                    && !query_title.trim().is_empty()
                    && (input.duration.is_some() || input.reference.is_some())
                {
                    wait(next, &available, Duration::from_millis(250)).await?;
                    let response: DeezerSearchResults = self
                        .read(
                            self.send_with_retry(
                                || {
                                    self.client
                                        .get("https://api.deezer.com/search")
                                        .query(&[("q", query_title), ("limit", "20")])
                                },
                                next,
                                &available,
                            )
                            .await?,
                        )
                        .await?;
                    if response.error.is_some() && response.data.is_none() {
                        return Err("Deezer search rate limited".into());
                    }
                    let items = response
                        .data
                        .unwrap_or_default()
                        .into_iter()
                        .map(|song| {
                            let id = song.id;
                            let album_id = song.album.as_ref().map(|a| a.id);
                            let track = Track::from(song);
                            (id, album_id, track)
                        })
                        .collect::<Vec<_>>();
                    candidate = pick_title_fallback_candidate(items, |(_, _, track)| track, input);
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
                    let q_artist = query_artist_name(&input.artist);
                    let term = format!("{q_artist} {query_title}");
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
                        .filter(|(_, track)| matches_search_track(track, input))
                        .rev()
                        .max_by_key(|(_, track)| matching_album(track, input));

                    if candidate.is_none() {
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
                            .filter(|(_, track)| matches_search_track(track, input))
                            .rev()
                            .max_by_key(|(_, track)| matching_album(track, input));
                    }
                }
                if candidate.is_none()
                    && !query_title.trim().is_empty()
                    && (input.duration.is_some() || input.reference.is_some())
                {
                    let mut combined = Vec::new();
                    for country in [None, Some("RU")] {
                        wait(next, &available, Duration::from_millis(3100)).await?;
                        let response: ItunesResults = self
                            .read(
                                self.send_with_retry(
                                    || {
                                        let req = self
                                            .client
                                            .get("https://itunes.apple.com/search")
                                            .query(&[
                                                ("term", query_title),
                                                ("entity", "song"),
                                                ("limit", "20"),
                                            ]);
                                        if let Some(code) = country {
                                            req.query(&[("country", code)])
                                        } else {
                                            req
                                        }
                                    },
                                    next,
                                    &available,
                                )
                                .await?,
                            )
                            .await?;
                        combined.extend(
                            response
                                .results
                                .into_iter()
                                .map(|song| (song.collection_id, Track::from(song))),
                        );
                        let indexed: Vec<(usize, &Track)> = combined
                            .iter()
                            .enumerate()
                            .map(|(idx, (_, track))| (idx, track))
                            .collect();
                        if let Some((idx, _)) =
                            pick_title_fallback_candidate(indexed, |(_, track)| *track, input)
                        {
                            candidate = Some(combined.swap_remove(idx));
                            break;
                        }
                    }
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
                    let q_artist = query_artist_name(&input.artist);
                    let query = format!(
                        "recording:\"{}\" AND artist:\"{}\"",
                        quote(strip_feat(&input.title)),
                        quote(&q_artist)
                    );
                    let response: BrainzResults = self
                        .read(
                            self.send_with_retry(
                                || {
                                    self.client
                                        .get("https://musicbrainz.org/ws/2/recording/")
                                        .query(&[("query", query.as_str()), ("fmt", "json"), ("limit", "12")])
                                },
                                next,
                                &available,
                            )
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
                if found.is_none() && (input.duration.is_some() || input.reference.is_some()) {
                    wait(next, &available, REQUEST_INTERVAL).await?;
                    let query = format!("recording:\"{}\"", quote(strip_feat(&input.title)));
                    let response: BrainzResults = self
                        .read(
                            self.send_with_retry(
                                || {
                                    self.client
                                        .get("https://musicbrainz.org/ws/2/recording/")
                                        .query(&[("query", query.as_str()), ("fmt", "json"), ("limit", "12")])
                                },
                                next,
                                &available,
                            )
                            .await?,
                        )
                        .await?;
                    let items = response
                        .recordings
                        .into_iter()
                        .map(|recording| recording.track(input))
                        .collect::<Vec<_>>();
                    found = pick_title_fallback_candidate(items, |track| track, input);
                }
                Ok(found)
            }
            _ => Ok(None),
        }
    }

    async fn send_with_retry(
        &self,
        make: impl Fn() -> reqwest::RequestBuilder,
        next: &mut Option<Instant>,
        available: &(impl Fn() -> bool + Sync),
    ) -> LibraryResult<reqwest::Response> {
        let mut response = make().send().await?;
        if matches!(
            response.status(),
            StatusCode::TOO_MANY_REQUESTS | StatusCode::SERVICE_UNAVAILABLE
        ) {
            wait(next, available, Duration::from_millis(1600)).await?;
            response = make().send().await?;
        }
        Ok(response)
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

fn normalize_match_text(text: &str) -> String {
    text.chars()
        .filter(|character| character.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .map(|ch| if ch == 'ё' { 'е' } else { ch })
        .collect()
}

fn strip_feat(mut text: &str) -> &str {
    loop {
        let lower = text.to_lowercase();
        let mut cut = None;
        for sep in [
            " (feat.",
            " (feat ",
            " (ft.",
            " (ft ",
            " [feat.",
            " [feat ",
            " [ft.",
            " [ft ",
            " feat.",
            " feat ",
            " ft.",
            " ft ",
            " (with ",
            " [with ",
            " (при уч",
            " [при уч",
            " при уч. ",
            " (prod",
            " [prod",
            " (explicit)",
            " [explicit]",
            " (clean)",
            " [clean]",
        ] {
            if let Some(pos) = lower.find(sep) {
                if pos > 0 {
                    cut = Some(cut.map_or(pos, |best: usize| best.min(pos)));
                }
            }
        }
        let Some(pos) = cut else {
            break;
        };
        let trimmed = text[..pos].trim();
        if trimmed.is_empty() {
            break;
        }
        text = trimmed;
    }
    text
}

fn query_artist_name(artist: &str) -> String {
    let trimmed = artist.trim();
    let lower = trimmed.to_ascii_lowercase();
    for suffix in [
        " - topic",
        " — тема",
        " official",
        " vevo",
        " music",
        " records",
        " channel",
    ] {
        if lower.ends_with(suffix) {
            let cut = trimmed.len().saturating_sub(suffix.len());
            let stem = trimmed[..cut].trim();
            if stem.chars().count() >= 3 {
                return stem.to_owned();
            }
        }
    }
    if lower.ends_with("vevo") && trimmed.chars().count() > 6 {
        let cut = trimmed.len().saturating_sub(4);
        return trimmed[..cut].trim().to_owned();
    }
    trimmed.to_owned()
}
fn strip_channel_suffix(norm: &str) -> &str {
    for suffix in [
        "vevo",
        "official",
        "topic",
        "music",
        "records",
        "channel",
        "tv",
        "тема",
    ] {
        if let Some(stem) = norm.strip_suffix(suffix) {
            if stem.chars().count() >= 3 {
                return stem;
            }
        }
    }
    norm
}

fn push_artist_tokens(raw: &str, out: &mut Vec<String>) {
    let mut push = |value: &str| {
        let norm = normalize_match_text(value);
        if norm.is_empty() {
            return;
        }
        if !out.contains(&norm) {
            out.push(norm.clone());
        }
        let stripped = strip_channel_suffix(&norm);
        if stripped != norm {
            let owned = stripped.to_owned();
            if !out.contains(&owned) {
                out.push(owned);
            }
        }
    };
    push(raw);
    for segment in raw.split([',', ';', '&', '/']) {
        for part in split_collab_parts(segment) {
            push(part);
        }
    }
}

fn split_collab_parts(value: &str) -> Vec<&str> {
    let mut parts = vec![value];
    for sep in [
        " feat. ",
        " ft. ",
        " feat ",
        " ft ",
        " featuring ",
        " with ",
        " при уч. ",
        " при уч ",
        " x ",
        " × ",
        " vs. ",
        " vs ",
    ] {
        let mut next = Vec::new();
        for item in parts {
            let mut rest = item;
            loop {
                let lower = rest.to_lowercase();
                if let Some(byte_pos) = lower.find(sep) {
                    if rest.is_char_boundary(byte_pos)
                        && rest.is_char_boundary(byte_pos + sep.len())
                    {
                        next.push(&rest[..byte_pos]);
                        rest = &rest[byte_pos + sep.len()..];
                        continue;
                    }
                }
                next.push(rest);
                break;
            }
        }
        parts = next;
    }
    parts
}

fn artists_match_any(candidate: Option<&Vec<Artist>>, expected: &[String]) -> bool {
    let Some(artists) = candidate else {
        return false;
    };
    let mut expected_tokens = Vec::new();
    for item in expected {
        push_artist_tokens(item, &mut expected_tokens);
    }
    if expected_tokens.is_empty() {
        return false;
    }
    artists.iter().any(|artist| {
        let mut actual_tokens = Vec::new();
        push_artist_tokens(&artist.name, &mut actual_tokens);
        actual_tokens
            .iter()
            .any(|token| expected_tokens.contains(token))
    })
}

pub(super) fn artists_agree(track: &Track, known_artists: &[String]) -> bool {
    if known_artists.is_empty() {
        return true;
    }
    artists_match_any(track.artists.as_ref(), known_artists)
}

pub(super) fn titles_agree(track: &Track, expected_title: &str) -> bool {
    let track_title = normalize_match_text(&track.title);
    let expected = normalize_match_text(expected_title);
    let base_track = normalize_match_text(strip_feat(&track.title));
    let base_expected = normalize_match_text(strip_feat(expected_title));
    (!expected.is_empty() && track_title == expected)
        || (!base_expected.is_empty() && base_track == base_expected)
}

fn matches_identity(track: &Track, input: &Lookup) -> bool {
    let title_matches = titles_agree(track, &input.title);
    let mut expected = Vec::new();
    if !input.artist.trim().is_empty() {
        expected.push(input.artist.clone());
    }
    for candidate in &input.artists {
        if !candidate.trim().is_empty() && !expected.iter().any(|e| e == candidate) {
            expected.push(candidate.clone());
        }
    }
    let artist_matches = artists_match_any(track.artists.as_ref(), &expected);

    title_matches
        && artist_matches
        && (input.duration.is_none()
            || track.duration_ms.is_none()
            || track.matches_duration_within(input.duration, 15.0))
}

fn titles_equivalent(track: &Track, input: &Lookup) -> bool {
    titles_agree(track, &input.title)
}

fn matches_title_and_tight_duration(track: &Track, input: &Lookup) -> bool {
    titles_equivalent(track, input) && track.matches_duration_within(input.duration, 4.0)
}

fn unattributed_title_allowed(input: &Lookup) -> bool {
    input.duration.is_some()
        && (input.artist.trim().is_empty() || input.artist_is_channel)
        && normalize_match_text(strip_feat(&input.title)).chars().count() >= 4
}

fn matches_swapped_identity(track: &Track, input: &Lookup) -> bool {
    if input.reference.is_none() || input.artist.trim().is_empty() {
        return false;
    }
    let title_is_input_artist = titles_agree(track, &input.artist);
    let artist_is_input_title = artists_match_any(track.artists.as_ref(), &[input.title.clone()]);
    title_is_input_artist
        && artist_is_input_title
        && (input.duration.is_none()
            || track.duration_ms.is_none()
            || track.matches_duration_within(input.duration, 15.0))
}

fn matches_search_track(track: &Track, input: &Lookup) -> bool {
    matches_identity(track, input) || matches_swapped_identity(track, input)
}

fn is_tribute_artist(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [
        "karaoke",
        "tribute",
        "made famous",
        "lullaby",
        "8-bit",
        "cover band",
        "soundalike",
    ]
    .iter()
    .any(|word| lower.contains(word))
}

fn primary_artist_key(track: &Track) -> Option<String> {
    let name = track
        .artists
        .as_ref()?
        .first()
        .map(|artist| artist.name.trim())
        .filter(|name| !name.is_empty())?;
    let lead = name
        .split([',', ';', '&', '/'])
        .next()
        .and_then(|part| split_collab_parts(part).into_iter().next())
        .unwrap_or(name);
    let norm = normalize_match_text(lead);
    let key = strip_channel_suffix(&norm).to_owned();
    (!key.is_empty()).then_some(key)
}

fn pick_title_fallback_candidate<T>(
    items: Vec<T>,
    track_of: impl Fn(&T) -> &Track,
    input: &Lookup,
) -> Option<T> {
    let mut exact = Vec::new();
    let mut unattributed = Vec::new();
    let allow_unattributed = unattributed_title_allowed(input);
    for (rank, item) in items.into_iter().enumerate() {
        let track = track_of(&item);
        if matches_search_track(track, input) {
            exact.push((rank, item));
        } else if allow_unattributed
            && titles_equivalent(track, input)
            && track.matches_duration_within(input.duration, 4.0)
            && primary_artist_key(track).is_some()
            && track
                .artists
                .as_ref()
                .is_none_or(|artists| !artists.iter().any(|a| is_tribute_artist(&a.name)))
        {
            unattributed.push((rank, item));
        }
    }
    if !exact.is_empty() {
        return exact
            .into_iter()
            .min_by_key(|(rank, item)| {
                let track = track_of(item);
                (
                    !matching_album(track, input),
                    !matches_title_and_tight_duration(track, input),
                    duration_diff_ms(track, input.duration),
                    *rank,
                )
            })
            .map(|(_, item)| item);
    }
    if !allow_unattributed || unattributed.is_empty() {
        return None;
    }
    let tight: Vec<_> = unattributed
        .iter()
        .filter(|(_, item)| track_of(item).matches_duration_within(input.duration, 2.5))
        .collect();
    let pool: Vec<_> = if !tight.is_empty() {
        tight
    } else {
        unattributed.iter().collect()
    };
    let mut distinct = std::collections::HashSet::new();
    for &(_, item) in &pool {
        if let Some(key) = primary_artist_key(track_of(item)) {
            distinct.insert(key);
        }
    }
    if distinct.len() == 1 {
        let best_idx = pool
            .iter()
            .min_by_key(|pair| {
                let (rank, item) = *pair;
                let track = track_of(item);
                (
                    !matching_album(track, input),
                    duration_diff_ms(track, input.duration),
                    *rank,
                )
            })
            .map(|(rank, _)| *rank)?;
        return unattributed
            .into_iter()
            .find(|(rank, _)| *rank == best_idx)
            .map(|(_, item)| item);
    }
    // If multiple real artists appear, accept only when one artist wins strictly on duration.
    let mut ranked_artists = std::collections::HashMap::<String, u64>::new();
    let mut best_rank_for_artist = std::collections::HashMap::<String, usize>::new();
    for &(rank, ref item) in &pool {
        let track = track_of(item);
        let Some(key) = primary_artist_key(track) else {
            continue;
        };
        let diff = duration_diff_ms(track, input.duration);
        let entry = ranked_artists.entry(key.clone()).or_insert(u64::MAX);
        if diff < *entry {
            *entry = diff;
            best_rank_for_artist.insert(key, *rank);
        }
    }
    let mut ordered: Vec<(String, u64)> = ranked_artists.into_iter().collect();
    ordered.sort_by_key(|(_, diff)| *diff);
    let (winner_key, winner_diff) = ordered.first()?;
    let second_diff = ordered.get(1).map_or(u64::MAX, |(_, d)| *d);
    if *winner_diff <= 1500 && second_diff >= winner_diff.saturating_add(1500) {
        let target_rank = *best_rank_for_artist.get(winner_key)?;
        return unattributed
            .into_iter()
            .find(|(rank, _)| *rank == target_rank)
            .map(|(_, item)| item);
    }
    None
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

#[derive(Deserialize)]
struct DeezerSearchResults {
    #[serde(default)]
    data: Option<Vec<DeezerSearchTrack>>,
    #[serde(default)]
    error: Option<serde_json::Value>,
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
            artist_is_channel: false,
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
            artist_is_channel: false,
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

    #[test]
    fn rejects_substring_artist_false_positives_and_ambiguous_title_fallbacks() {
        let macan_lookup = Lookup {
            title: "Asphalt 8".into(),
            artist: "Macan".into(),
            artists: vec!["Macan".into()],
            artist_is_channel: false,
            album: String::new(),
            reference: None,
            duration: Some(150.0),
        };
        let one_letter_artist = Track {
            title: "Asphalt 8".into(),
            artists: Some(vec![Artist { name: "M".into() }]),
            duration_ms: Some(150_000),
            ..Track::default()
        };
        assert!(!matches_identity(&one_letter_artist, &macan_lookup));

        let oxxxymiron_lookup = Lookup {
            title: "Город под подошвой".into(),
            artist: "Oxxxymiron".into(),
            artists: vec!["Oxxxymiron".into()],
            artist_is_channel: false,
            album: String::new(),
            reference: None,
            duration: Some(246.0),
        };
        let partial_artist = Track {
            title: "Город под подошвой".into(),
            artists: Some(vec![Artist {
                name: "Miron".into(),
            }]),
            duration_ms: Some(246_000),
            ..Track::default()
        };
        assert!(!matches_identity(&partial_artist, &oxxxymiron_lookup));

        let official_channel_match = Track {
            title: "Город под подошвой".into(),
            artists: Some(vec![Artist {
                name: "OxxxymironOfficial".into(),
            }]),
            duration_ms: Some(246_000),
            ..Track::default()
        };
        assert!(matches_identity(&official_channel_match, &oxxxymiron_lookup));

        // Unattributed title fallback must reject short titles, parsed non-channel artists, and ambiguous hits.
        let ambiguous_channel = Lookup {
            title: "Beautiful Song Title".into(),
            artist: "RandomFanChannel".into(),
            artists: vec!["RandomFanChannel".into()],
            artist_is_channel: true,
            album: String::new(),
            reference: Some(("youtube_id", "abc12345678".into())),
            duration: Some(180.0),
        };
        let make_track = |artist: &str, ms: u64| Track {
            title: "Beautiful Song Title".into(),
            artists: Some(vec![Artist {
                name: artist.into(),
            }]),
            duration_ms: Some(ms),
            ..Track::default()
        };
        assert!(pick_title_fallback_candidate(
            vec![make_track("Artist A", 180_000), make_track("Artist B", 181_000)],
            |t| t,
            &ambiguous_channel
        )
        .is_none());
        let unique = pick_title_fallback_candidate(
            vec![make_track("Artist A", 180_000)],
            |t| t,
            &ambiguous_channel,
        );
        assert!(unique.is_some());

        // Real parsed local/title artist must never be replaced by another artist via title fallback.
        let parsed_artist_lookup = Lookup {
            artist: "Explicit Artist".into(),
            artists: vec!["Explicit Artist".into()],
            artist_is_channel: false,
            ..ambiguous_channel
        };
        assert!(pick_title_fallback_candidate(
            vec![make_track("Artist A", 180_000)],
            |t| t,
            &parsed_artist_lookup
        )
        .is_none());
    }

    #[test]
    fn matches_cyrillic_yo_variants_with_credits_and_tight_unambiguous_channel_fallback() {
        let yt_lookup = Lookup {
            title: "Всё равно (with Artist)".into(),
            artist: "WrongChannelUploader".into(),
            artists: vec!["WrongChannelUploader".into()],
            artist_is_channel: true,
            album: String::new(),
            reference: Some(("youtube_id", "abc12345678".into())),
            duration: Some(180.0),
        };
        let make_remote = |ms: u64| Track {
            title: "Все равно (feat. Guest)".into(),
            artists: Some(vec![Artist {
                name: "Real Artist".into(),
            }]),
            duration_ms: Some(ms),
            ..Track::default()
        };
        assert!(
            pick_title_fallback_candidate(vec![make_remote(181_500)], |t| t, &yt_lookup).is_some()
        );
        assert!(
            pick_title_fallback_candidate(vec![make_remote(189_000)], |t| t, &yt_lookup).is_none()
        );
        // Unique tight duration winner (<= 1.5s diff vs competing >= 3.0s diff) beats unrelated artist.
        let competing = Track {
            title: "Все равно (feat. Guest)".into(),
            artists: Some(vec![Artist {
                name: "Cover Band".into(),
            }]),
            duration_ms: Some(183_800),
            ..Track::default()
        };
        assert!(pick_title_fallback_candidate(
            vec![make_remote(180_500), competing],
            |t| t,
            &yt_lookup
        )
        .is_some());

        let yo_artist_lookup = Lookup {
            title: "Всё равно".into(),
            artist: "Ёлка".into(),
            artists: vec!["Ёлка".into()],
            artist_is_channel: false,
            album: String::new(),
            reference: None,
            duration: Some(180.0),
        };
        let ye_remote = Track {
            title: "Все равно".into(),
            artists: Some(vec![Artist {
                name: "Елка".into(),
            }]),
            duration_ms: Some(180_000),
            ..Track::default()
        };
        assert!(matches_identity(&ye_remote, &yo_artist_lookup));

        let quota_json: DeezerSearchResults = serde_json::from_str(
            r#"{"error":{"type":"Exception","message":"Quota limit exceeded","code":4}}"#,
        )
        .unwrap();
        assert!(quota_json.error.is_some());
        assert!(quota_json.data.is_none());
    }
}

use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};

use reqwest::{Client, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tempfile::TempPath;
use tokio::{
    io::AsyncWriteExt,
    sync::watch,
    time::{sleep, timeout},
};

use super::{
    downloads::{DownloadProgress, JobPhase},
    search::{thumbnail_url, SearchResult},
    source_video_url, valid_video_id, YtDlpError,
};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);
const POLL_TIMEOUT: Duration = Duration::from_secs(180);
const POLL_INTERVAL: Duration = Duration::from_millis(800);
const STREAM_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const SEARCH_LIMIT: usize = 16;
const MAX_COVER_SIZE: usize = 2 * 1024 * 1024;
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SAVENOW_HOSTS: &[&str] = &["p.savenow.to", "p.lbserver.xyz"];
const SAVENOW_API_KEY: &str = "dfcb6d76f2f6a9894gjkege8a4ab232222";
const SOUNDCLOUDRIPS_ORIGIN: &str = "https://soundcloudrips.com";
const SOUNDCLOUDRIPS_REFERER: &str = "https://soundcloudrips.com/";

pub(crate) const SOUNDCLOUDRIPS_FORMATS: &[&str] =
    &["mp3", "m4a", "flac", "wav", "opus", "ogg", "aac", "webm"];

static HTTP_CLIENT: OnceLock<Client> = OnceLock::new();

fn http_client() -> Result<&'static Client, YtDlpError> {
    if let Some(client) = HTTP_CLIENT.get() {
        return Ok(client);
    }
    let client = Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(12))
        .build()
        .map_err(|_| YtDlpError::RequestFailed)?;
    Ok(HTTP_CLIENT.get_or_init(|| client))
}

pub(crate) fn normalize_savenow_format(format: Option<&str>) -> &'static str {
    let raw = format.unwrap_or("mp3").trim();
    SOUNDCLOUDRIPS_FORMATS
        .iter()
        .copied()
        .find(|candidate| candidate.eq_ignore_ascii_case(raw))
        .unwrap_or("mp3")
}

fn parse_duration_seconds(text: &str) -> Option<f64> {
    let text = text.trim();
    if text.is_empty() || text.eq_ignore_ascii_case("live") {
        return None;
    }
    let parts = text
        .split(':')
        .map(|part| part.trim().parse::<u64>().ok())
        .collect::<Option<Vec<_>>>()?;
    let seconds = match parts.as_slice() {
        [minutes, secs] => minutes * 60 + secs,
        [hours, minutes, secs] => hours * 3600 + minutes * 60 + secs,
        _ => return None,
    };
    (seconds > 0).then_some(seconds as f64)
}

fn extract_runs_text(value: &Value) -> Option<String> {
    if let Some(simple) = value.get("simpleText").and_then(Value::as_str) {
        let trimmed = simple.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_owned());
        }
    }
    let runs = value.get("runs")?.as_array()?;
    let mut joined = String::new();
    for run in runs {
        if let Some(text) = run.get("text").and_then(Value::as_str) {
            joined.push_str(text);
        }
    }
    let trimmed = joined.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

fn best_yt_thumbnail(value: &Value, video_id: &str) -> String {
    let picked = value
        .get("thumbnails")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let url = item.get("url").and_then(Value::as_str)?;
            if !thumbnail_url(url) {
                return None;
            }
            let w = item.get("width").and_then(Value::as_u64).unwrap_or(0);
            let h = item.get("height").and_then(Value::as_u64).unwrap_or(0);
            Some((w * h, url))
        })
        .max_by_key(|(area, _)| *area)
        .map(|(_, url)| url.to_owned());
    picked.unwrap_or_else(|| format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"))
}

fn clean_channel_name(raw: &str) -> String {
    raw.trim()
        .strip_suffix(" - Topic")
        .or_else(|| raw.trim().strip_suffix(" — тема"))
        .unwrap_or(raw.trim())
        .to_owned()
}

fn collect_video_renderers<'a>(node: &'a Value, out: &mut Vec<&'a Value>) {
    match node {
        Value::Object(map) => {
            if let Some(renderer) = map.get("videoRenderer") {
                out.push(renderer);
                return;
            }
            for child in map.values() {
                collect_video_renderers(child, out);
            }
        }
        Value::Array(items) => {
            for child in items {
                collect_video_renderers(child, out);
            }
        }
        _ => {}
    }
}

fn search_result_from_renderer(renderer: &Value) -> Option<SearchResult> {
    let id = renderer.get("videoId").and_then(Value::as_str)?.trim();
    if !valid_video_id(id) {
        return None;
    }
    let raw_title = extract_runs_text(renderer.get("title")?)?;
    let duration_text = renderer
        .get("lengthText")
        .and_then(extract_runs_text);
    let duration = duration_text.as_deref().and_then(parse_duration_seconds)?;
    let channel = renderer
        .get("ownerText")
        .or_else(|| renderer.get("longBylineText"))
        .or_else(|| renderer.get("shortBylineText"))
        .and_then(extract_runs_text)
        .map(|name| clean_channel_name(&name));

    let clip_title = super::music_metadata::has_clip_label(&raw_title);
    let mut artists = Vec::new();
    let title = super::music_metadata::normalize(&raw_title, &mut artists);
    let artist = if artists.is_empty() {
        channel
    } else {
        Some(artists.join(", "))
    };
    let thumbnail = renderer
        .get("thumbnail")
        .map(|thumb| best_yt_thumbnail(thumb, id))
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"));

    Some(SearchResult {
        id: id.to_owned(),
        title,
        artist,
        duration: Some(duration),
        thumbnail: Some(thumbnail),
        video_available: Some(false),
        clip_title,
    })
}

pub(crate) async fn search_youtube(
    query: &str,
    direct_id: Option<&str>,
) -> Result<Vec<SearchResult>, YtDlpError> {
    let client = http_client()?;
    if let Some(video_id) = direct_id {
        let player = fetch_youtube_player(client, video_id).await?;
        let mut artists = Vec::new();
        let clip_title = super::music_metadata::has_clip_label(&player.title);
        let title = super::music_metadata::normalize(&player.title, &mut artists);
        let artist = if !artists.is_empty() {
            Some(artists.join(", "))
        } else {
            player.author
        };
        return Ok(vec![SearchResult {
            id: player.video_id,
            title,
            artist,
            duration: player.duration,
            thumbnail: player.thumbnail,
            video_available: Some(false),
            clip_title,
        }]);
    }

    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20250101.00.00",
                "hl": "ru",
                "gl": "RU"
            }
        },
        "query": query
    });
    let body_bytes = serde_json::to_vec(&body).map_err(|_| YtDlpError::RequestFailed)?;
    let response = timeout(
        REQUEST_TIMEOUT,
        client
            .post("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
            .header("Content-Type", "application/json")
            .body(body_bytes)
            .send(),
    )
    .await
    .map_err(|_| YtDlpError::TimedOut)?
    .map_err(|_| YtDlpError::RequestFailed)?;

    if !response.status().is_success() {
        return Err(YtDlpError::RequestFailed);
    }
    let bytes = timeout(REQUEST_TIMEOUT, response.bytes())
        .await
        .map_err(|_| YtDlpError::TimedOut)?
        .map_err(|_| YtDlpError::RequestFailed)?;
    let root: Value = serde_json::from_slice(&bytes).map_err(|_| YtDlpError::RequestFailed)?;

    let mut renderers = Vec::new();
    collect_video_renderers(&root, &mut renderers);
    let mut seen = HashSet::new();
    let mut results = Vec::new();
    for renderer in renderers {
        if let Some(item) = search_result_from_renderer(renderer) {
            if seen.insert(item.id.clone()) {
                results.push(item);
                if results.len() >= SEARCH_LIMIT {
                    break;
                }
            }
        }
    }
    Ok(results)
}

#[derive(Clone)]
struct AudioStream {
    url: String,
    ext: &'static str,
}

#[derive(Clone, Copy)]
struct InnertubeClient {
    user_agent: &'static str,
    context: &'static str,
}

const INNERTUBE_CLIENTS: &[InnertubeClient] = &[
    InnertubeClient {
        user_agent: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_0 like Mac OS X;)",
        context: "IOS",
    },
    InnertubeClient {
        user_agent: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
        context: "ANDROID",
    },
];

impl InnertubeClient {
    fn payload(self, video_id: &str) -> Value {
        if self.context == "ANDROID" {
            json!({
                "context": {
                    "client": {
                        "clientName": "ANDROID",
                        "clientVersion": "20.10.38",
                        "androidSdkVersion": 34,
                        "osName": "Android",
                        "osVersion": "14",
                        "hl": "en",
                        "gl": "US"
                    }
                },
                "videoId": video_id,
                "playbackContext": {
                    "contentPlaybackContext": {
                        "html5Preference": "HTML5_PREF_WANTS"
                    }
                },
                "contentCheckOk": true,
                "racyCheckOk": true
            })
        } else {
            json!({
                "context": {
                    "client": {
                        "clientName": "IOS",
                        "clientVersion": "20.10.4",
                        "deviceMake": "Apple",
                        "deviceModel": "iPhone16,2",
                        "osName": "iPhone",
                        "osVersion": "18.3.0.22D63",
                        "hl": "en",
                        "gl": "US"
                    }
                },
                "videoId": video_id
            })
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct TopicMetadata {
    track: String,
    artists: Vec<String>,
    album: Option<String>,
    release_year: Option<u16>,
}

fn parse_topic_description(description: &str) -> Option<TopicMetadata> {
    let mut paragraphs: Vec<Vec<&str>> = Vec::new();
    let mut current: Vec<&str> = Vec::new();
    for line in description.lines().map(str::trim) {
        if line.is_empty() {
            if !current.is_empty() {
                paragraphs.push(std::mem::take(&mut current));
            }
        } else {
            current.push(line);
        }
    }
    if !current.is_empty() {
        paragraphs.push(current);
    }
    let header = paragraphs.first()?.first()?;
    if !header.to_ascii_lowercase().starts_with("provided to youtube") {
        return None;
    }
    let track_line = paragraphs.get(1)?.first()?;
    let mut parts = track_line
        .split(" · ")
        .map(str::trim)
        .filter(|part| !part.is_empty());
    let track = parts.next()?.to_owned();
    let artists: Vec<String> = parts.map(str::to_owned).collect();
    if track.is_empty() || artists.is_empty() {
        return None;
    }
    let album = paragraphs
        .get(2)
        .and_then(|lines| lines.first().copied())
        .filter(|line| {
            !line.starts_with('℗')
                && !line.starts_with('©')
                && !line.starts_with("Released on:")
                && !line.starts_with("Auto-generated by YouTube")
                && !line.contains(": ")
        })
        .map(str::to_owned);
    let mut release_year = None;
    for paragraph in paragraphs.iter().skip(2) {
        for line in paragraph {
            if let Some(date) = line.strip_prefix("Released on:").map(str::trim) {
                if let Some(year) = date
                    .get(..4)
                    .and_then(|y| y.parse::<u16>().ok())
                    .filter(|&y| (1900..=2100).contains(&y))
                {
                    release_year = Some(year);
                    break;
                }
            }
            if release_year.is_none() && (line.starts_with('℗') || line.starts_with('©')) {
                release_year = line
                    .split_whitespace()
                    .find_map(|tok| tok.parse::<u16>().ok())
                    .filter(|&y| (1900..=2100).contains(&y));
            }
        }
        if release_year.is_some() {
            break;
        }
    }
    Some(TopicMetadata {
        track,
        artists,
        album,
        release_year,
    })
}

struct YouTubePlayerInfo {
    video_id: String,
    title: String,
    author: Option<String>,
    duration: Option<f64>,
    thumbnail: Option<String>,
    topic: Option<TopicMetadata>,
    streams: Vec<AudioStream>,
}

async fn fetch_youtube_player(
    client: &Client,
    video_id: &str,
) -> Result<YouTubePlayerInfo, YtDlpError> {
    fetch_youtube_player_with_client(client, video_id, INNERTUBE_CLIENTS[0]).await
}

async fn fetch_youtube_player_with_client(
    client: &Client,
    video_id: &str,
    innertube: InnertubeClient,
) -> Result<YouTubePlayerInfo, YtDlpError> {
    let body = innertube.payload(video_id);
    let body_bytes = serde_json::to_vec(&body).map_err(|_| YtDlpError::DownloadFailed)?;
    let response = timeout(
        REQUEST_TIMEOUT,
        client
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("Content-Type", "application/json")
            .header("User-Agent", innertube.user_agent)
            .body(body_bytes)
            .send(),
    )
    .await
    .map_err(|_| YtDlpError::TimedOut)?
    .map_err(|_| YtDlpError::RequestFailed)?;

    if !response.status().is_success() {
        return Err(YtDlpError::DownloadFailed);
    }
    let bytes = timeout(REQUEST_TIMEOUT, response.bytes())
        .await
        .map_err(|_| YtDlpError::TimedOut)?
        .map_err(|_| YtDlpError::DownloadFailed)?;
    let root: Value = serde_json::from_slice(&bytes).map_err(|_| YtDlpError::DownloadFailed)?;

    if let Some(status) = root.pointer("/playabilityStatus/status").and_then(Value::as_str) {
        if status == "LOGIN_REQUIRED" {
            let reason = root
                .pointer("/playabilityStatus/reason")
                .and_then(Value::as_str)
                .unwrap_or("");
            if reason.to_ascii_lowercase().contains("age") {
                return Err(YtDlpError::AgeRestricted);
            }
            return Err(YtDlpError::DownloadFailed);
        }
        if status == "ERROR" || status == "UNPLAYABLE" {
            return Err(YtDlpError::DownloadFailed);
        }
    }

    let details = root.get("videoDetails").unwrap_or(&Value::Null);
    let title = details
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .unwrap_or(video_id)
        .to_owned();
    let author = details
        .get("author")
        .and_then(Value::as_str)
        .map(clean_channel_name)
        .filter(|s| !s.is_empty());
    let duration = details
        .get("lengthSeconds")
        .and_then(Value::as_str)
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|d| d.is_finite() && *d > 0.0);
    let thumbnail = details
        .get("thumbnail")
        .map(|thumb| best_yt_thumbnail(thumb, video_id))
        .or_else(|| Some(format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")));
    let topic = details
        .get("shortDescription")
        .and_then(Value::as_str)
        .and_then(parse_topic_description);

    let streams = pick_audio_streams(root.pointer("/streamingData/adaptiveFormats"));

    Ok(YouTubePlayerInfo {
        video_id: video_id.to_owned(),
        title,
        author,
        duration,
        thumbnail,
        topic,
        streams,
    })
}

fn pick_audio_streams(formats: Option<&Value>) -> Vec<AudioStream> {
    let Some(formats) = formats.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut ranked: Vec<(u8, u64, AudioStream)> = Vec::new();
    for item in formats {
        let Some(mime) = item.get("mimeType").and_then(Value::as_str) else {
            continue;
        };
        if !mime.starts_with("audio/") {
            continue;
        }
        let Some(url) = item.get("url").and_then(Value::as_str) else {
            continue;
        };
        let (priority, ext) = if mime.starts_with("audio/mp4") {
            (2u8, "m4a")
        } else if mime.starts_with("audio/webm") {
            (1u8, "webm")
        } else {
            continue;
        };
        let bitrate = item.get("bitrate").and_then(Value::as_u64).unwrap_or(0);
        ranked.push((
            priority,
            bitrate,
            AudioStream {
                url: url.to_owned(),
                ext,
            },
        ));
    }
    ranked.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)));
    ranked.into_iter().map(|(_, _, stream)| stream).collect()
}

async fn write_stage_metadata(
    client: &Client,
    stage: &Path,
    video_id: &str,
    title: &str,
    author: Option<&str>,
    thumbnail: Option<&str>,
    topic: Option<&TopicMetadata>,
) {
    let mut info = serde_json::Map::new();
    info.insert("id".into(), json!(video_id));
    info.insert("title".into(), json!(title));
    if let Some(author) = author {
        info.insert("uploader".into(), json!(author));
    }
    if let Some(topic) = topic {
        info.insert("track".into(), json!(topic.track));
        info.insert("artists".into(), json!(topic.artists));
        if let Some(album) = &topic.album {
            info.insert("album".into(), json!(album));
        }
        if let Some(lead) = topic.artists.first() {
            info.insert("album_artist".into(), json!(lead));
        }
        if let Some(year) = topic.release_year {
            info.insert("release_year".into(), json!(year));
        }
    }
    if let Ok(bytes) = serde_json::to_vec(&Value::Object(info)) {
        let _ = tokio::fs::write(stage.join("source.info.json"), bytes).await;
    }

    let thumb_url = thumbnail
        .filter(|u| thumbnail_url(u))
        .map(str::to_owned)
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"));
    if let Ok(Ok(response)) = timeout(Duration::from_secs(10), client.get(&thumb_url).send()).await {
        if response.status().is_success() {
            if let Ok(Ok(bytes)) = timeout(Duration::from_secs(10), response.bytes()).await {
                if bytes.len() <= MAX_COVER_SIZE {
                    let ext = if bytes.starts_with(b"\xff\xd8\xff") {
                        Some("jpg")
                    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                        Some("png")
                    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
                        Some("webp")
                    } else {
                        None
                    };
                    if let Some(ext) = ext {
                        let _ = tokio::fs::write(stage.join(format!("cover.{ext}")), bytes).await;
                    }
                }
            }
        }
    }
}

async fn wait_for_cancel(cancelled: &mut watch::Receiver<JobPhase>) {
    loop {
        if *cancelled.borrow() == JobPhase::Cancelled {
            return;
        }
        if cancelled.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}

async fn stream_to_file(
    mut response: reqwest::Response,
    target_path: &Path,
    cancelled: &mut watch::Receiver<JobPhase>,
    progress: &Channel<DownloadProgress>,
    percent_offset: f64,
    percent_scale: f64,
    byte_limit: Option<u64>,
) -> Result<(), YtDlpError> {
    if !response.status().is_success() {
        return Err(YtDlpError::DownloadFailed);
    }
    let total = response.content_length();
    let mut file = tokio::fs::File::create(target_path)
        .await
        .map_err(|_| YtDlpError::DownloadFailed)?;
    let mut downloaded: u64 = 0;
    let mut last_reported_percent: i64 = -1;

    loop {
        let next = tokio::select! {
            biased;
            _ = wait_for_cancel(cancelled) => return Err(YtDlpError::DownloadCancelled),
            chunk = timeout(Duration::from_secs(30), response.chunk()) => {
                chunk.map_err(|_| YtDlpError::DownloadTimedOut)?
                    .map_err(|_| YtDlpError::DownloadFailed)?
            }
        };
        let Some(chunk) = next else {
            break;
        };
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if let Some(limit) = byte_limit {
            if downloaded > limit {
                return Err(YtDlpError::PreviewTooLarge);
            }
        }
        file.write_all(&chunk)
            .await
            .map_err(|_| YtDlpError::DownloadFailed)?;

        if let Some(total) = total.filter(|t| *t > 0) {
            let fraction = (downloaded as f64 / total as f64).clamp(0.0, 1.0);
            let pct = (percent_offset + fraction * percent_scale).clamp(0.0, 100.0);
            let rounded = pct.floor() as i64;
            if rounded != last_reported_percent {
                last_reported_percent = rounded;
                let _ = progress.send(DownloadProgress::Downloading { percent: Some(pct) });
            }
        } else if last_reported_percent < 0 {
            last_reported_percent = 0;
            let _ = progress.send(DownloadProgress::Downloading { percent: None });
        }
    }

    file.flush().await.map_err(|_| YtDlpError::DownloadFailed)?;
    if downloaded == 0 {
        return Err(YtDlpError::DownloadFailed);
    }
    Ok(())
}

async fn try_direct_youtube_download(
    client: &Client,
    stage: &Path,
    video_id: &str,
    cancelled: &mut watch::Receiver<JobPhase>,
    progress: &Channel<DownloadProgress>,
) -> Result<(PathBuf, Option<YouTubePlayerInfo>), (YtDlpError, Option<YouTubePlayerInfo>)> {
    let mut meta_hint: Option<YouTubePlayerInfo> = None;
    let mut last_error = YtDlpError::DownloadFailed;

    for &innertube in INNERTUBE_CLIENTS {
        let player = tokio::select! {
            biased;
            _ = wait_for_cancel(cancelled) => return Err((YtDlpError::DownloadCancelled, meta_hint)),
            res = fetch_youtube_player_with_client(client, video_id, innertube) => res,
        };
        let player = match player {
            Ok(info) => info,
            Err(YtDlpError::DownloadCancelled) => {
                return Err((YtDlpError::DownloadCancelled, meta_hint));
            }
            Err(err) => {
                last_error = err;
                continue;
            }
        };

        let streams = player.streams.clone();
        if meta_hint.is_none() {
            meta_hint = Some(YouTubePlayerInfo {
                video_id: player.video_id.clone(),
                title: player.title.clone(),
                author: player.author.clone(),
                duration: player.duration,
                thumbnail: player.thumbnail.clone(),
                topic: player.topic.clone(),
                streams: Vec::new(),
            });
        }
        if streams.is_empty() {
            last_error = YtDlpError::DownloadFailed;
            continue;
        }

        for stream in streams {
            let filename = format!("audio.{}", stream.ext);
            let target = stage.join(&filename);
            let response = tokio::select! {
                biased;
                _ = wait_for_cancel(cancelled) => return Err((YtDlpError::DownloadCancelled, meta_hint)),
                res = timeout(
                    STREAM_TIMEOUT,
                    client
                        .get(&stream.url)
                        .header("User-Agent", innertube.user_agent)
                        .send(),
                ) => match res {
                    Ok(Ok(resp)) => resp,
                    Ok(Err(_)) => {
                        last_error = YtDlpError::DownloadFailed;
                        continue;
                    }
                    Err(_) => {
                        last_error = YtDlpError::DownloadTimedOut;
                        continue;
                    }
                },
            };

            if !response.status().is_success() {
                last_error = YtDlpError::DownloadFailed;
                continue;
            }

            let _ = progress.send(DownloadProgress::Downloading { percent: Some(0.0) });
            match stream_to_file(response, &target, cancelled, progress, 0.0, 100.0, None).await {
                Ok(()) => {
                    if let Some(meta) = meta_hint.as_ref() {
                        write_stage_metadata(
                            client,
                            stage,
                            video_id,
                            &meta.title,
                            meta.author.as_deref(),
                            meta.thumbnail.as_deref(),
                            meta.topic.as_ref(),
                        )
                        .await;
                    }
                    let _ = progress.send(DownloadProgress::Processing);
                    return Ok((PathBuf::from(filename), meta_hint));
                }
                Err(YtDlpError::DownloadCancelled) => {
                    let _ = tokio::fs::remove_file(&target).await;
                    return Err((YtDlpError::DownloadCancelled, meta_hint));
                }
                Err(err) => {
                    let _ = tokio::fs::remove_file(&target).await;
                    last_error = err;
                }
            }
        }
    }

    Err((last_error, meta_hint))
}

pub(crate) async fn download_youtube(
    stage: &Path,
    video_id: &str,
    cancelled: &mut watch::Receiver<JobPhase>,
    progress: &Channel<DownloadProgress>,
) -> Result<PathBuf, YtDlpError> {
    let client = http_client()?;
    let (direct_error, meta_hint) =
        match try_direct_youtube_download(client, stage, video_id, cancelled, progress).await {
            Ok((filename, _)) => return Ok(filename),
            Err((YtDlpError::DownloadCancelled, _)) => return Err(YtDlpError::DownloadCancelled),
            Err(pair) => pair,
        };

    // Direct Innertube audio CDN requests frequently return 403 without a PoToken;
    // fall back transparently to SaveNow M4A/MP3 so downloads work reliably.
    for fmt in ["m4a", "mp3"] {
        match download_soundcloudrips_with_options(
            stage,
            video_id,
            Some(fmt),
            cancelled,
            progress,
            true,
            None,
            meta_hint.as_ref(),
        )
        .await
        {
            Ok(path) => return Ok(path),
            Err(YtDlpError::DownloadCancelled) => return Err(YtDlpError::DownloadCancelled),
            Err(_) => continue,
        }
    }

    Err(direct_error)
}

#[derive(Deserialize)]
struct SaveNowStartResponse {
    success: Option<bool>,
    progress_url: Option<String>,
    title: Option<String>,
    thumbnail_url: Option<String>,
    info: Option<SaveNowInfo>,
}

#[derive(Deserialize)]
struct SaveNowInfo {
    title: Option<String>,
    image: Option<String>,
}

#[derive(Deserialize)]
struct SaveNowAlternativeUrl {
    url: String,
}

#[derive(Deserialize)]
struct SaveNowProgressResponse {
    progress: Option<f64>,
    success: Option<i64>,
    download_url: Option<String>,
    alternative_download_urls: Option<Vec<SaveNowAlternativeUrl>>,
    title: Option<String>,
    thumbnail_url: Option<String>,
    info: Option<SaveNowInfo>,
}

fn normalize_savenow_download_url(raw: &str) -> Option<String> {
    let mut url = Url::parse(raw.trim()).ok()?;
    if url.scheme() == "http" {
        if let Some(host) = url.host_str() {
            if host == "savenow.to"
                || host.ends_with(".savenow.to")
                || host == "lbserver.xyz"
                || host.ends_with(".lbserver.xyz")
            {
                let _ = url.set_scheme("https");
            }
        }
    }
    if matches!(url.scheme(), "https" | "http") {
        Some(url.into())
    } else {
        None
    }
}

fn collect_savenow_download_urls(data: &SaveNowProgressResponse) -> Vec<String> {
    let mut candidate_urls = Vec::new();
    if let Some(primary) = data
        .download_url
        .as_deref()
        .and_then(normalize_savenow_download_url)
    {
        candidate_urls.push(primary);
    }
    if let Some(alts) = data.alternative_download_urls.as_ref() {
        for alt in alts {
            if let Some(norm) = normalize_savenow_download_url(&alt.url) {
                if !candidate_urls.contains(&norm) {
                    candidate_urls.push(norm);
                }
            }
        }
    }
    candidate_urls
}

pub(crate) async fn download_soundcloudrips(
    stage: &Path,
    video_id: &str,
    format: Option<&str>,
    cancelled: &mut watch::Receiver<JobPhase>,
    progress: &Channel<DownloadProgress>,
) -> Result<PathBuf, YtDlpError> {
    download_soundcloudrips_with_options(
        stage,
        video_id,
        format,
        cancelled,
        progress,
        true,
        None,
        None,
    )
    .await
}

async fn download_soundcloudrips_with_options(
    stage: &Path,
    video_id: &str,
    format: Option<&str>,
    cancelled: &mut watch::Receiver<JobPhase>,
    progress: &Channel<DownloadProgress>,
    write_metadata: bool,
    byte_limit: Option<u64>,
    meta_hint: Option<&YouTubePlayerInfo>,
) -> Result<PathBuf, YtDlpError> {
    let client = http_client()?;
    let fmt = normalize_savenow_format(format);
    let yt_url = source_video_url(video_id)?;

    // Fetch clean YouTube metadata in parallel when no caller hint is provided.
    let yt_meta_future = async {
        if write_metadata && meta_hint.is_none() {
            fetch_youtube_player(client, video_id).await.ok()
        } else {
            None
        }
    };

    let mut started: Option<(SaveNowStartResponse, &str)> = None;
    for &host in SAVENOW_HOSTS {
        let mut endpoint = Url::parse(&format!("https://{host}/api/v2/download"))
            .map_err(|_| YtDlpError::DownloadFailed)?;
        endpoint
            .query_pairs_mut()
            .append_pair("apikey", SAVENOW_API_KEY)
            .append_pair("format", fmt)
            .append_pair("url", &yt_url);

        let res = tokio::select! {
            biased;
            _ = wait_for_cancel(cancelled) => return Err(YtDlpError::DownloadCancelled),
            req = timeout(
                REQUEST_TIMEOUT,
                client
                    .get(endpoint)
                    .header("Referer", SOUNDCLOUDRIPS_REFERER)
                    .header("Origin", SOUNDCLOUDRIPS_ORIGIN)
                    .send(),
            ) => req,
        };
        if let Ok(Ok(response)) = res {
            if response.status().is_success() {
                if let Ok(Ok(bytes)) = timeout(REQUEST_TIMEOUT, response.bytes()).await {
                    if let Ok(parsed) = serde_json::from_slice::<SaveNowStartResponse>(&bytes) {
                        if parsed.success.unwrap_or(false) && parsed.progress_url.is_some() {
                            started = Some((parsed, host));
                            break;
                        }
                    }
                }
            }
        }
    }

    let (start_data, _active_host) = started.ok_or(YtDlpError::DownloadFailed)?;
    let progress_url = start_data
        .progress_url
        .as_deref()
        .and_then(normalize_savenow_download_url)
        .ok_or(YtDlpError::DownloadFailed)?;

    let poll_deadline = tokio::time::Instant::now() + POLL_TIMEOUT;
    let final_poll: SaveNowProgressResponse;
    let _ = progress.send(DownloadProgress::Downloading { percent: Some(2.0) });

    loop {
        if tokio::time::Instant::now() >= poll_deadline {
            return Err(YtDlpError::DownloadTimedOut);
        }

        let poll_res = tokio::select! {
            biased;
            _ = wait_for_cancel(cancelled) => return Err(YtDlpError::DownloadCancelled),
            req = timeout(
                REQUEST_TIMEOUT,
                client
                    .get(&progress_url)
                    .header("Referer", SOUNDCLOUDRIPS_REFERER)
                    .header("Origin", SOUNDCLOUDRIPS_ORIGIN)
                    .send(),
            ) => req,
        };

        if let Ok(Ok(resp)) = poll_res {
            if resp.status().is_success() {
                if let Ok(Ok(bytes)) = timeout(REQUEST_TIMEOUT, resp.bytes()).await {
                    if let Ok(data) = serde_json::from_slice::<SaveNowProgressResponse>(&bytes) {
                        if let Some(p) = data.progress {
                            let mapped = (p / 20.0).clamp(2.0, 49.0);
                            let _ = progress.send(DownloadProgress::Downloading {
                                percent: Some(mapped),
                            });
                        }
                        let ready_urls = collect_savenow_download_urls(&data);
                        if !ready_urls.is_empty() && data.success == Some(1) {
                            final_poll = data;
                            break;
                        }
                        if ready_urls.is_empty()
                            && (data.success == Some(1)
                                || data.progress.is_some_and(|p| p >= 1000.0))
                        {
                            return Err(YtDlpError::DownloadFailed);
                        }
                    }
                }
            }
        }

        tokio::select! {
            biased;
            _ = wait_for_cancel(cancelled) => return Err(YtDlpError::DownloadCancelled),
            _ = sleep(POLL_INTERVAL) => {}
        }
    }

    let poll_data = final_poll;
    let candidate_urls = collect_savenow_download_urls(&poll_data);
    if candidate_urls.is_empty() {
        return Err(YtDlpError::DownloadFailed);
    }

    let fetched_meta = yt_meta_future.await;
    let yt_meta = meta_hint.or(fetched_meta.as_ref());
    if write_metadata {
        let fallback_title = poll_data
            .title
            .as_deref()
            .or_else(|| poll_data.info.as_ref().and_then(|i| i.title.as_deref()))
            .or(start_data.title.as_deref())
            .or_else(|| start_data.info.as_ref().and_then(|i| i.title.as_deref()));
        let title = yt_meta
            .map(|m| m.title.as_str())
            .or(fallback_title)
            .unwrap_or(video_id);
        let author = yt_meta.and_then(|m| m.author.as_deref());
        let thumb = yt_meta
            .and_then(|m| m.thumbnail.as_deref())
            .or(poll_data.thumbnail_url.as_deref())
            .or_else(|| poll_data.info.as_ref().and_then(|i| i.image.as_deref()))
            .or(start_data.thumbnail_url.as_deref())
            .or_else(|| start_data.info.as_ref().and_then(|i| i.image.as_deref()));
        let topic = yt_meta.and_then(|m| m.topic.as_ref());
        write_stage_metadata(client, stage, video_id, title, author, thumb, topic).await;
    }

    let filename = format!("audio.{fmt}");
    let target = stage.join(&filename);
    let mut downloaded = false;
    let mut last_error = YtDlpError::DownloadFailed;
    for url in candidate_urls {
        let response = tokio::select! {
            biased;
            _ = wait_for_cancel(cancelled) => return Err(YtDlpError::DownloadCancelled),
            res = timeout(
                STREAM_TIMEOUT,
                client
                    .get(&url)
                    .header("Referer", SOUNDCLOUDRIPS_REFERER)
                    .send(),
            ) => res,
        };
        let response = match response {
            Ok(Ok(resp)) if resp.status().is_success() => resp,
            Ok(Ok(_)) | Ok(Err(_)) => {
                last_error = YtDlpError::DownloadFailed;
                continue;
            }
            Err(_) => {
                last_error = YtDlpError::DownloadTimedOut;
                continue;
            }
        };
        match stream_to_file(
            response,
            &target,
            cancelled,
            progress,
            50.0,
            50.0,
            byte_limit,
        )
        .await
        {
            Ok(()) => {
                downloaded = true;
                break;
            }
            Err(YtDlpError::DownloadCancelled) => return Err(YtDlpError::DownloadCancelled),
            Err(YtDlpError::PreviewTooLarge) => return Err(YtDlpError::PreviewTooLarge),
            Err(err) => {
                let _ = tokio::fs::remove_file(&target).await;
                last_error = err;
            }
        }
    }
    if !downloaded {
        return Err(last_error);
    }
    let _ = progress.send(DownloadProgress::Processing);
    Ok(PathBuf::from(filename))
}

pub(crate) async fn download_youtube_preview(
    video_id: &str,
    cache_dir: &Path,
    max_bytes: u64,
) -> Result<TempPath, YtDlpError> {
    tokio::fs::create_dir_all(cache_dir)
        .await
        .map_err(|_| YtDlpError::PreviewFailed)?;
    let client = http_client()?;
    let (_tx, mut rx) = watch::channel(JobPhase::Running);
    let noop = Channel::new(|_| Ok(()));

    for &innertube in INNERTUBE_CLIENTS {
        let Ok(player) = fetch_youtube_player_with_client(client, video_id, innertube).await else {
            continue;
        };
        for stream in player.streams {
            let Ok(temp) = tempfile::Builder::new()
                .prefix("yap-preview-")
                .suffix(&format!(".{}", stream.ext))
                .tempfile_in(cache_dir)
            else {
                return Err(YtDlpError::PreviewFailed);
            };
            let (file, path) = temp.into_parts();
            drop(file);

            let Ok(Ok(response)) = timeout(
                REQUEST_TIMEOUT,
                client
                    .get(&stream.url)
                    .header("User-Agent", innertube.user_agent)
                    .send(),
            )
            .await
            else {
                continue;
            };
            if !response.status().is_success() {
                continue;
            }
            match stream_to_file(
                response,
                &path,
                &mut rx,
                &noop,
                0.0,
                100.0,
                Some(max_bytes),
            )
            .await
            {
                Ok(()) => return Ok(path),
                Err(YtDlpError::PreviewTooLarge) => return Err(YtDlpError::PreviewTooLarge),
                Err(_) => continue,
            }
        }
    }

    // Fallback to SaveNow M4A when direct CDN streams fail with 403/bot checks.
    for fmt in ["m4a", "mp3"] {
        let stage = tempfile::Builder::new()
            .prefix("yap-preview-stage-")
            .tempdir_in(cache_dir)
            .map_err(|_| YtDlpError::PreviewFailed)?;
        match download_soundcloudrips_with_options(
            stage.path(),
            video_id,
            Some(fmt),
            &mut rx,
            &noop,
            false,
            Some(max_bytes),
            None,
        )
        .await
        {
            Ok(rel_name) => {
                let staged = stage.path().join(rel_name);
                let (file, preview_path) = tempfile::Builder::new()
                    .prefix("yap-preview-")
                    .suffix(&format!(".{fmt}"))
                    .tempfile_in(cache_dir)
                    .map_err(|_| YtDlpError::PreviewFailed)?
                    .into_parts();
                drop(file);
                tokio::fs::rename(&staged, &preview_path)
                    .await
                    .map_err(|_| YtDlpError::PreviewFailed)?;
                return Ok(preview_path);
            }
            Err(YtDlpError::PreviewTooLarge) => return Err(YtDlpError::PreviewTooLarge),
            Err(_) => continue,
        }
    }

    Err(YtDlpError::PreviewFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_durations_and_ignores_live() {
        assert_eq!(parse_duration_seconds("3:45"), Some(225.0));
        assert_eq!(parse_duration_seconds("1:02:03"), Some(3723.0));
        assert_eq!(parse_duration_seconds("LIVE"), None);
        assert_eq!(parse_duration_seconds(""), None);
    }

    #[test]
    fn normalizes_savenow_formats() {
        assert_eq!(normalize_savenow_format(Some("FLAC")), "flac");
        assert_eq!(normalize_savenow_format(Some("opus")), "opus");
        assert_eq!(normalize_savenow_format(Some("unknown")), "mp3");
        assert_eq!(normalize_savenow_format(None), "mp3");
    }

    #[test]
    fn upgrades_savenow_http_links_to_https() {
        assert_eq!(
            normalize_savenow_download_url("http://p.savenow.to/api/progress?id=123").as_deref(),
            Some("https://p.savenow.to/api/progress?id=123")
        );
        assert_eq!(
            normalize_savenow_download_url("https://bernice23.savenow.to/api/v2/download/abc").as_deref(),
            Some("https://bernice23.savenow.to/api/v2/download/abc")
        );
    }

    #[test]
    fn prioritizes_m4a_before_webm_and_preserves_bitrate_order() {
        let formats = json!([
            { "mimeType": "audio/webm; codecs=\"opus\"", "bitrate": 160000, "url": "https://cdn/w160" },
            { "mimeType": "audio/mp4; codecs=\"mp4a.40.5\"", "bitrate": 48000, "url": "https://cdn/m48" },
            { "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 128000, "url": "https://cdn/m128" },
            { "mimeType": "video/mp4", "bitrate": 500000, "url": "https://cdn/v500" }
        ]);
        let picked = pick_audio_streams(Some(&formats));
        let urls: Vec<&str> = picked.iter().map(|s| s.url.as_str()).collect();
        assert_eq!(urls, vec!["https://cdn/m128", "https://cdn/m48", "https://cdn/w160"]);
    }

    #[test]
    fn collects_alternative_savenow_urls_when_primary_missing() {
        let resp = SaveNowProgressResponse {
            progress: Some(1000.0),
            success: Some(1),
            download_url: None,
            alternative_download_urls: Some(vec![SaveNowAlternativeUrl {
                url: "http://p.savenow.to/dl/test.m4a".into(),
            }]),
            title: None,
            thumbnail_url: None,
            info: None,
        };
        assert_eq!(
            collect_savenow_download_urls(&resp),
            vec!["https://p.savenow.to/dl/test.m4a"]
        );
    }

    #[test]
    fn parses_topic_auto_generated_description() {
        let desc = "Provided to YouTube by Universal Music Group\n\nBlinding Lights · The Weeknd\n\nAfter Hours\n\n℗ 2019 Republic Records\n\nReleased on: 2019-11-29\n\nAuto-generated by YouTube.";
        assert_eq!(
            parse_topic_description(desc),
            Some(TopicMetadata {
                track: "Blinding Lights".into(),
                artists: vec!["The Weeknd".into()],
                album: Some("After Hours".into()),
                release_year: Some(2019),
            })
        );
        assert!(parse_topic_description("Official music video description").is_none());
    }

    #[tokio::test]
    #[ignore = "requires live YouTube and SaveNow network access"]
    async fn downloads_youtube_via_fallback_when_direct_returns_403() {
        let stage = tempfile::tempdir().unwrap();
        let (_tx, mut rx) = watch::channel(JobPhase::Running);
        let progress = Channel::new(|_| Ok(()));
        let rel = download_youtube(stage.path(), "4EfM6rPmxow", &mut rx, &progress)
            .await
            .expect("download_youtube should succeed via fallback");
        let audio = stage.path().join(&rel);
        let meta = std::fs::metadata(&audio).unwrap();
        assert!(meta.len() > 100_000, "unexpectedly small audio file: {}", meta.len());
        assert!(stage.path().join("source.info.json").is_file());
    }
}

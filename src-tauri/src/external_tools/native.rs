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

struct AudioStream {
    url: String,
    ext: &'static str,
}

struct YouTubePlayerInfo {
    video_id: String,
    title: String,
    author: Option<String>,
    duration: Option<f64>,
    thumbnail: Option<String>,
    stream: Option<AudioStream>,
}

async fn fetch_youtube_player(
    client: &Client,
    video_id: &str,
) -> Result<YouTubePlayerInfo, YtDlpError> {
    let body = json!({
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
    });
    let body_bytes = serde_json::to_vec(&body).map_err(|_| YtDlpError::DownloadFailed)?;
    let response = timeout(
        REQUEST_TIMEOUT,
        client
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("Content-Type", "application/json")
            .header("User-Agent", "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_0 like Mac OS X;)")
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

    let stream = pick_best_audio_stream(root.pointer("/streamingData/adaptiveFormats"));

    Ok(YouTubePlayerInfo {
        video_id: video_id.to_owned(),
        title,
        author,
        duration,
        thumbnail,
        stream,
    })
}

fn pick_best_audio_stream(formats: Option<&Value>) -> Option<AudioStream> {
    let formats = formats?.as_array()?;
    let mut best: Option<(u8, u64, AudioStream)> = None;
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
        let better = match &best {
            None => true,
            Some((cur_pri, cur_rate, _)) => (priority, bitrate) > (*cur_pri, *cur_rate),
        };
        if better {
            best = Some((
                priority,
                bitrate,
                AudioStream {
                    url: url.to_owned(),
                    ext,
                },
            ));
        }
    }
    best.map(|(_, _, stream)| stream)
}

async fn write_stage_metadata(
    client: &Client,
    stage: &Path,
    video_id: &str,
    title: &str,
    author: Option<&str>,
    thumbnail: Option<&str>,
) {
    let info = json!({
        "id": video_id,
        "title": title,
        "uploader": author,
    });
    if let Ok(bytes) = serde_json::to_vec(&info) {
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

pub(crate) async fn download_youtube(
    stage: &Path,
    video_id: &str,
    cancelled: &mut watch::Receiver<JobPhase>,
    progress: &Channel<DownloadProgress>,
) -> Result<PathBuf, YtDlpError> {
    let client = http_client()?;
    let player = tokio::select! {
        biased;
        _ = wait_for_cancel(cancelled) => return Err(YtDlpError::DownloadCancelled),
        res = fetch_youtube_player(client, video_id) => res?,
    };
    let stream = player.stream.ok_or(YtDlpError::DownloadFailed)?;
    write_stage_metadata(
        client,
        stage,
        video_id,
        &player.title,
        player.author.as_deref(),
        player.thumbnail.as_deref(),
    )
    .await;

    let filename = format!("audio.{}", stream.ext);
    let target = stage.join(&filename);
    let response = tokio::select! {
        biased;
        _ = wait_for_cancel(cancelled) => return Err(YtDlpError::DownloadCancelled),
        res = timeout(
            STREAM_TIMEOUT,
            client
                .get(&stream.url)
                .header("User-Agent", "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_0 like Mac OS X;)")
                .send(),
        ) => res.map_err(|_| YtDlpError::DownloadTimedOut)?.map_err(|_| YtDlpError::DownloadFailed)?,
    };

    let _ = progress.send(DownloadProgress::Downloading { percent: Some(0.0) });
    stream_to_file(response, &target, cancelled, progress, 0.0, 100.0, None).await?;
    let _ = progress.send(DownloadProgress::Processing);
    Ok(PathBuf::from(filename))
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

pub(crate) async fn download_soundcloudrips(
    stage: &Path,
    video_id: &str,
    format: Option<&str>,
    cancelled: &mut watch::Receiver<JobPhase>,
    progress: &Channel<DownloadProgress>,
) -> Result<PathBuf, YtDlpError> {
    let client = http_client()?;
    let fmt = normalize_savenow_format(format);
    let yt_url = source_video_url(video_id)?;

    // Fetch clean YouTube metadata in parallel as optional enrichment.
    let yt_meta_future = fetch_youtube_player(client, video_id);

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
                        if data.download_url.is_some() && data.success == Some(1) {
                            final_poll = data;
                            break;
                        }
                        if data.download_url.is_none()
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
    let mut candidate_urls = Vec::new();
    if let Some(primary) = poll_data
        .download_url
        .as_deref()
        .and_then(normalize_savenow_download_url)
    {
        candidate_urls.push(primary);
    }
    if let Some(alts) = poll_data.alternative_download_urls.as_ref() {
        for alt in alts {
            if let Some(norm) = normalize_savenow_download_url(&alt.url) {
                if !candidate_urls.contains(&norm) {
                    candidate_urls.push(norm);
                }
            }
        }
    }
    if candidate_urls.is_empty() {
        return Err(YtDlpError::DownloadFailed);
    }

    let yt_meta = yt_meta_future.await.ok();
    let fallback_title = poll_data
        .title
        .as_deref()
        .or_else(|| poll_data.info.as_ref().and_then(|i| i.title.as_deref()))
        .or(start_data.title.as_deref())
        .or_else(|| start_data.info.as_ref().and_then(|i| i.title.as_deref()));
    let title = yt_meta
        .as_ref()
        .map(|m| m.title.as_str())
        .or(fallback_title)
        .unwrap_or(video_id);
    let author = yt_meta.as_ref().and_then(|m| m.author.as_deref());
    let thumb = yt_meta
        .as_ref()
        .and_then(|m| m.thumbnail.as_deref())
        .or(poll_data.thumbnail_url.as_deref())
        .or_else(|| poll_data.info.as_ref().and_then(|i| i.image.as_deref()))
        .or(start_data.thumbnail_url.as_deref())
        .or_else(|| start_data.info.as_ref().and_then(|i| i.image.as_deref()));
    write_stage_metadata(client, stage, video_id, title, author, thumb).await;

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
        match stream_to_file(response, &target, cancelled, progress, 50.0, 50.0, None).await {
            Ok(()) => {
                downloaded = true;
                break;
            }
            Err(YtDlpError::DownloadCancelled) => return Err(YtDlpError::DownloadCancelled),
            Err(err) => {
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
    let player = fetch_youtube_player(client, video_id).await?;
    let stream = player.stream.ok_or(YtDlpError::PreviewFailed)?;
    let (file, path) = tempfile::Builder::new()
        .prefix("yap-preview-")
        .suffix(&format!(".{}", stream.ext))
        .tempfile_in(cache_dir)
        .map_err(|_| YtDlpError::PreviewFailed)?
        .into_parts();
    drop(file);

    let response = timeout(
        REQUEST_TIMEOUT,
        client
            .get(&stream.url)
            .header("User-Agent", "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_0 like Mac OS X;)")
            .send(),
    )
    .await
    .map_err(|_| YtDlpError::TimedOut)?
    .map_err(|_| YtDlpError::PreviewFailed)?;

    let (_tx, mut rx) = watch::channel(JobPhase::Running);
    let noop = Channel::new(|_| Ok(()));
    stream_to_file(response, &path, &mut rx, &noop, 0.0, 100.0, Some(max_bytes)).await?;
    Ok(path)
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
}

use std::{
    path::PathBuf,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

const RELEASES_LATEST_URL: &str = "https://api.github.com/repos/notbad-one/yap-mobile/releases/latest";

#[derive(Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub release_url: String,
    pub notes: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
}

fn parse_version(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next()?.trim();
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(l), Some(c)) => l > c,
        _ => latest.trim().trim_start_matches(['v', 'V']) != current.trim().trim_start_matches(['v', 'V']),
    }
}

fn is_allowed_download_url(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    host == "github.com" || host.ends_with(".githubusercontent.com")
}

#[tauri::command]
pub async fn check_app_update(app: AppHandle) -> Result<UpdateInfo, String> {
    let current_version = app.package_info().version.to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("yap-mobile/{current_version}"))
        .build()
        .map_err(|error| error.to_string())?;

    let response = client
        .get(RELEASES_LATEST_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| format!("Не удалось проверить обновления: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Сервер GitHub вернул статус {}", response.status()));
    }

    let body = response
        .bytes()
        .await
        .map_err(|error| format!("Не удалось прочитать ответ сервера обновлений: {error}"))?;

    let release: GithubRelease = serde_json::from_slice(&body)
        .map_err(|error| format!("Некорректный ответ сервера обновлений: {error}"))?;

    let latest_version = release.tag_name.trim().trim_start_matches(['v', 'V']).to_owned();
    let apk_asset = release
        .assets
        .iter()
        .find(|asset| asset.name.eq_ignore_ascii_case("yap-mobile.apk"))
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|asset| asset.name.to_ascii_lowercase().ends_with(".apk"))
        });

    let has_update = is_newer_version(&latest_version, &current_version);
    Ok(UpdateInfo {
        current_version,
        latest_version,
        has_update,
        download_url: apk_asset.map(|asset| asset.browser_download_url.clone()),
        asset_name: apk_asset.map(|asset| asset.name.clone()),
        asset_size: apk_asset.map(|asset| asset.size),
        release_url: release.html_url,
        notes: release.body.unwrap_or_default().trim().to_owned(),
    })
}

#[tauri::command]
pub async fn download_app_update(app: AppHandle, url: String) -> Result<PathBuf, String> {
    if !is_allowed_download_url(&url) {
        return Err("Недопустимый URL источника обновления".into());
    }

    let current_version = app.package_info().version.to_string();
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join("updates");
    tokio::fs::create_dir_all(&cache_dir)
        .await
        .map_err(|error| format!("Не удалось создать папку кэша обновлений: {error}"))?;

    let part_path = cache_dir.join("yap-mobile-update.apk.part");
    let final_path = cache_dir.join("yap-mobile-update.apk");

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .user_agent(format!("yap-mobile/{current_version}"))
        .build()
        .map_err(|error| error.to_string())?;

    let mut response = client
        .get(&url)
        .send()
        .await
        .map_err(|error| format!("Ошибка загрузки обновления: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Не удалось скачать APK (код {})", response.status()));
    }

    let total = response.content_length();
    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|error| format!("Не удалось создать файл обновления: {error}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    let _ = app.emit("app:update-progress", UpdateProgress { downloaded: 0, total });

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("Сбой загрузки обновления: {error}"))?
    {
        file.write_all(&chunk)
            .await
            .map_err(|error| format!("Ошибка записи файла обновления: {error}"))?;
        downloaded += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(80) {
            let _ = app.emit("app:update-progress", UpdateProgress { downloaded, total });
            last_emit = Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|error| format!("Ошибка сохранения файла обновления: {error}"))?;
    drop(file);

    if downloaded == 0 {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err("Скачанный файл обновления пуст".into());
    }

    tokio::fs::rename(&part_path, &final_path)
        .await
        .map_err(|error| format!("Не удалось подготовить APK к установке: {error}"))?;

    let _ = app.emit(
        "app:update-progress",
        UpdateProgress {
            downloaded,
            total: total.or(Some(downloaded)),
        },
    );

    Ok(final_path)
}

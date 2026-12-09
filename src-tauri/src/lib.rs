use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};

use tauri::{ipc::Response, Manager, State};
use tokio::io::AsyncWriteExt;

mod audio;
mod cover;
mod external_tools;
mod genius;
mod library;
mod linux_audio;
mod lyrica;
mod track_lyrics;
mod updater;

pub struct MusicFolders {
    canonical: Arc<Mutex<Vec<PathBuf>>>,
    configured: Mutex<Vec<String>>,
}

fn panic_message(panic: &(dyn std::any::Any + Send)) -> &str {
    panic
        .downcast_ref::<String>()
        .map(String::as_str)
        .or_else(|| panic.downcast_ref::<&str>().copied())
        .unwrap_or("unknown panic")
}

#[tauri::command]
async fn append_app_log(app: tauri::AppHandle, line: String) -> Result<(), String> {
    if line.len() > 128 * 1024 {
        return Err("Запись журнала слишком длинная.".into());
    }
    let logs = app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join("logs");
    tokio::fs::create_dir_all(&logs)
        .await
        .map_err(|error| error.to_string())?;
    let mut file = tokio::fs::OpenOptions::new()
        .append(true)
        .create(true)
        .open(logs.join("yap.log"))
        .await
        .map_err(|error| error.to_string())?;
    file.write_all(line.as_bytes())
        .await
        .map_err(|error| error.to_string())?;
    file.flush().await.map_err(|error| error.to_string())
}

fn resolve_cached_cover(
    app: &tauri::AppHandle,
    roots: &Arc<Mutex<Vec<PathBuf>>>,
    path: String,
    target_size: Option<u32>,
) -> Option<(Option<PathBuf>, Vec<u8>)> {
    let cache = app.path().app_cache_dir().ok()?.join("covers");
    let path = audio::library_track_path(&path, roots).ok()?;
    let path_str = path.to_str()?;

    if let Some(limit) = target_size {
        let thumb_file = cover::thumbnail_cache_file(&cache, path_str, limit);
        if let Some(cached) = cover::read_cached_thumbnail(&thumb_file, &path) {
            return Some((Some(thumb_file), cached));
        }
    }

    let library = app.state::<library::Library>();
    let mut raw_cover: Option<Vec<u8>> = cover::load_cover(&path, &cache)
        .map(|(bytes, _)| bytes)
        .or_else(|| library.resolver_cover(&path))
        .or_else(|| library.external_cover(&path).filter(|bytes| !bytes.is_empty()))
        .or_else(|| library.release_cover(&path));

    if raw_cover.is_none() {
        let candidates = library.album_cover_paths(path_str).ok()?;
        for candidate in &candidates {
            if candidate == path_str {
                continue;
            }
            let Ok(candidate_path) = audio::library_track_path(candidate, roots) else {
                continue;
            };
            if let Some(bytes) = cover::load_cover(&candidate_path, &cache).map(|(bytes, _)| bytes) {
                raw_cover = Some(bytes);
                break;
            }
            if let Some(bytes) = library.resolver_cover(&candidate_path) {
                raw_cover = Some(bytes);
                break;
            }
            if let Some(bytes) = library
                .external_cover(&candidate_path)
                .filter(|bytes| !bytes.is_empty())
            {
                raw_cover = Some(bytes);
                break;
            }
        }
        if raw_cover.is_none() && !candidates.is_empty() {
            let shared_root = path
                .parent()
                .and_then(|parent| parent.file_name())
                .and_then(|name| name.to_str())
                .is_some_and(|name| {
                    matches!(
                        name.to_ascii_lowercase().as_str(),
                        "music" | "download" | "downloads" | "yap" | "audio" | "telegram"
                    )
                });
            if !shared_root {
                raw_cover = cover::folder_cover(&path);
            }
        }
    }

    let bytes = raw_cover?;
    if let Some(limit) = target_size {
        let final_bytes = cover::downscale_cover(&bytes, limit).unwrap_or(bytes);
        let thumb_file = cover::thumbnail_cache_file(&cache, path_str, limit);
        cover::write_cached_thumbnail(&thumb_file, &final_bytes);
        return Some((Some(thumb_file), final_bytes));
    }
    Some((None, bytes))
}

#[tauri::command]
async fn get_cover(
    app: tauri::AppHandle,
    folders: State<'_, MusicFolders>,
    path: String,
    max_size: Option<u32>,
) -> Result<Response, String> {
    let target_size = max_size.map(|size| size.clamp(64, 1024));
    let roots = Arc::clone(&folders.canonical);
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        resolve_cached_cover(&app, &roots, path, target_size).map(|(_, bytes)| bytes)
    })
    .await
    .map_err(|error| error.to_string())?;
    Ok(Response::new(bytes.unwrap_or_default()))
}

#[tauri::command]
async fn get_cover_file(
    app: tauri::AppHandle,
    folders: State<'_, MusicFolders>,
    path: String,
    max_size: Option<u32>,
) -> Result<Option<String>, String> {
    let target_size = Some(max_size.unwrap_or(512).clamp(64, 1024));
    let roots = Arc::clone(&folders.canonical);
    let result = tauri::async_runtime::spawn_blocking(move || {
        let (thumb, _) = resolve_cached_cover(&app, &roots, path, target_size)?;
        let file = thumb?;
        file.is_file().then(|| file.to_string_lossy().into_owned())
    })
    .await
    .map_err(|error| error.to_string())?;
    Ok(result)
}

#[tauri::command]
async fn reveal_track(folders: State<'_, MusicFolders>, path: String) -> Result<(), String> {
    let roots = Arc::clone(&folders.canonical);
    tauri::async_runtime::spawn_blocking(move || {
        let path = audio::library_track_path(&path, &roots)?;
        tauri_plugin_opener::reveal_item_in_dir(path).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn local_track_video(
    app: tauri::AppHandle,
    folders: State<'_, MusicFolders>,
    path: String,
) -> Result<Option<PathBuf>, String> {
    let roots = Arc::clone(&folders.canonical);
    tauri::async_runtime::spawn_blocking(move || {
        let audio_path = audio::library_track_path(&path, &roots)?;
        let library = app.state::<library::Library>();
        let Some(path) = library
            .local_video(&audio_path)
            .map_err(|error| error.to_string())?
        else {
            return Ok(None);
        };
        let path = audio::library_track_path(&path, &roots)?;
        if !library::versions::has_video(&path) {
            return Ok(None);
        }
        let scope = app.asset_protocol_scope();
        scope.allow_file(&path).map_err(|error| error.to_string())?;
        Ok(Some(path))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn start_track_clip(
    app: tauri::AppHandle,
    audio: State<'_, audio::AudioEngine>,
    folders: State<'_, MusicFolders>,
    path: String,
    video_id: Option<String>,
    id: u64,
    autoplay: bool,
) -> Result<audio::Snapshot, String> {
    let roots = Arc::clone(&folders.canonical);
    let track_path = path.clone();
    let file = tauri::async_runtime::spawn_blocking(move || {
        let track = audio::library_track_path(&track_path, &roots)?;
        let library = app.state::<library::Library>();
        let unavailable = "Файл клипа недоступен";
        if let Some(video_id) = video_id {
            if !library
                .owns_clip(&track, &video_id)
                .map_err(|_| unavailable)?
            {
                return Err(unavailable);
            }
            let file =
                external_tools::downloads::clip_path(&app, &video_id).map_err(|_| unavailable)?;
            let metadata = std::fs::symlink_metadata(&file).map_err(|_| unavailable)?;
            if metadata.is_file() && metadata.len() > 0 {
                return Ok(file);
            }
            return Err(unavailable);
        }
        let file = library
            .local_video(&track)
            .map_err(|_| unavailable)?
            .ok_or(unavailable)?;
        audio::library_track_path(&file, &roots)
    })
    .await
    .map_err(|error| error.to_string())??;
    audio
        .control(audio::Action::StartClip {
            id,
            track: path,
            file,
            autoplay,
        })
        .await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TrackFileInfo {
    size: u64,
    format: String,
}

#[tauri::command]
async fn track_file_info(
    folders: State<'_, MusicFolders>,
    path: String,
) -> Result<TrackFileInfo, String> {
    let roots = Arc::clone(&folders.canonical);
    tauri::async_runtime::spawn_blocking(move || {
        let path = audio::library_track_path(&path, &roots)?;
        let size = path.metadata().map_err(|error| error.to_string())?.len();
        let format = path
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("")
            .to_uppercase();
        Ok(TrackFileInfo { size, format })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn get_lyrics(
    folders: State<'_, MusicFolders>,
    app: tauri::AppHandle,
    path: String,
) -> Result<Option<LocalLyrics>, String> {
    let roots = Arc::clone(&folders.canonical);
    tauri::async_runtime::spawn_blocking(move || {
        let track = audio::library_track_path(&path, &roots).ok()?;
        let local = track_lyrics::read_sidecar(&track, &roots);
        let fetched = app.state::<library::Library>().fetched_lyrics(&track);
        Some(LocalLyrics {
            sidecar: local,
            fetched,
        })
    })
    .await
    .map_err(|error| error.to_string())
}

#[derive(serde::Serialize)]
struct LocalLyrics {
    sidecar: Option<String>,
    fetched: Option<String>,
}

#[tauri::command]
fn get_audio_environment(
    state: State<'_, linux_audio::AudioEnvironment>,
) -> linux_audio::AudioEnvironment {
    state.inner().clone()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryEntry {
    name: String,
    path: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryListing {
    path: String,
    parent: Option<String>,
    folders: Vec<DirectoryEntry>,
    audio_count: usize,
}

#[tauri::command]
fn list_directory(path: Option<String>) -> Result<DirectoryListing, String> {
    let target = match path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => {
            #[cfg(target_os = "android")]
            {
                PathBuf::from("/storage/emulated/0")
            }
            #[cfg(not(target_os = "android"))]
            {
                std::env::current_dir().unwrap_or_else(|_| PathBuf::from("/"))
            }
        }
    };

    let entries = std::fs::read_dir(&target)
        .map_err(|e| format!("Не удалось открыть папку {}: {e}", target.display()))?;

    let mut folders = Vec::new();
    let mut audio_count = 0usize;

    for entry in entries.flatten() {
        let entry_path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        if entry_path.is_dir() {
            if let Some(path_str) = entry_path.to_str() {
                folders.push(DirectoryEntry {
                    name,
                    path: path_str.to_owned(),
                });
            }
        } else if let Some(ext) = entry_path.extension().and_then(|e| e.to_str()) {
            if matches!(
                ext.to_ascii_lowercase().as_str(),
                "mp3" | "flac" | "wav" | "ogg" | "oga" | "opus" | "m4a" | "mp4" | "webm" | "mka" | "aac" | "alac" | "aiff" | "aif" | "caf" | "mp2" | "mp1"
            ) {
                audio_count += 1;
            }
        }
    }

    folders.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    let parent = target
        .parent()
        .and_then(|p| p.to_str())
        .map(str::to_owned)
        .filter(|p| !p.is_empty() && p != target.to_str().unwrap_or(""));

    Ok(DirectoryListing {
        path: target.to_string_lossy().into_owned(),
        parent,
        folders,
        audio_count,
    })
}

#[tauri::command]
fn default_music_folders(app: tauri::AppHandle) -> Vec<String> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    #[cfg(target_os = "android")]
    {
        for dir in [
            "/storage/emulated/0/Music",
            "/storage/emulated/0/Download",
            "/storage/emulated/0/Downloads",
            "/storage/emulated/0/Podcasts",
        ] {
            candidates.push(PathBuf::from(dir));
        }
    }
    if let Ok(audio_dir) = app.path().audio_dir() {
        candidates.push(audio_dir);
    }
    if let Ok(download_dir) = app.path().download_dir() {
        candidates.push(download_dir);
    }
    let mut result = Vec::new();
    for path in candidates {
        if path.is_dir() {
            if let Some(s) = path.to_str() {
                let s = s.to_owned();
                if !result.contains(&s) {
                    result.push(s);
                }
            }
        }
    }
    result
}

#[tauri::command]
fn set_music_roots(folders: State<'_, MusicFolders>, paths: Vec<String>) -> Result<(), String> {
    let mut roots = Vec::new();
    for path in &paths {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(path) = std::fs::canonicalize(trimmed) {
            if path.is_dir() && !roots.contains(&path) {
                roots.push(path);
            }
        }
    }
    *folders
        .canonical
        .lock()
        .map_err(|_| "Медиатека недоступна")? = roots;
    *folders
        .configured
        .lock()
        .map_err(|_| "Медиатека недоступна")? = paths;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let audio_environment = linux_audio::configure();
    let roots = Arc::new(Mutex::new(Vec::new()));

    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .manage(audio_environment)
        .manage(external_tools::ommr::LocalServer::default())
        .manage(external_tools::sync_server::LocalServer::default())
        .manage(external_tools::lyrica_server::LocalLyrica::default())
        .manage(external_tools::downloads::Downloads::default())
        .manage(MusicFolders {
            canonical: Arc::clone(&roots),
            configured: Mutex::default(),
        })
        .plugin(tauri_plugin_zustand::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            let data = app.path().app_data_dir()?;
            app.manage(external_tools::enabled::DisabledTools::load(&data));
            let catalog = data.join("library.sqlite3");
            app.manage(
                library::Library::new(catalog)
                    .map_err(|error| std::io::Error::other(error.to_string()))?,
            );
            app.manage(audio::AudioEngine::start(app.handle().clone(), roots)?);
            library::trash::start_maintenance(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            append_app_log,
            audio::audio_control,
            audio::info::track_audio_info,
            external_tools::check_yt_dlp,
            external_tools::get_yt_dlp_location,
            external_tools::yt_dlp_bundle::install_yt_dlp_bundle,
            external_tools::yt_dlp_bundle::latest_yt_dlp_version,
            external_tools::ommr::check_ommr,
            external_tools::ommr::install_ommr,
            external_tools::ommr::test_ommr,
            external_tools::sync_server::sync_server_status,
            external_tools::sync_server::install_sync_server,
            external_tools::sync_server::sync_server_set_enabled,
            external_tools::sync_server::sync_server_devices,
            external_tools::sync_server::sync_server_set_access,
            external_tools::lyrica_server::check_lyrica,
            external_tools::lyrica_server::install_lyrica,
            external_tools::ffmpeg::check_ffmpeg,
            external_tools::ffmpeg::install_ffmpeg,
            external_tools::enabled::disabled_external_tools,
            external_tools::enabled::set_external_tool_enabled,
            external_tools::install::cancel_tool_install,
            external_tools::install::remove_external_tool,
            external_tools::open_macos_privacy_settings,
            external_tools::preview::preview_yt_dlp,
            external_tools::search::search_yt_dlp,
            external_tools::downloads::download_yt_dlp,
            external_tools::downloads::download_yt_dlp_video,
            external_tools::downloads::external_video_available,
            external_tools::downloads::cancel_yt_dlp_download,
            get_audio_environment,
            get_cover,
            get_cover_file,
            local_track_video,
            start_track_clip,
            get_lyrics,
            reveal_track,
            track_file_info,
            track_lyrics::save_track_lyrics,
            lyrica::lookup_lyrica_lyrics,
            genius::genius_is_configured,
            genius::genius_save_token,
            genius::genius_disconnect,
            genius::genius_lyrics,
            library::edits::library_edit_track,
            library::edits::library_set_lyrics_offset,
            library::trash::library_trash_track,
            library::trash::library_restore_track,
            library::trash::library_trash_list,
            library::trash::library_trash_cover,
            library::trash::library_purge_trash,
            library::trash::library_set_trash_retention,
            library::library_catalog_status,
            library::queries::library_tracks_page,
            library::queries::library_playback_history,
            library::queries::library_metadata_log,
            library::queries::library_play_tracks,
            library::queries::library_tracks_by_paths,
            library::external::library_external_tracks,
            library::catalog::library_artist_profile,
            library::catalog::library_artist_avatar,
            library::catalog::library_release_details,
            library::catalog::library_search_catalog,
            library::catalog::library_find_release,
            library::catalog::library_find_album_artwork,
            library::catalog::library_album_artwork_image,
            library::catalog::storage::library_catalog_storage,
            library::queries::library_collections,
            library::queries::library_collection_tracks,
            library::playlists::library_playlists,
            library::sync::library_sync_status,
            library::sync::library_sync_discover,
            library::sync::library_sync_check_access,
            library::sync::library_sync_configure,
            library::sync::library_sync_run,
            library::sync::library_sync_cancel,
            library::playlists::library_play_playlist,
            library::playlists::library_playlist_transition_analysis,
            library::playlists::library_preview_playlist_transition,
            library::library_scan,
            library::library_enrich_download,
            library::library_enrich_track,
            library::library_refresh_metadata,
            library::library_cancel,
            library::library_resolve_path,
            list_directory,
            default_music_folders,
            set_music_roots,
            updater::check_app_update,
            updater::download_app_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<external_tools::ommr::LocalServer>().shutdown();
                app.state::<external_tools::sync_server::LocalServer>().shutdown();
                app.state::<external_tools::lyrica_server::LocalLyrica>()
                    .shutdown();
            }
        });
}

mod media;
mod scanner;

use scanner::{
    CleanupSummary, DriveInfo, ERR_NOT_DASHCAM, VideoFile, cleanup_recordings, list_drives,
    scan_card,
};
use std::path::PathBuf;

#[tauri::command]
fn list_removable_drives() -> Vec<DriveInfo> {
    list_drives()
}

#[tauri::command]
fn scan_dashcam_card(root: String) -> Result<Vec<VideoFile>, String> {
    let path = PathBuf::from(&root);
    if !scanner::is_dashcam_card(&path) {
        return Err(ERR_NOT_DASHCAM.into());
    }
    Ok(scan_card(&path))
}

#[tauri::command]
fn cleanup_dashcam_card(root: String, include_captures: bool) -> Result<CleanupSummary, String> {
    cleanup_recordings(&PathBuf::from(&root), include_captures)
}

/// Миниатюра потока (вариант sharp = +резкость) в кэше; блокирующий ffmpeg — в отдельном потоке.
#[tauri::command]
async fn get_media_thumb(file: String, stream_index: u32, sharp: bool) -> Result<String, String> {
    let path = PathBuf::from(&file);
    tauri::async_runtime::spawn_blocking(move || {
        media::make_thumb(&path, stream_index, sharp).map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Спрайт из 6 кадров для hover-прокрутки превью.
#[tauri::command]
async fn get_media_strip(
    file: String,
    stream_index: u32,
    duration_secs: f64,
) -> Result<String, String> {
    let path = PathBuf::from(&file);
    tauri::async_runtime::spawn_blocking(move || {
        media::make_strip(&path, stream_index, duration_secs)
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Remux видеопотока в MP4 для плеера (кэш, без перекодирования).
#[tauri::command]
async fn get_stream_mp4(file: String, stream_index: u32) -> Result<String, String> {
    let path = PathBuf::from(&file);
    tauri::async_runtime::spawn_blocking(move || {
        media::make_stream_mp4(&path, stream_index).map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Удаление одиночной записи в корзину (только записи внутри корня карты).
#[tauri::command]
async fn delete_recording(file: String, root: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        scanner::delete_recording(&PathBuf::from(&file), &PathBuf::from(&root))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            list_removable_drives,
            scan_dashcam_card,
            cleanup_dashcam_card,
            get_media_thumb,
            get_media_strip,
            get_stream_mp4,
            delete_recording
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

mod media;
mod scanner;

use scanner::{
    CleanupSummary, DriveInfo, ERR_NOT_DASHCAM, VideoFile, cleanup_recordings, list_drives,
    scan_card,
};
use std::path::PathBuf;

/// Блокирующая работа в отдельном потоке: unwrap JoinError → строка ошибки.
async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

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
fn cleanup_dashcam_card(
    root: String,
    include_captures: bool,
    events_only: bool,
) -> Result<CleanupSummary, String> {
    cleanup_recordings(&PathBuf::from(&root), include_captures, events_only)
}

/// Очистка буфера CAPTURE (PIC_*.TMP): только для распознанной карты.
#[tauri::command]
fn cleanup_capture_buffer(root: String) -> Result<usize, String> {
    scanner::cleanup_capture_buffer(&PathBuf::from(&root))
}

/// Миниатюра потока (вариант sharp = +резкость) в кэше; блокирующий ffmpeg — в отдельном потоке.
/// root — корень карты для валидации пути (renderer передаёт после успешного скана).
#[tauri::command]
async fn get_media_thumb(
    file: String,
    root: Option<String>,
    stream_index: u32,
    sharp: bool,
) -> Result<String, String> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())?;
        media::make_thumb(&file, stream_index, sharp).map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

/// Спрайт из 6 кадров для hover-прокрутки превью.
#[tauri::command]
async fn get_media_strip(
    file: String,
    root: Option<String>,
    stream_index: u32,
    duration_secs: f64,
) -> Result<String, String> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())?;
        media::make_strip(&file, stream_index, duration_secs)
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

/// Remux видеопотока в MP4 для плеера (кэш, без перекодирования).
#[tauri::command]
async fn get_stream_mp4(
    file: String,
    root: Option<String>,
    stream_index: u32,
) -> Result<String, String> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())?;
        media::make_stream_mp4(&file, stream_index).map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

/// Удаление одиночной записи в корзину (только записи внутри корня карты).
#[tauri::command]
async fn delete_recording(file: String, root: String) -> Result<(), String> {
    blocking(move || scanner::delete_recording(&PathBuf::from(&file), &PathBuf::from(&root))).await
}

/// Очистка устаревшего медиа-кэша (файлы старше max_age_secs); возвращает число удалённых.
#[tauri::command]
async fn prune_media_cache(max_age_secs: u64) -> Result<usize, String> {
    blocking(move || media::prune_media_cache(max_age_secs)).await
}

/// Стартовая проверка ffmpeg: версия или честная ошибка для баннера.
#[tauri::command]
async fn check_ffmpeg() -> Result<String, String> {
    blocking(media::ffmpeg_version).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            list_removable_drives,
            scan_dashcam_card,
            cleanup_dashcam_card,
            cleanup_capture_buffer,
            get_media_thumb,
            get_media_strip,
            get_stream_mp4,
            delete_recording,
            prune_media_cache,
            check_ffmpeg
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

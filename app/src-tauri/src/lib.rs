mod media;
mod scanner;

use scanner::{
    CleanupSummary, DriveInfo, ERR_NOT_DASHCAM, VideoFile, cleanup_recordings, list_drives,
    scan_card,
};
use std::path::Path;
use std::path::PathBuf;

/// Блокирующая работа в отдельном потоке; JoinError → E (обычно строка).
async fn blocking<T, E, F>(f: F) -> Result<T, E>
where
    T: Send + 'static,
    E: Send + 'static + From<String>,
    F: FnOnce() -> Result<T, E> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(f).await {
        Ok(res) => res,
        Err(e) => Err(E::from(e.to_string())),
    }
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
/// Ошибка — структурированная MediaError: UI ветвится по коду (ffmpeg_missing и т.д.).
#[tauri::command]
async fn get_media_thumb(
    file: String,
    root: Option<String>,
    stream_index: u32,
    sharp: bool,
) -> Result<String, media::MediaError> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())
            .map_err(media::MediaError::InvalidSource)?;
        media::make_thumb(&file, stream_index, sharp)
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(&media::MediaError::from_kind)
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
) -> Result<String, media::MediaError> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())
            .map_err(media::MediaError::InvalidSource)?;
        media::make_strip(&file, stream_index, duration_secs)
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(&media::MediaError::from_kind)
    })
    .await
}

/// Remux видеопотока в MP4 для плеера (кэш, без перекодирования).
#[tauri::command]
async fn get_stream_mp4(
    file: String,
    root: Option<String>,
    stream_index: u32,
) -> Result<String, media::MediaError> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())
            .map_err(media::MediaError::InvalidSource)?;
        media::make_stream_mp4(&file, stream_index)
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(&media::MediaError::from_kind)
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

/// Нативный выбор папки (диалог плагина); None = отмена.
fn pick_folder(app: &tauri::AppHandle) -> Result<String, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app.dialog().file().blocking_pick_folder();
    Ok(picked.map(|p| p.to_string()).unwrap_or_default())
}

/// Экспорт записи: нативный выбор папки, копия исходного AVI/TMP без перекодирования.
/// Пустая строка = пользователь отменил выбор папки.
#[tauri::command]
async fn export_recording(
    app: tauri::AppHandle,
    file: String,
    root: Option<String>,
) -> Result<String, String> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())?;
        let dir = pick_folder(&app)?;
        if dir.is_empty() {
            return Ok(String::new());
        }
        media::export_recording(&file, Path::new(&dir)).map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

/// Экспорт текущего кадра потока в JPEG выбранной папки.
#[tauri::command]
async fn export_frame(
    app: tauri::AppHandle,
    file: String,
    root: Option<String>,
    stream_index: u32,
    time_secs: f64,
) -> Result<String, String> {
    blocking(move || {
        let file = media::validate_source(&file, root.as_deref())?;
        let dir = pick_folder(&app)?;
        if dir.is_empty() {
            return Ok(String::new());
        }
        media::export_frame(&file, stream_index, time_secs, Path::new(&dir))
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|_app| {
            // Миграция кэша со старого имени каталога (TZViewer → TZViewerCraft).
            media::migrate_cache_dir();
            Ok(())
        })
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
            check_ffmpeg,
            export_recording,
            export_frame
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

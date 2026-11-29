use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

/// Каталог кэша: %LOCALAPPDATA%\TZViewerCraft\media. Легаси-имя TZViewer мигрируется
/// однократным переименованием каталога (см. migrate_cache_dir).
const CACHE_DIRNAME: &str = "TZViewerCraft";
const LEGACY_CACHE_DIRNAME: &str = "TZViewer";
const CACHE_SUBDIR: &str = "media";

/// Точка кадра миниатюры (с), безопасная и для 25-с клипов.
const THUMB_OFFSET_SECS: &str = "3";
/// Ширина миниатюры, px: карточке хватает (DPR2 — 320 css px), кэш и IO заметно легче.
const THUMB_WIDTH: u32 = 640;
/// Резкость (luma amount 1.2): на 640-px миниатюре даёт ~+74% дисперсии лапласиана
/// (замер 29.11: 0.4 → +25% — незаметно на карточке; 1.5 → +94%, появляются ореолы).
const SHARP_FILTER: &str = "unsharp=5:5:1.2";
/// JPEG-качество миниатюр (2–5, меньше = лучше).
const THUMB_QUALITY: &str = "3";
/// Кадров в спрайте для hover-прокрутки.
const STRIP_TILES: u32 = 6;
/// Ширина одного тайла спрайта, px.
const STRIP_TILE_WIDTH: u32 = 384;
/// FNV-1a 64 (offset/prime) — детерминированный хеш имён кэша между запусками.
const FNV_OFFSET: u64 = 0xcbf29ce484222325;
const FNV_PRIME: u64 = 0x100000001b3;
/// CREATE_NO_WINDOW: ffmpeg не должен мигать консолью.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Отметка источника для ключа кэша: size + mtime. После перезаписи файла
/// ключ меняется — устаревший кадр не отдаётся как валидный.
fn source_stamp(file: &Path) -> String {
    let m = match std::fs::metadata(file) {
        Ok(m) => m,
        Err(_) => return "0|0".into(),
    };
    let mtime = m
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{}|{}", m.len(), mtime)
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h = FNV_OFFSET;
    for &b in bytes {
        h ^= u64::from(b);
        h = h.wrapping_mul(FNV_PRIME);
    }
    h
}

fn cache_dir() -> Result<PathBuf, String> {
    let base = std::env::var("LOCALAPPDATA").map_err(|_| "LOCALAPPDATA недоступен".to_string())?;
    Ok(PathBuf::from(base).join(CACHE_DIRNAME).join(CACHE_SUBDIR))
}

/// Однократная миграция кэша со старого имени каталога: %LOCALAPPDATA%\TZViewer →
/// TZViewerCraft. Если нового нет — rename (атомарно в пределах тома); если есть оба —
/// переносим файлы без перезаписи и удаляем старый, если опустел. Ошибки не критичны.
pub fn migrate_cache_dir() {
    let Ok(base) = std::env::var("LOCALAPPDATA") else {
        return;
    };
    let new_root = PathBuf::from(&base).join(CACHE_DIRNAME);
    let old_root = PathBuf::from(&base).join(LEGACY_CACHE_DIRNAME);
    if !old_root.exists() {
        return;
    }
    if !new_root.exists() {
        let _ = std::fs::rename(&old_root, &new_root);
        return;
    }
    // Оба существуют (например, каталог создали тесты): переносим без перезаписи.
    let Ok(entries) = std::fs::read_dir(old_root.join(CACHE_SUBDIR)) else {
        return;
    };
    let new_media = new_root.join(CACHE_SUBDIR);
    let _ = std::fs::create_dir_all(&new_media);
    let mut moved = 0usize;
    let mut total = 0usize;
    for entry in entries.flatten() {
        total += 1;
        let dest = new_media.join(entry.file_name());
        // Коллизия имени: имена — детерминированный хеш ключа кэша (источник+штамп),
        // одинаковые имена = тот же контент; дубликат в старом каталоге безопасно удалить.
        let ok = if dest.exists() {
            std::fs::remove_file(entry.path()).is_ok()
        } else {
            std::fs::rename(entry.path(), &dest).is_ok()
        };
        if ok {
            moved += 1;
        }
    }
    // Старый каталог удаляем, только если весь переносим пустой.
    if moved == total {
        let _ = std::fs::remove_dir_all(&old_root);
    }
}

/// Путь кэша для ключа; key обязан включать всё, от чего зависит результат.
fn cache_path(key: &str, ext: &str) -> Result<PathBuf, String> {
    Ok(cache_dir()?.join(format!("{:016x}.{}", fnv1a(key.as_bytes()), ext)))
}

/// Очереди ffmpeg: не больше двух процессов — по одному в «медленной» (миниатюры/спрайты)
/// и «быстрой» (remux для плеера) очереди. Remux не ждёт очередь спрайтов.
enum Lane {
    Media,
    Player,
}

fn lane(l: Lane) -> &'static Mutex<()> {
    static MEDIA: OnceLock<Mutex<()>> = OnceLock::new();
    static PLAYER: OnceLock<Mutex<()>> = OnceLock::new();
    match l {
        Lane::Media => MEDIA.get_or_init(|| Mutex::new(())),
        Lane::Player => PLAYER.get_or_init(|| Mutex::new(())),
    }
}

fn run_ffmpeg(args: &[&str], l: Lane) -> Result<(), String> {
    let _guard = lane(l)
        .lock()
        .map_err(|_| "очередь ffmpeg отравлена".to_string())?;
    let mut cmd = std::process::Command::new("ffmpeg");
    cmd.args(args)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("ffmpeg недоступен: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!(
            "ffmpeg: {}",
            err.lines().next().unwrap_or("ошибка")
        ));
    }
    Ok(())
}

/// Структурированная ошибка медиа-команд: UI ветвится по `code`, а не по русскому тексту.
/// Классификация строк — единственная точка `from_kind` (внутренние слои продолжают
/// возвращать String, перевод в код — на границе команд).
#[derive(Debug, Clone, serde::Serialize)]
#[serde(tag = "code", content = "message", rename_all = "snake_case")]
pub enum MediaError {
    /// ffmpeg не найден / не смог запуститься — превью и плеер недоступны.
    FfmpegMissing(String),
    /// ffmpeg запустился, но работа не удалась.
    FfmpegFailed(String),
    /// путь не прошёл валидацию (вне корня карты / не запись .AVI/.TMP).
    InvalidSource(String),
    /// прочее: I/O, кэш, разбор длительности.
    Io(String),
}

impl MediaError {
    /// Классификация внутренней ошибки по префиксу (одна точка в проекте).
    pub fn from_kind(e: String) -> Self {
        if e.starts_with("ffmpeg недоступен") {
            Self::FfmpegMissing(e)
        } else if e.starts_with("ffmpeg") {
            Self::FfmpegFailed(e)
        } else {
            Self::Io(e)
        }
    }
}

impl From<String> for MediaError {
    fn from(e: String) -> Self {
        Self::Io(e)
    }
}

/// Стартовая проверка: `ffmpeg -version`. Без блокировки очередей Lane — это разовый вызов.
/// Возвращает первую строку версии; Err — честный текст для баннера («ffmpeg недоступен: …»).
pub fn ffmpeg_version() -> Result<String, String> {
    let mut cmd = std::process::Command::new("ffmpeg");
    cmd.arg("-version");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("ffmpeg недоступен: {e}"))?;
    if !out.status.success() {
        return Err("ffmpeg недоступен: команда завершилась с ошибкой".to_string());
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    Ok(stdout.lines().next().unwrap_or("ffmpeg").to_string())
}

/// Файл кэша валиден, только если существует и непуст: пустой файл — след
/// прерванной записи, он обязан пересоздаваться.
fn cache_valid(path: &Path) -> bool {
    match std::fs::metadata(path) {
        Ok(m) => m.len() > 0,
        Err(_) => false,
    }
}

fn exists_or_run(
    key: &str,
    ext: &str,
    fmt: &str,
    l: Lane,
    args: Vec<String>,
) -> Result<PathBuf, String> {
    let path = cache_path(key, ext)?;
    // Валиден только непустой файл: пустой — след прерванной записи, пересоздаём.
    if cache_valid(&path) {
        return Ok(path);
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Атомарная запись: ffmpeg пишет во временный файл, успешный и непустой
    // переименовывается в финальный путь. Прерванная запись не «остаётся навсегда».
    let tmp = path.with_extension(format!("{ext}.{}.part", std::process::id()));
    let tmp_arg = tmp.to_string_lossy().into_owned();
    // run_ffmpeg сам задаёт программу; argv — только опции и выходной файл.
    let mut argv: Vec<&str> = args.iter().map(String::as_str).collect();
    // Формат задаётся явно: у tmp-имени (…mp4.<pid>.part) ffmpeg не угадывает
    // формат по расширению.
    argv.extend(["-f", fmt, "-y", tmp_arg.as_str()]);
    let result = run_ffmpeg(&argv, l);
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    if !cache_valid(&tmp) {
        let _ = std::fs::remove_file(&tmp);
        return Err("ffmpeg не создал непустой файл".into());
    }
    match std::fs::rename(&tmp, &path) {
        Ok(()) => Ok(path),
        // Гонка двух вызовов: второй проиграл rename, но файл уже готов.
        Err(_) if cache_valid(&path) => Ok(path),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e.to_string())
        }
    }
}

/// Миниатюра (кадр потока) или её резкая версия в кэше.
pub fn make_thumb(file: &Path, stream_index: u32, sharp: bool) -> Result<PathBuf, String> {
    let key = format!(
        "thumb|{}|{stream_index}|{sharp}|{}|{THUMB_WIDTH}|{}",
        file.display(),
        THUMB_OFFSET_SECS,
        source_stamp(file)
    );
    let file_arg = file.to_string_lossy().into_owned();
    let vf = if sharp {
        format!("{SHARP_FILTER},scale={THUMB_WIDTH}:-2")
    } else {
        format!("scale={THUMB_WIDTH}:-2")
    };
    let args: Vec<String> = vec![
        "-ss".into(),
        THUMB_OFFSET_SECS.into(),
        "-i".into(),
        file_arg,
        "-map".into(),
        format!("0:v:{stream_index}"),
        "-an".into(),
        "-vf".into(),
        vf,
        "-frames:v".into(),
        "1".into(),
        "-q:v".into(),
        THUMB_QUALITY.into(),
    ];
    exists_or_run(&key, "jpg", "image2", Lane::Media, args)
}

/// Спрайт STRIP_TILES×1 кадров всего потока для hover-прокрутки.
/// Декодируются только ключевые кадры (skip_frame nokey) — полный проход по
/// 60-с AVI заменяется выборкой из ~десятков keyframes, ускорение на порядок.
pub fn make_strip(file: &Path, stream_index: u32, duration_secs: f64) -> Result<PathBuf, String> {
    if !(duration_secs.is_finite() && duration_secs > 0.0) {
        return Err("нет длительности".into());
    }
    let dur = format!("{:.3}", duration_secs);
    let key = format!(
        "strip|{}|{stream_index}|{dur}|{STRIP_TILES}|{STRIP_TILE_WIDTH}|nokey|{}",
        file.display(),
        source_stamp(file)
    );
    let vf = format!("fps={STRIP_TILES}/{dur},scale={STRIP_TILE_WIDTH}:-1,tile={STRIP_TILES}x1");
    let args = vec![
        "-skip_frame".to_string(),
        "nokey".into(),
        "-i".to_string(),
        file.to_string_lossy().into_owned(),
        "-map".into(),
        format!("0:v:{stream_index}"),
        "-an".into(),
        "-vf".into(),
        vf,
        "-frames:v".into(),
        "1".into(),
        "-q:v".into(),
        THUMB_QUALITY.into(),
    ];
    exists_or_run(&key, "jpg", "image2", Lane::Media, args)
}

/// Remux выбранного видеопотока AVI в MP4 в кэше (видео копируется, без перекодирования).
/// Аудио включается опционально (`0:a:0?` — файлы без аудио не падают): MP4 не принимает
/// adpcm_ima_wav, поэтому только аудио перекодируется в AAC. Маркер "audio128" в ключе —
/// кэш предыдущих форматов (без звука / 96k) не переиспользуется.
/// faststart переносит moov в начало — вебвью может начать воспроизведение по range-запросам.
/// Отдельная «быстрая» очередь: remux не ждёт очередь миниатюр/спрайтов.
pub fn make_stream_mp4(file: &Path, stream_index: u32) -> Result<PathBuf, String> {
    let key = format!(
        "mp4|audio128|{}|{stream_index}|{}",
        file.display(),
        source_stamp(file)
    );
    let args = vec![
        "-i".to_string(),
        file.to_string_lossy().into_owned(),
        "-map".into(),
        format!("0:v:{stream_index}"),
        "-map".into(),
        "0:a:0?".into(),
        "-c".into(),
        "copy".into(),
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        "128k".into(),
        "-movflags".into(),
        "+faststart".into(),
    ];
    exists_or_run(&key, "mp4", "mp4", Lane::Player, args)
}

/// Экспорт исходной записи: копия AVI/TMP в выбранную папку без перекодирования.
/// Перезаписывает существующий файл назначения (осознанное поведение экспорта).
pub fn export_recording(file: &Path, dest_dir: &Path) -> Result<PathBuf, String> {
    let name = file
        .file_name()
        .ok_or_else(|| "нет имени файла".to_string())?;
    let dest = dest_dir.join(name);
    std::fs::copy(file, &dest).map_err(|e| format!("копирование не удалось: {e}"))?;
    Ok(dest)
}

/// Экспорт текущего кадра потока в JPEG выбранной папки (быстрый seek: -ss до -i).
/// Имя: `<файл>_<секунды>с.jpg`; перезапись существующего — как у копии записи.
pub fn export_frame(
    file: &Path,
    stream_index: u32,
    time_secs: f64,
    dest_dir: &Path,
) -> Result<PathBuf, String> {
    let stem = file
        .file_stem()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "нет имени файла".to_string())?;
    let t = format!("{time_secs:.3}");
    let dest = dest_dir.join(format!("{stem}_{time_secs:.0}с.jpg"));
    run_ffmpeg(
        &[
            "-ss",
            &t,
            "-i",
            &file.to_string_lossy(),
            "-map",
            &format!("0:v:{stream_index}"),
            "-frames:v",
            "1",
            "-q:v",
            "2",
            "-y",
            &dest.to_string_lossy(),
        ],
        Lane::Media,
    )?;
    if !cache_valid(&dest) {
        return Err("ffmpeg не создал кадр".into());
    }
    Ok(dest)
}

/// Очистка устаревшего кэша: удаляет файлы в cache_dir() старше max_age_secs
/// (по modified). После смены формата ключей старые файлы оседают навсегда.
/// Ошибки отдельных файлов молча пропускаются — кэш не критичен.
pub fn prune_media_cache(max_age_secs: u64) -> Result<usize, String> {
    let dir = cache_dir()?;
    let mut removed = 0usize;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let Some(age) = meta.modified().ok().and_then(|t| t.elapsed().ok()) else {
                continue;
            };
            if age.as_secs() > max_age_secs && std::fs::remove_file(entry.path()).is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

/// Валидация источника медиа-команд (защита от чтения произвольных файлов через ffmpeg):
/// файл обязан быть записью (.AVI/.TMP) внутри корня карты (как в delete_recording).
/// root не задан (источник ещё не выбран) — ошибка.
pub fn validate_source(file: &str, root: Option<&str>) -> Result<PathBuf, String> {
    let root = root.ok_or("источник не выбран")?;
    let root_abs = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    let file_abs = Path::new(file).canonicalize().map_err(|e| e.to_string())?;
    if !file_abs.starts_with(&root_abs) {
        return Err("файл вне корня карты".into());
    }
    let ext_ok = file_abs
        .extension()
        .map(|e| e.eq_ignore_ascii_case("avi") || e.eq_ignore_ascii_case("tmp"))
        .unwrap_or(false);
    if !ext_ok {
        return Err("медиа-команды только для записей (.AVI/.TMP)".into());
    }
    Ok(file_abs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_error_kind_classification() {
        assert!(matches!(
            MediaError::from_kind("ffmpeg недоступен: program not found".into()),
            MediaError::FfmpegMissing(_)
        ));
        assert!(matches!(
            MediaError::from_kind("ffmpeg: Invalid data".into()),
            MediaError::FfmpegFailed(_)
        ));
        assert!(matches!(
            MediaError::from_kind("нет длительности".into()),
            MediaError::Io(_)
        ));
    }

    #[test]
    fn fnv1a_is_stable() {
        assert_eq!(fnv1a(b""), FNV_OFFSET);
        assert_eq!(fnv1a(b"a"), fnv1a(b"a"));
        assert_ne!(fnv1a(b"a"), fnv1a(b"b"));
    }

    #[test]
    fn cache_key_depends_on_variant() {
        let a = cache_path("thumb|x|0|false|3", "jpg").unwrap();
        let b = cache_path("thumb|x|0|true|3", "jpg").unwrap();
        assert_ne!(a, b);
    }

    /// Штамп источника различает размер (перезаписанный файл = другой ключ).
    #[test]
    fn source_stamp_depends_on_size() {
        let dir = std::env::temp_dir().join("tzviewer_stamp_test");
        std::fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.bin");
        let b = dir.join("b.bin");
        std::fs::write(&a, [0u8; 10]).unwrap();
        std::fs::write(&b, [0u8; 20]).unwrap();
        assert_ne!(source_stamp(&a), source_stamp(&b));
        // Отсутствующий файл — валидный нейтральный штамп, не паника.
        assert!(!source_stamp(&dir.join("missing.bin")).is_empty());
    }

    /// Пустой файл кэша невалиден (след прерванной записи должен пересоздаваться).
    #[test]
    fn empty_cache_file_is_invalid() {
        let dir = std::env::temp_dir().join("tzviewer_valid_test");
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("empty.jpg");
        std::fs::write(&p, []).unwrap();
        assert!(!cache_valid(&p));
        std::fs::write(&p, [1, 2, 3]).unwrap();
        assert!(cache_valid(&p));
    }

    /// Валидация источника: файл обязан быть .AVI/.TMP внутри корня.
    #[test]
    fn validate_source_requires_root_and_extension() {
        let dir = std::env::temp_dir().join("tzviewer_validate_test");
        let events = dir.join("EVENT");
        std::fs::create_dir_all(&events).unwrap();
        let avi = events.join("NEF_260806-145536.AVI");
        std::fs::write(&avi, [0u8; 4]).unwrap();
        std::fs::write(dir.join("secret.txt"), [0u8; 4]).unwrap();
        let root = Some(dir.to_string_lossy().into_owned());

        // Внутри корня, .AVI — ок; canonicalize возвращает абсолютный путь.
        assert_eq!(
            validate_source(avi.to_str().unwrap(), root.as_deref())
                .unwrap()
                .file_name(),
            Some(avi.file_name().unwrap())
        );
        // Вне корня — отказ.
        let outside = std::env::temp_dir().join("tzviewer_outside.avi");
        std::fs::write(&outside, [0u8; 4]).unwrap();
        assert!(validate_source(outside.to_str().unwrap(), root.as_deref()).is_err());
        // Не .AVI/.TMP внутри корня — отказ.
        let txt = dir.join("secret.txt");
        assert!(validate_source(txt.to_str().unwrap(), root.as_deref()).is_err());
        // Корень не задан — отказ («источник не выбран»).
        assert!(validate_source(avi.to_str().unwrap(), None).is_err());
    }

    /// Первый NEF-файл на карте; паника с понятным сообщением, если карты нет.
    fn sample_nef() -> PathBuf {
        let entries = std::fs::read_dir(r"H:\EVENT").expect("нет H:\\EVENT — карта не вставлена?");
        entries
            .flatten()
            .find(|e| e.file_name().to_string_lossy().starts_with("NEF_"))
            .map(|e| e.path())
            .expect("нет NEF на карте")
    }

    /// Read-only для карты, запись — только в кэш. Запуск: cargo test -- --ignored
    #[test]
    #[ignore = "требует вставленной карты регистратора"]
    fn makes_thumb_and_strip_from_real_card() {
        let sample = sample_nef();
        let t = make_thumb(&sample, 0, false).expect("thumb");
        assert!(t.exists() && std::fs::metadata(&t).unwrap().len() > 0);
        let s = make_strip(&sample, 0, 25.0).expect("strip");
        assert!(s.exists() && std::fs::metadata(&s).unwrap().len() > 0);
        // Кэш переиспользуется: повторный вызов не пересоздаёт файл (тот же путь).
        let t2 = make_thumb(&sample, 0, false).expect("thumb2");
        assert_eq!(t, t2);
    }

    /// Read-only для карты, запись — только в кэш. Запуск: cargo test -- --ignored
    #[test]
    #[ignore = "требует вставленной карты регистратора"]
    fn remuxes_real_stream_to_mp4() {
        let sample = sample_nef();
        let mp4 = make_stream_mp4(&sample, 0).expect("mp4");
        assert!(mp4.exists() && std::fs::metadata(&mp4).unwrap().len() > 0);
        // Кэш переиспользуется.
        let mp42 = make_stream_mp4(&sample, 0).expect("mp42");
        assert_eq!(mp4, mp42);
    }
}

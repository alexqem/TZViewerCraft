use std::path::{Path, PathBuf};

/// Каталог кэша: %LOCALAPPDATA%\TZViewer\media.
const CACHE_DIRNAME: &str = "TZViewer";
const CACHE_SUBDIR: &str = "media";

/// Точка кадра миниатюры (с), безопасная и для 25-с клипов.
const THUMB_OFFSET_SECS: &str = "3";
/// JPEG-качество миниатюр (2–5, меньше = лучше).
const THUMB_QUALITY: &str = "3";
/// Кадров в спрайте для hover-прокрутки.
const STRIP_TILES: u32 = 6;
/// Ширина одного тайла спрайта, px.
const STRIP_TILE_WIDTH: u32 = 384;
/// Резкость ~+20% (luma amount 0.4).
const SHARP_FILTER: &str = "unsharp=5:5:0.4";
/// FNV-1a 64 (offset/prime) — детерминированный хеш имён кэша между запусками.
const FNV_OFFSET: u64 = 0xcbf29ce484222325;
const FNV_PRIME: u64 = 0x100000001b3;
/// CREATE_NO_WINDOW: ffmpeg не должен мигать консолью.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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

/// Путь кэша для ключа; key обязан включать всё, от чего зависит результат.
fn cache_path(key: &str, ext: &str) -> Result<PathBuf, String> {
    Ok(cache_dir()?.join(format!("{:016x}.{}", fnv1a(key.as_bytes()), ext)))
}

fn run_ffmpeg(args: &[&str]) -> Result<(), String> {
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

fn exists_or_run(key: &str, ext: &str, args: Vec<String>) -> Result<PathBuf, String> {
    let path = cache_path(key, ext)?;
    if !path.exists() {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let out = path.to_string_lossy().into_owned();
        // run_ffmpeg сам задаёт программу; argv — только опции и выходной файл.
        let mut argv: Vec<&str> = args.iter().map(String::as_str).collect();
        argv.extend(["-y", out.as_str()]);
        run_ffmpeg(&argv)?;
    }
    Ok(path)
}

/// Миниатюра (кадр потока) или её резкая версия в кэше.
pub fn make_thumb(file: &Path, stream_index: u32, sharp: bool) -> Result<PathBuf, String> {
    let key = format!(
        "thumb|{}|{stream_index}|{sharp}|{}",
        file.display(),
        THUMB_OFFSET_SECS
    );
    let file_arg = file.to_string_lossy().into_owned();
    let mut args: Vec<String> = vec![
        "-ss".into(),
        THUMB_OFFSET_SECS.into(),
        "-i".into(),
        file_arg,
        "-map".into(),
        format!("0:v:{stream_index}"),
        "-frames:v".into(),
        "1".into(),
    ];
    if sharp {
        args.extend(["-vf".into(), SHARP_FILTER.into()]);
    }
    args.extend(["-q:v".into(), THUMB_QUALITY.into()]);
    exists_or_run(&key, "jpg", args)
}

/// Спрайт STRIP_TILES×1 кадров всего потока для hover-прокрутки.
pub fn make_strip(file: &Path, stream_index: u32, duration_secs: f64) -> Result<PathBuf, String> {
    if !(duration_secs.is_finite() && duration_secs > 0.0) {
        return Err("нет длительности".into());
    }
    let dur = format!("{:.3}", duration_secs);
    let key = format!(
        "strip|{}|{stream_index}|{dur}|{STRIP_TILES}|{STRIP_TILE_WIDTH}",
        file.display()
    );
    let vf = format!("fps={STRIP_TILES}/{dur},scale={STRIP_TILE_WIDTH}:-1,tile={STRIP_TILES}x1");
    let args = vec![
        "-i".to_string(),
        file.to_string_lossy().into_owned(),
        "-map".into(),
        format!("0:v:{stream_index}"),
        "-vf".into(),
        vf,
        "-frames:v".into(),
        "1".into(),
        "-q:v".into(),
        THUMB_QUALITY.into(),
    ];
    exists_or_run(&key, "jpg", args)
}

/// Remux выбранного видеопотока AVI в MP4 в кэше (копирование потоков, без перекодирования).
/// faststart переносит moov в начало — вебвью может начать воспроизведение по range-запросам.
pub fn make_stream_mp4(file: &Path, stream_index: u32) -> Result<PathBuf, String> {
    let key = format!("mp4|{}|{stream_index}", file.display());
    let args = vec![
        "-i".to_string(),
        file.to_string_lossy().into_owned(),
        "-map".into(),
        format!("0:v:{stream_index}"),
        "-c".into(),
        "copy".into(),
        "-movflags".into(),
        "+faststart".into(),
    ];
    exists_or_run(&key, "mp4", args)
}

#[cfg(test)]
mod tests {
    use super::*;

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

    /// Read-only для карты, запись — только в кэш. Запуск: cargo test -- --ignored
    #[test]
    #[ignore = "требует вставленной карты регистратора"]
    fn makes_thumb_and_strip_from_real_card() {
        let nef = Path::new(r"H:\EVENT");
        let mut sample = None;
        if let Ok(entries) = std::fs::read_dir(nef) {
            for e in entries.flatten() {
                if e.file_name().to_string_lossy().starts_with("NEF_") {
                    sample = Some(e.path());
                    break;
                }
            }
        }
        let sample = sample.expect("нет NEF на карте");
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
        let nef = Path::new(r"H:\EVENT");
        let mut sample = None;
        if let Ok(entries) = std::fs::read_dir(nef) {
            for e in entries.flatten() {
                if e.file_name().to_string_lossy().starts_with("NEF_") {
                    sample = Some(e.path());
                    break;
                }
            }
        }
        let sample = sample.expect("нет NEF на карте");
        let mp4 = make_stream_mp4(&sample, 0).expect("mp4");
        assert!(mp4.exists() && std::fs::metadata(&mp4).unwrap().len() > 0);
        // Кэш переиспользуется.
        let mp42 = make_stream_mp4(&sample, 0).expect("mp42");
        assert_eq!(mp4, mp42);
    }
}

use serde::Serialize;
use std::fmt;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::str::FromStr;

#[cfg(windows)]
use windows_sys::Win32::System::WindowsProgramming::DRIVE_REMOVABLE;

/// Общая ошибка: каталог не является картой регистратора (scanner.rs и lib.rs).
pub const ERR_NOT_DASHCAM: &str = "Каталог не распознан как карта TZ-D205W";

const MARKER_CFG: &str = "__SYSTEM.CFG";
const VIDEO_DIRS: [&str; 2] = ["EVENT", "INFINITE"];
const CAPTURE_DIR: &str = "CAPTURE";

/// Разово читаемый размер заголовка AVI для разбора strh/strf.
const HEADER_READ_BYTES: usize = 262_144;
/// Максимальная глубина рекурсии RIFF (LIST/RIFF внутри LIST/RIFF).
const RIFF_MAX_DEPTH: u8 = 4;
/// Размер заголовка RIFF-чанка: fourcc (4) + размер u32 LE (4).
const CHUNK_HEADER_SIZE: usize = 8;
/// Смещение тела top-level RIFF: "RIFF" + size (8) + "AVI " (4).
const RIFF_BODY_OFFSET: usize = 12;
/// Минимальный размер strh (AVIStreamHeader).
const STRH_MIN_SIZE: usize = 36;
/// Минимальный размер strf (BITMAPINFOHEADER).
const STRF_MIN_SIZE: usize = 12;
/// Смещение scale в strh (байты 20..24).
const STRH_SCALE_OFFSET: usize = 20;
/// Смещение rate в strh (байты 24..28).
const STRH_RATE_OFFSET: usize = 24;
/// Смещение dwLength (кадров) в strh (байты 32..36).
const STRH_FRAMES_OFFSET: usize = 32;
/// Смещение biWidth в strf (байты 4..8).
const STRF_WIDTH_OFFSET: usize = 4;
/// Смещение biHeight в strf (байты 8..12).
const STRF_HEIGHT_OFFSET: usize = 8;
/// Не искать idx1 в файлах меньше этого размера (защита от мусора в предвыделенном хвосте).
const IDX1_MIN_FILE_SIZE: u64 = 4096;
/// Число букв дисков Windows (A..Z).
const DRIVE_LETTER_COUNT: u32 = 26;
/// Первая буква диска: 'A'.
const FIRST_DRIVE_LETTER: u8 = b'A';
/// Вековой префикс имени файла: YYMMDD → 20YY-MM-DD.
const CENTURY_PREFIX: &str = "20";

// Пороги ignored-теста на реальной карте (см. tests в конце файла).
#[cfg(test)]
const TEST_EVENT_DURATION_SECS: f64 = 25.0;
#[cfg(test)]
const TEST_EVENT_DURATION_TOLERANCE_SECS: f64 = 2.0;
#[cfg(test)]
const TEST_PARKING_CHUNK_SECS: f64 = 430.0;
#[cfg(test)]
const TEST_PARKING_DURATION_TOLERANCE_SECS: f64 = 30.0;
#[cfg(test)]
/// Минимум записей на карте — дым-тест сканера, не точное количество (записи удаляются).
const TEST_MIN_VIDEO_FILES: usize = 100;
#[cfg(test)]
const TEST_STREAMS_FOR_REAR: usize = 2;
#[cfg(test)]
const TEST_FRONT_WIDTH: u32 = 1920;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FileKind {
    Event,
    Continuous,
    Capture,
    Other,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RecordMode {
    Normal,
    Parking,
    Unknown,
}

/// Префикс имени файла; распознаётся через FromStr, нераспознанное → Unknown.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FilePrefix {
    Nef,
    Nnf,
    Pef,
    Pnf,
    Pmf,
    Pic,
    Unknown,
}

impl FromStr for FilePrefix {
    type Err = ();

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.to_ascii_uppercase().as_str() {
            "NEF" => Ok(Self::Nef),
            "NNF" => Ok(Self::Nnf),
            "PEF" => Ok(Self::Pef),
            "PNF" => Ok(Self::Pnf),
            "PMF" => Ok(Self::Pmf),
            "PIC" => Ok(Self::Pic),
            _ => Err(()),
        }
    }
}

impl fmt::Display for FilePrefix {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            Self::Nef => "NEF",
            Self::Nnf => "NNF",
            Self::Pef => "PEF",
            Self::Pnf => "PNF",
            Self::Pmf => "PMF",
            Self::Pic => "PIC",
            Self::Unknown => "",
        };
        f.write_str(s)
    }
}

/// Режим записи — свойство префикса: N… = нормальный, P… = парковка (plan.md §3.3).
fn mode_of(prefix: FilePrefix) -> RecordMode {
    match prefix {
        FilePrefix::Nef | FilePrefix::Nnf => RecordMode::Normal,
        FilePrefix::Pef | FilePrefix::Pnf | FilePrefix::Pmf => RecordMode::Parking,
        _ => RecordMode::Unknown,
    }
}

#[derive(Serialize, Clone)]
pub struct StreamInfo {
    pub index: u32,
    pub width: u32,
    pub height: u32,
}

/// Аудиопоток из strf (WAVEFORMATEX): формат-тег, частота, каналы.
#[derive(Serialize, Clone)]
pub struct AudioInfo {
    pub format_tag: u16,
    pub sample_rate: u32,
    pub channels: u16,
}

#[derive(Serialize, Clone)]
pub struct VideoFile {
    pub path: String,
    pub file_name: String,
    /// EVENT | INFINITE | (имя папки, если файл вне ожидаемых мест)
    pub folder: String,
    pub prefix: FilePrefix,
    pub kind: FileKind,
    pub mode: RecordMode,
    /// "2026-08-06 14:55:36" или null
    pub timestamp: Option<String>,
    pub size: u64,
    pub duration_secs: Option<f64>,
    pub fps: Option<f64>,
    pub streams: Vec<StreamInfo>,
    /// false = запись не завершена (нет idx1)
    pub has_idx1: bool,
    /// Аудиопоток (strh fccType = "auds" + параметры из strf); None = аудио нет
    pub audio: Option<AudioInfo>,
}

#[derive(Serialize)]
pub struct DriveInfo {
    pub letter: String,
    pub label: Option<String>,
    pub is_removable: bool,
    pub free_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub is_dashcam: bool,
}

#[derive(Serialize)]
pub struct CleanupSummary {
    pub deleted_files: u32,
    pub freed_bytes: u64,
}

/// Признаки карты регистратора: `__SYSTEM.CFG` начинается с "TZ-D205W"
/// или присутствуют каталоги EVENT/INFINITE.
pub fn is_dashcam_card(root: &Path) -> bool {
    let cfg = root.join(MARKER_CFG);
    if let Ok(mut f) = fs::File::open(&cfg) {
        let mut head = [0u8; 8];
        if f.read_exact(&mut head).is_ok() {
            return &head == b"TZ-D205W";
        }
    }
    VIDEO_DIRS.iter().any(|d| root.join(d).is_dir())
}

fn drive_type(letter: &str) -> u32 {
    #[cfg(windows)]
    unsafe {
        let wide: Vec<u16> = letter.encode_utf16().collect();
        windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(wide.as_ptr())
    }
    #[cfg(not(windows))]
    {
        0
    }
}

fn volume_info(letter: &str) -> (Option<String>, Option<u64>, Option<u64>) {
    #[cfg(windows)]
    unsafe {
        let root: Vec<u16> = format!("{}\\", letter).encode_utf16().collect();
        let mut buf = [0u16; 261];
        let mut serial: u32 = 0;
        let mut max_component: u32 = 0;
        let mut fs_len: u32 = 0;
        let mut free: u64 = 0;
        let mut total: u64 = 0;
        let ok = windows_sys::Win32::Storage::FileSystem::GetVolumeInformationW(
            root.as_ptr(),
            buf.as_mut_ptr(),
            buf.len() as u32,
            &mut serial,
            &mut max_component,
            &mut fs_len,
            std::ptr::null_mut(),
            0,
        );
        let label = if ok != 0 {
            let end = buf.iter().position(|&c| c == 0).unwrap_or(0);
            Some(String::from_utf16_lossy(&buf[..end]))
        } else {
            None
        };
        let ok2 = windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
            root.as_ptr(),
            &mut free,
            &mut total,
            std::ptr::null_mut(),
        );
        let sizes = if ok2 != 0 {
            (Some(free), Some(total))
        } else {
            (None, None)
        };
        (label, sizes.0, sizes.1)
    }
    #[cfg(not(windows))]
    {
        (None, None, None)
    }
}

pub fn list_drives() -> Vec<DriveInfo> {
    let mut out = Vec::new();
    for i in 0..DRIVE_LETTER_COUNT {
        let letter = format!("{}:", (FIRST_DRIVE_LETTER + i as u8) as char);
        let root = format!("{}\\", letter);
        if !Path::new(&root).is_dir() {
            continue;
        }
        let removable = drive_type(&letter) == DRIVE_REMOVABLE;
        let (label, free, total) = volume_info(&letter);
        let is_dashcam = is_dashcam_card(Path::new(&root));
        out.push(DriveInfo {
            letter,
            label,
            is_removable: removable,
            free_bytes: free,
            total_bytes: total,
            is_dashcam,
        });
    }
    out
}

/// Разбор имени `PREFIX_YYMMDD-HHMMSS.AVI` (17 символов). Возвращает (prefix, timestamp).
fn parse_file_name(name: &str) -> Option<(FilePrefix, String)> {
    let stem = name.rsplit_once('.')?.0;
    let b = stem.as_bytes();
    if b.len() != 17 || b[3] != b'_' || b[10] != b'-' {
        return None;
    }
    let digits = |s: &[u8]| s.iter().all(|c| c.is_ascii_digit());
    if !b[..3].iter().all(|c| c.is_ascii_alphanumeric())
        || !digits(&b[4..10])
        || !digits(&b[11..17])
    {
        return None;
    }
    // Префикс и таймстемп независимы: нераспознанный префикс не должен терять
    // таймстемп (иначе файл уходит в пустую дневную группу в конец списка).
    let prefix = stem[..3]
        .parse::<FilePrefix>()
        .unwrap_or(FilePrefix::Unknown);
    let ts = format!(
        "{}{}-{}-{} {}:{}:{}",
        CENTURY_PREFIX,
        &stem[4..6],
        &stem[6..8],
        &stem[8..10],
        &stem[11..13],
        &stem[13..15],
        &stem[15..17]
    );
    Some((prefix, ts))
}

/// Рекурсивный обход RIFF: top-level chunk'и с заходом в LIST/RIFF.
fn riff_walk(
    data: &[u8],
    start: usize,
    end: usize,
    depth: u8,
    visit: &mut impl FnMut(&[u8; 4], usize, u32) -> bool,
) {
    if depth > RIFF_MAX_DEPTH {
        return;
    }
    let mut pos = start;
    while pos + CHUNK_HEADER_SIZE <= end {
        let cc: [u8; 4] = data[pos..pos + 4].try_into().unwrap_or([0; 4]);
        let sz = u32::from_le_bytes(
            data[pos + 4..pos + CHUNK_HEADER_SIZE]
                .try_into()
                .unwrap_or([0; 4]),
        ) as usize;
        let body = pos + CHUNK_HEADER_SIZE;
        if cc == *b"LIST" || cc == *b"RIFF" {
            let inner_end = (body + 4 + sz).min(end);
            if body + 4 <= inner_end {
                visit(&cc, pos, sz as u32);
                riff_walk(data, body + 4, inner_end, depth + 1, visit);
            }
        } else {
            if !visit(&cc, pos, sz as u32) {
                return;
            }
        }
        pos = body + sz + (sz & 1);
        if pos > end {
            break;
        }
    }
}

/// Заголовки AVI: видеопотоки (strh/strf) + наличие idx1 (поиск в хвосте файла).
fn parse_avi(path: &Path, size: u64) -> (Option<f64>, Vec<StreamInfo>, bool, Option<AudioInfo>) {
    let mut fps = None;
    let mut streams = Vec::new();
    let mut audio = None;
    let mut head = vec![0u8; HEADER_READ_BYTES.min(size as usize)];
    if let Ok(mut f) = fs::File::open(path) {
        if f.read_exact(&mut head).is_err() {
            return (None, streams, false, None);
        }
        // strf следует сразу за своим strh; идём одним проходом.
        let mut expect_strf_vids = false;
        let mut expect_strf_auds = false;
        riff_walk(
            &head,
            RIFF_BODY_OFFSET,
            head.len(),
            0,
            &mut |cc, pos, sz| {
                if cc == b"strh" && sz >= STRH_MIN_SIZE as u32 {
                    let b = &head[pos + CHUNK_HEADER_SIZE..pos + CHUNK_HEADER_SIZE + STRH_MIN_SIZE];
                    let is_vids = b[..4] == *b"vids";
                    let is_auds = b[..4] == *b"auds";
                    expect_strf_vids = is_vids;
                    expect_strf_auds = is_auds;
                    if is_vids {
                        let scale = u32::from_le_bytes(
                            b[STRH_SCALE_OFFSET..STRH_SCALE_OFFSET + 4]
                                .try_into()
                                .unwrap(),
                        );
                        let rate = u32::from_le_bytes(
                            b[STRH_RATE_OFFSET..STRH_RATE_OFFSET + 4]
                                .try_into()
                                .unwrap(),
                        );
                        let frames = u32::from_le_bytes(
                            b[STRH_FRAMES_OFFSET..STRH_FRAMES_OFFSET + 4]
                                .try_into()
                                .unwrap(),
                        );
                        if scale > 0 {
                            let f_ = rate as f64 / scale as f64;
                            if fps.is_none() {
                                fps = Some(frames as f64 / f_);
                            }
                        }
                    }
                } else if *cc == *b"strf" && (expect_strf_vids || expect_strf_auds) {
                    // доступные данные чанка — но не дальше конца прочитанного заголовка
                    let avail = &head[pos + CHUNK_HEADER_SIZE..];
                    let b = &avail[..avail.len().min(sz as usize)];
                    if expect_strf_vids && b.len() >= STRF_MIN_SIZE {
                        let b = &b[..STRF_MIN_SIZE];
                        let w = u32::from_le_bytes(
                            b[STRF_WIDTH_OFFSET..STRF_WIDTH_OFFSET + 4]
                                .try_into()
                                .unwrap(),
                        );
                        let h = u32::from_le_bytes(
                            b[STRF_HEIGHT_OFFSET..STRF_HEIGHT_OFFSET + 4]
                                .try_into()
                                .unwrap(),
                        );
                        streams.push(StreamInfo {
                            index: streams.len() as u32,
                            width: w,
                            height: h,
                        });
                    } else if expect_strf_auds && b.len() >= 8 {
                        // WAVEFORMATEX: wFormatTag(2) nChannels(2) nSamplesPerSec(4)
                        audio = Some(AudioInfo {
                            format_tag: u16::from_le_bytes(b[0..2].try_into().unwrap()),
                            channels: u16::from_le_bytes(b[2..4].try_into().unwrap()),
                            sample_rate: u32::from_le_bytes(b[4..8].try_into().unwrap()),
                        });
                    }
                    expect_strf_vids = false;
                    expect_strf_auds = false;
                }
                true
            },
        );
    }
    // idx1: топ-уровневый чанк сразу после movi (не в конце файла — дальше идут GPS-чанки
    // и предвыделенное пустое место). Идём по заголовкам top-level, без чтения данных.
    let mut has_idx1 = false;
    if size > IDX1_MIN_FILE_SIZE {
        if let Ok(mut f) = fs::File::open(path) {
            use std::io::{Seek, SeekFrom};
            let mut pos: u64 = RIFF_BODY_OFFSET as u64;
            while pos + CHUNK_HEADER_SIZE as u64 <= size {
                if f.seek(SeekFrom::Start(pos)).is_err() {
                    break;
                }
                let mut hdr = [0u8; CHUNK_HEADER_SIZE];
                if f.read_exact(&mut hdr).is_err() {
                    break;
                }
                let sz = u32::from_le_bytes(hdr[4..CHUNK_HEADER_SIZE].try_into().unwrap()) as u64;
                if &hdr[..4] == b"idx1" {
                    has_idx1 = true;
                    break;
                }
                pos += CHUNK_HEADER_SIZE as u64 + sz + (sz & 1);
                // защита от битых размеров в предвыделенном хвосте
                if sz > size {
                    break;
                }
            }
        }
    }
    (fps, streams, has_idx1, audio)
}

pub fn scan_card(root: &Path) -> Vec<VideoFile> {
    let mut out = Vec::new();
    // Ожидаемые каталоги + остальное содержимое не теряем
    let mut dirs: Vec<(String, std::path::PathBuf)> = VIDEO_DIRS
        .iter()
        .map(|d| (d.to_string(), root.join(d)))
        .collect();
    dirs.push((CAPTURE_DIR.to_string(), root.join(CAPTURE_DIR)));
    for (folder, dir) in dirs {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let (prefix, timestamp) = parse_file_name(&name)
                .map(|(p, ts)| (p, Some(ts)))
                .unwrap_or((FilePrefix::Unknown, None));
            if folder == CAPTURE_DIR {
                out.push(VideoFile {
                    path: path.to_string_lossy().into_owned(),
                    file_name: name,
                    folder: folder.clone(),
                    prefix,
                    kind: FileKind::Capture,
                    mode: RecordMode::Unknown,
                    timestamp,
                    size,
                    duration_secs: None,
                    fps: None,
                    streams: vec![],
                    has_idx1: false,
                    audio: None,
                });
                continue;
            }
            let kind = match folder.as_str() {
                "EVENT" => FileKind::Event,
                "INFINITE" => FileKind::Continuous,
                _ => FileKind::Other,
            };
            let (fps, streams, has_idx1, audio) = parse_avi(&path, size);
            let duration = fps.filter(|_| has_idx1);
            out.push(VideoFile {
                path: path.to_string_lossy().into_owned(),
                file_name: name,
                folder: folder.clone(),
                prefix,
                kind,
                mode: mode_of(prefix),
                timestamp,
                size,
                duration_secs: duration,
                fps,
                streams,
                has_idx1,
                audio,
            });
        }
    }
    out.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
    out
}

/// Очистка записей: удаляет *.AVI в EVENT/INFINITE (или только EVENT), опционально PIC_*.TMP в CAPTURE.
pub fn cleanup_recordings(
    root: &Path,
    include_captures: bool,
    events_only: bool,
) -> Result<CleanupSummary, String> {
    if !is_dashcam_card(root) {
        return Err(ERR_NOT_DASHCAM.into());
    }
    let mut summary = CleanupSummary {
        deleted_files: 0,
        freed_bytes: 0,
    };
    let dirs: [&str; 2] = if events_only {
        ["EVENT", ""]
    } else {
        VIDEO_DIRS
    };
    for dir in dirs.iter().filter(|d| !d.is_empty()).map(|d| root.join(d)) {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let is_avi = path
                .extension()
                .map(|e| e.eq_ignore_ascii_case("avi"))
                .unwrap_or(false);
            if !is_avi {
                continue;
            }
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            if fs::remove_file(&path).is_ok() {
                summary.deleted_files += 1;
                summary.freed_bytes += size;
            }
        }
    }
    if include_captures {
        let dir = root.join(CAPTURE_DIR);
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let is_pic = entry.file_name().to_string_lossy().starts_with("PIC_");
                let is_tmp = path
                    .extension()
                    .map(|e| e.eq_ignore_ascii_case("tmp"))
                    .unwrap_or(false);
                if is_pic && is_tmp {
                    let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                    if fs::remove_file(&path).is_ok() {
                        summary.deleted_files += 1;
                        summary.freed_bytes += size;
                    }
                }
            }
        }
    }
    Ok(summary)
}

/// Удаление файла: на Windows — в корзину (SHFileOperation, FOF_ALLOWUNDO),
/// иначе безвозвратно (код должен компилироваться и вне Windows).
fn remove_file_or_recycle(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        // canonicalize() даёт verbatim-путь \\?\C:\... — SHFileOperationW его не
        // принимает и возвращает DE_INVALIDFILES (124). Снимаем префикс
        // (\\?\UNC\server\share → \\server\share, \\?\C:\ → C:\).
        let s = path.to_string_lossy();
        let plain = if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            format!(r"\\{rest}")
        } else if let Some(rest) = s.strip_prefix(r"\\?\") {
            rest.to_string()
        } else {
            s.into_owned()
        };
        to_recycle_bin(Path::new(&plain))
    }
    #[cfg(not(windows))]
    {
        fs::remove_file(path).map_err(|e| e.to_string())
    }
}

/// Очистка служебного буфера захвата: PIC_*.TMP в CAPTURE уходят в корзину
/// (как и одиночное удаление записей). Только на карте регистратора.
/// Буфер создаётся самим регистратором под функцию «снимок» и пересоздаётся им при необходимости.
pub fn cleanup_capture_buffer(root: &Path) -> Result<usize, String> {
    if !is_dashcam_card(root) {
        return Err(ERR_NOT_DASHCAM.into());
    }
    let mut deleted = 0usize;
    if let Ok(entries) = fs::read_dir(root.join(CAPTURE_DIR)) {
        for entry in entries.flatten() {
            let path = entry.path();
            let is_pic = entry.file_name().to_string_lossy().starts_with("PIC_");
            let is_tmp = path
                .extension()
                .map(|e| e.eq_ignore_ascii_case("tmp"))
                .unwrap_or(false);
            if !(is_pic && is_tmp && path.is_file()) {
                continue;
            }
            // deleted считается только при успешном удалении.
            if remove_file_or_recycle(&path).is_ok() {
                deleted += 1;
            }
        }
    }
    Ok(deleted)
}

/// Удаление одиночной записи в корзину (SHFileOperation, FOF_ALLOWUNDO).
/// Разрешены только файлы записей (.AVI/.TMP) внутри корня карты.
/// Примечание: на съёмных картах Windows может не поддерживать корзину —
/// тогда файл удаляется сразу (поведение SHFileOperation, честно сообщаем в UI).
pub fn delete_recording(file: &Path, root: &Path) -> Result<(), String> {
    let ext_ok = file
        .extension()
        .map(|e| e.eq_ignore_ascii_case("avi") || e.eq_ignore_ascii_case("tmp"))
        .unwrap_or(false);
    if !ext_ok {
        return Err("удалять можно только записи (.AVI/.TMP)".into());
    }
    let root_abs = root.canonicalize().map_err(|e| e.to_string())?;
    let file_abs = file.canonicalize().map_err(|e| e.to_string())?;
    if !file_abs.starts_with(&root_abs) {
        return Err("файл вне корня карты".into());
    }
    if !file_abs.is_file() {
        return Err("файл не найден".into());
    }
    remove_file_or_recycle(&file_abs)
}

/// Windows: корзина через SHFileOperationW (FOF_ALLOWUNDO).
#[cfg(windows)]
fn to_recycle_bin(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW,
        SHFileOperationW,
    };
    let mut from: Vec<u16> = path.as_os_str().encode_wide().collect();
    // Список путей завершается двойным нулём.
    from.push(0);
    from.push(0);
    let mut op: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
    op.wFunc = FO_DELETE;
    op.pFrom = from.as_ptr();
    op.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16;
    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 {
        return Err(format!(
            "SHFileOperation: код {code} (файл мог быть удалён без корзины)"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Фикс DE_INVALIDFILES (124): canonicalize даёт verbatim-путь \\?\C:\...,
    /// SHFileOperationW его не принимает. Тест создаёт файл, удаляет в корзину
    /// реальным SHFileOperation и проверяет, что файл исчез.
    #[test]
    #[cfg(windows)]
    fn deletes_real_file_via_shfileoperation() {
        let dir = std::env::temp_dir().join(format!("tzv-del-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("NEF_260806-145536.AVI");
        fs::write(&file, b"test data").unwrap();
        // как в delete_recording: canonicalize → verbatim-путь
        let abs = file.canonicalize().unwrap();
        remove_file_or_recycle(&abs).expect("удаление в корзину должно работать");
        assert!(!file.exists(), "файл должен исчезнуть");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_dashcam_file_name() {
        let (p, ts) = parse_file_name("NEF_260806-145536.AVI").unwrap();
        assert_eq!(p, FilePrefix::Nef);
        assert_eq!(ts, "2026-08-06 14:55:36");
        let (pic, _) = parse_file_name("PIC_100101-000000.TMP").unwrap();
        assert_eq!(pic, FilePrefix::Pic); // тип (capture) определяется папкой, не именем
        // Неизвестный префикс сохраняет таймстемп (файл не теряется из группировки).
        let (xyz, ts_xyz) = parse_file_name("XYZ_260806-145536.AVI").unwrap();
        assert_eq!(xyz, FilePrefix::Unknown);
        assert_eq!(ts_xyz, "2026-08-06 14:55:36");
        assert!(parse_file_name("readme.txt").is_none());
        assert_eq!(mode_of(FilePrefix::Nef), RecordMode::Normal);
        assert_eq!(mode_of(FilePrefix::Pnf), RecordMode::Parking);
        assert_eq!(FilePrefix::Unknown.to_string(), "");
    }

    /// Read-only проверка на реальной карте. Запуск: cargo test -- --ignored
    #[test]
    #[ignore = "требует вставленной карты регистратора"]
    fn scans_real_card() {
        let root = Path::new("H:\\");
        assert!(is_dashcam_card(root), "карта не распознана");
        let files = scan_card(root);
        let avi = files.iter().filter(|f| f.kind != FileKind::Capture).count();
        assert!(
            avi > TEST_MIN_VIDEO_FILES,
            "ожидалось >{TEST_MIN_VIDEO_FILES} записей, получено {avi}"
        );
        let nef = files
            .iter()
            .find(|f| f.prefix == FilePrefix::Nef)
            .expect("нет NEF");
        assert_eq!(
            nef.streams.len(),
            TEST_STREAMS_FOR_REAR,
            "в NEF должно быть 2 потока"
        );
        assert_eq!(nef.streams[0].width, TEST_FRONT_WIDTH);
        let audio = nef.audio.as_ref().expect("в NEF должен быть аудиопоток");
        assert_eq!(audio.sample_rate, 32000, "аудио 32 кГц (ffprobe)");
        assert_eq!(audio.channels, 2, "аудио стерео (ffprobe)");
        let event_dur = nef.duration_secs.expect("NEF: нет длительности");
        assert!((event_dur - TEST_EVENT_DURATION_SECS).abs() < TEST_EVENT_DURATION_TOLERANCE_SECS);
        // Самый длинный PNF — завершённый парковочный чанк ~430 с; короткие PNF
        // (запись прервана) на карте допустимы.
        let dur = files
            .iter()
            .filter(|f| f.prefix == FilePrefix::Pnf)
            .filter_map(|f| f.duration_secs)
            .fold(f64::NEG_INFINITY, f64::max);
        assert!(
            (dur - TEST_PARKING_CHUNK_SECS).abs() < TEST_PARKING_DURATION_TOLERANCE_SECS,
            "PNF: максимальная длительность {dur} с, ожидалось ~{TEST_PARKING_CHUNK_SECS} с (±{TEST_PARKING_DURATION_TOLERANCE_SECS} с)"
        );
    }
}

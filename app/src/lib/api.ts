import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { CleanupSummary, DriveInfo, VideoFile } from "./types";

export const api = {
  listDrives: () => invoke<DriveInfo[]>("list_removable_drives"),
  /** Открыть внешний URL штатным браузером (плагин opener). */
  openExternal: (url: string) => openUrl(url),
  scanCard: (root: string) => invoke<VideoFile[]>("scan_dashcam_card", { root }),
  cleanupRecordings: (root: string, includeCaptures: boolean, eventsOnly: boolean) =>
    invoke<CleanupSummary>("cleanup_dashcam_card", { root, includeCaptures, eventsOnly }),
  /** Очистка буфера CAPTURE (PIC_*.TMP) на карте; возвращает число удалённых. */
  cleanupCaptures: (root: string) => invoke<number>("cleanup_capture_buffer", { root }),
  /** Кэшированная миниатюра потока; variant sharp = +резкость (~+20%).
   *  root — корень карты для валидации пути на бэкенде (null = источник не выбран). */
  getThumb: (file: string, streamIndex: number, sharp: boolean, root: string | null) =>
    invoke<string>("get_media_thumb", { file, streamIndex, sharp, root }),
  /** Спрайт из 6 кадров всего клипа для hover-прокрутки превью. */
  getStrip: (file: string, streamIndex: number, durationSecs: number, root: string | null) =>
    invoke<string>("get_media_strip", { file, streamIndex, durationSecs, root }),
  /** Remux потока в MP4 в кэше (для плеера); возвращает URL asset-протокола. */
  getStreamUrl: (file: string, streamIndex: number, root: string | null) =>
    invoke<string>("get_stream_mp4", { file, streamIndex, root }).then(mediaUrl),
  /** Удаление записи в корзину (только .AVI/.TMP внутри корня карты). */
  deleteRecording: (file: string, root: string) =>
    invoke<void>("delete_recording", { file, root }),
  /** Удаление файлов медиа-кэша старше maxAgeSecs; возвращает число удалённых. */
  pruneMediaCache: (maxAgeSecs: number) =>
    invoke<number>("prune_media_cache", { maxAgeSecs }),
  /** Стартовая проверка ffmpeg; возвращает строку версии или ошибку для баннера. */
  checkFfmpeg: () => invoke<string>("check_ffmpeg"),
  /** Экспорт исходной записи в выбранную папку (нативный диалог); "" = отмена. */
  exportRecording: (file: string, root: string | null) =>
    invoke<string>("export_recording", { file, root }),
  /** Экспорт текущего кадра потока в JPEG выбранной папки; "" = отмена. */
  exportFrame: (file: string, root: string | null, streamIndex: number, timeSecs: number) =>
    invoke<string>("export_frame", { file, root, streamIndex, timeSecs }),
};

/** Путь кэша → URL asset-протокола (область ограничена tauri.conf assetProtocol). */
export function mediaUrl(cachePath: string): string {
  return convertFileSrc(cachePath);
}

/// Ошибка медиа-команд приходит структурированной ({ code, message }); прочие — строки.
/// Единая точка превращения в человекочитаемый текст.
export function errorText(e: unknown): string {
  const obj = e as { message?: unknown } | null;
  return obj && typeof obj === "object" && typeof obj.message === "string"
    ? obj.message
    : String(e);
}

/// Код структурированной ошибки ("ffmpeg_missing", "invalid_source", …) или null.
export function errorCode(e: unknown): string | null {
  const obj = e as { code?: unknown } | null;
  return obj && typeof obj === "object" && typeof obj.code === "string" ? obj.code : null;
}

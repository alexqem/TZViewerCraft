import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { CleanupSummary, DriveInfo, VideoFile } from "./types";

export const api = {
  listDrives: () => invoke<DriveInfo[]>("list_removable_drives"),
  scanCard: (root: string) => invoke<VideoFile[]>("scan_dashcam_card", { root }),
  cleanupRecordings: (root: string, includeCaptures: boolean, eventsOnly: boolean) =>
    invoke<CleanupSummary>("cleanup_dashcam_card", { root, includeCaptures, eventsOnly }),
  /** Очистка буфера CAPTURE (PIC_*.TMP) на карте; возвращает число удалённых. */
  cleanupCaptures: (root: string) => invoke<number>("cleanup_capture_buffer", { root }),
  /** Кэшированная миниатюра потока; variant sharp = +резкость (~+20%). */
  getThumb: (file: string, streamIndex: number, sharp: boolean) =>
    invoke<string>("get_media_thumb", { file, streamIndex, sharp }),
  /** Спрайт из 6 кадров всего клипа для hover-прокрутки превью. */
  getStrip: (file: string, streamIndex: number, durationSecs: number) =>
    invoke<string>("get_media_strip", { file, streamIndex, durationSecs }),
  /** Remux потока в MP4 в кэше (для плеера); возвращает URL asset-протокола. */
  getStreamUrl: (file: string, streamIndex: number) =>
    invoke<string>("get_stream_mp4", { file, streamIndex }).then(mediaUrl),
  /** Удаление записи в корзину (только .AVI/.TMP внутри корня карты). */
  deleteRecording: (file: string, root: string) =>
    invoke<void>("delete_recording", { file, root }),
};

/** Путь кэша → URL asset-протокола (область ограничена tauri.conf assetProtocol). */
export function mediaUrl(cachePath: string): string {
  return convertFileSrc(cachePath);
}

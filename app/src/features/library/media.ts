import { api, mediaUrl } from "@/lib/api";
import type { VideoFile } from "@/lib/types";

// Кэш готовых URL: миниатюры и спрайты запрашиваются один раз за сессию.
const thumbs = new Map<string, string>();
const strips = new Map<string, string>();

export function thumbUrl(
  file: VideoFile,
  streamIndex: number,
  sharp: boolean,
): Promise<string> {
  const key = `${file.path}|${streamIndex}|${sharp}`;
  const cached = thumbs.get(key);
  if (cached) return Promise.resolve(cached);
  return api
    .getThumb(file.path, streamIndex, sharp)
    .then((p) => {
      const url = mediaUrl(p);
      thumbs.set(key, url);
      return url;
    });
}

export function stripUrl(
  file: VideoFile,
  streamIndex: number,
): Promise<string | null> {
  if (file.duration_secs == null) return Promise.resolve(null);
  const key = `${file.path}|${streamIndex}`;
  const cached = strips.get(key);
  if (cached) return Promise.resolve(cached);
  return api
    .getStrip(file.path, streamIndex, file.duration_secs)
    .then((p) => {
      const url = mediaUrl(p);
      strips.set(key, url);
      return url;
    })
    .catch(() => null);
}

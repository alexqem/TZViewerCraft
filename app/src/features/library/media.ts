import { api, mediaUrl } from "@/lib/api";
import type { VideoFile } from "@/lib/types";

// Кэш готовых URL: миниатюры/спрайты/потоки запрашиваются один раз за сессию.
const thumbs = new Map<string, string>();
const strips = new Map<string, string>();
const streams = new Map<string, string>();
// In-flight: повторный вызов (hover, StrictMode, двойной клик) дожидается
// уже запущенной генерации, а не заводит второй ffmpeg-процесс.
// Ключи неймспейсами (thumb:/strip:/mp4:) — без этого strip и remux коллидировали.
const inflight = new Map<string, Promise<string>>();
// Отрицательный кэш сессии: неудача не ретраится на каждый hover.
const failed = new Set<string>();

function once(key: string, make: () => Promise<string>): Promise<string> {
  const running = inflight.get(key);
  if (running) return running;
  if (failed.has(key)) return Promise.reject(new Error("ранее не удалось (кэш сессии)"));
  const p = make()
    .catch((e) => {
      failed.add(key);
      throw e;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function thumbUrl(file: VideoFile, streamIndex: number, sharp: boolean): Promise<string> {
  const key = `thumb:${file.path}|${streamIndex}|${sharp}`;
  const cached = thumbs.get(key);
  if (cached) return Promise.resolve(cached);
  return once(key, () =>
    api.getThumb(file.path, streamIndex, sharp).then((p) => {
      const url = mediaUrl(p);
      thumbs.set(key, url);
      return url;
    }),
  );
}

export function stripUrl(file: VideoFile, streamIndex: number): Promise<string | null> {
  if (file.duration_secs == null) return Promise.resolve(null);
  const key = `strip:${file.path}|${streamIndex}`;
  const cached = strips.get(key);
  if (cached) return Promise.resolve(cached);
  return once(key, () =>
    api
      .getStrip(file.path, streamIndex, file.duration_secs as number)
      .then((p) => {
        const url = mediaUrl(p);
        strips.set(key, url);
        return url;
      }),
  ).catch(() => null);
}

/** URL remux-потока для плеера (кэшируется на сессию). */
export function streamUrl(file: VideoFile, streamIndex: number): Promise<string> {
  const key = `mp4:${file.path}|${streamIndex}`;
  const cached = streams.get(key);
  if (cached) return Promise.resolve(cached);
  return once(key, () =>
    api.getStreamUrl(file.path, streamIndex).then((url) => {
      streams.set(key, url);
      return url;
    }),
  );
}

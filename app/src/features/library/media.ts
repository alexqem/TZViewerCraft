import { api, mediaUrl } from "@/lib/api";
import type { VideoFile } from "@/lib/types";

// Корень карты для валидации медиа-команд на бэкенде: задаётся после успешного
// скана (setMediaRoot), до него null — бэкенд честно отвечает «источник не выбран».
let mediaRoot: string | null = null;
export function setMediaRoot(root: string | null) {
  mediaRoot = root;
}

// Кэш готовых URL: миниатюры/спрайты/потоки запрашиваются один раз за сессию.
const thumbs = new Map<string, string>();
const strips = new Map<string, string>();
const streams = new Map<string, string>();
// In-flight: повторный вызов (hover, StrictMode, двойной клик) дожидается
// уже запущенной генерации, а не заводит второй ffmpeg-процесс.
// Ключи неймспейсами (thumb:/strip:/mp4:) — без этого strip и remux коллидировали.
const inflight = new Map<string, Promise<string>>();
// Отрицательный кэш сессии: неудача не ретраится на каждый hover.
// Храним исходную ошибку: повторный вызов отклоняется с ней же — UI показывает
// честную причину (например «ffmpeg недоступен»), а не подменённое сообщение.
const failures = new Map<string, unknown>();

/// Сброс отрицательного кэша: после успешной установки ffmpeg (проверка снова)
/// или при смене корня карты старые неудачи не должны жить вечно.
export function resetMediaFailures() {
  failures.clear();
}

function once(key: string, make: () => Promise<string>): Promise<string> {
  const running = inflight.get(key);
  if (running) return running;
  if (failures.has(key)) return Promise.reject(failures.get(key));
  const p = make()
    .catch((e) => {
      failures.set(key, e);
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
    api.getThumb(file.path, streamIndex, sharp, mediaRoot).then((p) => {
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
      .getStrip(file.path, streamIndex, file.duration_secs as number, mediaRoot)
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
    api.getStreamUrl(file.path, streamIndex, mediaRoot).then((url) => {
      streams.set(key, url);
      return url;
    }),
  );
}

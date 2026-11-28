import type { VideoFile } from "@/lib/types";

/// Минимальное число видеопотоков, при котором в AVI есть задняя камера
/// (поток 0 = передняя, поток 1 = задняя; plan.md §3.3).
export const MIN_STREAMS_FOR_REAR = 2;
/// Индекс заднего потока внутри AVI (00dc = передняя, 02dc = задняя).
/// Используется превью при фильтре «Камера: задняя» и будет использоваться
/// плеером в Phase 3 (выбор потока для remux).
export const REAR_STREAM_INDEX = 1;

/// Смысловая категория записи для вкладок/счётчиков (event/continuous/parking/capture/other).
export type Category = "event" | "continuous" | "parking" | "capture" | "other";

export function categoryOf(file: VideoFile): Category {
  if (file.kind === "capture") return "capture";
  if (file.mode === "parking") return "parking";
  if (file.kind === "event") return "event";
  if (file.kind === "continuous") return "continuous";
  return "other";
}

export function isParking(file: VideoFile): boolean {
  return file.kind !== "capture" && file.mode === "parking";
}

export function isSelectable(file: VideoFile): boolean {
  return file.kind !== "capture";
}

export function hasRear(file: VideoFile): boolean {
  return file.streams.length >= MIN_STREAMS_FOR_REAR;
}

/// Есть ли вообще разобранные видеопотоки (заголовок AVI прочитан).
/// Бейдж «Нет заднего потока» показывается только при наличии информации о потоках:
/// файл без распарсенных потоков не даёт оснований утверждать, что заднего нет.
export function hasStreamInfo(file: VideoFile): boolean {
  return file.streams.length > 0;
}

/// Подпись префикса для UI (бэкенд присылает snake_case-enum, показываем как на карте).
export const PREFIX_LABELS: Record<VideoFile["prefix"], string> = {
  nef: "NEF",
  nnf: "NNF",
  pef: "PEF",
  pnf: "PNF",
  pmf: "PMF",
  pic: "PIC",
  unknown: "",
};

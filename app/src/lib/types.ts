/// Типы, зеркалящие Rust-структуры в src-tauri/src/scanner.rs
/// (enums с #[serde(rename_all = "snake_case")]).
import type { Category } from "@/lib/classification";

export const FILE_KIND = {
  event: "event",
  continuous: "continuous",
  capture: "capture",
  other: "other",
} as const;
export type VideoKind = (typeof FILE_KIND)[keyof typeof FILE_KIND];

export const RECORD_MODE = {
  normal: "normal",
  parking: "parking",
  unknown: "unknown",
} as const;
export type RecordMode = (typeof RECORD_MODE)[keyof typeof RECORD_MODE];

export const FILE_PREFIX = {
  nef: "nef",
  nnf: "nnf",
  pef: "pef",
  pnf: "pnf",
  pmf: "pmf",
  pic: "pic",
  unknown: "unknown",
} as const;
export type FilePrefix = (typeof FILE_PREFIX)[keyof typeof FILE_PREFIX];

export interface StreamInfo {
  index: number;
  width: number;
  height: number;
}

export interface VideoFile {
  path: string;
  file_name: string;
  folder: string;
  prefix: FilePrefix;
  kind: VideoKind;
  mode: RecordMode;
  timestamp: string | null;
  size: number;
  duration_secs: number | null;
  fps: number | null;
  streams: StreamInfo[];
  has_idx1: boolean;
  audio: { format_tag: number; sample_rate: number; channels: number } | null;
}

export interface DriveInfo {
  letter: string;
  label: string | null;
  is_removable: boolean;
  free_bytes: number | null;
  total_bytes: number | null;
  is_dashcam: boolean;
}

export interface CleanupSummary {
  deleted_files: number;
  freed_bytes: number;
}

/// Ключи сортировки списка.
export type SortKey = "dateDesc" | "dateAsc" | "durationDesc" | "sizeDesc" | "nameAsc";

/// Фильтр камеры: rear = файлы с задним потоком, front = с разобранными потоками
/// без заднего (см. MIN_STREAMS_FOR_REAR).
export type CameraFilter = "all" | "front" | "rear";

/// Режим отображения списка.
export type ViewType = "grid" | "table";

/// Активная вкладка: смысловая категория (Classification.Category) либо избранное (Phase 4).
/// parking — категория (режим записи), а не kind; источник — lib/classification.ts.
export type KindTab = Category | "favorites";

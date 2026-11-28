import { categoryOf, hasRear, hasStreamInfo } from "@/lib/classification";
import type { CameraFilter, KindTab, SortKey, VideoFile } from "@/lib/types";

export interface FilterState {
  tab: KindTab;
  camera: CameraFilter;
  query: string;
  sortKey: SortKey;
}

export interface CategoryCounts {
  event: number;
  continuous: number;
  parking: number;
  capture: number;
  favorites: number;
}

/// Счётчики левой панели по смысловой категории.
export function countsOf(files: VideoFile[]): CategoryCounts {
  const c: CategoryCounts = { event: 0, continuous: 0, parking: 0, capture: 0, favorites: 0 };
  for (const f of files) {
    const cat = categoryOf(f);
    if (cat === "other") continue;
    c[cat]++;
  }
  return c;
}

/// Отбор и сортировка видимых файлов: вкладка → поиск → камера → сортировка.
export function selectVisible(files: VideoFile[], state: FilterState): VideoFile[] {
  const { tab, camera, query, sortKey } = state;
  const byTab = files.filter((f) => {
    // favorites — Phase 4
    if (tab === "favorites") return false;
    return categoryOf(f) === tab;
  });
  const q = query.trim().toLowerCase();
  const byQuery = q ? byTab.filter((f) => f.file_name.toLowerCase().includes(q)) : byTab;
  // Камера — свойство потока в плеере: rear = есть задний поток, front = заголовок
  // AVI разобран (передний поток есть всегда, где потоки известны).
  const byCamera = byQuery.filter((f) =>
    camera === "rear" ? hasRear(f) : camera === "front" ? hasStreamInfo(f) : true,
  );
  return [...byCamera].sort((a, b) => {
    switch (sortKey) {
      case "dateAsc":
        return (a.timestamp ?? "").localeCompare(b.timestamp ?? "");
      case "durationDesc":
        return (b.duration_secs ?? 0) - (a.duration_secs ?? 0);
      case "sizeDesc":
        return b.size - a.size;
      case "nameAsc":
        return a.file_name.localeCompare(b.file_name);
      default:
        return (b.timestamp ?? "").localeCompare(a.timestamp ?? "");
    }
  });
}

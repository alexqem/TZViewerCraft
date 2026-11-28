import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  CalendarArrowDown,
  CalendarArrowUp,
  Grid3x3,
  List,
  Search,
  Timer,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ru } from "@/lib/i18n";
import type { CameraFilter, KindTab, SortKey, ViewType } from "@/lib/types";

/// Иконки сортировки: ключ → иконка+подсказка (показываются при ширине ≥960px).
const SORT_ICONS: Array<{ value: SortKey; icon: React.ComponentType<{ className?: string }>; label: string }> = [
  { value: "dateDesc", icon: CalendarArrowDown, label: ru.sort.dateDesc },
  { value: "dateAsc", icon: CalendarArrowUp, label: ru.sort.dateAsc },
  { value: "durationDesc", icon: Timer, label: ru.sort.durationDesc },
  { value: "sizeDesc", icon: ArrowDownWideNarrow, label: ru.sort.sizeDesc },
  { value: "nameAsc", icon: ArrowDownAZ, label: ru.sort.nameAsc },
];

interface Props {
  tab: KindTab;
  camera: CameraFilter;
  sortKey: SortKey;
  view: ViewType;
  query: string;
  onTab: (tab: KindTab) => void;
  onCamera: (camera: CameraFilter) => void;
  onSort: (sortKey: SortKey) => void;
  onView: (view: ViewType) => void;
  onQuery: (query: string) => void;
}

export function LibraryToolbar({
  tab,
  camera,
  sortKey,
  view,
  query,
  onTab,
  onCamera,
  onSort,
  onView,
  onQuery,
}: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
      <Tabs value={tab} onValueChange={(v) => onTab(v as KindTab)}>
        <TabsList>
          <TabsTrigger value="event">{ru.tabs.events}</TabsTrigger>
          <TabsTrigger value="continuous">{ru.tabs.continuous}</TabsTrigger>
          <TabsTrigger value="parking">{ru.tabs.parking}</TabsTrigger>
        </TabsList>
      </Tabs>
      <Select value={camera} onValueChange={(v) => onCamera(v as CameraFilter)}>
        <SelectTrigger className="w-[130px]" aria-label={ru.filters.camera}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{ru.filters.cameraAll}</SelectItem>
          <SelectItem value="front">{ru.filters.cameraFront}</SelectItem>
          <SelectItem value="rear">{ru.filters.cameraRear}</SelectItem>
        </SelectContent>
      </Select>
      {/* Сортировка: иконки на широких окнах, select на узких. */}
      <Select value={sortKey} onValueChange={(v) => onSort(v as SortKey)}>
        <SelectTrigger className="flex min-[960px]:hidden w-[190px]" aria-label={ru.filters.sort}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="dateDesc">{ru.sort.dateDesc}</SelectItem>
          <SelectItem value="dateAsc">{ru.sort.dateAsc}</SelectItem>
          <SelectItem value="durationDesc">{ru.sort.durationDesc}</SelectItem>
          <SelectItem value="sizeDesc">{ru.sort.sizeDesc}</SelectItem>
          <SelectItem value="nameAsc">{ru.sort.nameAsc}</SelectItem>
        </SelectContent>
      </Select>
      <ToggleGroup
        type="single"
        value={sortKey}
        onValueChange={(v) => v && onSort(v as SortKey)}
        className="min-[960px]:flex hidden"
        aria-label={ru.filters.sort}
      >
        {SORT_ICONS.map(({ value, icon: Icon, label }) => (
          <Tooltip key={value}>
            <TooltipTrigger asChild>
              <ToggleGroupItem value={value} aria-label={label}>
                <Icon className="size-4" />
              </ToggleGroupItem>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
      <div className="relative ml-auto">
        <Search className="absolute top-2.5 left-2 size-4 text-muted-foreground" aria-hidden />
        <Input
          className="w-48 pl-8"
          placeholder={ru.filters.search}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </div>
      <ToggleGroup
        type="single"
        value={view}
        onValueChange={(v) => v && onView(v as ViewType)}
        aria-label={`${ru.view.grid} / ${ru.view.table}`}
      >
        <ToggleGroupItem value="grid" aria-label={ru.view.grid}>
          <Grid3x3 className="size-4" />
        </ToggleGroupItem>
        <ToggleGroupItem value="table" aria-label={ru.view.table}>
          <List className="size-4" />
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

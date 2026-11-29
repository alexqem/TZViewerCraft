import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Camera, ParkingSquare, TriangleAlert, WandSparkles } from "lucide-react";
import { errorCode, errorText } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { categoryOf, hasRear, hasStreamInfo, isParking, isSelectable, PREFIX_LABELS } from "@/lib/classification";
import { dayOf, formatBytes, formatDuration, timeOf } from "@/lib/format";
import { ru } from "@/lib/i18n";
import type { VideoFile, ViewType } from "@/lib/types";
import { stripUrl, thumbUrl } from "./media";
import { STRIP_TILES } from "@/lib/layout";

interface Props {
  files: VideoFile[];
  view: ViewType;
  selected: string | null;
  onSelect: (path: string) => void;
  /** Открыть запись в плеере (двойной клик). */
  onOpen: (path: string) => void;
  /** Какой поток показывать в превью (следует за фильтром камеры). */
  streamIndex: (file: VideoFile) => number;
  sharp: (path: string) => boolean;
  onToggleSharp: (path: string) => void;
}

function badges(f: VideoFile) {
  const out: React.ReactNode[] = [];
  if (isParking(f)) {
    out.push(
      <Badge key="parking" variant="outline" className="gap-1 text-amber-600 dark:text-amber-400">
        <ParkingSquare className="size-3" aria-hidden />
        {ru.list.parking}
      </Badge>,
    );
  }
  // Бейдж честен только там, где потоки разобраны: без информации о потоках
  // нельзя утверждать, что заднего нет.
  if (hasStreamInfo(f) && !hasRear(f)) {
    out.push(
      <Badge key="norear" variant="outline" className="gap-1 text-muted-foreground">
        {ru.list.noRear}
      </Badge>,
    );
  }
  if (!f.has_idx1 && isSelectable(f)) {
    out.push(
      <Badge key="unsealed" variant="outline" className="gap-1 text-red-600 dark:text-red-400">
        <TriangleAlert className="size-3" aria-hidden />
        {ru.list.unsealed}
      </Badge>,
    );
  }
  return out;
}

function Thumb({
  file,
  streamIndex,
  sharp,
}: {
  file: VideoFile;
  streamIndex: number;
  sharp: boolean;
}) {
  const [thumb, setThumb] = useState<string | null>(null);
  const [thumbError, setThumbError] = useState<unknown>(null);
  const [strip, setStrip] = useState<string | null>(null);
  const [hovering, setHovering] = useState(false);
  const [tile, setTile] = useState(0);
  const [visible, setVisible] = useState(false);
  const alive = useRef(true);
  const hoverTimer = useRef<number | undefined>(undefined);
  const boxRef = useRef<HTMLDivElement>(null);

  // Ленивая генерация: ffmpeg запускается только для карточек вблизи вьюпорта.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    alive.current = true;
    if (!visible) return;
    setThumbError(null);
    thumbUrl(file, streamIndex, sharp)
      .then((url) => {
        if (alive.current) {
          setThumb(url);
          setThumbError(null);
        }
      })
      // Ошибка сохраняется как есть: код «ffmpeg_missing» → честный значок, прочие — Skeleton.
      .catch((e) => alive.current && setThumbError(e));
    return () => {
      alive.current = false;
    };
  }, [visible, file, streamIndex, sharp]);

  // Спрайт — с задержкой (hover-intent): быстрый проход мыши не порождает очередь.
  const onEnter = useCallback(() => {
    setHovering(true);
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      stripUrl(file, streamIndex).then((url) => url && setStrip(url));
    }, 250);
  }, [file, streamIndex]);
  const onLeave = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    setHovering(false);
  }, []);

  // Карточка исчезла из DOM в окне hover-intent — таймер не должен стрелять.
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const onMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(0.999, Math.max(0, (e.clientX - rect.left) / rect.width));
    setTile(Math.floor(frac * STRIP_TILES));
  }, []);

  return (
    <div
      ref={boxRef}
      role="img"
      aria-label={file.file_name}
      className="group relative aspect-video overflow-hidden rounded-md bg-muted"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onMouseMove={onMove}
    >
      {strip && hovering ? (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `url(${strip})`,
            backgroundSize: `${STRIP_TILES * 100}% 100%`,
            backgroundPosition: `${-tile * 100}% 0`,
          }}
        />
      ) : thumb ? (
        <img src={thumb} alt="" className="absolute inset-0 size-full object-cover" />
      ) : thumbError && errorCode(thumbError) === "ffmpeg_missing" ? (
        <div
          className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-muted-foreground"
          title={errorText(thumbError)}
        >
          <Ban className="size-5" aria-hidden />
          <span className="text-[11px] leading-tight">{ru.thumb.noFfmpeg}</span>
        </div>
      ) : (
        <>
          <Skeleton className="size-full" />
          <Camera className="absolute inset-0 m-auto size-5 text-muted-foreground/60" aria-hidden />
        </>
      )}
      {file.duration_secs != null && (
        <span className="absolute right-1 bottom-1 rounded-sm bg-background/80 px-1 text-xs tabular-nums">
          {formatDuration(file.duration_secs)}
        </span>
      )}
    </div>
  );
}

export function VideoList({ files, view, selected, onSelect, onOpen, streamIndex, sharp, onToggleSharp }: Props) {
  const selectable = files.filter(isSelectable);
  if (selectable.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Camera className="size-8" aria-hidden />
        <p className="font-medium text-foreground">{ru.list.empty}</p>
        <p className="text-sm">{ru.list.emptyHint}</p>
      </div>
    );
  }

  // Группировка по дню (файлы уже отсортированы по дате).
  const groups: Array<{ day: string; items: VideoFile[] }> = [];
  for (const f of selectable) {
    const day = dayOf(f.timestamp);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(f);
    else groups.push({ day, items: [f] });
  }

  if (view === "grid") {
    return (
      <div className="space-y-6 p-4">
        {groups.map((g) => (
          <section key={g.day}>
            <h3 className="mb-3 text-sm font-semibold tabular-nums text-muted-foreground">{g.day}</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
              {g.items.map((f) => (
                <div key={f.path} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelect(f.path)}
                    onDoubleClick={() => onOpen(f.path)}
                    aria-pressed={selected === f.path}
                    className={`w-full rounded-lg border p-2 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring ${
                      selected === f.path ? "border-ring bg-accent" : "border-border"
                    }`}
                  >
                    <Thumb file={f} streamIndex={streamIndex(f)} sharp={sharp(f.path)} />
                    <div className="mt-2 min-w-0 space-y-1">
                      <p className="truncate text-sm font-medium tabular-nums">{timeOf(f.timestamp)}</p>
                      {/* Имя файла — когда есть место (окно ≥ 960 px, как иконки сортировки). */}
                      <p className="hidden min-[960px]:block truncate text-xs">{f.file_name}</p>
                      <p className="truncate text-xs text-muted-foreground tabular-nums">
                        {formatBytes(f.size)} · {PREFIX_LABELS[f.prefix]}
                      </p>
                      <div className="flex flex-wrap gap-1">{badges(f)}</div>
                    </div>
                  </button>
                  {/* Резкость — sibling карточки, не вложенная кнопка. */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-pressed={sharp(f.path)}
                        aria-label={ru.thumb.sharp}
                        onClick={() => onToggleSharp(f.path)}
                        className={`absolute top-3 right-3 rounded-sm bg-background/80 p-1 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 ${
                          sharp(f.path) ? "text-primary" : "text-muted-foreground"
                        }`}
                      >
                        <WandSparkles className="size-3.5" aria-hidden />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{sharp(f.path) ? ru.thumb.sharpOn : ru.thumb.sharp}</TooltipContent>
                  </Tooltip>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[180px]">{ru.filters.date}</TableHead>
          <TableHead>{ru.details.file}</TableHead>
          <TableHead className="w-[100px]">{ru.details.type}</TableHead>
          <TableHead className="w-[110px] text-right">{ru.details.duration}</TableHead>
          <TableHead className="w-[110px] text-right">{ru.details.size}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.map((g) => (
          <GroupRows key={g.day} day={g.day} items={g.items} selected={selected} onSelect={onSelect} onOpen={onOpen} />
        ))}
      </TableBody>
    </Table>
  );
}

function GroupRows({
  day,
  items,
  selected,
  onSelect,
  onOpen,
}: {
  day: string;
  items: VideoFile[];
  selected: string | null;
  onSelect: (path: string) => void;
  onOpen: (path: string) => void;
}) {
  return (
    <>
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={5} className="h-8 bg-muted/40 py-1 text-xs font-semibold text-muted-foreground tabular-nums">
          {day}
        </TableCell>
      </TableRow>
      {items.map((f) => (
        <TableRow
          key={f.path}
          onClick={() => onSelect(f.path)}
          onDoubleClick={() => onOpen(f.path)}
          aria-selected={selected === f.path}
          className={`cursor-pointer ${selected === f.path ? "bg-accent" : ""}`}
        >
          <TableCell className="text-muted-foreground tabular-nums">{timeOf(f.timestamp)}</TableCell>
          <TableCell>
            <span className="block max-w-[320px] truncate text-xs">{f.file_name}</span>
            <span className="mt-0.5 flex gap-1">{badges(f)}</span>
          </TableCell>
          <TableCell className="text-muted-foreground">{ru.types[categoryOf(f)]}</TableCell>
          <TableCell className="text-right tabular-nums">{formatDuration(f.duration_secs)}</TableCell>
          <TableCell className="text-right tabular-nums">{formatBytes(f.size)}</TableCell>
        </TableRow>
      ))}
    </>
  );
}

import { useCallback, useEffect, useMemo, useState, Suspense, lazy } from "react";
import {
  ExternalLink,
  Monitor,
  Moon,
  ParkingSquare,
  RefreshCw,
  Search,
  Squirrel,
  Star,
  Sun,
  TriangleAlert,
  Video,
} from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api, errorText } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { ru } from "@/lib/i18n";
import { TOOLTIP_DELAY_MS } from "@/lib/layout";
import { hasRear, REAR_STREAM_INDEX } from "@/lib/classification";
import { setMediaRoot, resetMediaFailures } from "@/features/library/media";
import type { CameraFilter, DriveInfo, KindTab, SortKey, ViewType, VideoFile } from "@/lib/types";
import { useTheme } from "@/hooks/use-theme";
import { CleanupDialog } from "@/features/cleanup/CleanupDialog";
import { DeleteDialog } from "@/features/library/DeleteDialog";
import { DrivePicker } from "@/features/drive/DrivePicker";
import { DetailsPanel } from "@/features/library/DetailsPanel";
import { LibraryToolbar } from "@/features/library/LibraryToolbar";
import { VideoList } from "@/features/library/VideoList";
import { countsOf, selectVisible } from "@/features/library/filtering";
import { loadFavorites, toggleFavorite as toggleFavInList } from "@/features/library/favorites";

/// Плеер ленивый (отдельный chunk): remux+контролы не нужны до первого открытия.
const Player = lazy(() => import("@/features/player/Player"));

/** Страница загрузки ffmpeg для Windows (официальные сборки gyan.dev). */
const FFMPEG_PAGE = "https://www.gyan.dev/ffmpeg/builds/";

/** Поток превью следует за фильтром камеры: rear → задний, если он есть. */
function thumbStream(file: VideoFile, camera: CameraFilter): number {
  return camera === "rear" && hasRear(file) ? REAR_STREAM_INDEX : 0;
}

export default function App() {
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [root, setRoot] = useState<string | null>(null);
  const [files, setFiles] = useState<VideoFile[]>([]);
  const [scanning, setScanning] = useState(false);
  const [tab, setTab] = useState<KindTab>("event");
  const [camera, setCamera] = useState<CameraFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("dateDesc");
  const [view, setView] = useState<ViewType>("grid");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  /** Пути, для которых включена резкость миниатюр. */
  const [sharpSet, setSharpSet] = useState<ReadonlySet<string>>(new Set());
  /** Избранные записи (вне карты, localStorage). */
  const [favorites, setFavorites] = useState<string[]>(loadFavorites);
  /** Запись, открытая в плеере (двойной клик). */
  const [playing, setPlaying] = useState<VideoFile | null>(null);
  /** Запись, ожидающая подтверждения удаления (Delete). */
  const [deleteTarget, setDeleteTarget] = useState<VideoFile | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** Ошибка стартовой проверки ffmpeg; null = доступен или ещё не проверен. */
  const [ffmpegError, setFfmpegError] = useState<string | null>(null);
  const [checkingFfmpeg, setCheckingFfmpeg] = useState(false);
  const { dark, setDark } = useTheme();

  // Повторная проверка ffmpeg без перезапуска приложения (после установки).
  // Успех сбрасывает и отрицательный кэш превью: старые failures не должны
  // показывать «ffmpeg не найден» после того, как ffmpeg установили.
  const retryFfmpeg = useCallback(async () => {
    setCheckingFfmpeg(true);
    try {
      await api.checkFfmpeg();
      resetMediaFailures();
      setFfmpegError(null);
    } catch (e) {
      setFfmpegError(String(e));
    } finally {
      setCheckingFfmpeg(false);
    }
  }, []);

  const toggleSharp = useCallback((path: string) => {
    setSharpSet((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const toggleFavorite = useCallback((path: string) => {
    setFavorites((prev) => toggleFavInList(prev, path));
  }, []);

  const exportRecording = useCallback(
    async (f: VideoFile) => {
      try {
        const dest = await api.exportRecording(f.path, root);
        if (dest) toast.success(`${ru.export.done}${dest}`);
      } catch (e) {
        toast.error(`${ru.export.failed}: ${String(e)}`);
      }
    },
    [root],
  );

  const saveFrame = useCallback(
    async (f: VideoFile, streamIndex: number, timeSecs: number) => {
      try {
        const dest = await api.exportFrame(f.path, root, streamIndex, timeSecs);
        if (dest) toast.success(`${ru.export.frameDone}${dest}`);
      } catch (e) {
        toast.error(`${ru.export.failed}: ${String(e)}`);
      }
    },
    [root],
  );

  const scan = useCallback(async (target: string) => {
    setScanning(true);
    try {
      const fs = await api.scanCard(target);
      setFiles(fs);
      // Корень для валидации медиа-команд: после успешного скана.
      // Новая карта (или та же после переустановки ffmpeg) — старые неудачи не живучи.
      setMediaRoot(target);
      resetMediaFailures();
      setSelected(null);
    } catch (e) {
      setFiles([]);
      toast.error(`${ru.errors.scan}: ${String(e)}`);
    } finally {
      setScanning(false);
    }
  }, []);

  // Старт: список дисков + автоскан распознанной карты + проверка ffmpeg.
  useEffect(() => {
    let cancelled = false;
    // ffmpeg — разовая проверка сессии; ошибка → честный баннер с действиями.
    api.checkFfmpeg().catch((e: unknown) => {
      if (!cancelled) setFfmpegError(String(e));
    });
    (async () => {
      let d: DriveInfo[];
      try {
        d = await api.listDrives();
      } catch (e) {
        if (!cancelled) toast.error(`${ru.errors.drives}: ${String(e)}`);
        return;
      }
      if (cancelled) return;
      setDrives(d);
      const dashcam = d.find((x) => x.is_dashcam);
      if (dashcam) {
        setRoot((cur) => cur ?? dashcam.letter);
        // Очистка служебного буфера захвата (PIC_*.TMP) — по решению владельца
        // приложения: буфер создаётся регистратором и не влияет на записи.
        try {
          const n = await api.cleanupCaptures(dashcam.letter);
          if (n > 0) toast.info(ru.cleanup.captureDone(n));
        } catch {
          // Буфер — не записи: молча продолжаем сканирование.
        }
        // Очистка устаревшего медиа-кэша (30 дней): фоново, ошибки не критичны.
        api.pruneMediaCache(30 * 24 * 3600).catch(() => {});
        scan(dashcam.letter);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scan]);

  const visible = useMemo(
    () => selectVisible(files, { tab, camera, query, sortKey, favorites }),
    [files, tab, camera, query, sortKey, favorites],
  );
  const counts = useMemo(() => countsOf(files, favorites), [files, favorites]);

  const selectedFile = files.find((f) => f.path === selected) ?? null;
  const currentDrive = drives.find((d) => d.letter === root) ?? null;
  const openPlayer = useCallback(
    (path: string) => {
      const f = files.find((x) => x.path === path);
      if (f) setPlaying(f);
    },
    [files],
  );

  // Delete на выбранной записи → подтверждение; Enter в диалоге подтверждает.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" || e.repeat) return;
      if (e.target instanceof HTMLElement && ["input", "textarea"].includes(e.target.tagName.toLowerCase())) return;
      setDeleteTarget((cur) => {
        if (cur != null) return cur;
        return files.find((f) => f.path === selected) ?? null;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [files, selected]);

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || !root || deleting) return;
    setDeleting(true);
    try {
      await api.deleteRecording(deleteTarget.path, root);
      toast.success(ru.delete.done);
      setDeleteTarget(null);
      setSelected(null);
      await scan(root);
    } catch (e) {
      toast.error(`${ru.errors.delete}: ${String(e)}`);
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, root, deleting, scan]);

  return (
    <TooltipProvider delayDuration={TOOLTIP_DELAY_MS}>
      <div className="flex h-screen flex-col bg-background text-foreground">
        <header className="flex h-14 shrink-0 items-center gap-4 border-b px-4">
          <div className="flex items-center gap-2 font-semibold">
            <Monitor className="size-5" aria-hidden />
            {ru.appTitle}
          </div>
          <Separator orientation="vertical" className="h-6" />
          <DrivePicker
            drives={drives}
            root={root}
            scanning={scanning}
            onPick={(letter) => {
              setRoot(letter);
              scan(letter);
            }}
            onRescan={() => root && scan(root)}
          />
          <div className="ml-auto flex items-center gap-2">
            {currentDrive?.free_bytes != null && (
              <Badge variant="outline" className="tabular-nums">
                {ru.freeSpace}: {formatBytes(currentDrive.free_bytes)}
              </Badge>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={dark ? ru.theme.light : ru.theme.dark}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          {/* Левая панель */}
          <aside className="hidden w-56 shrink-0 flex-col gap-6 border-r p-3 md:flex">
            <nav className="space-y-1" aria-label={ru.sources}>
              <p className="px-2 text-xs font-medium text-muted-foreground">{ru.sources}</p>
              <NavButton icon={Video} label={ru.tabs.events} count={counts.event} active={tab === "event"} onClick={() => setTab("event")} />
              <NavButton icon={Squirrel} label={ru.tabs.continuous} count={counts.continuous} active={tab === "continuous"} onClick={() => setTab("continuous")} />
              <NavButton icon={ParkingSquare} label={ru.tabs.parking} count={counts.parking} active={tab === "parking"} onClick={() => setTab("parking")} />
              <NavButton icon={Star} label={ru.tabs.favorites} count={counts.favorites} active={tab === "favorites"} onClick={() => setTab("favorites")} />
              <NavButton icon={Search} label={ru.tabs.captures} count={counts.capture} active={tab === "capture"} onClick={() => setTab("capture")} />
            </nav>
            <div className="mt-auto space-y-2">
              <Separator />
              {root && (
                <>
                  <CleanupDialog root={root} onDone={() => root && scan(root)} mode="events" />
                  <CleanupDialog root={root} onDone={() => root && scan(root)} mode="recordings" />
                </>
              )}
            </div>
          </aside>

          {/* Основная область */}
          <main className="flex min-w-0 flex-1 flex-col">
            <LibraryToolbar
              tab={tab}
              camera={camera}
              sortKey={sortKey}
              view={view}
              query={query}
              onTab={setTab}
              onCamera={setCamera}
              onSort={setSortKey}
              onView={setView}
              onQuery={setQuery}
            />

            {/* ffmpeg не найден: честный баннер + установка по требованию */}
            {ffmpegError && (
              <div
                role="alert"
                className="mx-4 mt-3 rounded-md border border-amber-600/40 bg-amber-500/10 px-3 py-2"
              >
                <div className="flex items-baseline gap-2">
                  <TriangleAlert
                    className="size-4 shrink-0 self-center text-amber-600 dark:text-amber-400"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-amber-600 dark:text-amber-400">
                      {ru.banner.noFfmpeg}
                    </p>
                    <p className="truncate text-xs text-muted-foreground" title={ffmpegError}>
                      {ru.banner.noFfmpegHint} ({ffmpegError})
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          api.openExternal(FFMPEG_PAGE).catch((e) =>
                            toast.error(`${ru.banner.openFailed}: ${errorText(e)}`),
                          )
                        }
                      >
                        <ExternalLink className="size-4" aria-hidden />
                        {ru.banner.openPage}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard
                            .writeText("winget install Gyan.FFmpeg")
                            .then(() => toast.success(ru.banner.wingetCopied))
                            .catch((e) =>
                              toast.error(`${ru.banner.copyFailed}: ${errorText(e)}`),
                            );
                        }}
                      >
                        {ru.banner.copyWinget}
                      </Button>
                      <Button variant="outline" size="sm" disabled={checkingFfmpeg} onClick={retryFfmpeg}>
                        <RefreshCw className="size-4" aria-hidden />
                        {checkingFfmpeg ? ru.banner.checking : ru.banner.retry}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Список */}
            <ScrollArea className="min-h-0 flex-1">
              {scanning ? (
                <p className="p-4 text-sm text-muted-foreground">{ru.scanning}</p>
              ) : (
                <VideoList
                  files={visible}
                  view={view}
                  selected={selected}
                  onSelect={setSelected}
                  onOpen={openPlayer}
                  streamIndex={(f) => thumbStream(f, camera)}
                  sharp={(path) => sharpSet.has(path)}
                  onToggleSharp={toggleSharp}
                />
              )}
            </ScrollArea>
          </main>

          {/* Свойства */}
          <aside className="hidden w-72 shrink-0 flex-col border-l p-4 lg:flex">
            <h2 className="mb-3 text-xs font-medium text-muted-foreground">{ru.details.title}</h2>
            {/* ScrollArea здесь нельзя: Radix рендерит контент как display:table —
                таблица растягивается по max-content ряда кнопок и уводит значения
                за край окна. Обычный вертикальный overflow — честная ширина панели. */}
            <div className="min-h-0 flex-1 overflow-y-auto">
              <DetailsPanel
                file={selectedFile}
                sharp={selectedFile ? sharpSet.has(selectedFile.path) : false}
                favorite={selectedFile ? favorites.includes(selectedFile.path) : false}
                onToggleSharp={toggleSharp}
                onToggleFavorite={toggleFavorite}
                onPlay={openPlayer}
                onExport={exportRecording}
              />
            </div>
          </aside>
        </div>
        <Toaster position="bottom-right" theme={dark ? "dark" : "light"} />
        <DeleteDialog
          file={deleteTarget}
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
        {playing && (
          <Suspense fallback={null}>
            {/* key=путь: при переходе к соседней записи весь плеер пересоздаётся —
                свежие remux/A–B/потоки; позиция PiP и резкость переживают (localStorage). */}
            <Player
              key={playing.path}
              file={playing}
              initialStream={thumbStream(playing, camera)}
              files={visible}
              onNavigate={setPlaying}
              onSaveFrame={(stream, t) => saveFrame(playing, stream, t)}
              onClose={() => setPlaying(null)}
            />
          </Suspense>
        )}
      </div>
    </TooltipProvider>
  );
}

function NavButton({
  icon: Icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant={active ? "secondary" : "ghost"}
      size="sm"
      className="w-full justify-start gap-2"
      aria-pressed={active}
      onClick={onClick}
    >
      <Icon className="size-4 text-muted-foreground" />
      <span className="flex-1 text-left">{label}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
    </Button>
  );
}

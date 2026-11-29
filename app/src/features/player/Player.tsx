import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  ImageDown,
  Keyboard,
  Loader2,
  StepBack,
  StepForward,
  SwitchCamera,
  Volume2,
  VolumeX,
  WandSparkles,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { hasRear, REAR_STREAM_INDEX } from "@/lib/classification";
import { ru } from "@/lib/i18n";
import type { VideoFile } from "@/lib/types";
import { errorText } from "@/lib/api";
import { streamUrl } from "@/features/library/media";

/// Варианты скорости: 0.25–4× (ТЗ).
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

/// Шаг покадрового просмотра: fps с карты или запасные 29 (plan.md §3.3).
function frameStepOf(file: VideoFile): number {
  return 1 / (file.fps && file.fps > 0 ? file.fps : 29);
}

/// Границы размера мини-окна второй камеры, % ширины сцены (ТЗ).
export const PIP_SIZE_MIN = 15;
export const PIP_SIZE_MAX = 55;
const PIP_SIZE_DEFAULT = 25;
const PIP_MARGIN = 12;

/// Экстра-резкость плеера «на лету» (ТЗ пользователя): максимум +60%.
/// Реализуется SVG-фильтром feConvolveMatrix (лапласиан) — без перекодирования.
export const PLAYER_SHARP_MAX = 0.6;
const SHARP_DRAG_PX = 140;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/// Позиция мини-окна и уровень резкости переживают переоткрытие плеера (localStorage).
const LS_PIP = "tzv.player.pip";
const LS_SHARP = "tzv.player.sharp";
function loadStored<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function saveStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Нет хранилища — просто не персистим (не ошибка).
  }
}

interface Props {
  file: VideoFile;
  initialStream: number;
  /** Видимый список записей для навигации Ctrl+←/→ (соседние по сортировке). */
  files: VideoFile[];
  onNavigate: (file: VideoFile) => void;
  /** Сохранить текущий кадр основного потока в JPEG (папку выберет нативный диалог). */
  onSaveFrame: (streamIndex: number, timeSecs: number) => void;
  onClose: () => void;
}

/// Плеер записи: remux потоков AVI в MP4 в кэше, затем <video> asset-протоколом.
/// Основное видео + плавающее мини-окно второй камеры (перетаскивается, ресайз 15–55%).
export default function Player({ file, initialStream, files, onNavigate, onSaveFrame, onClose }: Props) {
  const [mainStream, setMainStream] = useState(initialStream);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [ab, setAb] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [elapsed, setElapsed] = useState(0);
  const [pipUrl, setPipUrl] = useState<string | null>(null);
  const [pipError, setPipError] = useState<string | null>(null);
  const [pip, setPip] = useState(
    () =>
      loadStored<{ sizePct: number; right: number; top: number }>(LS_PIP) ?? {
        sizePct: PIP_SIZE_DEFAULT,
        right: PIP_MARGIN,
        top: PIP_MARGIN,
      },
  );
  const [sharp, setSharp] = useState(() => clamp(loadStored<number>(LS_SHARP) ?? 0, 0, PLAYER_SHARP_MAX));
  const [sharpSliderOpen, setSharpSliderOpen] = useState(false);
  /** Звук основного видео; мини-окно (PiP) всегда без звука. */
  const [muted, setMuted] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: "move" | "resize"; x: number; y: number; right: number; top: number; sizePct: number } | null>(null);
  const sharpDragRef = useRef<{ y: number; sharp: number; moved: boolean } | null>(null);

  // Позиция мини-окна и резкость — сохраняются между открытиями плеера.
  useEffect(() => saveStored(LS_PIP, pip), [pip]);
  useEffect(() => saveStored(LS_SHARP, sharp), [sharp]);

  // Фокус в диалог при открытии: иначе фокус остаётся на карточке в библиотеке,
  // и Space нажимал бы её (и наш гард пропускал кнопки) — шорткаты мертвы до клика в плеер.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  // Клик по кнопке плеера уводит фокус: иначе Space после клика нажимал бы кнопку повторно.
  // Императивно (не onClick-атрибут): blur-only обработчик, клавиатура — в шорткатах окна.
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    const onClick = (e: MouseEvent) => {
      const b = (e.target as HTMLElement).closest("button");
      if (b) b.blur();
    };
    d.addEventListener("click", onClick);
    return () => d.removeEventListener("click", onClick);
  }, []);

  const rear = hasRear(file);
  const otherStream = mainStream === REAR_STREAM_INDEX ? 0 : REAR_STREAM_INDEX;

  // Remux основного потока (лениво, повторно берётся из кэша и in-flight).
  useEffect(() => {
    let alive = true;
    setUrl(null);
    setError(null);
    setElapsed(0);
    streamUrl(file, mainStream)
      .then((u) => alive && setUrl(u))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [file, mainStream]);

  // Remux потока мини-окна; ошибка честно показывается в окне, не вечный спиннер.
  useEffect(() => {
    if (!rear) return;
    let alive = true;
    setPipUrl(null);
    setPipError(null);
    streamUrl(file, otherStream)
      .then((u) => alive && setPipUrl(u))
      .catch((e) => alive && setPipError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [rear, file, otherStream]);

  // Честный прогресс ожидания remux: счётчик секунд вместо вечного спиннера.
  useEffect(() => {
    if (url || error) return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [url, error]);

  // Синхронизация мини-окна с основным: перемотка по seeked, дрейф по timeupdate.
  const syncPip = useCallback((force = false) => {
    const v = videoRef.current;
    const p = pipVideoRef.current;
    if (!v || !p) return;
    if (force || Math.abs(p.currentTime - v.currentTime) > 0.25) p.currentTime = v.currentTime;
  }, []);

  // A–B: по достижении B — возврат к A; заодно устранение дрейфа мини-окна.
  const onTimeUpdate = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (ab.a != null && ab.b != null && v.currentTime >= ab.b) v.currentTime = ab.a;
    syncPip();
  }, [ab, syncPip]);

  const onSeeked = useCallback(() => syncPip(true), [syncPip]);

  // Плей/пауза основного зеркалится в мини-окно.
  const onPlayMain = useCallback(() => {
    pipVideoRef.current?.play().catch(() => {});
  }, []);
  const onPauseMain = useCallback(() => {
    pipVideoRef.current?.pause();
  }, []);

  // Скорость: применяем в хендлере кнопки и повторно после загрузки нового src.
  // Мини-окно следует за той же скоростью.
  const setRate = useCallback((s: number) => {
    setSpeed(s);
    const v = videoRef.current;
    if (v) v.playbackRate = s;
    const p = pipVideoRef.current;
    if (p) p.playbackRate = s;
  }, []);

  const onLoadedMetadata = useCallback(() => {
    const v = videoRef.current;
    if (v) {
      v.playbackRate = speed;
      // <video> пересоздаётся при смене src (url null→url) — muted применяем заново.
      v.muted = muted;
      // Автоплей unmuted блокируется политикой браузера: явная попытка после
      // жеста пользователя (двойной клик уже дал activation странице).
      v.play().catch(() => {});
    }
    const p = pipVideoRef.current;
    if (p) {
      p.playbackRate = speed;
      p.currentTime = v ? v.currentTime : p.currentTime;
    }
  }, [speed, muted]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    const v = videoRef.current;
    if (v) {
      v.muted = next;
      // Если автоплей был заблокирован политикой (видео так и не стартовало),
      // клик по mute — жест пользователя: play() после него разрешён.
      // Осознанную паузу (currentTime > 0) не трогаем.
      if (v.paused && v.currentTime === 0) v.play().catch(() => {});
    }
  }, [muted]);

  const step = useCallback(
    (dir: 1 | -1) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      const dur = Number.isFinite(v.duration) ? v.duration : Infinity;
      v.currentTime = Math.min(Math.max(0, v.currentTime + dir * frameStepOf(file)), dur);
      // Покадровый шаг (~34 мс) меньше порога синхронизации (0.25 с) — PiP догоняем принудительно.
      syncPip(true);
    },
    [file, syncPip],
  );

  // Соседние записи видимого списка (сортировка: idx-1 новее, idx+1 старше).
  const idx = files.findIndex((f) => f.path === file.path);
  const prevFile = idx > 0 ? files[idx - 1] : null;
  const nextFile = idx >= 0 && idx < files.length - 1 ? files[idx + 1] : null;
  const navigate = useCallback(
    (dir: -1 | 1) => {
      const f = dir === -1 ? prevFile : nextFile;
      if (f) onNavigate(f);
    },
    [prevFile, nextFile, onNavigate],
  );

  // Плей/пауза + перемотка ±5 с — для клавиатуры (footer вызывает то же togglePlay).
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }, []);
  const seekBy = useCallback((secs: number) => {
    const v = videoRef.current;
    if (!v) return;
    const dur = Number.isFinite(v.duration) ? v.duration : Infinity;
    v.currentTime = Math.min(Math.max(0, v.currentTime + secs), dur);
  }, []);

  // Скорость J (медленнее) / L (быстрее) по списку SPEEDS.
  const speedShift = useCallback(
    (dir: -1 | 1) => {
      const i = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
      const next = SPEEDS[clamp(i + dir, 0, SPEEDS.length - 1)];
      if (next !== speed) setRate(next);
    },
    [speed, setRate],
  );

  // Шорткаты (e.code — независимо от раскладки):
  // Пробел — пауза; ←/→ — ±5 с; Shift+←/→ — покадрово; J/K/L — скорость;
  // Ctrl+←/→ — соседние записи; Esc — закрыть. На кнопках/инпутах не перехватываем:
  // Space должен нажимать сфокусированную кнопку, а не плеер.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === "BUTTON" || ["input", "textarea", "select"].includes(t.tagName.toLowerCase()))) return;
      switch (e.code) {
        case "Space":
          e.preventDefault();
          togglePlay();
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (e.shiftKey) step(-1);
          else if (e.ctrlKey) navigate(-1);
          else seekBy(-5);
          break;
        case "ArrowRight":
          e.preventDefault();
          if (e.shiftKey) step(1);
          else if (e.ctrlKey) navigate(1);
          else seekBy(5);
          break;
        case "KeyJ":
          e.preventDefault();
          speedShift(-1);
          break;
        case "KeyK":
          e.preventDefault();
          togglePlay();
          break;
        case "KeyL":
          e.preventDefault();
          speedShift(1);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, togglePlay, step, seekBy, speedShift, navigate]);

  // Первое нажатие — метка A, второе — B (≥ A), третье — сброс.
  const markAB = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (ab.a == null) setAb({ a: v.currentTime, b: null });
    else if (ab.b == null) setAb({ a: ab.a, b: Math.max(ab.a, v.currentTime) });
    else setAb({ a: null, b: null });
  }, [ab]);

  // Камеры меняются местами: основное ↔ мини-окно.
  const swapCameras = useCallback(() => {
    setMainStream(otherStream);
  }, [otherStream]);

  // Перетаскивание/ресайз мини-окна (pointer events, с захватом указателя).
  const startDrag = useCallback(
    (mode: "move" | "resize") => (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      dragRef.current = { mode, x: e.clientX, y: e.clientY, right: pip.right, top: pip.top, sizePct: pip.sizePct };
    },
    [pip],
  );
  const onDragMove = useCallback((e: React.PointerEvent) => {
    const d = dragRef.current;
    const stage = stageRef.current;
    if (!d || !stage) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (d.mode === "resize") {
      setPip((p) => ({ ...p, sizePct: clamp(d.sizePct + (dx / stage.clientWidth) * 100, PIP_SIZE_MIN, PIP_SIZE_MAX) }));
      return;
    }
    const w = (d.sizePct / 100) * stage.clientWidth;
    const h = (w * 9) / 16;
    setPip((p) => ({
      ...p,
      right: clamp(d.right - dx, PIP_MARGIN, Math.max(PIP_MARGIN, stage.clientWidth - w - PIP_MARGIN)),
      top: clamp(d.top + dy, PIP_MARGIN, Math.max(PIP_MARGIN, stage.clientHeight - h - PIP_MARGIN)),
    }));
  }, []);
  const endDrag = useCallback(() => {
    dragRef.current = null;
  }, []);

  // Экстра-резкость «на лету»: зажать кнопку и тянуть (вверх — усилить до +60%,
  // вниз — к 0%), отпустить — значение остаётся; простой клик — отмена.
  const onSharpDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      sharpDragRef.current = { y: e.clientY, sharp, moved: false };
      setSharpSliderOpen(true);
    },
    [sharp],
  );
  const onSharpMove = useCallback((e: React.PointerEvent) => {
    const d = sharpDragRef.current;
    if (!d) return;
    const dy = d.y - e.clientY;
    if (Math.abs(dy) > 4) d.moved = true;
    setSharp(clamp(d.sharp + (dy / SHARP_DRAG_PX) * PLAYER_SHARP_MAX, 0, PLAYER_SHARP_MAX));
  }, []);
  const onSharpUp = useCallback(() => {
    const d = sharpDragRef.current;
    sharpDragRef.current = null;
    setSharpSliderOpen(false);
    // Клик без движения — явный тумблер: вкл (максимум) / выкл (0).
    if (d && !d.moved) setSharp((s) => (s > 0 ? 0 : PLAYER_SHARP_MAX));
  }, []);
  const onSharpKey = useCallback((e: React.KeyboardEvent) => {
    const step = PLAYER_SHARP_MAX / 10;
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSharp((s) => clamp(s + step, 0, PLAYER_SHARP_MAX));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSharp((s) => clamp(s - step, 0, PLAYER_SHARP_MAX));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSharp(0);
    }
  }, []);

  // Ядро лапласиана: identity + sharp*(sharpen). sharp=0 → фильтр не применяется.
  const sharpFilter = sharp > 0 ? { filter: "url(#tz-sharp)" } : undefined;
  const sharpKernel = `0 ${-sharp} 0 ${-sharp} ${1 + 4 * sharp} ${-sharp} 0 ${-sharp} 0`;
  const sharpPct = Math.round((sharp / PLAYER_SHARP_MAX) * 100);

  const pipVisible = rear;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
      aria-label={ru.player.title}
      className="fixed inset-0 z-50 flex flex-col bg-background outline-none"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <Camera className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate text-sm text-muted-foreground">{file.file_name}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="icon" aria-label={ru.player.prev} disabled={!prevFile} onClick={() => navigate(-1)}>
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" aria-label={ru.player.next} disabled={!nextFile} onClick={() => navigate(1)}>
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          {ab.a != null && (
            <Badge variant="outline" className="tabular-nums">
              {ab.b == null ? `A ${ab.a.toFixed(1)}s` : `A–B ${ab.a.toFixed(1)}–${ab.b.toFixed(1)}s`}
            </Badge>
          )}
          <Button variant="ghost" size="icon" aria-label={ru.player.close} onClick={onClose}>
            <X className="size-4" aria-hidden />
          </Button>
        </div>
      </header>

      <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center p-3">
        {/* Живое ядро фильтра резкости (обновляется на каждый кадр состояния). */}
        <svg width="0" height="0" aria-hidden className="absolute">
          <filter id="tz-sharp" colorInterpolationFilters="sRGB">
            <feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix={sharpKernel} />
          </filter>
        </svg>

        {/* Экстра-резкость: клик — сразу максимум; зажать и тянуть — ползунок; стрелки на клавиатуре. */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={ru.player.sharpHover}
              aria-pressed={sharp > 0}
              className="absolute top-3 left-3 z-10 rounded-md bg-background/80 p-3 text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              style={sharp > 0 ? { color: "var(--primary)" } : undefined}
              onPointerDown={onSharpDown}
              onPointerMove={onSharpMove}
              onPointerUp={onSharpUp}
              onPointerCancel={onSharpUp}
              onKeyDown={onSharpKey}
            >
              <WandSparkles className="size-7" aria-hidden />
            </button>
          </TooltipTrigger>
          <TooltipContent>{ru.player.sharpHover}</TooltipContent>
        </Tooltip>
        {sharpSliderOpen && (
          <div
            aria-hidden
            className="absolute top-16 left-3 z-10 flex w-12 flex-col items-center gap-1 rounded-md border bg-popover p-1.5 shadow-md"
          >
            <div className="relative h-32 w-2 rounded-full bg-muted">
              <div
                className="absolute bottom-0 w-full rounded-full bg-primary"
                style={{ height: `${sharpPct}%` }}
              />
            </div>
            <span className="text-xs font-medium tabular-nums">+{Math.round(sharp * 100)}%</span>
          </div>
        )}

        {error ? (
          <p className="max-w-md text-center text-sm text-destructive">
            {ru.player.error}: {error}
          </p>
        ) : !url ? (
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="size-6 animate-spin" aria-hidden />
            <p className="text-sm">
              {ru.player.preparing} {elapsed} с
            </p>
          </div>
        ) : (
          <>
            {/* biome-ignore lint/a11y/useMediaCaption: у записей регистратора нет источника дорожек-субтитров */}
            <video
              ref={videoRef}
              src={url}
              controls
              autoPlay
              onTimeUpdate={onTimeUpdate}
              onSeeked={onSeeked}
              onPlay={onPlayMain}
              onPause={onPauseMain}
              onLoadedMetadata={onLoadedMetadata}
              style={sharpFilter}
              className="max-h-full max-w-full"
            />
          </>
        )}

        {pipVisible && (
          <div
            role="img"
            aria-label={ru.player.pip}
            style={{
              width: `${pip.sizePct}%`,
              aspectRatio: "16 / 9",
              right: pip.right,
              top: pip.top,
            }}
            className="absolute touch-none cursor-move overflow-hidden rounded-md border bg-black shadow-lg ring-1 ring-border select-none"
            onPointerDown={startDrag("move")}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {pipError ? (
              <p className="flex size-full items-center justify-center p-1 text-center text-xs text-destructive">
                {ru.player.error}
              </p>
            ) : pipUrl ? (
              <video
                ref={pipVideoRef}
                src={pipUrl}
                autoPlay
                muted
                playsInline
                onLoadedMetadata={onLoadedMetadata}
                style={sharpFilter}
                className="pointer-events-none size-full"
              />
            ) : (
              <div className="flex size-full items-center justify-center text-muted-foreground">
                <Loader2 className="size-5 animate-spin" aria-hidden />
              </div>
            )}
            {/* Уголок ресайза 15–55% */}
            <button
              type="button"
              aria-label={`${ru.player.pipResize} (${PIP_SIZE_MIN}–${PIP_SIZE_MAX}%)`}
              className="absolute bottom-0 left-0 size-5 cursor-nwse-resize bg-muted/40 hover:bg-muted/70"
              onPointerDown={startDrag("resize")}
              onPointerMove={onDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          </div>
        )}
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-1 border-t px-3">
        {SPEEDS.map((s) => (
          <Button
            key={s}
            variant={speed === s ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={speed === s}
            aria-label={`${ru.player.speed} ${s}`}
            onClick={() => setRate(s)}
            className="tabular-nums"
          >
            {s}×
          </Button>
        ))}
        <Separator orientation="vertical" className="mx-2 h-6" />
        <Button variant="ghost" size="sm" aria-label={ru.player.frameBack} onClick={() => step(-1)}>
          <StepBack className="size-4" aria-hidden />
        </Button>
        <Button variant="ghost" size="sm" aria-label={ru.player.frameFwd} onClick={() => step(1)}>
          <StepForward className="size-4" aria-hidden />
        </Button>
        <Separator orientation="vertical" className="mx-2 h-6" />
        <Button
          variant={ab.a != null ? "secondary" : "ghost"}
          size="sm"
          aria-label={ru.player.abMark}
          aria-pressed={ab.a != null}
          onClick={markAB}
        >
          A–B
        </Button>
        {rear && (
          <>
            <Separator orientation="vertical" className="mx-2 h-6" />
            <Button variant="ghost" size="sm" aria-label={ru.player.cameraSwitch} onClick={swapCameras}>
              <SwitchCamera className="size-4" aria-hidden />
              {mainStream === REAR_STREAM_INDEX ? ru.player.front : ru.player.rear}
            </Button>
          </>
        )}
        <Separator orientation="vertical" className="mx-2 h-6" />
        <Button
          variant={muted ? "secondary" : "ghost"}
          size="sm"
          aria-label={muted ? ru.player.muteOn : ru.player.muteOff}
          aria-pressed={muted}
          onClick={toggleMute}
        >
          {muted ? <VolumeX className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
        </Button>
        {/* Справка по шорткатам: некликабельная иконка с нативным тултипом. */}
        <span
          className="ml-auto inline-flex cursor-help items-center p-2 text-muted-foreground"
          title={ru.player.shortcuts}
        >
          <Keyboard className="size-4" aria-hidden />
        </span>
        <Separator orientation="vertical" className="h-6" />
        <Button
          variant="ghost"
          size="sm"
          aria-label={ru.export.frame}
          onClick={() => {
            const v = videoRef.current;
            if (v) onSaveFrame(mainStream, v.currentTime);
          }}
        >
          <ImageDown className="size-4" aria-hidden />
          {ru.export.frame}
        </Button>
      </footer>
    </div>
  );
}

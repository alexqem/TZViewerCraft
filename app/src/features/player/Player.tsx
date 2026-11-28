import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Loader2,
  StepBack,
  StepForward,
  SwitchCamera,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { hasRear, REAR_STREAM_INDEX } from "@/lib/classification";
import { ru } from "@/lib/i18n";
import type { VideoFile } from "@/lib/types";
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

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Props {
  file: VideoFile;
  initialStream: number;
  onClose: () => void;
}

/// Плеер записи: remux потоков AVI в MP4 в кэше, затем <video> asset-протоколом.
/// Основное видео + плавающее мини-окно второй камеры (перетаскивается, ресайз 15–55%).
export default function Player({ file, initialStream, onClose }: Props) {
  const [mainStream, setMainStream] = useState(initialStream);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [ab, setAb] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [elapsed, setElapsed] = useState(0);
  const [pipUrl, setPipUrl] = useState<string | null>(null);
  const [pipError, setPipError] = useState<string | null>(null);
  const [pip, setPip] = useState({ sizePct: PIP_SIZE_DEFAULT, right: PIP_MARGIN, bottom: PIP_MARGIN });
  const videoRef = useRef<HTMLVideoElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: "move" | "resize"; x: number; y: number; right: number; bottom: number; sizePct: number } | null>(null);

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
      .catch((e) => alive && setError(String(e)));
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
      .catch((e) => alive && setPipError(String(e)));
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

  // A–B: по достижении B — возврат к A (хендлер, чтобы переживать смену src без эффектов).
  const onTimeUpdate = useCallback(() => {
    const v = videoRef.current;
    if (!v || ab.a == null || ab.b == null) return;
    if (v.currentTime >= ab.b) v.currentTime = ab.a;
  }, [ab]);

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
      // Автоплей unmuted блокируется политикой браузера: явная попытка после
      // жеста пользователя (двойной клик уже дал activation странице).
      v.play().catch(() => {});
    }
    const p = pipVideoRef.current;
    if (p) p.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const step = useCallback(
    (dir: 1 | -1) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      const dur = Number.isFinite(v.duration) ? v.duration : Infinity;
      v.currentTime = Math.min(Math.max(0, v.currentTime + dir * frameStepOf(file)), dur);
    },
    [file],
  );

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
      dragRef.current = { mode, x: e.clientX, y: e.clientY, right: pip.right, bottom: pip.bottom, sizePct: pip.sizePct };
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
      bottom: clamp(d.bottom - dy, PIP_MARGIN, Math.max(PIP_MARGIN, stage.clientHeight - h - PIP_MARGIN)),
    }));
  }, []);
  const endDrag = useCallback(() => {
    dragRef.current = null;
  }, []);

  const pipVisible = rear;

  return (
    <div role="dialog" aria-label={ru.player.title} className="fixed inset-0 z-50 flex flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <Camera className="size-4 text-muted-foreground" aria-hidden />
        <span className="truncate text-sm text-muted-foreground">{file.file_name}</span>
        <div className="ml-auto flex items-center gap-1">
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
              onLoadedMetadata={onLoadedMetadata}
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
              bottom: pip.bottom,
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
      </footer>
    </div>
  );
}

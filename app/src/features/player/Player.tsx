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

interface Props {
  file: VideoFile;
  initialStream: number;
  onClose: () => void;
}

/// Плеер записи: remux потока AVI в MP4 в кэше, затем <video> asset-протоколом.
/// Полноэкранное наложение с панели управления: скорость, покадрово, A–B, камера.
export default function Player({ file, initialStream, onClose }: Props) {
  const [stream, setStream] = useState(initialStream);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [ab, setAb] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [elapsed, setElapsed] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Remux выбранного потока (лениво, повторно берётся из кэша и in-flight).
  useEffect(() => {
    let alive = true;
    setUrl(null);
    setError(null);
    setElapsed(0);
    streamUrl(file, stream)
      .then((u) => alive && setUrl(u))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [file, stream]);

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
  const setRate = useCallback((s: number) => {
    setSpeed(s);
    const v = videoRef.current;
    if (v) v.playbackRate = s;
  }, []);

  const onLoadedMetadata = useCallback(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = speed;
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

  const switchCamera = useCallback(() => {
    setStream((s) => (s === REAR_STREAM_INDEX ? 0 : REAR_STREAM_INDEX));
  }, []);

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

      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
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
        {hasRear(file) && (
          <>
            <Separator orientation="vertical" className="mx-2 h-6" />
            <Button variant="ghost" size="sm" aria-label={ru.player.cameraSwitch} onClick={switchCamera}>
              <SwitchCamera className="size-4" aria-hidden />
              {stream === REAR_STREAM_INDEX ? ru.player.front : ru.player.rear}
            </Button>
          </>
        )}
      </footer>
    </div>
  );
}

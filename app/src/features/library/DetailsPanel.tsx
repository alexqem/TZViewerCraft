import { Download, Play, Star, WandSparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { categoryOf, hasRear, hasStreamInfo, isParking, isSelectable } from "@/lib/classification";
import { formatAudio, formatBytes, formatDuration, formatTimestamp } from "@/lib/format";
import { ru } from "@/lib/i18n";
import type { VideoFile } from "@/lib/types";
import { ReportDialog } from "@/features/library/ReportDialog";

interface Props {
  file: VideoFile | null;
  sharp: boolean;
  favorite: boolean;
  onToggleSharp: (path: string) => void;
  onToggleFavorite: (path: string) => void;
  onPlay: (path: string) => void;
  onExport: (file: VideoFile) => void;
}

function row(label: string, value: string, mono = false) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
      {/* select-text + title: значение видно, копируется целиком (в т.ч. длинный путь). */}
      <dd
        title={value}
        className={`min-w-0 flex-1 text-right text-sm tabular-nums select-text text-foreground ${
          mono ? "font-mono text-xs" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export function DetailsPanel({ file, sharp, favorite, onToggleSharp, onToggleFavorite, onPlay, onExport }: Props) {
  if (!file) {
    return <p className="text-sm text-muted-foreground">{ru.details.empty}</p>;
  }
  return (
    <div className="space-y-4">
      <dl>
        {row(ru.details.file, file.file_name, true)}
        {file.timestamp && row(ru.filters.date, formatTimestamp(file.timestamp))}
        {row(ru.details.type, ru.types[categoryOf(file)])}
        {row(ru.details.duration, formatDuration(file.duration_secs))}
        {row(ru.details.size, formatBytes(file.size))}
        {row(
          ru.details.streams,
          file.streams.map((s) => `${s.width}×${s.height}`).join(" + ") || "—",
        )}
        {row(ru.details.audio, formatAudio(file.audio) ?? ru.details.noAudio)}
      </dl>
      <div className="flex flex-wrap gap-1.5">
        {isSelectable(file) && hasStreamInfo(file) && !hasRear(file) && (
          <Badge variant="outline" className="text-muted-foreground">
            {ru.player.noRear}
          </Badge>
        )}
        {isParking(file) && (
          <Badge variant="outline" className="text-amber-600 dark:text-amber-400">
            {ru.types.parking}
          </Badge>
        )}
      </div>
      <Separator />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={() => onExport(file)}>
          <Download className="size-4" aria-hidden />
          {ru.details.export}
        </Button>
        {isSelectable(file) && (
          <Button variant="outline" size="sm" onClick={() => onPlay(file.path)}>
            <Play className="size-4" aria-hidden />
            {ru.player.play}
          </Button>
        )}
        {isSelectable(file) && (
          <Button
            variant={sharp ? "secondary" : "outline"}
            size="sm"
            aria-pressed={sharp}
            onClick={() => onToggleSharp(file.path)}
          >
            <WandSparkles className="size-4" aria-hidden />
            {sharp ? ru.thumb.sharpOn : ru.thumb.sharp}
          </Button>
        )}
        <Button
          variant={favorite ? "secondary" : "outline"}
          size="sm"
          aria-pressed={favorite}
          aria-label={favorite ? ru.details.favoriteRemove : ru.details.favoriteAdd}
          onClick={() => onToggleFavorite(file.path)}
        >
          <Star className="size-4" aria-hidden fill={favorite ? "currentColor" : "none"} />
          {favorite ? ru.details.favoriteRemove : ru.details.favoriteAdd}
        </Button>
      </div>
      {file.kind === "event" && <ReportDialog file={file} />}
    </div>
  );
}

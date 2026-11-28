import { Badge } from "@/components/ui/badge";
import { ru } from "@/lib/i18n";

// Плеер — Phase 3: remux выбранного потока через FFmpeg в MP4, потом <video>.
// Честная заглушка: не имитировать воспроизведение.
export function PlayerBar() {
  return (
    <div className="flex h-16 shrink-0 items-center gap-3 border-t px-4 text-sm text-muted-foreground">
      <Badge variant="outline">{ru.player.comingSoon}</Badge>
    </div>
  );
}

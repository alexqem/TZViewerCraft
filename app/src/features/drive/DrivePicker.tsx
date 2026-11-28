import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, HardDrive, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ru } from "@/lib/i18n";
import { formatBytes } from "@/lib/format";
import type { DriveInfo } from "@/lib/types";

interface Props {
  drives: DriveInfo[];
  root: string | null;
  scanning: boolean;
  onPick: (root: string) => void;
  onRescan: () => void;
}

function isDriveRoot(root: string): boolean {
  return /^[A-Za-z]:$/.test(root);
}

function sourceLabel(root: string): string {
  if (isDriveRoot(root)) return root;
  const tail = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
  return `${ru.source.folder}: ${tail}`;
}

function sourceIsDashcam(drives: DriveInfo[], root: string | null): boolean {
  if (!root) return false;
  const drive = drives.find((d) => d.letter === root);
  return drive?.is_dashcam ?? false;
}

export function DrivePicker({ drives, root, scanning, onPick, onRescan }: Props) {
  const [busy, setBusy] = useState(false);
  const dashcam = sourceIsDashcam(drives, root);

  async function pickFolder() {
    setBusy(true);
    try {
      const dir = await open({ directory: true, title: ru.source.pickFolder });
      if (typeof dir === "string") onPick(dir);
    } finally {
      setBusy(false);
    }
  }

  const freeBytes =
    drives.find((d) => d.letter === root)?.free_bytes ?? null;

  return (
    <div className="flex items-center gap-2">
      <HardDrive className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span
        className="flex max-w-[260px] items-center gap-1.5 truncate text-sm tabular-nums"
        title={root ?? ru.source.card}
      >
        {dashcam && (
          <ShieldCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        )}
        {root ? sourceLabel(root) : ru.source.card}
        {freeBytes != null && (
          <span className="text-xs text-muted-foreground">· {formatBytes(freeBytes)}</span>
        )}
      </span>
      <Button variant="outline" size="sm" disabled={busy} onClick={pickFolder}>
        <FolderOpen className="size-4" aria-hidden />
        {ru.source.pickFolder}
      </Button>
      <Button variant="ghost" size="icon" onClick={onRescan} aria-label={ru.rescan}>
        <RefreshCw className={scanning ? "size-4 animate-spin" : "size-4"} />
      </Button>
    </div>
  );
}

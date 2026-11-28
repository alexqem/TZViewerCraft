import { useState } from "react";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { ru } from "@/lib/i18n";
import { toast } from "sonner";

interface Props {
  root: string;
  onDone: () => void;
}

// Встречается ли во встроенных компонентах checkbox? Используем simple checkbox из ui,
// если нет — заглушка. (shadcn add checkbox ниже.)
export function CleanupDialog({ root, onDone }: Props) {
  const [includeCaptures, setIncludeCaptures] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const s = await api.cleanupRecordings(root, includeCaptures);
      toast.success(ru.cleanup.done(s.deleted_files, formatBytes(s.freed_bytes)));
      onDone();
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm" className="w-full">
          <Trash2 className="size-4" aria-hidden />
          {ru.details.cleanup}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{ru.cleanup.title}</AlertDialogTitle>
          <AlertDialogDescription>{ru.cleanup.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex items-center gap-2">
          <Checkbox
            id="include-captures"
            checked={includeCaptures}
            onCheckedChange={(v) => setIncludeCaptures(v === true)}
          />
          <Label htmlFor="include-captures" className="text-sm font-normal">
            {ru.cleanup.includeCaptures}
          </Label>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{ru.cleanup.cancel}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); run(); }}>
            {ru.cleanup.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ru } from "@/lib/i18n";
import type { VideoFile } from "@/lib/types";

interface Props {
  file: VideoFile | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/// Подтверждение удаления записи (Delete на выбранной карточке).
/// Первым в DOM — «Удалить»: Radix фокусирует первый элемент, Enter подтверждает.
export function DeleteDialog({ file, busy, onConfirm, onCancel }: Props) {
  return (
    <AlertDialog open={file != null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{ru.delete.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {file ? ru.delete.description(file.file_name) : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {/* preventDefault: диалог не закрывается до завершения удаления (busy защищает). */}
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
          >
            {ru.delete.action}
          </AlertDialogAction>
          <AlertDialogCancel disabled={busy} onClick={onCancel}>
            {ru.delete.cancel}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

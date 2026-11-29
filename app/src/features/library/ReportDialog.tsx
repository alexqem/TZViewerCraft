import { useState } from "react";
import { ClipboardCopy, FileText } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ru } from "@/lib/i18n";
import type { VideoFile } from "@/lib/types";
import { reportToText, saveReport, type AccidentReport } from "@/features/library/reports";
import { toast } from "sonner";

interface Props {
  file: VideoFile;
}

/** Поле формы: подпись + инпут. */
function field(
  label: string,
  value: string,
  onChange: (v: string) => void,
  placeholder?: string,
) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-8 text-sm" />
    </div>
  );
}

/// Отчёт о ДТП: форма с переводом японских полей штатного вьюера (plan.md §2.2).
/// Хранится в профиле приложения (вне карты); текст копируется в буфер.
export function ReportDialog({ file }: Props) {
  const [form, setForm] = useState<AccidentReport>(() => ({
    recordingPath: file.path,
    recordingName: file.file_name,
    datetime: file.timestamp ?? "",
    place: "",
    description: "",
    cause: "",
    plate: "",
    casualties: "",
    policeStation: "",
    sceneNotes: "",
  }));
  const set = (k: keyof AccidentReport) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  function save() {
    saveReport(form);
    toast.success(ru.report.saved);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(reportToText(form));
      toast.success(ru.report.copied);
    } catch (e) {
      toast.error(`${ru.report.copyFailed}: ${String(e)}`);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="w-full">
          <FileText className="size-4" aria-hidden />
          {ru.report.open}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{ru.report.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {ru.report.subtitle} ({file.file_name})
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          {field(ru.report.datetime, form.datetime, set("datetime"), ru.report.datetimePh)}
          {field(ru.report.place, form.place, set("place"))}
          {field(ru.report.description, form.description, set("description"))}
          {field(ru.report.cause, form.cause, set("cause"))}
          {field(ru.report.plate, form.plate, set("plate"))}
          {field(ru.report.casualties, form.casualties, set("casualties"))}
          {field(ru.report.policeStation, form.policeStation, set("policeStation"))}
          {field(ru.report.sceneNotes, form.sceneNotes, set("sceneNotes"))}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{ru.report.close}</AlertDialogCancel>
          <Button variant="outline" onClick={copy}>
            <ClipboardCopy className="size-4" aria-hidden />
            {ru.report.copy}
          </Button>
          <Button onClick={save}>{ru.report.save}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

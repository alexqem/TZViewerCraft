/// Отчёты о ДТП: JSON-список в профиле приложения (localStorage), вне карты.
const KEY = "tzv.reports";

export interface AccidentReport {
  /** Запись-источник (путь на карте). */
  recordingPath: string;
  recordingName: string;
  /** Дата и время ДТП — «YYYY-MM-DD HH:MM» (из имени файла, редактируемо). */
  datetime: string;
  place: string;
  description: string;
  cause: string;
  plate: string;
  casualties: string;
  policeStation: string;
  sceneNotes: string;
}

export function loadReports(): AccidentReport[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveReport(report: AccidentReport) {
  const next = [report, ...loadReports()];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Нет хранилища — отчёт не сохранится между сессиями; не ошибка.
  }
}

/** Читаемый текст отчёта (для копирования в буфер/письма). */
export function reportToText(r: AccidentReport): string {
  const lines = [
    `Отчёт о ДТП`,
    `Дата и время: ${r.datetime || "—"}`,
    `Место ДТП: ${r.place || "—"}`,
    `Описание: ${r.description || "—"}`,
    `Причина: ${r.cause || "—"}`,
    `Госномер: ${r.plate || "—"}`,
    `Пострадавшие: ${r.casualties || "—"}`,
    `Полицейский участок: ${r.policeStation || "—"}`,
    `Обстановка на месте: ${r.sceneNotes || "—"}`,
    `Запись регистратора: ${r.recordingName}`,
  ];
  return lines.join("\n");
}

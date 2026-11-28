export function formatBytes(n: number | null): string {
  if (n == null) return "—";
  const units = ["Б", "КБ", "МБ", "ГБ"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function formatDuration(secs: number | null): string {
  if (secs == null) return "—";
  const s = Math.round(secs);
  const m = Math.floor(s / 60);
  return m > 0
    ? `${m}:${String(s % 60).padStart(2, "0")}`
    : `0:${String(s).padStart(2, "0")}`;
}

/// Разбиение "YYYY-MM-DD HH:MM:SS" на [день, время] — единственное место split.
function splitTimestamp(ts: string): [string, string] {
  const [day, time = ""] = ts.split(" ");
  return [day, time];
}

export function formatTimestamp(ts: string | null): string {
  if (!ts) return "—";
  const [day, time] = splitTimestamp(ts);
  return `${day} ${time}`;
}

export function dayOf(ts: string | null): string {
  return ts ? splitTimestamp(ts)[0] : "";
}

export function timeOf(ts: string | null): string {
  return ts ? splitTimestamp(ts)[1] : "";
}

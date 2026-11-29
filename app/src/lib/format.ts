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

/// Человеческое описание аудиопотока из strf (WAVEFORMATEX): «ADPCM, 32 кГц, стерео».
export function formatAudio(
  audio: { format_tag: number; sample_rate: number; channels: number } | null | undefined,
): string | null {
  if (!audio) return null;
  const tag = { 1: "PCM", 17: "ADPCM", 85: "MP3" }[audio.format_tag] ?? `тег ${audio.format_tag}`;
  const hz = `${Math.round(audio.sample_rate / 1000)} кГц`;
  const ch = audio.channels === 1 ? "моно" : audio.channels === 2 ? "стерео" : `${audio.channels} кан.`;
  return `${tag}, ${hz}, ${ch}`;
}

/// Избранное: список путей записей вне карты (localStorage профиля приложения).
const KEY = "tzv.favorites";

export function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

export function saveFavorites(paths: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(paths));
  } catch {
    // Нет хранилища — избранное просто не персистится (не ошибка).
  }
}

export function toggleFavorite(paths: string[], path: string): string[] {
  const next = paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path];
  saveFavorites(next);
  return next;
}

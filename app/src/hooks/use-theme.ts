import { useEffect, useState } from "react";
import { THEME_STORAGE_KEY } from "@/lib/layout";

// Тема: сцена — просмотр ночных записей, тёмная по умолчанию (localStorage сохраняет выбор).
// Единственный источник темы в приложении; в <Toaster> передаётся явно.
export function useTheme() {
  const [dark, setDark] = useState(() => localStorage.getItem(THEME_STORAGE_KEY) !== "light");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  }, [dark]);
  return { dark, setDark };
}

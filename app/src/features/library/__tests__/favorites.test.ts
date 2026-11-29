import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadFavorites, saveFavorites, toggleFavorite } from "@/features/library/favorites";
import { loadReports, reportToText, saveReport } from "@/features/library/reports";

// localStorage в node-окружении нет — ставим совместимый стенд на каждый тест.
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("favorites", () => {
  it("без хранилища — пусто и без ошибок", () => {
    expect(loadFavorites()).toEqual([]);
  });

  it("toggle добавляет и убирает, персистя список", () => {
    const withFav = toggleFavorite([], "H:\\EVENT\\A.AVI");
    expect(withFav).toEqual(["H:\\EVENT\\A.AVI"]);
    expect(loadFavorites()).toEqual(["H:\\EVENT\\A.AVI"]);
    const without = toggleFavorite(withFav, "H:\\EVENT\\A.AVI");
    expect(without).toEqual([]);
    expect(loadFavorites()).toEqual([]);
  });

  it("saveFavorites + loadFavorites roundtrip", () => {
    saveFavorites(["a", "b"]);
    expect(loadFavorites()).toEqual(["a", "b"]);
  });
});

describe("reports", () => {
  const base = {
    recordingPath: "H:\\EVENT\\NEF_260808-034355.AVI",
    recordingName: "NEF_260808-034355.AVI",
    datetime: "2026-08-08 03:43:55",
    place: "ул. Ленина",
    description: "Столкновение",
    cause: "Не выбрал дистанцию",
    plate: "А123БВ78",
    casualties: "Нет",
    policeStation: "ОМВД №5",
    sceneNotes: "Движение затруднено",
  };

  it("saveReport → loadReports (новые сверху)", () => {
    saveReport(base);
    const second = { ...base, recordingName: "B.AVI", place: "шоссе" };
    saveReport(second);
    const all = loadReports();
    expect(all).toHaveLength(2);
    expect(all[0].place).toBe("шоссе");
    expect(all[1].datetime).toBe("2026-08-08 03:43:55");
  });

  it("reportToText включает все поля и запись-источник", () => {
    const text = reportToText(base);
    for (const part of [
      "Отчёт о ДТП",
      "2026-08-08 03:43:55",
      "ул. Ленина",
      "А123БВ78",
      "NEF_260808-034355.AVI",
    ]) {
      expect(text).toContain(part);
    }
  });
});

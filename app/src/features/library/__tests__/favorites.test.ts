import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadFavorites, saveFavorites, toggleFavorite } from "@/features/library/favorites";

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

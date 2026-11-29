import { describe, expect, it } from "vitest";
import { countsOf, selectVisible } from "@/features/library/filtering";
import type { VideoFile } from "@/lib/types";

function makeFile(overrides: Partial<VideoFile> = {}): VideoFile {
  return {
    path: "H:\\EVENT\\NEF_260806-145536.AVI",
    file_name: "NEF_260806-145536.AVI",
    folder: "EVENT",
    prefix: "nef",
    kind: "event",
    mode: "normal",
    timestamp: "2026-08-06 14:55:36",
    size: 78_643_200,
    duration_secs: 25,
    fps: 29,
    streams: [
      { index: 0, width: 1920, height: 1080 },
      { index: 1, width: 1280, height: 720 },
    ],
    has_idx1: true,
    audio: null,
    ...overrides,
  };
}

const vis = (files: VideoFile[], state: Partial<Parameters<typeof selectVisible>[1]> = {}) =>
  selectVisible(files, {
    tab: "event",
    camera: "all",
    query: "",
    sortKey: "dateDesc",
    favorites: [],
    ...state,
  }).map((f) => f.file_name);

describe("selectVisible: вкладки", () => {
  const files = [
    makeFile(),
    makeFile({
      path: "H:\\INFINITE\\NNF_260807-000001.AVI",
      file_name: "NNF_260807-000001.AVI",
      folder: "INFINITE",
      kind: "continuous",
      timestamp: "2026-08-07 00:00:01",
      size: 183_500_800,
      duration_secs: 60,
    }),
    // PNF в INFINITE: режим парковки перекрывает kind
    makeFile({
      path: "H:\\INFINITE\\PNF_260807-001653.AVI",
      file_name: "PNF_260807-001653.AVI",
      folder: "INFINITE",
      kind: "continuous",
      prefix: "pnf",
      mode: "parking",
      timestamp: "2026-08-07 00:16:53",
      duration_secs: 430,
    }),
    // PEF в EVENT: парковочный инцидент
    makeFile({ path: "H:\\EVENT\\PEF_260808-034355.AVI", file_name: "PEF_260808-034355.AVI", prefix: "pef", mode: "parking", timestamp: "2026-08-08 03:43:55" }),
    makeFile({ path: "H:\\CAPTURE\\PIC_100101-000000.TMP", file_name: "PIC_100101-000000.TMP", folder: "CAPTURE", kind: "capture", mode: "unknown", prefix: "pic", timestamp: null, streams: [] }),
  ];

  it("парковка перекрывает kind", () => {
    expect(vis(files, { tab: "parking" })).toEqual([
      "PEF_260808-034355.AVI",
      "PNF_260807-001653.AVI",
    ]);
    expect(vis(files, { tab: "continuous" })).toEqual(["NNF_260807-000001.AVI"]);
  });

  it("снимки CAPTURE исключены из остальных вкладок", () => {
    expect(vis(files, { tab: "event" })).not.toContain("PIC_100101-000000.TMP");
  });

  it("избранное: только избранные записи вкладки", () => {
    const favPath = "H:\\EVENT\\PEF_260808-034355.AVI";
    expect(vis(files, { tab: "favorites", favorites: [favPath] })).toEqual(["PEF_260808-034355.AVI"]);
    expect(vis(files, { tab: "favorites", favorites: [] })).toEqual([]);
  });
});

describe("selectVisible: камера", () => {
  const two = [
    { index: 0, width: 1920, height: 1080 },
    { index: 1, width: 1280, height: 720 },
  ];
  const files = [
    // Оба потока разобраны
    makeFile({ file_name: "A.AVI", streams: two }),
    // Только передний (один поток)
    makeFile({ file_name: "B.AVI", streams: [two[0]] }),
    // Потоки не разобрались
    makeFile({ file_name: "C.AVI", streams: [] }),
  ];

  it("rear оставляет только файлы с задним потоком", () => {
    expect(vis(files, { camera: "rear" })).toEqual(["A.AVI"]);
  });

  it("front оставляет файлы с разобранными потоками", () => {
    expect(vis(files, { camera: "front" })).toEqual(["A.AVI", "B.AVI"]);
  });

  it("all не фильтрует", () => {
    expect(vis(files, { camera: "all" })).toEqual(["A.AVI", "B.AVI", "C.AVI"]);
  });
});

describe("selectVisible: поиск и сортировка", () => {
  const files = [
    makeFile({ file_name: "NEF_260806-145536.AVI", timestamp: "2026-08-06 14:55:36", size: 78_643_200, duration_secs: 25 }),
    makeFile({ file_name: "NEF_260805-000001.AVI", timestamp: "2026-08-05 00:00:01", size: 183_500_800, duration_secs: 60 }),
    makeFile({ file_name: "NEF_260807-034355.AVI", timestamp: "2026-08-07 03:43:55", size: 78_643_200, duration_secs: null }),
  ];

  it("поиск по имени без учёта регистра", () => {
    expect(vis(files, { query: "260805" })).toEqual(["NEF_260805-000001.AVI"]);
  });

  it("dateDesc/dateAsc", () => {
    expect(vis(files, { sortKey: "dateDesc" })).toEqual([
      "NEF_260807-034355.AVI",
      "NEF_260806-145536.AVI",
      "NEF_260805-000001.AVI",
    ]);
    expect(vis(files, { sortKey: "dateAsc" })).toEqual([
      "NEF_260805-000001.AVI",
      "NEF_260806-145536.AVI",
      "NEF_260807-034355.AVI",
    ]);
  });

  it("durationDesc: неизвестная длительность — в конец", () => {
    expect(vis(files, { sortKey: "durationDesc" })).toEqual([
      "NEF_260805-000001.AVI",
      "NEF_260806-145536.AVI",
      "NEF_260807-034355.AVI",
    ]);
  });

  it("sizeDesc: равные размеры сохраняют порядок", () => {
    expect(vis(files, { sortKey: "sizeDesc" })).toEqual([
      "NEF_260805-000001.AVI",
      "NEF_260806-145536.AVI",
      "NEF_260807-034355.AVI",
    ]);
  });

  it("nameAsc", () => {
    expect(vis(files, { sortKey: "nameAsc" })).toEqual([
      "NEF_260805-000001.AVI",
      "NEF_260806-145536.AVI",
      "NEF_260807-034355.AVI",
    ]);
  });
});

describe("countsOf", () => {
  it("счётчики по категориям; other пропускается, избранное всегда 0", () => {
    const files = [
      makeFile(),
      makeFile({ folder: "INFINITE", kind: "continuous", prefix: "pnf", mode: "parking" }),
      makeFile({ folder: "CAPTURE", kind: "capture", mode: "unknown", prefix: "pic", streams: [] }),
      // kind:"other" сканер не присылает; проверяем защитную ветку countsOf.
      makeFile({ folder: "UNKNOWN", kind: "other" }),
    ];
    expect(countsOf(files)).toEqual({
      event: 1,
      continuous: 0,
      parking: 1,
      capture: 1,
      favorites: 0,
    });
  });

  it("избранное считается по списку путей", () => {
    const files = [makeFile(), makeFile({ path: "H:\\EVENT\\B.AVI", file_name: "B.AVI" })];
    expect(countsOf(files, [files[1].path]).favorites).toBe(1);
    expect(countsOf(files, ["H:\\EVENT\\C.AVI"]).favorites).toBe(0);
  });
});

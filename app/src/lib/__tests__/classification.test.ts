import { describe, expect, it } from "vitest";
import {
  categoryOf,
  hasRear,
  hasStreamInfo,
  isParking,
  isSelectable,
  MIN_STREAMS_FOR_REAR,
  REAR_STREAM_INDEX,
} from "@/lib/classification";
import type { VideoFile } from "@/lib/types";

// Заготовка файла; поля не участвующие в проверках — типичные значения карты.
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

describe("categoryOf", () => {
  it("инцидент (NEF)", () => {
    expect(categoryOf(makeFile())).toBe("event");
  });

  it("непрерывная (NNF)", () => {
    expect(categoryOf(makeFile({ folder: "INFINITE", kind: "continuous" }))).toBe("continuous");
  });

  it("парковка перекрывает kind (PNF в INFINITE)", () => {
    expect(
      categoryOf(makeFile({ folder: "INFINITE", kind: "continuous", prefix: "pnf", mode: "parking" })),
    ).toBe("parking");
    expect(
      categoryOf(makeFile({ prefix: "pef", mode: "parking" })),
    ).toBe("parking");
  });

  it("служебные снимки CAPTURE", () => {
    expect(
      categoryOf(makeFile({ folder: "CAPTURE", kind: "capture", mode: "unknown", prefix: "pic" })),
    ).toBe("capture");
  });

  // Кейс kind:"other" не тестируется: сканер обходит только EVENT/INFINITE/CAPTURE,
  // вариант FileKind::Other в enum оставлен как защита (см. scanner.rs).
});

describe("isParking", () => {
  it("режим парковки", () => {
    expect(isParking(makeFile({ prefix: "pnf", mode: "parking" }))).toBe(true);
  });

  it("снимки CAPTURE не считаются парковкой, даже при P-режиме", () => {
    expect(isParking(makeFile({ folder: "CAPTURE", kind: "capture", mode: "parking" }))).toBe(false);
  });

  it("нормальный режим", () => {
    expect(isParking(makeFile())).toBe(false);
  });
});

describe("isSelectable", () => {
  it("AVI-записи выбираются, служебные снимки — нет", () => {
    expect(isSelectable(makeFile())).toBe(true);
    expect(isSelectable(makeFile({ kind: "capture" }))).toBe(false);
  });
});

describe("hasRear", () => {
  it("два потока → задняя есть", () => {
    expect(hasRear(makeFile())).toBe(true);
    expect(MIN_STREAMS_FOR_REAR).toBe(2);
    expect(REAR_STREAM_INDEX).toBe(1);
  });

  it("один поток → задней нет (PEF без задней камеры)", () => {
    expect(hasRear(makeFile({ streams: [{ index: 0, width: 720, height: 480 }] }))).toBe(false);
  });

  it("у снимков потоков нет", () => {
    expect(hasRear(makeFile({ kind: "capture", streams: [] }))).toBe(false);
  });
});

describe("hasStreamInfo", () => {
  it("разобранные потоки → true", () => {
    expect(hasStreamInfo(makeFile())).toBe(true);
  });

  it("потоки не разобрались (битый заголовок) → false", () => {
    expect(hasStreamInfo(makeFile({ streams: [] }))).toBe(false);
  });
});

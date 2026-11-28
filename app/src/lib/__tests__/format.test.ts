import { describe, expect, it } from "vitest";
import {
  dayOf,
  formatBytes,
  formatDuration,
  formatTimestamp,
  timeOf,
} from "@/lib/format";

describe("formatBytes", () => {
  it("возвращает «—» для null", () => {
    expect(formatBytes(null)).toBe("—");
  });

  it("форматирует байты и единицы", () => {
    expect(formatBytes(0)).toBe("0.0 Б");
    expect(formatBytes(1023)).toBe("1023 Б"); // ≥100 округляются
    expect(formatBytes(1024)).toBe("1.0 КБ");
    expect(formatBytes(78_643_200)).toBe("75.0 МБ");
    expect(formatBytes(1_572_864_000)).toBe("1.5 ГБ");
  });
});

describe("formatDuration", () => {
  it("возвращает «—» для null", () => {
    expect(formatDuration(null)).toBe("—");
  });

  it("секунды без минут", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(25)).toBe("0:25");
  });

  it("минуты:секунды", () => {
    expect(formatDuration(60)).toBe("1:00");
    expect(formatDuration(430)).toBe("7:10");
    expect(formatDuration(25.6)).toBe("0:26"); // округление
  });
});

describe("timestamp helpers", () => {
  it("formatTimestamp", () => {
    expect(formatTimestamp("2026-08-06 14:55:36")).toBe("2026-08-06 14:55:36");
    expect(formatTimestamp(null)).toBe("—");
  });

  it("dayOf/timeOf", () => {
    expect(dayOf("2026-08-06 14:55:36")).toBe("2026-08-06");
    expect(dayOf(null)).toBe("");
    expect(timeOf("2026-08-06 14:55:36")).toBe("14:55:36");
    expect(timeOf(null)).toBe("");
  });

  it("разбиение делает один split: время без дня → пустая часть", () => {
    expect(timeOf("14:55:36")).toBe("");
    expect(dayOf("14:55:36")).toBe("14:55:36");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VideoFile } from "@/lib/types";

// @/lib/api мокается целиком: media.ts — его единственный вызыватель
// getThumb/getStrip/getStreamUrl; invoke — общий управляемый мок.
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/api", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/api")>();
  return {
    api: {
      // Сигнатура повторяет реальный api.ts: invoke(name, {camelCase-объект}).
      getThumb: (file: string, streamIndex: number, sharp: boolean, root: string | null) =>
        mocks.invoke("get_media_thumb", { file, streamIndex, sharp, root }),
      getStrip: (
        file: string,
        streamIndex: number,
        durationSecs: number,
        root: string | null,
      ) => mocks.invoke("get_media_strip", { file, streamIndex, durationSecs, root }),
      getStreamUrl: (file: string, streamIndex: number, root: string | null) =>
        mocks.invoke("get_stream_mp4", { file, streamIndex, root }),
    },
    mediaUrl: (p: string) => `asset:${p}`,
    // errorCode/errorText — реальные (тестируются на структурированных ошибках).
    errorCode: actual.errorCode,
    errorText: actual.errorText,
  };
});

import { resetMediaFailures, setMediaRoot, stripUrl, thumbUrl } from "../media";
import { errorCode, errorText } from "@/lib/api";

function vf(path: string): VideoFile {
  return {
    path,
    file_name: "NEF_260806-145536.AVI",
    folder: "EVENT",
    prefix: "nef",
    kind: "event",
    mode: "normal",
    timestamp: "2026-08-06 14:55:36",
    size: 1000,
    duration_secs: 25,
    fps: 29,
    streams: [],
    has_idx1: true,
    audio: null,
  };
}

// Кэши media.ts — module-level и между тестами не сбрасываются: у каждого теста
// свои пути (ключи), чтобы отрицательный кэш предыдущего теста не подмешивался.
beforeEach(() => {
  mocks.invoke.mockReset();
  setMediaRoot(null);
});

describe("thumbUrl: отрицательный кэш сессии", () => {
  it("после неудачи повторный вызов не перезапускает invoke", async () => {
    const err = new Error("ffmpeg недоступен: не найден");
    mocks.invoke.mockRejectedValueOnce(err);
    const file = vf("H:\\EVENT\\NEF_260806-145536.AVI");

    await expect(thumbUrl(file, 0, false)).rejects.toBe(err);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);

    // Второй вызов берётся из отрицательного кэша: тот же reject, invoke не дёргается.
    await expect(thumbUrl(file, 0, false)).rejects.toBe(err);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it("другая карточка (другой ключ) запускает invoke заново", async () => {
    mocks.invoke.mockRejectedValue(new Error("fail"));
    await expect(thumbUrl(vf("H:\\EVENT\\A.AVI"), 0, false)).rejects.toThrow();
    await expect(thumbUrl(vf("H:\\EVENT\\B.AVI"), 0, false)).rejects.toThrow();
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
  });

  it("структурированная ошибка ({code,message}) проходит как есть", async () => {
    const err = { code: "ffmpeg_missing", message: "ffmpeg недоступен: не найден" };
    mocks.invoke.mockRejectedValueOnce(err);
    const file = vf("H:\\EVENT\\C.AVI");

    await expect(thumbUrl(file, 0, false)).rejects.toBe(err);
    expect(errorCode(err)).toBe("ffmpeg_missing");
    expect(errorText(err)).toBe("ffmpeg недоступен: не найден");
    expect(errorText(new Error("plain"))).toBe("plain");
    expect(errorCode("string error")).toBeNull();
  });
});

describe("resetMediaFailures: сброс отрицательного кэша", () => {
  it("после сброса неудачный ключ перезапускает invoke", async () => {
    const err = { code: "ffmpeg_missing", message: "ffmpeg недоступен" };
    mocks.invoke.mockRejectedValueOnce(err);
    const file = vf("H:\\EVENT\\D.AVI");

    await expect(thumbUrl(file, 0, false)).rejects.toBe(err);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);

    // Установили ffmpeg, нажали «Проверить снова» → сброс → invoke идёт заново.
    resetMediaFailures();
    mocks.invoke.mockResolvedValueOnce("C:\\cache\\d.jpg");
    await expect(thumbUrl(file, 0, false)).resolves.toBe("asset:C:\\cache\\d.jpg");
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
  });
});

describe("thumbUrl: in-flight дедупликация", () => {
  it("два параллельных вызова → один invoke", async () => {
    let release: (path: string) => void = () => {};
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    mocks.invoke.mockReturnValueOnce(gate);
    const file = vf("H:\\EVENT\\NNF_260806-145536.AVI");

    const [a, b] = [thumbUrl(file, 0, false), thumbUrl(file, 0, false)];
    expect(mocks.invoke).toHaveBeenCalledTimes(1);

    release("C:\\cache\\thumb.jpg");
    const [urlA, urlB] = await Promise.all([a, b]);
    expect(urlA).toBe("asset:C:\\cache\\thumb.jpg");
    expect(urlB).toBe(urlA);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
});

describe("передача root", () => {
  it("setMediaRoot прокидывается в api-метод", async () => {
    mocks.invoke.mockResolvedValue("C:\\cache\\thumb.jpg");
    setMediaRoot("H:\\");
    await thumbUrl(vf("H:\\EVENT\\PEF_260810-034553.AVI"), 0, false);
    expect(mocks.invoke).toHaveBeenCalledWith("get_media_thumb", {
      file: "H:\\EVENT\\PEF_260810-034553.AVI",
      streamIndex: 0,
      sharp: false,
      root: "H:\\",
    });
  });

  it("до скана root = null (бэкенд отвечает «источник не выбран»)", async () => {
    mocks.invoke.mockResolvedValue("C:\\cache\\thumb.jpg");
    await thumbUrl(vf("H:\\EVENT\\PNF_261129-001653.AVI"), 0, false);
    expect(mocks.invoke.mock.calls[0][1]).toMatchObject({ root: null });
  });
});

describe("stripUrl", () => {
  it("ошибка гасится в null (спрайт не критичен)", async () => {
    mocks.invoke.mockRejectedValue(new Error("ffmpeg недоступен"));
    await expect(stripUrl(vf("H:\\EVENT\\NEF_260904-044331.AVI"), 0)).resolves.toBeNull();
  });

  it("без длительности invoke не вызывается", async () => {
    const file = vf("H:\\CAPTURE\\PIC_100101-000000.TMP");
    file.duration_secs = null;
    await expect(stripUrl(file, 0)).resolves.toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

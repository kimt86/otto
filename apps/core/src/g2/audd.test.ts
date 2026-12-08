import { describe, expect, it } from "vitest";
import { AudD, parseAudd, wavOf } from "./audd.ts";

describe("AudD", () => {
  it("wavOf: 44바이트 머리 + 16kHz 모노 16비트", () => {
    const w = wavOf(new Int16Array([1, -1, 300]));
    const v = new DataView(w.buffer);
    expect(w.length).toBe(44 + 6);
    expect(new TextDecoder().decode(w.subarray(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(w.subarray(8, 16))).toBe("WAVEfmt ");
    expect([v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([1, 16_000, 16, 6]);
    expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([1, -1, 300]);
  });

  it("parseAudd: Apple Music(한국 상점) 표기를 먼저, 없으면 기본 칸. 못 맞힘은 null, 오류 답은 던짐(키 없이)", () => {
    expect(
      parseAudd({
        status: "success",
        result: { artist: "IU", title: "Through the Night", album: "Palette", song_link: "https://lis.tn/a", apple_music: { artistName: "아이유", name: "밤편지", albumName: "Palette" } },
      }),
    ).toEqual({ artist: "아이유", title: "밤편지", album: "Palette", link: "https://lis.tn/a" });
    expect(parseAudd({ status: "success", result: { artist: "BTS", title: "Dynamite" } })).toEqual({ artist: "BTS", title: "Dynamite", album: null, link: null });
    expect(parseAudd({ status: "success", result: null })).toBeNull();
    expect(() => parseAudd({ status: "error", error: { error_code: 900, error_message: "wrong api_token" } })).toThrow("AudD 오류 900");
  });

  it("recognize: 키·market=kr·return·WAV 파일을 보낸다", async () => {
    let body: FormData | null = null;
    const a = new AudD({
      token: "tok",
      fetch: async (_u, init) => {
        body = init.body;
        return { ok: true, status: 200, json: async () => ({ status: "success", result: null }) };
      },
    });
    expect(await a.recognize(new Int16Array(16))).toBeNull();
    const b = body as unknown as FormData;
    expect([b.get("api_token"), b.get("market"), b.get("return")]).toEqual(["tok", "kr", "apple_music"]);
    const f = b.get("file") as File;
    expect([f.name, f.type, f.size]).toEqual(["clip.wav", "audio/wav", 44 + 32]);
  });
});

// Soniox 파일 받아쓰기(O-61) — 가짜 fetch 로 올리기 → 만들기 → 기다리기 → 글 → 정리 순서, 오류·키 없음. 진짜 네트워크는 부르지 않는다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pollDelay, SonioxError, tokensToText, transcribeFile } from "./soniox-file.ts";

let tmp: string;
let audio: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "otto-soniox-"));
  audio = path.join(tmp, "audio.m4a");
  fs.writeFileSync(audio, "fake-audio");
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const KEY = "fake-key-not-real";

function fakeFetch(statuses: string[], o: { transcript?: unknown; failUpload?: boolean; errorMessage?: string } = {}) {
  const calls: { method: string; url: string; auth: string | null; body: unknown }[] = [];
  let polls = 0;
  const f = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const auth = new Headers(init.headers).get("authorization");
    calls.push({ method, url, auth, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body instanceof FormData ? "form" : init.body });
    const p = url.replace("https://api.soniox.com/v1", "");
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
    if (method === "POST" && p === "/files") return o.failUpload ? new Response(`bad key ${KEY}`, { status: 401 }) : json({ id: "file-1" }, 201);
    if (method === "POST" && p === "/transcriptions") return json({ id: "tr-1", status: "queued" }, 201);
    if (method === "GET" && p === "/transcriptions/tr-1") {
      const status = statuses[Math.min(polls++, statuses.length - 1)];
      return json({ id: "tr-1", status, ...(status === "error" ? { error_message: o.errorMessage ?? "bad audio" } : {}) });
    }
    if (method === "GET" && p === "/transcriptions/tr-1/transcript") return json(o.transcript ?? { text: "안녕하세요 반갑습니다", tokens: [] });
    if (method === "DELETE") return new Response(null, { status: 204 });
    return new Response("nope", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("Soniox 파일 받아쓰기", () => {
  it("올리기 → 만들기 → 기다리기(3초부터 늘림) → 글 → 받아쓰기·파일 지우기", async () => {
    const { f, calls } = fakeFetch(["queued", "processing", "completed"], {
      transcript: {
        text: "x",
        tokens: [
          { text: "안녕", speaker: "1" },
          { text: "하세요.", speaker: "1" },
          { text: " 네", speaker: "2" },
          { text: " 반가워요.", speaker: "2" },
        ],
      },
    });
    const slept: number[] = [];
    const steps: string[] = [];
    const text = await transcribeFile(audio, { apiKey: () => KEY, fetch: f, sleep: async (ms) => void slept.push(ms) }, { onStep: (s) => steps.push(s) });
    expect(text).toBe("[화자 1] 안녕하세요.\n[화자 2] 네 반가워요.");
    expect(calls.map((c) => `${c.method} ${c.url.replace("https://api.soniox.com/v1", "")}`)).toEqual([
      "POST /files",
      "POST /transcriptions",
      "GET /transcriptions/tr-1",
      "GET /transcriptions/tr-1",
      "GET /transcriptions/tr-1",
      "GET /transcriptions/tr-1/transcript",
      "DELETE /transcriptions/tr-1",
      "DELETE /files/file-1",
    ]);
    expect(calls[0]!.body).toBe("form");
    expect(calls[1]!.body).toEqual({ model: "stt-async-v6", file_id: "file-1", language_hints: ["ko", "en"], enable_speaker_diarization: true });
    expect(calls.every((c) => c.auth === `Bearer ${KEY}`)).toBe(true);
    expect(slept).toEqual([3000, 4500]);
    expect(steps).toEqual(["upload", "wait"]);
  });

  it("화자가 하나면 이어 붙인 글, 토큰이 없으면 text", () => {
    expect(tokensToText([{ text: "하나", speaker: 1 }, { text: " 둘", speaker: 1 }])).toBe("하나 둘");
    expect(tokensToText([], " 통 글 ")).toBe("통 글");
    expect(pollDelay(0)).toBe(3000);
    expect(pollDelay(10)).toBe(10_000);
  });

  it("상태 error 면 SonioxError(까닭 포함)이고 그래도 지운다", async () => {
    const { f, calls } = fakeFetch(["processing", "error"], { errorMessage: "unsupported format" });
    await expect(transcribeFile(audio, { apiKey: () => KEY, fetch: f, sleep: async () => {} })).rejects.toThrow(/unsupported format/);
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url.split("/v1")[1])).toEqual(["/transcriptions/tr-1", "/files/file-1"]);
  });

  it("키가 없으면 부르지 않고 한국어 안내, HTTP 오류 글에는 키를 가린다", async () => {
    const { f, calls } = fakeFetch(["completed"]);
    await expect(transcribeFile(audio, { apiKey: () => "", fetch: f })).rejects.toThrow(/Soniox 키가 없습니다/);
    expect(calls).toHaveLength(0);
    const bad = fakeFetch(["completed"], { failUpload: true });
    const err = await transcribeFile(audio, { apiKey: () => KEY, fetch: bad.f }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SonioxError);
    expect(String((err as Error).message)).toContain("401");
    expect(String((err as Error).message)).not.toContain(KEY);
  });

  it("시간 상한을 넘기면 멈춘다(끝나지 않은 받아쓰기는 못 지워 파일도 남김)", async () => {
    const { f, calls } = fakeFetch(["processing"]);
    let t = 0;
    await expect(transcribeFile(audio, { apiKey: () => KEY, fetch: f, sleep: async (ms) => void (t += ms), now: () => t, timeoutMs: 20_000 })).rejects.toThrow(/30분/);
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
  });
});

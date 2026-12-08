// relay 프로토콜 중 PDF 첨부(prompt.files) 스키마: mime·개수·크기 한도와 옛/새 섞임.
import { describe, expect, it } from "vitest";
import {
  b64Bytes,
  CoreToRelay,
  isPdfData,
  isPdfFile,
  MAX_FILE_BYTES,
  MAX_FILES_TOTAL_BYTES,
  PromptFile,
  PromptFiles,
  RelayToCore,
} from "./relay.ts";

const b64 = (bytes: number) => Buffer.alloc(bytes, 0x25).toString("base64");
const pdf = (bytes = 100, name = "설계서.pdf") => ({ mime: "application/pdf" as const, name, data: b64(bytes) });

describe("PDF 첨부 스키마", () => {
  it("base64 길이로 디코드 크기를 센다", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 1000, 1001, 1002]) expect(b64Bytes(b64(n))).toBe(n);
  });

  it("%PDF- 로 시작하는지 본다", () => {
    expect(isPdfData(Buffer.from("%PDF-1.7\n...").toString("base64"))).toBe(true);
    expect(isPdfData(Buffer.from("PK\x03\x04 zip").toString("base64"))).toBe(false);
    expect(isPdfData("!!!!")).toBe(false);
  });

  it("mime 은 아무 형식(2026-10-21 S2a — 예전엔 application/pdf 만), 빈 글도 된다. 모양이 이상하면 거절", () => {
    expect(PromptFile.safeParse(pdf()).success).toBe(true);
    for (const mime of ["application/zip", "text/markdown", "image/png", "", "text/plain; charset=utf-8"]) expect(PromptFile.safeParse({ ...pdf(), mime }).success).toBe(true);
    const r = PromptFile.safeParse({ ...pdf(), mime: "아무거나" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe("파일 형식 이름이 맞지 않습니다");
    expect(PromptFile.safeParse({ ...pdf(), name: "" }).success).toBe(false);
    expect(PromptFile.safeParse({ ...pdf(), data: "" }).success).toBe(false);
  });

  it("PDF 로 보는 파일: 형식 이름이 application/pdf 이거나 이름이 .pdf", () => {
    expect(isPdfFile({ mime: "application/pdf", name: "a" })).toBe(true);
    expect(isPdfFile({ mime: "Application/PDF; x=1", name: "a" })).toBe(true);
    expect(isPdfFile({ mime: "", name: "설계서.PDF " })).toBe(true);
    expect(isPdfFile({ mime: "text/markdown", name: "a.md" })).toBe(false);
  });

  it("하나 25MB(디코드 기준)까지", () => {
    expect(PromptFile.safeParse(pdf(MAX_FILE_BYTES)).success).toBe(true);
    const r = PromptFile.safeParse(pdf(MAX_FILE_BYTES + 1));
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain("25MB");
  });

  it("한 번에 3개까지, 합계 30MB 까지", () => {
    expect(PromptFiles.safeParse([pdf(), pdf(), pdf()]).success).toBe(true);
    const four = PromptFiles.safeParse([pdf(), pdf(), pdf(), pdf()]);
    expect(four.success).toBe(false);
    expect(four.error?.issues[0]?.message).toContain("3개까지");
    const half = MAX_FILES_TOTAL_BYTES / 2;
    expect(PromptFiles.safeParse([pdf(half), pdf(half)]).success).toBe(true);
    const over = PromptFiles.safeParse([pdf(half), pdf(half + 1)]);
    expect(over.success).toBe(false);
    expect(over.error?.issues[0]?.message).toContain("30MB");
  });

  it("prompt 메시지: files 는 없어도 되고, 있으면 사진과 함께 간다", () => {
    const base = { t: "prompt", cmdId: "c1", pane: "w1:p1", text: "설계대로" };
    const plain = CoreToRelay.parse(base);
    expect(plain).not.toHaveProperty("files");
    const both = CoreToRelay.parse({ ...base, images: [{ mime: "image/png", data: "AAAA" }], files: [pdf()] });
    expect(both).toMatchObject({ images: [{ mime: "image/png" }], files: [{ name: "설계서.pdf" }] });
    expect(CoreToRelay.safeParse({ ...base, files: [pdf(), pdf(), pdf(), pdf()] }).success).toBe(false);
  });

  it("hello 의 caps 는 선택(옛 relay 는 안 보냄)", () => {
    const hello = { t: "hello", protocol: 1, host: "mbp", token: "t".repeat(43), version: "0.1.0", epoch: "epoch-aaaa" };
    expect(RelayToCore.parse(hello)).not.toHaveProperty("caps");
    expect(RelayToCore.parse({ ...hello, caps: ["prompt.files"] })).toMatchObject({ caps: ["prompt.files"] });
  });
});

describe("live 명령·결과의 서브 에이전트 칸(2026-11-01 G7, 선택 칸)", () => {
  const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  const live = { busy: false, verb: null, elapsedSec: null, tokens: null, done: null, suggestion: null, tips: [], waitingAgents: null };
  it("새 core 의 live 는 sessionId·agents 를 실을 수 있고, 없어도(옛 core) 된다. id 모양이 틀리면 거절", () => {
    expect(CoreToRelay.safeParse({ t: "live", cmdId: "c", pane: "w1:p1", sessionId: SID, agents: ["a1b2", "agent-x_1"] }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "live", cmdId: "c", pane: "w1:p1" }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "live", cmdId: "c", pane: "w1:p1", sessionId: SID, agents: ["../x"] }).success).toBe(false);
    expect(CoreToRelay.safeParse({ t: "live", cmdId: "c", pane: "w1:p1", sessionId: SID, agents: Array.from({ length: 21 }, (_, i) => `a${i}`) }).success).toBe(false);
  });
  it("live.result 의 subagents 는 선택 칸 — 있으면 모양 검사, 없으면 예전 그대로", () => {
    const ok = (l: unknown) => RelayToCore.safeParse({ t: "live.result", cmdId: "c", ok: true, live: l }).success;
    expect(ok(live)).toBe(true);
    expect(ok({ ...live, subagents: [{ id: "a1", tool: "Grep", summary: "x ~/momo", at: "2026-11-01T03:00:00.000Z" }] })).toBe(true);
    expect(ok({ ...live, subagents: [{ id: "a1", tool: "", summary: "", at: "" }] })).toBe(false);
    expect(ok({ ...live, subagents: [{ id: "a1", tool: "Read", summary: "y".repeat(301), at: "" }] })).toBe(false);
  });

  it("hello 의 모르는 칸은 버려지고, caps 로 알린 칸만 받는다(모모 NOTES 17행)", () => {
    const hello = { t: "hello", protocol: 1, host: "mbp", token: "t".repeat(43), version: "0.1.0", epoch: "epoch-aaaa" };
    const parsed = RelayToCore.parse({ ...hello, futureField: { a: 1 }, caps: ["prompt.files"] });
    expect(parsed).not.toHaveProperty("futureField");
    expect(parsed).toMatchObject({ caps: ["prompt.files"] });
  });
});

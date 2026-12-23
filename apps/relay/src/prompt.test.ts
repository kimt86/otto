import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ATTACH_LABEL, attachedInInput, bracketedPaste, dialogOpen, pickerOpen, PromptSender, safePdfName, withAttachments, type PaneInput } from "./prompt.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// Claude Code 화면 끝부분(2.1.302 모양): 위 가로줄(세션 이름이 붙기도 함)과 아래 가로줄 사이가 입력칸
const RULE = "─".repeat(40);
const screen = (input: string) => `❯ [Image #5]\n  ⎿  [Image #5]\n\n⏺ 답\n${RULE} momo-imgtest ─\n❯ ${input}\n${RULE}\n  host │ dir │ Opus\n`;

/** pasted: 붙여넣은 사진이 몇 번 화면을 읽은 뒤에 입력칸에 나타나는지(느린 첨부 흉내). null 이면 화면을 못 알아봄 */
function setup(appearAfterReads: number | null = 0) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "otto-uploads-"));
  dirs.push(dir);
  const calls: [string, string, unknown][] = [];
  let pasted = 0;
  let readsSincePaste = 0;
  const input: PaneInput = {
    prompt: async (pane, text) => void calls.push(["prompt", pane, text]),
    sendText: async (pane, text) => {
      calls.push(["text", pane, text]);
      pasted++;
      readsSincePaste = 0;
    },
    sendKeys: async (pane, keys) => void calls.push(["keys", pane, keys]),
    readVisible: async () => {
      if (appearAfterReads === null) return "그냥 글";
      const shown = readsSincePaste++ >= appearAfterReads ? pasted : 0;
      calls.push(["read", "", shown]);
      return screen(Array.from({ length: shown }, (_, i) => `[Image #${6 + i}]`).join(" "));
    },
  };
  return { dir, calls, sender: new PromptSender(input, dir, { attachTimeoutMs: 500, pollMs: 5, fallbackMs: 20 }) };
}
const writes = (calls: [string, string, unknown][]) => calls.filter((c) => c[0] !== "read");

const png = { mime: "image/png" as const, data: Buffer.from("PNGDATA").toString("base64") };

describe("세션에 글·사진 보내기", () => {
  it("글만: agent.prompt 한 번", async () => {
    const { calls, sender } = setup();
    await sender.send("w1:p1", "테스트 돌려 줘", []);
    expect(writes(calls)).toEqual([["prompt", "w1:p1", "테스트 돌려 줘"]]);
  });

  it("긴 여러 줄 글(코드 블록)도 그대로 보낸다 — 감싸개는 relay 가 붙이지 않는다", async () => {
    const { calls, sender } = setup();
    const text = Array.from({ length: 40 }, (_, i) => `${i + 1}줄`).join("\n") + "\n```ts\nconst a = `<b>`;\n```";
    await sender.send("w1:p1", text, []);
    expect(writes(calls)).toEqual([["prompt", "w1:p1", text]]);
    expect(String(calls[0]![2])).not.toContain("pasted_content");
  });

  it("사진: 파일로 저장(0600)하고 경로를 붙여넣기로 넣은 다음 글을 보낸다", async () => {
    const { dir, calls, sender } = setup();
    await sender.send("w1:p1", "이거 봐 줘", [png, { ...png, mime: "image/jpeg" }]);
    expect(writes(calls).map((c) => c[0])).toEqual(["text", "text", "prompt"]);
    const pasted = writes(calls).slice(0, 2).map((c) => c[2] as string);
    for (const p of pasted) {
      expect(p.startsWith("\x1b[200~") && p.endsWith("\x1b[201~")).toBe(true);
      const f = p.slice(6, -6);
      expect(path.dirname(f)).toBe(dir);
      expect(readFileSync(f, "utf8")).toBe("PNGDATA");
      expect(statSync(f).mode & 0o777).toBe(0o600);
    }
    expect(pasted[1]!.endsWith(".jpg\x1b[201~")).toBe(true);
    expect(writes(calls)[2]).toEqual(["prompt", "w1:p1", " 이거 봐 줘"]);
  });

  it("사진만: 빈 글은 herdr 가 거절하므로 Enter 만 누른다. 아무것도 없으면 오류", async () => {
    const { calls, sender } = setup();
    await sender.send("w1:p1", "  ", [png]);
    expect(writes(calls).map((c) => c[0])).toEqual(["text", "keys"]);
    expect(writes(calls)[1]).toEqual(["keys", "w1:p1", ["Enter"]]);
    await expect(sender.send("w1:p1", "", [])).rejects.toThrow();
  });

  it("사진이 입력칸에 붙은 게 보일 때까지 기다렸다가 Enter(늦게 붙어도 사진이 남지 않게)", async () => {
    const { calls, sender } = setup(4);
    await sender.send("w1:p1", "", [png]);
    const enter = calls.findIndex((c) => c[0] === "keys");
    // Enter 바로 앞에 읽은 화면에는 사진이 붙어 있다
    expect(calls[enter - 1]).toEqual(["read", "", 1]);
    expect(calls.filter((c) => c[0] === "read" && c[2] === 0).length).toBeGreaterThanOrEqual(4);
  });

  it("화면 모양을 못 알아보면 잠깐 쉬고 보낸다", async () => {
    const { calls, sender } = setup(null);
    const t = Date.now();
    await sender.send("w1:p1", "봐 줘", [png]);
    expect(Date.now() - t).toBeGreaterThanOrEqual(15);
    expect(calls.map((c) => c[0])).toEqual(["text", "prompt"]);
  });

  it("입력칸 안의 [Image #N] 만 센다(위쪽 대화 기록의 것은 빼고)", () => {
    expect(attachedInInput(screen(""))).toBe(0);
    expect(attachedInInput(screen("[Image #6] [Image #7] 이거"))).toBe(2);
    expect(attachedInInput("가로줄 없는 화면")).toBeNull();
  });

  it("7일 지난 사진은 지운다", () => {
    const { dir, sender } = setup();
    const old = path.join(dir, "old.png");
    const fresh = path.join(dir, "fresh.png");
    writeFileSync(old, "x");
    writeFileSync(fresh, "x");
    const eightDaysAgo = (Date.now() - 8 * 24 * 3600_000) / 1000;
    utimesSync(old, eightDaysAgo, eightDaysAgo);
    sender.prune();
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it("effort·모델 고르는 창이 떠 있으면 아무것도 넣지 않고 까닭을 돌려준다(11-18 some-photo: 늦게 뜬 /effort 창에 글이 사라짐)", async () => {
    const calls: unknown[] = [];
    const slider = ["   Effort", "", "     Faster          Smarter", "     ────────▲─────────", "     low  medium  high  xhigh  max", "", "   ←/→ to adjust · Enter to confirm · s for this session only · Esc to cancel"].join("\n");
    const mk = (screen: string) =>
      new PromptSender(
        { prompt: async (...a) => void calls.push(a), sendText: async (...a) => void calls.push(a), sendKeys: async (...a) => void calls.push(a), readVisible: async () => screen },
        mkdtempSync(path.join(os.tmpdir(), "otto-guard-")),
      );
    await expect(mk(slider).send("w1:p1", "계속해", [])).rejects.toThrow(/effort 고르는 창이 열려 있어 보내지 않았습니다/);
    await expect(mk("   Select model\n   Switch between Claude models.\n ❯ 1. Default").send("w1:p1", "계속해", [png])).rejects.toThrow(/모델 고르는 창/);
    expect(calls).toEqual([]);
    // 창이 닫힌 뒤 남은 결과 줄은 막지 않는다
    expect(pickerOpen("❯ /effort\n  ⎿  Set effort level to high (this session only)\n\n────────\n❯ \n────────")).toBeNull();
  });
  it("붙여넣기 감싸기", () => {
    expect(bracketedPaste("/a b.png")).toBe("\x1b[200~/a b.png\x1b[201~");
  });
});

describe("PDF 첨부", () => {
  const pdfBytes = Buffer.from("%PDF-1.7\n설계 내용\n%%EOF");
  const pdf = (name: string) => ({ mime: "application/pdf" as const, name, data: pdfBytes.toString("base64") });
  const attachPaths = (text: string) => text.split("\n").filter((l) => l.startsWith(ATTACH_LABEL)).map((l) => l.slice(ATTACH_LABEL.length + 1));

  it("안전한 이름: 경로 구분자·..·제어 문자 제거, 앞뒤 공백·점 제거, 빈 이름은 document, 한글은 그대로, .pdf 보장", () => {
    expect(safePdfName("../x.pdf")).toBe("x.pdf");
    expect(safePdfName("../../etc/passwd")).toBe("etcpasswd.pdf");
    expect(safePdfName("a/b.pdf")).toBe("ab.pdf");
    expect(safePdfName("a\\b.pdf")).toBe("ab.pdf");
    expect(safePdfName("줄\n바꿈\t\u0000\u001b[31m.pdf")).toBe("줄바꿈[31m.pdf");
    expect(safePdfName("abc\u202Efdp.exe")).toBe("abcfdp.exe.pdf");
    expect(safePdfName("")).toBe("document.pdf");
    expect(safePdfName("  ..  ")).toBe("document.pdf");
    expect(safePdfName(".pdf")).toBe("document.pdf");
    expect(safePdfName("/")).toBe("document.pdf");
    expect(safePdfName("  .숨김 설계서.PDF . ")).toBe("숨김 설계서.pdf");
    expect(safePdfName("모모 상세 설계서 v2.pdf")).toBe("모모 상세 설계서 v2.pdf");
    expect(safePdfName("보고서")).toBe("보고서.pdf");
    expect(safePdfName("a...b.pdf")).toBe("a.b.pdf");
    expect(safePdfName("가".repeat(300) + ".pdf").length).toBeLessThanOrEqual(100);
    expect(Buffer.byteLength(safePdfName("가".repeat(300) + ".pdf"))).toBeLessThanOrEqual(200);
    expect(safePdfName("a".repeat(300) + ".pdf")).toBe("a".repeat(96) + ".pdf");
    for (const n of ["../x.pdf", "a/b.pdf", "..", "\u0000"]) {
      const s = safePdfName(n);
      expect(s).not.toMatch(/[/\\]|\.\.|[\u0000-\u001f]/);
      expect(s.endsWith(".pdf")).toBe(true);
    }
  });

  it("보낼 글 끝에 첨부 줄(파일마다 한 줄), 글이 없으면 첨부 줄만", () => {
    expect(withAttachments("설계대로 해 줘", [])).toBe("설계대로 해 줘");
    expect(withAttachments("설계대로 해 줘\n", ["/u/a.pdf", "/u/b.pdf"])).toBe("설계대로 해 줘\n\n첨부 파일: /u/a.pdf\n첨부 파일: /u/b.pdf");
    expect(withAttachments("  ", ["/u/a.pdf"])).toBe("첨부 파일: /u/a.pdf");
  });

  it("files/<uuid>/<원래 이름>.pdf 에 0600 으로 저장(폴더 0700)하고, 보낼 글 끝에 절대 경로 줄을 붙인다", async () => {
    const { dir, calls, sender } = setup();
    await sender.send("w1:p1", "이 설계대로 구현해 줘", [], [pdf("상세 설계서.pdf"), pdf("../부록.pdf")]);
    expect(writes(calls).map((c) => c[0])).toEqual(["prompt"]);
    const text = writes(calls)[0]![2] as string;
    expect(text.startsWith("이 설계대로 구현해 줘\n\n")).toBe(true);
    const paths = attachPaths(text);
    expect(paths).toHaveLength(2);
    expect(text.split("\n").at(-1)).toBe(`${ATTACH_LABEL} ${paths[1]}`);
    expect(paths.map((p) => path.basename(p))).toEqual(["상세 설계서.pdf", "부록.pdf"]);
    for (const p of paths) {
      expect(path.isAbsolute(p)).toBe(true);
      expect(path.dirname(path.dirname(p))).toBe(path.join(dir, "files"));
      expect(path.basename(path.dirname(p))).toMatch(/^[0-9a-f-]{36}$/);
      expect(readFileSync(p)).toEqual(pdfBytes);
      expect(statSync(p).mode & 0o777).toBe(0o600);
      expect(statSync(path.dirname(p)).mode & 0o777).toBe(0o700);
    }
    expect(statSync(path.join(dir, "files")).mode & 0o777).toBe(0o700);
    // 같은 이름도 uuid 폴더가 달라 겹치지 않는다
    expect(new Set(paths.map((p) => path.dirname(p))).size).toBe(2);
  });

  it("PDF 만 보낼 때: 보낼 글은 첨부 줄만(Enter 만 누르지 않는다)", async () => {
    const { calls, sender } = setup();
    await sender.send("w1:p1", "  ", [], [pdf("a.pdf")]);
    expect(writes(calls).map((c) => c[0])).toEqual(["prompt"]);
    const text = writes(calls)[0]![2] as string;
    expect(text).toMatch(new RegExp(`^${ATTACH_LABEL.replace(/[()]/g, "\\$&")} /.+/a\\.pdf$`));
  });

  it("사진과 PDF 를 같이: 사진은 붙여넣고, 글 + 첨부 줄은 그 뒤에", async () => {
    const { calls, sender } = setup();
    await sender.send("w1:p1", "봐 줘", [png], [pdf("a.pdf")]);
    expect(writes(calls).map((c) => c[0])).toEqual(["text", "prompt"]);
    const text = writes(calls)[1]![2] as string;
    expect(text.startsWith(" 봐 줘\n\n첨부 파일: ")).toBe(true);
  });

  it("PDF 는 30일 지나면 폴더째 지우고, 사진 7일 지우기는 그대로(files 폴더는 건드리지 않음)", async () => {
    const { dir, sender } = setup();
    await sender.send("w1:p1", "x", [], [pdf("old.pdf"), pdf("new.pdf")]);
    const [oldDir, newDir] = readdirSync(path.join(dir, "files")).map((n) => path.join(dir, "files", n));
    const daysAgo = (d: number) => (Date.now() - d * 24 * 3600_000) / 1000;
    utimesSync(oldDir!, daysAgo(31), daysAgo(31));
    utimesSync(newDir!, daysAgo(29), daysAgo(29));
    // files 폴더 자체가 7일 넘게 묵어도 사진 지우기에 걸리지 않는다
    utimesSync(path.join(dir, "files"), daysAgo(10), daysAgo(10));
    const oldPng = path.join(dir, "old.png");
    writeFileSync(oldPng, "x");
    utimesSync(oldPng, daysAgo(8), daysAgo(8));
    sender.prune();
    expect(existsSync(oldDir!)).toBe(false);
    expect(existsSync(newDir!)).toBe(true);
    expect(readdirSync(newDir!)).toHaveLength(1);
    expect(existsSync(oldPng)).toBe(false);
    expect(existsSync(path.join(dir, "files"))).toBe(true);
  });

  it("uploads 에 files 폴더가 없어도 지우기는 조용히 넘어간다", () => {
    const { dir, sender } = setup();
    mkdirSync(path.join(dir, "x"), { recursive: true });
    expect(() => sender.prune()).not.toThrow();
  });
});

describe("답을 기다리는 창(O-104)", () => {
  it("번호로 고르는 창만 알아보고 보통 입력칸은 아니다", () => {
    expect(dialogOpen(" Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n tab to amend · esc to cancel\n──────── demo ─\n\n")).toBe(true);
    expect(dialogOpen("❯ 1. 첫째를 고쳐 줘\n\n⏺ 고쳤습니다\n────────\n❯ \n────────\n  auto mode on · esc to interrupt")).toBe(false);
    expect(dialogOpen("")).toBe(false);
  });
});

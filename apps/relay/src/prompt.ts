// 세션에 글·사진 보내기 (2026-10-18 실측).
//  - 사진: 파일로 저장한 뒤 그 경로를 "붙여넣기"(bracketed paste)로 입력칸에 넣으면 Claude Code 가 [Image #N] 으로 첨부한다.
//    경로를 그냥 글자로 보내면 첨부되지 않는다. 여러 장을 연달아 붙여도, 바로 뒤에 글을 보내도 된다.
//  - 글: herdr agent.prompt(입력칸에 넣고 Enter). 빈 글은 herdr 가 거절하므로 사진만 보낼 때는 Enter 만 누른다.
//  - 붙여넣은 사진을 Claude Code 가 첨부하기 전에 Enter 가 가면 사진이 입력칸에 남은 채 보내지지 않는다(아이폰 사진 600KB 에서 겪음)
//    → 입력칸에 [Image #N] 이 붙은 게 화면에 보일 때까지 기다렸다가 보낸다.
//  - Claude Code 가 사진 내용을 기록에 담으므로 저장한 파일은 며칠 뒤 지운다.
//  - 첨부 파일(2026-10-21 PDF → 같은 날 S2a 에서 아무 파일): 붙여넣지 않는다(Claude Code 가 파일 경로 붙여넣기를 어떻게 다루는지 확인 안 됨).
//    uploads/files/<uuid>/<안전한 이름>.<원래 확장자> 로 저장하고 보낼 글 끝에 `첨부 파일: <절대 경로>` 줄을 붙인다 — Claude Code 가 Read 로 읽는다.
//    PDF(형식 이름이나 확장자가 pdf)는 내용이 %PDF- 로 시작해야 한다(core 도 먼저 본다). 다시 읽을 수 있게 30일 둔다.
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEffortSlider, isModelPicker, isPdfData, isPdfFile, type PromptFile, type PromptImage } from "@otto/shared";
import { t as tr } from "./i18n.ts";

const EXT: Record<PromptImage["mime"], string> = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" };
const KEEP_MS = 7 * 24 * 3600_000;
/** PDF 는 uploads 아래 이 폴더에, 30일 둔다 */
export const FILES_DIR = "files";
const FILE_KEEP_MS = 30 * 24 * 3600_000;
/** 안전한 이름의 길이 한도(확장자 포함 글자 수, 그리고 파일 시스템 한도 255바이트보다 넉넉히 작은 바이트 수) */
const NAME_MAX_CHARS = 100;
const NAME_MAX_BYTES = 200;
/** 보낼 글 끝의 첨부 줄 머리. PDF 도 같은 꼴(예전 relay 는 `첨부 파일(PDF):`) */
export const ATTACH_LABEL = "첨부 파일:"; // i18n-ignore — Claude Code(모델)에게 보내는 글이고 웹 작성기·대화가 이 낱말로 첨부 줄을 가른다
/** 살리는 확장자 모양: 영문·숫자 1~16자 */
const EXT_RE = /\.([A-Za-z0-9]{1,16})$/;

/**
 * 웹이 준 원래 파일 이름을 파일 시스템에 안전한 이름으로: 경로 구분자(/ \)·제어 문자 제거, 점 두 개 이상은 하나로(.. 없음),
 * 앞뒤 공백·점 제거, 비면 document(PDF)·file, 길이 제한. 원래 확장자(영문·숫자 1~16자)는 살리고, PDF 는 .pdf 를 보장한다. 한글 등은 그대로 둔다.
 */
export function safeFileName(name: string, pdf = false): string {
  let s = name.normalize("NFC");
  s = s.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").replace(/[/\\]/g, "");
  s = s.replace(/\.{2,}/g, ".");
  const trim = (x: string) => x.replace(/^[\s.]+|[\s.]+$/gu, "");
  const bare = s.replace(/[\s.]+$/u, "");
  let stem = bare;
  let ext: string | undefined;
  if (pdf) {
    stem = bare.replace(/\.pdf$/i, "");
    ext = "pdf";
  } else {
    const m = bare.match(EXT_RE);
    // 확장자만 있는 이름(.env 같은)은 확장자로 보지 않는다
    if (m && trim(bare.slice(0, m.index)) !== "") {
      stem = bare.slice(0, m.index);
      ext = m[1];
    }
  }
  let base = trim(stem);
  const tail = ext ? `.${ext}` : "";
  const enc = new TextEncoder();
  const room = { chars: NAME_MAX_CHARS - tail.length, bytes: NAME_MAX_BYTES - enc.encode(tail).length };
  const chars = Array.from(base);
  if (chars.length > room.chars || enc.encode(base).length > room.bytes) {
    let out = "";
    for (const ch of chars.slice(0, room.chars)) {
      if (enc.encode(out + ch).length > room.bytes) break;
      out += ch;
    }
    base = trim(out);
  }
  return `${base || (pdf ? "document" : "file")}${tail}`;
}

/** PDF 이름(확장자 .pdf 보장) */
export const safePdfName = (name: string) => safeFileName(name, true);

/** 보낼 글 끝에 첨부 파일 경로 줄을 붙인다(파일마다 한 줄). 글이 없으면 첨부 줄만. */
export function withAttachments(text: string, paths: string[]): string {
  if (!paths.length) return text;
  const lines = paths.map((p) => `${ATTACH_LABEL} ${p}`).join("\n");
  return text.trim() ? `${text.trimEnd()}\n\n${lines}` : lines;
}

export interface PaneInput {
  prompt(pane: string, text: string): Promise<void>;
  sendText(pane: string, text: string): Promise<void>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
  readVisible(pane: string): Promise<string>;
}

/**
 * 입력칸 대신 고르는 창(effort 슬라이더·모델 선택)이 떠 있으면 그 까닭, 아니면 null. 화면 아래 30줄만 본다(창은 입력칸 자리에 뜬다).
 * 창이 열린 채 글을 넣으면 글자는 창이 먹고 Enter 는 창에서 고른 것을 기본값으로 저장한다 —
 * 2026-11-18 some-photo: 늦게 뜬 /effort 창에 사용자 글이 들어가 사라지고 「saved as your default」 만 남았다.
 */
export function pickerOpen(screen: string): string | null {
  const tail = screen.split("\n").slice(-30).join("\n");
  if (isEffortSlider(tail)) return tr("relay.promptEffortOpen");
  if (isModelPicker(tail)) return tr("relay.promptModelOpen");
  return null;
}

/** 화면 아래에 번호로 고르는 창(권한·질문)이 떠 있나. herdr 의 blocked 를 거드는 확인 — 보통 입력칸의 ❯ 뒤에는 번호가 없다 */
export const dialogOpen = (screen: string): boolean => {
  const tail = screen.trimEnd().split("\n").slice(-30).join("\n");
  return /^\s*❯\s*\d+\.\s/m.test(tail) && /\besc to cancel\b/i.test(tail);
};

export const bracketedPaste = (s: string) => `\x1b[200~${s}\x1b[201~`;

/**
 * Claude Code 화면에서 입력칸 안의 [Image #N] 개수. 입력칸은 맨 아래 두 가로줄(─) 사이다(2.1.302 화면).
 * 모양을 못 알아보면 null.
 */
export function attachedInInput(screen: string): number | null {
  const lines = screen.split("\n");
  const rules = lines.flatMap((l, i) => (/^\s*─{10,}/.test(l) ? [i] : []));
  if (rules.length < 2) return null;
  const box = lines.slice(rules.at(-2)! + 1, rules.at(-1)).join("\n");
  return box.match(/\[Image #\d+\]/g)?.length ?? 0;
}

export interface SendTiming {
  /** 사진이 붙기를 기다리는 최대 시간 */
  attachTimeoutMs: number;
  pollMs: number;
  /** 화면 모양을 못 알아볼 때 그냥 기다리는 시간 */
  fallbackMs: number;
}
const TIMING: SendTiming = { attachTimeoutMs: 5000, pollMs: 150, fallbackMs: 1200 };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class PromptSender {
  private readonly input: PaneInput;
  private readonly dir: string;
  private readonly timing: SendTiming;

  constructor(input: PaneInput, uploadsDir: string, timing: SendTiming = TIMING) {
    this.input = input;
    this.dir = uploadsDir;
    this.timing = timing;
  }

  async send(pane: string, text: string, images: PromptImage[], attached: PromptFile[] = [], now = Date.now()): Promise<void> {
    if (!text.trim() && images.length === 0 && attached.length === 0) throw new Error(tr("relay.promptEmpty"));
    // core 도 먼저 보지만, relay 에서도 PDF 라는 파일이 PDF 가 아니면 아무것도 저장하지 않고 거절한다
    const fake = attached.find((f) => isPdfFile(f) && !isPdfData(f.data));
    if (fake) throw new Error(tr("relay.promptNotPdf", { name: fake.name }));
    // 고르는 창이 떠 있으면 아무것도 넣지 않는다(화면을 못 읽으면 지금까지처럼 보낸다)
    const open = pickerOpen(await this.input.readVisible(pane).catch(() => ""));
    if (open) throw new Error(open);
    const pdfPaths = attached.map((f) => this.saveFile(f));
    const files = images.map((im) => this.save(im));
    this.prune(now);
    if (files.length) {
      const before = await this.attached(pane);
      for (const f of files) await this.input.sendText(pane, bracketedPaste(f));
      await this.waitAttached(pane, (before ?? 0) + files.length, before === null);
    }
    const body = withAttachments(text, pdfPaths);
    if (body.trim()) await this.input.prompt(pane, files.length ? ` ${body}` : body);
    else await this.input.sendKeys(pane, ["Enter"]);
  }

  private async attached(pane: string): Promise<number | null> {
    try {
      return attachedInInput(await this.input.readVisible(pane));
    } catch {
      return null;
    }
  }

  /** 입력칸에 사진이 want 개 붙을 때까지(최대 attachTimeoutMs). 화면을 못 알아보면 fallbackMs 만 쉰다. */
  private async waitAttached(pane: string, want: number, unknown: boolean): Promise<void> {
    if (unknown) return sleep(this.timing.fallbackMs);
    const until = Date.now() + this.timing.attachTimeoutMs;
    while (Date.now() < until) {
      const n = await this.attached(pane);
      if (n === null) return sleep(this.timing.fallbackMs);
      if (n >= want) return;
      await sleep(this.timing.pollMs);
    }
  }

  private save(im: PromptImage): string {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const f = path.join(this.dir, `${randomUUID()}.${EXT[im.mime]}`);
    writeFileSync(f, Buffer.from(im.data, "base64"), { mode: 0o600 });
    chmodSync(f, 0o600);
    return f;
  }

  /** 첨부 파일을 files/<uuid>/<안전한 이름> 으로 저장(폴더 0700·파일 0600)하고 절대 경로를 돌려준다 */
  private saveFile(f: PromptFile): string {
    const dir = path.resolve(this.dir, FILES_DIR, randomUUID());
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(path.dirname(dir), 0o700);
    chmodSync(dir, 0o700);
    const file = path.join(dir, safeFileName(f.name, isPdfFile(f)));
    writeFileSync(file, Buffer.from(f.data, "base64"), { mode: 0o600 });
    chmodSync(file, 0o600);
    return file;
  }

  /** 7일 지난 사진, 30일 지난 PDF(files/<uuid> 폴더째) 지우기 */
  prune(now = Date.now()): void {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return;
    }
    for (const n of names) {
      if (n === FILES_DIR) continue;
      const f = path.join(this.dir, n);
      try {
        if (now - statSync(f).mtimeMs > KEEP_MS) rmSync(f, { force: true });
      } catch {
        // 다른 곳에서 먼저 지웠으면 그만
      }
    }
    const filesDir = path.join(this.dir, FILES_DIR);
    let ids: string[];
    try {
      ids = readdirSync(filesDir);
    } catch {
      return;
    }
    for (const id of ids) {
      const d = path.join(filesDir, id);
      try {
        if (now - statSync(d).mtimeMs > FILE_KEEP_MS) rmSync(d, { recursive: true, force: true });
      } catch {
        // 다른 곳에서 먼저 지웠으면 그만
      }
    }
  }
}

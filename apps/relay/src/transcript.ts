// Claude Code 대화 기록 읽기. 기록은 ~/.claude/projects/<프로젝트>/<세션 ID>.jsonl 에 한 줄 = JSON 하나로 쌓인다
// (2.1.302 실측). 파일이 수십 MB 까지 커지므로 끝에서부터 필요한 만큼만 읽는다.
//
// 보여 주는 것: 사용자의 요청(글·사진), Claude 의 답(글), 도구 사용과 그 결과, 중단·요약 표시.
// 빼는 것: thinking(기록에는 서명만 남음), isMeta(스킬 본문·사진 출처 같은 부가 정보), isSidechain(서브에이전트 내부),
//          시스템이 넣은 차례(<system-reminder>·<task-notification>), 그 밖의 system·기록 관리용 줄.
import { existsSync, readdirSync } from "node:fs";
import { open } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { TranscriptItem, TranscriptPage } from "@otto/shared";
import { t as tr } from "./i18n.ts";

/** 도구 입력·결과는 길면 앞부분만(펼쳐 보는 용도). 요청과 답은 자르지 않는다. */
const TOOL_TEXT_MAX = 8000;
/** 한 쪽(응답 하나)에 담을 사진 data 의 합. 넘으면 자리만 보낸다(core 의 relay 메시지 한도 16MB 안쪽). */
const IMAGE_BUDGET = 4_000_000;
/** 한 쪽에 담을 글의 합 — 아주 긴 붙여넣기가 이어져도 메시지 한도를 넘지 않게 */
const TEXT_BUDGET = 6_000_000;
const CHUNK = 256 * 1024;

type Json = Record<string, unknown>;
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

function clip(s: string, n: number): { text: string; truncated?: number } {
  return s.length > n ? { text: s.slice(0, n), truncated: s.length } : { text: s };
}

const SYSTEM_TURN = /^\s*<(system-reminder|task-notification|local-command-caveat)>/;
const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]$/;

/** 슬래시 명령은 <command-name>/x</command-name><command-args>y</command-args> 로 남는다 → "/x y" */
function commandText(s: string): string | null {
  const name = s.match(/<command-name>([^<]*)<\/command-name>/)?.[1];
  if (!name) return null;
  const args = s.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1]?.trim();
  return args ? `${name.trim()} ${args}` : name.trim();
}

/**
 * 여러 줄 글이 붙여넣기로 들어오면(웹에서 보낸 요청도 herdr 가 붙여넣는다) Claude Code 가 그 글을
 * `<pasted_content id="37e5">\n…\n</pasted_content id="37e5">\n` 로 감싸 모델에 보내고 기록에도 그대로 남긴다
 * (2.1.296~2.1.305 실측 — 닫는 태그에도 같은 id, 글 전체가 붙여넣기면 앞에 빈 줄 둘). 화면에는 내용만.
 * 내용 속에 다른 id 의 태그 글이 있어도 같은 id 로 닫는 데까지가 한 덩어리. 감싸개가 없는 글은 손대지 않는다.
 */
export function unwrapPasted(s: string): string {
  const out = s.replace(/<pasted_content id="([^"]*)">\n?([\s\S]*?)\n?<\/pasted_content id="\1">\n?/g, "$2");
  return out === s ? s : out.replace(/^\n+|\n+$/g, "");
}

function shortPath(p: string): string {
  return p.replace(/^\/(Users|home)\/[^/]+/, "~");
}

export function toolSummary(name: string, input: Json): string {
  const s = (k: string) => str(input[k]);
  let out: string | undefined;
  switch (name) {
    case "Bash":
      out = s("description") ? `${s("description")} — ${s("command")}` : s("command");
      break;
    case "Read":
    case "Write":
    case "Edit":
    case "NotebookEdit":
      out = s("file_path") ?? s("notebook_path");
      out = out && shortPath(out);
      break;
    case "Grep":
      out = [s("pattern"), s("path") && shortPath(s("path")!)].filter(Boolean).join("  ");
      break;
    case "Glob":
      out = s("pattern");
      break;
    case "WebFetch":
      out = s("url");
      break;
    case "WebSearch":
      out = s("query");
      break;
    case "Agent":
    case "Task":
      out = s("description");
      break;
    case "AskUserQuestion": {
      const qs = Array.isArray(input.questions) ? (input.questions as Json[]) : [];
      out = str(qs[0]?.question);
      if (out && qs.length > 1) out += tr("relay.transcriptMoreQuestions", { count: qs.length - 1 });
      break;
    }
    default:
      out = Object.values(input).find((v): v is string => typeof v === "string");
  }
  return (out ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
}

function toolInput(name: string, input: Json): string {
  if (name === "Bash" && typeof input.command === "string") return clip(input.command, TOOL_TEXT_MAX).text;
  // 질문은 웹이 선택지를 그려야 해서 자르지 않는다(질문 4개·보기 4개라 길어야 수십 KB)
  if (name === "AskUserQuestion") return JSON.stringify(input);
  return clip(JSON.stringify(input, null, 2), TOOL_TEXT_MAX).text;
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((c: Json) => (c?.type === "text" ? String(c.text ?? "") : c?.type === "image" ? tr("relay.transcriptPhoto") : ""))
    .filter(Boolean)
    .join("\n");
}

/** 기록 한 줄(JSON) → 보여 줄 칸들 */
/** AskUserQuestion 결과 줄의 toolUseResult.answers(질문 글 → 답). 2.1.302 실측 모양. */
function answersOf(r: unknown): Record<string, string> | undefined {
  const a = (r as Json | undefined)?.answers;
  if (!a || typeof a !== "object" || Array.isArray(a)) return undefined;
  const out: Record<string, string> = {};
  for (const [q, v] of Object.entries(a as Json)) {
    if (typeof v === "string") out[q] = v;
    else if (Array.isArray(v)) out[q] = v.filter((x) => typeof x === "string").join(", ");
  }
  return Object.keys(out).length ? out : undefined;
}

export function parseEntry(o: Json): TranscriptItem[] {
  if (!o || o.isSidechain || o.isMeta) return [];
  const uuid = str(o.uuid) ?? "";
  const at = str(o.timestamp) ?? "";
  const id = (i: number) => `${uuid}:${i}`;

  if (o.type === "system") {
    return o.subtype === "compact_boundary" ? [{ kind: "notice", id: id(0), at, text: tr("relay.transcriptCompacted") }] : [];
  }
  // 작업 중에 보낸 요청은 일반 user 줄 없이 queued_command 로만 남는다(실측). 시스템이 넣은 것은 origin 이 human 이 아님.
  if (o.type === "attachment") {
    const a = (o.attachment ?? {}) as Json;
    const origin = (a.origin ?? {}) as Json;
    if (a.type !== "queued_command" || origin.kind !== "human" || typeof a.prompt !== "string" || SYSTEM_TURN.test(a.prompt)) return [];
    return [{ kind: "user", id: id(0), at, text: unwrapPasted(a.prompt), images: [] }];
  }
  const msg = o.message as Json | undefined;
  if (!msg) return [];

  if (o.type === "user") {
    if (o.isCompactSummary) return [];
    const blocks: Json[] = typeof msg.content === "string" ? [{ type: "text", text: msg.content }] : Array.isArray(msg.content) ? (msg.content as Json[]) : [];
    const out: TranscriptItem[] = [];
    const texts: string[] = [];
    const images: { mime: string; data?: string | undefined }[] = [];
    blocks.forEach((b, i) => {
      if (b?.type === "tool_result") {
        const r = clip(resultText(b.content), TOOL_TEXT_MAX);
        const answers = answersOf(o.toolUseResult);
        out.push({
          kind: "result",
          id: id(i),
          at,
          toolUseId: String(b.tool_use_id ?? ""),
          text: r.text,
          isError: b.is_error === true,
          ...(r.truncated ? { truncated: r.truncated } : {}),
          ...(answers ? { answers } : {}),
        });
      } else if (b?.type === "image") {
        const src = (b.source ?? {}) as Json;
        images.push({ mime: str(src.media_type) ?? "image/png", ...(src.type === "base64" && str(src.data) ? { data: str(src.data) } : {}) });
      } else if (b?.type === "text" && typeof b.text === "string") {
        texts.push(b.text);
      }
    });
    const text = texts.join("\n").trim();
    if (text && SYSTEM_TURN.test(text)) return out;
    if (INTERRUPTED.test(text)) return [...out, { kind: "notice", id: id(99), at, text: tr("relay.transcriptInterrupted") }];
    const local = text.match(/^<local-command-stdout>([\s\S]*)<\/local-command-stdout>$/);
    if (local) {
      const body = local[1]!.trim();
      return body ? [...out, { kind: "notice", id: id(99), at, text: clip(body, 2000).text }] : out;
    }
    if (text || images.length) out.push({ kind: "user", id: id(98), at, text: commandText(text) ?? unwrapPasted(text), images });
    return out;
  }

  if (o.type === "assistant") {
    const blocks = Array.isArray(msg.content) ? (msg.content as Json[]) : [];
    const out: TranscriptItem[] = [];
    blocks.forEach((b, i) => {
      if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) {
        out.push({ kind: "assistant", id: id(i), at, text: b.text });
      } else if (b?.type === "tool_use") {
        const name = String(b.name ?? tr("relay.transcriptTool"));
        const input = (b.input && typeof b.input === "object" ? b.input : {}) as Json;
        out.push({ kind: "tool", id: id(i), at, toolUseId: String(b.id ?? ""), name, summary: toolSummary(name, input), input: toolInput(name, input) });
      }
    });
    return out;
  }
  return [];
}

/** 한 쪽의 크기를 제한하며 칸을 모은다. 사진 예산을 넘으면 data 를 빼고 자리만 남긴다. */
class Budget {
  private images = 0;
  private text = 0;
  fit(items: TranscriptItem[]): TranscriptItem[] {
    return items.map((it) => {
      if (it.kind !== "user" || it.images.length === 0) {
        this.text += JSON.stringify(it).length;
        return it;
      }
      const images = it.images.map((im) => {
        if (!im.data) return im;
        if (this.images + im.data.length > IMAGE_BUDGET) return { mime: im.mime };
        this.images += im.data.length;
        return im;
      });
      this.text += it.text.length;
      return { ...it, images };
    });
  }
  get full(): boolean {
    return this.text > TEXT_BUDGET;
  }
}

function parseLine(buf: Buffer): TranscriptItem[] | null {
  try {
    return parseEntry(JSON.parse(buf.toString("utf8")) as Json);
  } catch {
    return null;
  }
}

/**
 * 기록 파일의 한 쪽을 읽는다.
 *  - after: 그 위치부터 끝까지(작업 중 새로 붙은 것). 끝의 덜 쓰인 줄은 빼고, end 는 그 줄 앞.
 *  - before(없으면 파일 끝): 그 앞에서 거꾸로 limit 칸이 찰 때까지.
 */
export async function readTranscript(file: string, opts: { before?: number; after?: number; limit: number }): Promise<TranscriptPage> {
  const fh = await open(file, "r");
  try {
    const size = (await fh.stat()).size;
    const read = async (from: number, len: number) => {
      const b = Buffer.alloc(len);
      const { bytesRead } = await fh.read(b, 0, len, from);
      return b.subarray(0, bytesRead);
    };

    if (opts.after !== undefined) {
      const from = Math.min(opts.after, size);
      // 한 번에 8MB 까지만 — 나머지는 다음 after 로 이어 읽는다
      const buf = await read(from, Math.min(size - from, 8 * 1024 * 1024));
      const budget = new Budget();
      const items: TranscriptItem[] = [];
      let lineStart = 0;
      let end = from;
      for (let j = 0; j < buf.length; j++) {
        if (buf[j] !== 0x0a) continue;
        if (budget.full) break;
        const parsed = parseLine(buf.subarray(lineStart, j));
        if (parsed) items.push(...budget.fit(parsed));
        lineStart = j + 1;
        end = from + lineStart;
      }
      return { items, start: from, end };
    }

    // 파일 끝이 줄바꿈으로 끝나지 않으면 마지막 줄은 아직 쓰는 중 → 빼고, 다음 after 에서 다시 읽는다
    let end = Math.min(opts.before ?? size, size);
    if (opts.before === undefined && end > 0) {
      const last = await read(end - 1, 1);
      if (last[0] !== 0x0a) {
        let p = end - 1;
        while (p > 0) {
          const from = Math.max(0, p - CHUNK);
          const b = await read(from, p - from);
          const k = b.lastIndexOf(0x0a);
          if (k >= 0) {
            p = from + k + 1;
            break;
          }
          p = from;
        }
        end = p;
      }
    }

    const budget = new Budget();
    const groups: TranscriptItem[][] = [];
    let count = 0;
    let start = end;
    let cursor = end;
    let carry = Buffer.alloc(0);
    outer: while (cursor > 0) {
      const from = Math.max(0, cursor - CHUNK);
      const buf = Buffer.concat([await read(from, cursor - from), carry]);
      let lineEnd = buf.length;
      for (let j = buf.length - 1; j >= -1; j--) {
        if (j >= 0 && buf[j] !== 0x0a) continue;
        if (j < 0 && from > 0) break; // 줄의 앞부분이 이전 덩어리에 있다
        const lineStart = j + 1;
        if (lineStart < lineEnd) {
          const parsed = parseLine(buf.subarray(lineStart, lineEnd));
          if (parsed && parsed.length) {
            groups.push(budget.fit(parsed));
            count += parsed.length;
          }
          start = from + lineStart;
          if (count >= opts.limit || budget.full) break outer;
        } else start = from + lineStart;
        lineEnd = j;
      }
      carry = buf.subarray(0, Math.max(0, lineEnd));
      cursor = from;
      if (from === 0) break;
    }
    return { items: groups.reverse().flat(), start, end };
  } finally {
    await fh.close();
  }
}

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 세션 ID → 기록 파일. 프로젝트 폴더 이름은 cwd 를 바꾼 것이라 직접 찾는다. */
export class TranscriptFinder {
  private readonly root: string;
  private readonly cache = new Map<string, string>();

  constructor(root = path.join(os.homedir(), ".claude/projects")) {
    this.root = root;
  }

  find(sessionId: string): string | null {
    if (!SESSION_ID_RE.test(sessionId)) return null;
    const hit = this.cache.get(sessionId);
    if (hit && existsSync(hit)) return hit;
    let dirs: string[];
    try {
      dirs = readdirSync(this.root);
    } catch {
      return null;
    }
    for (const d of dirs) {
      const f = path.join(this.root, d, `${sessionId}.jsonl`);
      if (existsSync(f)) {
        this.cache.set(sessionId, f);
        return f;
      }
    }
    return null;
  }
}

const NAME_MARK = '"type":"custom-title"';

/**
 * 세션 이름(Claude Code 의 /rename 으로 붙인 이름). 기록에 {"type":"custom-title","customTitle":…} 줄로 쌓이고
 * 마지막 줄이 지금 이름이다(2.1.302 실측). 파일마다 읽은 자리를 기억해 다음에는 새로 붙은 줄만 읽는다.
 */
export class SessionNames {
  private readonly seen = new Map<string, { offset: number; name: string | undefined }>();
  private readonly busy = new Map<string, Promise<string | undefined>>();

  /** 지금까지 읽어 둔 이름(파일을 읽지 않는다) */
  cached(file: string): string | undefined {
    return this.seen.get(file)?.name;
  }

  /** 새로 붙은 줄까지 읽어 이름을 돌려준다. 같은 파일을 동시에 두 번 읽지 않는다. */
  refresh(file: string): Promise<string | undefined> {
    const running = this.busy.get(file);
    if (running) return running;
    const p = this.scan(file).finally(() => this.busy.delete(file));
    this.busy.set(file, p);
    return p;
  }

  private async scan(file: string): Promise<string | undefined> {
    const prev = this.seen.get(file) ?? { offset: 0, name: undefined };
    const fh = await open(file, "r");
    try {
      const size = (await fh.stat()).size;
      // 파일이 줄었다(다시 쓰였다) → 처음부터
      let offset = size < prev.offset ? 0 : prev.offset;
      let name = size < prev.offset ? undefined : prev.name;
      const buf = Buffer.alloc(4 * 1024 * 1024);
      // 끝맺은 줄(\n)까지만 읽은 것으로 친다 — 끝줄은 아직 쓰는 중일 수 있고, 덩어리 경계에서 글자가 갈리지 않게.
      while (offset < size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - offset), offset);
        if (bytesRead === 0) break;
        const cut = buf.lastIndexOf(0x0a, bytesRead - 1);
        if (cut < 0) {
          if (bytesRead < buf.length) break; // 끝맺지 않은 끝줄
          offset += bytesRead; // 4MB 넘는 한 줄(사진 등) — 이름 줄일 리 없으니 건너뛴다
          continue;
        }
        const text = buf.toString("utf8", 0, cut + 1);
        offset += cut + 1;
        if (!text.includes(NAME_MARK)) continue;
        for (const line of text.split("\n")) {
          if (!line.includes(NAME_MARK)) continue;
          try {
            const t = str((JSON.parse(line) as Json).customTitle)?.trim();
            if (t !== undefined) name = t || undefined;
          } catch {
            // 깨진 줄은 건너뛴다
          }
        }
      }
      this.seen.set(file, { offset, name });
      return name;
    } finally {
      await fh.close();
    }
  }
}

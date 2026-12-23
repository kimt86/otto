// 미리 보기 가짜 relay(D2-6): 가짜 데이터 폴더에 demo-relay.json 이 있으면 그 호스트를 「연결됨」으로 붙이고
// 대화 기록·파일 탭(files 명령 — 목록·찾기·읽기·원본·HTML 글자 편집)·상태 문서·승인 하나를 그 파일에서 답한다. 소켓 없이 core 안에서 답한다(RelayHub.attachLocal).
// 파일은 scripts/preview/build.ts 가 가짜 데이터와 함께 만든다. 운영 데이터 폴더에는 이 파일이 없어 아무 일도 안 한다.
// 보낸 말은 기록 끝에 내 말 + 「미리 보기라 세션이 실제로 돌지는 않아요」 답으로 붙는다(새로 고치면 처음으로).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AcpPerm, AcpSessionInfo } from "@otto/shared";
import { CAP_COMMANDS, CAP_DOCS, CAP_FILES, CAP_FILES_TAB, CAP_MEMO, CAP_STATUS_DOC, baseName, fileKindOf, isSecretFile, type CoreToRelay, type DocItem, type FileEntry, type FilesOp, type PermRequest, type TranscriptItem } from "@otto/shared";
import { applySourceEdits } from "@otto/shared/html-text";
import { t } from "../i18n.ts";
import type { Reply } from "./hub.ts";

export const DEMO_RELAY_FILE = "demo-relay.json";

export interface DemoPerm {
  reqId: string;
  sessionId: string;
  cwd: string;
  toolName: string;
  toolInput: Record<string, unknown>;
}

export interface DemoRelayFixture {
  host: string;
  /** 세션 ID → 대화 기록 */
  transcripts: Record<string, TranscriptItem[]>;
  /** 저장소 폴더 → 파일 글(경로 → 글). items 는 옛 모양 호환으로만 남는다(읽지 않음) */
  docs: Record<string, { items?: DocItem[]; texts: Record<string, string> }>;
  /** 저장소 폴더 → CURRENT.md 글 */
  statusDocs?: Record<string, string>;
  perms?: DemoPerm[];
  /** 저장소 폴더 → 메모 이름 → 글(J1-3 — 메모 탭 미리 보기). 고친 글은 이 프로세스 안에서만 남는다 */
  memos?: Record<string, Record<string, string>>;
  /** 저장소 폴더 → 폴더 경로("" 는 뿌리) → 항목(「모든 파일」 미리 보기) */
  dirs?: Record<string, Record<string, { name: string; dir: boolean; size: number }[]>>;
  /**
   * 저장소 폴더 → 경로 → 덧붙일 글: 그 파일(HTML)을 처음 저장하려 할 때 「세션이 그사이 고친 것」처럼 디스크 글 끝에 이것을 붙이고 changed 로 답한다
   * (고치기 → 저장 → 「디스크가 바뀜」 → 다시 불러오기 흐름을 미리 보기에서 보이게). 두 번째 저장부터는 그대로 받는다
   */
  liveEdits?: Record<string, Record<string, string>>;
  /** ACP 세션(O-58 — Antigravity 등): 세션 값·대화 칸·기다리는 승인. core 가 relay 의 acp.sessions·acp.items 를 받은 것처럼 넣는다 */
  acp?: { sessions: AcpSessionInfo[]; items: Record<string, TranscriptItem[]>; perms: AcpPerm[] };
}

/** 미리 보기에서 할 수 없는 일의 답 */
export const demoCannot = () => t("coreWork.ccDemoCannot");

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** cwd 가 그 폴더이거나 그 아래면 */
function under(cwd: string, root: string): boolean {
  return cwd === root || cwd.startsWith(`${root}/`);
}

export function readDemoFixture(dataDir: string): DemoRelayFixture | null {
  const p = path.join(dataDir, DEMO_RELAY_FILE);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8")) as DemoRelayFixture;
}

/** 가짜 relay 가 아는 기능(live·터미널·모델 바꾸기는 모른다 — 화면이 그 칸을 감춘다). 파일 고치기는 이 프로세스 안에서만 남는다 */
export const DEMO_CAPS = [CAP_STATUS_DOC, CAP_DOCS, CAP_FILES, CAP_FILES_TAB, CAP_MEMO, CAP_COMMANDS];

/** 요청 하나에 답하는 함수. 대화 기록은 이 함수 안에서 늘어난다(보낸 말) */
export function demoAnswer(f: DemoRelayFixture, now: () => number = Date.now): (m: CoreToRelay) => Reply {
  const logs = new Map<string, TranscriptItem[]>(Object.entries(f.transcripts).map(([k, v]) => [k, [...v]]));
  // 문서 글은 고칠 수 있게 복사해 둔다(저장한 때는 그 시각)
  const docs = Object.entries(f.docs).map(([root, d]) => ({
    root,
    files: new Map(Object.entries(d.texts).map(([k, t]) => [k, { text: t, mtime: new Date(now() - 3600_000).toISOString() }])),
    live: new Map(Object.entries(f.liveEdits?.[root] ?? {})),
  }));
  const docsOf = (cwd: string) => docs.find((d) => under(cwd, d.root));
  const memos = new Map<string, Map<string, { text: string; mtime: string }>>(
    Object.entries(f.memos ?? {}).map(([root, m]) => [root, new Map(Object.entries(m).map(([k, v]) => [k, { text: v, mtime: new Date(now() - 2 * 3600_000).toISOString() }]))]),
  );
  const memosOf = (cwd: string) => [...memos].find(([root]) => under(cwd, root))?.[1];
  const dirsOf = (cwd: string) => Object.entries(f.dirs ?? {}).find(([root]) => under(cwd, root))?.[1];
  const statusOf = (cwd: string) => Object.entries(f.statusDocs ?? {}).find(([root]) => under(cwd, root));
  let n = 0;
  return (m) => {
    switch (m.t) {
      case "transcript": {
        const items = logs.get(m.sessionId) ?? [];
        const end = items.length;
        if (m.after !== undefined) return { ok: true, page: { items: items.slice(m.after), start: Math.min(m.after, end), end } };
        if (m.before !== undefined) {
          const start = Math.max(0, m.before - m.limit);
          return { ok: true, page: { items: items.slice(start, m.before), start, end: m.before } };
        }
        const start = Math.max(0, end - m.limit);
        return { ok: true, page: { items: items.slice(start), start, end } };
      }
      case "files":
        return demoFiles(docsOf(m.cwd), m.op, now);
      case "docs.read": {
        const cur = docsOf(m.cwd)?.files.get(m.path);
        if (!cur) return { ok: true, status: "missing" };
        return { ok: true, status: "ok", text: cur.text, size: Buffer.byteLength(cur.text), mtime: cur.mtime };
      }
      case "status.doc": {
        const s = statusOf(m.cwd);
        return { ok: true, doc: s ? { path: `${s[0]}/CURRENT.md`, text: s[1], mtime: new Date(now() - 1800_000).toISOString() } : null };
      }
      case "docs.dir": {
        const at = new Date(now() - 3 * 3600_000).toISOString();
        const entries = (dirsOf(m.cwd)?.[m.path] ?? []).map((e) => ({ ...e, mtime: at }));
        return { ok: true, status: "ok", entries, truncated: false };
      }
      case "docs.icon":
        return { ok: true, path: null };
      case "memo": {
        const box = memosOf(m.cwd);
        if (m.op === "list") return { ok: true, status: "ok", items: [...(box ?? [])].map(([name, v]) => ({ name, size: Buffer.byteLength(v.text), mtime: v.mtime })) };
        if (!box || !m.name) return { ok: false, error: demoCannot() };
        const cur = box.get(m.name);
        if (m.op === "read") return cur ? { ok: true, status: "ok", name: m.name, text: cur.text, size: Buffer.byteLength(cur.text), mtime: cur.mtime, sha256: sha(cur.text) } : { ok: true, status: "missing" };
        if (m.op === "write") {
          if (m.base === null && cur) return { ok: true, status: "exists" };
          if (m.base && cur && m.base !== sha(cur.text)) return { ok: true, status: "conflict", sha256: sha(cur.text) };
          const text = m.text ?? "";
          const mtime = new Date(now()).toISOString();
          box.set(m.name, { text, mtime });
          return { ok: true, status: "ok", name: m.name, size: Buffer.byteLength(text), mtime, sha256: sha(text) };
        }
        if (m.op === "rename" && cur && m.to) {
          if (box.has(m.to)) return { ok: true, status: "exists" };
          box.delete(m.name);
          box.set(m.to, cur);
          return { ok: true, status: "ok", name: m.to };
        }
        if (m.op === "trash" && cur) {
          box.delete(m.name);
          return { ok: true, status: "ok" };
        }
        return { ok: true, status: "missing" };
      }
      case "commands":
        return { ok: true, items: [] };
      case "shell.list":
        return { ok: true, shells: [] };
      case "session.folders":
        return { ok: true, folders: [] };
      case "perm.decision":
      case "refresh":
      case "interrupt":
        return { ok: true };
      case "prompt": {
        // pane → 세션: 가짜 데이터 세션은 pane 이 없어 첫 기록에 붙인다(보낸 세션을 모를 때는 답만)
        const at = new Date(now()).toISOString();
        const sid = [...logs.keys()].find((k) => k === m.pane) ?? null;
        if (sid) {
          const items = logs.get(sid)!;
          n++;
          items.push({ kind: "user", id: `demo-u${n}`, at, text: m.text, images: [] });
          items.push({ kind: "assistant", id: `demo-a${n}`, at, text: t("coreWork.ccDemoReply") });
        }
        return { ok: true };
      }
      default:
        return { ok: false, error: demoCannot() };
    }
  };
}

type DemoRepo = { root: string; files: Map<string, { text: string; mtime: string }>; live: Map<string, string> };

/** 파일 탭 명령(O-24)에 가짜 레포 글로 답한다 — 폴더는 파일 경로에서 만든다 */
function demoFiles(d: DemoRepo | undefined, op: FilesOp, now: () => number): Reply {
  if (!d) return op.op === "resolve" ? { ok: true, r: { status: "ok", files: [] } } : { ok: true, r: { status: "denied", reason: demoCannot() } };
  const entryOf = (p: string): FileEntry => {
    const f = d.files.get(p);
    if (!f) return { name: baseName(p), path: p, type: "dir" };
    return { name: baseName(p), path: p, type: "file", size: Buffer.byteLength(f.text), mtime: f.mtime, kind: fileKindOf(p, Buffer.from(f.text)) };
  };
  const all = new Set<string>();
  for (const p of d.files.keys()) {
    const parts = p.split("/");
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join("/"));
  }
  const sorted = (xs: string[]) => xs.map(entryOf).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
  switch (op.op) {
    case "list": {
      if (op.dir && !all.has(op.dir)) return { ok: true, r: { status: "missing" } };
      const kids = [...all].filter((p) => (op.dir ? p.startsWith(`${op.dir}/`) && !p.slice(op.dir.length + 1).includes("/") : !p.includes("/")));
      return { ok: true, r: { status: "ok", list: { root: d.root, git: true, dir: op.dir, entries: sorted(kids), truncated: false, walk: true } } };
    }
    case "find": {
      const q = op.q.toLowerCase();
      const hit = [...all].filter((p) => baseName(p).toLowerCase().includes(q)).slice(0, 200);
      return { ok: true, r: { status: "ok", root: d.root, matches: sorted(hit), truncated: false } };
    }
    case "read": {
      const f = d.files.get(op.path);
      if (!f) return { ok: true, r: { status: "missing" } };
      return { ok: true, r: { status: "ok", text: f.text, size: Buffer.byteLength(f.text), mtime: f.mtime, truncated: false, kind: "text" } };
    }
    case "raw": {
      const f = d.files.get(op.path);
      if (!f) return { ok: true, r: { status: "missing" } };
      if (op.auto && isSecretFile(op.path)) return { ok: true, r: { status: "denied", reason: t("coreWork.ccSecretAuto") } };
      const b = Buffer.from(f.text);
      return { ok: true, r: { status: "ok", chunk: b.subarray(op.offset).toString("base64"), size: b.length, mtime: f.mtime, done: true } };
    }
    case "scratch.read":
    case "scratch.raw":
    case "home.list":
    case "home.read":
    case "home.raw":
      // 시연 장비에는 스크래치 폴더(O-50)도 홈(O-97)도 없다
      return { ok: true, r: { status: "missing" } };
    case "edit": {
      const f = d.files.get(op.path);
      if (!f) return { ok: true, r: { status: "missing" } };
      // 세션이 그사이 고친 것처럼(한 번만): 디스크 글을 바꾸고 저장은 거절
      const add = d.live.get(op.path);
      if (add !== undefined) {
        d.live.delete(op.path);
        f.text = f.text.replace(/<\/body>/i, `${add}</body>`);
        f.mtime = new Date(now()).toISOString();
      }
      if (op.baseSha256 !== sha(f.text)) return { ok: true, r: { status: "changed", sha256: sha(f.text) } };
      const r = applySourceEdits(f.text, op.edits);
      if (!r.ok) return { ok: false, error: r.reason };
      const before = Buffer.byteLength(f.text);
      f.text = r.out;
      f.mtime = new Date(now()).toISOString();
      return { ok: true, r: { status: "ok", sha256: sha(f.text), size: Buffer.byteLength(f.text), before } };
    }
    case "resolve": {
      const files = op.paths.flatMap((input) => {
        const p = input.replace(/^\.\//, "").replace(/:\d+(?::\d+)?$/, "");
        return d.files.has(p) && !isSecretFile(p) ? [{ input, path: p }] : [];
      });
      return { ok: true, r: { status: "ok", files } };
    }
  }
}

/** 가짜 승인(권한 요청) 하나 — 붙을 때마다 지금 시각으로 */
export function demoPermRequest(p: DemoPerm, now: number): PermRequest {
  return {
    t: "perm.request",
    reqId: p.reqId,
    at: new Date(now).toISOString(),
    sessionId: p.sessionId,
    pane: p.sessionId,
    cwd: p.cwd,
    permissionMode: "default",
    toolName: p.toolName,
    toolInput: p.toolInput,
    // AskUserQuestion 이면 질문 카드로(진짜 relay 처럼 questions 를 따로 싣는다 — 미리 보기에서 질문 카드를 보려고)
    ...(p.toolName === "AskUserQuestion" && Array.isArray(p.toolInput.questions) ? { questions: p.toolInput.questions as NonNullable<PermRequest["questions"]> } : {}),
    deadline: new Date(now + 9 * 3600_000).toISOString(),
  };
}

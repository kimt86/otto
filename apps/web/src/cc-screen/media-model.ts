// 대화 안에 바로 보일 파일 고르기(O-121, 순수 함수). 그리기는 media.tsx.
//   그리는 것: SendUserFile 이 보낸 파일 · `![](경로)` · `[이름](경로)` · 경로만 홀로 있는 줄. 문장 속 경로와 도구 줄은 링크 그대로다.
//   읽는 자리는 파일 탭과 같다: 스크래치 · 세션 폴더 · 홈(`~/…`). 홈은 그 세션의 폴더에서 읽어 낸다 — 이 맥의 홈이 아니다. 실제로 열어도 되는지는 core·relay 가 다시 본다.
import { baseName, extOf, homeBlocked, homePathShape, isAvPath, isSecretFile, scratchPathShape, scratchSecret } from "@otto/shared/files";
import { filesBase } from "./files-api.ts";
import { findPaths, lineOf, localPathOf, pathTarget, type PathCtx } from "./path-links.tsx";
import type { ReplyPart, Turn } from "./turns.ts";

export type MediaKind = "image" | "video" | "audio" | "doc";
export interface MediaItem {
  /** 같은 파일인지 보는 이름(온 경로) */
  key: string;
  kind: MediaKind;
  name: string;
  /** 읽을 경로(스크래치 절대 · 세션 폴더 기준 상대 · ~/…). null 이면 여기서 열 수 없는 자리 */
  path: string | null;
  /** path 가 세션 폴더 기준인가 */
  cwd: boolean;
}

const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"]);
const AUDIO = new Set(["mp3", "wav", "ogg", "m4a"]);
/** 링크로 적었을 때 카드로 세울 문서. 소스·글 파일(.ts·.md)은 답마다 여럿이라 링크로 둔다 */
const DOCS = new Set(["pdf", "docx", "xlsx", "pptx", "hwp", "hwpx", "csv", "tsv", "html", "htm", "svg", "epub", "zip"]);

export function mediaKind(path: string): MediaKind {
  const x = extOf(path);
  return IMAGE.has(x) ? "image" : AUDIO.has(x) ? "audio" : isAvPath(path) ? "video" : "doc";
}

const HOME = /^(?:\/(?:Users|home)\/[^/]+|\/root)(?=\/|$)/;
/** 그 기기의 홈(세션 폴더에서 읽는다). 세션 폴더가 홈 밖이면 모른다 */
export const homeOf = (cwd: string | null): string | null => (cwd ? (HOME.exec(cwd)?.[0] ?? null) : null);

/** 글에 적힌 경로 → 읽을 자리. 열 수 없는 자리·비밀 이름이면 null. said: 글쓴이가 파일이라고 적은 것(이름 하나·빈칸도 받는다) */
export function mediaAt(raw: string, ctx: PathCtx, said = true): MediaItem | null {
  const p = raw.trim();
  if (!p || (!said && /\s/.test(p))) return null;
  const make = (key: string, path: string, cwd = false): MediaItem => ({ key, kind: mediaKind(path), name: baseName(path), path, cwd });
  const scratch = scratchPathShape(p);
  if (scratch.ok) return scratchSecret(scratch.parts) ? null : make(p.replace(/^\/private/, ""), p);
  const root = ctx.cwd?.replace(/\/+$/, "") ?? null;
  const home = homeOf(root);
  // 세션 폴더가 홈 그 자체면 파일 탭이 그 폴더를 열지 않는다 — 홈 길로
  if (root && root !== home) {
    const rel = pathTarget(p, root, said);
    if (rel) return make(`${root}/${rel}`, rel, true);
  }
  const abs = p.startsWith("~/") ? p.slice(2) : home && p.startsWith(`${home}/`) ? p.slice(home.length + 1) : home && home === root && !p.startsWith("/") ? p.replace(/^\.\//, "") : null;
  if (abs === null) return null;
  const at = `~/${abs}`;
  const shape = homePathShape(at);
  if (!shape.ok || !shape.parts.length || homeBlocked(shape.parts) || isSecretFile(at) || !extOf(at)) return null;
  return make(home ? `${home}/${abs}` : at, at);
}

export const mediaUrl = (ctx: PathCtx, m: MediaItem, download = false): string =>
  `${filesBase(ctx.host, ctx.sessionId)}/raw?path=${encodeURIComponent(m.path ?? "")}${m.cwd ? "&from=cwd" : ""}${download ? "&download=1" : ""}`;

/* ── SendUserFile ── */

export interface SentFiles {
  id: string;
  items: MediaItem[];
  caption: string;
}

type Input = { files?: unknown; caption?: unknown; display?: unknown };
/** 보낸 파일(된 것만, 부른 차례대로). display 가 attach 면 그리지 않고 카드로. 같은 파일을 다시 보냈으면 나중 것만 */
export function sentFiles(parts: readonly ReplyPart[], ctx: PathCtx): SentFiles[] {
  const out: SentFiles[] = [];
  for (const p of parts) {
    if (p.kind !== "tool" || p.step.name !== "SendUserFile" || p.step.status !== "ok") continue;
    let v: Input | null = null;
    try {
      v = JSON.parse(p.step.input) as Input;
    } catch {
      // 입력이 8000자에서 잘렸다 — 도구 줄에는 그대로 있다
    }
    if (!Array.isArray(v?.files)) continue;
    const items = new Map<string, MediaItem>();
    for (const f of v.files) {
      if (typeof f !== "string" || !f.trim()) continue;
      const m = mediaAt(f, ctx) ?? { key: f, kind: "doc" as const, name: baseName(f), path: null, cwd: false };
      items.set(m.key, v.display === "attach" ? { ...m, kind: "doc" } : m);
    }
    for (const g of out) g.items = g.items.filter((m) => !items.has(m.key));
    out.push({ id: p.id, items: [...items.values()], caption: typeof v.caption === "string" ? v.caption.trim() : "" });
  }
  return out.filter((g) => g.items.length > 0);
}

/* ── 답 글 ── */

/** 글쓴이가 건 링크·그림이 그릴 파일인가. 줄 번호가 붙은 것과 소스 파일은 링크다 */
function drawn(raw: string | null, ctx: PathCtx, said: boolean): MediaItem | null {
  if (!raw || lineOf(raw) !== undefined) return null;
  const m = mediaAt(raw, ctx, said);
  return m && (m.kind !== "doc" || DOCS.has(extOf(m.name))) ? m : null;
}
/** 글 전체가 경로 하나인가 */
function solePath(text: string, ctx: PathCtx): MediaItem | null {
  const s = text.trim();
  const [f] = findPaths(s);
  return f && f.start === 0 && f.end === s.length ? drawn(s, ctx, false) : null;
}

/** 이 글이 그릴 파일들 — 같은 답의 다른 글이 또 그리지 않게, OTTO 대화는 글 끝에 이것을 묶어 붙인다. remarkMedia 와 같은 규칙을 날 글에서 본다 */
export function drawnItems(text: string, ctx: PathCtx): MediaItem[] {
  const out = new Map<string, MediaItem>();
  const bare = text.replace(/^ {0,3}(```|~~~)[\s\S]*?(?:^ {0,3}\1|$(?![\s\S]))/gm, "");
  for (const m of bare.matchAll(/\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g)) {
    const at = drawn(localPathOf(m[1] ?? m[2]!), ctx, true);
    if (at) out.set(at.key, at);
  }
  for (const line of bare.split("\n")) {
    const at = solePath(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/^`([^`]*)`\s*$/, "$1"), ctx);
    if (at) out.set(at.key, at);
  }
  return [...out.values()];
}

/** 글마다 그리지 않을 것: 보낸 파일 → 결론 → 한 일 차례로 먼저 나온 자리가 그린다 */
export function mediaSkips(turn: Pick<Turn, "reply">, conclusion: readonly { id: string }[], sent: readonly SentFiles[], ctx: PathCtx): Map<string, ReadonlySet<string>> {
  const seen = new Set(sent.flatMap((g) => g.items.map((m) => m.key)));
  const last = new Set(conclusion.map((p) => p.id));
  const texts = turn.reply.filter((p) => p.kind === "text");
  const out = new Map<string, ReadonlySet<string>>();
  for (const p of [...texts.filter((x) => last.has(x.id)), ...texts.filter((x) => !last.has(x.id))]) {
    out.set(p.id, new Set(seen));
    for (const m of drawnItems(p.text, ctx)) seen.add(m.key);
  }
  return out;
}

type MdNode = { type: string; value?: string; url?: string; alt?: string | null; title?: string | null; data?: { hName?: string; hProperties?: Record<string, unknown> }; children?: MdNode[] };
export const MEDIA_TAG = "otto-media";

const textOf = (n: MdNode): string => n.value ?? (n.children ?? []).map(textOf).join("");

/** remark 플러그인: 그릴 파일을 그 덩어리(문단·목록) 바로 뒤의 묶음 하나로 모은다. remarkSessionPaths 보다 먼저 돈다 */
export function remarkMedia(ctx: PathCtx, skip: ReadonlySet<string> = new Set()) {
  return () => (tree: MdNode) => {
    const seen = new Set(skip);
    const out: MdNode[] = [];
    let box: MediaItem[] | null = null;
    for (const b of tree.children ?? []) {
      const found: MediaItem[] = [];
      const take = (m: MediaItem | null, label = ""): boolean => {
        if (!m || seen.has(m.key)) return false;
        seen.add(m.key);
        found.push(label && label !== m.name && !label.includes("/") ? { ...m, name: label } : m);
        return true;
      };
      const imageAt = (n: MdNode) => drawn(localPathOf(n.url ?? ""), ctx, true);
      /** 이미 그린 그림은 이름 링크로 남긴다 */
      const asLink = (n: MdNode, m: MediaItem): MdNode => ({ type: "link", url: n.url!, children: [{ type: "text", value: n.alt || m.name }] });
      const inline = (kids: MdNode[]): MdNode[] =>
        kids.flatMap((n) => {
          if (n.type === "image") {
            const m = imageAt(n);
            return !m ? [n] : take(m, n.alt ?? "") ? [] : [asLink(n, m)];
          }
          if (n.type === "link") {
            take(drawn(localPathOf(n.url ?? ""), ctx, true), textOf(n));
            return [n];
          }
          return [n.children ? { ...n, children: inline(n.children) } : n];
        });
      const paragraph = (p: MdNode): MdNode | null => {
        // 줄마다 본다: 한 줄이 파일 하나뿐이면 그 줄은 묶음으로 옮긴다
        const lines: MdNode[][] = [[]];
        const seps: MdNode[] = [];
        for (const n of p.children ?? []) {
          if (n.type === "break") {
            lines.push([]);
            seps.push(n);
          } else if (n.type === "text" && n.value?.includes("\n"))
            n.value.split("\n").forEach((value, i) => {
              if (i) {
                lines.push([]);
                seps.push({ type: "text", value: "\n" });
              }
              if (value) lines.at(-1)!.push({ type: "text", value });
            });
          else lines.at(-1)!.push(n);
        }
        const kept: MdNode[] = [];
        for (const [i, line] of lines.entries()) {
          const real = line.filter((n) => n.type !== "text" || n.value?.trim());
          const only = real.length === 1 ? real[0]! : null;
          const m = !only ? null : only.type === "text" || only.type === "inlineCode" ? solePath(only.value ?? "", ctx) : only.type === "link" ? drawn(localPathOf(only.url ?? ""), ctx, true) : null;
          if (m && take(m, only!.type === "link" ? textOf(only!) : "")) continue;
          const rest = inline(line);
          if (!rest.some((n) => n.type !== "text" || n.value?.trim())) continue;
          if (kept.length) kept.push(seps[i - 1]!);
          kept.push(...rest);
        }
        return kept.length ? { ...p, children: kept } : found.length ? null : p;
      };
      const block = (n: MdNode, table = false): MdNode | null => {
        if (n.type === "paragraph" || n.type === "heading") return paragraph(n);
        if (n.type === "table" || table || !n.children) return n;
        const kids = n.children.map((k) => block(k)).filter((k): k is MdNode => !!k);
        return kids.length ? { ...n, children: kids } : null;
      };
      const left = block(b);
      if (left) {
        out.push(left);
        box = null;
      }
      if (!found.length) continue;
      if (box) box.push(...found);
      else {
        box = found;
        out.push({ type: "ottoMedia", data: { hName: MEDIA_TAG, hProperties: {} }, children: [] });
      }
      out.at(-1)!.data!.hProperties = { dataItems: JSON.stringify(box) };
    }
    tree.children = out;
  };
}

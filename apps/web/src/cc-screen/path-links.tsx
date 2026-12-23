// 세션 글 속 파일 경로 → 그 세션 「파일」 탭 링크(10-30 「세션에서 로컬 파일 경로가 나오면 클릭하면 그 파일 바로 볼 수 있게」).
// 받는 꼴: 절대 경로(/Users/…) · 홈 줄임(~/…, 도구 줄 요약이 이 꼴) · 레포 기준 상대 경로(apps/web/src/App.tsx, ./x/y.md), 끝의 `:줄`·`:줄:칸`·`#L줄` 은
// 줄 번호로 넘긴다(파일 탭이 그 줄에 띠를 두르고 가운데로 — O-24). 세션 폴더(cwd) 안일 때만 링크, 밖·`..`·폴더 하나 없는 이름(App.tsx)·확장자 없는 것은 글 그대로.
// 비밀 이름 파일(.env·키 등 — 자동 흐름 규칙, 명세 4.3)은 링크로 만들지 않는다.
// 넓은 화면에서는 그 파일만 보이는 창으로 뜨고(O-90, file-window.ts), 폰은 파일 탭으로 간다.
// 누르면 relay 에 「이 경로가 레포의 어느 파일인가」를 묻는다(POST …/files/resolve — 레포 뿌리 기준·비밀 이름·git 밖 제외). 웹은 레포 뿌리를 모르기 때문.
// 못 풀면(오프라인·옛 relay) 세션 폴더 기준 추정 주소(href)로 그대로 간다.
// Claude Code 스크래치 폴더(/tmp/claude-<uid>/…, O-50) 파일도 링크다: 묻지 않고 파일 탭 주소에 절대 경로 그대로(…/files//tmp/claude-501/…) — 파일 탭이 읽기만 하는 보기로 연다.
// 답 글은 remark 플러그인으로(코드 블록·이미 링크인 것은 건드리지 않고, 인라인 코드는 글 전체가 경로일 때만), 도구 줄은 PathLink 로.
import { createContext, useContext, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { isSecretName } from "@otto/shared/cc-docs";
import { isSecretFile, scratchPathShape, scratchSecret } from "@otto/shared/files";
import { filesHash } from "../nav.ts";
import { toast } from "../ui/index.ts";
import { filesApi } from "./files-api.ts";
import { openFileWindow, separateWindow } from "./file-window.ts";
import { t, useT } from "../i18n.ts";

/** 세션 화면이 알려 주는 자리(없으면 경로를 링크로 바꾸지 않는다) */
export type PathCtx = { host: string; sessionId: string; cwd: string | null };
export const SessionPathContext = createContext<PathCtx | null>(null);

/** 끝의 줄 번호 꼴 */
const LINE_TAIL = /(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/;
/** 경로 한 조각에 쓸 수 있는 글자(한글 이름 폴더·파일 포함, 빈칸은 안 받음) */
const SEG = String.raw`[\p{L}\p{N}_@+.-]+`;
/** 글 속에서 경로 후보 찾기 — 앞이 글자·`/`·`:` 가 아니고, 절대·~/·./·상대(조각/조각.확장자) 꼴, 끝 줄 번호까지 */
const FIND = new RegExp(String.raw`(?<![\p{L}\p{N}_/:.~@-])((?:~|\.)?/?(?:${SEG}/)+${SEG}\.[A-Za-z0-9]+(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?)`, "gu");

const trimSlash = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

/**
 * 경로 글 → 세션 폴더 기준 상대 경로. 링크로 못 바꾸면 null.
 * said: 글쓴이가 링크로 적은 경로 — 이름 하나(README.md)와 빈칸 든 이름도 받는다.
 */
export function pathTarget(raw: string, cwd: string | null, said = false): string | null {
  if (!cwd || !cwd.startsWith("/")) return null;
  const root = trimSlash(cwd);
  let p = raw.trim().replace(LINE_TAIL, "");
  // 빈칸이 있으면 경로가 아니라 명령·문장이다(`cat apps/x.ts`)
  if (said ? /[\r\n\0]/.test(p) : /\s/.test(p)) return null;
  if (p.startsWith("~/")) {
    const home = root.match(/^\/(?:Users|home)\/[^/]+/)?.[0];
    if (!home) return null;
    p = home + p.slice(1);
  }
  let rel: string;
  if (p.startsWith("/")) {
    if (root === "/" || !p.startsWith(`${root}/`)) return null;
    rel = p.slice(root.length + 1);
  } else {
    rel = p.replace(/^\.\//, "");
    // 상대 경로는 폴더가 있어야(이름 하나는 어느 폴더인지 모른다), 첫 조각이 주소(도메인)처럼 생기면 안 된다
    if (!rel.includes("/") && !said) return null;
    const first = rel.split("/")[0]!;
    if (rel.includes("/") && !first.startsWith(".") && first.includes(".")) return null;
  }
  const parts = rel.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return null;
  // 비밀 이름(마지막 이름 isSecretFile + 조각 어디든 isSecretName)·.git 안은 링크로 만들지 않는다
  if (isSecretFile(rel) || parts.some((x) => isSecretName(x) || x.toLowerCase() === ".git")) return null;
  const last = parts.at(-1)!;
  if (!/\.[A-Za-z0-9]+$/.test(last)) return null;
  return parts.join("/");
}

/** 경로 글 → 스크래치 파일 절대 경로(O-50). 스크래치 꼴이 아니거나 비밀 이름이면 null */
export function scratchTarget(raw: string): string | null {
  const p = raw.trim().replace(LINE_TAIL, "");
  if (/\s/.test(p)) return null;
  const shape = scratchPathShape(p);
  if (!shape.ok || scratchSecret(shape.parts)) return null;
  if (!/\.[A-Za-z0-9]+$/.test(shape.parts.at(-1)!)) return null;
  return p;
}

/** 끝의 줄 번호(`:12`·`:12:3`·`#L12`) */
export function lineOf(raw: string): number | undefined {
  const m = /(?::(\d+)(?::\d+)?|#L(\d+)(?:-L?\d+)?)$/.exec(raw.trim());
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** 경로 글 → 파일 탭 주소(추정 — 세션 폴더 기준). 링크로 못 바꾸면 null */
export function pathHref(ctx: PathCtx, raw: string, said = false): string | null {
  const rel = pathTarget(raw, ctx.cwd, said) ?? scratchTarget(raw);
  return rel === null ? null : filesHash(ctx.host, ctx.sessionId, rel, lineOf(raw));
}

/** 마크다운 링크 주소가 로컬 경로면 그 경로 글(file:// 를 떼고 %20 을 푼다). 웹 주소·앱 안 주소면 null */
export function localPathOf(url: string): string | null {
  let p = url.trim().replace(/^file:\/\/(localhost)?(?=\/)/i, "");
  if (!p || p.startsWith("#") || p.startsWith("//") || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(p)) return null;
  try {
    p = decodeURI(p);
  } catch {
    /* 날 % 가 든 이름은 그대로 */
  }
  return p;
}

/** 링크 누름: relay 에 레포 파일을 물어 그 파일로(넓은 화면은 파일 창, 폰은 파일 탭). 못 물으면 추정 주소 그대로 */
export function openPathLink(e: ReactMouseEvent | MouseEvent, ctx: PathCtx, raw: string): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const rel = pathTarget(raw, ctx.cwd, true);
  const line = lineOf(raw);
  const spot = (path: string) => ({ host: ctx.host, sessionId: ctx.sessionId, path, line });
  const wide = separateWindow();
  if (rel === null || !ctx.cwd) {
    // 스크래치 파일은 relay 에 묻지 않는다: 폰은 href(절대 경로 파일 탭 주소) 그대로
    const abs = scratchTarget(raw);
    if (abs === null || !wide) return;
    e.preventDefault();
    openFileWindow(spot(abs))?.go(spot(abs));
    return;
  }
  e.preventDefault();
  const win = wide ? openFileWindow(spot(rel)) : null;
  if (wide && !win) return;
  const go = (path: string) => (win ? win.go(spot(path)) : void (location.hash = filesHash(ctx.host, ctx.sessionId, path, line)));
  filesApi
    .resolve(ctx.host, ctx.sessionId, [`${ctx.cwd.replace(/\/+$/, "")}/${rel}`])
    .then((r) => {
      const f = r.files[0];
      if (f) return go(f.path);
      win?.close();
      toast(t("session.pathLinksCantOpen"), { tone: "warn", body: t("session.pathLinksCantOpenBody") });
    })
    .catch(() => go(rel));
}

/** 글 속 경로 후보 자리들 */
export function findPaths(text: string): { start: number; end: number; raw: string }[] {
  const out: { start: number; end: number; raw: string }[] = [];
  for (const m of text.matchAll(FIND)) {
    let raw = m[1]!;
    // 문장 끝 마침표는 경로가 아니다(확장자 뒤 `.`)
    while (raw.endsWith(".")) raw = raw.slice(0, -1);
    out.push({ start: m.index!, end: m.index! + raw.length, raw });
  }
  return out;
}

type MdNode = { type: string; value?: string; url?: string; data?: { hProperties?: Record<string, string> }; children?: MdNode[] };

/** remark 플러그인: 세션 폴더 안 경로를 파일 탭 링크로(코드 블록·링크 안은 그대로, 인라인 코드는 글 전체가 경로일 때만) */
export function remarkSessionPaths(ctx: PathCtx) {
  const href = (raw: string) => pathHref(ctx, raw);
  const walk = (node: MdNode) => {
    // 글쓴이가 로컬 경로로 건 링크(「[그림](/tmp/claude-501/…)」)도 파일 링크다 — 그대로 두면 웹 주소로 알고 OTTO 가 새 창에 통째로 뜬다
    if (node.type === "link" && node.url) {
      const raw = localPathOf(node.url);
      const h = raw && pathHref(ctx, raw, true);
      if (h) {
        node.url = h;
        node.data = { ...node.data, hProperties: { ...node.data?.hProperties, "data-otto-path": raw } };
      }
    }
    const kids = node.children;
    if (!kids || node.type === "link" || node.type === "linkReference") return;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i]!;
      if (k.type === "inlineCode") {
        const h = k.value ? href(k.value) : null;
        if (h) kids[i] = { type: "link", url: h, data: { hProperties: { "data-otto-path": k.value! } }, children: [k] };
        continue;
      }
      if (k.type === "text" && k.value) {
        const pieces: MdNode[] = [];
        let at = 0;
        for (const f of findPaths(k.value)) {
          const h = href(f.raw);
          if (!h) continue;
          if (f.start > at) pieces.push({ type: "text", value: k.value.slice(at, f.start) });
          pieces.push({ type: "link", url: h, data: { hProperties: { "data-otto-path": f.raw } }, children: [{ type: "text", value: f.raw }] });
          at = f.end;
        }
        if (pieces.length === 0) continue;
        if (at < k.value.length) pieces.push({ type: "text", value: k.value.slice(at) });
        kids.splice(i, 1, ...pieces);
        i += pieces.length - 1;
        continue;
      }
      walk(k);
    }
  };
  return () => (tree: MdNode) => walk(tree);
}

/** 도구 줄의 경로(Read·Write·Edit 요약): 세션 폴더 안·스크래치 파일이면 파일 탭 링크, 아니면 글 그대로 */
export function PathLink({ path, className, children }: { path: string; className?: string; children?: ReactNode }) {
  const tr = useT();
  const ctx = useContext(SessionPathContext);
  const rel = ctx ? (pathTarget(path, ctx.cwd) ?? scratchTarget(path)) : null;
  const href = ctx ? pathHref(ctx, path) : null;
  if (!ctx || rel === null || href === null) return <span className={className}>{children ?? path}</span>;
  return (
    <a
      className={`${className ?? ""} ccs-pathlink`}
      href={href}
      data-otto-path={path}
      title={rel.startsWith("/") ? tr("session.pathLinksScratchTitle", { path: rel }) : tr("session.pathLinksOpenTitle", { path: rel })}
      onClick={(e) => {
        e.stopPropagation();
        openPathLink(e, ctx, path);
      }}
    >
      {children ?? path}
    </a>
  );
}

/** 대화 칸의 누름 가로채기(onClickCapture): 마크다운 속 경로 링크(data-otto-path)를 relay 에 물어 연다 */
export function pathLinkClick(ctx: PathCtx | null) {
  return (e: ReactMouseEvent) => {
    if (!ctx) return;
    const a = (e.target as Element | null)?.closest?.("a[data-otto-path]");
    const raw = a?.getAttribute("data-otto-path");
    if (raw) openPathLink(e, ctx, raw);
  };
}

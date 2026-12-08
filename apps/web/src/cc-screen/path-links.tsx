// 세션 글 속 파일 경로 → 그 세션 「파일」 탭 링크(10-30 「세션에서 로컬 파일 경로가 나오면 클릭하면 그 파일 바로 볼 수 있게」).
// 받는 꼴: 절대 경로(/Users/…) · 홈 줄임(~/…, 도구 줄 요약이 이 꼴) · 레포 기준 상대 경로(apps/web/src/App.tsx, ./x/y.md), 끝의 `:줄`·`:줄:칸`·`#L줄` 은 떼고 파일만 연다
// (파일 탭에 줄로 가는 자리가 없다). 세션 폴더(cwd) 안일 때만 링크, 밖·`..`·폴더 하나 없는 이름(App.tsx)·확장자 없는 것은 글 그대로.
// 레포 뿌리는 웹이 모르므로(relay 가 셈) 세션 폴더를 뿌리로 본다 — 저장소 안 하위 폴더에서 띄운 세션이면 상대 경로가 어긋나 파일 탭이 「없음」을 보일 수 있다.
// 답 글은 remark 플러그인으로(코드 블록·이미 링크인 것은 건드리지 않고, 인라인 코드는 글 전체가 경로일 때만), 도구 줄은 PathLink 로.
import { createContext, useContext, type ReactNode } from "react";
import { docsHash } from "../nav.ts";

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

/** 경로 글 → 세션 폴더 기준 상대 경로. 링크로 못 바꾸면 null */
export function pathTarget(raw: string, cwd: string | null): string | null {
  if (!cwd || !cwd.startsWith("/")) return null;
  const root = trimSlash(cwd);
  let p = raw.trim().replace(LINE_TAIL, "");
  // 빈칸이 있으면 경로가 아니라 명령·문장이다(`cat apps/x.ts`)
  if (/\s/.test(p)) return null;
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
    if (!rel.includes("/")) return null;
    const first = rel.split("/")[0]!;
    if (!first.startsWith(".") && first.includes(".")) return null;
  }
  const parts = rel.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return null;
  const last = parts.at(-1)!;
  if (!/\.[A-Za-z0-9]+$/.test(last)) return null;
  return parts.join("/");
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

type MdNode = { type: string; value?: string; url?: string; children?: MdNode[] };

/** remark 플러그인: 세션 폴더 안 경로를 파일 탭 링크로(코드 블록·링크 안은 그대로, 인라인 코드는 글 전체가 경로일 때만) */
export function remarkSessionPaths(ctx: PathCtx) {
  const href = (raw: string) => {
    const rel = pathTarget(raw, ctx.cwd);
    return rel === null ? null : docsHash(ctx.host, ctx.sessionId, rel);
  };
  const walk = (node: MdNode) => {
    const kids = node.children;
    if (!kids || node.type === "link" || node.type === "linkReference") return;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i]!;
      if (k.type === "inlineCode") {
        const h = k.value ? href(k.value) : null;
        if (h) kids[i] = { type: "link", url: h, children: [k] };
        continue;
      }
      if (k.type === "text" && k.value) {
        const pieces: MdNode[] = [];
        let at = 0;
        for (const f of findPaths(k.value)) {
          const h = href(f.raw);
          if (!h) continue;
          if (f.start > at) pieces.push({ type: "text", value: k.value.slice(at, f.start) });
          pieces.push({ type: "link", url: h, children: [{ type: "text", value: f.raw }] });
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

/** 도구 줄의 경로(Read·Write·Edit 요약): 세션 폴더 안이면 파일 탭 링크, 아니면 글 그대로 */
export function PathLink({ path, className, children }: { path: string; className?: string; children?: ReactNode }) {
  const ctx = useContext(SessionPathContext);
  const rel = ctx ? pathTarget(path, ctx.cwd) : null;
  if (!ctx || rel === null) return <span className={className}>{children ?? path}</span>;
  return (
    <a className={`${className ?? ""} ccs-pathlink`} href={docsHash(ctx.host, ctx.sessionId, rel)} title={`파일 탭에서 열기 — ${rel}`} onClick={(e) => e.stopPropagation()}>
      {children ?? path}
    </a>
  );
}

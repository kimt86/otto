// 본문 보기(U37a — 모모 nanalog/viewer.tsx 를 옮김. 나날로그 doc/Viewer.tsx 를 모모 쪽으로 지은 것): 편집기와 같은 블록(doc-blocks.ts)을 읽기 좋게.
// 제목/소제목, 이어진 목록 문단은 목록 하나, 이어진 빈 문단은 간격 하나(앞뒤 빈 문단은 버림), 글 속 주소·마크다운 링크는 링크, 사진, 표는 표로(첫 줄은 머리글처럼),
// 첨부 동영상·녹음 줄은 재생기. 코드 같은 잠긴 블록은 글자 그대로.
// 바꾼 것: 사진은 드라이브 대리(lib fileBlobUrl) 대신 같은 출처 주소를 그대로 <img>(사진 API — U24), 첨부 재생은 같은 출처 주소의 <video>·<audio>(첫 장면 기억 poster.ts 는 U39 media 화면이 붙인다).
import type { ReactNode } from "react";
import { mediaOf, type Block } from "./doc-blocks.ts";

const STYLE_CLASS: Record<string, string> = { TITLE: "nlv-title", SUBTITLE: "nlv-subtitle", HEADING_1: "nlv-h1", HEADING_2: "nlv-h2", HEADING_3: "nlv-h3" };

/** 마크다운 링크 [글](주소) 또는 맨 주소. 주소는 https·http 또는 같은 출처 /경로만(javascript: 같은 것은 링크로 만들지 않는다) */
const LINK_RE = /\[([^\]]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])/g;

export function linkText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const href = m[2] ?? m[3]!;
    const label = m[1] ?? m[3]!;
    out.push(
      <a key={k++} href={href} target={href.startsWith("/") ? undefined : "_blank"} rel="noreferrer">
        {label}
      </a>,
    );
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Text = Extract<Block, { kind: "text" }>;
export type Group = { kind: "list"; items: Text[] } | { kind: "gap" } | { kind: "one"; block: Block };

/** 이어진 목록 문단은 목록 하나로, 이어진 빈 문단은 간격 하나로. 앞뒤 빈 문단은 버린다 */
export function groupBlocks(blocks: Block[]): Group[] {
  const out: Group[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.kind === "text" && !b.text.trim()) {
      if (last && last.kind !== "gap") out.push({ kind: "gap" });
    } else if (b.kind === "text" && b.bullet) {
      if (last?.kind === "list") last.items.push(b);
      else out.push({ kind: "list", items: [b] });
    } else out.push({ kind: "one", block: b });
  }
  if (out[out.length - 1]?.kind === "gap") out.pop();
  return out;
}

export function TableView({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows;
  return (
    <div className="nlv-table">
      <table>
        {head && (
          <thead>
            <tr>
              {head.map((c, k) => (
                <th key={k}>{c}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {body.map((r, i) => (
            <tr key={i}>
              {r.map((c, k) => (
                <td key={k}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 사진 하나 — 같은 출처(사진 API)·https·방금 고른 파일(blob:) 주소만 그린다 */
export function Photo({ b }: { b: Extract<Block, { kind: "image" }> }) {
  if (!/^(\/api\/|https:\/\/|blob:)/.test(b.src)) return <div className="nlp-missing">사진 주소를 열 수 없어요</div>;
  return <img className="nlp-img" src={b.src} alt={b.alt} loading="lazy" />;
}

/** plain — 주소를 링크로 만들지 않는다(카드처럼 통째로 눌리는 곳 안에서) */
export function Viewer({ blocks, empty, plain = false }: { blocks: Block[]; empty?: ReactNode; plain?: boolean }) {
  const linkify = (t: string): ReactNode => (plain ? t.replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1") : linkText(t));
  const groups = groupBlocks(blocks);
  if (!groups.length) return <p className="nlv-empty">{empty ?? "본문이 없어요."}</p>;
  return (
    <div className="nlv-doc">
      {groups.map((g, i) => {
        if (g.kind === "gap") return <div key={i} className="nlv-gap" />;
        if (g.kind === "list")
          return (
            <ul key={i}>
              {g.items.map((t, k) => (
                <li key={k} className={STYLE_CLASS[t.style]}>
                  {linkify(t.text)}
                </li>
              ))}
            </ul>
          );
        const b = g.block;
        const media = plain ? null : mediaOf(b);
        if (media)
          return (
            <figure key={i} className="nlv-media">
              {media.kind === "video" ? <video className="nlp-img" src={media.src} controls preload="metadata" /> : <audio src={media.src} controls preload="metadata" />}
              <figcaption className="nlm-name">{media.name}</figcaption>
            </figure>
          );
        if (b.kind === "text") {
          const Tag = b.style === "TITLE" || b.style === "HEADING_1" ? "h2" : b.style.startsWith("HEADING") ? "h3" : "p";
          return (
            <Tag key={i} className={STYLE_CLASS[b.style]}>
              {linkify(b.text)}
            </Tag>
          );
        }
        if (b.kind === "image")
          return (
            <figure key={i} className="nlv-photo">
              <Photo b={b} />
            </figure>
          );
        if (b.rows) return <TableView key={i} rows={b.rows} />;
        return b.preview ? (
          <pre key={i} className="nlv-other">
            {b.preview}
          </pre>
        ) : (
          <p key={i} className="nlv-other">
            {b.label}
          </p>
        );
      })}
    </div>
  );
}

// OTTO U47: 모모 apps/web/src/nanalog/lib/doc/blocks.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 구글 문서 ↔ 앱 편집기의 블록. 문단 하나가 블록 하나다.
// 앱이 아는 것(글 문단·사진 한 장짜리 문단)만 고칠 수 있고, 나머지(표·목차·글과 사진이 섞인 문단 …)는
// **잠긴 블록**으로 그대로 둔다 — 앱이 모르는 것을 지우지 않는다.

export type Block =
  /** `link` — 문단에 걸린 첫 링크(보기 화면만 쓴다: 첨부 동영상 줄 "🎬 IMG_1.mov" 의 드라이브 파일 주소 등). */
  | { kind: 'text'; text: string; style: string; bullet: boolean; link?: string }
  /**
   * `objectId` 가 null 이면 앱에서 새로 넣은 사진(`upload` = 드라이브 파일 id).
   * `file` 은 문서의 사진이 처음 들어온 드라이브 파일(앱이 올린 사진이면) — 구글이 주는 미리보기 주소(`uri`)는
   * 브라우저에서 열리지 않을 때가 많아(docs-images-rt, 2026-10-19 확인) 화면은 이 파일을 토큰으로 받아 보인다.
   */
  | { kind: 'image'; objectId: string | null; uri: string; upload?: string; file?: string }
  /** 잠긴 블록 — `preview` 는 화면에 보일 글자(있으면). */
  | { kind: 'locked'; sig: string; label: string; preview?: string };

/** 문서 안의 자리(Docs 인덱스, [start, end)). */
export interface Placed {
  block: Block;
  start: number;
  end: number;
}

export interface DocSnapshot {
  revisionId: string;
  title: string;
  blocks: Placed[];
  /** 본문 끝 인덱스 — 마지막 문단의 줄바꿈이 `end - 1` 에 있고 그건 지울 수 없다. */
  end: number;
}

/** 3-way 병합이 "같은 블록인가"를 보는 열쇠. 문단 서식은 넣지 않는다(앱은 서식을 바꾸지 않는다). */
export const keyOf = (b: Block): string =>
  b.kind === 'text' ? `t\u0001${b.text}` : b.kind === 'image' ? `i\u0001${b.objectId ?? `new:${b.upload}`}` : `l\u0001${b.sig}`;

/** 짝 맞추기의 무게 — 표(다시 못 만든다) > 사진(다시 넣으면 원본이 바뀐다) > 글. 글은 길수록 조금 더. */
export const keyWeight = (k: string): number => (k[0] === 'l' ? 10_000 : k[0] === 'i' ? 1_000 : 1 + Math.min(k.length, 200) / 1000);

export const NORMAL = 'NORMAL_TEXT';
export const textBlock = (text = '', style = NORMAL, bullet = false): Block => ({ kind: 'text', text, style, bullet });

// 문단 안 줄바꿈(Shift+Enter): 문서에선 \u000b, 편집기에선 \n.
export const toDocText = (s: string) => s.replace(/\n/g, '\u000b');
const fromDocText = (s: string) => s.replace(/\u000b/g, '\n');

/** 사진을 넣을 때 쓴 주소에서 드라이브 파일 id — `…/uc?export=download&id=X` · `…/file/d/X/…` · `…/open?id=X`. 아니면 null. */
export function driveFileId(uri: unknown): string | null {
  if (typeof uri !== 'string' || !/^https:\/\/(drive|docs)\.google\.com\//.test(uri)) return null;
  const m = /[?&]id=([\w-]{10,})/.exec(uri) ?? /\/d\/([\w-]{10,})/.exec(uri);
  return m ? m[1] : null;
}

const VIDEO = /\.(mov|mp4|m4v|webm)$/i;
const AUDIO = /\.(m4a|mp3|wav|aac|ogg)$/i;
const URL_IN_TEXT = /https:\/\/(?:drive|docs)\.google\.com\/\S+/;

/**
 * 첨부 동영상·녹음 줄 — 옛 앱에서 옮긴 "🎬 IMG_1.mov"(링크가 걸린 글)나 나날이가 넣은 "📎 이름 https://drive…/file/d/X/view".
 * 파일 이름이 동영상·소리이고 드라이브 파일을 가리킬 때만. 아니면 null.
 */
export function mediaOf(b: Block): { kind: 'video' | 'audio'; file: string; name: string } | null {
  if (b.kind !== 'text' || b.text.includes('\n')) return null;
  const inText = URL_IN_TEXT.exec(b.text)?.[0];
  const file = driveFileId(b.link) ?? driveFileId(inText);
  if (!file) return null;
  const name = b.text
    .replace(inText ?? '', '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .trim();
  const kind = VIDEO.test(name) ? 'video' : AUDIO.test(name) ? 'audio' : null;
  return kind ? { kind, file, name } : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- 구글 문서 JSON 은 넓고 우리는 일부만 읽는다 */
export function parseDoc(doc: any): DocSnapshot {
  const objects = doc.inlineObjects ?? {};
  const blocks: Placed[] = [];
  let end = 1;
  for (const el of doc.body?.content ?? []) {
    if (el.sectionBreak) continue;
    const start: number = el.startIndex ?? 0;
    end = el.endIndex;
    if (el.paragraph) {
      const elems: any[] = el.paragraph.elements ?? [];
      const runs = elems.filter((e) => e.textRun);
      const images = elems.filter((e) => e.inlineObjectElement);
      const others = elems.filter((e) => !e.textRun && !e.inlineObjectElement);
      const text = fromDocText(runs.map((r) => r.textRun.content).join('').replace(/\n$/, ''));
      if (!others.length && !images.length) {
        const link: unknown = runs.find((r) => r.textRun.textStyle?.link?.url)?.textRun.textStyle.link.url;
        const style: string = el.paragraph.paragraphStyle?.namedStyleType ?? NORMAL;
        const block: Block = { kind: 'text', text, style, bullet: !!el.paragraph.bullet, ...(typeof link === 'string' ? { link } : {}) };
        blocks.push({ start, end, block });
      } else if (!others.length && images.length === 1 && text.trim() === '') {
        const id: string = images[0].inlineObjectElement.inlineObjectId;
        const props = objects[id]?.inlineObjectProperties?.embeddedObject?.imageProperties;
        const file = driveFileId(props?.sourceUri);
        blocks.push({ start, end, block: { kind: 'image', objectId: id, uri: props?.contentUri ?? '', ...(file ? { file } : {}) } });
      } else {
        const kinds = others.map((e) => Object.keys(e).find((k) => !/Index$/.test(k)) ?? '?');
        const label = images.length ? '글과 사진이 섞인 문단' : `구글 문서 요소(${[...new Set(kinds)].join(', ')})`;
        const sig = JSON.stringify(elems.map((e) => e.textRun?.content ?? e.inlineObjectElement?.inlineObjectId ?? kinds));
        blocks.push({ start, end, block: { kind: 'locked', sig: `p${sig}`, label, preview: text } });
      }
    } else if (el.table) {
      const cells = (el.table.tableRows ?? []).map((r: any) =>
        (r.tableCells ?? []).map((c: any) => plain(c.content)).join(' | '),
      );
      blocks.push({
        start,
        end,
        block: { kind: 'locked', sig: `t${JSON.stringify(cells)}`, label: '표', preview: cells.join(' / ') },
      });
    } else {
      const kind = Object.keys(el).find((k) => !/Index$/.test(k)) ?? '?';
      blocks.push({ start, end, block: { kind: 'locked', sig: `${kind}@${start}`, label: kind === 'tableOfContents' ? '목차' : kind } });
    }
  }
  return { revisionId: doc.revisionId, title: doc.title ?? '', blocks, end };
}

/** 칸 글자 — 칸 안의 문단은 줄바꿈으로, 문단 안 줄바꿈(\u000b)도 줄바꿈으로(보기 화면이 줄을 바꿔 보인다). */
function plain(content: any[] = []): string {
  return fromDocText(
    content
      .flatMap((el: any) => el.paragraph?.elements ?? [])
      .map((e: any) => e.textRun?.content ?? '')
      .join('')
      .trim(),
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */


// OTTO 말 하나 → 지면(O-98). 순수 함수만 — 웹(그리기)과 core(그림 고르기)가 같은 칸 번호를 쓰려고 여기 둔다.
//   readPage: 마크다운 글을 제목 한 줄 · 이어지는 글 · 칸 · 끝 문단(할 일·물음)으로 가른다. 뜻을 추측하지 않고 자리로만 가른다.
//   cleanFace: 모델이 고른 그림 재료(큰 숫자·전과 후·선택지·시각)를 원문과 견줘, 원문에 없는 것은 버린다.
// i18n-ignore-file — 한국어 글의 꼴을 읽는 규칙(다른 언어 글은 규칙에 안 걸리면 그대로 보인다)

export interface PageTile {
  /** 이 칸부터 시작하는 묶음 이름(「적용된 것」) */
  group?: string;
  /** 칸 이름(없으면 "") */
  label: string;
  /** 칸 안 글(마크다운) */
  body: string;
  /** 표·코드·긴 글 — 폭을 다 쓴다 */
  wide?: boolean;
}

export interface SayPage {
  /** 첫 문장(마크다운 한 줄) */
  title: string;
  /** 첫 문단의 나머지 */
  rest: string;
  tiles: PageTile[];
  /** 끝 문단: 할 일·물음(없으면 "") */
  tail: string;
  /** 끝 문단의 이름(「하실 일」) */
  tailLabel: string;
  /** 「제안」 아래 줄 */
  suggest: string[];
  /** 끝에 홀로 선 주소 */
  link: string | null;
}

export interface FaceOption {
  label: string;
  facts: [string, string][];
}
export interface FaceAsk {
  /** 무엇을 고르나(「왼쪽 패널」) */
  q: string;
  options: FaceOption[];
  /** 원문이 추천한 것 */
  best?: string;
}
/** 그림 재료 — 모두 원문에 있는 말이다 */
export interface SayFace {
  big?: { i: number; text: string }[];
  pair?: { i: number; from: string; to: string }[];
  /** 고를 것(물음마다 하나) */
  asks?: FaceAsk[];
  day?: { at: string; end?: string; name: string }[];
}

type Block = { kind: "para" | "code" | "table" | "head"; text: string } | { kind: "list"; text: string; items: string[]; ordered: boolean };

const ITEM = /^(?:[-*•]|\d+[.)])\s+/;

/** 마크다운을 덩어리로(문단·목록·표·코드·제목). 목록의 들여 쓴 줄은 그 항목에 붙는다 */
export function blocksOf(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "para", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s*(```|~~~)/.test(l)) {
      flush();
      const from = i;
      const fence = l.trim().slice(0, 3);
      for (i++; i < lines.length && !lines[i]!.trim().startsWith(fence); i++);
      out.push({ kind: "code", text: lines.slice(from, i + 1).join("\n") });
    } else if (!l.trim() || /^\s*([-*_])\1{2,}\s*$/.test(l)) flush();
    else if (/^#{1,6}\s+/.test(l)) {
      flush();
      out.push({ kind: "head", text: l.replace(/^#{1,6}\s+/, "").trim() });
    } else if (/^\s*\|/.test(l)) {
      flush();
      const from = i;
      while (i + 1 < lines.length && /^\s*\|/.test(lines[i + 1]!)) i++;
      out.push({ kind: "table", text: lines.slice(from, i + 1).join("\n") });
    } else if (ITEM.test(l)) {
      flush();
      const items = [l];
      // 다음 항목·들여 쓴 줄까지. 빈 줄은 뒤가 다시 항목일 때만 건넌다
      for (; i + 1 < lines.length; i++) {
        const n = lines[i + 1]!;
        if (ITEM.test(n)) items.push(n);
        else if (/^\s+\S/.test(n)) items[items.length - 1] += `\n${n}`;
        else if (!n.trim() && ITEM.test(lines[i + 2] ?? "")) continue;
        else break;
      }
      out.push({ kind: "list", text: items.join("\n"), items: items.map((x) => x.replace(ITEM, "")), ordered: /^\d/.test(l) });
    } else para.push(l);
  }
  flush();
  return out;
}

/** 「**이름:** 글」 → [이름, 글]. 글이 없으면 제목 줄 */
function labelled(s: string): [string, string] | null {
  const m = /^\*\*([^*\n]{1,40}?)\s*[:：]?\*\*\s*[:：]?\s*([\s\S]*)$/.exec(s.trim());
  return m ? [m[1]!.trim(), m[2]!.trim().replace(/^[—–]\s+/, "")] : null;
}

/** 문장 끝(마침표 뒤가 빈칸이나 끝일 때만 — 「1.1초」는 끊지 않는다) */
export function firstSentence(p: string): [string, string] {
  const s = p.replace(/\s*\n\s*/g, " ").trim();
  for (const m of s.matchAll(/[.!?。…]+["'」』)*]*(?=\s|$)/g)) {
    const a = s.slice(0, m.index + m[0].length);
    // 「나. 돌과 한 줄」처럼 묶음 안의 점은 끝이 아니다
    if ((a.match(/[「『(]/g)?.length ?? 0) > (a.match(/[」』)]/g)?.length ?? 0) || /^[^\s]{1,2}\.$/.test(a)) continue;
    return [a, s.slice(a.length).trim()];
  }
  return [s, ""];
}

/** 도구를 쓰기 전에 한 군말(「전문을 읽을게요.」)인가 */
const CHATTER = /(?:게요|겠습니다)[.!…]*$/;
const TAIL_LABEL = /할 일|하실 일|결정|필요|정해|골라|고르실/;
const URL_ONLY = /^<?(https?:\/\/\S+?)>?$/;
const SUGGEST = /^(제안|Suggestions?)$/i;

export function readPage(content: string): SayPage {
  const page: SayPage = { title: "", rest: "", tiles: [], tail: "", tailLabel: "", suggest: [], link: null };
  let bs = blocksOf(content);
  // 앞의 군말은 제목이 아니다(뒤에 글이 더 있을 때만 건너뛴다. 원문 보기에는 그대로 있다)
  for (;;) {
    const b = bs[0];
    if (b?.kind !== "para") break;
    const [a, more] = firstSentence(b.text);
    if (a.length > 60 || !CHATTER.test(a) || (!more && bs.length < 2)) break;
    bs = more ? [{ kind: "para", text: more }, ...bs.slice(1)] : bs.slice(1);
  }
  const last = bs.at(-1);
  const url = last?.kind === "para" ? URL_ONLY.exec(last.text.trim()) : null;
  if (url && bs.length > 1) {
    page.link = url[1]!;
    bs = bs.slice(0, -1);
  }
  // 「제안」 묶음은 끝에 온다
  const si = bs.findIndex((b, i) => (b.kind === "head" || b.kind === "para") && SUGGEST.test(b.text.replace(/[*:：]/g, "").trim()) && bs[i + 1]?.kind === "list");
  if (si >= 0) {
    page.suggest = (bs[si + 1] as Extract<Block, { kind: "list" }>).items.map((x) => x.replace(/\*\*/g, "").trim()).filter(Boolean);
    bs = [...bs.slice(0, si), ...bs.slice(si + 2)];
  }
  const head = bs[0];
  if (head?.kind === "para" && !labelled(head.text)?.[0]) {
    [page.title, page.rest] = firstSentence(head.text);
    bs = bs.slice(1);
  } else if (head?.kind === "head") {
    page.title = head.text;
    bs = bs.slice(1);
  } else if (head?.kind === "para") {
    // 「**프로젝트** `이름`이 …」처럼 이름으로 시작하는 첫 문단
    const [name, body] = labelled(head.text)!;
    if (body) {
      [page.title, page.rest] = firstSentence(/[:：]\*\*|\*\*\s*[:：]/.test(head.text) ? `${name}: ${body}` : body);
      bs = bs.slice(1);
    }
  }
  // 끝 문단: 이름 없는 문단이거나 「하실 일」 같은 이름
  const end = bs.at(-1);
  if (end?.kind === "para" && bs[bs.length - 1] !== undefined && page.title) {
    const l = labelled(end.text);
    if (!l) page.tail = end.text;
    else if (l[1] && TAIL_LABEL.test(l[0])) [page.tailLabel, page.tail] = l;
    if (page.tail) bs = bs.slice(0, -1);
  }
  /** 다음 목록에 붙을 이름과 앞글 */
  let name = "";
  let intro = "";
  const put = (label: string, body: string, wide = false) => page.tiles.push({ label, body, ...(wide ? { wide } : {}) });
  const drop = () => {
    if (intro || name) put(name, intro);
    name = intro = "";
  };
  for (const [i, b] of bs.entries()) {
    const next = bs[i + 1]?.kind;
    if (b.kind === "head") {
      drop();
      name = b.text.replace(/\*\*/g, "");
    } else if (b.kind === "para") {
      const l = labelled(b.text);
      if (l && !l[1]) {
        drop();
        name = l[0];
      } else {
        if (l || intro) drop();
        if (l) name = l[0];
        intro = l ? l[1] : b.text;
        if (next === undefined || next === "para" || next === "head" || (l && next !== "list")) drop();
      }
    } else if (b.kind === "list") {
      const each = b.items.map(labelled);
      if (b.items.length > 1 && each.every((x) => x && x[1])) {
        // 이름 있는 줄은 저마다 한 칸. 앞글은 저 홀로 선다
        const group = intro ? "" : name;
        if (intro) drop();
        name = "";
        const from = page.tiles.length;
        for (const x of each) put(x![0], x![1]);
        if (group) page.tiles[from]!.group = group;
      } else {
        put(name, [intro, b.text].filter(Boolean).join("\n\n"), b.items.length > 6);
        name = intro = "";
      }
    } else {
      put(name, [intro, b.text].filter(Boolean).join("\n\n"), true);
      name = intro = "";
    }
  }
  drop();
  return page;
}

/** 보고 첫 줄에서 「`이름` 세션이」를 뗀다(판 머리에 이름이 이미 있다). 떼고 남는 것이 없으면 그대로 */
export function withoutName(title: string, name: string): string {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const s = title.replace(new RegExp(`^\\s*(?:\\*\\*)?[\`「]?${n}[\`」]?(?:\\*\\*)?\\s*(?:세션)?\\s*(?:이|가|은|는)\\s+`), "").trim();
  return s.length > 4 ? s : title;
}

// ── 그림 재료 검사 ─────────────────────────────

const norm = (s: string) => s.replace(/[*`「」『』"'“”‘’\s,]/g, "").toLowerCase();
/** 글에 그대로 있는가(띄어쓰기·따옴표·쉼표는 보지 않는다). 숫자는 더 긴 숫자의 일부면 아니다 */
export function inText(part: string, text: string): boolean {
  const p = norm(part);
  if (!p) return false;
  const t = norm(text);
  for (let at = t.indexOf(p); at >= 0; at = t.indexOf(p, at + 1)) {
    const inside = /\d/.test(p[0]!) && /\d\.?$/.test(t.slice(0, at));
    if (!inside && !(/\d/.test(p.at(-1)!) && /\d/.test(t[at + p.length] ?? ""))) return true;
  }
  return false;
}
/** 풀어 쓴 말: 숫자는 모두 글에 있고, 두 글자 조각의 절반이 글에 있다 */
export function nearText(part: string, text: string): boolean {
  if (inText(part, text)) return true;
  for (const n of part.match(/\d[\d,.]*/g) ?? []) if (!inText(n.replace(/[.,]$/, ""), text)) return false;
  const p = norm(part);
  const t = norm(text);
  if (p.length < 2) return false;
  let hit = 0;
  for (let i = 0; i < p.length - 1; i++) if (t.includes(p.slice(i, i + 2))) hit++;
  return hit / (p.length - 1) >= 0.5;
}

const str = (v: unknown, max: number): string => {
  const s = typeof v === "string" ? v.replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim() : "";
  return s.length <= max ? s : "";
};
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []) as Record<string, unknown>[];
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const digit = /\d/;

/** 모델 답 → 쓸 수 있는 그림 재료. 원문에 없는 것은 버린다. 남는 것이 없으면 null */
export function cleanFace(raw: unknown, page: SayPage, content: string): SayFace | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: SayFace = {};
  const used = new Set<number>();
  const tile = (i: unknown): PageTile | null => (Number.isInteger(i) && !used.has(i as number) ? (page.tiles[i as number] ?? null) : null);
  const pair: NonNullable<SayFace["pair"]> = [];
  for (const x of list(r["pair"])) {
    const t = tile(x["i"]);
    const from = str(x["from"], 12);
    const to = str(x["to"], 12);
    if (!t || !digit.test(from) || !digit.test(to) || from === to || !inText(from, t.body) || !inText(to, t.body)) continue;
    used.add(x["i"] as number);
    pair.push({ i: x["i"] as number, from, to });
  }
  const big: NonNullable<SayFace["big"]> = [];
  for (const x of list(r["big"])) {
    const t = tile(x["i"]);
    const text = str(x["text"], 12);
    if (!t || !digit.test(text) || !inText(text, `${t.label} ${t.body}`) || big.length >= 4) continue;
    used.add(x["i"] as number);
    big.push({ i: x["i"] as number, text });
  }
  if (pair.length) out.pair = pair;
  if (big.length) out.big = big;
  const asks: FaceAsk[] = [];
  for (const a of list(r["asks"]).slice(0, 3)) {
    const options: FaceOption[] = [];
    for (const o of list(a["options"])) {
      const label = str(o["label"], 28);
      if (!label || !inText(label, content) || options.some((p) => p.label === label)) continue;
      const facts = (Array.isArray(o["facts"]) ? o["facts"] : [])
        .map((f): [string, string] => [str((f as unknown[])?.[0], 16), str((f as unknown[])?.[1], 60)])
        .filter(([k, v]) => k && v && nearText(v, content))
        .slice(0, 3);
      options.push({ label, facts });
    }
    if (options.length < 2 || options.length > 5) continue;
    const best = str(a["best"], 28);
    const q = str(a["q"], 24);
    asks.push({ q: nearText(q, content) ? q : "", options, ...(options.some((o) => o.label === best) && /추천|권해|권합|나아요|낫/.test(content) ? { best } : {}) });
  }
  if (asks.length) out.asks = asks;
  const day = list(r["day"])
    .map((e) => ({ at: str(e["at"], 5), end: str(e["end"], 5), name: str(e["name"], 24) }))
    .filter((e) => HM.test(e.at) && inText(e.at, content) && inText(e.name, content))
    .map((e) => ({ at: e.at, name: e.name, ...(HM.test(e.end) && e.end > e.at && inText(e.end, content) ? { end: e.end } : {}) }))
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .slice(0, 8);
  if (day.length >= 2) out.day = day;
  return Object.keys(out).length ? out : null;
}

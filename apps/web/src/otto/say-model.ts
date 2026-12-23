// PC 대화 한 장의 계산(순수, O-98) — 한 세션의 하루치 보고를 판 하나로 묶고, 물음에 답했는지를 대화에서 읽는다.
// 글을 가르는 규칙과 그림 재료의 꼴은 @otto/shared/say-page (core 와 같은 것).
import { readPage, type FaceAsk, type SayFace, type SayPage } from "@otto/shared/say-page";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import type { CcSession, Message } from "../api.ts";
import { ccSentOf } from "../otto-chat.ts";
import { pageNoteOf } from "../pages/pages-api.ts";
import { dayKey, failureOf, type Turn } from "./conversation-model.ts";

type OttoTurn = Extract<Turn, { kind: "otto" }>;

export interface Bundle {
  key: string;
  host: string;
  sessionId: string;
  /** 오래된 것부터 */
  items: OttoTurn[];
}

/** 보고를 보낸 세션(core runtime 이 meta.source 에 적는다) */
export function sourceOf(m: Pick<Message, "meta">): { host: string; sessionId: string } | null {
  const s = m.meta?.report ? (m.meta.source as { host?: unknown; sessionId?: unknown } | undefined) : undefined;
  return s && typeof s.host === "string" && typeof s.sessionId === "string" ? { host: s.host, sessionId: s.sessionId } : null;
}

export type PageRow = { kind: "turn"; turn: Turn } | { kind: "bundle"; b: Bundle; at: string };

/** 같은 날 같은 세션의 보고는 가장 새 보고 자리에 판 하나로. 실패한 말은 묶지 않는다(눈에 띄어야 한다) */
export function pageRows(turns: readonly Turn[]): PageRow[] {
  const by = new Map<string, Bundle>();
  const keyOf = (x: Turn): string | null => {
    const s = x.kind === "otto" && x.m.status === "complete" && x.m.content.trim() && !failureOf(x.m) ? sourceOf(x.m) : null;
    return s ? `b:${dayKey(x.at)}:${s.host}/${s.sessionId}` : null;
  };
  for (const x of turns) {
    const key = keyOf(x);
    if (!key || x.kind !== "otto") continue;
    const b = by.get(key);
    if (b) b.items.push(x);
    else by.set(key, { key, ...sourceOf(x.m)!, items: [x] });
  }
  const out: PageRow[] = [];
  for (const x of turns) {
    const key = keyOf(x);
    if (!key) out.push({ kind: "turn", turn: x });
    else if (by.get(key)!.items.at(-1) === x) out.push({ kind: "bundle", b: by.get(key)!, at: x.at });
  }
  return out;
}

/** 판 안 보고의 첫 줄에서 뗄 이름들(판 머리에 이미 있다) */
export const namesOf = (s: Pick<CcSession, "name" | "title" | "workspace" | "cwd"> | null | undefined): string[] => (s ? [...new Set([sessionOwnName(s), workspaceName(s)].filter(Boolean))] : []);

export interface Answer {
  /** 고른 보기의 이름들 */
  chosen: string[];
  /** 답한 내 말 */
  m: Message;
}

/**
 * 이 말의 물음에 내가 한 답: 그 뒤 처음 한 내 말. 세션 보고면 그 세션에 바로 보낸 말, OTTO 의 말이면 OTTO 에게 한 말.
 * 다음 보고(until) 뒤에 보낸 말은 이 물음의 답이 아니다.
 */
export function answerOf(m: Message, asks: readonly FaceAsk[] | undefined, all: readonly Message[], until?: string): Answer | null {
  const src = sourceOf(m);
  for (const x of all) {
    if (x.role !== "user" || x.createdAt <= m.createdAt || (until && x.createdAt >= until)) continue;
    const to = ccSentOf(x.meta);
    if (src ? !(to && to.host === src.host && to.sessionId === src.sessionId) : to) continue;
    return { m: x, chosen: (asks ?? []).flatMap((a) => a.options.filter((o) => x.content.includes(`「${o.label}」`)).map((o) => o.label)) };
  }
  return null;
}

/** 이 말이 내 답을 기다리나: 고를 것이 있고(그림 재료 또는 「결정하실 것」), 아직 답이 없고, 세션 화면에서 말을 건 적도 없을 때 */
export function waitsMe(m: Message, face: SayFace | undefined, answer: Answer | null, session?: Pick<CcSession, "lastPromptAt" | "state"> | null): boolean {
  if (answer || session?.state === "ended") return false;
  if (session?.lastPromptAt && session.lastPromptAt > m.createdAt) return false;
  return !!face?.asks?.length || /결정|정해|골라|고르실/.test(readPage(m.content).tailLabel); // i18n-ignore — 한국어 보고의 꼴
}

/** 고른 것 → 보낼 글 */
export function answerText(asks: readonly FaceAsk[], picked: readonly (string | undefined)[], line: (q: string, label: string) => string): string {
  return asks.flatMap((a, i) => (picked[i] ? [line(a.q, picked[i]!)] : [])).join("\n");
}

export interface Jump {
  key: string;
  /** 데려갈 말 */
  id: string;
  kind: "briefing" | "session" | "me";
  at: string;
  /** 내 말의 앞머리 */
  text?: string;
  b?: Bundle;
}
/** 오늘 건너뛰기: 마지막 날의 브리핑 · 세션 · 내 말(최근 넷). 갈 곳이 셋이 안 되면 없다 */
export function jumpsOf(rows: readonly PageRow[]): Jump[] {
  const atOf = (r: PageRow) => (r.kind === "bundle" ? r.at : r.turn.at);
  const last = rows.at(-1);
  if (!last) return [];
  const day = dayKey(atOf(last));
  const left: Jump[] = [];
  const mine: Jump[] = [];
  for (const r of rows) {
    if (dayKey(atOf(r)) !== day) continue;
    if (r.kind === "bundle") left.push({ key: r.b.key, id: r.b.items.at(-1)!.id, kind: "session", at: r.at, b: r.b });
    else if (r.turn.kind === "otto" && r.turn.m.meta?.briefing) left.push({ key: r.turn.id, id: r.turn.id, kind: "briefing", at: r.turn.at });
    else if (r.turn.kind === "me") mine.push({ key: r.turn.id, id: r.turn.id, kind: "me", at: r.turn.at, text: r.turn.m.content.replace(/\s+/g, " ").trim().slice(0, 40) });
  }
  const all = [...left, ...mine.slice(-4)];
  return all.length >= 3 ? all : [];
}

/** 제목 크기: 짧으면 28, 길면 20 */
export const titleSize = (title: string): "big" | "mid" => (title.replace(/[*`]/g, "").length <= 44 ? "big" : "mid");
/** 붙인 자리만 알리는 짧은 말(「받았어 — …」)은 작게 */
export const isQuiet = (m: Message, page: SayPage): boolean => !!pageNoteOf(m.meta) && !page.tiles.length && m.content.length < 80;

/** 전과 후 막대의 길이(%). 단위가 다르거나 수가 아니면 null — 막대 없이 글자만 */
export function barsOf(from: string, to: string): [number, number] | null {
  const read = (s: string) => /^(약\s*)?([\d,]+(?:\.\d+)?)\s*(.*)$/.exec(s.trim()); // i18n-ignore — 숫자 앞 낱말
  const [a, b] = [read(from), read(to)];
  if (!a || !b || a[3] !== b[3]) return null;
  const [x, y] = [Number(a[2]!.replace(/,/g, "")), Number(b[2]!.replace(/,/g, ""))];
  const top = Math.max(x, y);
  return top > 0 ? [Math.round((x / top) * 100), Math.round((y / top) * 100)] : null;
}

/** 고를 것 카드로 이미 보이는 칸(「1 한 달 판」)인가 — 같은 글을 두 번 놓지 않는다. 원문은 「글로 보기」에 있다 */
export const isOptionTile = (label: string, asks: readonly FaceAsk[] | undefined): boolean => {
  const own = label.replace(/^\d+[.)]?\s+/, "").trim();
  return !!own && !!asks?.some((a) => a.options.some((o) => o.label === own && o.facts.length > 0));
};

const min = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
export interface DaySlot {
  at: string;
  end?: string;
  name: string;
  left: number;
  width: number;
  lane: number;
}
/** 하루 눈금: 첫 일정 한 시간 앞부터 끝난 뒤 한 시간까지. 이름표가 겹치면 아래 줄로. 끝을 모르면 한 시간으로 그린다(칸에 끝 시각은 적지 않는다) */
export function daySlots(day: NonNullable<SayFace["day"]>): { from: number; to: number; slots: DaySlot[]; lanes: number } {
  const from = Math.max(0, Math.floor(min(day[0]!.at) / 60) - 1);
  const to = Math.min(24, Math.max(from + 4, Math.ceil(Math.max(...day.map((e) => (e.end ? min(e.end) : min(e.at) + 60))) / 60) + 1));
  const pct = (m: number) => ((m - from * 60) / ((to - from) * 60)) * 100;
  const ends: number[] = [];
  const slots = day.map((e) => {
    const left = pct(min(e.at));
    const width = Math.min(100 - left, Math.max(14, pct(e.end ? min(e.end) : min(e.at) + 60) - left));
    let lane = ends.findIndex((x) => x <= left);
    if (lane < 0) lane = ends.length;
    ends[lane] = left + width;
    return { ...e, left, width, lane };
  });
  return { from, to, slots, lanes: ends.length };
}

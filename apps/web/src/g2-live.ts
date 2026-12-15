// 앱에서 안경 실시간 보기(2026-11-12 사용자 「g2가 켜져 있고 음성이 들어오고 있을 때 모모앱에서도 실시간으로 힌트를 보고 인식되는 자막도 보는 화면 —
// 앱 화면은 훨씬 크니까 더 많은 정보를」): core GET /api/g2/live(SSE — core g2/live-feed.ts·api/g2.ts)를 받아 화면 상태로 접는 순수 함수.
// 처음 「snapshot」(지금 대화 확정 문장·힌트·말하는 중 자막·요점·상황·곡) → 「live」 하나씩 → 「state」 몇 초마다(마이크·배터리).
// 스냅숏과 live 가 겹쳐 올 수 있어(core 가 구독을 먼저 걸고 스냅숏을 만든다) 확정 문장·힌트는 번호로 거른다.
// 화면은 g2-live-view.tsx, 「듣는 중」 줄은 LiveNowLink(홈·들은 것 첫 화면).
import { t as tr } from "./i18n.ts";

/** core 와 같은 모양(core g2/live-feed.ts LiveCaption) */
export interface LiveCaption {
  id: number;
  at: string;
  endAt?: string;
  text: string;
  final: boolean;
  speaker?: string;
  lang?: string;
  stream?: number;
  ko?: string;
}

export type HintShown = "glasses" | "off" | "offline" | "late";

export interface LiveHint {
  id: number;
  scene: string;
  head?: string;
  kind: string;
  title: string;
  quote: string;
  due: string | null;
  dueTime: string | null;
  saidAt: string;
  createdAt: string;
  shown: HintShown | null;
  shownAt: string | null;
  /** 안경이 그렸다고 알린 때(플러그인 hint.glass — 이 화면을 연 뒤에만 안다) */
  glassAt?: string | null;
}

export interface LiveWait {
  key: string;
  scene: string;
  head?: string;
  kind: string;
  title: string;
  quote: string;
  saidAt: string;
}

export interface LiveState {
  deviceId: string;
  /** 마이크 종류(core MicKind — 옛 core 는 안 줌) */
  kind?: "glasses" | "phone" | "external";
  /** 지금 듣는 마이크(O-25 고르기 — 옛 core 는 안 줌) */
  heard?: boolean;
  connectedAt: string;
  lastFrameAt: string | null;
  micOn: boolean | null;
  micHold: "case" | "off" | null;
  battery: number | null;
  glasses: string | null;
  percent: number | null;
  translate: boolean;
  /** 회의록 쓰기 켬 — 기능이 없으면 null, 옛 core 는 안 준다(undefined) */
  liveNotes?: boolean | null;
}

/** 실시간 회의록·대화록(2026-11-16, core g2/live-notes.ts LiveNotes 와 같은 모양) */
export interface LiveNotes {
  conversationId: number;
  kind: "meeting" | "talk";
  title: string;
  summary: string;
  topics: { title: string; points: string[] }[];
  decisions: string[];
  todos: { who: string | null; what: string; due: string | null }[];
  questions: string[];
  startedAt: string;
  at: string;
  lines: number;
  ended: boolean;
}

/** 칸 이름: 회의면 「회의록」, 그 밖의 대화면 「대화 요약」(2026-12-15 사용자 — 옛 「대화록」) */
export const notesName = (kind: LiveNotes["kind"] | null | undefined): string => (kind === "meeting" ? tr("heard.notesMeeting") : kind === "talk" ? tr("heard.notesTalk") : tr("heard.notesOther"));

/** 대화 정리의 이름 — 회의면 「회의록」, 아니면 「대화 요약」. 대화 지면·하루 지면 줄·듣는 판이 모두 이것을 쓴다 */
export const summaryName = (meeting: boolean): string => (meeting ? tr("heard.notesMeeting") : tr("heard.notesTalk"));

/** 기록 → 붙여 넣을 글(마크다운) — core notesMarkdown 과 같은 모양 */
export function notesMarkdown(n: Pick<LiveNotes, "kind" | "title" | "summary" | "topics" | "decisions" | "todos" | "questions">): string {
  const out: string[] = [`# ${n.title || notesName(n.kind)}`];
  if (n.summary) out.push("", n.summary);
  for (const t of n.topics) out.push("", `## ${t.title}`, ...t.points.map((p) => `- ${p}`));
  if (n.decisions.length) out.push("", `## ${tr("heard.notesDecisions")}`, ...n.decisions.map((d) => `- ${d}`));
  if (n.todos.length) out.push("", `## ${tr("heard.notesTodos")}`, ...n.todos.map((t) => `- ${t.who ? `${t.who}: ` : ""}${t.what}${t.due ? ` (${t.due})` : ""}`));
  if (n.questions.length) out.push("", `## ${tr("heard.notesQuestions")}`, ...n.questions.map((q) => `- ${q}`));
  return out.join("\n");
}

/** 영어 답 표현(2026-11-17, core g2/reply-phrases.ts ReplyPhrases 와 같은 모양) — 영어 물음에 쓸 쉬운 답 문장 틀 */
export interface ReplyPhrases {
  conversationId: number;
  segmentId: number;
  question: string;
  questionKo: string;
  phrases: { en: string; ko: string; example: string }[];
  at: string;
}

export interface LiveDevice extends LiveState {
  conversation: { id: number; startedAt: string; endedAt: string } | null;
  captions: LiveCaption[];
  hints: LiveHint[];
  interim: LiveCaption | null;
  interimKo: { id: number; ko: string } | null;
  recap: { lines: string[]; at: string } | null;
  /** 실시간 회의록·대화록 — 옛 core 는 안 준다(undefined) */
  notes?: LiveNotes | null;
  /** 영어 답 표현 — 옛 core 는 안 준다(undefined) */
  phrases?: ReplyPhrases | null;
  situation: { text: string; at: string } | null;
  song: string;
  waits: LiveWait[];
}

export interface LiveSnapshot {
  at: string;
  devices: LiveDevice[];
}

export type LiveEvent =
  | { t: "caption"; deviceId: string; c: LiveCaption }
  | { t: "translation"; deviceId: string; id: number; at: string; ko: string; stage: string }
  | { t: "hint"; deviceId: string; h: LiveHint; key: string }
  | { t: "hint_wait"; deviceId: string; w: LiveWait }
  | { t: "hint_glass"; deviceId: string; id: number; at: string | null }
  | { t: "recap"; deviceId: string; lines: string[]; at: string }
  | { t: "notes"; deviceId: string; notes: LiveNotes | null }
  | { t: "phrases"; deviceId: string; phrases: ReplyPhrases | null }
  | { t: "situation"; deviceId: string; text: string; at: string }
  | { t: "song"; deviceId: string; text: string };

/** 화면 상태: 아직 못 받음(null) · 붙은 안경 없음(device null) · 안경 하나(여럿이면 마지막 소리가 가장 최근인 것) */
export interface LiveModel {
  device: LiveDevice | null;
  /** 상태(state)에 보이는 기기 번호 — 스냅숏에 없던 기기가 붙으면 화면이 다시 붙어 새 스냅숏을 받는다 */
  seen: string[];
}

/** 화면에 남기는 확정 문장 상한(긴 회의 — 앞부분은 대화 상세에서) */
export const MAX_CAPTIONS = 1000;
export const G2_LIVE_URL = "/api/g2/live";

const lastFrame = (d: LiveState) => (d.lastFrameAt ? Date.parse(d.lastFrameAt) : 0);

/** 여러 마이크가 붙어 있으면 지금 듣는 것(O-25 heard), 없으면 마지막 소리가 가장 최근인 것 */
export function pickDevice<T extends LiveState>(ds: readonly T[]): T | null {
  const heard = ds.find((d) => d.heard);
  if (heard) return heard;
  return ds.reduce<T | null>((a, d) => (!a || lastFrame(d) > lastFrame(a) ? d : a), null);
}

export function fromSnapshot(s: LiveSnapshot): LiveModel {
  const d = pickDevice(s.devices);
  return { device: d ? { ...d, captions: d.captions.slice(-MAX_CAPTIONS) } : null, seen: s.devices.map((x) => x.deviceId) };
}

const sameCaption = (a: LiveCaption, b: LiveCaption) => (a.id === b.id && a.at === b.at) || (a.at === b.at && a.text === b.text);

/** live 하나 접기 — 다른 기기 것은 버린다 */
export function applyEvent(m: LiveModel, e: LiveEvent): LiveModel {
  const d = m.device;
  if (!d || e.deviceId !== d.deviceId) return m;
  const set = (patch: Partial<LiveDevice>): LiveModel => ({ ...m, device: { ...d, ...patch } });
  switch (e.t) {
    case "caption": {
      const c = e.c;
      if (!c.final) return set({ interim: c, interimKo: d.interimKo && d.interimKo.id === c.id ? d.interimKo : null });
      const clear = !d.interim || d.interim.id === c.id;
      // 말하는 중 번역이 있었으면 확정 문장에 바로 붙여 둔다(다듬은 번역이 오면 바뀜)
      const ko = clear && d.interimKo && d.interimKo.id === c.id ? d.interimKo.ko : undefined;
      if (!c.text.trim()) return clear ? set({ interim: null, interimKo: null }) : m;
      if (d.captions.some((x) => sameCaption(x, c))) return clear ? set({ interim: null, interimKo: null }) : m;
      const captions = [...d.captions, ko && !c.ko ? { ...c, ko } : c].slice(-MAX_CAPTIONS);
      return set({ captions, ...(clear ? { interim: null, interimKo: null } : {}) });
    }
    case "translation": {
      const i = d.captions.findLastIndex((x) => x.id === e.id && x.at === e.at);
      if (i >= 0) {
        // 확정된 문장에는 partial 을 쓰지 않는다(늦게 온 partial 이 다듬은 번역을 덮지 않게)
        if (e.stage === "partial") return m;
        const captions = d.captions.slice();
        captions[i] = { ...captions[i]!, ko: e.ko };
        return set({ captions });
      }
      if (d.interim && d.interim.id === e.id) return set({ interimKo: { id: e.id, ko: e.ko } });
      return m;
    }
    case "hint": {
      const at = d.hints.findIndex((h) => h.id === e.h.id);
      const hints = at >= 0 ? d.hints.map((h, i) => (i === at ? { ...h, ...e.h, glassAt: h.glassAt ?? e.h.glassAt ?? null } : h)) : [...d.hints, e.h];
      return set({ hints, waits: d.waits.filter((w) => w.key !== e.key) });
    }
    case "hint_wait":
      return d.waits.some((w) => w.key === e.w.key) ? m : set({ waits: [...d.waits, e.w] });
    case "hint_glass":
      return d.hints.some((h) => h.id === e.id) ? set({ hints: d.hints.map((h) => (h.id === e.id ? { ...h, glassAt: e.at ?? new Date().toISOString() } : h)) }) : m;
    case "recap":
      return set({ recap: { lines: e.lines, at: e.at } });
    case "notes":
      return set({ notes: e.notes });
    case "phrases":
      return set({ phrases: e.phrases });
    case "situation":
      return set({ situation: { text: e.text, at: e.at } });
    case "song":
      return set({ song: e.text });
    default:
      return m;
  }
}

/** state(몇 초마다): 그 기기 상태만 바꾼다. 그 기기가 빠졌으면 device 를 비운다(끊김) */
export function applyStates(m: LiveModel, devices: readonly LiveState[]): LiveModel {
  const seen = devices.map((x) => x.deviceId);
  const d = m.device;
  if (!d) return { ...m, seen };
  const s = devices.find((x) => x.deviceId === d.deviceId);
  if (!s) return { device: null, seen };
  return { device: { ...d, ...s }, seen };
}

/** 보여 줄 안경이 없는데 상태에 안경이 보이나 — 스냅숏 뒤에 붙었다(다시 붙어 새 스냅숏을 받을 때) */
export function needsResync(m: LiveModel): boolean {
  return !m.device && m.seen.length > 0;
}

// ───────── 보이는 글 ─────────

/** 화자 그림(안경 플러그인 icon.ts SPEAKER_ICONS 와 같은 차례: 토끼·고양이·곰·병아리·개·돼지·개구리·쥐·여우·판다) */
export const SPEAKER_ANIMALS = ["🐰", "🐱", "🐻", "🐤", "🐶", "🐷", "🐸", "🐭", "🦊", "🐼"] as const;

/** 화자 번호 → 그림 번호(플러그인 speakerIcon 과 같은 셈: 숫자면 n-1, 아니면 글자 합) */
export function speakerIndex(speaker: string | undefined): number | null {
  if (!speaker) return null;
  const n = Number.parseInt(speaker, 10);
  const i = Number.isFinite(n) && n > 0 ? n - 1 : [...speaker].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  return i % SPEAKER_ANIMALS.length;
}

/** 화자가 바뀌었나(연결 번호가 다르면 같은 번호여도 다른 사람일 수 있다 — 안경 줄바꿈과 같은 기준) */
export function isTurn(prev: LiveCaption | undefined, c: LiveCaption): boolean {
  return !prev || prev.speaker !== c.speaker || prev.stream !== c.stream;
}

/** 외국어 문장(번역을 나란히 보여 줄 것) */
export const isForeign = (c: Pick<LiveCaption, "lang">) => !!c.lang && c.lang !== "ko";

// 읽을 때마다 지금 언어(getter)
const SCENE_NAME: Record<string, string> = {
  get commitment() { return tr("heard.sceneCommitment"); },
  get curious() { return tr("heard.sceneCurious"); },
  get schedule() { return tr("heard.sceneSchedule"); },
  get song() { return tr("heard.sceneSong"); },
  momo: "OTTO",
  deadline: "OTTO",
  leave: "OTTO",
  get phrase() { return tr("heard.scenePhrase"); },
};

/** 영어 답 표현의 안경 카드(장면 phrase) — 앱에서는 「영어 답 표현」 칸이 따로 보여 주므로 힌트 칸에서는 뺀다 */
export const listedHints = <T extends { scene: string }>(hints: readonly T[]): T[] => hints.filter((h) => h.scene !== "phrase");

/** 힌트 종류 이름: core 가 준 안경 머리글이 먼저, 없으면 장면 이름 */
export function hintLabel(h: Pick<LiveHint, "scene" | "head">): string {
  return h.head || SCENE_NAME[h.scene] || tr("heard.hint");
}

const hms = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
export const hm = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

/** 힌트가 안경에 어떻게 됐나 */
export function shownText(h: Pick<LiveHint, "shown" | "shownAt" | "glassAt">): string {
  if (h.glassAt) return tr("heard.shownOnGlassesAt", { time: hms(h.glassAt) });
  switch (h.shown) {
    case "glasses":
      return h.shownAt ? tr("heard.sentToGlassesAt", { time: hms(h.shownAt) }) : tr("heard.sentToGlasses");
    case "off":
      return tr("heard.glassHintsOff");
    case "offline":
      return tr("heard.glassOffline");
    case "late":
      return tr("heard.glassLate");
    default:
      return "";
  }
}

/** 기한 글: 「11월 14일 15:00까지」 — 없으면 빈 글 */
export function dueText(h: Pick<LiveHint, "due" | "dueTime">): string {
  if (!h.due) return "";
  const [, mo, da] = h.due.split("-").map(Number);
  return `${tr("heard.dueDate", { mo: mo ?? "", da: da ?? "" })}${h.dueTime ? ` ${h.dueTime}` : ""}`;
}

/** 길이 「23분」·「1시간 5분」 */
export function took(fromIso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 60_000));
  return m < 60 ? tr("heard.mins", { n: m }) : tr("heard.hoursMins", { h: Math.floor(m / 60), m: m % 60 });
}

/** 마이크 상태: 듣는 중 · 멈춤(벗음·케이스) · 소리 안 옴 */
export function micText(d: Pick<LiveState, "micOn" | "micHold" | "lastFrameAt">, now: number): { text: string; tone: "on" | "warn" | "off" } {
  if (d.micOn === false) return { text: d.micHold === "case" ? tr("heard.micPausedCase") : d.micHold === "off" ? tr("heard.micPausedOff") : tr("heard.micPaused"), tone: "off" };
  const fresh = !!d.lastFrameAt && now - Date.parse(d.lastFrameAt) < 30_000;
  return fresh ? { text: tr("heard.listening"), tone: "on" } : { text: tr("heard.noSound"), tone: "warn" };
}

/** 위 상태 줄: 「14:02부터 23분 · 배터리 72% · 받은 소리 98%」 — 아는 것만 */
export function statusParts(d: LiveDevice, now: number): string[] {
  const from = d.conversation?.startedAt ?? null;
  return [
    from ? tr("heard.thisTalkSince", { time: hm(from), took: took(from, now) }) : tr("heard.connectedAt", { time: hm(d.connectedAt) }),
    d.battery !== null ? tr("heard.battery", { n: d.battery }) : "",
    d.glasses && d.glasses !== "connected" ? tr("heard.glassesPhone", { state: d.glasses === "disconnected" ? tr("heard.cut") : d.glasses }) : "",
    d.percent !== null && d.percent < 95 ? tr("heard.audioReceived", { n: d.percent >= 99.95 ? 100 : d.percent.toFixed(0) }) : "",
    d.translate ? tr("heard.translateOn") : "",
  ].filter(Boolean);
}

// ───────── 듣는 판의 「지금 돕는 말」 칸(2026-12-15 사용자 「안경 화면처럼 실시간 자막 영역·힌트 영역·답 힌트」) ─────────

/** 답 표현·힌트·상황이 「지금」으로 보이는 시간 — 넘으면 칸을 접는다(조용할 때 빈 칸이 남지 않게, O-59) */
export const CUE_FRESH_MS = 3 * 60_000;
/** 상황 한 줄은 조금 더 오래(core 가 몇 분마다 새로 쓴다) */
export const SITUATION_FRESH_MS = 6 * 60_000;

export interface LiveCues {
  /** 영어 물음에 쓸 답 틀(지금 대화의 마지막 물음) */
  reply: ReplyPhrases | null;
  /** 가장 새 힌트(안경 카드 — 장면 phrase 는 reply 가 맡는다) 또는 안경 차례를 기다리는 힌트 */
  hint: { scene: string; head: string; title: string; quote: string; due: string | null; dueTime: string | null; saidAt: string; waiting: boolean } | null;
  situation: string | null;
  song: string | null;
}

const fresh = (iso: string | null | undefined, now: number, ms: number) => !!iso && now - Date.parse(iso) < ms;

/** 지금 보일 돕는 말(순수) — 오래된 것은 뺀다. 아무것도 없으면 모두 null(칸을 그리지 않는다) */
export function liveCues(d: Pick<LiveDevice, "phrases" | "hints" | "waits" | "situation" | "song" | "conversation"> | null, now: number): LiveCues {
  if (!d) return { reply: null, hint: null, situation: null, song: null };
  const p = d.phrases ?? null;
  const reply = p && p.phrases.length > 0 && fresh(p.at, now, CUE_FRESH_MS) && (!d.conversation || p.conversationId === d.conversation.id) ? p : null;
  const h = listedHints(d.hints)
    .filter((x) => fresh(x.saidAt, now, CUE_FRESH_MS))
    .reduce<LiveHint | null>((a, x) => (!a || x.saidAt > a.saidAt ? x : a), null);
  const w = listedHints(d.waits)
    .filter((x) => fresh(x.saidAt, now, CUE_FRESH_MS))
    .reduce<LiveWait | null>((a, x) => (!a || x.saidAt > a.saidAt ? x : a), null);
  const hint =
    w && (!h || w.saidAt > h.saidAt)
      ? { scene: w.scene, head: w.head ?? "", title: w.title, quote: w.quote, due: null, dueTime: null, saidAt: w.saidAt, waiting: true }
      : h
        ? { scene: h.scene, head: h.head ?? "", title: h.title, quote: h.quote, due: h.due, dueTime: h.dueTime, saidAt: h.saidAt, waiting: false }
        : null;
  const situation = d.situation && d.situation.text.trim() && fresh(d.situation.at, now, SITUATION_FRESH_MS) ? d.situation.text.trim() : null;
  return { reply, hint, situation, song: d.song?.trim() || null };
}

export const hasCues = (c: LiveCues): boolean => !!(c.reply || c.hint || c.situation || c.song);

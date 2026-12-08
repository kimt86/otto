// 들은 대화 카드(research/2026-10-24-대화기록/계획.md 「1단계 계약」·시안 L)의 순수 계산 — 화면(talks-view.tsx)과 시험이 같이 쓴다.
// 종류 이름·시각 글·줄 표시·고르기·보내기 단추 글·고친 값 비교·날짜별 묶기·종류 칩 수·옛 core(404) 가림.
import type { CardItem, ItemEdit, NanalogHint, SendTarget, TalkCard, TalkKind } from "./api.ts";
import type { SayPart } from "./talk-lines.ts";
import type { IconName } from "./ui/icon.tsx";

/** 종류 이름(research/2026-10-26-대화일기/계획.md U-D2 — 보이는 이름만 바꿈). name 은 칩·배지, long 은 화면 읽기·제목 */
export const KIND: Record<TalkKind, { name: string; long: string; icon: IconName }> = {
  meeting: { name: "회의", long: "회의", icon: "users" },
  work: { name: "업무", long: "업무", icon: "briefcase" },
  call: { name: "전화", long: "전화", icon: "phone" },
  errand: { name: "바깥 일", long: "바깥 일", icon: "pin" },
  family: { name: "일상", long: "일상", icon: "home" },
  other: { name: "그 밖", long: "그 밖", icon: "chat" },
};
export const KIND_ORDER: readonly TalkKind[] = ["meeting", "work", "call", "errand", "family", "other"];
/** 모르는 종류(새 core 가 더 보낸 것)는 「그 밖」으로 */
export const kindOf = (k: string): TalkKind => (k in KIND ? (k as TalkKind) : "other");

/** 보낼 곳별 단추 글과 보낸 뒤 글 */
export const TARGET: Record<SendTarget, { put: string; done: string; icon: IconName }> = {
  tasks: { put: "할 일에 넣기", done: "할 일에 넣음", icon: "check" },
  calendar: { put: "캘린더에 넣기", done: "캘린더에 넣음", icon: "calendar" },
  nanalog: { put: "나날로그로 보내기", done: "나날로그에 보냄", icon: "book" },
  minutes: { put: "회의록 저장", done: "회의록 저장함", icon: "file" },
};
export const NANALOG_HINTS: readonly NanalogHint[] = ["일기", "가계부", "메모"];

export type Group = "todos" | "events" | "nanalog";
/** 무리의 기본 보낼 곳 */
export const GROUP_TARGET: Record<Group, SendTarget> = { todos: "tasks", events: "calendar", nanalog: "nanalog" };

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const KST_MS = 9 * 3600_000;
const kst = (ms: number) => new Date(ms + KST_MS);
/** 한국 날짜 YYYY-MM-DD */
export const kstDay = (ms: number) => kst(ms).toISOString().slice(0, 10);
const hm = (ms: number) => kst(ms).toISOString().slice(11, 16);

/** "2026-10-28" → "10/28(수)" */
export function dayShort(ymd: string): string {
  const t = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(t.getTime())) return ymd;
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()}(${DAYS[t.getUTCDay()]})`;
}

/** 길이 글: 29분 · 1시간 · 1시간 5분 */
export function durationText(min: number): string {
  const m = Math.max(1, Math.round(min));
  if (m < 60) return `${m}분`;
  return m % 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${Math.floor(m / 60)}시간`;
}

/** 카드 머리 시각: "10:12–10:41 · 29분" / "어제 10:00–10:48 · 48분" / "10/22(목) 09:00–09:30 · 30분" */
export function cardWhen(c: Pick<TalkCard, "startedAt" | "endedAt" | "durationMin">, now: number): string {
  const s = Date.parse(c.startedAt);
  const e = Date.parse(c.endedAt);
  const d = kstDay(s);
  const today = kstDay(now);
  const yday = kstDay(Date.parse(`${today}T12:00:00Z`) - 86_400_000);
  const day = d === today ? "" : d === yday ? "어제 " : `${dayShort(d)} `;
  return `${day}${hm(s)}–${hm(e)}, ${durationText(c.durationMin)}`;
}

/** 날짜 묶음 머리: "오늘 · 10/24(토)" / "어제 · 10/23(금)" / "10/22(목)" */
export function dayHead(ymd: string, now: number): string {
  const today = kstDay(now);
  const yday = kstDay(Date.parse(`${today}T12:00:00Z`) - 86_400_000);
  return ymd === today ? `오늘, ${dayShort(ymd)}` : ymd === yday ? `어제, ${dayShort(ymd)}` : dayShort(ymd);
}

/** 줄 아래 작은 글: 할 일은 기한, 일정은 날짜·시각 */
export function itemMeta(x: Pick<CardItem, "due" | "time">, group: Group): string {
  if (group === "todos") {
    if (!x.due) return x.time ? `기한 없음, ${x.time}` : "기한 없음";
    return `${dayShort(x.due)}${x.time ? ` ${x.time}` : ""}까지`;
  }
  if (!x.due) return x.time ? `날짜 없음, ${x.time}` : "날짜 없음";
  return x.time ? `${dayShort(x.due)} ${x.time}` : `${dayShort(x.due)}, 시각 없음`;
}

/** 보낼 수 있는 줄(아직 안 보냄). 실패한 줄은 「다시 보내기」로 따로 */
export const isNew = (x: CardItem) => x.status === "new";
export const isDone = (x: CardItem) => x.status === "sent";

/** 처음 고름: 아직 안 보낸 줄은 모두 고른 채로 */
export function initialPicks(c: TalkCard): Set<string> {
  return new Set([...c.todos, ...c.events, ...c.nanalog].filter(isNew).map((x) => x.key));
}
/** 고름 하나 켜고 끄기(새 Set) */
export function togglePick(picks: ReadonlySet<string>, key: string): Set<string> {
  const n = new Set(picks);
  if (n.has(key)) n.delete(key);
  else n.add(key);
  return n;
}
/** 카드가 새로 오면: 이미 보낸 줄은 빼고, 새로 생긴(처음 보는) 줄은 고른 채로. 사용자가 뺀 줄은 그대로 뺀 채 */
export function mergePicks(picks: ReadonlySet<string>, prev: TalkCard | null, next: TalkCard): Set<string> {
  const seen = new Set(prev ? [...prev.todos, ...prev.events, ...prev.nanalog].map((x) => x.key) : []);
  const out = new Set<string>();
  for (const x of [...next.todos, ...next.events, ...next.nanalog]) {
    if (!isNew(x)) continue;
    if (picks.has(x.key) || !seen.has(x.key)) out.add(x.key);
  }
  return out;
}
/** 무리 아래 단추가 보낼 줄: 고른 것 중 아직 안 보낸 것 */
export const picked = (items: CardItem[], picks: ReadonlySet<string>) => items.filter((x) => isNew(x) && picks.has(x.key));
/** "할 일에 넣기 2개"(0 이면 수 없이) */
export const sendLabel = (target: SendTarget, n: number) => `${TARGET[target].put}${n > 0 ? ` ${n}개` : ""}`;

/** 보낸 줄의 글: "할 일에 넣음 ✓" (보낸 곳을 모르면 무리 기본) */
export function sentText(x: CardItem, group: Group | "minutes"): string {
  const t = x.target ?? (group === "minutes" ? "minutes" : GROUP_TARGET[group]);
  return `${TARGET[t].done} ✓`;
}
/** 보낸 곳 표시가 문서 주소면 링크로 */
export const isLink = (s: string | null | undefined): s is string => !!s && /^https:\/\/\S+$/.test(s);

/** 접힌 카드 아래 수 알약: 남은 것은 흐리게, 다 보낸 무리는 초록 ✓, 실패는 빨강 */
export function cardCounts(c: TalkCard): { key: string; text: string; tone: "plain" | "done" | "bad" }[] {
  const out: { key: string; text: string; tone: "plain" | "done" | "bad" }[] = [];
  const group = (key: string, name: string, xs: CardItem[]) => {
    if (xs.length === 0) return;
    const bad = xs.filter((x) => x.status === "failed").length;
    const left = xs.filter((x) => x.status === "new" || x.status === "sending").length;
    if (left > 0) out.push({ key, text: `${name} ${left}`, tone: "plain" });
    else if (bad === 0) out.push({ key, text: `${name} ✓`, tone: "done" });
    if (bad > 0) out.push({ key: `${key}-bad`, text: `${name} 못 보냄 ${bad}`, tone: "bad" });
  };
  group("todos", "할 일", c.todos);
  group("events", "일정", c.events);
  group("nanalog", "나날로그", c.nanalog);
  if (c.minutesDoc) group("minutes", "회의록", [c.minutesDoc]);
  return out;
}

/** 고치기 시트의 값 */
export interface EditForm {
  title: string;
  due: string;
  time: string;
  target: SendTarget;
  text: string;
  kindHint: NanalogHint;
}
export function formOf(x: CardItem, group: Group): EditForm {
  return {
    title: x.title,
    due: x.due ?? "",
    time: x.time ?? "",
    target: x.target ?? GROUP_TARGET[group],
    text: x.text ?? x.title,
    kindHint: x.kindHint ?? "메모",
  };
}
/** 바뀐 칸만 edit 로(하나도 안 바뀌면 undefined). 빈 날짜·시각은 null(지움) */
export function editOf(x: CardItem, group: Group, f: EditForm): ItemEdit | undefined {
  const e: ItemEdit = {};
  if (group === "nanalog") {
    const text = f.text.trim();
    if (text && text !== (x.text ?? x.title)) e.text = text;
    if (f.kindHint !== (x.kindHint ?? "메모")) e.kindHint = f.kindHint;
  } else {
    const title = f.title.trim();
    if (title && title !== x.title) e.title = title;
    const due = f.due || null;
    if (due !== x.due) e.due = due;
    const time = f.time || null;
    if (time !== x.time) e.time = time;
  }
  return Object.keys(e).length ? e : undefined;
}
/** 시트에서 보낼 수 있나(제목·글이 비면 못 보냄) */
export const formReady = (group: Group, f: EditForm) => (group === "nanalog" ? f.text.trim().length > 0 : f.title.trim().length > 0);

/** 근거 문장 번호 → 그 문장(카드 refs 에서) */
export function refOf(c: Pick<TalkCard, "refs">, ids: number[]): TalkCard["refs"][number] | null {
  for (const id of ids) {
    const r = c.refs.find((x) => x.id === id);
    if (r) return r;
  }
  return null;
}
export const refTime = (iso: string) => hm(Date.parse(iso));

/** 목록(새 것부터)을 시작한 한국 날짜로 묶는다 — 순서는 그대로 */
export function byDay(cards: TalkCard[]): { day: string; cards: TalkCard[] }[] {
  const out: { day: string; cards: TalkCard[] }[] = [];
  for (const c of cards) {
    const d = kstDay(Date.parse(c.startedAt));
    const last = out.at(-1);
    if (last?.day === d) last.cards.push(c);
    else out.push({ day: d, cards: [c] });
  }
  return out;
}

/** 종류 칩: 전체 + 있는 종류(그 밖은 있을 때만) — 수는 지금 고른 처리 상태 안에서 */
export function kindChips(cards: TalkCard[]): { kind: TalkKind | "all"; label: string; n: number }[] {
  const n = (k: TalkKind) => cards.filter((c) => kindOf(c.kind) === k).length;
  return [
    { kind: "all" as const, label: "전체", n: cards.length },
    ...KIND_ORDER.filter((k) => k !== "other" || n("other") > 0).map((k) => ({ kind: k, label: KIND[k].name, n: n(k) })),
  ];
}
export const byKind = (cards: TalkCard[], kind: TalkKind | "all") => (kind === "all" ? cards : cards.filter((c) => kindOf(c.kind) === kind));

/** 목록 안 카드를 새것으로 바꾼다(없으면 그대로) */
export const replaceCard = (cards: TalkCard[], next: TalkCard) => cards.map((c) => (c.groupId === next.groupId ? next : c));

/** 카드 발 글: 정리할 것 / 치움(되돌리기) / 다 처리함 */
export function footState(c: Pick<TalkCard, "state" | "dismissedAt">): "open" | "dismissed" | "done" {
  if (c.dismissedAt) return "dismissed";
  return c.state === "open" ? "open" : "done";
}

/** 홈 「정리한 대화」: 오늘 끝난(정리한) 카드만 */
export const doneToday = (cards: TalkCard[], now: number) => cards.filter((c) => kstDay(Date.parse(c.endedAt)) === kstDay(now));

/** 정리한 대화 한 줄 설명: "전화 · 11:05 · 캘린더에 1개 넣음" / "치움" */
export function doneMeta(c: TalkCard): string {
  const sent = [...c.todos, ...c.events, ...c.nanalog, ...(c.minutesDoc ? [c.minutesDoc] : [])].filter(isDone);
  const byT = new Map<SendTarget, number>();
  for (const x of sent) if (x.target) byT.set(x.target, (byT.get(x.target) ?? 0) + 1);
  const what = [...byT].map(([t, n]) => (t === "minutes" ? "회의록 저장" : t === "nanalog" ? `나날로그에 ${n}개` : `${t === "tasks" ? "할 일에" : "캘린더에"} ${n}개`));
  const tail = c.dismissedAt ? "치움" : what.length ? `${what.join("·")} 넣음` : "정리함";
  return `${KIND[kindOf(c.kind)].name}, ${hm(Date.parse(c.startedAt))}, ${tail}`;
}

/**
 * 새 API 가 있는지(옛 core 는 404). 한 번 404 를 받으면 그 실행 동안 다시 묻지 않고 칸을 숨긴다(T9 — 오류 화면 없이).
 * 다른 오류(끊김 등)는 「없음」으로 보지 않는다.
 */
export class TalkApiGate {
  state: "unknown" | "yes" | "no" = "unknown";
  ok() {
    this.state = "yes";
  }
  notFound() {
    this.state = "no";
  }
  get hidden() {
    return this.state === "no";
  }
}
export const talkGate = new TalkApiGate();

/** 보낸 뒤 토스트 글: 한 곳이면 "할 일에 2개 넣었습니다", 섞이면 "3개 보냈습니다" */
export function sentToast(targets: SendTarget[]): string {
  const n = targets.length;
  const one = new Set(targets).size === 1 ? targets[0] : null;
  if (one === "tasks") return `할 일에 ${n}개 넣었습니다`;
  if (one === "calendar") return `캘린더에 ${n}개 넣었습니다`;
  if (one === "nanalog") return `나날로그로 ${n}개 보냈습니다`;
  if (one === "minutes") return "회의록을 저장했습니다";
  return `${n}개 보냈습니다`;
}

// ───────── 하루 단위(research/2026-10-26-대화일기/계획.md 「계약」·시안 L2) ─────────

/** 하루 화면 API(days)가 있는지 — 옛 core 는 404 → 지금 카드 목록(TalkRecord)으로 조용히 물러난다(U8) */
export const dayGate = new TalkApiGate();


/** "2026-10-26" → "10월 26일 월요일" */
export function dayTitle(ymd: string): string {
  const t = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(t.getTime())) return ymd;
  return `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${DAYS[t.getUTCDay()]}요일`;
}
/** 오늘·어제면 그 글, 아니면 null */
export function dayRel(ymd: string, now: number): "오늘" | "어제" | null {
  const today = kstDay(now);
  if (ymd === today) return "오늘";
  return ymd === kstDay(Date.parse(`${today}T12:00:00Z`) - 86_400_000) ? "어제" : null;
}
export const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** 하루 화면 카드 머리 시각: "08:40–08:52 · 12분"(날짜는 화면 머리에 있으니 뺀다) */
export const cardSpan = (c: Pick<TalkCard, "startedAt" | "endedAt" | "durationMin">) => `${hm(Date.parse(c.startedAt))}–${hm(Date.parse(c.endedAt))}, ${durationText(c.durationMin)}`;

/** 종류별 수 → ["회의 1", "업무 2"](종류 차례, 0 은 뺌) */
export function kindSummary(kinds: Partial<Record<string, number>>): string[] {
  return KIND_ORDER.filter((k) => (kinds[k] ?? 0) > 0).map((k) => `${KIND[k].name} ${kinds[k]}`);
}
/** 종류 점(차례대로 한 대화에 하나) */
export function kindDots(kinds: Partial<Record<string, number>>): TalkKind[] {
  const out: TalkKind[] = [];
  for (const k of KIND_ORDER) for (let i = 0; i < (kinds[k] ?? 0); i++) out.push(k);
  // 모르는 종류(새 core 가 더 보낸 것)는 그 밖으로
  for (const [k, n] of Object.entries(kinds)) if (!(k in KIND)) for (let i = 0; i < (n ?? 0); i++) out.push("other");
  return out;
}
/** 하루 화면 종류 칩: 전체 + 여섯 종류 모두(0 은 흐리게, 자리는 그대로) */
export function dayKindChips(cards: TalkCard[]): { kind: TalkKind | "all"; label: string; n: number }[] {
  const n = (k: TalkKind) => cards.filter((c) => kindOf(c.kind) === k).length;
  return [{ kind: "all" as const, label: "전체", n: cards.length }, ...KIND_ORDER.map((k) => ({ kind: k, label: KIND[k].name, n: n(k) }))];
}

/** 「들은 대화」 화면에 보일 날: 주소의 날 → 없으면 days 맨 앞(오늘 또는 가장 최근 날) → 대화가 하나도 없으면 null */
export function pickDay(wanted: string | null | undefined, days: { date: string }[]): string | null {
  if (isDay(wanted)) return wanted;
  return days[0]?.date ?? null;
}
/** 카드가 바뀐 뒤: 날짜 목록의 그날 수를 받은 카드로 다시 센다 */
export function patchDays<T extends { date: string; count: number }>(days: T[], date: string, cards: TalkCard[]): T[] {
  return days.map((d) => (d.date === date ? { ...d, count: cards.length || d.count } : d));
}

/** 장면 이름(안경에 띄운 힌트) */
export const SCENE: Record<string, { name: string; icon: IconName }> = {
  schedule: { name: "일정 확인", icon: "calendar" },
  curious: { name: "궁금증", icon: "question" },
  commitment: { name: "약속", icon: "check" },
};
export const sceneOf = (s: string) => SCENE[s] ?? { name: "힌트", icon: "sparkle" as IconName };
/** 힌트 시각: 띄운 시각, 없으면 말한 시각 */
export const hintTime = (h: { saidAt: string; shownAt: string | null }) => hm(Date.parse(h.shownAt ?? h.saidAt));
/** 힌트 칸에 처음 보이는 수 — 넘으면 「N개 더」로 편다(옛 약속 힌트가 한 카드에 13개 붙은 적 있음) */
export const HINTS_SHOWN = 3;

/** 홈 한 줄 앞 글: "오늘 5개" / "가장 최근 10/25(일) 3개" */
export function homeTalkWhen(t: { date: string; count: number }, now: number): string {
  return t.date === kstDay(now) ? `오늘 ${t.count}개` : `가장 최근 ${dayShort(t.date)} ${t.count}개`;
}

// ───────── 들은 것 첫 화면(2026-11-12 리디자인 A ③ — research/2026-11-12-리디자인-A/기준.md R11) ─────────

/** 마지막 글자에 받침이 있나(조사 이/가) — 한글이 아니면 없음으로 */
const hasBatchim = (s: string) => {
  const c = s.charCodeAt(s.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
};

/**
 * 들은 것 첫 문장(코드가 만든다). 「오늘 대화 5개를 들었습니다. 회의가 1개, 전화가 2개입니다.」
 * 종류는 있는 것만(그 밖은 말하지 않는다), 0개면 「오늘은 아직 들은 대화가 없습니다.」. 오늘이 아닌 날은 「어제 …」·「10월 26일 월요일에 …」.
 */
export function talksSay(o: { date: string; rel: "오늘" | "어제" | null; count: number; kinds: Partial<Record<string, number>> }): SayPart[] {
  const day = o.rel ?? `${dayTitle(o.date)}에`;
  if (o.count <= 0) return [{ text: o.rel === "오늘" ? "오늘은 아직 들은 대화가 없습니다." : `${day}는 들은 대화가 없습니다.` }];
  const kinds = KIND_ORDER.filter((k) => k !== "other" && (o.kinds[k] ?? 0) > 0).map((k) => `${KIND[k].name}${hasBatchim(KIND[k].name) ? "이" : "가"} ${o.kinds[k]}개`);
  return [{ text: `${day} 대화 ` }, { text: `${o.count}개`, tone: "accent" }, { text: `를 들었습니다.${kinds.length ? ` ${kinds.join(", ")}입니다.` : ""}` }];
}

/** 카드들의 종류별 수 */
export function kindCounts(cards: Pick<TalkCard, "kind">[]): Partial<Record<TalkKind, number>> {
  const out: Partial<Record<TalkKind, number>> = {};
  for (const c of cards) out[kindOf(c.kind)] = (out[kindOf(c.kind)] ?? 0) + 1;
  return out;
}

/** 들은 것 첫 화면의 한 줄 = 대화 하나 */
export interface TalkLine {
  key: number;
  /** 시작 한국 시각 「09:12」 */
  at: string;
  /** 길이 「7분」 */
  took: string;
  kind: TalkKind;
  kindName: string;
  title: string;
  /** 한 줄 정리(없으면 빈 글) */
  summary: string;
  /** 그 대화에서 안경에 띄운 힌트 수 */
  hints: number;
  /** 대화 상세 */
  href: string;
}

/** 하루 카드 → 줄(새 것부터) */
export function talkLines(cards: TalkCard[]): TalkLine[] {
  return [...cards]
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))
    .map((c) => ({
      key: c.groupId,
      at: hm(Date.parse(c.startedAt)),
      took: durationText(c.durationMin),
      kind: kindOf(c.kind),
      kindName: KIND[kindOf(c.kind)].name,
      title: c.title.trim() || "(제목 없음)",
      summary: c.summary.replace(/\s+/g, " ").trim(),
      hints: c.hints?.length ?? 0,
      href: `#/heard/talks/${c.groupId}`,
    }));
}

/** 첫 화면에 처음 보이는 날 수(오늘 또는 가장 최근 날 + 그 앞 날) — 「앞 날 더 보기」로 하루씩 늘린다 */
export const TALK_DAYS_SHOWN = 2;


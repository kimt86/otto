// 계획 「고도」(docs/design.md §5.2·§6-3)의 순수 셈 — 층 차례·고도 눈금, 기간 한 줄, 줄기(lane·마디·이음), 점 줄·주 눈금·열두 달 띠, 상한 한 마디.
// 화면(plan-view.tsx)은 이것만 부르고, 시험은 DOM 없이 이것을 본다. 자료 뜻은 plan-api.ts·plan-model.ts.
import { isCheck, type Goal, type Level, type PlanOverview } from "./plan-api.ts";
import { slotView, type Slot } from "./plan-model.ts";

// ── 층과 고도 눈금 ─────────────────────────────

/** 지면의 층: 이번 주 → 이번 달 → 올해 → (다가오는 해) → 인생. 아래로 갈수록 높이 오른다 */
export type LayerId = Slot | "life";
/** 고도 눈금 칸(오른쪽 가장자리): 주 · 달 · 해 · 생 */
export type Altitude = "week" | "month" | "year" | "life";
export const ALTITUDES: readonly { id: Altitude; label: string }[] = [
  { id: "week", label: "주" },
  { id: "month", label: "달" },
  { id: "year", label: "해" },
  { id: "life", label: "생" },
];
/** 층 → 눈금 칸(다가오는 해는 「해」) */
export const altitudeOf = (l: LayerId): Altitude => (l === "nextYear" ? "year" : l);

/** 지면에 놓는 층(다가오는 해는 core 가 줄 때만) */
export function layersOf(ov: PlanOverview): LayerId[] {
  return ov.upcoming?.year ? ["week", "month", "year", "nextYear", "life"] : ["week", "month", "year", "life"];
}

/** 화면에 놓인 모든 목표(층 차례대로) */
export function goalsOnPage(ov: PlanOverview): Goal[] {
  const out: Goal[] = [];
  for (const s of ["week", "month", "year", "nextYear"] as Slot[]) out.push(...(slotView(ov, s)?.goals ?? []));
  return out;
}

/** 목표도 인생 문장도 없다 — 지면 전체가 빈 상태 */
export const planEmpty = (ov: PlanOverview): boolean => goalsOnPage(ov).length === 0 && !ov.life.direction.trim() && ov.life.areas.length === 0;

// ── 날짜 한 줄 ─────────────────────────────

const DAY_MS = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (a: string, b: string): number => Math.round((ms(b) - ms(a)) / DAY_MS);
const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
export const weekdayOf = (d: string): string => WEEKDAY[new Date(ms(d)).getUTCDay()]!;

/** 고유어 날 수(하루~열흘), 그 밖은 「N일」 */
const NATIVE_DAYS = ["", "하루", "이틀", "사흘", "나흘", "닷새", "엿새", "이레", "여드레", "아흐레", "열흘"];
export const dayWord = (n: number): string => NATIVE_DAYS[n] ?? `${n}일`;

/** 남은 날 한 줄: 「나흘 남음」 · 끝나는 날이면 「오늘 끝나요」 · 지났으면 「끝남」 */
export function leftText(end: string, today: string): string {
  const n = daysBetween(today, end);
  if (n < 0) return "끝남";
  if (n === 0) return "오늘 끝나요";
  return `${dayWord(n)} 남음`;
}

/** 층 머리 아래 caption: 「12.7 – 12.13 · 나흘 남음」 · 「12월 · 22일 남음」 · 「2026 · 23일 남음」 */
export function periodLine(level: Level, period: { start: string; end: string }, today: string): string {
  const head = level === "week" ? `${md(period.start)} – ${md(period.end)}` : level === "month" ? `${Number(period.start.slice(5, 7))}월` : period.start.slice(0, 4);
  if (today < period.start) {
    const n = daysBetween(today, period.start);
    return `${head} · ${n <= 10 ? dayWord(n) : `${n}일`} 뒤 시작`;
  }
  return `${head} · ${leftText(period.end, today)}`;
}

// ── 세는 말 ─────────────────────────────

const NATIVE = ["영", "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
/** 고유어 개수(열까지), 그 밖은 「11개」 */
export const countWord = (n: number): string => NATIVE[n] ?? `${n}개`;

/** 받침이 있나(마지막 글자가 한글일 때만 본다, 숫자·로마자는 받침 없음으로) */
export function hasBatchim(word: string): boolean {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return false;
  return (c - 0xac00) % 28 !== 0;
}
const copula = (w: string) => `${w}${hasBatchim(w) ? "이에요" : "예요"}`;

/** 상한 한 마디: 「이번 주 목표가 여섯이에요. 하나 내려놓을까요?」 */
export const capSentence = (label: string, count: number): string => `${label} 목표가 ${copula(countWord(count))}. 하나 내려놓을까요?`;

// ── 줄기 ─────────────────────────────
// 목표마다 마디가 있고, 묶인 위 목표로 선이 이어진다. 올해(와 다가오는 해) 목표는 인생 방향 문장으로 이어진다(인생 문장이 있을 때).
// 묶이지 않고 아래로 묶인 것도 없는 목표는 선이 없다(마디만 빈 고리).
// 줄기마다 lane(가로 자리)이 하나: 뿌리(가장 위 목표)가 같으면 같은 lane.

export const LIFE_NODE = "life";

export interface StemMap {
  /** 목표 id → 바로 위 마디 id(위 목표 또는 LIFE_NODE). 선이 없으면 없음 */
  up: Map<string, string>;
  /** 마디 id → lane(0 부터). 선이 없는 목표는 없음 */
  lane: Map<string, number>;
  /** lane 수 */
  lanes: number;
}

export function stemsOf(ov: PlanOverview): StemMap {
  const goals = goalsOnPage(ov);
  const byId = new Map(goals.map((g) => [g.id, g]));
  const hasLife = !!ov.life.direction.trim();
  const up = new Map<string, string>();
  for (const g of goals) {
    if (g.parentId && byId.has(g.parentId)) up.set(g.id, g.parentId);
    else if (g.level === "year" && hasLife) up.set(g.id, LIFE_NODE);
  }
  const hasChild = new Set(up.values());
  const rootOf = (id: string): string => {
    let cur = id;
    for (let i = 0; i < 8; i++) {
      const p = up.get(cur);
      if (!p || p === LIFE_NODE) return cur;
      cur = p;
    }
    return cur;
  };
  // 뿌리 차례: 위 층부터(올해 → 이번 달 → 이번 주), 같은 층은 놓인 차례
  const ORDER: Record<Level, number> = { year: 0, month: 1, week: 2 };
  const roots: Goal[] = [];
  for (const g of goals) {
    const r = rootOf(g.id);
    const lined = up.has(g.id) || hasChild.has(g.id);
    if (!lined) continue;
    const rg = byId.get(r)!;
    if (!roots.includes(rg)) roots.push(rg);
  }
  roots.sort((a, b) => ORDER[a.level] - ORDER[b.level] || goals.indexOf(a) - goals.indexOf(b));
  const laneOfRoot = new Map(roots.map((g, i) => [g.id, i]));
  const lane = new Map<string, number>();
  for (const g of goals) {
    if (!up.has(g.id) && !hasChild.has(g.id)) continue;
    lane.set(g.id, laneOfRoot.get(rootOf(g.id))!);
  }
  return { up, lane, lanes: roots.length };
}

/** 켠 목표의 줄기: 그 목표 + 위로 인생까지 + 아래로 묶인 목표 전부 */
export function chainOf(stems: StemMap, id: string): Set<string> {
  const out = new Set<string>([id]);
  let cur: string | undefined = id;
  for (let i = 0; i < 8 && cur; i++) {
    cur = stems.up.get(cur);
    if (cur) out.add(cur);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const [child, parent] of stems.up)
      if (out.has(parent) && parent !== LIFE_NODE && !out.has(child)) {
        out.add(child);
        grew = true;
      }
  }
  // 아래로 내려간 목표의 줄기는 위로 이미 다 들어 있다
  return out;
}

/** lane 의 가로 자리(줄기 단 안, px) */
export const LANE_X0 = 5;
export const LANE_GAP = 4;
export const laneX = (lane: number): number => LANE_X0 + (lane % 5) * LANE_GAP;

// ── 세는 꼴 ─────────────────────────────

/** 주 목표의 점 줄: 요일마다 센 값이 있으면 찬 점. 칸이 없으면(옛 core) null */
export function weekDots(beats: (number | null)[] | undefined): boolean[] | null {
  if (!beats || beats.length !== 7) return null;
  return beats.map((v) => (v ?? 0) > 0);
}

/** 오늘이 몇 번째 칸(주 = 요일)인가. 기간 밖이면 undefined */
export function todayIndex(period: { start: string; end: string }, today: string): number | undefined {
  if (today < period.start || today > period.end) return undefined;
  return daysBetween(period.start, today);
}

/** 닿은 요일 한 줄: 「월 · 수」(없으면 null) */
export function touchedDays(beats: (number | null)[] | undefined, period: { start: string }): string | null {
  if (!beats) return null;
  const days: string[] = [];
  beats.forEach((v, i) => {
    if ((v ?? 0) > 0) days.push(weekdayOf(new Date(ms(period.start) + i * DAY_MS).toISOString().slice(0, 10)));
  });
  return days.length ? days.join(" · ") : null;
}

/** 진척 숫자 둘(셀 수 있을 때): 지금 값 · 목표 */
export function counts(g: Goal): { current: number; target: number; over: boolean; atMost: boolean } | null {
  if (g.progress.kind !== "count") return null;
  return { current: g.progress.current ?? 0, target: g.progress.target, over: g.progress.over, atMost: g.progress.direction === "atMost" };
}

/** 돈은 만 단위로 줄인다: 92,000 → 「9.2만」, 350,000 → 「35만」 */
export function shortWon(n: number): string {
  if (Math.abs(n) < 10_000) return n.toLocaleString("ko-KR");
  const v = Math.round((n / 10_000) * 10) / 10;
  return `${v.toLocaleString("ko-KR")}만`;
}

/** 진척 글의 세 쪽: 「12.5/80km」 → ["12.5", "80", "km"]. 원은 만 단위로 줄인다 */
export function progressParts(g: Goal): [string, string, string] | null {
  if (g.progress.kind !== "count") return null;
  const text = g.progress.text;
  const i = text.indexOf("/");
  if (i < 0) return [text, "", ""];
  const m = /^([\d.,]+)(.*)$/.exec(text.slice(i + 1));
  const [target, unit] = m ? [m[1]!, m[2]!] : [text.slice(i + 1), ""];
  if (unit === "원" && g.progress.target >= 10_000) return [g.progress.current === null ? text.slice(0, i) : shortWon(g.progress.current), shortWon(g.progress.target), "원"];
  return [text.slice(0, i), target, unit];
}

/** 열두 달 띠의 칸: 먹 농담 0~4(한 달 몫 = 목표/12 에 견줌), 안 온 달은 "future", 이번 달 표시 */
export type BandCell = { month: number; shade: 0 | 1 | 2 | 3 | 4 | "future"; now: boolean };
export function yearBand(g: Goal, beats: (number | null)[] | undefined, today: string): BandCell[] {
  const year = g.periodStart.slice(0, 4);
  const thisMonth = today.slice(0, 4) === year ? Number(today.slice(5, 7)) : 0;
  const share = g.progress.kind === "count" && g.progress.target > 0 ? g.progress.target / 12 : 1;
  return Array.from({ length: 12 }, (_, i) => {
    const m = i + 1;
    const v = beats?.[i];
    const future = beats ? v === null || v === undefined : thisMonth === 0 ? today < g.periodStart : m > thisMonth;
    if (future) return { month: m, shade: "future", now: m === thisMonth };
    const r = (v ?? 0) / share;
    const shade = (r <= 0 ? 0 : r < 0.35 ? 1 : r < 0.7 ? 2 : r < 1 ? 3 : 4) as 0 | 1 | 2 | 3 | 4;
    return { month: m, shade, now: m === thisMonth };
  });
}

/** 위 목표 한 줄: 「↑ 12월: 이번 달 러닝 80km」 · 「↑ 2026: 올해 러닝 300km」 */
export function parentLine(ov: PlanOverview, g: Goal): string | null {
  if (!g.parentId) return null;
  const p = goalsOnPage(ov).find((x) => x.id === g.parentId);
  if (!p) return null;
  const where = p.level === "month" ? `${Number(p.periodStart.slice(5, 7))}월` : p.periodStart.slice(0, 4);
  return `↑ ${where}: ${p.text}`;
}

/** 셀 수 없는(체크) 목표인가 */
export const checkGoal = (g: Goal): boolean => isCheck(g.measure);

/** 인생 방향 문장을 display 몫(앞 두 문장)과 나머지로 */
export function lifeSentences(direction: string): { big: string[]; rest: string } {
  const parts = direction
    .trim()
    .split(/(?<=[.?!。])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { big: parts.slice(0, 2), rest: parts.slice(2).join(" ") };
}

/** 돌아보기 때가 됐나: 주는 일요일, 달은 말일(그날 저녁 마무리) */
export const reviewDue = (level: Level, period: { end: string }, today: string): boolean => (level === "week" || level === "month") && today === period.end;

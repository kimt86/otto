// 「나와 OTTO」(docs/design.md §5.7)의 계산 — 순수 함수만. 화면은 me.tsx.
// 줄 = 이름 + 오른쪽 지금 값. 값 글은 여기서 짓는다(시험이 그대로 본다).
import { localDay, wallClock } from "@otto/shared/tz";
import { t } from "../i18n.ts";
import type { BrainSelection, BrainStatus, CcHost, GoogleStatus, MemoryData, PushState, RhythmSettings, Settings } from "../api.ts";
import type { SettingsGroup } from "../nav.ts";

/** 묶음 여섯(§5.7). 순서 그대로 그린다 */
export const ME_GROUPS = [
  { id: "know", label: "OTTO 가 아는 나" },
  { id: "rhythm", label: "리듬" },
  { id: "links", label: "연결" },
  { id: "look", label: "모양" },
  { id: "account", label: "계정·사용량" },
  { id: "more", label: "고급" },
] as const;
export type MeGroup = (typeof ME_GROUPS)[number]["id"];

/** 줄 id — 한 번에 하나만 펼친다 */
export type MeRowId =
  | "facts"
  | "working"
  | "core"
  | "tidy"
  | "pause"
  | "briefing"
  | "wrap"
  | "quiet"
  | "cap"
  | "google"
  | "hosts"
  | "aside"
  | "glasses"
  | "health"
  | "mcp"
  | "push"
  | "theme"
  | "text"
  | "setup"
  | "brain"
  | "claude"
  | "usage"
  | "higgs"
  | "policy"
  | "audit"
  | "version";

/** 옛 설정 주소(#/settings/<묶음>)가 여는 줄 — Google 동의에서 돌아오는 #/settings/connect?google=… 와 기억 칩 #/settings/memory?fact=3 이 그대로 산다 */
export const SECTION_ROW: Record<SettingsGroup, MeRowId> = {
  connect: "google",
  account: "claude",
  usage: "usage",
  memory: "facts",
  news: "briefing",
  otto: "policy",
  push: "push",
  app: "version",
  log: "audit",
};

// ── 리듬 ─────────────────────────────────────────

/** 「평일 07:30 · 주말 09:00」 */
export const pairValue = (weekday: string, weekend: string): string => (weekday === weekend ? `매일 ${weekday}` : `평일 ${weekday} · 주말 ${weekend}`);

export function rhythmValues(s: RhythmSettings): Record<"briefing" | "wrap" | "quiet" | "cap", string> {
  return {
    briefing: pairValue(s.weekday.briefing, s.weekend.briefing),
    wrap: pairValue(s.weekday.wrap, s.weekend.wrap),
    quiet: `${s.quiet.from} – ${s.quiet.to}`,
    cap: s.suggestCap === 0 ? "권하지 않음" : `하루 ${s.suggestCap}번까지`,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 「07:30」 → [7, 30]. 틀리면 [0, 0] */
export function parseTime(v: string): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return [0, 0];
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

/**
 * 시각 한 자리를 delta 칸 옮긴다. 시는 24 를 돌고, 분은 step(기본 5분) 칸에 맞춰 돈다(분이 넘쳐도 시는 그대로 — 바퀴 두 개처럼).
 * 07:32 에서 분 +1 → 07:35(칸에 먼저 맞춘다), -1 → 07:30.
 */
export function stepTime(v: string, part: "h" | "m", delta: number, step = 5): string {
  const [h, m] = parseTime(v);
  if (part === "h") return `${pad((((h + delta) % 24) + 24) % 24)}:${pad(m)}`;
  let next: number;
  if (m % step !== 0 && delta !== 0) next = delta > 0 ? Math.ceil(m / step) * step + (delta - 1) * step : Math.floor(m / step) * step + (delta + 1) * step;
  else next = m + delta * step;
  next = ((next % 60) + 60) % 60;
  return `${pad(h)}:${pad(next)}`;
}

/** 시각 한 자리의 이웃 값(위·아래 흐린 숫자) */
export function neighbor(v: string, part: "h" | "m", delta: number, step = 5): string {
  const t = stepTime(v, part, delta, step);
  return part === "h" ? t.slice(0, 2) : t.slice(3, 5);
}

/** 끌기 거리(px) → 칸 수. 위로 끌면(dy<0) 값이 커진다 — 숫자를 밀어 올려 다음 숫자를 보는 셈 */
export const dragSteps = (dy: number, cell = 28): number => {
  const n = Math.round(-dy / cell);
  return n === 0 ? 0 : n;
};

// ── 연결 ─────────────────────────────────────────

/** 연결 상태 낱말(색 점이 아니라 낱말 — §5.7). tone: ink 이어짐 · seal 끊김 · word 값 자리에 행동 낱말 · dim 아직 */
export type LinkTone = "ink" | "seal" | "word" | "dim";
export interface LinkWord {
  word: string;
  tone: LinkTone;
}

export function googleWord(g: GoogleStatus | null | undefined, loaded: boolean): LinkWord {
  if (!loaded) return { word: "", tone: "dim" };
  if (!g || !g.clientConfigured) return { word: "준비하기", tone: "word" };
  if (g.needsReconnect) return { word: "끊김 · 다시 연결", tone: "seal" };
  if (g.connected) return { word: "이어짐", tone: "ink" };
  if (g.lastError) return { word: "끊김", tone: "seal" };
  return { word: "연결하기", tone: "word" };
}

export function hostsWord(hosts: Pick<CcHost, "connected">[] | null): LinkWord {
  if (hosts === null) return { word: "", tone: "dim" };
  if (!hosts.length) return { word: "더하기", tone: "word" };
  const live = hosts.filter((h) => h.connected).length;
  if (live === hosts.length) return { word: hosts.length === 1 ? "이어짐" : `이어짐 ${live}`, tone: "ink" };
  if (live === 0) return { word: "끊김", tone: "seal" };
  return { word: `이어짐 ${live} · 끊김 ${hosts.length - live}`, tone: "seal" };
}

export function asideWord(available: boolean | null): LinkWord {
  if (available === null) return { word: "", tone: "dim" };
  return available ? { word: "이어짐", tone: "ink" } : { word: "꺼짐", tone: "dim" };
}

export function glassesWord(g: { devices: { connected: boolean }[]; live: unknown } | null): LinkWord {
  if (!g) return { word: "", tone: "dim" };
  // core /api/g2 의 live 는 지금 이어진 연결의 배열 — 빈 배열([])도 참이라 「듣는 중」으로 읽히면 들은 것(「연결 안 됨」)과 어긋난다
  if (Array.isArray(g.live) ? g.live.length > 0 : !!g.live) return { word: "듣는 중", tone: "ink" };
  if (g.devices.some((d) => d.connected)) return { word: "이어짐", tone: "ink" };
  if (g.devices.length) return { word: "쉬는 중", tone: "dim" };
  return { word: "연결하기", tone: "word" };
}

export function healthWord(s: { configured: boolean } | null | undefined): LinkWord {
  if (s === undefined) return { word: "", tone: "dim" };
  if (s === null) return { word: "없음", tone: "dim" };
  return s.configured ? { word: "이어짐", tone: "ink" } : { word: "연결하기", tone: "word" };
}

export function mcpWord(m: { tokens: unknown[]; live: { subscribed: boolean } } | null | undefined): LinkWord {
  if (m === undefined) return { word: "", tone: "dim" };
  if (m === null) return { word: "없음", tone: "dim" };
  if (m.live.subscribed) return { word: "읽는 중", tone: "ink" };
  if (m.tokens.length) return { word: `토큰 ${m.tokens.length}`, tone: "ink" };
  return { word: "토큰 만들기", tone: "word" };
}

export function pushWord(state: PushState | null, mine: boolean, supported: boolean): LinkWord {
  if (!supported) return { word: "이 화면에선 못 켬", tone: "dim" };
  if (!state) return { word: "", tone: "dim" };
  if (mine) return { word: state.devices.length > 1 ? `이 기기 켜짐 · 모두 ${state.devices.length}` : "이 기기 켜짐", tone: "ink" };
  return { word: "켜기", tone: "word" };
}

// ── OTTO 가 아는 나 ─────────────────────────────────

/** 기억 줄 값: 「12가지 · 이번 주 새로 3」 */
export function factsValue(d: Pick<MemoryData, "facts"> | null, recent: number): string {
  if (!d) return "";
  if (!d.facts.length) return "아직 없음";
  return recent ? `${d.facts.length}가지 · 이번 주 새로 ${recent}` : `${d.facts.length}가지`;
}

export const coreValue = (d: Pick<MemoryData, "core" | "coreChars"> | null): string =>
  !d ? "" : d.core.length ? `${d.core.length}개 · ${d.coreChars.toLocaleString("ko-KR")}자` : "아직 없음";

/** 「12.9 03:30」 (주인 시간대) */
export function shortWhen(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = wallClock(Date.parse(iso));
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCMonth() + 1}.${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// ── 모양 ─────────────────────────────────────────

export const THEME_WORD = { time: "시간 따라", light: "밝은", dark: "어두운", system: "기기 따라" } as const;
export const TEXT_WORD = { normal: "보통", large: "크게" } as const;

// ── 고급 ─────────────────────────────────────────

export function policyValue(s: Pick<Settings, "actions" | "policy"> | null): LinkWord {
  if (!s) return { word: "", tone: "dim" };
  if (s.policy.error || s.policy.unknownAutoApprove.length) return { word: "확인 필요", tone: "seal" };
  const writes = s.actions.filter((a) => a.kind === "write");
  const auto = writes.filter((a) => a.mode === "auto").length;
  return { word: auto ? `쓰기 ${writes.length} · 바로 ${auto}` : `쓰기 ${writes.length} · 모두 물음`, tone: "ink" };
}

/** 허락 받기 묶음(§5.7) — 쓰는 일을 어디에 쓰는지로 나눈다. 순서 그대로 그린다 */
const POLICY_GROUPS: { label: string; test: (id: string) => boolean; strip: string[] }[] = [
  { label: "일정", test: (id) => id.startsWith("google.calendar_"), strip: ["일정 "] },
  { label: "할 일", test: (id) => id.startsWith("google.tasks_"), strip: ["할 일 "] },
  { label: "메일", test: (id) => id.startsWith("google.gmail_"), strip: ["메일 "] },
  { label: "Drive", test: (id) => id.startsWith("google.drive_"), strip: ["Drive "] },
  { label: "문서", test: (id) => id.startsWith("google.docs_"), strip: ["문서 "] },
  { label: "시트", test: (id) => id.startsWith("google.sheets_"), strip: ["시트 "] },
  { label: "Claude Code", test: (id) => id.startsWith("claude_code.") || id === "otto.account_switch", strip: ["Claude Code "] },
  { label: "OTTO 기록", test: () => true, strip: [] },
];

export interface PolicyGroup {
  label: string;
  /** 묻는 일 이름(묶음 이름을 뗀 짧은 말) */
  ask: string[];
  /** 바로 하는 일 이름 */
  auto: string[];
}

export function policyGroups(actions: { id: string; kind: string; label: string; mode: string }[]): PolicyGroup[] {
  const out = POLICY_GROUPS.map((g) => ({ label: g.label, ask: [] as string[], auto: [] as string[] }));
  for (const a of actions) {
    if (a.kind !== "write") continue;
    const i = POLICY_GROUPS.findIndex((g) => g.test(a.id));
    const g = POLICY_GROUPS[i]!;
    const p = g.strip.find((x) => a.label.startsWith(x));
    const name = p ? a.label.slice(p.length) : a.label;
    out[i]![a.mode === "auto" ? "auto" : "ask"].push(name);
  }
  return out.filter((g) => g.ask.length + g.auto.length > 0);
}

// ── OTTO 가 한 일 ─────────────────────────────────

/** 하는 이: 나 · Claude Code · 터미널, 그 밖(core·agent·정책·만료)은 모두 OTTO */
export const auditActor = (actor: string): string => ({ me: "나", cc: "Claude Code", terminal: "터미널" })[actor] ?? "OTTO";

/** 최근 먼저 */
export const auditSorted = <T extends { ts: string; id: number }>(rows: T[]): T[] => [...rows].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts) || b.id - a.id);

const kstDay = (ms: number) => localDay(ms);

/** 줄 값: 「오늘 2 · 마지막 11:14」, 오늘 없으면 「마지막 12.8 18:30」 */
export function auditValue(rows: { ts: string; id: number }[] | null, now: number): string {
  if (!rows) return "";
  if (!rows.length) return "아직 없음";
  const last = auditSorted(rows)[0]!;
  const today = rows.filter((r) => kstDay(Date.parse(r.ts)) === kstDay(now)).length;
  return today ? `오늘 ${today} · 마지막 ${shortWhen(last.ts).split(" ")[1]}` : `마지막 ${shortWhen(last.ts)}`;
}

// ── 두뇌(O-51 ①) ─────────────────────────────────

/** 두뇌 줄 값: 기본(두 역할 Claude)이면 「Claude」, 아니면 역할마다 짧게 */
export function brainWord(b: BrainStatus | null | undefined): LinkWord {
  if (b === undefined) return { word: "", tone: "dim" };
  if (b === null) return { word: "없음", tone: "dim" };
  const short = (s: BrainSelection) =>
    s.provider === "claude-sdk"
      ? "Claude"
      : s.provider === "openai-compatible"
        ? (b.presets["openai-compatible"].find((p) => p.id === s.preset)?.label ?? "OpenAI 호환")
        : (b.presets.cli.find((p) => p.id === s.preset)?.label.split("(")[0] ?? "CLI");
  const chat = short(b.selection.chat);
  const light = short(b.selection.light);
  return { word: chat === light ? chat : `대화 ${chat} · 묻기 ${light}`, tone: "ink" };
}

/** 두뇌 고르기 칸(글자 그대로) */
export interface BrainDraft {
  provider: BrainSelection["provider"];
  preset: string;
  model: string;
  baseUrl: string;
  /** 직접 명령 — 빈칸으로 나눔 */
  command: string;
}

/** 보낼 수 없는 까닭(없으면 null) — core 도 다시 검사한다 */
export function brainDraftError(d: BrainDraft): string | null {
  if (d.provider === "claude-sdk") return null;
  if (!d.preset) return d.provider === "cli" ? t("me.pickCli") : t("me.pickCompany");
  if (d.provider === "openai-compatible") {
    if (!d.model.trim()) return t("me.needModel");
    if (d.preset === "custom" && !d.baseUrl.trim()) return t("me.needUrl");
  }
  if (d.provider === "cli" && d.preset === "custom" && !d.command.trim()) return t("me.needCommand");
  return null;
}

/** 칸 → PUT /api/brain 의 고름(쓰지 않는 칸은 뺌) */
export function brainSelectionOf(d: BrainDraft): BrainSelection {
  if (d.provider === "claude-sdk") return { provider: "claude-sdk" };
  const model = d.model.trim();
  if (d.provider === "openai-compatible")
    return { provider: d.provider, preset: d.preset, model, ...(d.preset === "custom" ? { baseUrl: d.baseUrl.trim() } : {}) };
  const command = d.command.trim().split(/\s+/).filter(Boolean);
  return { provider: "cli", preset: d.preset, ...(model ? { model } : {}), ...(d.preset === "custom" ? { command } : {}) };
}

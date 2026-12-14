// 나와 OTTO → 연결 → Google 캘린더 줄의 계산(순수 함수). 화면은 me/links.tsx(GooglePanel).
//   - 단계 배지: 준비 안 됨 · 기다리는 중 · 연결됨 · 끊김/연결 실패 · 연결 안 됨
//   - 권한을 사람 말로(받은 범위, 연결 전이면 OTTO가 받을 범위)
//   - "OTTO가 할 수 없는 것": OTTO 정책 API(GET /api/settings 의 actions)에 없는 Google 일
//   - 동의를 기다리는 동안 4초마다 상태를 받고 10분이면 그만 — 끝났는지 판단
import { t } from "./i18n.ts";
import type { GoogleStatus, Settings } from "./api.ts";
/** 단계 이름의 결(화면은 낱말 색으로만 쓴다 — 색 점 없음) */
type Tone = "gray" | "blue" | "green" | "red";
/** 권한 글의 갈래 이름(옛 아이콘 이름 — 화면에는 그리지 않는다) */
type IconName = string;

export type GooglePhase = "unconfigured" | "waiting" | "connected" | "broken" | "disconnected";

/** 위에서부터 처음 맞는 것. waiting: 이 화면에서 연결을 눌러 동의를 기다리는 중 */
export function googlePhase(g: GoogleStatus | null, waiting: boolean): GooglePhase {
  if (!g || !g.clientConfigured) return "unconfigured";
  if (waiting) return "waiting";
  if (g.needsReconnect) return "broken";
  if (g.connected) return "connected";
  if (g.lastError) return "broken";
  return "disconnected";
}

export function phaseBadge(phase: GooglePhase, g: GoogleStatus | null): { label: string; tone: Tone } {
  switch (phase) {
    case "unconfigured":
      return { label: t("me.phaseUnconfigured"), tone: "gray" };
    case "waiting":
      return { label: t("me.phaseWaiting"), tone: "blue" };
    case "connected":
      return { label: t("me.phaseConnected"), tone: "green" };
    case "broken":
      return { label: g?.connectedAt ? t("me.phaseBroken") : t("me.phaseFailed"), tone: "red" };
    case "disconnected":
      return { label: t("me.phaseDisconnected"), tone: "gray" };
  }
}

/** OTTO가 받는 범위(connectors/google auth.ts GOOGLE_SCOPES 와 같게 — 연결 전 "연결하면 허용할 권한") */
export const OTTO_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/drive",
];

/** 범위 끝 조각 → 사람 말(쓰기는 모두 승인 카드 뒤 — NOTES 10-16) */
const SCOPE_TEXT: Record<string, { text: string; icon: IconName }> = {
  openid: { get text() { return t("me.scopeEmail"); }, icon: "user" },
  email: { get text() { return t("me.scopeEmail"); }, icon: "user" },
  "userinfo.email": { get text() { return t("me.scopeEmail"); }, icon: "user" },
  "calendar.readonly": { get text() { return t("me.scopeCalRead"); }, icon: "calendar" },
  "calendar.events": { get text() { return t("me.scopeCalEvents"); }, icon: "calendar" },
  calendar: { get text() { return t("me.scopeCal"); }, icon: "calendar" },
  tasks: { get text() { return t("me.scopeTasks"); }, icon: "check" },
  "tasks.readonly": { get text() { return t("me.scopeTasksRead"); }, icon: "check" },
  "gmail.readonly": { get text() { return t("me.scopeMailRead"); }, icon: "mail" },
  "gmail.compose": { get text() { return t("me.scopeMailCompose"); }, icon: "mail" },
  "gmail.send": { get text() { return t("me.scopeMailSend"); }, icon: "mail" },
  drive: { get text() { return t("me.scopeDrive"); }, icon: "file" },
  "drive.readonly": { get text() { return t("me.scopeDriveRead"); }, icon: "file" },
  "drive.file": { get text() { return t("me.scopeDriveFile"); }, icon: "file" },
  spreadsheets: { get text() { return t("me.scopeSheets"); }, icon: "file" },
};

const scopeTail = (s: string) => s.replace(/^https:\/\/www\.googleapis\.com\/auth\//, "");

/** 범위 목록 → 사람 말(같은 글은 한 번만). 모르는 범위는 끝 조각을 그대로(raw) */
export function scopeLabels(scopes: string[]): { text: string; icon: IconName; raw: boolean }[] {
  const out: { text: string; icon: IconName; raw: boolean }[] = [];
  const seen = new Set<string>();
  for (const s of scopes) {
    const tail = scopeTail(s);
    const known = SCOPE_TEXT[tail];
    const item = known ? { ...known, raw: false } : { text: tail, icon: "key" as IconName, raw: true };
    if (seen.has(item.text)) continue;
    seen.add(item.text);
    out.push(item);
  }
  return out;
}

/**
 * OTTO가 할 수 없는 Google 일: 아래 후보 중 OTTO 정책 API 의 행동 목록(actions id)에 없는 것.
 * 행동 id 는 google.<도구 이름>(예 google.gmail_send) — 나중에 그 도구가 생기면 목록에서 저절로 빠진다.
 */
const CANDIDATES: { text: string; has: RegExp }[] = [
  { get text() { return t("me.cannotMail"); }, has: /^google\.gmail_(delete|trash|modify|label|archive)/ },
  { get text() { return t("me.cannotDrive"); }, has: /^google\.drive_(delete|trash)/ },
  { get text() { return t("me.cannotShare"); }, has: /^google\.(drive_share|drive_permission)/ },
  { get text() { return t("me.cannotCalShare"); }, has: /^google\.calendar_(share|acl)/ },
];

export function cannotDo(actions: Settings["actions"]): string[] {
  return CANDIDATES.filter((c) => !actions.some((a) => c.has.test(a.id))).map((c) => c.text);
}

/** 승인 없이 바로 하는 쓰기 수(정책 auto) — "할 수 없는 것" 아래 한 줄 */
export const autoWrites = (actions: Settings["actions"]) => actions.filter((a) => a.kind === "write" && a.mode === "auto").length;

// ── 동의 기다리기 ──────────────────────────

/** 기다리는 동안 상태를 받는 간격·상한(설계서 §5.8 settings.js poll·WAIT_LIMIT_MS) */
export const WAIT_POLL_MS = 4000;
export const WAIT_LIMIT_MS = 10 * 60_000;

export interface Waiting {
  /** 기다리기 시작한 시각(ms) */
  since: number;
  /** 기다리기 전의 연결 시각·오류(새로 연결됐는지·새 오류인지 가린다) */
  connectedAt: string | null;
  lastError: string | null;
  /** 새 창이 막혔다(「동의 창 열기」 링크를 보인다) */
  blocked: boolean;
}

export const startWaiting = (g: GoogleStatus | null, now: number, blocked: boolean): Waiting => ({
  since: now,
  connectedAt: g?.connectedAt ?? null,
  lastError: g?.lastError ?? null,
  blocked,
});

/** 새 상태를 받았을 때: 끝났으면 왜인지(connected·failed·gone·timeout), 아직이면 null */
export function waitOutcome(w: Waiting, g: GoogleStatus | null, now: number): "connected" | "failed" | "gone" | "timeout" | null {
  if (!g || !g.clientConfigured) return "gone";
  if (g.connected && !g.needsReconnect && g.connectedAt !== w.connectedAt) return "connected";
  if (g.lastError && g.lastError !== w.lastError) return "failed";
  if (now - w.since >= WAIT_LIMIT_MS) return "timeout";
  return null;
}

/** 끝난 까닭 → 토스트 */
export const WAIT_TOAST: Record<"connected" | "failed" | "timeout", { title: string; body: string; tone: "success" | "error" | "warn" }> = {
  connected: { get title() { return t("me.waitConnected"); }, body: "", tone: "success" },
  failed: { get title() { return t("me.waitFailed"); }, get body() { return t("me.waitFailedBody"); }, tone: "error" },
  timeout: { get title() { return t("me.waitTimeout"); }, get body() { return t("me.waitTimeoutBody"); }, tone: "warn" },
};

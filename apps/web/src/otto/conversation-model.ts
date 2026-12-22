// OTTO 대화의 계산(순수) — docs/design.md §5.6. 화면은 conversation.tsx·turn.tsx·receipt-line.tsx.
//   - 대화는 하나(O-69): 열림 이벤트 → 하나의 대화 또는 예전에 따로 연 대화(읽기만), 맥락 눈썹 글(「오늘을 보며」).
//   - 「오토야 …」는 말 명령 규칙 먼저(routeWake).
//   - 대화 줄 짓기(buildTurns): 말 · OTTO 말 · 그 아래 영수증 줄(OTTO 가 한 일 = 명령 기록 command_runs, 확인이 필요한 쓰기 = 승인).
//   - 흘러오는 답을 문장 단위로 가르기(sentencesOf) — 문장마다 페이드로 들어온다.
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import type { Approval, Message } from "../api.ts";
import { commandsApi, type CommandOutcome, type CommandRunView, type CommandsApi, isWakeText } from "../heard/commands.tsx";
import { tabLabel, type TabId } from "../nav.ts";
import { t } from "../i18n.ts";
import { recordName } from "../shell/tabs.ts";
import type { AskContext, ChatSheetOpen } from "../shell/line-events.ts";

// ── 하나의 대화(O-69) ─────────────────────────────
// 사용자는 OTTO 하나와 끝없이 이어지는 대화 하나만 본다. 새 대화·대화 목록은 없다. 뒤에서 세션을 바꾸는 것(교대)은 core otto/line.ts 의 일.
// 예전에 따로 연 대화(O-69 전)는 core v50(O-70)이 하나의 대화로 옮겼다(말의 meta.fromThread — 출처가 바뀌는 자리에 caption).
// 아직 따로 생기는 대화(공유·계획 인터뷰·끝나지 않은 인터뷰)는 알림·승인 카드·찾기가 가리키면 읽기만으로 연다. 합쳐 없어진 대화를 가리키면 하나의 대화로 간다.

/** 대화 쪽이 보일 것 */
export type ConvView =
  /** 하나의 OTTO 대화(소식 줄 — GET /api/otto). focus: 찾기에서 고른 말(그 말까지 거슬러 올라가 보인다) */
  | { kind: "talk"; context: AskContext; focus?: string }
  /** 예전에 따로 연 대화(읽기만). 글을 보내면 하나의 대화로 돌아간다 */
  | { kind: "side"; threadId: string; context: AskContext; focus?: string }
  /** 「오토야 …」를 말 명령으로 처리(outcome null = 처리 중) */
  | { kind: "command"; text: string; context: AskContext; outcome: CommandOutcome | null };

/**
 * 열림 이벤트 → 보일 대화(글은 부른 쪽이 하나의 대화로 보낸다). 대화 번호가 하나의 대화가 아니면 따로 연 대화.
 * mainId 를 아직 모르면 null 을 주고, 그때 대화 번호가 있으면 따로 연 대화로 본다 — 부른 쪽이 먼저 mainId 를 알아 둔다.
 */
export function viewOfOpen(d: Pick<ChatSheetOpen, "text" | "threadId" | "messageId" | "context">, mainId: string | null): Extract<ConvView, { kind: "talk" | "side" }> {
  const focus = d.messageId ? { focus: d.messageId } : {};
  if (d.text?.trim() || !d.threadId || d.threadId === mainId) return { kind: "talk", context: d.context, ...focus };
  return { kind: "side", threadId: d.threadId, context: d.context, ...focus };
}

/** 같은 말은 하나로(뒤에 온 것이 이긴다 — 상태가 바뀐 말), 시간순 */
export function mergeById<T extends { id: string; createdAt: string }>(a: T[], b: T[]): T[] {
  const m = new Map<string, T>();
  for (const x of a) m.set(x.id, x);
  for (const x of b) m.set(x.id, x);
  return [...m.values()].sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0));
}

/** 맥락 눈썹 글: 「오늘을 보며」·「설정를 보며」 */
/** 받침 없이 읽는 메뉴 이름(ASIDE·WORK·LIVE) — 「WORK를 보며」 */
const OPEN_NAMES: ReadonlySet<string> = new Set(["errands", "workshop", "heard"]);

export function contextEyebrow(c: AskContext): string {
  // 대상이 있으면 그 이름(O-77) — 무엇을 보고 있는 줄로 OTTO 가 아는지 그대로
  const g = c.target;
  if (c.screen === "otto") return t("otto.contextTalk");
  if (g?.kind === "record") return t("otto.contextTarget", { name: recordName(g.id) });
  if (g?.name && g.kind !== "today" && g.kind !== "plan") return t("otto.contextTarget", { name: g.name });
  // 자리가 아닌 화면(O-79 — 왼쪽 단의 제 줄 이름으로)
  const at = c.screen ?? ""; // 옛 메시지의 맥락에는 화면이 없다
  if (at === "inbox") return t("otto.contextTab", { name: t("shell.inbox") });
  if (at.startsWith("workshop/drafts")) return t("otto.contextTab", { name: t("shell.library") });
  if (at.startsWith("tools")) return t("otto.contextTabOpen", { name: t("shell.tools") });
  return c.tab === "settings" ? t("otto.contextSettings") : t(OPEN_NAMES.has(c.tab) ? "otto.contextTabOpen" : "otto.contextTab", { name: tabLabel(c.tab as TabId) });
}

/**
 * 「오토야 …」 글을 말 명령 규칙으로 먼저(POST /api/commands). 결과가 있으면 그 결과. 「오토야」가 아니거나 규칙으로 못 읽었거나(unknown·agent)
 * 명령 API 가 실패하면 null — 부른 쪽이 그 글을 대화로 보낸다(대화 턴도 wake).
 */
export async function routeWake(text: string, a: Pick<CommandsApi, "handle"> = commandsApi): Promise<CommandOutcome | null> {
  if (!isWakeText(text)) return null;
  try {
    const out = await a.handle(text);
    return out.status === "unknown" || out.status === "agent" ? null : out;
  } catch {
    return null;
  }
}

// ── 영수증 줄 ─────────────────────────────

/** 영수증 줄 한 줄의 뜻 */
export interface ReceiptView {
  key: string;
  /** 넣은 것(「할 일 넣음」) */
  what: string;
  /** 어디에·무엇(「내일 15:00 치과」) */
  where: string;
  state: "done" | "undone" | "asked" | "approved" | "denied" | "failed";
  /** 되돌리기(명령 번호) */
  runId?: number;
  /** 넣기·그만(승인 id) */
  approvalId?: string;
}

/** 쓰기 종류 → 「~ 넣음」 낱말. 모르는 것은 「한 일」 */
const ACTION_WORD: [RegExp, () => string][] = [
  [/todo|tasks?_/, () => t("otto.wordTodo")],
  [/calendar|event/, () => t("otto.wordEvent")],
  [/record|ledger|line/, () => t("otto.wordRecord")],
  [/memo|note/, () => t("otto.wordMemo")],
  [/memory/, () => t("otto.wordMemory")],
  [/mail|gmail|draft/, () => t("otto.wordDraft")],
];
export function actionWord(action: string): string {
  for (const [re, w] of ACTION_WORD) if (re.test(action)) return w();
  return "";
}

/** 「할 일: 러닝 (내일 07:00 알림)」 → ["할 일", "러닝 · 내일 07:00 알림"] */
export function splitSummary(summary: string): [string, string] {
  const s = summary.trim();
  const m = /^([^:：]{1,12})[:：]\s*(.+)$/.exec(s);
  const head = m ? m[1]!.trim() : "";
  const body = (m ? m[2]! : s).replace(/\s*\(([^)]+)\)\s*$/, " · $1").trim();
  return [head, body];
}

/** 명령 한 줄 → 영수증. 읽기만 한 것(read)은 영수증이 없다(null) */
export function receiptOfRun(r: CommandRunView & { kind?: string; summary?: string }): ReceiptView | null {
  if (r.kind === "read") return null;
  const [head, body] = splitSummary(r.summary ?? "");
  const word = head || actionWord(r.action);
  const where = body || r.notice.replace(/\s*(?:을|를)?\s*(?:넣었어요|적었어요|만들었어요|바꿨어요|했어요)[.!]?$/, "").trim();
  const state: ReceiptView["state"] = r.status === "undone" ? "undone" : r.status === "failed" ? "failed" : r.status === "asked" ? "asked" : "done";
  return {
    key: `run:${r.id}`,
    what:
      state === "failed"
        ? word ? t("otto.rcFailed", { word }) : t("otto.rcFailedAny")
        : state === "asked"
          ? word ? t("otto.rcWaiting", { word }) : t("otto.rcWaitingAny")
          : word ? t("otto.rcDone", { word }) : t("otto.rcDoneAny"),
    where,
    state,
    ...(r.reversible && state === "done" ? { runId: r.id } : {}),
  };
}

/** 승인 → 영수증(확인이 필요한 쓰기: 「넣기 · 그만」) */
export function receiptOfApproval(a: Approval): ReceiptView | null {
  if (a.status === "withdrawn" || a.status === "expired") return null;
  const [head, body] = splitSummary(a.summary);
  const word = head.replace(/\s*(넣기|만들기|보내기)$/, "") || actionWord(a.action);
  const state: ReceiptView["state"] = a.status === "pending" ? "asked" : a.status === "denied" ? "denied" : "approved";
  return {
    key: `ap:${a.id}`,
    what:
      state === "asked"
        ? word ? t("otto.rcAsk", { word }) : t("otto.rcAskAny")
        : state === "denied"
          ? word ? t("otto.rcDenied", { word }) : t("otto.rcDeniedAny")
          : word ? t("otto.rcDone", { word }) : t("otto.rcApprovedAny"),
    where: body || a.summary,
    state,
    ...(state === "asked" ? { approvalId: a.id } : {}),
  };
}

// ── 대화 줄 짓기 ─────────────────────────────

export type Turn =
  | { kind: "me"; id: string; at: string; m: Message }
  | { kind: "otto"; id: string; at: string; m: Message; receipts: ReceiptView[] }
  /** OTTO 말 없이 남은 영수증(답 앞에 생긴 명령 등) */
  | { kind: "receipts"; id: string; at: string; receipts: ReceiptView[] };

type Timed = { at: string; r: ReceiptView };

/**
 * 말·OTTO 말·영수증을 한 줄기로. 영수증은 그것을 한(또는 물은) OTTO 말 아래에 붙는다:
 *   - 생긴 시각 바로 뒤의 OTTO 말이 다음 내 말보다 앞이면 그 말(답을 쓰는 동안 한 일).
 *   - 아니면 그 시각 바로 앞의 OTTO 말(답을 마친 뒤 물은 확인 — 새로 보낸 내 말이 그 사이에 끼지 않는다).
 * 둘 다 없으면(아직 OTTO 말이 없음) 맨 끝에 따로 남는다.
 */
export function buildTurns(messages: Message[], runs: (CommandRunView & { kind?: string; summary?: string })[], approvals: Approval[], threadId?: string): Turn[] {
  const timed: Timed[] = [
    ...runs
      .filter((r) => !threadId || r.threadId === threadId)
      .map((r) => ({ at: r.createdAt ?? "", r: receiptOfRun(r) }))
      .filter((x): x is Timed => x.r !== null),
    ...approvals.map((a) => ({ at: a.createdAt, r: receiptOfApproval(a) })).filter((x): x is Timed => x.r !== null),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const sorted = [...messages].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  // 같은 초에 저장된 명령과 답을 엮도록 영수증 시각을 2초 앞당겨 본다
  const early = (iso: string) => new Date(Date.parse(iso) - 2000).toISOString();
  const byMsg = new Map<number, ReceiptView[]>();
  const rest: Timed[] = [];
  for (const x of timed) {
    const e = early(x.at);
    const nextOtto = sorted.findIndex((m) => m.role !== "user" && m.createdAt >= e);
    const nextUser = sorted.findIndex((m) => m.role === "user" && m.createdAt > x.at);
    let idx = nextOtto >= 0 && (nextUser < 0 || nextOtto < nextUser) ? nextOtto : -1;
    if (idx < 0) {
      const before = nextUser < 0 ? sorted.length : nextUser;
      for (let i = before - 1; i >= 0; i--)
        if (sorted[i]!.role !== "user" && sorted[i]!.createdAt <= x.at) {
          idx = i;
          break;
        }
    }
    if (idx < 0) rest.push(x);
    else byMsg.set(idx, [...(byMsg.get(idx) ?? []), x.r]);
  }
  const out: Turn[] = sorted.map((m, i) =>
    m.role === "user" ? { kind: "me", id: m.id, at: m.createdAt, m } : { kind: "otto", id: m.id, at: m.createdAt, m, receipts: byMsg.get(i) ?? [] },
  );
  if (rest.length > 0) out.push({ kind: "receipts", id: `rest:${rest[0]!.r.key}`, at: rest[0]!.at, receipts: rest.map((x) => x.r) });
  return out;
}

// ── 흘러오는 글 ─────────────────────────────

/** 글을 문장으로 가른다(마침표·물음표·느낌표·줄바꿈 뒤). 마지막 조각은 아직 덜 온 문장일 수 있다 */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  const re = /[^.!?。…\n]*(?:[.!?。…]+["'」』)]*\s*|\n+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0] === "") {
      re.lastIndex++;
      continue;
    }
    out.push(m[0]);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.filter((s) => s.length > 0);
}

/** 시각 「09:05」(주인 시간대) */
export function hhmm(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : localHm(ms);
}

/** 날 머리: 오늘이면 null, 어제면 「어제」, 그 밖은 「12월 7일 월」 */
export function dayHead(iso: string, now: number): string | null {
  const day = (ms: number) => localDay(ms);
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  if (day(ms) === day(now)) return null;
  if (day(ms) === day(now - 86_400_000)) return t("otto.yesterday");
  const d = wallClock(ms);
  return t("otto.dayHead", { month: t("otto.months").split(",")[d.getUTCMonth()]!, day: d.getUTCDate(), weekday: t("otto.weekdays").split(",")[d.getUTCDay()]! });
}

/** 같은 날 묶음의 첫 줄마다 날 머리 */
export function dayKey(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : localDay(ms);
}

/** 예전에 따로 연 대화에서 옮겨 온 말이면 그 대화(core v50 — meta.fromThread, O-70). 아니면 null */
export function originOf(m: Pick<Message, "meta">): { id: string; title: string } | null {
  const f = (m.meta as { fromThread?: { id?: unknown; title?: unknown } } | null)?.fromThread;
  return f && typeof f.id === "string" ? { id: f.id, title: typeof f.title === "string" ? f.title : "" } : null;
}

/**
 * 말 차례에서 출처가 바뀌는 자리(O-70): 옮겨 온 이야기가 시작되면 from(그 대화 제목), 그 뒤 하나의 대화 말로 돌아오면 back.
 * 날 머리가 끼면(fresh) 새로 센다 — 날이 바뀐 뒤 첫 말이 옮겨 온 것이면 다시 from 을 단다(돌아옴 표시는 날 머리로 충분).
 */
export function originMark(prev: string | null | undefined, cur: { id: string; title: string } | null): { kind: "from"; title: string } | { kind: "back" } | null {
  if (cur) return prev === cur.id ? null : { kind: "from", title: cur.title };
  return typeof prev === "string" ? { kind: "back" } : null;
}

// ── 답하지 못한 때(J1-6) ─────────────────────────────
// 모델·인증 실패 글(「Not logged in · Please run /login」 등 SDK 가 답 자리에 넣는 영어 날 글)은 OTTO 목소리(명조)로 보이지 않는다.
// 그 자리에 인주 label 「확인 필요」 + caption 한 줄(docs/design.md §3 오류 공통 규칙). core agent/model-failure.ts·accounts.ts 와 같은 낱말.

const LOGIN_RE = /not logged in|login expired|please run \/login|authentication_failed|failed to authenticate|invalid (?:api|x-api) key|oauth token|apikeyhelper/i;
const LIMIT_RE = /hit your [\w\s-]{0,20}limit|usage limit|limit reached|rate[ _-]?limit|out of (?:extra )?usage|\b429\b/i;
const RAW_RE = /^API Error\b|\boverloaded(?:_error)?\b|credit balance is too low|^Error:|ECONN|ETIMEDOUT|session_closed|thread_busy/i;

/** 답 글 전체가 영어 날 실패 글인가(한글이 있거나 300자를 넘으면 아님 — 대화 속 「rate limit」 같은 말은 그대로) */
export function isRawFailureText(s: string): boolean {
  const x = s.trim();
  if (!x || x.length > 300 || /[가-힣]/.test(x)) return false;
  return LOGIN_RE.test(x) || LIMIT_RE.test(x) || RAW_RE.test(x);
}

export type FailureKind = "login" | "limit" | "google" | "cut";
export interface Failure {
  kind: FailureKind;
  /** caption 한 줄(쉬운 말) */
  text: string;
  /** 답 글을 감출까(글 전체가 날 실패 글) */
  hideBody: boolean;
}

export const FAILURE_TEXT: Record<FailureKind, string> = {
  get login() { return t("otto.failLogin"); },
  get limit() { return t("otto.failLimit"); },
  get google() { return t("otto.failGoogle"); },
  get cut() { return t("otto.failCut"); },
};

/**
 * OTTO 말 하나가 답하지 못한 말인가. 못 했으면 그 종류와 쉬운 말, 아니면 null.
 *   - 글 전체가 날 실패 글(SDK 가 API 오류로 끝낸 턴 — 상태는 complete 로 저장됨)
 *   - 상태 error(meta.error 는 내부 말이라 보이지 않는다)
 */
export function failureOf(m: Pick<Message, "status" | "content" | "meta">, o: { googleBroken?: boolean; needsGoogle?: (s: string | null) => boolean } = {}): Failure | null {
  const raw = isRawFailureText(m.content);
  if (m.status !== "error" && !raw) return null;
  const err = typeof m.meta?.error === "string" ? m.meta.error : "";
  const all = `${err}\n${raw ? m.content : ""}`;
  const hideBody = raw || m.content.trim() === "(응답 실패)"; // i18n-ignore — core 가 저장하는 표지 글
  const kind: FailureKind = LOGIN_RE.test(all)
    ? "login"
    : LIMIT_RE.test(all)
      ? "limit"
      : m.status === "error" && (o.googleBroken || o.needsGoogle?.(err) || o.needsGoogle?.(m.content))
        ? "google"
        : "cut";
  return { kind, text: FAILURE_TEXT[kind], hideBody };
}

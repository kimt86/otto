// OTTO 대화의 계산(순수) — docs/design.md §5.6. 화면은 conversation.tsx·turn.tsx·receipt-line.tsx.
//   - 어느 대화에 이어 쓰나(30분 안이면 앞 대화, 아니면 새 대화), 맥락 눈썹 글(「오늘을 보며」).
//   - 「오토야 …」는 말 명령 규칙 먼저(routeWake).
//   - 대화 줄 짓기(buildTurns): 말 · OTTO 말 · 그 아래 영수증 줄(OTTO 가 한 일 = 명령 기록 command_runs, 확인이 필요한 쓰기 = 승인).
//   - 흘러오는 답을 문장 단위로 가르기(sentencesOf) — 문장마다 페이드로 들어온다.
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import type { Approval, Message, Thread } from "../api.ts";
import { commandsApi, type CommandOutcome, type CommandRunView, type CommandsApi, isWakeText } from "../heard/commands.tsx";
import { tabLabel, type TabId } from "../nav.ts";
import { pendingFirst } from "../otto-chat.ts";
import { t } from "../i18n.ts";
import type { AskContext, ChatSheetOpen } from "../shell/line-events.ts";

// ── 이어 쓸 대화 ─────────────────────────────

/** 앞 대화에 이어 쓰는 시간 — 이보다 오래 쉬었으면 새 대화(기본값, docs/open-items.md U18) */
export const CHAT_CONTINUE_MS = 30 * 60_000;
/** 마지막으로 쓴 대화(localStorage) */
export const CHAT_LAST_KEY = "otto.chatSheet";

export type LastThread = { threadId: string; at: number };

export function parseLastThread(raw: string | null): LastThread | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LastThread>;
    return typeof v.threadId === "string" && v.threadId && typeof v.at === "number" && Number.isFinite(v.at) ? { threadId: v.threadId, at: v.at } : null;
  } catch {
    return null;
  }
}

/** 이어 쓸 대화: 마지막으로 쓴 지 CHAT_CONTINUE_MS 안이면 그 대화, 아니면 null(새 대화) */
export const continueThreadId = (last: LastThread | null, now: number): string | null => (last && now - last.at >= 0 && now - last.at < CHAT_CONTINUE_MS ? last.threadId : null);

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
export const readLastThread = (s: Store | null = store()): LastThread | null => parseLastThread(s?.getItem(CHAT_LAST_KEY) ?? null);
export function saveLastThread(v: LastThread | null, s: Store | null = store()): void {
  try {
    if (v) s?.setItem(CHAT_LAST_KEY, JSON.stringify(v));
    else s?.removeItem(CHAT_LAST_KEY);
  } catch {
    /* 사생활 보호 창 — 이어 쓰기만 안 된다 */
  }
}

/** 대화 쪽이 보일 것 */
export type ConvView =
  /** 대화 하나(nonce: 같은 대화에 새 글이 오면 다시 보낸다) */
  | { kind: "thread"; threadId: string; context: AskContext; nonce: number }
  /** 빈 새 대화(자리별 제안 셋) */
  | { kind: "new"; context: AskContext }
  /** 새 대화를 만드는 중(보낸 글은 이미 내 말로 보인다) */
  | { kind: "creating"; text: string; context: AskContext }
  /** 새 대화를 만들지 못함 */
  | { kind: "failed"; text: string; context: AskContext; error: string }
  /** 「오토야 …」를 말 명령으로 처리(outcome null = 처리 중) */
  | { kind: "command"; text: string; context: AskContext; outcome: CommandOutcome | null };

/**
 * 열림 이벤트 → 보일 대화. 글이면 이어 쓸 대화(30분 안) 또는 새 대화를 만들어 그 대화의 첫 글로 맡긴다(pendingFirst).
 * 대화 만들기가 실패하면 예외.
 */
export async function resolveOpen(
  d: ChatSheetOpen,
  deps: { last: LastThread | null; now: number; nonce: number; createThread: () => Promise<Pick<Thread, "id">> },
): Promise<ConvView> {
  if (d.threadId) return { kind: "thread", threadId: d.threadId, context: d.context, nonce: deps.nonce };
  const text = d.text?.trim();
  if (!text) return { kind: "new", context: d.context };
  const id = continueThreadId(deps.last, deps.now) ?? (await deps.createThread()).id;
  pendingFirst.set(id, { text, attachments: [] });
  return { kind: "thread", threadId: id, context: d.context, nonce: deps.nonce };
}

/** 맥락 눈썹 글: 「오늘을 보며」·「나와 OTTO를 보며」 */
export function contextEyebrow(c: AskContext): string {
  return c.tab === "settings" ? t("otto.contextSettings") : t("otto.contextTab", { name: tabLabel(c.tab as TabId) });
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

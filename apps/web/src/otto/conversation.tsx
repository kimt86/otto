// OTTO 대화 — docs/design.md §5.6. 옛 chat-sheet.tsx·side-conversation.tsx(모모 대화 화면을 옮긴 것)를 걷고 새로 짰다.
//   대화는 하나(O-69): 사용자는 OTTO 하나와 끝없이 이어지는 대화 하나만 본다(GET /api/otto — core 소식 줄). 새 대화·대화 목록 없음.
//       뒤에서 SDK 세션을 바꾸는 것(교대)은 core 의 일이라 화면에 드러나지 않는다. 위로 올리면 더 예전 쪽(GET /api/otto/messages?before=)이 이어 붙는다.
//       예전에 따로 연 대화(O-69 전)는 알림·승인 카드·찾기가 가리킬 때만 읽기만으로 연다. 글을 보내면 늘 하나의 대화로.
//   폰: 대화가 필요하면 Sheet 가 peek(0.5)로 올라 답 하나만 보이고 뒤 화면은 그대로다. 위로 끌면 half·full 에서 대화 전체. 아래로 끌어 닫아도 대화는 남는다.
//   넓은 화면: OTTO 여백 단에 늘 열려 있고 그 하나의 대화가 보인다(대화가 아직 비었으면 오늘 OTTO 가 먼저 한 말 + 제안 셋). 맨 아래는 OTTO 줄(발).
//   머리 한 줄: label 「오늘을 보며」(누르면 맥락 떼기). 따로 연 대화를 볼 때만 오른쪽 「지금 이야기로」.
//   OTTO 가 한 일은 답 아래 영수증 줄(되돌리기 = POST /api/commands/:id/undo), 확인이 필요한 쓰기는 「넣기 · 그만」(승인 approve·deny).
// OTTO 줄(shell/use-line.ts)·찾기·승인 알림이 window 이벤트 "otto:chat-sheet"(shell/line-events.ts)를 내면 여기서 받는다.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, AuthError, BusyError, NotFoundError, sendMessage, type Approval, type ChatContext, type Message, type OttoAttachment } from "../api.ts";
import { commandsApi, runOfEvent, upsertRun, type CommandRunView } from "../heard/commands.tsx";
import { onCore } from "../heard/core-events.ts";
import type { Tab } from "../nav.ts";
import { applyTurnEvent, newDraft, type Draft } from "../otto-chat.ts";
import { fillLine, onChatSheet, type AskContext, type ChatSheetOpen } from "../shell/line-events.ts";
import { Sheet, sheetHeights, type Detent } from "../design/sheet.tsx";
import { WordLinks } from "../design/words.tsx";
import { OttoDot } from "../design/otto-dot.tsx";
import { prefersReducedMotion } from "../design/spring.ts";
import { buildTurns, contextEyebrow, dayHead, dayKey, mergeById, originMark, originOf, receiptOfRun, routeWake, viewOfOpen, type ConvView, type ReceiptView, type Turn } from "./conversation-model.ts";
import { Receipts, type ReceiptActs, type ReceiptFail } from "./receipt-line.tsx";
import { DraftLine, MeBrief, MeLine, OttoLine } from "./turn.tsx";
import { MarginQuiet, Suggestions } from "./suggestions.tsx";
import { BundlePanel, JumpStrip, type PageData } from "./bundle.tsx";
import { answerOf, jumpsOf, pageRows, type PageRow } from "./say-model.ts";
import { AutoLine } from "./auto-line.tsx";
import type { SayFace } from "@otto/shared/say-page";
import { t, useT } from "../i18n.ts";
import { docsOf, lastShown } from "./docs-api.ts";
import "./otto.css";

type RunRow = CommandRunView & { kind?: string; summary?: string };

/** 대화 시트 peek 높이(화면 비율): 아래 OTTO 줄을 빼고도 내 말 칩 + 답 네 줄 + 영수증 한 줄이 보이게(J1-6, docs/open-items/J1-6.md). Sheet 가 half-0.05 로 묶는다 */
export const CONV_PEEK = 0.5;
/** 대화 시트 half 높이: peek(0.5)과 눈에 띄게 다르게(J1-6 다듬기). 「더 보기」가 이 높이로 올린다 */
export const CONV_HALF = 0.7;

/**
 * 「더 보기」가 올릴 자리: 답+영수증(need, px)이 half 본문에 다 들어가면 half, 아니면 full.
 * half 본문 높이 = 지금 peek 본문 높이 + 두 자리 차이(화면 비율 × 화면 높이).
 */
export function moreDetent(need: number, peekBody: number, vh: number): Detent {
  const H = sheetHeights(CONV_PEEK, CONV_HALF);
  return need > peekBody + (H.half - H.peek) * vh ? "full" : "half";
}

/**
 * 한 턴 보내고 흘러오는 답을 붙인다(SSE — api.ts sendMessage). user: 서버가 저장한 내 글, draft: 답 초안 고치기.
 */
export async function runTurn(
  threadId: string,
  text: string,
  attachments: OttoAttachment[],
  context: ChatContext | undefined,
  on: {
    user: (m: Message) => void;
    draft: (f: (d: Draft | null) => Draft | null) => void;
  },
): Promise<void> {
  await sendMessage(
    threadId,
    text,
    (e) => {
      if (e.type === "user") on.user(e.message);
      else on.draft((d) => d && applyTurnEvent(d, e));
    },
    undefined,
    attachments,
    context,
  );
}

/**
 * OTTO 줄에서 넘어온 글을 보낸다. 대화를 먼저 다시 읽어 보이고 보낸다. 대화가 아직 답하는 중이면
 * 보내지 않고 글을 OTTO 줄에 돌려준다. 읽지 못했으면 역시 돌려준다.
 */
export async function sendPendingFirst(
  first: Ask,
  deps: {
    load: () => Promise<{ busy?: boolean } | null>;
    send: (text: string, attachments: OttoAttachment[], context?: ChatContext) => Promise<void>;
    fill: (text: string) => void;
    busy: () => void;
  },
): Promise<"sent" | "busy" | "unloaded"> {
  const th = await deps.load();
  if (!th) {
    deps.fill(first.text);
    return "unloaded";
  }
  if (th.busy) {
    deps.fill(first.text);
    deps.busy();
    return "busy";
  }
  await deps.send(first.text, first.attachments, first.context);
  return "sent";
}

/** 영수증 단추가 실패했을 때 그 줄 아래 caption 한 줄(내부 말 대신 쉬운 말) */
export function receiptFailText(key: string, e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (key.startsWith("run:")) return /이미 되돌렸/.test(msg) ? t("otto.failAlreadyUndone") : t("otto.failCantUndo");
  return /이미|already/.test(msg) ? t("otto.failAlreadyDecided") : t("otto.failCantAdd");
}

/**
 * 영수증 단추 일(되돌리기·넣기·그만) — 부른 API 를 시험이 본다.
 * 실패는 상자 토스트 대신 그 영수증 줄 아래 「확인 필요」 한 줄(onFail). 로그인이 풀린 것만 onError 로 올린다.
 */
export function receiptActions(o: {
  undo: (id: number) => Promise<{ run?: CommandRunView }>;
  approve: (id: string) => Promise<Approval>;
  deny: (id: string) => Promise<Approval>;
  onRun: (r: CommandRunView) => void;
  onApproval: (a: Approval) => void;
  onError: (e: unknown) => void;
  onFail?: (f: ReceiptFail | null) => void;
  setBusy: (key: string | null) => void;
}): Required<Omit<ReceiptActs, "busy" | "fail">> {
  const wrap = async (key: string, f: () => Promise<void>) => {
    o.setBusy(key);
    o.onFail?.(null);
    try {
      await f();
    } catch (e) {
      if (o.onFail && !(e instanceof AuthError)) o.onFail({ key, text: receiptFailText(key, e) });
      else o.onError(e);
    } finally {
      o.setBusy(null);
    }
  };
  return {
    onUndo: (id) =>
      void wrap(`run:${id}`, async () => {
        const r = await o.undo(id);
        if (r.run) o.onRun(r.run);
      }),
    onApprove: (id) => void wrap(`ap:${id}`, async () => o.onApproval(await o.approve(id))),
    onDeny: (id) => void wrap(`ap:${id}`, async () => o.onApproval(await o.deny(id))),
  };
}

/** 대화 줄기 그리기(상태 없음 — 시험이 그대로 그린다). compact: 시트 peek — 마지막 답 하나만 */
export function TurnList({
  turns,
  draft,
  remoteBusy = false,
  compact = false,
  acts,
  googleBroken = false,
  freshId = null,
  foundId = null,
  now = Date.now(),
  onStop,
  onRetry,
  onMore,
  page,
}: {
  turns: Turn[];
  /** PC 대화 한 장(O-98): OTTO 말은 지면, 같은 세션의 하루치 보고는 판 하나 */
  page?: PageData | undefined;
  draft: Draft | null;
  remoteBusy?: boolean;
  compact?: boolean;
  acts?: ReceiptActs;
  googleBroken?: boolean;
  freshId?: string | null;
  /** 찾기에서 고른 말(인주 물이 머물다 사라진다) */
  foundId?: string | null;
  now?: number;
  onStop?: () => void;
  /** 답하지 못한 OTTO 말의 「다시」 — 그 앞 내 말을 다시 보낸다 */
  onRetry?: (text: string) => void;
  /** peek 에서 답이 넘칠 때 「더 보기」(half 로) */
  onMore?: () => void;
}) {
  const t = useT();
  const waiting = draft !== null || remoteBusy;
  // peek(답 하나): 마지막 OTTO 말과 그 앞 내 말(칩 한 줄) — 무엇에 대한 답인지 보인다. 기다리는 동안은 보낸 말 칩 + 생각 중 줄
  let shown = turns;
  let briefMe: string | null = null;
  if (compact) {
    if (draft) {
      shown = [];
      briefMe = draft.userText || null;
    } else {
      let at = -1;
      for (let i = turns.length - 1; i >= 0; i--)
        if (turns[i]!.kind !== "me") {
          at = i;
          break;
        }
      const lastOtto = at >= 0 ? turns[at]! : null;
      const mine = lastOtto ? [...turns.slice(0, at)].reverse().find((x) => x.kind === "me") : turns.at(-1);
      shown = lastOtto ? [lastOtto] : [];
      if (mine?.kind === "me") briefMe = mine.m.content;
    }
  }
  // 펼친 대화: 서버가 내 말을 저장하면(savedId) 저장된 칩이 같은 자리에 보이므로 보내는 중 칩은 접는다
  const showMine = !compact && !!draft && !!draft.userText && !draft.savedId;
  // 「다시」: OTTO 말 바로 앞 내 말
  const retryOf = (i: number): (() => void) | undefined => {
    if (!onRetry || waiting) return undefined;
    const me = [...shown.slice(0, i)].reverse().find((x) => x.kind === "me");
    const text = me?.kind === "me" ? me.m.content : briefMe;
    return text ? () => onRetry(text) : undefined;
  };
  // 같은 문서가 여러 답에 있으면 마지막 답에만 띄운다(O-77)
  const lastDoc = lastShown(turns.flatMap((x) => (x.kind === "otto" ? [x.m] : [])));
  const docsAt = (m: Message) => new Set(docsOf(m).filter((d) => lastDoc.get(d.id) === m.id).map((d) => d.id));
  // OTTO 자신의 말: 답은 하나의 대화로 간다. 그 뒤에 내가 한 말이 있으면 지난 물음이다
  const pageOf = (m: Message, p: PageData) => {
    const face = p.faces[m.id];
    const answer = face?.asks ? answerOf(m, face.asks, p.messages) : null;
    return { face, answer, way: face?.asks && p.toOtto ? { to: "OTTO", send: p.toOtto } : null };
  };
  const out: ReactNode[] = [];
  let peekReceipts: ReceiptView[] = [];
  let day = "";
  /** 바로 앞 말의 출처(옮겨 온 대화 번호 · null = 하나의 대화 · undefined = 날 머리 뒤 처음) */
  let origin: string | null | undefined;
  const rows: PageRow[] = page && !compact ? pageRows(shown) : shown.map((turn) => ({ kind: "turn", turn }));
  rows.forEach((row) => {
    const x: Turn = row.kind === "bundle" ? row.b.items.at(-1)! : row.turn;
    const k = dayKey(x.at);
    if (!compact && k && k !== day) {
      day = k;
      origin = undefined;
      const head = dayHead(x.at, now);
      out.push(
        <p key={`d:${k}`} className="t-label otto-day">
          {head ?? t("otto.today")}
        </p>,
      );
    }
    if (!compact && x.kind !== "receipts") {
      const cur = originOf(x.m);
      const mark = originMark(origin, cur);
      origin = cur?.id ?? null;
      if (mark)
        out.push(
          <p key={`o:${x.id}`} className="t-caption otto-origin" data-origin={mark.kind}>
            {mark.kind === "from" ? t("otto.mergedFrom", { title: mark.title }) : t("otto.mergedBack")}
          </p>,
        );
    }
    if (row.kind === "bundle") out.push(<BundlePanel key={row.b.key} b={row.b} page={page!} googleBroken={googleBroken} foundId={foundId} freshId={freshId} docsAt={docsAt} {...(acts ? { acts } : {})} />);
    else if (x.kind === "me") out.push(<MeLine key={x.id} m={x.m} found={x.id === foundId} />);
    else if (x.kind === "otto") {
      // peek: 영수증은 답 글과 떼어 시트 아래(OTTO 줄 바로 위)에 늘 보이게 — 답 글만 그 위에서 잘린다
      if (compact) peekReceipts = x.receipts;
      out.push(<OttoLine key={x.id} m={x.m} receipts={compact ? [] : x.receipts} googleBroken={googleBroken} fresh={x.id === freshId} found={x.id === foundId} onRetry={retryOf(shown.indexOf(x))} docs={compact ? "brief" : docsAt(x.m)} page={page && !compact ? pageOf(x.m, page) : undefined} {...(acts ? { acts } : {})} />);
    }
    else out.push(<Receipts key={x.id} items={x.receipts} {...(acts ? { acts } : {})} />);
  });
  return (
    <div className="otto-turns" data-compact={compact ? "" : undefined} data-page={page && !compact ? "" : undefined}>
      {briefMe && <MeBrief text={briefMe} pending={!!draft} />}
      {out}
      {draft && showMine && (
        <MeLine
          pending
          m={{
            id: "",
            threadId: draft.threadId,
            content: draft.userText,
            createdAt: new Date().toISOString(),
            meta: null,
          }}
        />
      )}
      {waiting && <DraftLine draft={draft} remote={remoteBusy && !draft} {...(onStop ? { onStop } : {})} />}
      {compact && !waiting && (peekReceipts.length > 0 || onMore) && <PeekFoot receipts={peekReceipts} {...(acts ? { acts } : {})} {...(onMore ? { onMore } : {})} />}
    </div>
  );
}

/** 넘침 재기: 답 글(foot 바로 앞)의 아래 끝이 아래에 붙은 자리에 가려졌나 */
export function hiddenUnder(above: { bottom: number } | null | undefined, foot: { top: number }): boolean {
  return !!above && above.bottom > foot.top + 2;
}

/**
 * peek 아래 끝(OTTO 줄 바로 위)에 붙는 자리: 영수증 줄(늘 보임) + 답이 넘칠 때만 paper-raised 페이드와 caption 「더 보기」(half 로).
 * 시트 본문(.d-sheet__body) 안에서 sticky 로 아래에 붙는다.
 */
export function PeekFoot({ receipts, acts, onMore }: { receipts: ReceiptView[]; acts?: ReceiptActs; onMore?: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const body = ref.current?.closest?.(".d-sheet__body") as HTMLElement | null | undefined;
    if (!body) return;
    const check = () => {
      const f = ref.current;
      if (f) setOver(hiddenUnder(f.previousElementSibling?.getBoundingClientRect(), f.getBoundingClientRect()));
    };
    check();
    body.addEventListener("scroll", check, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(body);
    if (body.firstElementChild) ro?.observe(body.firstElementChild);
    return () => {
      body.removeEventListener("scroll", check);
      ro?.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className="otto-peek-foot" data-over={over ? "" : undefined}>
      {over && onMore && (
        <div className="otto-peek-foot__morerow">
          <button type="button" className="t-caption otto-peek-foot__more" onClick={onMore}>
            {t("otto.more")}
          </button>
        </div>
      )}
      <Receipts items={receipts} {...(acts ? { acts } : {})} />
    </div>
  );
}

/** 안쪽의 마지막 OTTO 답(답하지 못한 줄 포함) */
function lastAnswer(root: Element | null | undefined): HTMLElement | null {
  const all = root?.querySelectorAll?.(".otto-turn--otto:not(.otto-turn--draft), .otto-turn--fail");
  return all && all.length ? (all[all.length - 1] as HTMLElement) : null;
}

/** 대화를 담은 스크롤 칸(폰 시트 본문 · 넓은 화면 여백 단 본문) */
const scrollerOf = (el: Element | null | undefined): HTMLElement | null => (el?.closest?.(".d-sheet__body, .otto-margin__body") as HTMLElement | null | undefined) ?? null;

/** 이만큼 위 끝에 가까워지면 더 예전 쪽을 이어 붙인다(px) */
export const OLDER_EDGE = 160;
/** 찾기에서 고른 말을 찾아 거슬러 올라가는 쪽 수 상한(한 쪽 60말) */
export const FOCUS_PAGES = 40;

/** 대화 한 쪽(읽은 것) */
export type TalkPage = { threadId: string; busy: boolean; messages: Message[]; approvals: Approval[]; hasMore: boolean; faces?: Record<string, SayFace> };

/** 읽기: 하나의 대화(side null)는 마지막 한 쪽(GET /api/otto), 따로 연 대화는 전부(GET /api/threads/:id) */
export async function loadTalkPage(side: string | null, a: Pick<typeof api, "otto" | "thread"> = api): Promise<TalkPage> {
  if (side === null) {
    const r = await a.otto();
    return { threadId: r.thread.id, busy: r.thread.busy, messages: r.messages, approvals: r.approvals, hasMore: r.hasMore, ...(r.faces ? { faces: r.faces } : {}) };
  }
  const r = await a.thread(side);
  return { threadId: r.thread.id, busy: !!r.thread.busy, messages: r.messages, approvals: r.approvals, hasMore: false };
}

/** 대화 한 장(#/otto)의 화면 id — 보고 있는 것이 대화뿐이라 맥락을 싣지 않는다 */
export const TALK_SCREEN = "otto";
export const sentContext = (c: AskContext): ChatContext | undefined => (c.screen === TALK_SCREEN ? undefined : c);

/** OTTO 줄이 맡긴 글(대화가 받아 보낸다) */
export type Ask = { text: string; attachments: OttoAttachment[]; context?: ChatContext };
/** 맡긴 글 상자: 대화가 한 번만 꺼낸다(다시 그려져도 두 번 보내지 않는다) */
export type AskBox = { pending: () => boolean; take: () => Ask | null };

/** 대화 하나: 읽기 · 보내기 · 더 예전 쪽 · 찾은 말로 가기 · 영수증 · 실시간 명령 결과 */
function TalkView({
  side,
  asks,
  askN,
  focus,
  context,
  signal,
  compact,
  googleBroken,
  empty,
  onMain,
  onApprovalChange,
  onChanged,
  onBack,
  onGone,
  onError,
  onMore,
  paged,
}: {
  /** PC 대화 한 장(O-98) */
  paged: boolean;
  /** null = 하나의 대화, 아니면 따로 연 대화 번호(읽기만) */
  side: string | null;
  asks: AskBox;
  /** 맡긴 글이 올 때마다 늘어난다 */
  askN: number;
  focus: string | null;
  context: ChatContext | undefined;
  signal: number;
  compact: boolean;
  googleBroken: boolean;
  /** 아직 아무 말도 없을 때 */
  empty: ReactNode;
  onMain: (id: string) => void;
  onApprovalChange: () => void;
  onChanged: () => void;
  onBack: () => void;
  /** 따로 연 대화가 없어졌을 때(지웠거나 하나의 대화로 합침 — O-70): 하나의 대화에서 같은 말을 찾아 간다 */
  onGone?: () => void;
  onError: (e: unknown) => void;
  /** 「더 보기」: 올릴 자리(half·full) */
  onMore?: (d: Detent) => void;
}) {
  const t = useT();
  const [threadId, setThreadId] = useState<string | null>(side);
  const [messages, setMessages] = useState<Message[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [faces, setFaces] = useState<Record<string, SayFace>>({});
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [olderBusy, setOlderBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [fail, setFail] = useState<ReceiptFail | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [foundId, setFoundId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const end = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  /** 지금 가진 말(더 예전 쪽·다시 읽기를 합칠 때) */
  const msgs = useRef<Message[]>([]);
  const more = useRef(false);
  const olderOn = useRef(false);
  const tidRef = useRef<string | null>(side);
  /** 더 예전 쪽을 붙인 뒤 보던 자리를 지킨다(아래 끝에서 잰 거리) */
  const anchor = useRef<number | null>(null);
  /** 찾은 말로 가는 동안·간 뒤에는 맨 아래로 끌어내리지 않는다(새로 보내면 풀린다) */
  const holdEnd = useRef(!!focus);
  const putMessages = (m: Message[]) => {
    msgs.current = m;
    setMessages(m);
  };

  const load = useCallback(async (): Promise<{ busy: boolean } | null> => {
    try {
      const [p, cmds] = await Promise.all([loadTalkPage(side), commandsApi.recent(100).catch(() => ({ runs: [] as CommandRunView[] }))]);
      const first = msgs.current.length === 0;
      putMessages(mergeById(msgs.current, p.messages));
      setApprovals((xs) => mergeById(xs, p.approvals));
      if (p.faces) setFaces((f) => ({ ...f, ...p.faces }));
      if (first) {
        more.current = p.hasMore;
        setHasMore(p.hasMore);
      }
      tidRef.current = p.threadId;
      setThreadId(p.threadId);
      if (side === null) onMain(p.threadId);
      setRuns((cmds.runs as RunRow[]).filter((x) => x.threadId === p.threadId));
      setLoaded(true);
      setRemoteBusy(p.busy);
      const d = draftRef.current;
      if (d && d.phase === "lost" && !p.busy) setDraft(null);
      return { busy: p.busy };
    } catch (e) {
      if (e instanceof NotFoundError) {
        if (side !== null && onGone) onGone();
        else setMissing(true);
      } else onError(e);
      return null;
    }
  }, [side, onMain, onError, onGone]);

  /** 더 예전 쪽 한 쪽을 앞에 붙인다(하나의 대화만). 붙였으면 true */
  const older = useCallback(async (): Promise<boolean> => {
    const first = msgs.current[0];
    if (side !== null || !more.current || olderOn.current || !first) return false;
    olderOn.current = true;
    setOlderBusy(true);
    try {
      const r = await api.ottoOlder(first.createdAt);
      const sc = scrollerOf(top.current);
      anchor.current = sc ? sc.scrollHeight - sc.scrollTop : null;
      putMessages(mergeById(r.messages, msgs.current));
      setApprovals((xs) => mergeById(r.approvals, xs));
      if (r.faces) setFaces((f) => ({ ...r.faces, ...f }));
      more.current = r.hasMore;
      setHasMore(r.hasMore);
      return r.messages.length > 0;
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      return false;
    } finally {
      olderOn.current = false;
      setOlderBusy(false);
    }
  }, [side, onError]);

  // 앞에 붙인 뒤: 보던 말이 제자리에 있게
  useLayoutEffect(() => {
    const a = anchor.current;
    if (a === null) return;
    anchor.current = null;
    const sc = scrollerOf(top.current);
    if (sc) sc.scrollTop = sc.scrollHeight - a;
  }, [messages]);

  // 위 끝에 가까워지면 더 예전 쪽(펼친 대화에서만 — peek 은 답 하나)
  useEffect(() => {
    const sc = scrollerOf(top.current);
    if (!sc || compact || side !== null) return;
    const on = () => {
      if (sc.scrollTop < OLDER_EDGE) void older();
    };
    sc.addEventListener("scroll", on, { passive: true });
    return () => sc.removeEventListener("scroll", on);
  }, [compact, side, older, loaded]);

  useEffect(() => {
    const d = draftRef.current;
    if ((d && d.phase !== "lost") || asks.pending()) return;
    void load();
  }, [load, signal, asks]);

  // 이 대화에서 바로 실행된 명령(버스 command.run)
  useEffect(
    () =>
      onCore((e) => {
        if (e.type !== "command.run" || e.replay) return;
        const r = runOfEvent(e.data);
        if (r && r.threadId === tidRef.current) setRuns((l) => upsertRun(l, r, 100) as RunRow[]);
      }),
    [],
  );

  /** at: 맡긴 글이 떠난 자리(보내는 사이 화면을 옮겨도 그때 보던 것으로 간다) */
  const send = async (text: string, attachments: OttoAttachment[] = [], at: ChatContext | undefined = context) => {
    const id = tidRef.current;
    if (!id || side !== null) return;
    holdEnd.current = false;
    setFoundId(null);
    setNote(null);
    setDraft(newDraft(id, text));
    try {
      await runTurn(id, text, attachments, at, {
        user: (m) => {
          putMessages(mergeById(msgs.current, [m]));
          setDraft((d) => d && { ...d, savedId: m.id });
        },
        draft: setDraft,
      });
      const before = new Set(msgs.current.map((m) => m.id));
      await load();
      setDraft(null);
      // 방금 온 답은 문단마다 페이드로 들어온다
      setFreshId([...msgs.current].reverse().find((m) => m.role === "assistant" && !before.has(m.id))?.id ?? null);
      onChanged();
    } catch (e) {
      if (e instanceof AuthError) {
        setDraft(null);
        onError(e);
      } else if (e instanceof BusyError) {
        setDraft(null);
        fillLine(text);
        setNote(t("otto.stillTalking"));
        void load();
      } else if (draftRef.current?.text || draftRef.current?.phase === "waiting") {
        setDraft((d) => d && { ...d, phase: "lost" });
        void load();
      } else {
        setDraft(null);
        onError(e);
      }
    }
  };

  const sendRef = useRef(send);
  sendRef.current = send;
  const loadRef = useRef(load);
  loadRef.current = load;
  // OTTO 줄이 맡긴 글: 대화를 다시 읽고(답하는 중이면 줄에 돌려줌) 보낸다
  useEffect(() => {
    const first = asks.take();
    if (!first) return;
    void sendPendingFirst(first, {
      load: () => loadRef.current(),
      send: (text, a, c) => sendRef.current(text, a, c),
      fill: fillLine,
      busy: () => setNote(t("otto.stillTalking")),
    });
  }, [askN, asks, t]);

  // 찾기에서 고른 말: 가진 말에 없으면 더 예전 쪽을 붙여 가며 찾고, 찾으면 그 말을 가운데로 + 인주 물
  const focusTries = useRef(0);
  const focusDone = useRef(!focus);
  useEffect(() => {
    if (!loaded || !focus || focusDone.current) return;
    if (msgs.current.some((m) => m.id === focus)) {
      focusDone.current = true;
      setFoundId(focus);
      const go = () => top.current?.parentElement?.querySelector?.(`[data-msg="${focus.replace(/["\\]/g, "")}"]`)?.scrollIntoView?.({ block: "center" });
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(go);
      else go();
      return;
    }
    if (side === null && more.current && focusTries.current < FOCUS_PAGES) {
      focusTries.current += 1;
      void older().then((ok) => {
        if (!ok) focusDone.current = true;
      });
    } else focusDone.current = true;
  }, [loaded, focus, messages, side, older]);

  const acts = useMemo(
    () =>
      receiptActions({
        undo: commandsApi.undo,
        approve: (aid) => api.approve(aid),
        deny: (aid) => api.deny(aid),
        onRun: (r) => setRuns((l) => upsertRun(l, r, 100) as RunRow[]),
        onApproval: (a) => {
          setApprovals((xs) => xs.map((x) => (x.id === a.id ? a : x)));
          onApprovalChange();
        },
        onError,
        onFail: setFail,
        setBusy: setBusyKey,
      }),
    [onError, onApprovalChange],
  );

  const turns = useMemo(() => buildTurns(messages, runs, approvals, threadId ?? undefined), [messages, runs, approvals, threadId]);
  const page: PageData | undefined =
    paged && side === null
      ? {
          faces,
          messages,
          toSession: async (host, sessionId, text) => {
            await api.ottoSendToSession(host, sessionId, text);
            await load();
          },
          toOtto: draft || remoteBusy ? null : (text) => void send(text),
        }
      : undefined;
  const jumps = useMemo(() => (paged && side === null ? jumpsOf(pageRows(turns)) : []), [paged, side, turns]);
  const jump = (id: string) => {
    const x = id.replace(/["\\]/g, "");
    top.current?.parentElement?.querySelector?.(`[data-last="${x}"], [data-msg="${x}"]`)?.scrollIntoView?.({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };
  const lastId = turns.at(-1)?.id;
  const focusAnswer = useRef(false);
  // 「더 보기」: 답+영수증이 half 에 다 들어가는지 재서 half 또는 full 로, 펼친 뒤 그 답 첫 줄로
  const moreAt = onMore
    ? () => {
        const body = top.current?.closest?.(".d-sheet__body") as HTMLElement | null | undefined;
        const ans = lastAnswer(body);
        const rc = body?.querySelector?.(".otto-peek-foot .otto-receipts");
        const need = (ans?.getBoundingClientRect().height ?? 0) + (rc?.getBoundingClientRect().height ?? 0) + 48;
        focusAnswer.current = true;
        onMore(body && typeof window !== "undefined" ? moreDetent(need, body.clientHeight, window.innerHeight) : "half");
      }
    : undefined;
  // 새 줄이 오면: peek(답 하나)은 그 답의 처음이 보이게, 펼친 대화는 맨 아래로(앞에 붙인 더 예전 쪽은 끌어내리지 않는다 — 마지막 말이 그대로라)
  useEffect(() => {
    // 「더 보기」로 펼쳤으면 그 답의 첫 줄이 본문 위 끝에 오게(맨 아래로 붙으면 답 앞머리가 사라진다)
    if (!compact && focusAnswer.current) {
      focusAnswer.current = false;
      const go = () => lastAnswer(top.current?.parentElement)?.scrollIntoView?.({ block: "start" });
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(go);
      else go();
      return;
    }
    if (holdEnd.current) return;
    if (compact && !(draft && !draft.text)) top.current?.scrollIntoView?.({ block: "start" });
    else end.current?.scrollIntoView?.({ block: "end" });
  }, [lastId, draft?.text.length, draft?.phase, compact]);

  if (missing)
    return (
      <div className="otto-conv__alone">
        <p className="otto-quiet__hello">
          <span className="otto-says__dot">
            <OttoDot size={8} label="" />
          </span>
          {t("otto.threadGone")}
        </p>
        <WordLinks items={[{ label: t("otto.backToTalk"), onClick: onBack }]} />
      </div>
    );
  if (!loaded && turns.length === 0 && !draft) return <div ref={top} className="otto-turns" aria-busy="true" />;
  if (loaded && turns.length === 0 && !draft && side === null)
    return (
      <>
        <div ref={top} className="otto-conv__end" />
        {empty}
      </>
    );
  return (
    <>
      <div ref={top} className="otto-conv__end" />
      {side !== null && !compact && <p className="t-caption otto-conv__side">{t("otto.sideThread")}</p>}
      {!compact && hasMore && (
        <WordLinks className="otto-conv__older" items={[{ label: olderBusy ? t("otto.olderLoading") : t("otto.older"), onClick: () => void older(), disabled: olderBusy }]} />
      )}
      {page && <JumpStrip jumps={jumps} page={page} go={jump} />}
      <TurnList
        turns={turns}
        page={page}
        draft={draft}
        remoteBusy={remoteBusy && !draft}
        compact={compact}
        acts={{ ...acts, busy: busyKey, fail }}
        googleBroken={googleBroken}
        freshId={freshId}
        foundId={foundId}
        {...(side === null && threadId ? { onStop: () => void api.interrupt(threadId).catch(onError), onRetry: (text: string) => void send(text) } : {})}
        {...(moreAt ? { onMore: moreAt } : {})}
      />
      {note && <p className="t-caption otto-conv__note">{note}</p>}
      <div ref={end} className="otto-conv__end" />
    </>
  );
}

/** 「오토야 …」 말 명령 결과: 내 말 · 영수증(되돌리기) 또는 OTTO 한 마디 · 「대화로 이어 가기」 */
export function CommandResult({ v, acts, onChat }: { v: Extract<ConvView, { kind: "command" }>; acts?: ReceiptActs; onChat: () => void }) {
  const t = useT();
  const o = v.outcome;
  const r = o?.run ? receiptOfRun(o.run as RunRow) : null;
  return (
    <div className="otto-turns" data-block="command-result" data-tab={v.context.tab}>
      <MeLine pending m={{ id: "", threadId: "", content: v.text, createdAt: "", meta: null }} />
      {!o ? (
        <DraftLine draft={null} />
      ) : (
        <>
          {(o.text || !r || r.state !== "done") && (
            <div className="otto-turn otto-turn--otto">
              <div className="otto-says-wrap">
                <span className="otto-says__dot">
                  <OttoDot state="done" size={8} label="" />
                </span>
                <div className="otto-says">
                  <p>{o.text || o.notice}</p>
                </div>
              </div>
            </div>
          )}
          {r && <Receipts items={[r]} {...(acts ? { acts } : {})} />}
          <WordLinks className="otto-conv__more" items={[{ label: t("otto.continueChat"), onClick: onChat }]} />
        </>
      )}
    </div>
  );
}

export function OttoConversationHost({
  tab,
  signal = 0,
  googleBroken = false,
  agentMissing = false,
  onChanged = () => {},
  onApprovalChange = () => {},
  onError,
  variant = "sheet",
  foot,
  context: nowContext,
  page = false,
  autoSignal = 0,
  onOpenChange,
}: {
  /** 지금 자리(빈 대화의 제안 셋) */
  tab: Tab;
  signal?: number;
  googleBroken?: boolean;
  agentMissing?: boolean;
  onChanged?: () => void;
  onApprovalChange?: () => void;
  onError: (e: unknown) => void;
  variant?: "sheet" | "margin";
  /** 아래 붙는 OTTO 줄 */
  foot?: ReactNode;
  /** 지금 화면 맥락 */
  context?: AskContext;
  /** 대화 한 장(#/otto)인가 — 폰은 보던 화면의 맥락을 들고 온다(O-100) */
  page?: boolean;
  /** 자동화가 바뀔 때 오른다(O-118) */
  autoSignal?: number;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useT();
  const [view, setView] = useState<ConvView | null>(null);
  const [detent, setDetent] = useState<Detent>("peek");
  const [detached, setDetached] = useState(false);
  const detachedRef = useRef(detached);
  detachedRef.current = detached;
  // 다른 것을 보러 가면 뗀 맥락을 다시 붙인다(떼기는 그 화면에서만)
  const nowScreen = nowContext?.screen;
  useEffect(() => setDetached(false), [nowScreen]);
  const [cmdBusy, setCmdBusy] = useState<string | null>(null);
  const [cmdFail, setCmdFail] = useState<ReceiptFail | null>(null);
  const [askN, setAskN] = useState(0);
  const nonce = useRef(0);
  /** 하나의 대화 번호(처음 읽으면 안다) */
  const mainRef = useRef<string | null>(null);
  const onMain = useCallback((id: string) => {
    mainRef.current = id;
  }, []);
  /** OTTO 줄이 맡긴 글(대화가 한 번 꺼내 보낸다) */
  const askRef = useRef<Ask | null>(null);
  const asks = useMemo<AskBox>(
    () => ({
      pending: () => askRef.current !== null,
      take: () => {
        const a = askRef.current;
        askRef.current = null;
        return a;
      },
    }),
    [],
  );
  const openRef = useRef(false);
  openRef.current = view !== null && view.kind !== "command";
  // Sheet 에 매 렌더 같은 함수를 넘긴다(새 함수면 시트가 초점을 판으로 다시 빼앗던 문제)
  const closeSheet = useCallback(() => setView(null), []);

  const openChat = useCallback(
    async (d: ChatSheetOpen, mine: number) => {
      const text = d.text?.trim();
      let main = mainRef.current;
      // 알림·승인 카드가 가리킨 대화가 하나의 대화인지 알려면 그 번호가 필요하다(처음 한 번)
      if (!text && d.threadId && !main)
        main = await api
          .otto()
          .then((r) => (mainRef.current = r.thread.id))
          .catch(() => null);
      if (nonce.current !== mine) return;
      if (text) {
        const at = detachedRef.current ? undefined : sentContext(d.context);
        askRef.current = { text, attachments: [], ...(at ? { context: at } : {}) };
        setAskN((n) => n + 1);
      }
      setView(viewOfOpen(d, main));
      if (text) onChanged();
    },
    [onChanged],
  );

  const open = useCallback(
    (d: ChatSheetOpen) => {
      nonce.current += 1;
      const mine = nonce.current;
      const text = d.text?.trim();
      // 닫혀 있던 대화를 열면 peek(알림·찾기가 가리킨 말은 half), 열린 대화에 이어 말하면 지금 높이 그대로
      const pointed = !!(d.threadId || d.messageId);
      if (!openRef.current || pointed) setDetent(pointed ? "half" : "peek");
      if (text && !d.routed) {
        void routeWake(text).then((outcome) => {
          if (nonce.current !== mine) return;
          if (outcome) setView({ kind: "command", text, context: d.context, outcome });
          else void openChat(d, mine);
        });
        return;
      }
      void openChat(d, mine);
    },
    [openChat],
  );
  useEffect(() => onChatSheet(open), [open]);

  useEffect(() => onOpenChange?.(view !== null), [view !== null, onOpenChange]);

  const cmdActs = useMemo(
    () =>
      receiptActions({
        undo: commandsApi.undo,
        approve: (id) => api.approve(id),
        deny: (id) => api.deny(id),
        onRun: (run) => setView((v) => (v?.kind === "command" && v.outcome?.run?.id === run.id ? { ...v, outcome: { ...v.outcome, status: run.status, run } } : v)),
        onApproval: () => onApprovalChange(),
        onError,
        onFail: setCmdFail,
        setBusy: setCmdBusy,
      }),
    [onError, onApprovalChange],
  );

  // 넓은 화면 여백 단은 늘 하나의 대화를 보인다(열림 이벤트가 없어도)
  const shown: ConvView | null = view ?? (variant === "margin" ? { kind: "talk", context: nowContext ?? { tab, screen: tab } } : null);
  // 맥락은 늘 지금 보는 화면(O-77 — 한 번 말한 뒤 자리를 옮기면 옛 자리로 남던 것)
  const ctx = nowContext ?? view?.context;
  const sendContext: ChatContext | undefined = detached || !ctx ? undefined : sentContext(ctx);
  const talkPlace = ctx?.screen === TALK_SCREEN;
  const backToTalk = useCallback(() => setView((v) => ({ kind: "talk", context: v?.context ?? nowContext ?? { tab, screen: tab } })), [nowContext, tab]);
  // 따로 연 대화가 없어짐(O-70 — 하나의 대화로 합쳐 지운 것으로 둠): 같은 말(focus)을 하나의 대화에서 찾아 간다. 말 번호는 옮겨도 그대로다
  const sideGone = useCallback(
    () => setView((v) => (v?.kind === "side" ? { kind: "talk", context: v.context, ...(v.focus ? { focus: v.focus } : {}) } : v)),
    [],
  );
  const label = (
    <button
      type="button"
      className="otto-context"
      data-detached={detached ? "" : undefined}
      onClick={() => setDetached((x) => !x)}
      title={detached ? t("otto.attachContext") : t("otto.detachContext")}
    >
      <span className="otto-context__text">{detached ? t("otto.noContext") : ctx ? contextEyebrow(ctx) : "OTTO"}</span>
    </button>
  );
  // 머리 오른쪽: 따로 연 대화를 볼 때만 「지금 이야기로」(새 대화·지난 대화는 없다 — O-69)
  const words = shown?.kind === "side" ? <WordLinks className="otto-conv__words" items={[{ label: t("otto.backToTalk"), onClick: backToTalk }]} /> : undefined;
  const compact = variant === "sheet" && detent === "peek";
  const missing = agentMissing && (
    <p className="t-caption otto-conv__note">
      <span className="t-label">{t("otto.needsCheck")}</span> {t("otto.noSubscription")} ·{" "}
      <a className="otto-says__fix" href="#/settings/account">
        {t("otto.settings")}
      </a>
    </p>
  );

  const body: ReactNode = !shown ? null : shown.kind === "command" ? (
    <CommandResult
      v={shown}
      acts={{ ...cmdActs, busy: cmdBusy, fail: cmdFail }}
      onChat={() => {
        setView({ kind: "talk", context: shown.context });
        fillLine(shown.text.replace(/^\s*(?:어\s*)?오토\s*야?\s*,?\s*/, ""));
      }}
    />
  ) : (
    <TalkView
      key={shown.kind === "side" ? `side:${shown.threadId}:${shown.focus ?? ""}` : `talk:${shown.focus ?? ""}`}
      side={shown.kind === "side" ? shown.threadId : null}
      asks={asks}
      askN={askN}
      focus={shown.focus ?? null}
      context={sendContext}
      signal={signal}
      compact={compact}
      googleBroken={googleBroken}
      empty={variant === "margin" ? <MarginQuiet tab={tab} /> : <Suggestions tab={shown.context.tab} />}
      onMain={onMain}
      onApprovalChange={onApprovalChange}
      onChanged={onChanged}
      onBack={backToTalk}
      onGone={sideGone}
      onError={onError}
      onMore={setDetent}
      paged={variant === "margin" && page}
    />
  );

  if (variant === "margin")
    return (
      <section className="otto-margin" aria-label={t("otto.conversation")}>
        {(!talkPlace || words) && (
          <header className="otto-conv__head">
            {talkPlace ? <span /> : label}
            {words}
          </header>
        )}
        <div className="otto-margin__body">
          {missing}
          {body}
        </div>
        {page && <AutoLine signal={autoSignal} now={Date.now()} />}
        {foot}
      </section>
    );
  return (
    <Sheet open={view !== null} onClose={closeSheet} detent={detent} onDetentChange={setDetent} foot={foot} eyebrow={label} actions={words} peekAt={CONV_PEEK} halfAt={CONV_HALF}>
      <div className="otto-conv" data-detent={detent}>
        {missing}
        {body}
      </div>
    </Sheet>
  );
}

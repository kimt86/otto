// OTTO 대화 — docs/design.md §5.6. 옛 chat-sheet.tsx·side-conversation.tsx(모모 대화 화면을 옮긴 것)를 걷고 새로 짰다.
//   폰: 대화가 필요하면 Sheet 가 peek(30%)로 올라 답 하나만 보이고 뒤 화면은 그대로다. 위로 끌면 half·full 에서 대화 전체.
//       아래로 끌어 닫아도 대화는 남는다(30분 안에 다시 말하면 그 대화에 잇는다).
//   넓은 화면: OTTO 여백 단에 늘 열려 있다. 비면 오늘 OTTO 가 먼저 한 말 + 제안 셋. 맨 아래는 OTTO 줄(발).
//   머리 한 줄: label 「오늘을 보며」(누르면 맥락 떼기) + 오른쪽 「지난 대화 · 새 대화」.
//   OTTO 가 한 일은 답 아래 영수증 줄(되돌리기 = POST /api/commands/:id/undo), 확인이 필요한 쓰기는 「넣기 · 그만」(승인 approve·deny).
// OTTO 줄(shell/use-line.ts)·찾기·승인 알림이 window 이벤트 "otto:chat-sheet"(shell/line-events.ts)를 내면 여기서 받는다.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, AuthError, BusyError, NotFoundError, sendMessage, type Approval, type ChatContext, type Message, type OttoAttachment, type Thread } from "../api.ts";
import { commandsApi, runOfEvent, upsertRun, type CommandRunView } from "../heard/commands.tsx";
import { onCore } from "../heard/core-events.ts";
import type { Tab } from "../nav.ts";
import { applyTurnEvent, newDraft, pendingFirst, type Draft } from "../otto-chat.ts";
import { fillLine, onChatSheet, type AskContext, type ChatSheetOpen } from "../shell/line-events.ts";
import { Sheet, sheetHeights, type Detent } from "../design/sheet.tsx";
import { WordLinks } from "../design/words.tsx";
import { OttoDot } from "../design/otto-dot.tsx";
import { buildTurns, contextEyebrow, continueThreadId, dayHead, dayKey, readLastThread, receiptOfRun, resolveOpen, routeWake, saveLastThread, type ConvView, type ReceiptView, type Turn } from "./conversation-model.ts";
import { Receipts, type ReceiptActs, type ReceiptFail } from "./receipt-line.tsx";
import { DraftLine, MeBrief, MeLine, OttoLine } from "./turn.tsx";
import { MarginQuiet, Suggestions } from "./suggestions.tsx";
import { t, useT } from "../i18n.ts";
import "./otto.css";

type RunRow = CommandRunView & { kind?: string; summary?: string };

/** 대화 시트 peek 높이(화면 비율): 아래 OTTO 줄(뜻 칩 포함)을 빼고도 내 말 칩 + 답 네 줄 + 영수증 한 줄이 보이게(J1-6, docs/open-items/J1-6.md). Sheet 가 half-0.05 로 묶는다 */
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
 * OTTO 줄에서 넘어온 글(pendingFirst)을 보낸다. 앞 대화를 먼저 읽어 보이고 보낸다. 읽은 대화가 아직 답하는 중이면
 * 보내지 않고 글을 OTTO 줄에 돌려준다. 읽지 못했으면 역시 돌려준다.
 */
export async function sendPendingFirst(
  first: { text: string; attachments: OttoAttachment[] },
  deps: {
    load: () => Promise<Thread | null>;
    send: (text: string, attachments: OttoAttachment[]) => Promise<void>;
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
  await deps.send(first.text, first.attachments);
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
  now = Date.now(),
  onStop,
  onRetry,
  onMore,
}: {
  turns: Turn[];
  draft: Draft | null;
  remoteBusy?: boolean;
  compact?: boolean;
  acts?: ReceiptActs;
  googleBroken?: boolean;
  freshId?: string | null;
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
  const out: ReactNode[] = [];
  let peekReceipts: ReceiptView[] = [];
  let day = "";
  shown.forEach((x, i) => {
    const k = dayKey(x.at);
    if (!compact && k && k !== day) {
      day = k;
      const head = dayHead(x.at, now);
      out.push(
        <p key={`d:${k}`} className="t-label otto-day">
          {head ?? t("otto.today")}
        </p>,
      );
    }
    if (x.kind === "me") out.push(<MeLine key={x.id} m={x.m} />);
    else if (x.kind === "otto") {
      // peek: 영수증은 답 글과 떼어 시트 아래(OTTO 줄 바로 위)에 늘 보이게 — 답 글만 그 위에서 잘린다
      if (compact) peekReceipts = x.receipts;
      out.push(<OttoLine key={x.id} m={x.m} receipts={compact ? [] : x.receipts} googleBroken={googleBroken} fresh={x.id === freshId} onRetry={retryOf(i)} {...(acts ? { acts } : {})} />);
    }
    else out.push(<Receipts key={x.id} items={x.receipts} {...(acts ? { acts } : {})} />);
  });
  return (
    <div className="otto-turns" data-compact={compact ? "" : undefined}>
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

/** 대화 하나: 읽기 · 보내기 · 영수증 · 실시간 명령 결과 */
function ThreadView({
  id,
  context,
  signal,
  compact,
  googleBroken,
  onThread,
  onApprovalChange,
  onChanged,
  onSent,
  onNew,
  onError,
  onMore,
}: {
  id: string;
  context: ChatContext | undefined;
  signal: number;
  compact: boolean;
  googleBroken: boolean;
  onThread: (t: Thread | null) => void;
  onApprovalChange: () => void;
  onChanged: () => void;
  onSent: (threadId: string) => void;
  onNew: () => void;
  onError: (e: unknown) => void;
  /** 「더 보기」: 올릴 자리(half·full) */
  onMore?: (d: Detent) => void;
}) {
  const t = useT();
  const [messages, setMessages] = useState<Message[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [fail, setFail] = useState<ReceiptFail | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const end = useRef<HTMLDivElement>(null);
  /** 마지막으로 읽은 말들(방금 온 답 찾기) */
  const loadedMsgs = useRef<Message[]>([]);

  const load = useCallback(async (): Promise<Thread | null> => {
    try {
      const [r, cmds] = await Promise.all([api.thread(id), commandsApi.recent(100).catch(() => ({ runs: [] as CommandRunView[] }))]);
      loadedMsgs.current = r.messages;
      setMessages(r.messages);
      setApprovals(r.approvals);
      setRuns((cmds.runs as RunRow[]).filter((x) => x.threadId === id));
      setLoaded(true);
      setRemoteBusy(!!r.thread.busy);
      onThread(r.thread);
      const d = draftRef.current;
      if (d && d.phase === "lost" && !r.thread.busy) setDraft(null);
      return r.thread;
    } catch (e) {
      if (e instanceof NotFoundError) {
        setMissing(true);
        onThread(null);
      } else onError(e);
      return null;
    }
  }, [id, onThread, onError]);

  useEffect(() => {
    const d = draftRef.current;
    if ((d && d.phase !== "lost") || pendingFirst.has(id)) return;
    void load();
  }, [load, signal, id]);

  // 이 대화에서 바로 실행된 명령(버스 command.run)
  useEffect(
    () =>
      onCore((e) => {
        if (e.type !== "command.run" || e.replay) return;
        const r = runOfEvent(e.data);
        if (r && r.threadId === id) setRuns((l) => upsertRun(l, r, 100) as RunRow[]);
      }),
    [id],
  );

  const send = async (text: string, attachments: OttoAttachment[] = []) => {
    setNote(null);
    setDraft(newDraft(id, text));
    onSent(id);
    try {
      await runTurn(id, text, attachments, context, {
        user: (m) => {
          setMessages((xs) => [...xs, m]);
          setDraft((d) => d && { ...d, savedId: m.id });
        },
        draft: setDraft,
      });
      const before = new Set(messages.map((m) => m.id));
      await load();
      setDraft(null);
      // 방금 온 답은 문단마다 페이드로 들어온다
      setFreshId([...loadedMsgs.current].reverse().find((m) => m.role === "assistant" && !before.has(m.id))?.id ?? null);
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
  useEffect(() => {
    const first = pendingFirst.get(id);
    if (first === undefined) return;
    pendingFirst.delete(id);
    void sendPendingFirst(first, {
      load: () => loadRef.current(),
      send: (text, a) => sendRef.current(text, a),
      fill: fillLine,
      busy: () => setNote(t("otto.stillTalking")),
    });
  }, [id]);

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

  const turns = useMemo(() => buildTurns(messages, runs, approvals, id), [messages, runs, approvals, id]);
  // 새 줄이 오면 맨 아래로
  // peek(답 하나)은 그 답의 처음이 보이게, 펼친 대화는 맨 아래로
  const top = useRef<HTMLDivElement>(null);
  const focusAnswer = useRef(false);
  // 「더 보기」: 답+영수증이 half 에 다 들어가는지 재서 half 또는 full 로, 펼친 뒤 그 답 첫 줄로
  const more = onMore
    ? () => {
        const body = top.current?.closest?.(".d-sheet__body") as HTMLElement | null | undefined;
        const ans = lastAnswer(body);
        const rc = body?.querySelector?.(".otto-peek-foot .otto-receipts");
        const need = (ans?.getBoundingClientRect().height ?? 0) + (rc?.getBoundingClientRect().height ?? 0) + 48;
        focusAnswer.current = true;
        onMore(body && typeof window !== "undefined" ? moreDetent(need, body.clientHeight, window.innerHeight) : "half");
      }
    : undefined;
  useEffect(() => {
    // peek 에서 답을 기다리는 동안은 생각 중 줄(맨 아래)이 보이게, 답이 오면 그 처음이 보이게
    // 「더 보기」로 펼쳤으면 그 답의 첫 줄이 본문 위 끝에 오게(맨 아래로 붙으면 답 앞머리가 사라진다)
    if (!compact && focusAnswer.current) {
      focusAnswer.current = false;
      const go = () => lastAnswer(top.current?.parentElement)?.scrollIntoView?.({ block: "start" });
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(go);
      else go();
      return;
    }
    if (compact && !(draft && !draft.text)) top.current?.scrollIntoView?.({ block: "start" });
    else end.current?.scrollIntoView?.({ block: "end" });
  }, [turns.length, draft?.text.length, draft?.phase, compact]);

  if (missing)
    return (
      <div className="otto-conv__alone">
        <p className="otto-quiet__hello">
          <span className="otto-says__dot">
            <OttoDot size={8} label="" />
          </span>
          {t("otto.threadGone")}
        </p>
        <WordLinks items={[{ label: t("otto.newChat"), onClick: onNew }]} />
      </div>
    );
  if (!loaded && turns.length === 0 && !draft) return <div className="otto-turns" aria-busy="true" />;
  return (
    <>
      <div ref={top} className="otto-conv__end" />
      <TurnList
        turns={turns}
        draft={draft}
        remoteBusy={remoteBusy && !draft}
        compact={compact}
        acts={{ ...acts, busy: busyKey, fail }}
        googleBroken={googleBroken}
        freshId={freshId}
        onStop={() => void api.interrupt(id).catch(onError)}
        onRetry={(text) => void send(text)}
        {...(more ? { onMore: more } : {})}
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
  onOpenChange,
  onHistory,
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
  onOpenChange?: (open: boolean) => void;
  /** 「지난 대화」(찾기) */
  onHistory?: () => void;
}) {
  const t = useT();
  const [view, setView] = useState<ConvView | null>(null);
  const [detent, setDetent] = useState<Detent>("peek");
  const [detached, setDetached] = useState(false);
  const [cmdBusy, setCmdBusy] = useState<string | null>(null);
  const [cmdFail, setCmdFail] = useState<ReceiptFail | null>(null);
  const nonce = useRef(0);
  const threadRef = useRef<string | null>(null);
  threadRef.current = view?.kind === "thread" ? view.threadId : null;
  const onThread = useCallback(() => {}, []);
  // Sheet 에 매 렌더 같은 함수를 넘긴다(새 함수면 시트가 초점을 판으로 다시 빼앗던 문제)
  const closeSheet = useCallback(() => setView(null), []);

  const openChat = useCallback(
    (d: ChatSheetOpen) => {
      const text = d.text?.trim();
      const last = threadRef.current ? { threadId: threadRef.current, at: Date.now() } : readLastThread();
      if (text && !d.threadId && !continueThreadId(last, Date.now())) setView({ kind: "creating", text, context: d.context });
      resolveOpen(d, {
        last,
        now: Date.now(),
        nonce: nonce.current,
        createThread: () => api.createThread(),
      })
        .then((v) => {
          setView(v);
          if (v.kind === "thread" && text) saveLastThread({ threadId: v.threadId, at: Date.now() });
          if (text) onChanged();
        })
        .catch((e: unknown) => {
          if (e instanceof AuthError) onError(e);
          setView({
            kind: "failed",
            text: text ?? "",
            context: d.context,
            error: e instanceof Error ? e.message : String(e),
          });
        });
    },
    [onChanged, onError],
  );

  const open = useCallback(
    (d: ChatSheetOpen) => {
      nonce.current += 1;
      const mine = nonce.current;
      const text = d.text?.trim();
      // 새로 여는 대화(찾기에서 고름·빈 대화)는 peek 에서 시작, 열린 대화에 이어 말하면 지금 높이 그대로
      if (!threadRef.current || d.threadId) setDetent(d.threadId ? "half" : "peek");
      if (text && !d.threadId && !d.routed) {
        void routeWake(text).then((outcome) => {
          if (nonce.current !== mine) return;
          if (outcome) setView({ kind: "command", text, context: d.context, outcome });
          else openChat(d);
        });
        return;
      }
      openChat(d);
    },
    [openChat],
  );
  useEffect(() => onChatSheet(open), [open]);

  const startNew = useCallback(() => {
    saveLastThread(null);
    setView({
      kind: "new",
      context: view?.context ?? nowContext ?? { tab, screen: tab },
    });
  }, [view, nowContext, tab]);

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

  const ctx = view?.context ?? nowContext;
  const sendContext: ChatContext | undefined = detached || !view ? undefined : view.context;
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
  const words = (
    <WordLinks
      className="otto-conv__words"
      items={[
        ...(onHistory ? [{ label: t("otto.pastChats"), onClick: onHistory }] : []),
        {
          label: t("otto.newChat"),
          onClick: startNew,
          disabled: !view || view.kind === "new" || view.kind === "creating",
        },
      ]}
    />
  );
  const compact = variant === "sheet" && detent === "peek";
  const missing = agentMissing && (
    <p className="t-caption otto-conv__note">
      <span className="t-label">{t("otto.needsCheck")}</span> {t("otto.noSubscription")} ·{" "}
      <a className="otto-says__fix" href="#/settings/account">
        {t("otto.meAndOtto")}
      </a>
    </p>
  );

  const body: ReactNode = !view ? null : view.kind === "thread" ? (
    <ThreadView
      key={`${view.threadId}:${view.nonce}`}
      id={view.threadId}
      context={sendContext}
      signal={signal}
      compact={compact}
      googleBroken={googleBroken}
      onThread={onThread}
      onApprovalChange={onApprovalChange}
      onChanged={onChanged}
      onSent={(tid) => saveLastThread({ threadId: tid, at: Date.now() })}
      onNew={startNew}
      onError={onError}
      onMore={setDetent}
    />
  ) : view.kind === "new" ? (
    <Suggestions tab={view.context.tab} />
  ) : view.kind === "command" ? (
    <CommandResult
      v={view}
      acts={{ ...cmdActs, busy: cmdBusy, fail: cmdFail }}
      onChat={() => {
        setView({ kind: "new", context: view.context });
        fillLine(view.text.replace(/^\s*(?:어\s*)?오토\s*야?\s*,?\s*/, ""));
      }}
    />
  ) : (
    <div className="otto-turns" data-compact={compact ? "" : undefined}>
      {compact && view.kind === "creating" ? (
        <MeBrief text={view.text} pending />
      ) : (
        <MeLine
          pending
          m={{
            id: "",
            threadId: "",
            content: view.text,
            createdAt: "",
            meta: null,
          }}
        />
      )}
      {view.kind === "creating" ? (
        <DraftLine draft={null} />
      ) : (
        <p className="otto-says__fail otto-conv__failed" role="alert">
          <span className="t-label">{t("otto.needsCheck")}</span> {t("otto.openFailed")}
        </p>
      )}
    </div>
  );

  if (variant === "margin")
    return (
      <section className="otto-margin" aria-label={t("otto.conversation")}>
        <header className="otto-conv__head">
          {label}
          {words}
        </header>
        <div className="otto-margin__body">
          {missing}
          {body ?? <MarginQuiet tab={tab} />}
        </div>
        {foot}
      </section>
    );
  return (
    <Sheet open={view !== null} onClose={closeSheet} detent={detent} onDetentChange={setDetent} foot={foot} eyebrow={label} actions={view ? words : undefined} peekAt={CONV_PEEK} halfAt={CONV_HALF}>
      <div className="otto-conv" data-detent={detent}>
        {missing}
        {body}
      </div>
    </Sheet>
  );
}

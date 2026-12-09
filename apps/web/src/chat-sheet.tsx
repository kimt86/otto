// 대화 시트(U18 — docs/frame.md 「OTTO 대화」: 모든 탭 아래 입력칸. 보내면 아래에서 대화 시트가 올라오고, 지금 보는 탭·화면이 대화의 맥락이 된다. 지난 대화는 ⌘K).
// OTTO 줄(shell/route-line.ts — 말 명령으로 못 읽은 글)·⌘K·승인 카드가 window 이벤트 "otto:chat-sheet" 를 내면 이 시트가 받아 연다.
//   - 글(text)이 오면: 30분 안에 쓰던 대화가 있으면 그 대화에 이어, 없으면 새 대화를 만들어 첫 글로 보낸다(pendingFirst → side-conversation 이 열리자마자 보냄).
//   - 대화(threadId)가 오면: 그 대화를 연다(⌘K 지난 대화, 승인 카드 「이 요청이 나온 대화 보기」).
// 시트 안은 모모 대화 화면 부품 그대로(otto-chat.tsx Conversation·Composer, approvals.tsx 승인 카드 — 입력창 바로 위). 답은 SSE 로 흘러와 붙는다.
// 머리: 대화 제목 · 맥락(탭·화면) · 「새 대화」 · ⋯(이름 바꾸기·지우기 — threads.tsx ConvMenu).
// 「오토야 …」(U44 — O-14 받는 쪽): 입력칸 글이 「오토야」로 시작하면 먼저 말 명령 규칙(POST /api/commands)으로 보내고, 읽었으면 대화 없이 결과 줄(되돌리기)을 보인다.
//   규칙으로 못 읽으면(unknown)·명령 API 가 실패하면 그 글을 대화로(core api/chat.ts 가 「오토야」 턴을 wake 로 — 쓰기 바로 실행). 그 턴에서 바로 실행된 명령은
//   버스 command.run(threadId 가 이 대화)으로 와서 대화 위 결과 줄로 붙는다.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, AuthError, type Thread } from "./api.ts";
import { onChatSheet, type AskContext, type ChatSheetOpen } from "./shell/line-events.ts";
import { tabLabel, type TabId } from "./nav.ts";
import { pendingFirst } from "./otto-chat.ts";
import { Composer, Conversation, type ComposerHandle } from "./otto-chat.tsx";
import { SideConversation } from "./side-conversation.tsx";
import { ConvMenu, convTitle } from "./threads.tsx";
import { Button } from "./ui/button.tsx";
import { Sheet } from "./design/sheet.tsx";
import { WordLinks } from "./design/words.tsx";
import { Icon } from "./design/icon.tsx";
import { CommandRunList, commandActions, commandsApi, isWakeText, runOfEvent, upsertRun, type CommandOutcome, type CommandRunView, type CommandsApi } from "./heard/commands.tsx";
import { onCore } from "./heard/core-events.ts";

/** 입력칸에서 보낸 글을 앞 대화에 이어 쓰는 시간 — 이보다 오래 쉬었으면 새 대화(기본값, docs/open-items.md U18) */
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
    /* 사생활 보호 창 등 — 이어 쓰기만 안 된다 */
  }
}

/** 시트가 보일 것 */
export type SheetView =
  /** 대화 하나(nonce: 같은 대화에 새 첫 글이 오면 다시 그려 보낸다) */
  | { kind: "thread"; threadId: string; context: AskContext; nonce: number }
  /** 빈 새 대화(첫 글을 보내면 대화를 만든다) */
  | { kind: "new"; context: AskContext }
  /** 입력칸 글로 새 대화를 만드는 중 */
  | { kind: "creating"; text: string; context: AskContext }
  /** 새 대화를 만들지 못함(글은 그대로 보여 준다) */
  | { kind: "failed"; text: string; context: AskContext; error: string }
  /** 「오토야 …」를 말 명령으로 처리(outcome null = 처리 중) */
  | { kind: "command"; text: string; context: AskContext; outcome: CommandOutcome | null };

/**
 * 「오토야 …」 글을 말 명령 규칙으로 먼저(POST /api/commands). 결과가 있으면 그 결과, 「오토야」가 아니거나 규칙으로 못 읽었거나(unknown·agent)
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

/** 명령 결과 몸: 보낸 글 · 결과 줄(바로 실행된 것은 「되돌리기」) 또는 알림 글 · 읽기 답 · 「대화로 이어 가기」 */
export function CommandResultBody({ v, busy = null, onUndo, onChat }: { v: Extract<SheetView, { kind: "command" }>; busy?: number | null; onUndo: (id: number) => void; onChat: () => void }) {
  const o = v.outcome;
  return (
    <div className="chatsheet__pending chatsheet__cmd" data-block="command-result" data-tab={v.context.tab} data-screen={v.context.screen}>
      <p className="chatsheet__me">{v.text}</p>
      {!o ? (
        <p className="thinking" role="status">
          <span className="thinking__dot" aria-hidden="true" />
          명령 처리 중
        </p>
      ) : (
        <>
          {o.run ? <CommandRunList runs={[o.run]} busy={busy} onUndo={onUndo} /> : <p className="cmdrun__text">{o.notice}</p>}
          {o.text && <p className="chatsheet__answer">{o.text}</p>}
          <div className="chatsheet__cmd-acts">
            <Button size="sm" variant="ghost" icon="chat" onClick={onChat}>
              대화로 이어 가기
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * 시트 열림 이벤트 → 시트가 보일 대화. 글이면 이어 쓸 대화(30분 안) 또는 새 대화를 만들어 그 대화의 첫 글로 맡긴다(pendingFirst).
 * 대화 만들기가 실패하면 예외(시트는 failed 로).
 */
export async function resolveOpen(
  d: ChatSheetOpen,
  deps: { last: LastThread | null; now: number; nonce: number; createThread: () => Promise<Pick<Thread, "id">> },
): Promise<SheetView> {
  if (d.threadId) return { kind: "thread", threadId: d.threadId, context: d.context, nonce: deps.nonce };
  const text = d.text?.trim();
  if (!text) return { kind: "new", context: d.context };
  const id = continueThreadId(deps.last, deps.now) ?? (await deps.createThread()).id;
  pendingFirst.set(id, { text, attachments: [] });
  return { kind: "thread", threadId: id, context: d.context, nonce: deps.nonce };
}

/** 맥락 한 줄: 「오늘」·「기록 · records/meal」·「작업실 · 세션」 */
export function contextLabel(c: AskContext): string {
  const tab = c.tab === "settings" ? "설정" : tabLabel(c.tab as TabId);
  const rest = c.screen.split("/").slice(1);
  if (rest.length === 0) return tab;
  return `${tab} · ${rest[0] === "session" ? "세션" : rest.join("/")}`;
}

/** 시트 머리 제목 */
export const sheetTitle = (v: SheetView | null, thread: Thread | null): string => (v?.kind === "thread" && thread ? convTitle(thread) : v?.kind === "thread" ? "OTTO" : "새 대화");

/** 대화를 만드는 중·만들지 못함: 보낸 글을 내 말풍선으로 두고 그 아래 상태 한 줄 */
export function PendingBody({ v }: { v: Extract<SheetView, { kind: "creating" | "failed" }> }) {
  return (
    <div className="chatsheet__pending" data-tab={v.context.tab} data-screen={v.context.screen}>
      <p className="chatsheet__me">{v.text}</p>
      {v.kind === "creating" ? (
        <p className="thinking" role="status">
          <span className="thinking__dot" aria-hidden="true" />
          대화를 여는 중
        </p>
      ) : (
        <p className="chatsheet__err" role="alert">
          대화를 열지 못했습니다: {v.error}
        </p>
      )}
    </div>
  );
}

/** 빈 새 대화: 안내 + 입력창. 첫 글을 보내면 대화를 만들어 그 대화로 */
function NewConversation({ onFirst }: { onFirst: (text: string, attachments: Parameters<typeof pendingFirst.set>[1]["attachments"]) => void }) {
  const handle = useRef<ComposerHandle | null>(null);
  return (
    <div className="conv-wrap">
      <Conversation messages={[]} approvals={[]} hasMore={false} loadingOlder={false} loaded onOlder={() => {}} onApprovalChange={() => {}} draft={null} reporting={false} onPick={(t) => handle.current?.fill(t)} />
      <Composer handle={handle} draftKey="otto:new" disabled={false} suggest={false} attach onSend={onFirst} onStop={() => {}} onFocus={() => {}} />
    </div>
  );
}

/** 맥락 눈썹 글: 「오늘을 보며」 */
export function contextEyebrow(c: AskContext): string {
  const name = c.tab === "settings" ? "나와 OTTO" : tabLabel(c.tab as TabId);
  return `${name}${c.tab === "settings" ? "를" : "을"} 보며`;
}

export function ChatSheetHost({
  signal = 0,
  googleBroken = false,
  agentMissing = false,
  onChanged = () => {},
  onApprovalChange = () => {},
  onError,
  variant = "sheet",
  foot,
  empty,
  context: nowContext,
  onOpenChange,
  onHistory,
}: {
  /** 대화·승인 이벤트가 오면 바뀐다(App 의 전역 이벤트) — 열린 대화를 다시 읽는다 */
  signal?: number;
  googleBroken?: boolean;
  agentMissing?: boolean;
  /** 대화가 생기거나 바뀜(⌘K 지난 대화 목록 다시 읽기) */
  onChanged?: () => void;
  onApprovalChange?: () => void;
  onError: (e: unknown) => void;
  /** 폰: 아래에서 오르는 시트(peek) / 넓은 화면: OTTO 여백 단 안에 늘 열림 */
  variant?: "sheet" | "margin";
  /** 시트 아래 붙는 OTTO 줄(폰) */
  foot?: ReactNode;
  /** 여백 단이 비었을 때(오늘 OTTO 가 먼저 한 말·제안) */
  empty?: ReactNode;
  /** 지금 화면 맥락(여백 단 눈썹 글) */
  context?: AskContext;
  /** 대화가 열렸나(폰: 데스크가 시트 발로 옮겨 간다) */
  onOpenChange?: (open: boolean) => void;
  /** 「지난 대화」 */
  onHistory?: () => void;
}) {
  const [view, setView] = useState<SheetView | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [menu, setMenu] = useState(false);
  const nonce = useRef(0);

  /** 이 대화에서 바로 실행된 명령(버스 command.run — 에이전트 「오토야」 턴) */
  const [runs, setRuns] = useState<CommandRunView[]>([]);
  const [undoBusy, setUndoBusy] = useState<number | null>(null);
  const threadRef = useRef<string | null>(null);
  threadRef.current = view?.kind === "thread" ? view.threadId : null;
  useEffect(
    () =>
      onCore((e) => {
        if (e.type !== "command.run" || e.replay) return;
        const r = runOfEvent(e.data);
        if (r && r.threadId && r.threadId === threadRef.current) setRuns((l) => upsertRun(l, r, 5));
      }),
    [],
  );
  const cmd = useMemo(
    () =>
      commandActions(commandsApi, {
        onRun: (run, notice) => {
          setRuns((l) => (l.some((x) => x.id === run.id) ? upsertRun(l, run, 5) : l));
          setView((v) => (v?.kind === "command" && v.outcome?.run?.id === run.id ? { ...v, outcome: { ...v.outcome, status: run.status, notice, run } } : v));
        },
        onError,
        busy: setUndoBusy,
      }),
    [onError],
  );

  /** 대화 길: 글이면 이어 쓸 대화(30분 안) 또는 새 대화의 첫 글로, 대화 번호면 그 대화 */
  const openChat = useCallback(
    (d: ChatSheetOpen) => {
      const text = d.text?.trim();
      // 열려 있는 대화가 있으면 그 대화에 잇는다(여백 단·시트에 보이는 대화)
      const last = threadRef.current ? { threadId: threadRef.current, at: Date.now() } : readLastThread();
      // 새 대화를 만들어야 하면 그동안 보낸 글을 먼저 보인다
      if (text && !d.threadId && !continueThreadId(last, Date.now())) setView({ kind: "creating", text, context: d.context });
      resolveOpen(d, { last, now: Date.now(), nonce: nonce.current, createThread: () => api.createThread() })
        .then((v) => {
          setView(v);
          if (v.kind === "thread" && text) saveLastThread({ threadId: v.threadId, at: Date.now() });
          if (text) onChanged();
        })
        .catch((e: unknown) => {
          if (e instanceof AuthError) onError(e);
          setView({ kind: "failed", text: text ?? "", context: d.context, error: e instanceof Error ? e.message : String(e) });
        });
    },
    [onChanged, onError],
  );

  const open = useCallback(
    (d: ChatSheetOpen) => {
      nonce.current += 1;
      const mine = nonce.current;
      setThread(null);
      setRuns([]);
      const text = d.text?.trim();
      // 「오토야 …」는 말 명령 규칙 먼저 — 읽으면 결과 줄, 못 읽으면 대화 길로
      if (text && !d.threadId && !d.routed && isWakeText(text)) {
        setView({ kind: "command", text, context: d.context, outcome: null });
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

  const onSent = useCallback((threadId: string) => saveLastThread({ threadId, at: Date.now() }), []);
  const startNew = () => {
    if (!view) return;
    saveLastThread(null);
    setThread(null);
    setView({ kind: "new", context: view.context });
  };
  const firstOfNew = (text: string, attachments: Parameters<typeof pendingFirst.set>[1]["attachments"]) => {
    if (!view) return;
    const context = view.context;
    setView({ kind: "creating", text, context });
    api
      .createThread()
      .then((t) => {
        pendingFirst.set(t.id, { text, attachments });
        nonce.current += 1;
        saveLastThread({ threadId: t.id, at: Date.now() });
        setView({ kind: "thread", threadId: t.id, context, nonce: nonce.current });
        onChanged();
      })
      .catch((e: unknown) => {
        if (e instanceof AuthError) onError(e);
        setView({ kind: "failed", text, context, error: e instanceof Error ? e.message : String(e) });
      });
  };

  useEffect(() => onOpenChange?.(view !== null), [view !== null, onOpenChange]);
  const ctx = view?.context ?? nowContext;
  // 머리 오른쪽은 「지난 대화 · 새 대화」 둘만(design.md §5.6). 이름·지우기는 ⋯ 뒤로. 늘 열린 여백 단에는 「닫기」가 없다
  const words = (
    <span className="chatsheet__acts">
      <WordLinks
        className="chatsheet__words"
        items={[
          ...(onHistory ? [{ label: "지난 대화", onClick: onHistory }] : []),
          { label: "새 대화", onClick: startNew, disabled: !view || view.kind === "new" || view.kind === "creating" },
        ]}
      />
      {view?.kind === "thread" && thread && (
        <button type="button" className="chatsheet__more" aria-label="이름 바꾸기·지우기" title="이름 바꾸기·지우기" onClick={() => setMenu(true)}>
          <Icon name="more" size={18} />
        </button>
      )}
    </span>
  );
  const eyebrow = ctx ? contextEyebrow(ctx) : "OTTO";
  const body = view && (
    <div className="chatsheet" data-tab={view.context.tab} data-screen={view.context.screen}>
      {view.kind === "thread" && runs.length > 0 && (
        <div className="chatsheet__runs">
          <CommandRunList runs={runs} busy={undoBusy} onUndo={(id) => void cmd.undo(id)} />
        </div>
      )}
      {view.kind === "thread" ? (
        <SideConversation
          key={`${view.threadId}:${view.nonce}`}
          id={view.threadId}
          context={view.context}
          signal={signal}
          googleBroken={googleBroken}
          agentMissing={agentMissing}
          onThread={setThread}
          onApprovalChange={onApprovalChange}
          onChanged={onChanged}
          onSent={onSent}
          onNew={startNew}
          onError={onError}
        />
      ) : view.kind === "new" ? (
        <NewConversation onFirst={firstOfNew} />
      ) : view.kind === "command" ? (
        <CommandResultBody v={view} busy={undoBusy} onUndo={(id) => void cmd.undo(id)} onChat={startNew} />
      ) : (
        <PendingBody v={view} />
      )}
    </div>
  );
  return (
    <>
      {variant === "margin" ? (
        <section className="chat-margin" aria-label={sheetTitle(view, thread)}>
          <div className="chatsheet__head">
            <p className="t-label chatsheet__eyebrow" title={ctx ? `맥락: ${contextLabel(ctx)}` : undefined}>
              {eyebrow}
            </p>
            {words}
          </div>
          <div className="chat-margin__body">{body ?? empty}</div>
          {foot}
        </section>
      ) : (
        <Sheet open={view !== null} onClose={() => setView(null)} detent="peek" foot={foot} eyebrow={eyebrow} actions={view ? words : undefined}>
          {body}
        </Sheet>
      )}
      {menu && (
        <ConvMenu
          t={thread}
          onClose={() => setMenu(false)}
          onChanged={onChanged}
          onArchived={() => {
            saveLastThread(null);
            startNew();
          }}
          onError={onError}
        />
      )}
    </>
  );
}

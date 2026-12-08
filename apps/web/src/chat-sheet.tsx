// 대화 시트(U18 — docs/frame.md 「OTTO 대화」: 모든 탭 아래 입력칸. 보내면 아래에서 대화 시트가 올라오고, 지금 보는 탭·화면이 대화의 맥락이 된다. 지난 대화는 ⌘K).
// 입력칸(ask-bar.tsx)·⌘K·승인 카드가 window 이벤트 "otto:chat-sheet" 를 내면 이 시트가 받아 연다.
//   - 글(text)이 오면: 30분 안에 쓰던 대화가 있으면 그 대화에 이어, 없으면 새 대화를 만들어 첫 글로 보낸다(pendingFirst → side-conversation 이 열리자마자 보냄).
//   - 대화(threadId)가 오면: 그 대화를 연다(⌘K 지난 대화, 승인 카드 「이 요청이 나온 대화 보기」).
// 시트 안은 모모 대화 화면 부품 그대로(otto-chat.tsx Conversation·Composer, approvals.tsx 승인 카드 — 입력창 바로 위). 답은 SSE 로 흘러와 붙는다.
// 머리: 대화 제목 · 맥락(탭·화면) · 「새 대화」 · ⋯(이름 바꾸기·지우기 — threads.tsx ConvMenu).
import { useCallback, useEffect, useRef, useState } from "react";
import { api, AuthError, type Thread } from "./api.ts";
import { onChatSheet, type AskContext, type ChatSheetOpen } from "./ask-bar.tsx";
import { tabLabel, type TabId } from "./nav.ts";
import { pendingFirst } from "./otto-chat.ts";
import { Composer, Conversation, type ComposerHandle } from "./otto-chat.tsx";
import { SideConversation } from "./side-conversation.tsx";
import { ConvMenu, convTitle } from "./threads.tsx";
import { Button } from "./ui/button.tsx";
import { Sheet } from "./ui/sheet.tsx";

/** 입력칸에서 보낸 글을 앞 대화에 이어 쓰는 시간 — 이보다 오래 쉬었으면 새 대화(기본값, docs/open-items/U18.md) */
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
  | { kind: "failed"; text: string; context: AskContext; error: string };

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

export function ChatSheetHost({
  signal = 0,
  googleBroken = false,
  agentMissing = false,
  onChanged = () => {},
  onApprovalChange = () => {},
  onError,
}: {
  /** 대화·승인 이벤트가 오면 바뀐다(App 의 전역 이벤트) — 열린 대화를 다시 읽는다 */
  signal?: number;
  googleBroken?: boolean;
  agentMissing?: boolean;
  /** 대화가 생기거나 바뀜(⌘K 지난 대화 목록 다시 읽기) */
  onChanged?: () => void;
  onApprovalChange?: () => void;
  onError: (e: unknown) => void;
}) {
  const [view, setView] = useState<SheetView | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [menu, setMenu] = useState(false);
  const nonce = useRef(0);

  const open = useCallback(
    (d: ChatSheetOpen) => {
      nonce.current += 1;
      setThread(null);
      const text = d.text?.trim();
      // 새 대화를 만들어야 하면 그동안 보낸 글을 먼저 보인다
      if (text && !d.threadId && !continueThreadId(readLastThread(), Date.now())) setView({ kind: "creating", text, context: d.context });
      resolveOpen(d, { last: readLastThread(), now: Date.now(), nonce: nonce.current, createThread: () => api.createThread() })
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

  const sub = view ? `맥락: ${contextLabel(view.context)}` : undefined;
  return (
    <>
      <Sheet open={view !== null} onClose={() => setView(null)} size="lg" title={sheetTitle(view, thread)} subtitle={sub} footer={null}>
        {view && (
          <div className="chatsheet" data-tab={view.context.tab} data-screen={view.context.screen}>
            <div className="chatsheet__bar">
              <Button size="sm" variant="ghost" icon="plus" onClick={startNew} disabled={view.kind === "new" || view.kind === "creating"}>
                새 대화
              </Button>
              {view.kind === "thread" && thread && <Button size="sm" variant="ghost" icon="more" title="이 대화 이름 바꾸기·지우기" aria-label="이 대화 이름 바꾸기·지우기" onClick={() => setMenu(true)} />}
            </div>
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
            ) : (
              <PendingBody v={view} />
            )}
          </div>
        )}
      </Sheet>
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

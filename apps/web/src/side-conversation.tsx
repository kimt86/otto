// OTTO 대화 하나(모모 side-conversation.tsx — #/c/<id> 대화 화면 — 를 대화 시트 안으로 옮김, U18): 대화 + 입력창 위 승인 카드 + 입력창.
// 대화 시트(chat-sheet.tsx)가 연다. 입력칸에서 보낸 첫 글은 pendingFirst 로 넘어와 열리자마자 보낸다.
// 보낼 때마다 시트를 연 탭·화면(context)을 함께 보낸다 — core 가 턴 머리 <view> 로 받는다(docs/frame.md 「OTTO 대화」, NOTES U04).
// @ 세션 보내기는 이 대화에 남는다. signal: 이 대화의 턴이 끝났거나 승인 카드가 바뀌었다는 App 의 신호(전역 이벤트) — 받으면 다시 읽는다.
// 모모의 넓은 화면 오른쪽 「이 대화」 칸(만든 것)은 시트 폭에 맞지 않아 뺐다 — 결과물은 답 아래 카드(ArtifactCards)로 보인다.
import { CardDock } from "./chat-parts.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, AuthError, BusyError, NotFoundError, sendMessage, type Approval, type ChatContext, type Message, type OttoAttachment, type Thread } from "./api.ts";
import { ApprovalCard } from "./approvals.tsx";
import { applyTurnEvent, newDraft, pendingFirst, type Draft } from "./otto-chat.ts";
import { Composer, Conversation, type ComposerHandle, type SendTarget } from "./otto-chat.tsx";
import { Button, Empty, toast } from "./ui/index.ts";
import "./otto-screens.css";

/**
 * 한 턴 보내고 흘러오는 답을 붙인다(SSE — api.ts sendMessage). user: 서버가 저장한 내 글, draft: 답 초안 고치기(applyTurnEvent).
 * 화면 밖 시험(chat-sheet.test)도 이 함수를 그대로 쓴다.
 */
export async function runTurn(
  threadId: string,
  text: string,
  attachments: OttoAttachment[],
  context: ChatContext | undefined,
  on: { user: (m: Message) => void; draft: (f: (d: Draft | null) => Draft | null) => void },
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
 * 입력칸에서 넘어온 첫 글(pendingFirst)을 보낸다. 30분 안 이어 쓰기면 이 대화에 앞 글이 있으니 먼저 읽어 보이고(load) 보낸다 —
 * 새 대화면 빈 목록이라 해가 없다. 읽은 대화가 아직 답하는 중(busy — 시트를 닫아도 서버 턴은 계속된다)이면 보내지 않고
 * 입력창에 글을 돌려준다(입력칸은 이미 비웠다). 읽지 못했으면(없는 대화·오류) 역시 입력창에 돌려준다.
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
  const t = await deps.load();
  if (!t) {
    deps.fill(first.text);
    return "unloaded";
  }
  if (t.busy) {
    deps.fill(first.text);
    deps.busy();
    return "busy";
  }
  await deps.send(first.text, first.attachments);
  return "sent";
}

const busyToast = (body?: string) => toast("OTTO 가 아직 말하는 중입니다", { body: body ?? "답이 끝난 뒤 다시 보내 주세요. 글은 입력창에 남겨 두었습니다.", tone: "warn" });

export function SideConversation({
  id,
  context,
  signal,
  googleBroken,
  agentMissing,
  sendToSupported = true,
  onThread,
  onApprovalChange,
  onChanged,
  onSent,
  onNew,
  onError,
}: {
  id: string;
  /** 시트를 연 탭·화면 — 보낼 때마다 함께 */
  context?: ChatContext | undefined;
  signal: number;
  googleBroken: boolean;
  agentMissing: boolean;
  /** @ 세션 보내기(옛 core 면 숨김) */
  sendToSupported?: boolean;
  /** 읽은 대화(시트 머리 제목) */
  onThread: (t: Thread | null) => void;
  onApprovalChange: () => void;
  /** 글을 보내 제목·순서가 바뀌었을 수 있다(대화 목록 다시 읽기) */
  onChanged: () => void;
  /** 이 대화에 글을 보냈다(시트가 「이어 쓸 대화」로 적어 둔다) */
  onSent?: (threadId: string) => void;
  /** 없어진 대화에서 「새 대화」 */
  onNew?: () => void;
  onError: (e: unknown) => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** 서버에서 답하는 중(시트를 닫았다 열거나 다른 기기에서 보냄 — 초안이 이 화면에 없을 때) */
  const [remoteBusy, setRemoteBusy] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const composer = useRef<ComposerHandle | null>(null);

  /** 대화를 다시 읽는다. 읽은 대화를 돌려준다(없거나 오류면 null) */
  const load = useCallback(async (): Promise<Thread | null> => {
    try {
      const r = await api.thread(id);
      setMessages(r.messages);
      setApprovals(r.approvals);
      setLoaded(true);
      setRemoteBusy(!!r.thread.busy);
      onThread(r.thread);
      // 끊겼던 응답이 서버에서 끝났으면 초안을 치운다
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
    // 보내는 중(스트림이 이어지는 동안)에는 끝난 뒤 send 가 다시 읽는다. 첫 글을 보낼 참이면 sendPendingFirst 가 먼저 읽는다
    const d = draftRef.current;
    if ((d && d.phase !== "lost") || pendingFirst.has(id)) return;
    void load();
  }, [load, signal, id]);

  const send = async (text: string, attachments: OttoAttachment[] = []) => {
    setDraft(newDraft(id, text));
    onSent?.(id);
    try {
      await runTurn(id, text, attachments, context, { user: (m) => setMessages((xs) => [...xs, m]), draft: setDraft });
      await load();
      setDraft(null);
      onChanged();
    } catch (e) {
      if (e instanceof AuthError) {
        setDraft(null);
        onError(e);
      } else if (e instanceof BusyError) {
        // 보낸 글은 저장되지 않았다 — 입력창에 돌려준다(입력칸에서 넘어온 글이면 입력칸은 이미 비었다). 서버가 답하는 중이니 다시 읽어 그 표시를 띄운다
        setDraft(null);
        composer.current?.fill(text);
        busyToast();
        void load();
      } else if (draftRef.current?.text || draftRef.current?.phase === "waiting") {
        // 스트림만 끊겼다. 응답은 서버에서 계속되니 완료 이벤트를 기다린다
        setDraft((d) => d && { ...d, phase: "lost" });
        void load();
      } else {
        setDraft(null);
        onError(e);
      }
    }
  };

  // 입력칸에서 넘어온 첫 글: 열리자마자 앞 대화를 읽고 보낸다(한 번만, sendPendingFirst)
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
      send: (t, a) => sendRef.current(t, a),
      fill: (t) => composer.current?.fill(t),
      busy: () => busyToast(),
    });
  }, [id]);

  /** @ 로 고른 세션에 글을 그대로 보내고 이 대화에 남긴다. 실패면 입력칸에 보일 오류 글 */
  const sendTo = async (t: SendTarget, text: string): Promise<string | null> => {
    try {
      await api.ottoSendToSession(t.host, t.sessionId, text, id);
      await load();
      onChanged();
      return null;
    } catch (e) {
      if (e instanceof AuthError) {
        onError(e);
        return "로그인이 만료되었습니다.";
      }
      if (e instanceof NotFoundError) return "OTTO 서버가 아직 이 기능을 모릅니다(새 버전을 올린 뒤 쓸 수 있습니다).";
      return e instanceof Error ? e.message : String(e);
    }
  };

  if (missing)
    return (
      <div className="conversation">
        <Empty
          icon="chat"
          title="이 대화를 찾을 수 없습니다"
          actions={
            onNew ? (
              <Button size="sm" icon="plus" onClick={onNew}>
                새 대화
              </Button>
            ) : undefined
          }
        >
          서버에서 없어졌거나 지운 대화입니다.
        </Empty>
      </div>
    );
  const busy = (draft !== null && draft.phase !== "lost") || remoteBusy;
  const decide = approvals.filter((a) => a.status === "pending");
  const onCard = (n: Approval) => {
    setApprovals((xs) => xs.map((x) => (x.id === n.id ? n : x)));
    onApprovalChange();
  };
  return (
    <div className="conv-wrap">
      <Conversation
        messages={messages}
        approvals={approvals}
        hasMore={false}
        loadingOlder={false}
        onOlder={() => {}}
        onApprovalChange={onCard}
        draft={draft}
        reporting={remoteBusy && !draft}
        reportingLabel="OTTO 가 답하는 중"
        loaded={loaded}
        googleBroken={googleBroken}
        agentMissing={agentMissing}
        side
        dockPending
      />
      {/* 결정할 것은 입력창 바로 위에(12-04 대화방 문법 — 세션 화면과 같은 자리) */}
      <CardDock>
        {decide.length > 0 && (
          <div className="ccs-cards" aria-label="결정할 것">
            {decide.map((a) => (
              <ApprovalCard key={a.id} approval={a} compact onChange={onCard} />
            ))}
          </div>
        )}
      </CardDock>
      <Composer
        handle={composer}
        draftKey={`otto:${id}`}
        disabled={busy}
        suggest={false}
        attach
        onSend={(t, a) => void send(t, a)}
        onStop={() => void api.interrupt(id)}
        onFocus={() => {}}
        onSendTo={sendToSupported ? sendTo : undefined}
      />
    </div>
  );
}

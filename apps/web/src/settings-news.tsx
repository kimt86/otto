// 설정 › 소식(U41b): 보고·브리핑 카드 목록. 모모에서는 #/news 화면이었고 OTTO 는 설정 안 묶음(#/settings/news)이다.
// 이 묶음이 제 자료를 읽는다 — OTTO 기본 대화(GET /api/otto)의 보고·브리핑, 기다리는 승인, 세션 목록.
// 「이걸로 대화」는 그 보고를 첫 글로 새 대화를 만들어 대화 시트에서 연다(대화 주소는 없다 — docs/frame.md).
import { useCallback, useEffect, useState } from "react";
import { api, type Approval, type CcSession, type Message } from "./api.ts";
import { openChatSheet } from "./shell/line-events.ts";
import { NewsFeed } from "./news-feed.tsx";
import { SessionsContext } from "./sessions.tsx";
import { continueReport } from "./threads.tsx";
import { toast } from "./ui/toast.tsx";

/** 더 예전 쪽을 앞에 잇는다(같은 id 는 한 번만) */
export function mergeOlder(current: Message[], older: Message[]): Message[] {
  const seen = new Set(current.map((m) => m.id));
  return [...older.filter((m) => !seen.has(m.id)), ...current];
}

export function NewsPanel({ onError, refreshKey = 0 }: { onError: (e: unknown) => void; refreshKey?: number }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [pending, setPending] = useState<Approval[]>([]);
  const [sessions, setSessions] = useState<CcSession[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [agentMissing, setAgentMissing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const loadPending = useCallback(() => {
    api.approvals("pending").then(setPending).catch(onError);
  }, [onError]);

  useEffect(() => {
    setNow(Date.now());
    api
      .otto()
      .then((r) => {
        setMessages(r.messages);
        setApprovals(r.approvals);
        setHasMore(r.hasMore);
        setLoaded(true);
      })
      .catch(onError);
    loadPending();
    api.ccSessions().then((r) => setSessions(r.sessions)).catch(() => {});
    api.status().then((s) => setAgentMissing(s.agentAuthConfigured === false)).catch(() => {});
  }, [refreshKey, onError, loadPending]);

  const older = async () => {
    const first = messages[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const r = await api.ottoOlder(first.createdAt);
      setMessages((xs) => mergeOlder(xs, r.messages));
      setApprovals((xs) => [...xs, ...r.approvals.filter((a) => !xs.some((x) => x.id === a.id))]);
      setHasMore(r.hasMore);
    } catch (e) {
      onError(e);
    } finally {
      setLoadingOlder(false);
    }
  };

  const briefing = () => {
    api
      .ottoBriefing()
      .then(() => toast("브리핑을 부탁했습니다", { body: "OTTO 가 곧 소식에 올립니다.", tone: "info", key: "briefing" }))
      .catch(onError);
  };

  return (
    <SessionsContext.Provider value={sessions}>
      <NewsFeed
        messages={messages}
        approvals={approvals}
        pending={pending}
        now={now}
        hasMore={hasMore}
        loadingOlder={loadingOlder}
        onOlder={() => void older()}
        loaded={loaded}
        reporting={false}
        googleBroken={false}
        agentMissing={agentMissing}
        canBrief
        onBriefing={briefing}
        onContinue={(m) => void continueReport(m.id, onError, (threadId) => openChatSheet({ threadId, context: { tab: "today", screen: "settings/news" } }))}
        onApprovalChange={(n) => {
          setApprovals((xs) => xs.map((x) => (x.id === n.id ? n : x)));
          loadPending();
        }}
        onPendingChange={loadPending}
      />
    </SessionsContext.Provider>
  );
}

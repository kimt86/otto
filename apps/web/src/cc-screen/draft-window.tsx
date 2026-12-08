// 시안 전용 보기 창(#/draft-view/<id>, draft-view.ts): 머리줄·사이드바·탭 막대 없이 시안 하나만 — 제목·판 고르기·파일(DraftBody 그대로, sandbox 그대로).
// 새 판이 오면(drafts.updated) 다시 읽는다. 「닫기」: 따로 연 창이면 창을 닫고, 같은 창(폰)이면 뒤로(없으면 앱의 그 아티팩트로).
import { useEffect, useState } from "react";
import { api, AuthError, NotFoundError, type Draft } from "../api.ts";
import { EventsConnection } from "../events.ts";
import { Empty, Icon, Skeleton } from "../ui/index.ts";
import { DraftBody } from "./drafts.tsx";
import "./drafts.css";

export function closeDraftView(id: string): void {
  if (window.opener && !window.opener.closed) {
    window.close();
    return;
  }
  // 같은 창에서 열었으면 앞 화면으로(draft-view.ts push 가 쌓은 한 칸), 주소로 바로 열었으면 앱의 그 아티팩트로
  if ((history.state as { draftView?: boolean } | null)?.draftView) history.back();
  else location.hash = `#/workshop/drafts/${id}`;
}

export function DraftWindow({ id }: { id: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [key, setKey] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const conn = new EventsConnection("/api/events", { "drafts.updated": () => setKey((k) => k + 1) }, { onReopen: () => setKey((k) => k + 1) });
    conn.start();
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      conn.stop();
      clearInterval(tick);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    api
      .draft(id)
      .then((r) => {
        if (!alive) return;
        setDraft(r.draft);
        setFailed(null);
        document.title = `${r.draft.title} · OTTO 아티팩트`;
      })
      .catch((e) => {
        if (!alive) return;
        setFailed(e instanceof AuthError ? "로그인이 풀렸습니다 — 창을 다시 열어 주세요" : e instanceof NotFoundError ? "없는 아티팩트입니다" : e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [id, key]);
  const close = (
    <button type="button" className="ccd-page__back ccd-view__close" onClick={() => closeDraftView(id)}>
      <Icon name="chevronLeft" size={15} />
      닫기
    </button>
  );
  return (
    <div className="ccd-view">
      {failed && !draft ? (
        <Empty icon="alert" title="아티팩트를 못 불러왔습니다" actions={close}>
          {failed}
        </Empty>
      ) : !draft ? (
        <Skeleton height={320} label="아티팩트 불러오는 중" />
      ) : (
        <DraftBody draft={draft} now={now} back={close} />
      )}
    </div>
  );
}

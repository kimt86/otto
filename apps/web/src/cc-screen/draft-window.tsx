// 시안 전용 보기 창(#/draft-view/<id>, draft-view.ts): 머리줄·사이드바·탭 막대 없이 시안 하나만 — 제목·판 고르기·파일(DraftBody 그대로, sandbox 그대로).
// 새 판이 오면(drafts.updated) 다시 읽는다. 「닫기」: 따로 연 창이면 창을 닫고, 같은 창(폰)이면 뒤로(없으면 앱의 그 자료로).
import { useEffect, useState } from "react";
import { api, AuthError, NotFoundError, type Draft } from "../api.ts";
import { EventsConnection } from "../events.ts";
import { EmptyLine } from "../design/index.ts";
import { BackLink, DraftBody, Wait } from "./drafts.tsx";
import { useT } from "../i18n.ts";
import "./drafts.css";

export function closeDraftView(id: string): void {
  if (window.opener && !window.opener.closed) {
    window.close();
    return;
  }
  // 같은 창에서 열었으면 앞 화면으로(draft-view.ts push 가 쌓은 한 칸), 주소로 바로 열었으면 앱의 그 자료로
  if ((history.state as { draftView?: boolean } | null)?.draftView) history.back();
  else location.hash = `#/workshop/drafts/${id}`;
}

export function DraftWindow({ id }: { id: string }) {
  const t = useT();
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
        document.title = t("session.draftWindowDocTitle", { title: r.draft.title });
      })
      .catch((e) => {
        if (!alive) return;
        setFailed(e instanceof AuthError ? t("session.draftWindowSignedOut") : e instanceof NotFoundError ? t("session.draftWindowNotFound") : e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [id, key, t]);
  const close = <BackLink label={t("session.draftWindowClose")} onClick={() => closeDraftView(id)} />;
  return (
    <div className="sart sart--window">
      {failed && !draft ? (
        <EmptyLine sentence={t("session.draftWindowOpenFailed", { error: failed })} action={close} />
      ) : !draft ? (
        <Wait label={t("session.draftWindowLoading")} />
      ) : (
        <DraftBody draft={draft} now={now} back={close} />
      )}
    </div>
  );
}

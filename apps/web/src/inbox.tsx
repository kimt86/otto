// 알림함(#/inbox) — docs/decisions.md O-32. 사용자 「알림함이 따로 있어야 할듯 지나간 알림을 보기가 힘드네」.
// 지면: label 「OTTO」 + display 「알림함」 → (새 버전이 있으면 맨 위 한 줄) → 날 장(오늘 · 어제 · 12월 9일 (화))마다 줄.
// 줄 = 윗줄 종류 낱말(label, 승인만 인주) · 시각(caption), 아랫줄 제목 + 본문(ink-2) 두 줄까지(O-48 — 폰에서 한 줄 말줄임이면 다 잘렸다). 안 본 줄은 앞에 인주 점. 누르면 그 알림이 연 자리로.
// 맨 아래 낱말 「더 보기」로 앞 날까지 거슬러 읽는다(커서). 화면을 열면 본 것으로 적는다(POST /api/notifications/seen).
import { useCallback, useEffect, useRef, useState } from "react";
import { useRovingList } from "./shell/key-layer.tsx";
import { call } from "./api.ts";
import { Chapter, EmptyLine, Page, WordLink } from "./design/index.ts";
import { useT } from "./i18n.ts";
import { dayLabel, groupByDay, inboxHref, isUnseen, kindWord, lineOf, timeOf, type InboxItem, type InboxPage } from "./inbox-model.ts";

export const inboxApi = {
  page: (before?: string | null) => call<InboxPage>(`/api/notifications/inbox?limit=30${before ? `&before=${encodeURIComponent(before)}` : ""}`),
  unseen: () => call<{ unseen: number }>("/api/notifications/unseen"),
  seen: () => call<{ seenAt: string; unseen: number }>("/api/notifications/seen", { method: "POST" }),
};

/** 알림함에서 아직 안 본 수: 열 때 · 앱이 앞으로 나올 때 · 1분마다 · signal 이 바뀔 때(화면을 옮길 때) 다시 읽는다 */
export function useInboxUnseen(signal: unknown): [number, (n: number) => void] {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const read = () =>
      void inboxApi
        .unseen()
        .then((r) => live && setN(r.unseen))
        .catch(() => {});
    read();
    const onVis = () => document.visibilityState === "visible" && read();
    document.addEventListener("visibilitychange", onVis);
    const timer = setInterval(read, 60_000);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(timer);
    };
  }, [signal]);
  return [n, setN];
}

export function InboxRow({ n, unseen }: { n: InboxItem; unseen: boolean }) {
  const t = useT();
  const k = kindWord(n);
  const { title, body } = lineOf(n);
  const later = n.status === "capped" || n.status === "folded";
  return (
    <li className={`inbox-row${unseen ? " inbox-row--new" : ""}`}>
      <a className="inbox-row__in" href={inboxHref(n.url)}>
        <span className="inbox-row__top">
          <span className={`inbox-row__kind t-label${k.seal ? " t-seal" : ""}`}>{k.word}</span>
          <span className="inbox-row__time t-caption">
            {later ? t("me.inboxLater") : ""}
            {timeOf(n.at)}
          </span>
        </span>
        <span className="inbox-row__text t-body">
          <span className="inbox-row__title">{title}</span>
          {body && <span className="inbox-row__body"> {body}</span>}
        </span>
      </a>
      {unseen && <span className="d-sr">{t("me.inboxNewSr")}</span>}
    </li>
  );
}

export function InboxBody({
  items,
  seenAt,
  now,
  more,
  busy,
  newBuild,
  onMore,
  onUpdate,
}: {
  items: InboxItem[] | null;
  seenAt: string | null;
  now: number;
  more: boolean;
  busy: boolean;
  newBuild: boolean;
  onMore: () => void;
  onUpdate: () => void;
}) {
  const t = useT();
  const days = items ? groupByDay(items) : [];
  return (
    <Page eyebrow="OTTO" title={t("me.inboxTitle")} className="inbox">
      {newBuild && (
        <p className="inbox-build">
          <span className="inbox-build__dot" aria-hidden="true" />
          <span className="t-body">{t("me.updateReady")}</span>
          <WordLink label={t("me.updateNow")} seal onClick={onUpdate} />
        </p>
      )}
      {items === null ? (
        <p className="t-caption inbox-wait">{t("me.loading")}</p>
      ) : items.length === 0 ? (
        <EmptyLine sentence={t("me.inboxEmpty")} sub={t("me.inboxEmptySub")} />
      ) : (
        days.map((d) => (
          <Chapter key={d.key} small title={dayLabel(d.key, now)} className="inbox-day">
            <ul className="inbox-list">
              {d.items.map((n) => (
                <InboxRow key={n.id} n={n} unseen={isUnseen(n, seenAt)} />
              ))}
            </ul>
          </Chapter>
        ))
      )}
      {more && (
        <p className="inbox-more">
          <WordLink label={busy ? t("me.loading") : t("me.more")} onClick={onMore} disabled={busy} />
        </p>
      )}
    </Page>
  );
}

/** 알림함 화면: 첫 쪽을 읽고 본 것으로 적는다. 안 본 줄 표시는 열기 전 seenAt 기준(열자마자 지워지지 않게) */
export function InboxScreen({ now, newBuild, onUpdate, onSeen, onError }: { now: number; newBuild: boolean; onUpdate: () => void; onSeen: () => void; onError: (e: unknown) => void }) {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // J/K 줄 옮기기(O-38)
  useRovingList(".inbox", { items: "a.inbox-row__in" });
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  useEffect(() => {
    let live = true;
    inboxApi
      .page()
      .then((r) => {
        if (!live) return;
        setItems(r.items);
        setNext(r.next);
        setSeenAt(r.seenAt);
        return inboxApi.seen().then(() => live && onSeenRef.current());
      })
      .catch((e: unknown) => {
        if (!live) return;
        setItems([]);
        onError(e);
      });
    return () => {
      live = false;
    };
  }, [onError]);
  const more = useCallback(() => {
    if (!next || busy) return;
    setBusy(true);
    inboxApi
      .page(next)
      .then((r) => {
        setItems((xs) => [...(xs ?? []), ...r.items.filter((n) => !(xs ?? []).some((x) => x.id === n.id))]);
        setNext(r.next);
      })
      .catch(onError)
      .finally(() => setBusy(false));
  }, [next, busy, onError]);
  return <InboxBody items={items} seenAt={seenAt} now={now} more={!!next} busy={busy} newBuild={newBuild} onMore={more} onUpdate={onUpdate} />;
}

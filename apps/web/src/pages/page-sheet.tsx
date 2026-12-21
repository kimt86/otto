// 주제 쪽 시트(O-72) — docs/design.md §5.6 찾기 · 「주제」. 새 탭 없이 시트 하나.
//   요약 · 최근 바뀐 것 · 기록(코드가 센 숫자 — 지난 30일·그 앞 30일·최근 줄, 누르면 기록장) · 본문(문장마다 근거 번호, 근거 없는 줄은 「OTTO의 추론」,
//   「이전엔 …」 줄은 흐리게, 내가 쓴 줄은 표시) · 근거 목록(누르면 원래 자리) · 이어진 쪽 · 자료 수 · 고치기 · 이력.
//   id 가 없으면 물어볼 제안 목록(새 쪽·합치기 — 받기·버리기) + 정리 상태 한 줄(O-74 — 코드가 센 지표).
//   품은 합치기가 있으면 「합친 쪽」 줄과 되돌리기(O-74).
import { localDay } from "@otto/shared/tz";
import { useCallback, useEffect, useState } from "react";
import { Sheet, WordLinks } from "../design/index.ts";
import { recordDayHash, recordLineIds, shortDate, sourceItems, sourceWord } from "../otto/find.tsx";
import { revealAfterNav } from "../shell/frame.tsx";
import { askContext, openChatSheet } from "../shell/line-events.ts";
import { parseHash } from "../nav.ts";
import { t as tr, useT } from "../i18n.ts";
import { bodyLines, onPageSheet, openPageSheet, pagesApi, relayPageEdited, type PageCite, type PageProposal, type PagesHealth, type PageView, type RecordPanel } from "./pages-api.ts";
import "./pages.css";

const KIND_WORD: Record<string, () => string> = {
  person: () => tr("otto.pageKindPerson"),
  project: () => tr("otto.pageKindProject"),
  topic: () => tr("otto.pageKindTopic"),
  place: () => tr("otto.pageKindPlace"),
  inbox: () => tr("otto.pageKindInbox"),
};
export const pageKindWord = (k: string): string => KIND_WORD[k]?.() ?? k;

/** 기록 앱 → 기록장 줄 id 머리(find.tsx recordLineIds 꼴) */
const recordFindId = (app: string, id: number) => `r:${app}/${id}`;

/** 근거 하나 → 갈 곳(찾기 「자료」 줄과 같은 길). 기억 사실·사라진 자료는 없음 */
export function citeTarget(c: PageCite, today: string): { href?: string; message?: { id: string; threadId: string } } | null {
  if (c.id === null || c.kind === "fact" || c.kind === "gone") return null;
  const it = sourceItems([{ id: c.id, kind: c.kind, ref: c.ref, title: c.title, at: c.at, snippet: "", url: c.url, ...(c.threadId ? { threadId: c.threadId } : {}), ...(c.messageId ? { messageId: c.messageId } : {}) }], today)[0];
  if (!it) return null;
  if (it.href) return { href: it.href };
  if (it.action?.type === "message") return { message: { id: it.action.id, threadId: it.action.threadId } };
  return c.url ? { href: c.url } : null;
}

/** 금액·거리 한 줄 */
export function panelSum(p: Pick<RecordPanel, "unit">, v: number | null): string {
  if (v === null || p.unit === null) return "";
  return p.unit === "won" ? tr("otto.amountWon", { amount: Math.round(v).toLocaleString("ko-KR") }) : `${v}km`;
}

/** 근거를 누르면 원래 자리로(시트와 주제로 보기 화면이 같이 쓴다). 갈 곳이 있을 때만 before 를 부른다 */
export function followCite(c: PageCite, before: () => void = () => {}): void {
  const to = citeTarget(c, localDay(Date.now()));
  if (!to) return;
  before();
  if (to.message) openChatSheet({ threadId: to.message.threadId, messageId: to.message.id, context: askContext(parseHash(location.hash).route) });
  else if (to.href?.startsWith("#")) {
    const rec = /^rec_([a-z]+):(\d+)$/.exec(c.ref);
    if (rec) revealAfterNav(recordLineIds(recordFindId(rec[1]!, Number(rec[2]))));
    location.hash = to.href;
  } else if (to.href) window.open(to.href, "_blank", "noreferrer");
}

export function PageSheetHost() {
  const [open, setOpen] = useState<{ id?: number } | null>(null);
  useEffect(() => onPageSheet((d) => setOpen({ ...d })), []);
  return <PageSheet open={open !== null} id={open?.id} onClose={() => setOpen(null)} />;
}

export function PageSheet({ open, id, onClose, initial = null }: { open: boolean; id?: number | undefined; onClose: () => void; initial?: PageView | null }) {
  const t = useT();
  const [view, setView] = useState<PageView | null>(initial);
  const [err, setErr] = useState(false);
  const [mode, setMode] = useState<"read" | "edit" | "history">("read");
  const [draft, setDraft] = useState("");
  const load = useCallback(() => {
    if (id === undefined) return;
    setErr(false);
    pagesApi
      .get(id)
      .then((v) => setView(v))
      .catch(() => setErr(true));
  }, [id]);
  useEffect(() => {
    setMode("read");
    if (!open || id === undefined) return;
    if (initial && initial.page.id === id) return;
    setView(null);
    load();
  }, [open, id, load, initial]);
  const go = (c: PageCite) => followCite(c, onClose);
  const title = id === undefined ? t("otto.pageProposals") : (view?.page.title ?? "");
  const eyebrow = id === undefined ? t("otto.kindPageEyebrow") : view ? pageKindWord(view.page.kind) : "";
  return (
    <Sheet open={open} onClose={onClose} title={title} eyebrow={eyebrow} detent="full">
      {id === undefined ? (
        <Proposals onClose={onClose} />
      ) : err ? (
        <p className="t-caption page-sheet__err">{t("otto.pageLoadFailed")}</p>
      ) : !view ? (
        <p className="t-caption">{t("otto.pageLoading")}</p>
      ) : mode === "edit" ? (
        <div className="page-sheet__edit">
          <p className="t-caption">{t("otto.pageEditHint")}</p>
          <textarea className="page-sheet__area" value={draft} onChange={(e) => setDraft(e.target.value)} rows={18} aria-label={t("otto.pageEdit")} />
          <WordLinks
            items={[
              {
                label: t("otto.pageSave"),
                seal: true,
                onClick: () =>
                  void pagesApi
                    .edit(view.page.id, draft)
                    .then((v) => {
                      setView(v);
                      setMode("read");
                      relayPageEdited(v.page.id);
                    })
                    .catch(() => setErr(true)),
              },
              { label: t("otto.pageCancel"), onClick: () => setMode("read") },
            ]}
          />
        </div>
      ) : (
        <PageBody
          view={view}
          mode={mode}
          onCite={go}
          onEdit={() => {
            setDraft(view.page.body);
            setMode("edit");
          }}
          onHistory={() => setMode(mode === "history" ? "read" : "history")}
          onUndoMerge={(mergeId) =>
            pagesApi
              .undoMerge(mergeId)
              .then(() => load())
              .then(() => true)
              .catch(() => false)
          }
        />
      )}
    </Sheet>
  );
}

export function PageBody({
  view,
  mode = "read",
  onCite,
  onEdit,
  onHistory,
  onUndoMerge,
}: {
  view: PageView;
  mode?: "read" | "history";
  onCite: (c: PageCite) => void;
  onEdit?: () => void;
  onHistory?: () => void;
  /** 합치기 되돌리기 — 됐으면 true */
  onUndoMerge?: (mergeId: number) => Promise<boolean>;
}) {
  const t = useT();
  const [undoFailed, setUndoFailed] = useState(false);
  const merged = (view.merges ?? []).filter((m) => !m.undoneAt);
  const { page } = view;
  const { lines, order } = bodyLines(page.body, page.userLines);
  const byMarker = new Map(view.cites.map((c) => [c.marker, c]));
  const latest = view.revisions.find((r) => r.by === "otto" && r.changes.length);
  const changes = latest ? bodyLines(latest.changes.map((c) => `- ${c}`).join("\n"), []) : null;
  const sup = (cs: { n: number; marker: string }[]) =>
    cs.map((c) => {
      const cite = byMarker.get(c.marker);
      return (
        <button key={c.marker} type="button" className="page-cite" onClick={() => cite && onCite(cite)} aria-label={t("otto.pageCiteN", { n: order.indexOf(c.marker) + 1 })}>
          {order.indexOf(c.marker) + 1 || "?"}
        </button>
      );
    });
  const today = localDay(Date.now());
  return (
    <div className="page-sheet">
      {page.summary && <p className="t-lead page-sheet__summary">{page.summary}</p>}
      {page.aliases.length > 1 && <p className="t-caption">{t("otto.pageAliases", { names: page.aliases.filter((a) => a !== page.title).join(", ") })}</p>}
      {changes && (
        <section className="page-sheet__sec">
          <p className="t-label page-sheet__label">{t("otto.pageRecent")}</p>
          <ul className="page-lines">
            {changes.lines
              .filter((l) => l.kind === "line")
              .map((l, i) => (
                <li key={i} className="page-line">
                  {l.text}
                  {sup(l.cites.filter((c) => order.includes(c.marker)))}
                </li>
              ))}
          </ul>
        </section>
      )}
      {view.records.length > 0 && (
        <section className="page-sheet__sec" aria-label={t("otto.pageRecords")}>
          <p className="t-label page-sheet__label">{t("otto.pageRecords")}</p>
          {view.records.map((r, i) => (
            <div key={i} className="page-rec">
              <p className="page-rec__head">
                <span className="page-rec__name">{r.label}</span>
                <span className="t-caption">
                  {t("otto.pageRec30", { count: r.last30.count })}
                  {r.last30.sum !== null && ` · ${panelSum(r, r.last30.sum)}`}
                  {" · "}
                  {t("otto.pageRecPrev", { count: r.prev30.count, sum: r.prev30.sum !== null ? ` ${panelSum(r, r.prev30.sum)}` : "" })}
                </span>
              </p>
              <ul className="page-rec__rows">
                {r.recent.map((x) => (
                  <li key={x.id}>
                    <a
                      className="page-rec__row"
                      href={recordDayHash(x.date, today)}
                      onClick={() => revealAfterNav(recordLineIds(recordFindId(r.app, x.id)))}
                    >
                      <span className="t-caption page-rec__date">{shortDate(x.date)}</span> {x.line}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
      <section className="page-sheet__sec page-sheet__body">
        {!page.body.trim() ? (
          <p className="t-caption">{page.pendingCount ? t("otto.pageNotYet", { count: page.pendingCount }) : t("otto.pageEmpty")}</p>
        ) : (
          lines.map((l, i) =>
            l.kind === "blank" ? null : l.kind === "head" ? (
              <p key={i} className="t-label page-sheet__label">
                {l.text}
              </p>
            ) : (
              <p key={i} className={`page-line${l.bullet ? " page-line--bullet" : ""}${l.past ? " page-line--past" : ""}${l.inferred ? " page-line--inferred" : ""}`}>
                {l.text}
                {sup(l.cites)}
                {l.inferred && <span className="page-line__tag">{t("otto.pageInferred")}</span>}
                {l.mine && <span className="page-line__tag page-line__tag--mine">{t("otto.pageMine")}</span>}
              </p>
            ),
          )
        )}
      </section>
      {order.length > 0 && (
        <ol className="page-notes t-caption" aria-label={t("otto.pageCites")}>
          {order.map((m) => {
            const c = byMarker.get(m);
            const word = !c ? "" : c.kind === "fact" ? t("otto.pageFact") : c.kind === "gone" ? t("otto.pageGone") : sourceWord(c.kind);
            return (
              <li key={m}>
                <button type="button" className="page-note" onClick={() => c && onCite(c)} disabled={!c || c.id === null}>
                  {[word, c?.at ? shortDate(c.at.slice(0, 10)) : "", c?.title.slice(0, 60)].filter(Boolean).join(" · ")}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {view.links.length > 0 && (
        <section className="page-sheet__sec">
          <p className="t-label page-sheet__label">{t("otto.pageLinks")}</p>
          <p className="page-chips">
            {view.links.map((l) => (
              <button key={l.id} type="button" className="page-chip" onClick={() => openPageSheet({ id: l.id })} title={l.relation}>
                {l.title}
              </button>
            ))}
          </p>
        </section>
      )}
      {merged.length > 0 && (
        <section className="page-sheet__sec" aria-label={t("otto.pageMerged")}>
          <p className="t-label page-sheet__label">{t("otto.pageMerged")}</p>
          {merged.map((m) => (
            <div key={m.id} className="page-merge">
              <span className="t-caption">{t("otto.pageMergedFrom", { title: m.gone.title, when: shortDate(localDay(Date.parse(m.at))) })}</span>
              {m.undoable && onUndoMerge && <WordLinks items={[{ label: t("otto.pageUndoMerge"), onClick: () => void onUndoMerge(m.id).then((ok) => setUndoFailed(!ok)) }]} />}
            </div>
          ))}
          {undoFailed && <p className="t-caption page-sheet__err">{t("otto.pageUndoFailed")}</p>}
        </section>
      )}
      <p className="t-caption page-sheet__foot">
        {t("otto.pageSources", { count: page.sourceCount })}
        {page.pendingCount > 0 && ` · ${t("otto.pagePending", { count: page.pendingCount })}`}
        {page.rewrittenAt && ` · ${t("otto.pageRewritten", { when: shortDate(localDay(Date.parse(page.rewrittenAt))) })}`}
      </p>
      <WordLinks items={[...(onEdit ? [{ label: t("otto.pageEdit"), onClick: onEdit }] : []), ...(onHistory ? [{ label: t("otto.pageHistory"), onClick: onHistory, current: mode === "history" }] : [])]} />
      {mode === "history" && (
        <ol className="page-history">
          {view.revisions.map((r) => (
            <li key={r.id} className="t-caption">
              {shortDate(localDay(Date.parse(r.at)))} · {r.by === "user" ? t("otto.pageByMe") : r.by === "otto" ? "OTTO" : t("otto.pageBySeed")}
              {r.sources ? ` · ${t("otto.pageSources", { count: r.sources })}` : ""}
              {r.changes.length ? ` — ${r.changes.map((c) => c.replace(/\[(c|f):\d+\]/g, "")).join(" / ")}` : ""}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** 정리 상태 한 줄(코드가 센 지표) */
export function HealthLine({ m }: { m: PagesHealth }) {
  const t = useT();
  const pct = (x: number | null) => (x === null ? "-" : `${Math.round(x * 100)}%`);
  return (
    <section className="page-sheet__sec page-health" aria-label={t("otto.pageHealth")}>
      <p className="t-label page-sheet__label">{t("otto.pageHealth")}</p>
      <p className="t-caption page-health__line">
        {t("otto.pageHealthLine", { pages: m.pages.active, dups: m.duplicates.openPairs, merges: m.merges.total, undone: m.merges.undone, unused: pct(m.sources.unusedRate), moved: m.attach.movedLater })}
      </p>
    </section>
  );
}

/** 물어볼 제안 — 받기·버리기 (+ 정리 상태) */
export function Proposals({ onClose, initial = null, health = null }: { onClose: () => void; initial?: PageProposal[] | null; health?: PagesHealth | null }) {
  const t = useT();
  const [list, setList] = useState<PageProposal[] | null>(initial);
  const [m, setM] = useState<PagesHealth | null>(health);
  useEffect(() => {
    if (initial) return;
    pagesApi
      .proposals()
      .then((r) => setList(r.proposals))
      .catch(() => setList([]));
  }, [initial]);
  useEffect(() => {
    if (health) return;
    pagesApi
      .metrics()
      .then((r) => setM(r.metrics))
      .catch(() => {});
  }, [health]);
  if (!list) return <p className="t-caption">{t("otto.pageLoading")}</p>;
  if (!list.length)
    return (
      <>
        <p className="t-caption">{t("otto.pageNoProposals")}</p>
        {m && <HealthLine m={m} />}
      </>
    );
  const decide = (p: PageProposal, accept: boolean) =>
    void pagesApi.decide(p.id, accept).then((r) => {
      setList((xs) => (xs ?? []).filter((x) => x.id !== p.id));
      if (accept && r.pageId) {
        onClose();
        openPageSheet({ id: r.pageId });
      }
    });
  const items = (
    <ul className="page-props">
      {list.map((p) => (
        <li key={p.id} className="page-prop">
          <p className="page-prop__what">{p.kind === "new" ? t("otto.pagePropNew", { title: p.title, kind: pageKindWord(p.pageKind ?? "topic") }) : t("otto.pagePropMerge", { a: p.pageTitle ?? "", b: p.otherTitle ?? "" })}</p>
          {p.reason && <p className="t-caption">{p.reason}</p>}
          <WordLinks
            items={[
              { label: t("otto.pageAccept"), seal: true, onClick: () => decide(p, true) },
              { label: t("otto.pageReject"), onClick: () => decide(p, false) },
            ]}
          />
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {items}
      {m && <HealthLine m={m} />}
    </>
  );
}

/** 쪽 칩 줄(대화 「받았어」 줄 아래·기록 앱) */
export function PageChips({ pages, proposals = 0, label }: { pages: { id: number; title: string }[]; proposals?: number; label?: string }) {
  const t = useT();
  if (!pages.length && !proposals) return null;
  return (
    <p className="page-chips" aria-label={label ?? t("otto.kindPageEyebrow")}>
      {label && <span className="t-caption page-chips__label">{label}</span>}
      {pages.map((p) => (
        <button key={p.id} type="button" className="page-chip" onClick={() => openPageSheet({ id: p.id })}>
          {p.title}
        </button>
      ))}
      {proposals > 0 && (
        <button type="button" className="page-chip page-chip--ask" onClick={() => openPageSheet({})}>
          {t("otto.pageAskN", { count: proposals })}
        </button>
      )}
    </p>
  );
}

/** 기록 앱·줄에 붙은 쪽 칩(「이 기록이 붙은 주제」) — 붙은 쪽이 없으면 아무것도 안 그림 */
export function RecordPageChips({ app, id }: { app: string; id?: number | string }) {
  const t = useT();
  const [pages, setPages] = useState<{ id: number; title: string }[]>([]);
  useEffect(() => {
    let live = true;
    const core = APP_OF[app] ?? app;
    if (!/^(ledger|workout|meal|travel|reading|diary|memo|custom:\d+)$/.test(core)) return;
    pagesApi
      .forRecord(core, id)
      .then((r) => live && setPages(r.pages))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [app, id]);
  return <PageChips pages={pages} label={t("otto.pageForRecord")} />;
}

/** 기록장 렌즈 id → core 앱(렌즈 하나에 앱 하나일 때만) */
const APP_OF: Record<string, string> = { money: "ledger", body: "workout", food: "meal", place: "travel", read: "reading" };

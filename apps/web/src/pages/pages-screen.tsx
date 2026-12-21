// 주제로 보기(O-76) — #/pages(/<번호>). OTTO 가 사람·프로젝트·주제·곳마다 정리해 둔 쪽(O-72)의 목록. 쪽은 기존 쪽 보기(PageBody)로 연다.
//   넓은 화면은 목록 | 쪽 두 칸, 그 밖은 목록 → 쪽(뒤로 줄). 고치기는 쪽 시트가 맡는다(한 곳에서만 고친다).
import { localDay } from "@otto/shared/tz";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyLine, WordLinks } from "../design/index.ts";
import { shortDate } from "../otto/find.tsx";
import { useTabWord } from "../otto/doc-frame.tsx";
import { useRovingList } from "../shell/key-layer.tsx";
import { rememberName } from "../shell/view-target.ts";
import { pageHash } from "../nav.ts";
import { useT } from "../i18n.ts";
import { followCite, PageBody, pageKindWord } from "./page-sheet.tsx";
import { onPageEdited, openPageSheet, pagesApi, type PageHit, type PageKind, type PageView } from "./pages-api.ts";
import "./pages-screen.css";

type Hit = PageHit & { updatedAt: string };
const KINDS: PageKind[] = ["person", "project", "topic", "place"];

/** 거르기(순수): 갈래 · 이름과 한 줄 요약의 낱말 */
export function filterPages<T extends Pick<PageHit, "kind" | "title" | "summary">>(ps: readonly T[], kind: PageKind | null, q: string): T[] {
  const s = q.trim().toLowerCase();
  return ps.filter((p) => p.kind !== "inbox" && (!kind || p.kind === kind) && (!s || `${p.title} ${p.summary}`.toLowerCase().includes(s)));
}

export function PagesScreen({ id, wide, onError }: { id: number | undefined; wide: boolean; onError: (e: unknown) => void }) {
  const t = useT();
  const [list, setList] = useState<Hit[] | null>(null);
  const [asks, setAsks] = useState(0);
  const [kind, setKind] = useState<PageKind | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    pagesApi.list().then(
      (r) => {
        setList(r.pages);
        setAsks(r.proposals.length);
      },
      (e: unknown) => {
        setList([]);
        onError(e);
      },
    );
  }, [onError]);
  const shown = useMemo(() => filterPages(list ?? [], kind, q), [list, kind, q]);
  const kinds = KINDS.filter((k) => list?.some((p) => p.kind === k));
  useRovingList(".pages-list", { items: "a.pages-row" });
  if (id !== undefined && !wide) return <PageRead id={id} />;
  return (
    <div className="pages" data-two={wide && id !== undefined ? "" : undefined}>
      <section className="pages-list" aria-label={t("shell.recByTopic")}>
        <h1 className="t-display pages__title">{t("shell.recByTopic")}</h1>
        <input className="pages__q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("otto.pagesFind")} aria-label={t("otto.pagesFind")} />
        {kinds.length > 1 && (
          <div className="pages__kinds" role="group" aria-label={t("otto.pagesKinds")}>
            {[null, ...kinds].map((k) => (
              <button key={k ?? "all"} type="button" className="pages__kind" aria-pressed={kind === k} onClick={() => setKind(k)}>
                {k ? pageKindWord(k) : t("otto.pagesAll")}
              </button>
            ))}
          </div>
        )}
        {asks > 0 && <WordLinks items={[{ label: t("otto.pagesAsk", { count: asks }), seal: true, onClick: () => openPageSheet({}) }]} />}
        {list && shown.length === 0 && <EmptyLine sentence={list.length ? t("otto.pagesNoHit") : t("otto.pagesEmpty")} />}
        <ul className="pages__rows">
          {shown.map((p) => (
            <li key={p.id}>
              <a className="pages-row" href={pageHash(p.id)} aria-current={p.id === id ? "page" : undefined}>
                <span className="pages-row__name">{p.title}</span>
                <span className="pages-row__meta t-caption">
                  {pageKindWord(p.kind)} · {t("otto.pagesSources", { count: p.sourceCount })} · {shortDate(localDay(Date.parse(p.updatedAt)))}
                </span>
                {p.summary && <span className="pages-row__sum">{p.summary}</span>}
              </a>
            </li>
          ))}
        </ul>
      </section>
      {id !== undefined && <PageRead id={id} />}
    </div>
  );
}

function PageRead({ id }: { id: number }) {
  const t = useT();
  const [view, setView] = useState<PageView | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<"read" | "history">("read");
  const word = useTabWord("page", String(id));
  const load = useCallback(
    () =>
      pagesApi.get(id).then(
        (v) => {
          rememberName("page", id, v.page.title);
          setView(v);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [id],
  );
  useEffect(() => {
    setView(null);
    setMode("read");
    void load();
    return onPageEdited((x) => x === id && void load());
  }, [id, load]);
  if (failed) return <p className="pages-read t-lead">{t("otto.pageLoadFailed")}</p>;
  if (!view || view.page.id !== id) return <div className="pages-read" aria-busy="true" />;
  return (
    <article className="pages-read" aria-label={view.page.title}>
      <p className="t-label pages-read__kind">{pageKindWord(view.page.kind)}</p>
      <h1 className="t-display pages__title">{view.page.title}</h1>
      <WordLinks items={[word]} />
      <PageBody
        view={view}
        mode={mode}
        onCite={(c) => followCite(c)}
        onEdit={() => openPageSheet({ id })}
        onHistory={() => setMode((m) => (m === "history" ? "read" : "history"))}
        onUndoMerge={(m) =>
          pagesApi.undoMerge(m).then(
            () => load().then(() => true),
            () => false,
          )
        }
      />
    </article>
  );
}

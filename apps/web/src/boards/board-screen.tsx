// 대시보드 한 장(#/board/<id>, O-81): 이름 · 두기/빼기 · 예전 판 · 부품. 고치는 것은 OTTO 에게 말로(보는 화면이 board 로 전해진다).
import { useState } from "react";
import { WordLinks } from "../design/words.tsx";
import { useT } from "../i18n.ts";
import { RECORDS_HASH } from "../nav.ts";
import { boardsApi } from "./boards-api.ts";
import { BoardView } from "./board-view.tsx";
import { useBoard } from "./use-board.ts";
import "./boards.css";

export function BoardScreen({ id, onError }: { id: string; onError: (e: unknown) => void }) {
  const t = useT();
  const { got, problem, put } = useBoard(id);
  const [pick, setPick] = useState<number | null>(null);
  if (!got)
    return (
      <p className="bd-screen bd-wait t-lead" aria-busy={!problem}>
        {problem === "gone" ? t("boards.gone") : problem ? t("boards.loadFailed") : ""}
      </p>
    );
  const b = got.board;
  const v = pick ?? b.v;
  return (
    <article className="bd-screen" aria-label={b.title}>
      <header className="bd-head">
        <div>
          <a className="bd-home t-caption" href={RECORDS_HASH}>
            ← {t("shell.tabRecords")}
          </a>
          <h1 className="bd-title">{b.title}</h1>
        </div>
        <div className="bd-head__acts">
          {b.versions.length > 1 && (
            <select className="doc-screen__pick" value={v} aria-label={t("boards.versionPick")} onChange={(e) => setPick(Number(e.target.value))}>
              {b.versions.map((x) => (
                <option key={x.n} value={x.n}>
                  {x.n === b.v ? t("boards.versionNow", { n: x.n }) : t("boards.version", { n: x.n })}
                  {x.note ? ` — ${x.note}` : ""}
                </option>
              ))}
            </select>
          )}
          <WordLinks
            items={[
              ...(v !== b.v ? [{ label: t("boards.restore", { n: v }), seal: true, onClick: () => void boardsApi.restore(id, v, t("boards.restoredNote", { n: v })).then((g) => (setPick(null), put(g)), onError) }] : []),
              { label: b.kept ? t("boards.unkeep") : t("boards.keep"), seal: !b.kept, onClick: () => void boardsApi.keep(id, !b.kept).then((r) => put({ ...got, board: { ...b, kept: r.board.kept } }), onError) },
            ]}
          />
        </div>
      </header>
      <BoardView key={`${id}/${b.v}`} id={id} spec={b.spec} state={b.state} data={got.data} today={got.today} />
    </article>
  );
}

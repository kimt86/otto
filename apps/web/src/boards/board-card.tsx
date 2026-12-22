// 답 아래 대시보드(O-81) — 대화 폭을 다 쓴다. 마지막으로 나온 말에만 살아 있고, 앞의 것은 한 줄. 화면 가까이 왔을 때 읽는다.
import { useEffect, useRef, useState } from "react";
import { WordLinks } from "../design/words.tsx";
import { useT } from "../i18n.ts";
import { boardHash } from "../nav.ts";
import { useHash, useTabWord } from "../otto/doc-frame.tsx";
import type { TurnDoc } from "../otto/docs-api.ts";
import { toast } from "../ui/toast.tsx";
import { boardsApi } from "./boards-api.ts";
import { BoardView } from "./board-view.tsx";
import { useBoard } from "./use-board.ts";
import "./boards.css";

export function BoardCard({ d, live, brief = false }: { d: TurnDoc; live: boolean; brief?: boolean }) {
  const t = useT();
  const href = boardHash(d.id);
  const large = useHash() === href;
  const word = useTabWord(href);
  const box = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const open = live && !large;
  useEffect(() => {
    const el = box.current;
    if (!open || near || !el) return;
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    const io = new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near, open]);
  const { got, problem } = useBoard(d.id, open && near);
  const [kept, setKept] = useState<boolean | null>(null);
  const isKept = kept ?? got?.board.kept ?? false;
  useEffect(() => setKept(null), [got]);
  if (!open)
    return (
      <p className="doc-line t-caption">
        <a className="doc-line__link" href={href}>
          {d.title}
        </a>
        <span> · {large ? t("boards.largeNow") : brief ? t("boards.label") : t("boards.older")}</span>
      </p>
    );
  const keep = () => {
    setKept(!isKept);
    boardsApi.keep(d.id, !isKept).catch((e: unknown) => {
      setKept(isKept);
      toast(e instanceof Error ? e.message : String(e), { tone: "error", key: "board" });
    });
  };
  return (
    <figure className="bd-card" ref={box}>
      <figcaption className="bd-card__title">{got?.board.title ?? d.title}</figcaption>
      {got ? (
        <BoardView key={`${d.id}/${got.board.v}`} id={d.id} spec={got.board.spec} state={got.board.state} data={got.data} today={got.today} />
      ) : (
        <p className="bd-wait t-caption" aria-busy={!problem}>
          {problem === "gone" ? t("boards.gone") : problem ? t("boards.loadFailed") : t("boards.loading")}
        </p>
      )}
      {got && (
        <div className="bd-card__foot">
          <button type="button" className="bd-keep t-ui" aria-pressed={isKept} onClick={keep}>
            {isKept ? t("boards.kept") : t("boards.keep")}
          </button>
          <span className="t-caption bd-card__note">{isKept ? t("boards.keptHint") : t("boards.keepHint")}</span>
          <WordLinks items={[{ label: t("boards.large"), href }, ...word]} />
        </div>
      )}
    </figure>
  );
}

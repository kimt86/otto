// 대화의 빈 상태 — docs/design.md §5.6·§4.3.
//   새 대화: 지금 자리에 맞는 제안 문장 셋(누르면 OTTO 줄에 채워진다 — 보내지는 않는다).
//   넓은 화면 여백 단이 비었을 때: 오늘 OTTO 가 먼저 한 말(브리핑·점검)이 시각과 함께 쌓여 있고, 그 아래 제안 셋.
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import type { Tab } from "../nav.ts";
import { OttoDot } from "../design/otto-dot.tsx";
import { fillLine } from "../shell/line-events.ts";
import { SUGGEST, todaysWords } from "../shell/margin-column.tsx";
import { useT } from "../i18n.ts";

/** 자리별 제안 셋(shell/margin-column.tsx SUGGEST 가 한 벌) */
export const suggestionsFor = (tab: Tab): string[] => SUGGEST[tab] ?? SUGGEST.today;

/** 제안 문장 셋: 명조 한 줄씩, 사이 괘선. 누르면 OTTO 줄에 채움 */
export function Suggestions({ tab, onPick = fillLine, lead }: { tab: Tab; onPick?: (text: string) => void; lead?: string }) {
  const t = useT();
  return (
    <div className="otto-suggest">
      {lead !== undefined && <p className="t-label otto-suggest__lead">{lead}</p>}
      <ul className="otto-suggest__list" aria-label={t("otto.askLikeThis")}>
        {suggestionsFor(tab).map((s, i) => (
          <li key={s} style={{ "--i": i } as React.CSSProperties}>
            <button type="button" className="otto-suggest__line" onClick={() => onPick(s)}>
              <span>{s}</span>
              <span className="otto-suggest__arrow" aria-hidden="true">
                →
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type SaidWord = { id: string; at: string; text: string };

/** 오늘 OTTO 가 먼저 한 말(새 것이 위) — 첫 말만 ink, 나머지는 ink-2 */
export function TodaysWords({ words }: { words: SaidWord[] }) {
  const t = useT();
  return (
    <ol className="otto-said" aria-label={t("otto.saidToday")}>
      {words.map((w, i) => (
        <li key={w.id} className="otto-said__item" style={{ "--i": i } as React.CSSProperties}>
          <span className="otto-said__dot">
            <OttoDot state={i === 0 ? "idle" : "done"} size={i === 0 ? 8 : 6} label="" />
          </span>
          <time className="t-label otto-said__at">{w.at}</time>
          <p className="otto-said__text">{w.text}</p>
        </li>
      ))}
    </ol>
  );
}

/** 여백 단이 비었을 때(넓은 화면) */
export function MarginQuiet({ tab }: { tab: Tab }) {
  const t = useT();
  const [words, setWords] = useState<SaidWord[] | null>(null);
  useEffect(() => {
    let live = true;
    api
      .otto()
      .then((r) => live && setWords(todaysWords(r.messages, Date.now())))
      .catch(() => live && setWords([]));
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="otto-quiet">
      {words && words.length > 0 ? (
        <TodaysWords words={words} />
      ) : (
        words !== null && (
          <p className="otto-quiet__hello">
            <span className="otto-says__dot">
              <OttoDot size={8} label="" />
            </span>
            {t("otto.quietHello")}
          </p>
        )
      )}
      <Suggestions tab={tab} lead={t("otto.askLikeThis")} />
    </div>
  );
}

// 사다리 줄 — docs/design.md §5.1-3·§6-3. 괘선 사이 한 줄 「올해 2/5 · 12월 1/3 · 이번 주 3/4」.
// 한 층을 누르면 그 자리에서 펼쳐져 목표 문장과 진척 선이 보인다(한 번에 한 층). 목표가 없는 층은 그리지 않는다.
// 닿음: 묶인 할 일을 끝내면 인주 점이 그 층 낱말로 land 하고(today.tsx landDot), 줄 아래 「↑ 목표 3/4」 한 줄이 인주 물로 4초 머문다.
import { Fragment } from "react";
import { Numeral, Progress } from "../design/index.ts";
import type { LadderLevel, Level } from "./today-api.ts";
import { ladderWords, progressPair } from "./today-model.ts";

export interface ReachNote {
  /** 다시 그리기 열쇠 */
  key: number;
  level: Level;
  goalText: string;
  progress: string;
}

function GoalLine({ text, progress, done }: { text: string; progress: string; done: boolean }) {
  const pair = progressPair(progress);
  return (
    <li className={`today-goal${done ? " today-goal--done" : ""}`}>
      <p className="today-goal__text">{text}</p>
      {pair ? (
        <Progress value={pair.value} max={pair.max} label={`${text} ${progress}`} />
      ) : (
        <p className="t-caption today-goal__check">{done ? "이룸" : progress}</p>
      )}
    </li>
  );
}

const levelWord = (l: Level) => (l === "year" ? "올해" : l === "month" ? "이번 달" : "이번 주");

export function LadderLine({
  levels,
  date,
  open,
  onToggle,
  reach,
}: {
  levels: LadderLevel[];
  date: string;
  open: Level | null;
  onToggle: (l: Level) => void;
  reach?: ReachNote | null;
}) {
  const words = ladderWords(levels, date);
  if (!words.length) return null;
  const opened = open ? levels.find((l) => l.level === open && l.count > 0) : undefined;
  return (
    <section className="today-ladder" data-part="ladder" aria-label="계획 사다리">
      <p className="today-ladder__line">
        {words.map((w, i) => (
          <Fragment key={w.level}>
            {i > 0 && (
              <span className="today-ladder__sep" aria-hidden="true">
                ·
              </span>
            )}
            <button
              type="button"
              className={`today-ladder__word${open === w.level ? " is-open" : ""}`}
              data-ladder={w.level}
              aria-expanded={open === w.level}
              aria-label={`${w.word} 목표 ${w.count}개 중 ${w.reached}개 닿음`}
              onClick={() => onToggle(w.level)}
            >
              <span className="today-ladder__name">{w.word}</span>
              <span className="today-ladder__num">
                <Numeral value={w.reached} size="title" label="" />
                <span className="today-ladder__of">/{w.count}</span>
              </span>
            </button>
          </Fragment>
        ))}
      </p>
      {reach && (
        <p className="today-ladder__reach d-fresh" key={reach.key} role="status">
          <span className="t-label t-seal">닿음</span>
          <span className="today-ladder__reach-text">↑ {reach.goalText}</span>
          {progressPair(reach.progress) ? (
            <span className="today-ladder__reach-num">
              <Numeral value={reach.progress} size="title" label={reach.progress} />
            </span>
          ) : (
            <span className="t-caption">{levelWord(reach.level)}</span>
          )}
        </p>
      )}
      {opened && (
        <ul className="today-ladder__goals" data-goals={opened.level}>
          {opened.goals.map((g) => (
            <GoalLine key={g.id} text={g.text} progress={g.progress} done={g.done} />
          ))}
        </ul>
      )}
    </section>
  );
}

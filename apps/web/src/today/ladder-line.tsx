// 사다리 줄 — docs/design.md §5.1-3·§6-3. 괘선 사이 한 줄 「올해 2/5 · 12월 1/3 · 이번 주 3/4」.
// 한 층을 누르면 그 자리에서 펼쳐져 목표 문장과 진척 선이 보인다(한 번에 한 층). 목표가 없는 층은 그리지 않는다.
// 닿음(§6-3): 묶인 할 일을 끝내고 다시 받은 진행값이 올랐을 때만, 사다리 줄 자리에서 「닿음 ↑ 목표 1/3」 한 줄이 교차 페이드로 겹친다(같은 높이 —
//   아래 줄이 밀리지 않는다). 인주 점이 그 숫자에 land 한 뒤(today.tsx landDot) 숫자가 굴러 오른다. 앉은 뒤 숫자는 펼친 목표 줄과 같은 값(levels)에서 읽는다.
// 폰에서 한 층을 펼치면 펼친 목표 문장·진척 선·숫자가 떠 있는 데스크 위로 다 보이게 스크롤을 내린다(revealLadder — 사다리 줄은 화면 안에 남긴다).
import { Fragment, useEffect, useRef } from "react";
import { Numeral, Progress, prefersReducedMotion } from "../design/index.ts";
import { useT } from "../i18n.ts";
import type { LadderLevel, Level } from "./today-api.ts";
import { ladderWords, progressPair, revealDelta } from "./today-model.ts";

/** 펼친 사다리 덩어리가 데스크 뒤에 숨으면 스크롤 상자(.shell-main)를 그만큼 내린다. 데스크가 없으면(넓은 화면·시험) 그대로 */
export function revealLadder(part: HTMLElement): void {
  const box = part.closest<HTMLElement>(".shell-main");
  const desk = document.querySelector<HTMLElement>(".shell-desk__card");
  if (!box || !desk) return;
  const view = box.getBoundingClientRect();
  const d = desk.getBoundingClientRect();
  const p = part.getBoundingClientRect();
  // 넓은 화면은 데스크가 OTTO 여백 단 맨 아래라 사다리와 겹치지 않는다 — 가로로 겹칠 때만 잰다
  if (d.top <= view.top || d.right <= p.left || d.left >= p.right) return;
  const by = revealDelta(p, view.top, Math.min(d.top, view.bottom));
  if (by > 0) box.scrollBy({ top: by, behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

export interface ReachNote {
  /** 다시 그리기 열쇠 */
  key: number;
  level: Level;
  goalId: string;
  goalText: string;
  /** 끝내기 전 진행값(점이 앉기 전까지 보인다) */
  from: string;
  /** 점이 앉음 — 이제 levels 의 진행값(펼친 줄과 같은 값)을 보인다 */
  landed: boolean;
  /** 사라지는 중(교차 페이드 되돌림) */
  leaving?: boolean;
}

/** 닿음 한 줄에 보일 진행값: 앉기 전엔 끝내기 전 값, 앉은 뒤엔 펼친 목표 줄과 같은 levels 값 */
export function reachProgress(reach: ReachNote, levels: LadderLevel[]): string {
  if (!reach.landed) return reach.from;
  for (const l of levels) {
    const g = l.goals.find((x) => x.id === reach.goalId);
    if (g) return g.progress;
  }
  return reach.from;
}

function GoalLine({ id, text, progress, done }: { id: string; text: string; progress: string; done: boolean }) {
  const t = useT();
  const pair = progressPair(progress);
  return (
    <li className={`today-goal${done ? " today-goal--done" : ""}`} data-goal-line={id}>
      <p className="today-goal__text">{text}</p>
      {pair ? (
        <div className="today-goal__bar" data-progress={progress}>
          <Progress value={pair.value} max={pair.max} label={`${text} ${progress}`} />
        </div>
      ) : (
        <p className="t-caption today-goal__check">{done ? t("today.goalDone") : progress}</p>
      )}
    </li>
  );
}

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
  const t = useT();
  const words = ladderWords(levels, date);
  const opened = open ? levels.find((l) => l.level === open && l.count > 0) : undefined;
  const part = useRef<HTMLElement>(null);
  const openedLevel = opened?.level ?? null;
  // 펼친 줄이 그려진 다음 틀(높이가 정해진 뒤)에 잰다. 펼침 rise(settle) 는 transform 이라 덩어리 높이에 들지 않는다
  useEffect(() => {
    if (!openedLevel || !part.current || typeof window === "undefined") return;
    const el = part.current;
    const id = requestAnimationFrame(() => revealLadder(el));
    return () => cancelAnimationFrame(id);
  }, [openedLevel]);
  if (!words.length) return null;
  const shown = reach ? reachProgress(reach, levels) : "";
  return (
    <section className="today-ladder" data-part="ladder" aria-label={t("today.ladderLabel")} ref={part}>
      <div className={`today-ladder__band${reach ? (reach.leaving ? " is-leaving" : " is-reach") : ""}`}>
      <p className="today-ladder__line" aria-hidden={reach && !reach.leaving ? true : undefined}>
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
              aria-label={t("today.ladderWordLabel", { word: w.word, count: w.count, reached: w.reached })}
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
        <p className="today-ladder__reach" key={reach.key} role="status" data-reach-goal={reach.goalId} data-progress={shown}>
          <span className="t-label t-seal">{t("today.reachedSeal")}</span>
          <span className="today-ladder__reach-text">↑ {reach.goalText}</span>
          <span className="today-ladder__reach-num">
            <Numeral value={shown} size="title" label={shown} />
          </span>
        </p>
      )}
      </div>
      {opened && (
        <ul className="today-ladder__goals" data-goals={opened.level}>
          {opened.goals.map((g) => (
            <GoalLine key={g.id} id={g.id} text={g.text} progress={g.progress} done={g.done} />
          ))}
        </ul>
      )}
    </section>
  );
}

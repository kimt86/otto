// 돌아보기 화면(#/plan/review/<week|month>/<시작일> — U36b, U32 초안). 자료는 review-api.ts.
// 위에서부터: 한 것 → 못 한 것(목표마다 이어가기·줄이기·내려놓기, 권하는 것에 「권함」) → 다음 목표 제안 → 안 닿은 주·달 짚기
//   → (월만) 보관 권함 프로젝트 → 알게 된 것(저장 단추) → 한두 마디 + 끝내기.
// 몸(ReviewBody)은 상태 없는 부품 — 시험은 정적 그림 + reviewActions 로 본다(NOTES 함정 U37b).
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, LinkButton } from "../ui/button.tsx";
import { PLAN_HASH } from "./plan-model.ts";
import { reviewApi, type Choice, type MissedGoal, type Review, type ReviewApi, type ReviewLevel } from "./review-api.ts";
import "./review.css";

export const CHOICE_TEXT: Record<Choice, string> = { carry: "이어가기", shrink: "줄이기", drop: "내려놓기" };
const LEVEL_WORD: Record<ReviewLevel, string> = { week: "주", month: "달" };

/** 줄이기 입력 칸 상태: 목표 id → 입력 글(칸이 열려 있으면 키가 있음) */
export type ShrinkMap = Record<string, string>;

/** 줄인 값 읽기: 1 이상 정수이고 지금 목표보다 작아야 함. 아니면 null */
export function parseShrink(text: string, goal: Pick<MissedGoal, "target">): number | null {
  const n = Number(text.trim());
  if (text.trim() === "" || !Number.isInteger(n) || n < 1) return null;
  if (goal.target !== null && n >= goal.target) return null;
  return n;
}

export interface ReviewActions {
  /** 이어가기·내려놓기 — 바로 API */
  choose(goal: MissedGoal, choice: "carry" | "drop"): Promise<void>;
  /** 줄이기 칸 열기(기본값 = 권하는 줄인 값) */
  openShrink(goal: MissedGoal): void;
  setShrink(goalId: string, text: string): void;
  /** 줄이기 확인 — 줄인 값 읽은 뒤 API */
  shrink(goal: MissedGoal): Promise<void>;
  saveLearning(key: string): Promise<void>;
  setNote(text: string): void;
  finish(): Promise<void>;
}

export function reviewActions(
  api: Pick<ReviewApi, "decide" | "saveLearning" | "finish">,
  o: {
    get: () => { review: Review | null; shrink: ShrinkMap; note: string };
    setReview: (r: Review) => void;
    setShrink: (m: ShrinkMap) => void;
    setNote: (t: string) => void;
    setBusy: (b: boolean) => void;
    onError: (e: unknown) => void;
  },
): ReviewActions {
  const run = async (f: (r: Review) => Promise<{ review: Review }>) => {
    const r = o.get().review;
    if (!r || r.status === "done") return;
    o.setBusy(true);
    try {
      o.setReview((await f(r)).review);
    } catch (e) {
      o.onError(e);
    } finally {
      o.setBusy(false);
    }
  };
  const closeShrink = (id: string) => {
    const rest = { ...o.get().shrink };
    delete rest[id];
    o.setShrink(rest);
  };
  return {
    choose: (g, choice) =>
      run(async (r) => {
        const out = await api.decide(r.id, g.id, choice);
        closeShrink(g.id);
        return out;
      }),
    openShrink: (g) => o.setShrink({ ...o.get().shrink, [g.id]: g.shrinkTo !== null ? String(g.shrinkTo) : "" }),
    setShrink: (id, text) => o.setShrink({ ...o.get().shrink, [id]: text }),
    shrink: async (g) => {
      const n = parseShrink(o.get().shrink[g.id] ?? "", g);
      if (n === null) return;
      await run(async (r) => {
        const out = await api.decide(r.id, g.id, "shrink", n);
        closeShrink(g.id);
        return out;
      });
    },
    saveLearning: (key) => run((r) => api.saveLearning(r.id, key)),
    setNote: o.setNote,
    finish: () => run((r) => api.finish(r.id, o.get().note.trim() || undefined)),
  };
}

// ── 몸 ─────────────────────────────

function MissedRow({ g, shrink, done, busy, act }: { g: MissedGoal; shrink: ShrinkMap; done: boolean; busy: boolean; act: ReviewActions }) {
  const open = g.id in shrink && !g.decided;
  return (
    <li className="rv-missed" data-missed={g.id}>
      <div className="rv-missed__head">
        <span className="rv-missed__text">{g.text}</span>
        <span className="plan-small">{g.progress}</span>
      </div>
      <p className="plan-small" data-why>
        {g.why}
      </p>
      {g.decided ? (
        <p className="plan-small" data-decided={g.decided.choice}>
          고른 것: {CHOICE_TEXT[g.decided.choice]}
          {g.decided.target !== undefined ? ` (${g.decided.target})` : ""}
        </p>
      ) : (
        <div className="rv-choices">
          {g.choices.map((c) => (
            <span key={c} className="rv-choice" data-choice={c} {...(c === g.recommend ? { "data-recommend": "" } : {})}>
              <Button size="sm" variant={c === g.recommend ? "primary" : "ghost"} disabled={done || busy} onClick={() => (c === "shrink" ? act.openShrink(g) : void act.choose(g, c))} data-act={c}>
                {CHOICE_TEXT[c]}
              </Button>
              {c === g.recommend && <span className="rv-rec">권함</span>}
            </span>
          ))}
        </div>
      )}
      {open && (
        <div className="rv-shrink" data-shrink={g.id}>
          <input className="plan-input" inputMode="numeric" aria-label="줄인 값" value={shrink[g.id]} onChange={(e) => act.setShrink(g.id, e.target.value)} />
          <Button size="sm" variant="primary" disabled={busy || parseShrink(shrink[g.id] ?? "", g) === null} onClick={() => void act.shrink(g)} data-shrink-ok>
            이 값으로 줄이기
          </Button>
        </div>
      )}
    </li>
  );
}

export interface ReviewBodyProps {
  review: Review | null;
  shrink: ShrinkMap;
  note: string;
  busy?: boolean;
  act: ReviewActions;
}

export function ReviewBody({ review, shrink, note, busy = false, act }: ReviewBodyProps) {
  if (!review) return <p className="plan-muted plan-pad">돌아보기를 불러오는 중…</p>;
  const d = review.draft;
  const done = review.status === "done";
  const word = LEVEL_WORD[review.level];
  return (
    <div className="plan rv" aria-label="돌아보기" data-review={review.level} data-status={review.status}>
      <h2 className="plan-title">{review.title}</h2>
      <p className="plan-small">
        {review.periodStart}~{review.periodEnd}
      </p>

      <section data-sec="done">
        <h3 className="plan-sub">한 것</h3>
        {d.done.goals.length + d.done.todos + d.done.records.length === 0 ? (
          <p className="plan-muted">이번 {word}에 남은 것이 아직 없어요.</p>
        ) : (
          <ul className="rv-list">
            {d.done.goals.map((g) => (
              <li key={g.id} data-done-goal={g.id}>
                {g.text} <span className="plan-small">{g.progress}</span>
              </li>
            ))}
            {d.done.todos > 0 && <li data-done-todos>끝낸 할 일 {d.done.todos}개</li>}
            {d.done.records.map((r) => (
              <li key={r.source} data-done-record={r.source}>
                {r.label} {r.count}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section data-sec="missed">
        <h3 className="plan-sub">못 한 것</h3>
        {d.missed.length === 0 ? (
          <p className="plan-muted">못 이룬 목표가 없어요.</p>
        ) : (
          <ul className="rv-list">
            {d.missed.map((g) => (
              <MissedRow key={g.id} g={g} shrink={shrink} done={done} busy={busy} act={act} />
            ))}
          </ul>
        )}
      </section>

      {d.next.length > 0 && (
        <section data-sec="next">
          <h3 className="plan-sub">다음 {word} 목표 제안</h3>
          <ul className="rv-list">
            {d.next.map((n) => (
              <li key={n.fromId} data-next={n.fromId}>
                {n.text} <span className="plan-small">{CHOICE_TEXT[n.choice]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.untouched.line && (
        <section data-sec="untouched">
          <p className="plan-otto" data-untouched>
            <span className="plan-otto__who">OTTO</span> {d.untouched.line}
          </p>
        </section>
      )}

      {review.level === "month" && d.archive.length > 0 && (
        <section data-sec="archive">
          <h3 className="plan-sub">보관 권함</h3>
          <ul className="rv-list">
            {d.archive.map((p) => (
              <li key={p.projectId} data-archive={p.projectId}>
                {p.name} <span className="plan-small">{p.quietDays}일째 조용해요</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.learnings.length > 0 && (
        <section data-sec="learnings">
          <h3 className="plan-sub">알게 된 것</h3>
          <ul className="rv-list">
            {d.learnings.map((l) => {
              const saved = l.factId !== null || l.key in review.decisions.learnings;
              return (
                <li key={l.key} className="rv-learning" data-learning={l.key}>
                  <span>{l.text}</span>
                  {saved ? (
                    <span className="plan-small" data-saved>
                      저장했어요
                    </span>
                  ) : (
                    <Button size="sm" variant="ghost" icon="plus" disabled={done || busy} onClick={() => void act.saveLearning(l.key)} data-save-learning>
                      알게 된 것 저장
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section data-sec="note">
        {done ? (
          <>
            {review.note && <p data-note-done>{review.note}</p>}
            <p className="plan-otto" data-finished>
              <span className="plan-otto__who">OTTO</span> 돌아보기를 마쳤어요.
            </p>
            <LinkButton variant="primary" href={PLAN_HASH}>
              계획 보기
            </LinkButton>
          </>
        ) : (
          <>
            <textarea className="plan-input rv-note" rows={2} placeholder="한두 마디 남겨요" aria-label="한두 마디" value={note} onChange={(e) => act.setNote(e.target.value)} />
            <div className="plan-add__btns">
              <Button variant="primary" icon="check" busy={busy} onClick={() => void act.finish()} data-finish>
                끝내기
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export function ReviewScreen({ level, date, onError = () => {}, api = reviewApi }: { level: ReviewLevel; date?: string; onError?: (e: unknown) => void; api?: ReviewApi }) {
  const [review, setReview] = useState<Review | null>(null);
  const [shrink, setShrink] = useState<ShrinkMap>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const err = useRef(onError);
  err.current = onError;
  const state = useRef({ review, shrink, note });
  state.current = { review, shrink, note };

  const act = useMemo(
    () =>
      reviewActions(api, {
        get: () => state.current,
        setReview: (r) => {
          state.current = { ...state.current, review: r };
          setReview(r);
        },
        setShrink: (m) => {
          state.current = { ...state.current, shrink: m };
          setShrink(m);
        },
        setNote: (t) => {
          state.current = { ...state.current, note: t };
          setNote(t);
        },
        setBusy,
        onError: (e) => err.current(e),
      }),
    [api],
  );

  useEffect(() => {
    let live = true;
    setReview(null);
    api
      .open(level, date)
      .then((r) => {
        if (!live) return;
        setReview(r.review);
        setNote(r.review.note);
      })
      .catch((e) => err.current(e));
    return () => {
      live = false;
    };
  }, [api, level, date]);

  return <ReviewBody review={review} shrink={shrink} note={note} busy={busy} act={act} />;
}

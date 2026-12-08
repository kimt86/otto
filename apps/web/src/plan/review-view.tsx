// 돌아보기 화면(#/plan/review/<week|month>/<시작일> — U36b, U32 초안). 자료는 review-api.ts.
// 위에서부터: 한 것 → 못 한 것(목표마다 이어가기·줄이기·내려놓기, 권하는 것에 「권함」) → 다음 목표 제안 → 안 닿은 주·달 짚기
//   → (월만) 보관 권함 프로젝트 → 알게 된 것(저장 단추) → 한두 마디 + 끝내기.
// G3-1: 중간 보기(review.early — 기간 마지막 날 전)면 고르기·알게 된 것·끝내기 단추 없이 「N일 남았어요」 한 줄,
//   안 끝낸 바로 앞 주·달(pending)이 있으면 「지난 주(달) 돌아보기 마무리하기」 링크, 보관 권함 줄마다 「보관」 단추(O-19).
// 몸(ReviewBody)은 상태 없는 부품 — 시험은 정적 그림 + reviewActions 로 본다(NOTES 함정 U37b).
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, LinkButton } from "../ui/button.tsx";
import { PLAN_HASH, reviewHash } from "./plan-model.ts";
import { reviewApi, type Choice, type MissedGoal, type PendingReview, type Review, type ReviewApi, type ReviewLevel } from "./review-api.ts";
import "./review.css";

export const CHOICE_TEXT: Record<Choice, string> = { carry: "이어가기", shrink: "줄이기", drop: "내려놓기" };
const LEVEL_WORD: Record<ReviewLevel, string> = { week: "주", month: "달" };
const LAST_DAY: Record<ReviewLevel, string> = { week: "일요일", month: "말일" };
const TOPIC_WORD: Record<ReviewLevel, string> = { week: "주는", month: "달은" };

/** 중간 보기인가 — 응답 맨 위 칸 먼저, 없으면 초안 칸 */
export const isEarly = (r: Review): boolean => r.status !== "done" && (r.early ?? r.draft.early ?? false);
/** 보관한 프로젝트 id(누른 뒤 「보관했어요」) */
export type ArchivedMap = Record<string, true>;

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
  /** 보관 권함 줄의 「보관」 — 프로젝트 보관 API 한 번 */
  archive(projectId: string): Promise<void>;
}

export function reviewActions(
  api: Pick<ReviewApi, "decide" | "saveLearning" | "finish" | "archiveProject">,
  o: {
    get: () => { review: Review | null; shrink: ShrinkMap; note: string; archived?: ArchivedMap };
    setReview: (r: Review) => void;
    setArchived?: (m: ArchivedMap) => void;
    setShrink: (m: ShrinkMap) => void;
    setNote: (t: string) => void;
    setBusy: (b: boolean) => void;
    onError: (e: unknown) => void;
  },
): ReviewActions {
  const run = async (f: (r: Review) => Promise<{ review: Review }>) => {
    const r = o.get().review;
    if (!r || r.status === "done" || isEarly(r)) return;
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
    // 보관은 돌아보기 상태(중간 보기·끝냄)와 상관없이 — 프로젝트 일
    archive: async (projectId) => {
      const s = o.get();
      if (!s.review || s.archived?.[projectId]) return;
      o.setBusy(true);
      try {
        await api.archiveProject(projectId);
        o.setArchived?.({ ...(o.get().archived ?? {}), [projectId]: true });
      } catch (e) {
        o.onError(e);
      } finally {
        o.setBusy(false);
      }
    },
  };
}

// ── 몸 ─────────────────────────────

function MissedRow({ g, shrink, done, early, busy, act }: { g: MissedGoal; shrink: ShrinkMap; done: boolean; early: boolean; busy: boolean; act: ReviewActions }) {
  const open = g.id in shrink && !g.decided && !early;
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
      ) : early ? null : (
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
  /** 안 끝낸 바로 앞 주·달(G3-1) */
  pending?: PendingReview[];
  /** 이 화면에서 보관한 프로젝트 */
  archived?: ArchivedMap;
}

function PendingLinks({ pending }: { pending: PendingReview[] }) {
  if (!pending.length) return null;
  return (
    <div className="rv-pending" data-sec="pending">
      {pending.map((p) => (
        <LinkButton key={`${p.level}:${p.periodStart}`} size="sm" variant="secondary" href={reviewHash(p.level, p.periodStart) ?? PLAN_HASH} data-pending={`${p.level}/${p.periodStart}`}>
          지난 {LEVEL_WORD[p.level]} 돌아보기 마무리하기
        </LinkButton>
      ))}
    </div>
  );
}

export function ReviewBody({ review, shrink, note, busy = false, act, pending = [], archived = {} }: ReviewBodyProps) {
  if (!review) return <p className="plan-muted plan-pad">돌아보기를 불러오는 중…</p>;
  const d = review.draft;
  const done = review.status === "done";
  const early = isEarly(review);
  const daysLeft = review.daysLeft ?? d.daysLeft ?? 0;
  const word = LEVEL_WORD[review.level];
  return (
    <div className="plan rv" aria-label="돌아보기" data-review={review.level} data-status={review.status}>
      <h2 className="plan-title">{review.title}</h2>
      <p className="plan-small">
        {review.periodStart}~{review.periodEnd}
      </p>
      {early && (
        <p className="plan-otto" data-early>
          <span className="plan-otto__who">OTTO</span> 이번 {TOPIC_WORD[review.level]} {daysLeft}일 남았어요 — 끝나는 날({LAST_DAY[review.level]}) 저녁에 마무리해요.
        </p>
      )}
      <PendingLinks pending={pending} />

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
        <h3 className="plan-sub">{early ? "아직 못 이룬 것" : "못 한 것"}</h3>
        {d.missed.length === 0 ? (
          <p className="plan-muted">못 이룬 목표가 없어요.</p>
        ) : (
          <ul className="rv-list">
            {d.missed.map((g) => (
              <MissedRow key={g.id} g={g} shrink={shrink} done={done} early={early} busy={busy} act={act} />
            ))}
          </ul>
        )}
      </section>

      {!early && d.next.length > 0 && (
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
              <li key={p.projectId} className="rv-archive" data-archive={p.projectId}>
                <span>
                  {p.name} <span className="plan-small">{p.quietDays}일째 조용해요</span>
                </span>
                {archived[p.projectId] ? (
                  <span className="plan-small" data-archived>
                    보관했어요
                  </span>
                ) : (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act.archive(p.projectId)} data-archive-act>
                    보관
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!early && d.learnings.length > 0 && (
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
        ) : early ? null : (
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
  const [pending, setPending] = useState<PendingReview[]>([]);
  const [archived, setArchived] = useState<ArchivedMap>({});
  const err = useRef(onError);
  err.current = onError;
  const state = useRef({ review, shrink, note, archived });
  state.current = { review, shrink, note, archived };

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
        setArchived: (m) => {
          state.current = { ...state.current, archived: m };
          setArchived(m);
        },
        setBusy,
        onError: (e) => err.current(e),
      }),
    [api],
  );

  useEffect(() => {
    let live = true;
    setReview(null);
    setPending([]);
    api
      .open(level, date)
      .then((r) => {
        if (!live) return;
        setReview(r.review);
        setNote(r.review.note);
        setPending(r.pending ?? []);
      })
      .catch((e) => err.current(e));
    return () => {
      live = false;
    };
  }, [api, level, date]);

  return <ReviewBody review={review} shrink={shrink} note={note} busy={busy} act={act} pending={pending} archived={archived} />;
}

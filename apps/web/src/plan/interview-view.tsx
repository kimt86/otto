// 계획 인터뷰 화면(#/plan/interview — U36, core U33, O-03·O-08). OTTO 가 묻고 사용자가 답하면 초안이 생기고, 사용자는 고치기만 해서 확정한다.
//   - 인터뷰가 없으면: 처음부터(인생·올해) · 인생만 · 올해 목표만 중에서 시작. 확정 안 한 인터뷰가 있으면 그것을 이어 간다.
//   - 질문: 영역 고르기(보기 여러 개 + 직접 적기) → 영역마다 모습 → 방향 → 올해 목표 → 세는 법 확인(「맞아요」 또는 바꿀 말).
//   - 초안: 방향·영역(이름·모습)·올해 목표 글을 고치고(빼기 가능) 「확정」 — 고친 칸만 draft PATCH 뒤 confirm. 확정 전에는 아무것도 저장되지 않는다.
// 몸(InterviewBody)은 상태 없는 부품 — 시험은 정적 그림 + interviewActions.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button, LinkButton } from "../ui/button.tsx";
import { planApi, type DraftPatch, type InterviewDraft, type InterviewQuestion, type InterviewScope, type InterviewView, type Measure, type PlanApi } from "./plan-api.ts";
import { PLAN_HASH } from "./plan-model.ts";

export interface AnswerState {
  text: string;
  /** 영역 고르기에서 고른 보기 */
  picked: string[];
}
export const EMPTY_ANSWER: AnswerState = { text: "", picked: [] };

export interface DraftEdit {
  direction: string;
  areas: { name: string; vision: string }[];
  yearGoals: { text: string; measure: Measure; explain: string; overCap: boolean }[];
}

export const editFromDraft = (d: InterviewDraft): DraftEdit => ({
  direction: d.direction,
  areas: d.areas.map((a) => ({ ...a })),
  yearGoals: d.yearGoals.map((g) => ({ ...g })),
});

/** 질문에 보낼 답(빈 답이면 null): 영역은 배열, 세는 법은 글이 없으면 true(「맞아요」), 나머지는 글 */
export function answerValue(q: InterviewQuestion, a: AnswerState, yes = false): unknown {
  if (q.step === "measures") return yes ? true : a.text.trim() || null;
  if (q.step === "areas") {
    const typed = a.text
      .split(/[,，、/\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const all = [...a.picked, ...typed.filter((t) => !a.picked.includes(t))];
    return all.length ? all : null;
  }
  return a.text.trim() || null;
}

export function togglePick(a: AnswerState, choice: string): AnswerState {
  return { ...a, picked: a.picked.includes(choice) ? a.picked.filter((c) => c !== choice) : [...a.picked, choice] };
}

/** 초안 고친 칸만 PATCH 로(범위 밖 칸은 보내지 않는다 — core 가 400). 고친 것이 없으면 null */
export function draftPatch(d: InterviewDraft, e: DraftEdit): DraftPatch | null {
  const p: DraftPatch = {};
  const lifeOk = d.scope !== "year";
  const goalsOk = d.scope !== "life";
  if (lifeOk && e.direction.trim() !== d.direction) p.direction = e.direction.trim();
  const areas = e.areas.map((a) => ({ name: a.name.trim(), vision: a.vision.trim() })).filter((a) => a.name);
  if (lifeOk && JSON.stringify(areas) !== JSON.stringify(d.areas)) p.areas = areas;
  const goals = e.yearGoals.map((g) => ({ ...g, text: g.text.trim() })).filter((g) => g.text);
  const same = goals.length === d.yearGoals.length && goals.every((g, i) => g.text === d.yearGoals[i]!.text);
  // 같은 문장은 세는 법을 그대로, 바뀐 문장은 세는 법을 빼서 core 가 다시 초안
  if (goalsOk && !same) p.yearGoals = goals.map((g) => (d.yearGoals.some((o) => o.text === g.text) ? { text: g.text, measure: g.measure } : { text: g.text }));
  return Object.keys(p).length ? p : null;
}

// ── 단추 일 ─────────────────────────────

export interface InterviewActions {
  start(scope: InterviewScope): Promise<void>;
  setAnswer(a: AnswerState): void;
  /** 지금 질문에 답 보내기. yes 는 세는 법 「맞아요」 */
  answer(yes?: boolean): Promise<void>;
  setEdit(e: DraftEdit): void;
  /** 고친 칸 PATCH → confirm */
  confirm(): Promise<void>;
}

export function interviewActions(
  api: Pick<PlanApi, "interviewStart" | "interviewAnswer" | "interviewEditDraft" | "interviewConfirm">,
  o: {
    get: () => { view: InterviewView | null; answer: AnswerState; edit: DraftEdit | null };
    setView: (v: InterviewView) => void;
    setAnswer: (a: AnswerState) => void;
    setEdit: (e: DraftEdit | null) => void;
    setBusy: (b: boolean) => void;
    onError: (e: unknown) => void;
  },
): InterviewActions {
  const show = (v: InterviewView) => {
    o.setView(v);
    o.setAnswer(EMPTY_ANSWER);
    o.setEdit(v.draft && v.step === "draft" ? editFromDraft(v.draft) : null);
  };
  const busy = async (f: () => Promise<void>) => {
    o.setBusy(true);
    try {
      await f();
    } catch (e) {
      o.onError(e);
    } finally {
      o.setBusy(false);
    }
  };
  return {
    start: (scope) =>
      busy(async () => {
        const r = await api.interviewStart({ scope });
        show(r.interview);
      }),
    setAnswer: o.setAnswer,
    answer: (yes = false) =>
      busy(async () => {
        const { view, answer } = o.get();
        const q = view?.question;
        if (!view || !q) return;
        const value = answerValue(q, answer, yes);
        if (value === null) return;
        const r = await api.interviewAnswer(view.threadId, value, q.id);
        show(r.interview);
      }),
    setEdit: (e) => o.setEdit(e),
    confirm: () =>
      busy(async () => {
        const { view, edit } = o.get();
        if (!view?.draft || view.step !== "draft") return;
        const patch = edit ? draftPatch(view.draft, edit) : null;
        if (patch) await api.interviewEditDraft(view.threadId, patch);
        const r = await api.interviewConfirm(view.threadId);
        show(r.interview);
      }),
  };
}

// ── 그림 ─────────────────────────────

const SCOPES: { scope: InterviewScope; label: string; note: string }[] = [
  { scope: "all", label: "처음부터", note: "인생 영역·방향과 올해 목표" },
  { scope: "life", label: "인생만", note: "영역·모습·방향" },
  { scope: "year", label: "올해 목표만", note: "올해 목표와 세는 법" },
];

function Question({ q, answer, busy, act }: { q: InterviewQuestion; answer: AnswerState; busy: boolean; act: InterviewActions }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.answer();
  };
  return (
    <form className="iv-q" data-question={q.id} data-step={q.step} onSubmit={submit}>
      <p className="plan-otto iv-q__text">
        <span className="plan-otto__who">OTTO</span> {q.text}
      </p>
      {q.step === "areas" && q.choices && (
        <div className="iv-q__choices">
          {q.choices.map((c) => (
            <button key={c} type="button" className={`plan-chip${answer.picked.includes(c) ? " plan-chip--on" : ""}`} aria-pressed={answer.picked.includes(c)} data-choice={c} onClick={() => act.setAnswer(togglePick(answer, c))}>
              {c}
            </button>
          ))}
        </div>
      )}
      {q.step === "measures" && q.goals && (
        <ul className="iv-q__goals">
          {q.goals.map((g) => (
            <li key={g.text}>
              <span className="iv-q__goal">{g.text}</span>
              <span className="plan-small">{g.explain}</span>
            </li>
          ))}
        </ul>
      )}
      <textarea
        className="plan-input iv-q__answer"
        rows={q.step === "goals" ? 5 : q.step === "areas" ? 1 : 3}
        value={answer.text}
        placeholder={q.step === "areas" ? "직접 적기(쉼표로 나눔)" : q.step === "measures" ? "바꿀 것이 있으면 적어 주세요" : q.step === "goals" ? "한 줄에 하나씩" : ""}
        aria-label="답"
        onChange={(e) => act.setAnswer({ ...answer, text: e.target.value })}
      />
      <div className="plan-add__btns">
        {q.step === "measures" && (
          <Button size="sm" variant="primary" icon="check" busy={busy} onClick={() => void act.answer(true)} data-yes>
            맞아요
          </Button>
        )}
        <Button size="sm" variant={q.step === "measures" ? "secondary" : "primary"} type="submit" busy={busy} data-send>
          {q.step === "measures" ? "바꿔 주세요" : "보내기"}
        </Button>
      </div>
    </form>
  );
}

function DraftForm({ view, edit, busy, act }: { view: InterviewView; edit: DraftEdit; busy: boolean; act: InterviewActions }) {
  const d = view.draft!;
  const lifeEditable = d.scope !== "year";
  const set = (patch: Partial<DraftEdit>) => act.setEdit({ ...edit, ...patch });
  const overCount = d.cap.count;
  return (
    <div className="iv-draft" data-draft>
      <p className="plan-otto">
        <span className="plan-otto__who">OTTO</span> 이렇게 정리했어요. 고칠 곳을 고치고 확정해 주세요.
      </p>
      <section className="iv-draft__sec" data-draft-life>
        <h3 className="plan-sub">방향</h3>
        {lifeEditable ? (
          <textarea className="plan-input" rows={2} value={edit.direction} aria-label="방향 문장" data-edit="direction" onChange={(e) => set({ direction: e.target.value })} />
        ) : (
          <p className="plan-life__dir">{d.direction || "아직 없음"}</p>
        )}
        <h3 className="plan-sub">영역</h3>
        <ul className="iv-draft__areas">
          {edit.areas.map((a, i) => (
            <li key={i} className="iv-draft__area" data-edit-area={i}>
              {lifeEditable ? (
                <>
                  <input className="plan-input iv-draft__name" value={a.name} aria-label="영역 이름" onChange={(e) => set({ areas: edit.areas.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                  <input className="plan-input" value={a.vision} aria-label={`${a.name} 모습`} onChange={(e) => set({ areas: edit.areas.map((x, j) => (j === i ? { ...x, vision: e.target.value } : x)) })} />
                  <Button size="sm" variant="ghost" icon="x" title="영역 빼기" onClick={() => set({ areas: edit.areas.filter((_, j) => j !== i) })} />
                </>
              ) : (
                <>
                  <span className="plan-life__name">{a.name}</span>
                  <span className="plan-life__vision">{a.vision}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
      {d.scope !== "life" && (
        <section className="iv-draft__sec" data-draft-goals>
          <h3 className="plan-sub">{d.year}년 목표</h3>
          <ul className="iv-draft__goals">
            {edit.yearGoals.map((g, i) => (
              <li key={i} className="iv-draft__goal" data-edit-goal={i}>
                <input className="plan-input" value={g.text} aria-label="목표 문장" onChange={(e) => set({ yearGoals: edit.yearGoals.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                <span className="plan-small">{g.text === d.yearGoals[i]?.text ? g.explain : "확정할 때 세는 법을 다시 잡아요"}</span>
                {g.overCap && <span className="plan-small plan-warn">권장 상한 넘음</span>}
                <Button size="sm" variant="ghost" icon="x" title="목표 빼기" onClick={() => set({ yearGoals: edit.yearGoals.filter((_, j) => j !== i) })} />
              </li>
            ))}
          </ul>
          {d.overCap && (
            <p className="plan-otto plan-otto--warn" data-cap>
              <span className="plan-otto__who">OTTO</span> 올해 목표가 {overCount}개예요. 하나 내려놓을까요?
            </p>
          )}
        </section>
      )}
      <div className="plan-add__btns">
        <Button variant="primary" icon="check" busy={busy} onClick={() => void act.confirm()} data-confirm>
          확정
        </Button>
      </div>
    </div>
  );
}

export interface InterviewBodyProps {
  view: InterviewView | null;
  answer: AnswerState;
  edit: DraftEdit | null;
  busy?: boolean;
  act: InterviewActions;
}

export function InterviewBody({ view, answer, edit, busy = false, act }: InterviewBodyProps) {
  return (
    <div className="plan iv">
      <h2 className="plan-title">계획 인터뷰</h2>
      {!view && (
        <div className="iv-start" data-start>
          <p className="plan-otto">
            <span className="plan-otto__who">OTTO</span> 몇 가지 물을게요. 답을 바탕으로 초안을 만들고, 고친 뒤 확정하면 계획에 놓여요.
          </p>
          {SCOPES.map((s) => (
            <Button key={s.scope} variant={s.scope === "all" ? "primary" : "secondary"} busy={busy} onClick={() => void act.start(s.scope)} data-scope={s.scope}>
              {s.label} <span className="plan-small">{s.note}</span>
            </Button>
          ))}
        </div>
      )}
      {view && view.step !== "draft" && view.step !== "confirmed" && view.question && (
        <>
          <p className="plan-small" data-progress>
            {view.progress.done + 1}번째 질문
          </p>
          <Question q={view.question} answer={answer} busy={busy} act={act} />
        </>
      )}
      {view && view.step === "draft" && view.draft && edit && <DraftForm view={view} edit={edit} busy={busy} act={act} />}
      {view && view.step === "confirmed" && (
        <div className="iv-done" data-confirmed>
          <p className="plan-otto">
            <span className="plan-otto__who">OTTO</span> 확정했어요. 계획 탭에 놓였어요.
          </p>
          <LinkButton variant="primary" href={PLAN_HASH}>
            계획 보기
          </LinkButton>
        </div>
      )}
    </div>
  );
}

export function InterviewScreen({ onError = () => {}, api = planApi }: { onError?: (e: unknown) => void; api?: PlanApi }) {
  const [view, setView] = useState<InterviewView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [answer, setAnswer] = useState<AnswerState>(EMPTY_ANSWER);
  const [edit, setEdit] = useState<DraftEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const err = useRef(onError);
  err.current = onError;
  const state = useRef({ view, answer, edit });
  state.current = { view, answer, edit };

  const act = useMemo(
    () =>
      interviewActions(api, {
        get: () => state.current,
        setView: (v) => {
          state.current = { ...state.current, view: v };
          setView(v);
        },
        setAnswer: (a) => {
          state.current = { ...state.current, answer: a };
          setAnswer(a);
        },
        setEdit: (e) => {
          state.current = { ...state.current, edit: e };
          setEdit(e);
        },
        setBusy,
        onError: (e) => err.current(e),
      }),
    [api],
  );

  const load = useCallback(async () => {
    try {
      const r = await api.interviewLatest();
      if (r.interview) {
        setView(r.interview);
        if (r.interview.step === "draft" && r.interview.draft) setEdit(editFromDraft(r.interview.draft));
      }
    } catch (e) {
      err.current(e);
    } finally {
      setLoaded(true);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!loaded) return <p className="plan-muted plan-pad">인터뷰를 불러오는 중…</p>;
  return <InterviewBody view={view} answer={answer} edit={edit} busy={busy} act={act} />;
}

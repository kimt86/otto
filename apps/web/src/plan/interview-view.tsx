// 계획 인터뷰 — 전체 화면 지면(#/plan/interview, docs/design.md §5.2, O-03·O-08).
// 질문 하나가 display 로 화면 가운데, 위에 「3 / 8」, 답은 맨 아래 OTTO 줄(점 · 명조 입력 · ↑). 말풍선·카드 없음.
//   - 인터뷰가 없으면: 「처음부터」(주 단추) · 인생만 · 올해 목표만. 확정 안 한 인터뷰가 있으면 그것을 이어 간다.
//   - 질문: 영역 고르기(낱말을 눌러 고름 + 직접 적기) → 영역마다 모습 → 방향 → 올해 목표 → 세는 법 확인(「맞아요」 또는 바꿀 말).
//   - 초안: 방향·영역·올해 목표가 고칠 수 있는 글로 놓이고 「확정」 — 고친 칸만 draft PATCH 뒤 confirm. 확정 전에는 아무것도 저장되지 않는다.
// 몸(InterviewBody)은 상태 없는 부품 — 시험은 정적 그림 + interviewActions.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button, Field, Icon, Lead, OttoDot, WordLinks } from "../design/index.ts";
import { planApi, type DraftPatch, type InterviewDraft, type InterviewQuestion, type InterviewScope, type InterviewView, type Measure, type PlanApi } from "./plan-api.ts";
import { PLAN_HASH } from "./plan-model.ts";
import { capSentence } from "./altitude.ts";
import { FullPage } from "./review-view.tsx";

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

/** 위의 「3 / 8」: 지금 질문 번호 / 전체 */
export const stepText = (v: InterviewView): string => `${Math.min(v.progress.done + 1, Math.max(v.progress.total, 1))} / ${Math.max(v.progress.total, 1)}`;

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

/** 맨 아래 답 줄 — OTTO 줄과 같은 꼴(점 · 명조 입력 · 인주 ↑) */
function AnswerLine({ q, answer, busy, act }: { q: InterviewQuestion; answer: AnswerState; busy: boolean; act: InterviewActions }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.answer();
  };
  const ready = answerValue(q, answer) !== null;
  return (
    <form className="plan-answer" onSubmit={submit} data-answer>
      <span className="plan-answer__dot">
        <OttoDot state={busy ? "thinking" : answer.text ? "typing" : "idle"} size={12} label="" />
      </span>
      <textarea
        className="plan-answer__input t-lead"
        rows={1}
        value={answer.text}
        aria-label={q.step === "measures" ? "바꿀 말" : "답"}
        placeholder={q.step === "areas" ? "직접 적기" : q.step === "measures" ? "바꿀 말" : "답하기"}
        onChange={(e) => act.setAnswer({ ...answer, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void act.answer();
          }
        }}
      />
      <button type="submit" className="plan-answer__send" disabled={busy || !ready} aria-label="보내기" data-send>
        <Icon name="send" size={18} />
      </button>
    </form>
  );
}

function Question({ q, answer, busy, act }: { q: InterviewQuestion; answer: AnswerState; busy: boolean; act: InterviewActions }) {
  return (
    <div className="plan-iv-q" data-question={q.id} data-step={q.step} key={q.id}>
      <p className="t-label plan-iv-q__who">
        <OttoDot size={8} label="" /> OTTO 가 묻는 것
      </p>
      <h1 className="t-display plan-iv-q__text">{q.text}</h1>
      {q.step === "areas" && q.choices && (
        <WordLinks className="plan-iv-q__choices" items={q.choices.map((c) => ({ label: c, current: answer.picked.includes(c), onClick: () => act.setAnswer(togglePick(answer, c)) }))} />
      )}
      {q.step === "measures" && q.goals && (
        <>
          <ul className="plan-iv-q__goals">
            {q.goals.map((g) => (
              <li key={g.text}>
                <p className="t-lead">{g.text}</p>
                <p className="t-caption">{g.explain}</p>
              </li>
            ))}
          </ul>
          <WordLinks items={[{ label: "맞아요", seal: true, disabled: busy, onClick: () => void act.answer(true) }]} />
        </>
      )}
    </div>
  );
}

function DraftForm({ view, edit, busy, act }: { view: InterviewView; edit: DraftEdit; busy: boolean; act: InterviewActions }) {
  const d = view.draft!;
  const lifeEditable = d.scope !== "year";
  const set = (patch: Partial<DraftEdit>) => act.setEdit({ ...edit, ...patch });
  return (
    <div className="plan-iv-draft" data-draft>
      <p className="t-label">초안 · 고칠 곳만 고치세요</p>
      <h1 className="t-display plan-iv-draft__title">이렇게 정리했어요.</h1>
      <section className="plan-iv-draft__sec" data-draft-life>
        {lifeEditable ? (
          <Field label="방향" serif multiline value={edit.direction} onChange={(t) => set({ direction: t })} />
        ) : (
          <>
            <p className="t-label">방향</p>
            <p className="t-lead">{d.direction || "아직 없어요"}</p>
          </>
        )}
        {edit.areas.map((a, i) => (
          <div key={i} className="plan-iv-draft__area" data-edit-area={i}>
            {lifeEditable ? (
              <>
                <Field label="영역" value={a.name} onChange={(t) => set({ areas: edit.areas.map((x, j) => (j === i ? { ...x, name: t } : x)) })} />
                <Field label={`${a.name || "이 영역"}에서 되고 싶은 모습`} serif value={a.vision} onChange={(t) => set({ areas: edit.areas.map((x, j) => (j === i ? { ...x, vision: t } : x)) })} />
                <WordLinks items={[{ label: "이 영역 빼기", onClick: () => set({ areas: edit.areas.filter((_, j) => j !== i) }) }]} />
              </>
            ) : (
              <>
                <p className="t-label">{a.name}</p>
                <p className="t-lead">{a.vision}</p>
              </>
            )}
          </div>
        ))}
      </section>
      {d.scope !== "life" && (
        <section className="plan-iv-draft__sec" data-draft-goals>
          <p className="t-label">{d.year}년 목표</p>
          {edit.yearGoals.map((g, i) => (
            <div key={i} className="plan-iv-draft__goal" data-edit-goal={i}>
              <Field
                label={`목표 ${i + 1}`}
                hideLabel
                serif
                value={g.text}
                onChange={(t) => set({ yearGoals: edit.yearGoals.map((x, j) => (j === i ? { ...x, text: t } : x)) })}
                note={g.text === d.yearGoals[i]?.text ? g.explain : "확정할 때 세는 법을 다시 잡아요"}
              />
              <WordLinks items={[{ label: "빼기", onClick: () => set({ yearGoals: edit.yearGoals.filter((_, j) => j !== i) }) }]} />
            </div>
          ))}
          {d.overCap && (
            <div data-cap>
              <Lead>{[capSentence("올해", d.cap.count), undefined]}</Lead>
            </div>
          )}
        </section>
      )}
      <div className="plan-iv-draft__go" data-confirm>
        <Button busy={busy} onClick={() => void act.confirm()}>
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
  const asking = view && view.step !== "draft" && view.step !== "confirmed" && view.question;
  if (!view)
    return (
      <FullPage label="계획 인터뷰" center>
        <div className="plan-iv-start" data-start>
          <p className="t-label">
            <OttoDot size={8} label="" /> 계획 인터뷰
          </p>
          <h1 className="t-display">10분이면 돼요.</h1>
          <p className="t-lead t-ink-2">몇 가지 물을게요. 답으로 초안을 만들고, 고친 뒤 확정하면 계획에 놓여요.</p>
          <div className="plan-iv-start__go" data-scope="all">
            <Button busy={busy} onClick={() => void act.start("all")}>
              처음부터 — 인생과 올해
            </Button>
          </div>
          <WordLinks items={[{ label: "인생만", onClick: () => void act.start("life") }, { label: "올해 목표만", onClick: () => void act.start("year") }]} />
        </div>
      </FullPage>
    );
  if (asking)
    return (
      <FullPage label="계획 인터뷰" center right={stepText(view)} foot={<AnswerLine q={view.question!} answer={answer} busy={busy} act={act} />}>
        <Question q={view.question!} answer={answer} busy={busy} act={act} />
      </FullPage>
    );
  if (view.step === "draft" && view.draft && edit)
    return (
      <FullPage label="계획 인터뷰" right="초안">
        <DraftForm view={view} edit={edit} busy={busy} act={act} />
      </FullPage>
    );
  return (
    <FullPage label="계획 인터뷰" center>
      <div className="plan-iv-start" data-confirmed>
        <p className="t-label">
          <OttoDot state="done" size={8} label="" /> 확정
        </p>
        <h1 className="t-display">계획에 놓았어요.</h1>
        <p className="t-lead t-ink-2">이번 주 목표는 계획 지면에서 이어서 정해요.</p>
        <div className="plan-iv-start__go">
          <Button onClick={() => (location.hash = PLAN_HASH)}>계획 보기</Button>
        </div>
      </div>
    </FullPage>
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
  if (!loaded) return <FullPage label="계획 인터뷰">{null}</FullPage>;
  return <InterviewBody view={view} answer={answer} edit={edit} busy={busy} act={act} />;
}

// 계획 인터뷰 화면(#/plan/interview — O-26, docs/design.md §5.2 「인터뷰」). 종이 판, 질문 하나씩.
//   - 대화 단: 방금 내 말(보내자마자 보이는 메아리) → OTTO 반영 한 문장 → 질문(display) → 보기(label+설명, AskUserQuestion 꼴)
//     → 조용한 낱말 「잘 모르겠어요 · 나중에」(늘). 답은 맨 아래 OTTO 줄(글 + 받아쓰기 + 보내기). 모델이 생각하는 동안 생각 점.
//   - 실시간 초안: 칸이 채워지는 대로 방향·영역 모습·올해 목표·장애물이 놓인다. 보류한 칸은 빈칸. 넓은 화면은 오른쪽 단, 폰은 「초안」 시트.
//   - 위에 지금 칸 이름 · 몇째/모두, 1부·2부 걸음 점(채움·점선 = 보류·지금 — 누르면 초안에서 그 칸), 1부 동안은 2부 차례 미리 보기.
//     다시 열면 3줄 요약 + 「이어서 · 보류한 칸부터」.
//   - 확정: 글이 기본(누르면 그 자리에서 고치기), 항목 끝 작은 「빼기」, 아래 붙는 확정 줄(「8개 가운데 7개 확정 · 1개 뺌」).
//     정리 문장 밑에는 내 말(quote)을 작게. 올해 목표가 다섯을 넘으면 순서를 골라 위 다섯을 정한다.
// 몸(InterviewBody)은 상태 없는 부품 — 시험은 정적 그림 + interviewActions(React 없이).
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, Field, Icon, Lead, OttoDot, Sheet, WordLinks } from "../design/index.ts";
import { DictateButton } from "../dictate-button.tsx";
import { t, useT } from "../i18n.ts";
import { planApi, type AnswerIntent, type DraftPatch, type InterviewChoice, type InterviewDraft, type InterviewQuestion, type InterviewScope, type InterviewStepDot, type InterviewView, type PlanApi } from "./plan-api.ts";
import { PLAN_HASH } from "./plan-model.ts";
import { capSentence } from "./altitude.ts";
import { FullPage } from "./review-view.tsx";
import "./interview.css";

// ── 상태 ─────────────────────────────

export type ItemMode = "keep" | "edit" | "drop";

/** 확정 화면에서 항목마다 고른 것 */
export interface ConfirmEdit {
  direction: { mode: ItemMode; text: string };
  areas: { name: string; mode: ItemMode; vision: string }[];
  goals: { id: string; mode: ItemMode; text: string; ifText: string; thenText: string }[];
}

export interface IvState {
  view: InterviewView | null;
  /** 글 칸 */
  text: string;
  /** 여럿 고르기(영역)에서 고른 것 */
  picked: string[];
  /** 방금 보낸 내 말(보내자마자 보이고, 답이 와도 남는다) */
  said: string | null;
  busy: boolean;
  /** 다시 연 인터뷰의 3줄 요약을 보이나 */
  recap: boolean;
  /** 폰: 초안 시트 */
  sheet: boolean;
  /** 걸음 점을 눌러 초안에서 볼 칸 */
  focus: string | null;
  edit: ConfirmEdit | null;
}

export const EMPTY_IV: IvState = { view: null, text: "", picked: [], said: null, busy: false, recap: false, sheet: false, focus: null, edit: null };

/** 장애물 칸 「없어」로 닫힌 표시(core NO_OBSTACLE) */
export const NO_OBSTACLE = "장애물 없음"; // i18n-ignore — core 가 쓰는 표시 값(비교만, 화면에는 plan.noObstacle)
export const obstacleLine = (o: { if: string; then: string } | null | undefined): string | null =>
  !o || (!o.if && !o.then) ? null : o.if === NO_OBSTACLE ? t("plan.noObstacle") : o.then ? t("plan.ivObstacleBoth", { when: o.if, then: o.then }) : t("plan.ivObstacleWhen", { when: o.if });

export const editFromDraft = (d: InterviewDraft): ConfirmEdit => ({
  direction: { mode: "keep", text: d.direction },
  areas: d.areas.map((a) => ({ name: a.name, mode: "keep", vision: a.vision })),
  goals: d.yearGoals.map((g) => ({ id: g.id, mode: "keep", text: g.text, ifText: g.obstacle?.if ?? "", thenText: g.obstacle?.then ?? "" })),
});

/** 확정 전 PATCH: 빼기는 빼고, 고치기는 고친 글로, 순서는 고른 차례. 바뀐 것이 없으면 null(범위 밖 칸은 보내지 않는다 — core 가 400) */
export function confirmPatch(d: InterviewDraft, e: ConfirmEdit): DraftPatch | null {
  const p: DraftPatch = {};
  if (d.scope !== "year") {
    const dir = e.direction.mode === "drop" ? "" : e.direction.text.trim();
    if (dir !== d.direction) p.direction = dir;
    const areas = e.areas.filter((a) => a.mode !== "drop" && a.name.trim()).map((a) => ({ name: a.name.trim(), vision: a.vision.trim() }));
    if (JSON.stringify(areas) !== JSON.stringify(d.areas.map((a) => ({ name: a.name, vision: a.vision })))) p.areas = areas;
  }
  if (d.scope !== "life") {
    const kept = e.goals.filter((g) => g.mode !== "drop" && g.text.trim());
    const changed =
      kept.length !== d.yearGoals.length ||
      kept.some((g, i) => {
        const o = d.yearGoals[i]!;
        return g.id !== o.id || g.text.trim() !== o.text || g.ifText.trim() !== (o.obstacle?.if ?? "") || g.thenText.trim() !== (o.obstacle?.then ?? "");
      });
    if (changed)
      p.yearGoals = kept.map((g) => {
        const o = d.yearGoals.find((x) => x.id === g.id);
        const text = g.text.trim();
        const obstacle = g.ifText.trim() || g.thenText.trim() ? { if: g.ifText.trim(), then: g.thenText.trim() } : null;
        // 같은 문장이면 세는 법을 그대로, 바뀐 문장은 세는 법을 빼서 core 가 다시 초안
        return o && o.text === text ? { text, measure: o.measure, obstacle } : { text, obstacle };
      });
  }
  return Object.keys(p).length ? p : null;
}

/** 목표 순서 바꾸기(i 를 한 칸 위로 = -1) */
export function moveGoal(e: ConfirmEdit, i: number, by: -1 | 1): ConfirmEdit {
  const j = i + by;
  if (j < 0 || j >= e.goals.length) return e;
  const goals = [...e.goals];
  [goals[i], goals[j]] = [goals[j]!, goals[i]!];
  return { ...e, goals };
}

/** 말 보내기 몸: send 글·영역 고름 · choice 보기 하나 · dont_know · skip. 보낼 게 없으면 null */
export function payloadFor(q: InterviewQuestion, s: Pick<IvState, "text" | "picked">, how: "send" | "choice" | "dont_know" | "skip", choice?: InterviewChoice): { answer: string | string[]; intent?: AnswerIntent } | null {
  if (how === "dont_know") return { answer: t("plan.dontKnow"), intent: "dont_know" };
  if (how === "skip") return { answer: t("plan.later"), intent: "skip" };
  if (how === "choice" && choice) return { answer: choice.value ?? choice.label, intent: "choice" };
  // O-28: 목표 후보·지난 계획 화면에서 고른 것 없이 적기만 했으면 글 답(모델이 읽는다 — 「주 1회로 줄여 줘」가 목표로 적히지 않게)
  if (q.multi && q.slot !== "areas" && !s.picked.length) {
    const txt = s.text.trim();
    return txt ? { answer: txt } : null;
  }
  if (q.multi) {
    const typed = s.text
      .split(/[,，、/\n]/)
      .map((x) => x.trim())
      .filter(Boolean);
    const all = [...s.picked, ...typed.filter((x) => !s.picked.includes(x))];
    return all.length ? { answer: all, intent: "choice" } : null;
  }
  const txt = s.text.trim();
  return txt ? { answer: txt } : null;
}

export const echoOf = (p: { answer: string | string[] }): string => (Array.isArray(p.answer) ? p.answer.join(", ") : p.answer);

/** 위 이름: 「1부 · 인생」 · 「2부 · 2027년」 · 「확정 전」 */
export function phaseTitle(v: InterviewView): string {
  if (v.step === "draft") return t("plan.beforeConfirm");
  if (v.step === "confirmed") return t("plan.confirmed");
  return v.phase === 1 ? t("plan.part1Life") : t("plan.part2Year", { year: v.year });
}

/** 지금 칸 이름 · 몇째/모두(「방향 · 4/5」). 장애물 칸 이름은 짧게 */
export function nowLine(v: InterviewView): string {
  const i = v.steps.findIndex((d) => d.current);
  const d = v.steps[i];
  if (!d) return `${v.question?.slot === "gate" ? t("plan.part1Wrap") : ""}${v.progress.done}/${v.progress.total}`;
  const name = d.key.startsWith("obstacle:") ? t("plan.obstacle") : d.label;
  return `${name} · ${i + 1}/${v.steps.length}`;
}

/** 2부가 시작되기 전에 보이는 2부 차례 */
export const phase2Preview = (): string => t("plan.phase2Preview");

/** 확정 줄 셈: 모두 · 확정 · 뺌 · 빈칸 */
export function confirmCount(d: InterviewDraft, e: ConfirmEdit): { total: number; kept: number; dropped: number; blank: number } {
  const items: { mode: ItemMode; text: string }[] = [
    ...(d.scope !== "year" ? [{ mode: e.direction.mode, text: e.direction.text }, ...e.areas.map((a) => ({ mode: a.mode, text: a.vision }))] : []),
    ...(d.scope !== "life" ? e.goals.map((g) => ({ mode: g.mode, text: g.text })) : []),
  ];
  const dropped = items.filter((i) => i.mode === "drop").length;
  const blank = items.filter((i) => i.mode !== "drop" && !i.text.trim()).length;
  return { total: items.length, kept: items.length - dropped - blank, dropped, blank };
}

export const countLine = (c: ReturnType<typeof confirmCount>): string =>
  [t("plan.countKept", { total: c.total, kept: c.kept }), ...(c.dropped ? [t("plan.countDropped", { count: c.dropped })] : []), ...(c.blank ? [t("plan.countBlank", { count: c.blank })] : [])].join(" · ");

export function dotsByPhase(v: InterviewView): { phase: 1 | 2; title: string; dots: InterviewStepDot[] }[] {
  const out: { phase: 1 | 2; title: string; dots: InterviewStepDot[] }[] = [];
  const p1 = v.steps.filter((s) => s.phase === 1);
  const p2 = v.steps.filter((s) => s.phase === 2);
  if (p1.length) out.push({ phase: 1, title: t("plan.part1Dots"), dots: p1 });
  if (p2.length) out.push({ phase: 2, title: t("plan.part2Dots", { year: v.year }), dots: p2 });
  return out;
}

// ── 단추 일 ─────────────────────────────

/** 초안 단이 따로 없는 폭(interview.css 1000px 와 같은 값) */
const narrow = (): boolean => typeof window !== "undefined" && !!window.matchMedia?.("(max-width: 999px)").matches;

export interface InterviewActions {
  start(scope: InterviewScope): Promise<void>;
  setText(t: string): void;
  toggle(label: string): void;
  /** 글·영역 보내기 / 보기 고르기 / 잘 모르겠어요 / 나중에 */
  say(how: "send" | "choice" | "dont_know" | "skip", choice?: InterviewChoice): Promise<void>;
  resume(from: "held" | "here"): Promise<void>;
  closeRecap(): void;
  openSheet(open: boolean): void;
  /** 걸음 점: 초안에서 그 칸(폰은 시트를 연다) */
  focusSlot(key: string): void;
  /** 메아리 「고치기」: 방금 보낸 말을 글 칸에 다시 */
  editSaid(): void;
  setEdit(e: ConfirmEdit): void;
  confirm(): Promise<void>;
}

export function interviewActions(
  api: Pick<PlanApi, "interviewStart" | "interviewAnswer" | "interviewResume" | "interviewEditDraft" | "interviewConfirm">,
  o: { get: () => IvState; set: (patch: Partial<IvState>) => void; onError: (e: unknown) => void },
): InterviewActions {
  const show = (v: InterviewView, extra: Partial<IvState> = {}) =>
    o.set({ view: v, text: "", picked: v.question?.preset ?? [], edit: v.step === "draft" ? editFromDraft(v.draft) : null, busy: false, ...extra });
  const run = async (f: () => Promise<void>, undo: Partial<IvState> = {}) => {
    if (o.get().busy) return;
    o.set({ busy: true });
    try {
      await f();
    } catch (e) {
      o.set({ busy: false, ...undo });
      o.onError(e);
    }
  };
  return {
    start: (scope) => run(async () => show((await api.interviewStart({ scope })).interview, { said: null })),
    setText: (t) => o.set({ text: t }),
    toggle: (label) => {
      const p = o.get().picked;
      o.set({ picked: p.includes(label) ? p.filter((x) => x !== label) : [...p, label] });
    },
    say: (how, choice) => {
      const s = o.get();
      const q = s.view?.question;
      if (!s.view || !q || s.busy) return Promise.resolve();
      const p = payloadFor(q, s, how, choice);
      if (!p) return Promise.resolve();
      const before = { text: s.text, picked: s.picked, said: s.said };
      // 보내자마자 내 말을 보인다(메아리) — 실패하면 되돌린다
      o.set({ said: echoOf(p), text: "", recap: false });
      return run(async () => show((await api.interviewAnswer(s.view!.threadId, p.answer, q.id, p.intent)).interview), before);
    },
    resume: (from) =>
      run(async () => {
        const v = o.get().view;
        if (!v) return;
        show((await api.interviewResume(v.threadId, from)).interview, { recap: false, said: null });
      }),
    closeRecap: () => o.set({ recap: false }),
    openSheet: (open) => o.set({ sheet: open }),
    focusSlot: (key) => o.set({ focus: key, sheet: narrow() }),
    editSaid: () => {
      const said = o.get().said;
      if (said) o.set({ text: said });
    },
    setEdit: (e) => o.set({ edit: e }),
    confirm: () =>
      run(async () => {
        const { view, edit } = o.get();
        if (view?.step !== "draft") return o.set({ busy: false });
        const patch = edit ? confirmPatch(view.draft, edit) : null;
        if (patch) await api.interviewEditDraft(view.threadId, patch);
        show((await api.interviewConfirm(view.threadId)).interview);
      }),
  };
}

// ── 그림: 조각 ─────────────────────────────

function Dots({ v, act }: { v: InterviewView; act: InterviewActions }) {
  const t = useT();
  const groups = dotsByPhase(v);
  const anyHeld = v.steps.some((d) => d.status === "held");
  return (
    <div className="plan-iv-dots" data-dots>
      <p className="t-ui plan-iv-dots__now" data-dots-now>
        <span>{nowLine(v)}</span>
        {anyHeld && (
          <span className="t-caption plan-iv-dots__legend" data-legend title={t("plan.dotsHint")}>
            <i className="plan-iv-dot plan-iv-dot--held" aria-hidden="true" /> {t("plan.heldLegend")}
          </span>
        )}
      </p>
      <div className="plan-iv-dots__groups">
        {groups.map((g) => (
          <div key={g.phase} className={`plan-iv-dots__phase${g.phase === v.phase ? " plan-iv-dots__phase--on" : ""}`}>
            <span className="t-caption plan-iv-dots__title">{g.title}</span>
            <ol className="plan-iv-dots__row" aria-label={g.title}>
              {g.dots.map((d) => (
                <li key={d.key}>
                  <button
                    type="button"
                    className={`plan-iv-dot plan-iv-dot--${d.status}${d.current ? " plan-iv-dot--now" : ""}`}
                    title={d.label}
                    aria-label={`${d.label} — ${d.current ? t("plan.dotNow") : d.status === "set" ? t("plan.dotSet") : d.status === "held" ? t("plan.held") : t("plan.dotLeft")}`}
                    onClick={() => act.focusSlot(d.key)}
                  />
                </li>
              ))}
            </ol>
            {g.phase === 2 && v.phase === 1 && <span className="t-caption plan-iv-dots__preview">{phase2Preview()}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 정리 문장 밑 내 말(정리와 같으면 안 보임) */
const Quote = ({ quote, text }: { quote: string; text: string }) =>
  quote && quote.trim() !== text.trim() ? <span className="t-caption plan-iv-quote" data-quote>{t("plan.myWords", { quote })}</span> : null;

const Blank = ({ held }: { held: boolean }) => <span className={`plan-iv-blank${held ? " plan-iv-blank--held" : ""}`}>{held ? t("plan.held") : "　"}</span>;

/** 실시간 초안. focus 칸은 표시하고 그 자리로 굴린다 */
export function DraftPanel({ v, focus = null }: { v: InterviewView; focus?: string | null }) {
  const t = useT();
  const d = v.draft;
  const cur = v.question?.slot;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    box.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focus]);
  const cls = (key: string) => [cur === key ? "plan-iv-panel--now" : "", focus === key ? "plan-iv-panel--focus" : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="plan-iv-panel" data-draft-panel ref={box}>
      <p className="t-label plan-iv-panel__eyebrow">{t("plan.draftEyebrow")}</p>
      {d.scope !== "year" && (
        <section className="plan-iv-panel__sec">
          <h2 className="t-label">{t("plan.direction")}</h2>
          <div className={cls("direction")} data-key="direction" data-status={d.directionStatus}>
            <p className="t-lead plan-iv-panel__direction">{d.direction || <Blank held={d.directionStatus === "held"} />}</p>
            <Quote quote={d.directionQuote} text={d.direction} />
          </div>
          {d.areas.length > 0 && <h2 className="t-label">{t("plan.areasAndVisions")}</h2>}
          <ul className="plan-iv-panel__areas">
            {d.areas.map((a) => (
              <li key={a.name} data-status={a.status} data-key={`vision:${a.name}`} className={cls(`vision:${a.name}`)}>
                <span className="t-ui plan-iv-panel__area">{a.name}</span>
                <span className="plan-iv-panel__vision">
                  <span className="t-body">{a.vision || <Blank held={a.status === "held"} />}</span>
                  <Quote quote={a.quote} text={a.vision} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {d.scope !== "life" && (
        <section className="plan-iv-panel__sec" data-key="goals">
          <h2 className="t-label">{t("plan.yearGoals", { year: d.year })}</h2>
          {d.yearGoals.length === 0 ? (
            <p className="t-body t-ink-3">{v.draft.held.some((h) => h.key === "goals") ? <Blank held /> : t("plan.noneYet")}</p>
          ) : (
            <ol className="plan-iv-panel__goals">
              {d.yearGoals.map((g) => (
                <li key={g.id} data-over={g.overCap || undefined} data-key={`obstacle:${g.id}`} className={cls(`obstacle:${g.id}`)}>
                  <p className="t-body plan-iv-panel__goal">{g.text}</p>
                  <Quote quote={g.quote} text={g.text} />
                  <p className="t-caption">{g.explain}</p>
                  {obstacleLine(g.obstacle) && <p className="t-caption plan-iv-panel__if">{obstacleLine(g.obstacle)}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}

function Recap({ v, act }: { v: InterviewView; act: InterviewActions }) {
  const t = useT();
  return (
    <aside className="plan-iv-recap" data-recap>
      <p className="t-label">{t("plan.soFar")}</p>
      <ul>
        {v.recap.map((l) => (
          <li key={l} className="t-body">
            {l}
          </li>
        ))}
      </ul>
      <WordLinks items={[{ label: t("plan.continue"), seal: true, onClick: () => (v.paused ? void act.resume("here") : act.closeRecap()) }, ...(v.draft.held.length ? [{ label: t("plan.heldFirst"), onClick: () => void act.resume("held") }] : [])]} />
    </aside>
  );
}

function Choices({ q, s, act }: { q: InterviewQuestion; s: IvState; act: InterviewActions }) {
  if (!q.choices.length) return null;
  return (
    <ul className={`plan-iv-choices${q.multi ? " plan-iv-choices--multi" : ""}`} data-choices>
      {q.choices.map((c) => {
        const on = q.multi && s.picked.includes(c.label);
        return (
          <li key={c.label}>
            <button
              type="button"
              className={`plan-iv-choice${on ? " plan-iv-choice--on" : ""}`}
              aria-pressed={q.multi ? on : undefined}
              disabled={s.busy}
              onClick={() => (q.multi ? act.toggle(c.label) : void act.say("choice", c))}
            >
              <span className="t-ui plan-iv-choice__label">{c.label}</span>
              {c.description && <span className="t-caption plan-iv-choice__desc">{c.description}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Turn({ v, s, act }: { v: InterviewView; s: IvState; act: InterviewActions }) {
  const t = useT();
  const q = v.question!;
  return (
    <section className="plan-iv-turn" data-question={q.id} data-slot={q.slot} data-mode={q.mode} aria-live="polite">
      {s.said && (
        <p className="t-body plan-iv-turn__said" data-said>
          <span>{s.said}</span>
          {!s.busy && (
            <button type="button" className="t-caption plan-iv-turn__fix" onClick={() => act.editSaid()} data-fix-said>
              {t("plan.edit")}
            </button>
          )}
        </p>
      )}
      {s.busy ? (
        <p className="t-ui plan-iv-turn__thinking" data-thinking>
          <span className="plan-iv-thinking-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {t("plan.organizing")}
        </p>
      ) : (
        <div className="plan-iv-turn__ask" key={q.id}>
          {q.summary && (
            <ul className="plan-iv-summary" data-summary title={t("plan.moreInDraft")}>
              {q.summary.map((l) => (
                <li key={l} className="t-body">
                  {l}
                </li>
              ))}
            </ul>
          )}
          {q.lead && (
            <p className="t-lead plan-iv-turn__lead" data-lead>
              <OttoDot size={8} label="" /> {q.lead}
            </p>
          )}
          <h1 className="t-display plan-iv-turn__q">{q.text}</h1>
          {q.source && (
            <p className="t-caption plan-iv-turn__source" data-source>
              {q.source}
            </p>
          )}
          {q.proposal && (
            <figure className="plan-iv-proposal" data-proposal>
              <blockquote className="t-lead plan-iv-proposal__text">{q.proposal}</blockquote>
              <figcaption className="t-caption plan-iv-proposal__foot">
                <span>{t("plan.proposalFoot")}</span>
                {!s.busy && (
                  <button type="button" className="t-caption plan-iv-proposal__edit" onClick={() => act.setText(q.proposal!)} data-edit-proposal>
                    {t("plan.rewrite")}
                  </button>
                )}
              </figcaption>
            </figure>
          )}
          {q.goals && (
            <ol className="plan-iv-measures" data-measures>
              {q.goals.map((g) => (
                <li key={g.id}>
                  <p className="t-lead">{g.text}</p>
                  <p className="t-caption">{g.explain}</p>
                </li>
              ))}
            </ol>
          )}
          <Choices q={q} s={s} act={act} />
          {q.slot !== "gate" && q.slot !== "recap" && (
            <p className="plan-iv-quiet" data-quiet>
              {q.mode !== "confirm" && (
                <>
                  <button type="button" className="t-ui" disabled={s.busy} onClick={() => void act.say("dont_know")}>
                    {t("plan.dontKnow")}
                  </button>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <button type="button" className="t-ui" disabled={s.busy} onClick={() => void act.say("skip")}>
                {t("plan.later")}
              </button>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** 맨 아래 OTTO 줄: 글 + 받아쓰기 + 보내기 */
function AnswerLine({ v, s, act }: { v: InterviewView; s: IvState; act: InterviewActions }) {
  const t = useT();
  const q = v.question!;
  const box = useRef<HTMLTextAreaElement>(null);
  const ready = payloadFor(q, s, "send") !== null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.say("send");
  };
  return (
    <div className="plan-iv-foot">
      <button type="button" className="t-ui plan-iv-foot__draft" onClick={() => act.openSheet(true)} data-open-draft>
        {t("plan.draftProgress", { done: v.progress.done, total: v.progress.total })}
      </button>
      <form className="plan-answer" onSubmit={submit} data-answer>
        <span className="plan-answer__dot">
          <OttoDot state={s.busy ? "thinking" : "idle"} size={12} label="" />
        </span>
        <textarea
          ref={box}
          className="plan-answer__input t-lead"
          rows={1}
          value={s.text}
          aria-label={t("plan.answer")}
          placeholder={q.multi ? t("plan.pickOrType") : q.choices.length ? t("plan.pickOrWrite") : t("plan.answerPh")}
          onChange={(e) => act.setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void act.say("send");
            }
          }}
        />
        <DictateButton target={() => box.current} className="plan-answer__mic" size="sm" disabled={s.busy} />
        <button type="submit" className="plan-answer__send" disabled={s.busy || !ready} aria-label={t("plan.send")} data-send>
          <Icon name="send" size={18} />
        </button>
      </form>
    </div>
  );
}

// ── 그림: 확정 ─────────────────────────────

/**
 * 확정 항목 하나: 글이 기본(누르면 그 자리에서 고치기 — 「다 고쳤어요」로 닫음), 끝에 작은 「빼기」(뺀 항목은 「되살리기」).
 * 뺐을 때 무슨 일이 생기는지는 dropNote 로 그 자리에 쓴다.
 */
function Item({
  label,
  mode,
  onMode,
  view,
  children,
  status,
  quote,
  dropNote,
}: {
  label: string;
  mode: ItemMode;
  onMode: (m: ItemMode) => void;
  view: ReactNode;
  children: ReactNode;
  status?: string | undefined;
  quote?: ReactNode;
  dropNote: string;
}) {
  const t = useT();
  return (
    <div className={`plan-iv-item plan-iv-item--${mode}`} data-item={label} data-status={status}>
      <div className="plan-iv-item__body">
        {mode === "edit" ? (
          <div className="plan-iv-item__edit">
            {children}
            <button type="button" className="t-ui plan-iv-item__done" onClick={() => onMode("keep")}>
              {t("plan.doneEditing")}
            </button>
          </div>
        ) : (
          <button type="button" className="plan-iv-item__text" disabled={mode === "drop"} onClick={() => onMode("edit")} aria-label={t("plan.tapToEdit", { label })} data-edit-item>
            {view}
          </button>
        )}
        {mode !== "edit" && quote}
        {mode === "drop" && <span className="t-caption plan-iv-item__dropnote">{dropNote}</span>}
      </div>
      <button type="button" className="t-caption plan-iv-item__drop" aria-pressed={mode === "drop"} onClick={() => onMode(mode === "drop" ? "keep" : "drop")} data-drop>
        {mode === "drop" ? t("plan.restore") : t("plan.drop")}
      </button>
    </div>
  );
}

/** 아래 붙는 확정 줄: 셈 + 확정 */
function ConfirmBar({ v, s, act }: { v: InterviewView; s: IvState; act: InterviewActions }) {
  const t = useT();
  const c = confirmCount(v.draft, s.edit!);
  return (
    <div className="plan-iv-bar" data-confirm>
      <p className="t-ui plan-iv-bar__count" data-count>
        {countLine(c)}
      </p>
      <Button busy={s.busy} disabled={!c.kept && !c.dropped} onClick={() => void act.confirm()}>
        {t("plan.confirmed")}
      </Button>
    </div>
  );
}

function ConfirmForm({ v, s, act }: { v: InterviewView; s: IvState; act: InterviewActions }) {
  const t = useT();
  const d = v.draft;
  const e = s.edit!;
  const set = (patch: Partial<ConfirmEdit>) => act.setEdit({ ...e, ...patch });
  const kept = e.goals.filter((g) => g.mode !== "drop");
  const over = kept.length > d.cap.cap;
  let rank = 0;
  return (
    <div className="plan-iv-confirm" data-draft>
      <p className="t-label">{t("plan.draftBefore")}</p>
      <h1 className="t-display plan-iv-confirm__title">{t("plan.organized")}</h1>
      {v.closing && v.closing.length > 0 && (
        <div className="plan-iv-closing" data-closing>
          {v.closing.map((l) => (
            <p key={l} className="t-lead plan-iv-closing__line">
              {l}
            </p>
          ))}
        </div>
      )}
      <p className="t-body t-ink-2 plan-iv-confirm__how">{t("plan.confirmHow")}</p>
      {d.held.length > 0 && (
        <Lead after={<WordLinks items={[{ label: t("plan.fillNow"), onClick: () => void act.resume("held") }]} />}>{t("plan.heldLeft", { count: d.held.length })}</Lead>
      )}
      {d.scope !== "year" && (
        <section className="plan-iv-confirm__sec" data-draft-life>
          <h2 className="t-label">{t("plan.direction")}</h2>
          <Item
            label={t("plan.direction")}
            status={d.directionStatus}
            mode={e.direction.mode}
            onMode={(m) => set({ direction: { ...e.direction, mode: m } })}
            view={<span className="t-lead">{e.direction.text || <Blank held={d.directionStatus === "held"} />}</span>}
            quote={<Quote quote={d.directionQuote} text={e.direction.text} />}
            dropNote={t("plan.dropDirection")}
          >
            <Field label={t("plan.direction")} hideLabel serif multiline value={e.direction.text} onChange={(val) => set({ direction: { ...e.direction, text: val } })} />
          </Item>
          {e.areas.length > 0 && <h2 className="t-label">{t("plan.areasAndVisions")}</h2>}
          {e.areas.map((a, i) => (
            <Item
              key={a.name}
              label={a.name}
              status={d.areas[i]?.status}
              mode={a.mode}
              onMode={(m) => set({ areas: e.areas.map((x, j) => (j === i ? { ...x, mode: m } : x)) })}
              view={
                <span className="plan-iv-item__area">
                  <span className="t-ui">{a.name}</span>
                  <span className="t-lead">{a.vision || <Blank held={d.areas[i]?.status === "held"} />}</span>
                </span>
              }
              quote={<Quote quote={d.areas[i]?.quote ?? ""} text={a.vision} />}
              dropNote={t("plan.dropArea")}
            >
              <Field label={t("plan.areaVision", { area: a.name })} serif value={a.vision} onChange={(val) => set({ areas: e.areas.map((x, j) => (j === i ? { ...x, vision: val } : x)) })} />
            </Item>
          ))}
        </section>
      )}
      {d.scope !== "life" && (
        <section className="plan-iv-confirm__sec" data-draft-goals>
          <h2 className="t-label">{t("plan.yearGoals", { year: d.year })}</h2>
          {over && (
            <div data-cap>
              <Lead>{[capSentence(t("plan.thisYear"), kept.length), t("plan.topFiveFirst")]}</Lead>
            </div>
          )}
          {e.goals.map((g, i) => {
            const o = d.yearGoals.find((x) => x.id === g.id);
            const r = g.mode === "drop" ? null : ++rank;
            const ob = obstacleLine(g.ifText || g.thenText ? { if: g.ifText, then: g.thenText } : null);
            return (
              <div key={g.id} className={`plan-iv-goalrow${r && r > d.cap.cap ? " plan-iv-goalrow--over" : ""}`} data-goal={g.id}>
                {over && (
                  <button type="button" className="plan-iv-goalrow__up t-ui" aria-label={t("plan.moveUp", { text: g.text })} disabled={i === 0} onClick={() => act.setEdit(moveGoal(e, i, -1))}>
                    ↑
                  </button>
                )}
                <Item
                  label={g.text}
                  mode={g.mode}
                  onMode={(m) => set({ goals: e.goals.map((x, j) => (j === i ? { ...x, mode: m } : x)) })}
                  view={
                    <>
                      <span className="t-lead">{g.text}</span>
                      <span className="t-caption">{o && o.text === g.text ? o.explain : t("plan.recountOnConfirm")}</span>
                      {ob && <span className="t-caption plan-iv-panel__if">{ob}</span>}
                      {r && r > d.cap.cap && <span className="t-caption plan-iv-goalrow__note">{t("plan.outsideFive")}</span>}
                    </>
                  }
                  quote={<Quote quote={o?.quote ?? ""} text={g.text} />}
                  dropNote={t("plan.dropGoal")}
                >
                  <Field label={t("plan.goal")} hideLabel serif value={g.text} onChange={(val) => set({ goals: e.goals.map((x, j) => (j === i ? { ...x, text: val } : x)) })} note={o && o.text === g.text.trim() ? o.explain : t("plan.recountOnConfirm")} />
                  <Field label={t("plan.whenStuck")} value={g.ifText} onChange={(val) => set({ goals: e.goals.map((x, j) => (j === i ? { ...x, ifText: val } : x)) })} />
                  <Field label={t("plan.thenDo")} value={g.thenText} onChange={(val) => set({ goals: e.goals.map((x, j) => (j === i ? { ...x, thenText: val } : x)) })} />
                </Item>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

// ── 몸 ─────────────────────────────

export function InterviewBody({ s, act }: { s: IvState; act: InterviewActions }) {
  const t = useT();
  const title = t("plan.planInterview");
  const v = s.view;
  if (!v)
    return (
      <FullPage label={title} center>
        <div className="plan-iv-start" data-start>
          <p className="t-label">
            <OttoDot size={8} label="" /> {title}
          </p>
          <h1 className="t-display">{t("plan.ivHead")}</h1>
          <p className="t-lead t-ink-2">{t("plan.ivIntro")}</p>
          <ol className="plan-iv-start__parts">
            <li>
              <span className="t-ui">{t("plan.part1Life")}</span>
              <span className="t-caption">{t("plan.part1What")}</span>
            </li>
            <li>
              <span className="t-ui">{t("plan.part2ThisYear")}</span>
              <span className="t-caption">{t("plan.part2What")}</span>
            </li>
          </ol>
          <div className="plan-iv-start__go" data-scope="all">
            <Button busy={s.busy} onClick={() => void act.start("all")}>
              {t("plan.startPart1")}
            </Button>
          </div>
          <WordLinks items={[{ label: t("plan.lifeOnly"), onClick: () => void act.start("life") }, { label: t("plan.yearOnly"), onClick: () => void act.start("year") }]} />
        </div>
      </FullPage>
    );
  if (v.step === "confirmed")
    return (
      <FullPage label={title} center>
        <div className="plan-iv-start" data-confirmed>
          <p className="t-label">
            <OttoDot state="done" size={8} label="" /> {t("plan.confirmed")}
          </p>
          <h1 className="t-display">{t("plan.placed")}</h1>
          <p className="t-lead t-ink-2">{t("plan.weekNext")}</p>
          <div className="plan-iv-start__go">
            <Button onClick={() => (location.hash = PLAN_HASH)}>{t("plan.seePlan")}</Button>
          </div>
        </div>
      </FullPage>
    );
  if (v.step === "draft" && s.edit)
    return (
      <FullPage label={title} right={phaseTitle(v)} foot={<ConfirmBar v={v} s={s} act={act} />}>
        <ConfirmForm v={v} s={s} act={act} />
      </FullPage>
    );
  if (!v.question) return <FullPage label={title}>{null}</FullPage>;
  return (
    <FullPage label={title} right={phaseTitle(v)} foot={<AnswerLine v={v} s={s} act={act} />}>
      <div className="plan-iv" data-phase={v.phase}>
        <div className="plan-iv__talk">
          <Dots v={v} act={act} />
          {s.recap && <Recap v={v} act={act} />}
          {v.paused && !s.recap ? <Recap v={v} act={act} /> : <Turn v={v} s={s} act={act} />}
        </div>
        <aside className="plan-iv__side" aria-label={t("plan.draft")}>
          <DraftPanel v={v} focus={s.focus} />
        </aside>
      </div>
      <Sheet open={s.sheet} onClose={() => act.openSheet(false)} title={t("plan.draft")} detent="half">
        <DraftPanel v={v} focus={s.focus} />
      </Sheet>
    </FullPage>
  );
}

export function InterviewScreen({ onError = () => {}, api = planApi }: { onError?: (e: unknown) => void; api?: PlanApi }) {
  const t = useT();
  const [s, setS] = useState<IvState>(EMPTY_IV);
  const [loaded, setLoaded] = useState(false);
  const err = useRef(onError);
  err.current = onError;
  const ref = useRef(s);
  ref.current = s;
  const act = useMemo(
    () =>
      interviewActions(api, {
        get: () => ref.current,
        set: (patch) => {
          ref.current = { ...ref.current, ...patch };
          setS(ref.current);
        },
        onError: (e) => err.current(e),
      }),
    [api],
  );
  const load = useCallback(async () => {
    try {
      const r = await api.interviewLatest();
      if (r.interview) {
        const v = r.interview;
        ref.current = { ...EMPTY_IV, view: v, picked: v.question?.preset ?? [], recap: v.progress.done > 0 && v.step !== "draft", edit: v.step === "draft" ? editFromDraft(v.draft) : null };
        setS(ref.current);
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
  if (!loaded) return <FullPage label={t("plan.planInterview")}>{null}</FullPage>;
  return <InterviewBody s={s} act={act} />;
}

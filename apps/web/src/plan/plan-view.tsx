// 계획 탭 화면(#/plan — U36, docs/frame.md 「계획」·O-17). 계산은 plan-model.ts, 자료는 plan-api.ts.
// 위에서부터 덩어리: 이번 주(처음에 펼침) → 이번 달 → 올해 → (12월이거나 다음 해 목표가 있으면) 2027년 → 인생.
//   주·달 머리에는 「돌아보기」(U36b 화면).
//   - 목표 줄: 셀 수 있으면 「3/4」, 셀 수 없으면 체크 상자(누르면 끝냄·되돌림). 묶인 프로젝트는 줄 아래 「이름, 요즘 상황」 한 줄.
//   - 목표 고치기(F1-1): 줄 「고치기」 → 글·목표 숫자·체크로·위 목표 묶기/풀기 → 「저장」(글이 바뀌면 세는 법을 다시 확인받고 「맞아요」),
//     「내려놓기」(status dropped)·「지우기」(한 번 더 물음).
//   - 목표 더하기: 문장 → OTTO 세는 법 한 줄 확인(숫자 고치기·체크로 바꾸기) + 위 목표 묶기 권함 → 「맞아요」 를 눌러야 저장.
//   - 상한을 넘으면 OTTO 한 마디 「… 하나 내려놓을까요?」(막지 않는다 — 저장은 된다).
//   - 인생: 방향 문장 + 영역 모습(숫자 없음), 「손으로 고치기」(PUT /api/plan/life — F1-1)·「인터뷰로 다시 세우기」(#/plan/interview).
// 몸(PlanBody)은 상태 없는 부품 — 시험은 DOM 없이 정적 그림으로 보고 단추 일은 planActions 로 본다(NOTES 함정 U37b).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, LinkButton } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import type { ProjectBoard } from "../projects/projects-api.ts";
import { liveRefresh, PLAN_LIVE, type LiveOptions, type LiveRefresh } from "../live-data.ts";
import { isCheck, planApi, type Block, type Goal, type Measure, type PlanApi, type PlanOverview } from "./plan-api.ts";
import {
  BLOCKS,
  blockLabel,
  capLine,
  confirmState,
  editCheck,
  editConfirm,
  editParent,
  editParentChoices,
  editPatch,
  editTarget,
  IDLE,
  initialOpen,
  initialOpenFor,
  INTERVIEW_HASH,
  lifeEmpty,
  lifeInput,
  lifeProblem,
  MAX_AREAS,
  parentChoices,
  periodText,
  progressText,
  projectsByGoal,
  reached,
  reviewHash,
  slotDate,
  slotLevel,
  slotView,
  startEdit,
  startLifeEdit,
  textChanged,
  toggleBlock,
  willOverCap,
  withCheck,
  withParent,
  withTarget,
  type AddState,
  type EditState,
  type GoalProject,
  type LifeEdit,
  type Slot,
} from "./plan-model.ts";
import { InterviewScreen } from "./interview-view.tsx";
import { ReviewScreen } from "./review-view.tsx";
import "./plan.css";

export type AddMap = Record<Slot, AddState>;
export const emptyAdd = (): AddMap => ({ week: IDLE, month: IDLE, year: IDLE, nextYear: IDLE });

// ── 단추 일(함수 — 시험이 이것을 부른다) ─────────────────────────────

export interface PlanActions {
  toggle(b: Block): void;
  /** 더하기 칸 상태 바꾸기(글 입력·숫자 고치기·위 목표 고르기) */
  setAdd(slot: Slot, s: AddState): void;
  /** 문장 → 세는 법 초안(아직 저장 안 함) */
  draft(slot: Slot, text: string): Promise<void>;
  /** 「맞아요」 — 이때만 만들기 API */
  confirm(slot: Slot): Promise<void>;
  /** 체크 목표 끝냄·되돌림 */
  check(goal: Goal): Promise<void>;
  /** 목표 고치기 칸 열기·바꾸기·닫기(null) */
  setEdit(e: EditState | null): void;
  /** 「저장」: 글이 바뀌었으면 세는 법 초안을 받아 확인 줄로, 아니면(또는 확인 줄의 「맞아요」) 바뀐 칸만 PATCH */
  saveEdit(): Promise<void>;
  /** 「내려놓기」 — PATCH status dropped */
  drop(): Promise<void>;
  /** 「지우기」 — 처음 누르면 확인을 묻고, 확인 뒤 DELETE */
  remove(): Promise<void>;
  /** 인생 손 고침 칸 열기·바꾸기·닫기(null) */
  setLife(e: LifeEdit | null): void;
  /** 인생 저장 — PUT /api/plan/life */
  saveLife(): Promise<void>;
}

export function planActions(
  api: Pick<PlanApi, "draft" | "create" | "patchGoal" | "removeGoal" | "saveLife">,
  o: {
    overview: () => PlanOverview | null;
    add: (slot: Slot) => AddState;
    setAdd: (slot: Slot, s: AddState) => void;
    edit: () => EditState | null;
    setEdit: (e: EditState | null) => void;
    life: () => LifeEdit | null;
    setLife: (e: LifeEdit | null) => void;
    reload: () => Promise<void> | void;
    toggle: (b: Block) => void;
    onError: (e: unknown) => void;
  },
): PlanActions {
  /** 고치기 칸의 API 한 번(바쁨 표시 → 닫고 다시 읽기, 실패면 칸을 그대로 두고 알림) */
  const editCall = async (e: EditState, f: () => Promise<unknown>) => {
    o.setEdit({ ...e, busy: true });
    try {
      await f();
      o.setEdit(null);
      await o.reload();
    } catch (err) {
      o.setEdit({ ...e, busy: false });
      o.onError(err);
    }
  };
  return {
    toggle: o.toggle,
    setAdd: o.setAdd,
    async draft(slot, text) {
      const t = text.trim();
      if (!t) return;
      const level = slotLevel(slot);
      o.setAdd(slot, { step: "text", text, busy: true });
      try {
        const d = await api.draft(t, level);
        const ov = o.overview();
        o.setAdd(slot, confirmState(t, d, ov ? parentChoices(ov, level) : []));
      } catch (e) {
        o.setAdd(slot, { step: "text", text });
        o.onError(e);
      }
    },
    async confirm(slot) {
      const s = o.add(slot);
      if (s.step !== "confirm" || s.busy) return;
      const ov = o.overview();
      const date = ov ? slotDate(ov, slot) : undefined;
      o.setAdd(slot, { ...s, busy: true });
      try {
        const r = await api.create({ text: s.text, level: slotLevel(slot), measure: s.measure, ...(s.parentId ? { parentId: s.parentId } : {}), ...(date ? { date } : {}) });
        o.setAdd(slot, { step: "saved", text: s.text, goalId: r.goal.id, overCap: r.cap.overCap, count: r.cap.count });
        await o.reload();
      } catch (e) {
        o.setAdd(slot, { ...s, busy: false });
        o.onError(e);
      }
    },
    async check(goal) {
      if (goal.progress.kind !== "check") return;
      try {
        await api.patchGoal(goal.id, { status: goal.status === "done" ? "active" : "done" });
        await o.reload();
      } catch (e) {
        o.onError(e);
      }
    },
    setEdit: o.setEdit,
    async saveEdit() {
      const e = o.edit();
      if (!e || e.busy) return;
      if (e.step === "form" && textChanged(e)) {
        const t = e.text.trim();
        if (!t) return;
        o.setEdit({ ...e, busy: true });
        try {
          o.setEdit(editConfirm({ ...e, busy: false }, await api.draft(t, e.level)));
        } catch (err) {
          o.setEdit({ ...e, busy: false });
          o.onError(err);
        }
        return;
      }
      const patch = editPatch(e);
      if (!Object.keys(patch).length) {
        o.setEdit(null);
        return;
      }
      await editCall(e, () => api.patchGoal(e.goalId, patch));
    },
    async drop() {
      const e = o.edit();
      if (!e || e.busy) return;
      await editCall(e, () => api.patchGoal(e.goalId, { status: "dropped" }));
    },
    async remove() {
      const e = o.edit();
      if (!e || e.busy) return;
      if (e.sure !== "remove") {
        o.setEdit({ ...e, sure: "remove" });
        return;
      }
      await editCall(e, () => api.removeGoal(e.goalId));
    },
    setLife: o.setLife,
    async saveLife() {
      const e = o.life();
      if (!e || e.busy || lifeProblem(e)) return;
      o.setLife({ ...e, busy: true });
      try {
        await api.saveLife(lifeInput(e));
        o.setLife(null);
        await o.reload();
      } catch (err) {
        o.setLife({ ...e, busy: false });
        o.onError(err);
      }
    },
  };
}

// ── 그림(상태 없음) ─────────────────────────────

/** 세는 법 숫자 칸 + 「셀 수 없음(체크로)」 ↔ 「다시 세기로」(더하기 확인 줄·고치기 칸이 같이 쓴다) */
function MeasureFixer({ measure, drafted, onTarget, onCheck }: { measure: Measure; drafted: Measure; onTarget: (n: number) => void; onCheck: (check: boolean) => void }) {
  const counted = !isCheck(measure);
  return (
    <div className="plan-add__fix">
      {!isCheck(measure) && (
        <label className="plan-small">
          목표 <input className="plan-input plan-input--num" type="number" min={1} value={measure.target} onChange={(e) => onTarget(Number(e.target.value))} />
        </label>
      )}
      {!isCheck(drafted) && (
        <Button size="sm" variant="ghost" onClick={() => onCheck(counted)} data-to-check={counted || undefined}>
          {counted ? "셀 수 없음(체크로)" : "다시 세기로"}
        </Button>
      )}
    </div>
  );
}

/** 위 목표 칩(누르면 묶기·다시 누르면 풀기) */
function ParentChips({ parents, value, suggested = null, onPick, label }: { parents: Goal[]; value: string | null; suggested?: string | null; onPick: (id: string | null) => void; label: string }) {
  if (!parents.length) return null;
  return (
    <div className="plan-add__parents" data-parents>
      <p className="plan-small">{label}</p>
      {parents.map((p) => (
        <button key={p.id} type="button" className={`plan-chip${value === p.id ? " plan-chip--on" : ""}`} aria-pressed={value === p.id} data-parent={p.id} onClick={() => onPick(value === p.id ? null : p.id)}>
          {p.text}
          {suggested === p.id && <span className="plan-chip__tag">권함</span>}
        </button>
      ))}
    </div>
  );
}

/** 목표 고치기 칸(목표 줄 아래) */
function GoalEditor({ e, ov, goal, act }: { e: EditState; ov: PlanOverview; goal: Goal; act: PlanActions }) {
  if (e.step === "confirm")
    return (
      <div className="plan-add plan-add--confirm plan-edit" data-edit-goal={e.goalId} data-edit-step="confirm">
        <p className="plan-add__goal">{e.text.trim()}</p>
        <p className="plan-otto" data-measure-line>
          <span className="plan-otto__who">OTTO</span> 글이 바뀌어 다시 잡았어요. 이렇게 셀게요: {e.explain}
        </p>
        <MeasureFixer measure={e.measure} drafted={e.drafted} onTarget={(n) => act.setEdit(editTarget(e, n))} onCheck={(c) => act.setEdit(editCheck(e, c))} />
        <div className="plan-add__btns">
          <Button size="sm" variant="primary" icon="check" busy={!!e.busy} onClick={() => void act.saveEdit()} data-yes>
            맞아요
          </Button>
          <Button size="sm" variant="ghost" onClick={() => act.setEdit({ ...startEdit(goal), text: e.text, parentId: e.parentId })}>
            다시 쓰기
          </Button>
        </div>
      </div>
    );
  const changed = textChanged(e);
  return (
    <form
      className="plan-add plan-add--confirm plan-edit"
      data-edit-goal={e.goalId}
      data-edit-step="form"
      onSubmit={(ev) => {
        ev.preventDefault();
        void act.saveEdit();
      }}
    >
      <input className="plan-input" value={e.text} aria-label="목표 문장 고치기" onChange={(ev) => act.setEdit({ ...e, text: ev.target.value, sure: null })} />
      {changed ? (
        <p className="plan-small" data-remeasure>
          글이 바뀌어 저장 전에 세는 법을 다시 확인해요.
        </p>
      ) : (
        <>
          <p className="plan-small" data-explain>
            {e.explain}
          </p>
          <MeasureFixer measure={e.measure} drafted={e.drafted} onTarget={(n) => act.setEdit(editTarget(e, n))} onCheck={(c) => act.setEdit(editCheck(e, c))} />
        </>
      )}
      <ParentChips parents={editParentChoices(ov, goal)} value={e.parentId} onPick={(id) => act.setEdit(editParent(e, id))} label="위 목표(누르면 묶기·풀기)" />
      {e.sure === "remove" && (
        <p className="plan-otto plan-otto--warn" data-sure-remove>
          <span className="plan-otto__who">OTTO</span> 지우면 되돌릴 수 없어요. 묶인 할 일은 떼어져요. 한 번 더 누르면 지워요.
        </p>
      )}
      <div className="plan-add__btns">
        <Button size="sm" variant="primary" type="submit" busy={!!e.busy} disabled={!e.text.trim()} data-save>
          {changed ? "세는 법 보기" : "저장"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act.setEdit(null)}>
          그만
        </Button>
        <span className="plan-edit__gap" />
        <Button size="sm" variant="ghost" onClick={() => void act.drop()} data-drop>
          내려놓기
        </Button>
        <Button size="sm" variant="danger-ghost" icon="trash" onClick={() => void act.remove()} data-remove>
          {e.sure === "remove" ? "정말 지우기" : "지우기"}
        </Button>
      </div>
    </form>
  );
}

function GoalLine({ goal, projects, act, edit, ov }: { goal: Goal; projects: GoalProject[]; act: PlanActions; edit: EditState | null; ov: PlanOverview }) {
  const n = progressText(goal);
  const done = reached(goal);
  const editing = edit?.goalId === goal.id ? edit : null;
  return (
    <li className={`plan-goal${done ? " plan-goal--done" : ""}`} data-goal={goal.id} data-kind={goal.progress.kind}>
      <div className="plan-goal__row">
        {goal.progress.kind === "check" && (
          <input type="checkbox" className="plan-goal__check" checked={goal.progress.done} onChange={() => void act.check(goal)} aria-label={`${goal.text} 끝냄`} />
        )}
        <span className="plan-goal__text" title={goal.explain}>
          {goal.text}
        </span>
        {n !== null && (
          <span className="plan-goal__n" data-progress>
            {n}
          </span>
        )}
        {!editing && <Button size="sm" variant="ghost" icon="pencil" title={`${goal.text} 고치기`} className="plan-goal__edit" onClick={() => act.setEdit(startEdit(goal))} data-edit={goal.id} />}
      </div>
      {projects.map((p) => (
        <a key={p.id} className="plan-goal__proj" href={`#/workshop/projects/${encodeURIComponent(p.id)}`} data-project={p.id}>
          {p.name}
          {p.line ? `, ${p.line}` : ""}
        </a>
      ))}
      {editing && <GoalEditor e={editing} ov={ov} goal={goal} act={act} />}
    </li>
  );
}

const PLACEHOLDER: Record<Slot, string> = { week: "예: 이번 주 운동 4번", month: "예: 이번 달 책 2권", year: "예: 올해 책 24권", nextYear: "예: 책 24권" };

function AddBox({ slot, s, ov, act }: { slot: Slot; s: AddState; ov: PlanOverview; act: PlanActions }) {
  if (s.step === "idle" || s.step === "saved")
    return (
      <div className="plan-add" data-add={s.step}>
        {s.step === "saved" && <p className="plan-muted" data-saved>「{s.text}」을 더했어요.</p>}
        <Button size="sm" variant="ghost" icon="plus" onClick={() => act.setAdd(slot, { step: "text", text: "" })}>
          목표 더하기
        </Button>
      </div>
    );
  if (s.step === "text")
    return (
      <form
        className="plan-add"
        data-add="text"
        onSubmit={(e) => {
          e.preventDefault();
          void act.draft(slot, s.text);
        }}
      >
        <input className="plan-input" value={s.text} placeholder={PLACEHOLDER[slot]} aria-label={`${blockLabel(ov, slot)} 목표 문장`} onChange={(e) => act.setAdd(slot, { step: "text", text: e.target.value })} />
        <div className="plan-add__btns">
          <Button size="sm" variant="primary" type="submit" busy={!!s.busy} disabled={!s.text.trim()}>
            세는 법 보기
          </Button>
          <Button size="sm" variant="ghost" onClick={() => act.setAdd(slot, IDLE)}>
            그만
          </Button>
        </div>
      </form>
    );
  return (
    <div className="plan-add plan-add--confirm" data-add="confirm">
      <p className="plan-add__goal">{s.text}</p>
      <p className="plan-otto" data-measure-line>
        <span className="plan-otto__who">OTTO</span> 이렇게 셀게요: {s.explain}
      </p>
      <MeasureFixer measure={s.measure} drafted={s.drafted} onTarget={(n) => act.setAdd(slot, withTarget(s, n))} onCheck={(c) => act.setAdd(slot, withCheck(s, c))} />
      <ParentChips parents={parentChoices(ov, slotLevel(slot))} value={s.parentId} suggested={s.suggestedParent} onPick={(id) => act.setAdd(slot, withParent(s, id))} label="위 목표에 묶을까요?" />
      {willOverCap(ov, slot) && (
        <p className="plan-otto plan-otto--warn" data-cap-warn>
          <span className="plan-otto__who">OTTO</span> {capLine(blockLabel(ov, slot), (slotView(ov, slot)?.count ?? 0) + 1)}
        </p>
      )}
      <div className="plan-add__btns">
        <Button size="sm" variant="primary" icon="check" busy={!!s.busy} onClick={() => void act.confirm(slot)} data-yes>
          맞아요
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act.setAdd(slot, { step: "text", text: s.text })}>
          다시 쓰기
        </Button>
      </div>
    </div>
  );
}

/** 인생 손 고침 칸: 방향 문장 + 영역(이름·모습, 빼기·더하기). 숫자 칸 없음 */
function LifeEditor({ e, act }: { e: LifeEdit; act: PlanActions }) {
  const set = (p: Partial<LifeEdit>) => act.setLife({ ...e, ...p });
  const problem = lifeProblem(e);
  return (
    <form
      className="plan-life plan-edit"
      data-life-edit
      onSubmit={(ev) => {
        ev.preventDefault();
        void act.saveLife();
      }}
    >
      <h3 className="plan-sub">방향</h3>
      <textarea className="plan-input" rows={2} value={e.direction} aria-label="방향 문장" data-edit="direction" onChange={(ev) => set({ direction: ev.target.value })} />
      <h3 className="plan-sub">영역</h3>
      <ul className="iv-draft__areas">
        {e.areas.map((a, i) => (
          <li key={i} className="iv-draft__area" data-edit-area={i}>
            <input className="plan-input iv-draft__name" value={a.name} aria-label="영역 이름" onChange={(ev) => set({ areas: e.areas.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)) })} />
            <input className="plan-input plan-edit__grow" value={a.vision} aria-label={`${a.name || "영역"} 모습`} onChange={(ev) => set({ areas: e.areas.map((x, j) => (j === i ? { ...x, vision: ev.target.value } : x)) })} />
            <Button size="sm" variant="ghost" icon="x" title="영역 빼기" onClick={() => set({ areas: e.areas.filter((_, j) => j !== i) })} />
          </li>
        ))}
      </ul>
      {e.areas.length < MAX_AREAS && (
        <div>
          <Button size="sm" variant="ghost" icon="plus" onClick={() => set({ areas: [...e.areas, { name: "", vision: "" }] })} data-add-area>
            영역 더하기
          </Button>
        </div>
      )}
      {problem && <p className="plan-small plan-warn">{problem}</p>}
      <div className="plan-add__btns">
        <Button size="sm" variant="primary" type="submit" icon="check" busy={!!e.busy} disabled={!!problem} data-life-save>
          저장
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act.setLife(null)}>
          그만
        </Button>
      </div>
    </form>
  );
}

function BlockHead({ label, sub, open, onToggle, tail }: { label: string; sub?: string; open: boolean; onToggle: () => void; tail?: ReactNode }) {
  return (
    <header className="plan-block__head">
      <button type="button" className="plan-block__toggle" aria-expanded={open} onClick={onToggle}>
        <Icon name={open ? "up" : "plus"} size={14} />
        <span className="plan-block__label">{label}</span>
        {sub && <span className="plan-small">{sub}</span>}
      </button>
      {tail}
    </header>
  );
}

export interface PlanBodyProps {
  view: PlanOverview;
  open: Set<Block>;
  add: AddMap;
  board: ProjectBoard | null;
  act: PlanActions;
  /** 고치는 중인 목표(하나만) */
  edit?: EditState | null;
  /** 인생 손 고침 칸 */
  life?: LifeEdit | null;
}

export function PlanBody({ view, open, add, board, act, edit = null, life = null }: PlanBodyProps) {
  const projects = useMemo(() => projectsByGoal(board), [board]);
  return (
    <div className="plan">
      {BLOCKS.map((b) => {
        const isOpen = open.has(b);
        if (b === "life") {
          const empty = lifeEmpty(view);
          return (
            <section key={b} className="plan-block plan-block--life" data-block="life" data-open={isOpen}>
              <BlockHead
                label={blockLabel(view, "life")}
                open={isOpen}
                onToggle={() => act.toggle("life")}
                tail={
                  <LinkButton size="sm" variant="ghost" href={INTERVIEW_HASH} data-interview>
                    {empty ? "인터뷰로 세우기" : "인터뷰로 다시 세우기"}
                  </LinkButton>
                }
              />
              {isOpen &&
                (life ? (
                  <LifeEditor e={life} act={act} />
                ) : (
                  <div className="plan-life" data-life={empty ? undefined : true}>
                    {empty ? (
                      <p className="plan-muted" data-life-empty>
                        아직 세운 방향이 없어요. 인터뷰에서 OTTO 가 묻고, 고쳐서 확정하면 여기에 놓여요.
                      </p>
                    ) : (
                      <>
                        {view.life.direction && <p className="plan-life__dir">{view.life.direction}</p>}
                        <ul className="plan-life__areas">
                          {view.life.areas.map((a) => (
                            <li key={a.id} className="plan-life__area" data-area={a.name}>
                              <span className="plan-life__name">{a.name}</span>
                              <span className="plan-life__vision">{a.vision}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    <div>
                      <Button size="sm" variant="ghost" icon="pencil" onClick={() => act.setLife(startLifeEdit(view.life))} data-life-fix>
                        {empty ? "직접 쓰기" : "손으로 고치기"}
                      </Button>
                    </div>
                  </div>
                ))}
            </section>
          );
        }
        const lv = slotView(view, b);
        if (!lv) return null;
        const level = slotLevel(b);
        const review = b === "nextYear" ? null : reviewHash(level, lv.period.start);
        const label = blockLabel(view, b);
        return (
          <section key={b} className="plan-block" data-block={b} data-open={isOpen}>
            <BlockHead
              label={label}
              sub={b === "nextYear" ? "다가오는 해" : periodText(level, lv.period.start, lv.period.end)}
              open={isOpen}
              onToggle={() => act.toggle(b)}
              tail={
                review && (
                  <LinkButton size="sm" variant="ghost" href={review} data-review={b}>
                    돌아보기
                  </LinkButton>
                )
              }
            />
            {isOpen && (
              <div className="plan-block__body">
                {lv.goals.length ? (
                  <ul className="plan-goals">
                    {lv.goals.map((g) => (
                      <GoalLine key={g.id} goal={g} projects={projects.get(g.id) ?? []} act={act} edit={edit} ov={view} />
                    ))}
                  </ul>
                ) : (
                  <p className="plan-muted">아직 목표가 없어요.</p>
                )}
                {lv.overCap && (
                  <p className="plan-otto plan-otto--warn" data-cap>
                    <span className="plan-otto__who">OTTO</span> {capLine(label, lv.count)}
                  </p>
                )}
                <AddBox slot={b} s={add[b]} ov={view} act={act} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ── 상태 든 화면 ─────────────────────────────

/** 열린 계획 화면의 다시 읽기(G3-2): 목표(비서 도구·명령·돌아보기)·기록·할 일이 바뀌면 /api/plan 을 묶어서 한 번 */
export function planLive(o: { reload: () => unknown } & Pick<LiveOptions, "target" | "visibility" | "setTimer" | "clearTimer" | "wait">): LiveRefresh {
  const { reload, ...rest } = o;
  return liveRefresh({ ...rest, types: PLAN_LIVE, run: reload });
}

export function PlanScreen({ onError = () => {}, api = planApi }: { onError?: (e: unknown) => void; api?: PlanApi }) {
  const [view, setView] = useState<PlanOverview | null>(null);
  const [board, setBoard] = useState<ProjectBoard | null>(null);
  const [open, setOpen] = useState(initialOpen);
  const [add, setAddMap] = useState<AddMap>(emptyAdd);
  const [edit, setEditState] = useState<EditState | null>(null);
  const [life, setLifeState] = useState<LifeEdit | null>(null);
  // 앱 틀이 그릴 때마다 onError 가 새 함수라 ref 로(NOTES 함정 TabScreen)
  const err = useRef(onError);
  err.current = onError;
  const viewRef = useRef(view);
  viewRef.current = view;
  const addRef = useRef(add);
  addRef.current = add;
  const editRef = useRef(edit);
  editRef.current = edit;
  const lifeRef = useRef(life);
  lifeRef.current = life;
  const first = useRef(true);

  const reload = useCallback(async () => {
    try {
      const ov = await api.overview();
      setView(ov);
      // 처음 한 번: 다가오는 해에 목표가 있으면 그 덩어리도 펼친다(연말 인터뷰 확정 뒤 「계획 보기」)
      if (first.current) {
        first.current = false;
        setOpen(initialOpenFor(ov));
      }
    } catch (e) {
      err.current(e);
    }
    // 프로젝트 한 줄은 없어도 계획은 보인다
    api.board().then(setBoard, () => {});
  }, [api]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 열려 있는 동안 목표·기록·할 일 변경과 돌아오기에 다시 읽기(G3-2). 덩어리 펼침·목표 더하기 칸·고치기 칸은 따로 든 상태라 그대로 남는다
  useEffect(() => {
    const r = planLive({ reload });
    return () => r.stop();
  }, [reload]);

  const act = useMemo(
    () =>
      planActions(api, {
        overview: () => viewRef.current,
        add: (l) => addRef.current[l],
        setAdd: (l, s) => {
          addRef.current = { ...addRef.current, [l]: s };
          setAddMap(addRef.current);
        },
        edit: () => editRef.current,
        setEdit: (e) => {
          editRef.current = e;
          setEditState(e);
        },
        life: () => lifeRef.current,
        setLife: (e) => {
          lifeRef.current = e;
          setLifeState(e);
        },
        reload,
        toggle: (b) => setOpen((o) => toggleBlock(o, b)),
        onError: (e) => err.current(e),
      }),
    [api, reload],
  );

  if (!view) return <p className="plan-muted plan-pad">계획을 불러오는 중…</p>;
  return <PlanBody view={view} open={open} add={add} board={board} act={act} edit={edit} life={life} />;
}

/** 계획 탭 안 화면 고르기: #/plan · #/plan/interview · #/plan/review/<level>/<시작일>(U36b) */
export function PlanSpace({ path, onError, api = planApi }: { path: string[]; onError?: (e: unknown) => void; api?: PlanApi }) {
  if (path[0] === "interview") return <InterviewScreen api={api} {...(onError ? { onError } : {})} />;
  if (path[0] === "review") {
    const level = path[1] === "month" ? "month" : "week";
    return <ReviewScreen level={level} {...(path[2] ? { date: path[2] } : {})} {...(onError ? { onError } : {})} />;
  }
  return <PlanScreen api={api} {...(onError ? { onError } : {})} />;
}

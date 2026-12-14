// 계획 — 「고도」(#/plan, docs/design.md §5.2·§6-3). 한 장의 긴 지면: 이번 주 → 이번 달 → 올해 → (다가오는 해) → 인생.
// 아래로 내려갈수록(높이 오를수록) 글이 lead → title → display 로 커지고 여백이 넓어지고 숫자가 사라진다.
//   - 오른쪽 가장자리 고도 눈금(Scale) 「주 · 달 · 해 · 생」: 지금 보는 층이 인주 점, 누르거나 문지르면 그 층으로 넘어간다.
//     폰은 오른쪽 단을 비우고 지면 위에 붙는 가로 낱말 줄(44px)로 둔다(O-48 — 세로 눈금이 본문 폭을 먹어 목표 문장과 값이 붙었다).
//   - 왼쪽 가장자리 줄기: 목표마다 마디, 묶인 위 목표로 1px 선(올해 목표는 인생 문장으로). 묶이지 않은 목표는 선이 없다.
//     목표를 누르면 그 줄기만 인주로 켜지고 아래에 「닿아 있는 것」(닿은 요일·할 일)이 그 자리에서 펼쳐진다.
//   - 목표 더하기: 「+ 이번 주 목표」 줄이 밑줄 입력이 되고, 쓰면 OTTO 가 세는 법을 되묻는다(맞아요 · 고칠게요). 맞아요를 눌러야 저장.
//   - 상한을 넘으면 장 끝에 OTTO 한 마디(「이번 주 목표가 여섯이에요. 하나 내려놓을까요?」) — 막지 않는다.
//   - 돌아보기(#/plan/review/…)·인터뷰(#/plan/interview)는 전체 화면 지면(review-view.tsx·interview-view.tsx).
// 자료는 plan-api.ts, 셈은 plan-model.ts·altitude.ts. 몸(PlanBody)은 상태 없는 부품 — 시험은 정적 그림 + planActions 로 본다.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useT } from "../i18n.ts";
import { Button, Chapter, DotRow, EmptyLine, Field, Lead, Progress, Receipt, Scale, Sheet, SwipeRow, WordLink, WordLinks, prefersReducedMotion } from "../design/index.ts";
import type { ProjectBoard } from "../projects/projects-api.ts";
import { liveRefresh, PLAN_LIVE, type LiveOptions, type LiveRefresh } from "../live-data.ts";
import { isCheck, planApi, type Goal, type GoalTodo, type LevelView, type PendingReviewRef, type PlanApi, type PlanArchive, type PlanOverview, type ResetPreview } from "./plan-api.ts";
import {
  blockLabel,
  monthWord,
  confirmState,
  editCheck,
  editConfirm,
  editParent,
  editParentChoices,
  editPatch,
  editTarget,
  IDLE,
  INTERVIEW_HASH,
  lifeInput,
  lifeProblem,
  MAX_AREAS,
  parentChoices,
  projectsByGoal,
  reached,
  reviewHash,
  slotDate,
  slotLevel,
  slotView,
  startEdit,
  startLifeEdit,
  suggestParent,
  textChanged,
  obstacleLine,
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
import {
  ALTITUDES,
  altitudeOf,
  capSentence,
  chainOf,
  checkGoal,
  countWord,
  counts,
  goalsOnPage,
  laneX,
  layersOf,
  LOOSE_X,
  lifeSentences,
  LIFE_NODE,
  parentLine,
  periodLine,
  planEmpty,
  progressParts,
  reviewDue,
  stemsOf,
  todayIndex,
  touchedDays,
  weekDots,
  yearBand,
  type Altitude,
  type LayerId,
  type StemMap,
} from "./altitude.ts";
import { InterviewScreen } from "./interview-view.tsx";
import { ReviewScreen } from "./review-view.tsx";
import { emptyUpkeep, interviewOpen, PlanUpkeep, resetTitle, ResetSheetBody, showUpkeep, upkeepActions, type UpkeepActions, type UpkeepState } from "./reset-view.tsx";
import { useLayout } from "../shell/frame.tsx";
import "./plan.css";

export type AddMap = Record<Slot, AddState>;
export const emptyAdd = (): AddMap => ({ week: IDLE, month: IDLE, year: IDLE, nextYear: IDLE });
export type Beats = Record<string, (number | null)[]>;

/** 화면 손 상태(줄기 켜기·더하기 칸·고치기 펼침·방금 내려놓은 것) */
export interface PlanUi {
  /** 켠 목표(그 줄기만 인주) */
  selected: string | null;
  /** 켠 목표에 닿아 있는 할 일(불러오기 전 null) */
  touch: GoalTodo[] | null;
  /** 밑줄 입력이 열린 층 */
  adding: Slot | null;
  /** 세는 법 확인 줄에서 「고칠게요」를 눌렀나 */
  fixing: boolean;
  /** 방금 내려놓은 목표(되돌리기) */
  dropped: { id: string; text: string } | null;
  /** 방금 넣은 목표(인주 물 4초) */
  fresh: string | null;
}
export const emptyUi = (): PlanUi => ({ selected: null, touch: null, adding: null, fixing: false, dropped: null, fresh: null });

// ── 단추 일(함수 — 시험이 이것을 부른다) ─────────────────────────────

export interface PlanActions {
  /** 목표 줄기 켜기·끄기(같은 목표를 다시 누르면 끈다) */
  select(goal: Goal | null): void;
  /** 「+ 목표」 밑줄 입력 열기·닫기 */
  openAdd(slot: Slot | null): void;
  setAdd(slot: Slot, s: AddState): void;
  setFixing(on: boolean): void;
  /** 문장 → 세는 법 초안(아직 저장 안 함) */
  draft(slot: Slot, text: string): Promise<void>;
  /** 「맞아요」 — 이때만 만들기 API */
  confirm(slot: Slot): Promise<void>;
  /** 체크 목표 끝냄·되돌림 */
  check(goal: Goal): Promise<void>;
  /** 밀기·펼친 줄의 「내려놓기」 — status dropped, 영수증에 되돌리기 */
  dropGoal(goal: Goal): Promise<void>;
  undoDrop(): Promise<void>;
  /** 펼친 줄의 「묶기」 — OTTO 가 권한 위 목표에 묶는다 */
  bind(goal: Goal, parentId: string): Promise<void>;
  setEdit(e: EditState | null): void;
  /** 「저장」: 글이 바뀌었으면 세는 법 초안을 받아 확인 줄로, 아니면(또는 확인 줄의 「맞아요」) 바뀐 칸만 PATCH */
  saveEdit(): Promise<void>;
  /** 고치는 칸의 「내려놓기」 */
  drop(): Promise<void>;
  /** 「지우기」 — 처음 누르면 확인을 묻고, 확인 뒤 DELETE */
  remove(): Promise<void>;
  setLife(e: LifeEdit | null): void;
  saveLife(): Promise<void>;
}

export function planActions(
  api: Pick<PlanApi, "draft" | "create" | "patchGoal" | "removeGoal" | "saveLife" | "goalTodos">,
  o: {
    overview: () => PlanOverview | null;
    add: (slot: Slot) => AddState;
    setAdd: (slot: Slot, s: AddState) => void;
    edit: () => EditState | null;
    setEdit: (e: EditState | null) => void;
    life: () => LifeEdit | null;
    setLife: (e: LifeEdit | null) => void;
    ui: () => PlanUi;
    setUi: (u: PlanUi) => void;
    reload: () => Promise<void> | void;
    onError: (e: unknown) => void;
  },
): PlanActions {
  const patchUi = (p: Partial<PlanUi>) => o.setUi({ ...o.ui(), ...p });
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
    select(goal) {
      const cur = o.ui().selected;
      if (!goal || cur === goal.id) {
        patchUi({ selected: null, touch: null });
        return;
      }
      patchUi({ selected: goal.id, touch: null });
      api.goalTodos(goal.id, { start: goal.periodStart, end: goal.periodEnd }).then(
        (todos) => {
          if (o.ui().selected === goal.id) patchUi({ touch: todos });
        },
        () => {
          if (o.ui().selected === goal.id) patchUi({ touch: [] });
        },
      );
    },
    openAdd(slot) {
      const prev = o.ui().adding;
      if (prev && prev !== slot) o.setAdd(prev, IDLE);
      if (slot) o.setAdd(slot, { step: "text", text: "" });
      // 더하기를 열면 켠 줄기를 푼다
      patchUi({ adding: slot, fixing: false, ...(slot ? { selected: null, touch: null } : {}) });
    },
    setAdd: o.setAdd,
    setFixing: (on) => patchUi({ fixing: on }),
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
        patchUi({ adding: null, fixing: false, fresh: r.goal.id });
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
    async dropGoal(goal) {
      try {
        await api.patchGoal(goal.id, { status: "dropped" });
        patchUi({ dropped: { id: goal.id, text: goal.text }, selected: o.ui().selected === goal.id ? null : o.ui().selected });
        await o.reload();
      } catch (e) {
        o.onError(e);
      }
    },
    async undoDrop() {
      const d = o.ui().dropped;
      if (!d) return;
      try {
        await api.patchGoal(d.id, { status: "active" });
        patchUi({ dropped: null });
        await o.reload();
      } catch (e) {
        o.onError(e);
      }
    },
    async bind(goal, parentId) {
      try {
        await api.patchGoal(goal.id, { parentId });
        await o.reload();
      } catch (e) {
        o.onError(e);
      }
    },
    setEdit(e) {
      // 고치기를 열면 다른 목표의 켠 줄기를 푼다(고치는 칸이 흐림 속에 열리지 않게)
      const sel = o.ui().selected;
      if (e && sel && sel !== e.goalId) patchUi({ selected: null, touch: null });
      o.setEdit(e);
    },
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

// ── 그림 조각 ─────────────────────────────

/** 줄기 마디(목표 줄 왼쪽 가장자리). 선이 없는 목표는 빈 고리 */
function Node({ id, stems, lit }: { id: string; stems: StemMap; lit: boolean }) {
  const lane = stems.lane.get(id);
  const lined = lane !== undefined;
  return (
    <span
      className={`plan-node${lined ? "" : " plan-node--loose"}${lit ? " plan-node--lit" : ""}`}
      data-node={id}
      data-lane={lined ? lane : undefined}
      style={{ "--x": `${lined ? laneX(lane) : LOOSE_X}px` } as CSSProperties}
      aria-hidden="true"
    />
  );
}

/** 세는 꼴 숫자: 「3/4」(serif). 단위는 작게 */
function Count({ g, size = "lead" }: { g: Goal; size?: "lead" | "small" }) {
  const p = progressParts(g);
  if (!p) return null;
  return (
    <span className={`plan-count plan-count--${size}${reached(g) ? " plan-count--done" : ""}${g.progress.kind === "count" && g.progress.over ? " plan-count--over" : ""}`} aria-label={`${g.progress.kind === "count" ? g.progress.text : ""}`}>
      {p[0]}
      <span className="plan-count__slash">/</span>
      {p[1]}
      {p[2] ? <span className="plan-count__unit">{p[2]}</span> : null}
    </span>
  );
}

/** 열두 달 띠: 달마다 한 만큼 먹이 짙어진다. 안 온 달은 빈 칸, 이번 달은 인주 밑점 */
function Band({ g, beats, today }: { g: Goal; beats: (number | null)[] | undefined; today: string }) {
  const t = useT();
  const cells = yearBand(g, beats, today);
  return (
    <div className="plan-band" role="img" aria-label={`${t("plan.yearBand")}${g.progress.kind === "count" ? ` · ${g.progress.text}` : ""}`}>
      {cells.map((c) => (
        <span key={c.month} className={`plan-band__cell${c.now ? " plan-band__cell--now" : ""}`} data-shade={c.shade}>
          <i />
          <span className="plan-band__m">{c.month === 1 || c.month === 12 || c.now ? c.month : ""}</span>
        </span>
      ))}
    </div>
  );
}

/** 세는 법을 고치는 줄(더하기 확인 줄·목표 고치기에 같이 쓴다) */
function MeasureFix({
  measure,
  onTarget,
  onCheck,
  parents,
  parentId,
  onParent,
  suggested,
}: {
  measure: EditState["measure"];
  onTarget: (n: number) => void;
  onCheck: (on: boolean) => void;
  parents: Goal[];
  parentId: string | null;
  onParent: (id: string | null) => void;
  suggested?: string | null;
}) {
  const t = useT();
  const count = !isCheck(measure);
  return (
    <div className="plan-fix">
      {count && (
        <div className="plan-fix__target">
          <Field label={t("plan.targetNumber")} type="number" inputMode="decimal" value={String(measure.target)} onChange={(v) => onTarget(Number(v))} />
        </div>
      )}
      <WordLinks items={[{ label: t("plan.notCountable"), current: !count, onClick: () => onCheck(count) }]} />
      {parents.length > 0 && (
        <div className="plan-fix__parents">
          <p className="t-label">{t("plan.parentGoal")}</p>
          <WordLinks
            items={[
              ...parents.map((p) => ({ label: p.text, current: parentId === p.id, suggested: suggested === p.id && parentId !== p.id, onClick: () => onParent(p.id) })),
              { label: t("plan.noParent"), current: parentId === null, onClick: () => onParent(null) },
            ]}
          />
        </div>
      )}
    </div>
  );
}

/** 「+ 이번 주 목표」 → 밑줄 입력 → OTTO 가 세는 법을 되묻는 줄 */
function AddLine({ ov, slot, s, ui, act }: { ov: PlanOverview; slot: Slot; s: AddState; ui: PlanUi; act: PlanActions }) {
  const t = useT();
  const label = t("plan.goalOf", { label: blockLabel(ov, slot) });
  const open = ui.adding === slot && s.step !== "idle" && s.step !== "saved";
  if (!open)
    return (
      <button type="button" className="plan-add t-ui" onClick={() => act.openAdd(slot)} data-add={slot}>
        <span className="plan-add__plus" aria-hidden="true">
          +
        </span>
        {label}
      </button>
    );
  if (s.step === "text")
    return (
      <div className="plan-adding" data-adding={slot}>
        <Field label={label} serif autoFocus value={s.text} onChange={(x) => act.setAdd(slot, { step: "text", text: x })} onSubmit={(x) => void act.draft(slot, x)} />
        <WordLinks items={[{ label: s.busy ? t("plan.ottoReading") : t("plan.next"), seal: true, disabled: !!s.busy || !s.text.trim(), onClick: () => void act.draft(slot, s.text) }, { label: t("plan.stop"), onClick: () => act.openAdd(null) }]} />
      </div>
    );
  if (s.step !== "confirm") return null;
  const level = slotLevel(slot);
  const parents = parentChoices(ov, level);
  const parent = parents.find((p) => p.id === s.parentId);
  const over = willOverCap(ov, slot);
  const count = (slotView(ov, slot)?.count ?? 0) + 1;
  return (
    <div className="plan-adding" data-confirm={slot}>
      <p className="t-lead plan-adding__text">{s.text}</p>
      <Lead
        after={
          <>
            {ui.fixing && (
              <MeasureFix
                measure={s.measure}
                onTarget={(n) => act.setAdd(slot, withTarget(s, n))}
                onCheck={(on) => act.setAdd(slot, withCheck(s, on))}
                parents={parents}
                parentId={s.parentId}
                onParent={(id) => act.setAdd(slot, withParent(s, id))}
                suggested={s.suggestedParent}
              />
            )}
            {over && <p className="t-caption t-seal plan-adding__cap">{t("plan.overCapAdd", { label: blockLabel(ov, slot), word: countWord(count) })}</p>}
            <WordLinks
              items={[
                { label: t("plan.yes"), seal: true, disabled: !!s.busy, onClick: () => void act.confirm(slot) },
                ...(ui.fixing ? [] : [{ label: t("plan.fixIt"), onClick: () => act.setFixing(true) }]),
                { label: t("plan.stop"), onClick: () => act.openAdd(null) },
              ]}
            />
          </>
        }
      >
        {[t("plan.willCount", { explain: s.explain }), parent ? t("plan.willBind", { text: parent.text }) : parents.length ? t("plan.noParentLine") : undefined]}
      </Lead>
    </div>
  );
}

/** 목표 고치기(펼친 줄 「고치기」) */
function EditForm({ ov, e, act }: { ov: PlanOverview; e: EditState; act: PlanActions }) {
  const g = goalsOnPage(ov).find((x) => x.id === e.goalId);
  const t = useT();
  const parents = g ? editParentChoices(ov, g) : [];
  if (e.step === "confirm")
    return (
      <div className="plan-edit" data-edit={e.goalId}>
        <p className="t-lead plan-adding__text">{e.text}</p>
        <Lead after={<WordLinks items={[{ label: t("plan.yes"), seal: true, disabled: !!e.busy, onClick: () => void act.saveEdit() }, { label: t("plan.stop"), onClick: () => act.setEdit(null) }]} />}>
          {[t("plan.recount", { explain: e.explain }), undefined]}
        </Lead>
      </div>
    );
  return (
    <div className="plan-edit" data-edit={e.goalId}>
      <Field label={t("plan.goalSentence")} serif value={e.text} onChange={(x) => act.setEdit({ ...e, text: x })} onSubmit={() => void act.saveEdit()} note={e.explain} />
      <MeasureFix
        measure={e.measure}
        onTarget={(n) => act.setEdit(editTarget(e, n))}
        onCheck={(on) => act.setEdit(editCheck(e, on))}
        parents={parents}
        parentId={e.parentId}
        onParent={(id) => act.setEdit(editParent(e, id))}
      />
      <WordLinks
        items={[
          { label: t("plan.save"), seal: true, disabled: !!e.busy, onClick: () => void act.saveEdit() },
          { label: t("plan.stop"), onClick: () => act.setEdit(null) },
          { label: t("plan.letGo"), disabled: !!e.busy, onClick: () => void act.drop() },
          { label: e.sure === "remove" ? t("plan.reallyDelete") : t("plan.delete"), seal: e.sure === "remove", disabled: !!e.busy, onClick: () => void act.remove() },
        ]}
      />
    </div>
  );
}

/** 켠 목표 아래 「닿아 있는 것」 */
function Touch({ ov, g, beats, ui, stems, act }: { ov: PlanOverview; g: Goal; beats: (number | null)[] | undefined; ui: PlanUi; stems: StemMap; act: PlanActions }) {
  const days = g.level === "week" ? touchedDays(beats, { start: g.periodStart }) : null;
  const loose = !stems.up.has(g.id) && g.level !== "year";
  const sp = loose ? suggestParent(g.text, parentChoices(ov, g.level)) : null;
  const spGoal = sp ? goalsOnPage(ov).find((x) => x.id === sp) : null;
  const t = useT();
  const todos = ui.touch;
  return (
    <div className="plan-touch" data-touch={g.id}>
      <p className="t-label plan-touch__head">{t("plan.touching")}</p>
      {days && <p className="t-caption plan-touch__days">{t("plan.touchedDays", { days })}</p>}
      {todos && todos.length > 0 && (
        <ul className="plan-touch__todos">
          {todos.slice(0, 6).map((x) => (
            <li key={x.id} className={`t-body plan-touch__todo${x.status === "done" ? " plan-touch__todo--done" : ""}`}>
              <span className="plan-touch__ring" aria-hidden="true" />
              <span className="plan-touch__title">{x.title}</span>
            </li>
          ))}
        </ul>
      )}
      {todos && todos.length === 0 && !days && <p className="t-caption">{t("plan.noTouchedTodos")}</p>}
      {spGoal && <Lead after={<WordLinks items={[{ label: t("plan.bind"), seal: true, onClick: () => void act.bind(g, spGoal.id) }, { label: t("plan.stop"), onClick: () => act.select(null) }]} />}>{[t("plan.bindAsk", { text: spGoal.text }), undefined]}</Lead>}
      <WordLinks
        items={[
          { label: t("plan.edit"), onClick: () => act.setEdit(startEdit(g)) },
          ...(g.level !== "year" ? [{ label: t("plan.pickParent"), onClick: () => act.setEdit(startEdit(g)) }] : []),
          { label: t("plan.letGo"), onClick: () => void act.dropGoal(g) },
        ]}
      />
    </div>
  );
}

interface BodyCtx {
  ov: PlanOverview;
  beats: Beats;
  today: string;
  stems: StemMap;
  chain: Set<string> | null;
  ui: PlanUi;
  edit: EditState | null;
  projects: Map<string, GoalProject[]>;
  act: PlanActions;
  /** 안 끝낸 지난 주·달 돌아보기 */
  pending: PendingReviewRef[];
}

/** 목표 한 줄(층마다 조판이 다르다: 주 lead + 점 줄, 달 title + 주 눈금 진척 선, 해 title + 열두 달 띠) */
function GoalItem({ g, c }: { g: Goal; c: BodyCtx }) {
  const t = useT();
  const lit = !!c.chain?.has(g.id);
  const selected = c.ui.selected === g.id;
  const done = reached(g);
  const check = checkGoal(g);
  const beats = c.beats[g.id];
  const editing = c.edit?.goalId === g.id;
  const up = parentLine(c.ov, g);
  const n = counts(g);
  const textCls = g.level === "week" ? "t-lead" : "t-title";
  const sentence = (
    <button type="button" className="plan-goal__line" onClick={() => c.act.select(g)} aria-expanded={selected}>
      <span className={`${textCls} plan-goal__text`}>
        <span className="plan-goal__strike">{g.text}</span>
      </span>
    </button>
  );
  const body = (
    <div
      className={`plan-goal plan-goal--${g.level}${done ? " plan-goal--done" : ""}${n?.over ? " plan-goal--over" : ""}${c.ui.fresh === g.id ? " d-fresh" : ""}`}
      data-goal={g.id}
      data-lit={lit ? "" : undefined}
      data-selected={selected ? "" : undefined}
      data-editing={editing ? "" : undefined}
    >
      {editing && c.edit ? (
        // 고치는 동안에는 문장 줄 자리가 Field 가 된다(같은 문장·세는 법을 두 번 보이지 않게)
        <EditForm ov={c.ov} e={c.edit} act={c.act} />
      ) : (
        <>
          <div className="plan-goal__head">
            {check && (
              <button type="button" className={`plan-ring${g.status === "done" ? " plan-ring--done" : ""}`} aria-pressed={g.status === "done"} aria-label={g.status === "done" ? t("plan.undoDone") : t("plan.markDone")} onClick={() => void c.act.check(g)} data-check={g.id} />
            )}
            {sentence}
            {g.level === "year" && n && <Count g={g} size="small" />}
          </div>
          {g.level === "week" && n && (
            <div className="plan-goal__dots">
              {weekDots(beats) ? <DotRow filled={weekDots(beats)!} week {...dayProp(todayIndex({ start: g.periodStart, end: g.periodEnd }, c.today))} label={t("plan.dotsLabel", { text: g.progress.kind === "count" ? g.progress.text : "" })} /> : <span />}
              <Count g={g} />
            </div>
          )}
          {g.level === "month" && n && (
            <div className="plan-goal__progress">
              <Progress value={Math.min(n.current, n.target)} max={n.target} ticks={beats?.length ?? 4} count={false} label={g.progress.kind === "count" ? g.progress.text : t("plan.ofTarget", { current: n.current, target: n.target })} />
              <Count g={g} />
            </div>
          )}
          {g.level === "year" && n && <Band g={g} beats={beats} today={c.today} />}
          <p className="t-caption plan-goal__how">
            <button type="button" className="plan-goal__explain" onClick={() => c.act.setEdit(startEdit(g))}>
              {g.explain}
            </button>
          </p>
          {g.obstacle && <p className="t-caption plan-goal__obstacle">{obstacleLine(g.obstacle)}</p>}
          {up && <p className="t-caption plan-goal__up">{up}</p>}
          {g.level === "month" &&
            (c.projects.get(g.id) ?? []).map((p) => (
              <p key={p.id} className="t-body plan-goal__project">
                <span className="plan-goal__pname">{p.name}</span>
                {p.line ? ` — ${p.line}` : ""}
              </p>
            ))}
        </>
      )}
      {selected && !editing && <Touch ov={c.ov} g={g} beats={beats} ui={c.ui} stems={c.stems} act={c.act} />}
    </div>
  );
  return (
    <li className={`plan-goals__item plan-goals__item--${g.level}`}>
      <Node id={g.id} stems={c.stems} lit={lit} />
      <SwipeRow left={{ label: t("plan.letGo"), onAct: () => void c.act.dropGoal(g) }}>{body}</SwipeRow>
    </li>
  );
}

const dayProp = (i: number | undefined): { today?: number } => (i === undefined ? {} : { today: i });

function GoalLayer({ slot, v, add, c }: { slot: Slot; v: LevelView; add: AddState; c: BodyCtx }) {
  const t = useT();
  const level = slotLevel(slot);
  const review = slot === "nextYear" ? null : reviewHash(level, v.period.start);
  // 안 끝낸 지난 주·달이 있으면 층 머리 링크가 그리로 간다(인주 점) — 끝나는 날이면 이번 것(인주 점)
  const late = slot === "week" || slot === "month" ? c.pending.find((p) => p.level === slot) : undefined;
  const link = late
    ? { label: slot === "week" ? t("plan.reviewLastWeek") : t("plan.reviewLastMonth"), href: reviewHash(late.level, late.periodStart) ?? review ?? "", dot: true }
    : review
      ? { label: t("plan.review"), href: review, dot: reviewDue(level, v.period, c.today) }
      : null;
  const title = blockLabel(c.ov, slot);
  return (
    <section className={`plan-layer plan-layer--${slot}`} data-layer={slot} id={`plan-layer-${slot}`} aria-label={title}>
      <Chapter
        title={title}
        meta={periodLine(level, v.period, c.today)}
        {...(link ? { link } : {})}
      >
        {v.goals.length > 0 && (
          <ul className="plan-goals">
            {v.goals.map((g) => (
              <GoalItem key={g.id} g={g} c={c} />
            ))}
          </ul>
        )}
        <AddLine ov={c.ov} slot={slot} s={add} ui={c.ui} act={c.act} />
        {v.overCap && <Lead>{[capSentence(title, v.count), undefined]}</Lead>}
      </Chapter>
    </section>
  );
}

function LifeLayer({ c, life }: { c: BodyCtx; life: LifeEdit | null }) {
  const lp = c.ov.life;
  const lit = !!c.chain?.has(LIFE_NODE);
  const s = lifeSentences(lp.direction);
  if (life) return <LifeForm life={life} act={c.act} />;
  const t = useT();
  const empty = !lp.direction.trim() && lp.areas.length === 0;
  return (
    <section className="plan-layer plan-layer--life" data-layer="life" id="plan-layer-life" aria-label={t("plan.life")} data-lit={lit ? "" : undefined}>
      <p className="t-label plan-life__eyebrow">{t("plan.life")}</p>
      {empty ? (
        <EmptyLine sentence={t("plan.lifeAsk")} action={<WordLinks items={[{ label: t("plan.buildByInterview"), href: INTERVIEW_HASH }, { label: t("plan.writeMyself"), onClick: () => c.act.setLife(startLifeEdit(lp)) }]} />} />
      ) : (
        <>
          <div className="plan-life__direction">
            {c.stems.lanes > 0 && (
              <span
                className={`plan-node plan-node--life${lit ? " plan-node--lit" : ""}`}
                data-node={LIFE_NODE}
                style={{ "--x": `${laneX(2)}px`, "--w": `${laneX(0) - laneX(2)}px` } as CSSProperties}
                aria-hidden="true"
              />
            )}
            {s.big.map((x, i) => (
              <p key={i} className="t-display plan-life__big">
                {x}
              </p>
            ))}
            {s.rest && <p className="t-lead plan-life__rest">{s.rest}</p>}
          </div>
          {lp.areas.length > 0 && (
            <dl className="plan-life__areas">
              {lp.areas.map((a) => (
                <div key={a.id} className="plan-life__area">
                  <dt className="t-label">{a.name}</dt>
                  <dd className="t-lead">{a.vision}</dd>
                </div>
              ))}
            </dl>
          )}
          <WordLinks className="plan-life__links" items={[{ label: t("plan.edit"), onClick: () => c.act.setLife(startLifeEdit(lp)) }, { label: t("plan.rebuildByInterview"), href: INTERVIEW_HASH }]} />
        </>
      )}
    </section>
  );
}

function LifeForm({ life, act }: { life: LifeEdit; act: PlanActions }) {
  const t = useT();
  const problem = lifeProblem(life);
  const set = (p: Partial<LifeEdit>) => act.setLife({ ...life, ...p });
  return (
    <section className="plan-layer plan-layer--life plan-life--edit" data-layer="life" id="plan-layer-life" aria-label={t("plan.editLife")} data-life-edit>
      <p className="t-label plan-life__eyebrow">{t("plan.life")}</p>
      <Field label={t("plan.direction")} serif multiline value={life.direction} onChange={(x) => set({ direction: x })} />
      {life.areas.map((a, i) => (
        <div key={i} className="plan-life__edit-area">
          <Field label={t("plan.area")} value={a.name} onChange={(v) => set({ areas: life.areas.map((x, j) => (j === i ? { ...x, name: v } : x)) })} />
          <Field label={t("plan.areaVision", { area: a.name || t("plan.thisArea") })} serif value={a.vision} onChange={(v) => set({ areas: life.areas.map((x, j) => (j === i ? { ...x, vision: v } : x)) })} />
          <WordLinks items={[{ label: t("plan.removeArea"), onClick: () => set({ areas: life.areas.filter((_, j) => j !== i) }) }]} />
        </div>
      ))}
      {problem && <p className="t-caption t-seal">{problem}</p>}
      <WordLinks
        items={[
          { label: t("plan.save"), seal: true, disabled: !!life.busy || !!problem, onClick: () => void act.saveLife() },
          ...(life.areas.length < MAX_AREAS ? [{ label: t("plan.addArea"), onClick: () => set({ areas: [...life.areas, { name: "", vision: "" }] }) }] : []),
          { label: t("plan.stop"), onClick: () => act.setLife(null) },
        ]}
      />
    </section>
  );
}

/** 줄기 선(왼쪽 가장자리). 마디 자리를 재서 1px 선으로 잇는다: 자기 lane 으로 곧게 올라가 위 목표 높이에서 그 마디 쪽으로 꺾인다.
 *  같은 높이로 가는 선은 한 lane 에 겹쳐 한 줄기가 된다. 켠 줄기는 인주로, 아래에서 위로 단마다 150ms 차로 그려진다 */
function StemLines({ stems, chain, paper, version }: { stems: StemMap; chain: Set<string> | null; paper: React.RefObject<HTMLDivElement | null>; version: string }) {
  type Seg = { id: string; d: string; len: number; step: number };
  const [segs, setSegs] = useState<Seg[]>([]);
  const [h, setH] = useState(0);
  const measure = useCallback(() => {
    const root = paper.current;
    if (!root) return;
    const box = root.getBoundingClientRect();
    const ys = new Map<string, number>();
    for (const el of root.querySelectorAll<HTMLElement>("[data-node]")) {
      const r = el.getBoundingClientRect();
      ys.set(el.dataset.node!, Math.round(r.top + r.height / 2 - box.top) + 0.5);
    }
    const out: Seg[] = [];
    for (const [child, parent] of stems.up) {
      const y1 = ys.get(child);
      const y2 = ys.get(parent);
      const lane = stems.lane.get(child);
      if (y1 === undefined || y2 === undefined || lane === undefined) continue;
      const x1 = laneX(lane) + 0.5;
      const x2 = (parent === LIFE_NODE ? laneX(2) : laneX(stems.lane.get(parent) ?? lane)) + 0.5;
      const el = root.querySelector<HTMLElement>(`[data-goal="${CSS.escape(child)}"]`);
      const level = el?.className.match(/plan-goal--(week|month|year)/)?.[1] ?? "year";
      out.push({ id: child, d: `M${x1} ${y1}V${y2}H${x2}`, len: Math.abs(y2 - y1) + Math.abs(x2 - x1), step: level === "week" ? 0 : level === "month" ? 1 : 2 });
    }
    setSegs(out);
    setH(root.scrollHeight);
  }, [paper, stems]);
  useLayoutEffect(() => {
    measure();
  }, [measure, version]);
  useEffect(() => {
    const root = paper.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(root);
    return () => ro.disconnect();
  }, [paper, measure]);
  const lit = (s: Seg) => !!chain?.has(s.id);
  return (
    <svg className={`plan-stems${chain ? " plan-stems--lit" : ""}`} width="36" height={h || 1} aria-hidden="true">
      {/* 켜지 않은 선을 먼저, 켠 선은 위에(겹친 줄기 위로 인주가 보이게) */}
      {[...segs.filter((s) => !lit(s)), ...segs.filter(lit)].map((s) => {
        const on = lit(s);
        return (
          <path
            key={`${s.id}-${on ? "on" : "off"}`}
            className={`plan-stem${on ? " plan-stem--lit" : ""}`}
            d={s.d}
            data-stem={s.id}
            style={on ? ({ "--len": s.len, "--step": s.step } as CSSProperties) : undefined}
          />
        );
      })}
    </svg>
  );
}

export interface PlanBodyProps {
  view: PlanOverview;
  beats?: Beats;
  add: AddMap;
  board: ProjectBoard | null;
  act: PlanActions;
  ui?: PlanUi;
  edit?: EditState | null;
  life?: LifeEdit | null;
  /** 고도 눈금의 지금 칸 */
  altitude?: Altitude;
  onTurn?: (a: Altitude) => void;
  /** 안 끝낸 지난 주·달 돌아보기 */
  pending?: PendingReviewRef[];
  /** 계획 손질(처음부터 다시 · 지난 계획 — O-41). 없으면 손질 줄을 그리지 않는다 */
  upkeep?: UpkeepState;
  up?: UpkeepActions;
  /** 폰: 고도 눈금을 오른쪽 단 대신 위에 붙는 가로 낱말 줄로(O-48 — 본문 폭을 비운다) */
  phone?: boolean;
}

/** 계획 지면(상태 없음) */

export function PlanBody({ view, beats = {}, add, board, act, ui = emptyUi(), edit = null, life = null, altitude = "week", onTurn = () => {}, pending = [], upkeep, up, phone = false }: PlanBodyProps) {
  const t = useT();
  const resumeSub = t("plan.resumeSub");
  const paper = useRef<HTMLDivElement>(null);
  const stems = useMemo(() => stemsOf(view), [view]);
  const chain = ui.selected ? chainOf(stems, ui.selected) : null;
  const projects = useMemo(() => projectsByGoal(board), [board]);
  const today = view.date;
  const c: BodyCtx = { ov: view, beats, today, stems, chain, ui, edit, projects, act, pending };
  const empty = planEmpty(view) && ui.adding === null && !life;
  // 목표만 비었을 때(인생 층은 있음): 층들 위에 인터뷰 권함 한 자리 + 계획 손질 줄을 바로 아래로(O-42 — 맨 아래까지 내려가지 않게)
  const noGoals = !empty && goalsOnPage(view).length === 0 && ui.adding === null && !life && !edit;
  // 마치지 않은 인터뷰가 있으면 처음부터가 아니라 이어서(인터뷰 화면은 마지막 것을 이어 연다)
  const resume = !!upkeep && interviewOpen(upkeep);
  const interviewButton = <Button onClick={() => (location.hash = INTERVIEW_HASH)}>{resume ? t("plan.resumeInterview") : t("plan.startInterview")}</Button>;
  const upkeepLine = upkeep && up && showUpkeep(upkeep, empty) ? <PlanUpkeep s={upkeep} act={up} empty={empty} /> : null;
  const scale = (
    <aside className="plan-scale" aria-label={t("plan.altitude")}>
      <Scale items={ALTITUDES} value={altitude} onChange={onTurn} label={t("plan.altitudeScale")} orientation={phone ? "horizontal" : "vertical"} />
    </aside>
  );
  const version = `${JSON.stringify(view)}|${ui.selected}|${ui.adding}|${ui.fixing}|${edit?.goalId ?? ""}|${edit?.step ?? ""}|${life ? 1 : 0}|${Object.keys(beats).length}|${ui.touch?.length ?? -1}`;
  return (
    <div className={`plan${chain ? " plan--lit" : ""}${phone ? " plan--phone" : ""}`} data-plan>
      {phone && !empty && scale}
      <div className="plan-paper" ref={paper}>
        {!empty && <StemLines stems={stems} chain={chain} paper={paper} version={version} />}
        <header className="plan-head">
          <p className="t-label">{t("plan.plan")}</p>
          <p className="t-caption plan-head__date">{t("plan.headDate", { month: monthWord(Number(today.slice(5, 7))), day: Number(today.slice(8, 10)) })}</p>
        </header>
        {empty ? (
          <section className="plan-empty" data-empty>
            <EmptyLine
              big
              sentence={t("plan.whereTo")}
              sub={resume ? resumeSub : t("plan.emptySub")}
              action={
                <>
                  {interviewButton}
                  <WordLinks items={[{ label: t("plan.weekFirst"), onClick: () => act.openAdd("week") }]} />
                </>
              }
            />
          </section>
        ) : (
          noGoals && (
            <>
              <section className="plan-empty plan-empty--goals" data-empty="goals">
                <EmptyLine sentence={t("plan.noGoals")} sub={resume ? resumeSub : t("plan.noGoalsSub")} action={interviewButton} />
              </section>
              {upkeepLine}
            </>
          )
        )}
        {!empty && (
          <div className="plan-layers d-enter">
            {layersOf(view).map((l, i) =>
              l === "life" ? (
                <LifeLayer key={l} c={c} life={life} />
              ) : (
                <div key={l} style={{ "--i": i } as CSSProperties}>
                  <GoalLayer slot={l} v={slotView(view, l)!} add={add[l]} c={c} />
                </div>
              ),
            )}
          </div>
        )}
        {!noGoals && upkeepLine}
        {ui.dropped && (
          <div className="plan-receipt">
            <Receipt what={t("plan.dropped")} where={ui.dropped.text} onUndo={() => void act.undoDrop()} />
          </div>
        )}
        {upkeep?.receipt && up && (
          <div className="plan-receipt" data-reset-receipt>
            <Receipt what={t("plan.archived")} where={upkeep.receipt.label} onUndo={() => void up.undo()} />
          </div>
        )}
      </div>
      {!phone && !empty && scale}
    </div>
  );
}

// ── 화면 ─────────────────────────────

/** 계획이 열려 있는 동안 목표·기록·할 일 변경과 돌아오기에 다시 읽기(G3-2) */
export function planLive(o: { reload: () => unknown } & Pick<LiveOptions, "target" | "visibility" | "setTimer" | "clearTimer" | "wait">): LiveRefresh {
  const { reload, ...rest } = o;
  return liveRefresh({ ...rest, types: PLAN_LIVE, run: reload });
}

/**
 * 계획 화면을 그리기 전에 한꺼번에 받을 것: 개요 + 지금 계획 셈(마치지 않은 인터뷰) + 지난 계획.
 * 셈을 따로 받았을 때는 「OTTO 와 인터뷰로 세우기」가 먼저 그려졌다가 셈이 오면 「인터뷰 이어서 하기」로 바뀌어
 * 화면이 한 번 튀었다(운영 0.7초쯤). 셈·지난 계획이 실패하면 null — 개요만으로도 계획은 보인다. 개요가 실패하면 던진다.
 * 지금 계획 셈: 목표가 없어도 인생 층·인터뷰 초안이 있으면 「계획 처음부터 다시」를 놓고, 마치지 않은 인터뷰는 「이어서 하기」로(O-42).
 * 지난 계획: 있으면 빈 계획에서도 「지난 계획」 낱말을 놓는다(O-41).
 */
export async function loadPlan(api: Pick<PlanApi, "overview" | "resetPreview" | "archives">): Promise<{ view: PlanOverview; current: ResetPreview | null; archives: PlanArchive[] | null }> {
  const current = api.resetPreview().catch(() => null);
  const archives = api.archives().then((r) => r.archives, () => null);
  const view = await api.overview();
  return { view, current: await current, archives: await archives };
}

/** 지금 보는 층(화면 높이 40% 줄에 걸친 층) */
function useAltitude(on: boolean, version: string): [Altitude, (a: Altitude) => void] {
  const [alt, setAlt] = useState<Altitude>("week");
  useEffect(() => {
    if (!on || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setAlt(altitudeOf((e.target as HTMLElement).dataset.layer as LayerId));
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    for (const el of document.querySelectorAll<HTMLElement>("[data-plan] [data-layer]")) io.observe(el);
    return () => io.disconnect();
  }, [on, version]);
  const turn = (a: Altitude) => {
    setAlt(a);
    const id = a === "year" ? "plan-layer-year" : `plan-layer-${a}`;
    document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  };
  return [alt, turn];
}

export function PlanScreen({ onError = () => {}, api = planApi }: { onError?: (e: unknown) => void; api?: PlanApi }) {
  const [view, setView] = useState<PlanOverview | null>(null);
  const [beats, setBeats] = useState<Beats>({});
  const [board, setBoard] = useState<ProjectBoard | null>(null);
  const [pending, setPending] = useState<PendingReviewRef[]>([]);
  const [add, setAddMap] = useState<AddMap>(emptyAdd);
  const [edit, setEditState] = useState<EditState | null>(null);
  const [life, setLifeState] = useState<LifeEdit | null>(null);
  const [ui, setUiState] = useState<PlanUi>(emptyUi);
  const [upkeep, setUpkeepState] = useState<UpkeepState>(emptyUpkeep);
  const upkeepRef = useRef(upkeep);
  upkeepRef.current = upkeep;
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
  const uiRef = useRef(ui);
  uiRef.current = ui;

  const reload = useCallback(async () => {
    try {
      const { view: ov, current, archives } = await loadPlan(api);
      upkeepRef.current = { ...upkeepRef.current, ...(current ? { current } : {}), ...(archives ? { archives } : {}) };
      setUpkeepState(upkeepRef.current);
      setView(ov);
    } catch (e) {
      err.current(e);
    }
    // 눈금 칸·프로젝트 한 줄은 없어도 계획은 보인다
    api.beats().then((r) => setBeats(r.beats), () => {});
    api.board().then(setBoard, () => {});
    api.pendingReviews().then((r) => setPending(r.pending), () => {});
  }, [api]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const r = planLive({ reload });
    return () => r.stop();
  }, [reload]);

  // 방금 넣은 목표의 인주 물은 4초 뒤 걷는다
  useEffect(() => {
    if (!ui.fresh) return;
    const t = setTimeout(() => setUiState((u) => ({ ...u, fresh: null })), 4500);
    return () => clearTimeout(t);
  }, [ui.fresh]);
  // 내려놓기 영수증은 6초
  useEffect(() => {
    if (!ui.dropped) return;
    const t = setTimeout(() => setUiState((u) => ({ ...u, dropped: null })), 6000);
    return () => clearTimeout(t);
  }, [ui.dropped]);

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
        ui: () => uiRef.current,
        setUi: (u) => {
          uiRef.current = u;
          setUiState(u);
        },
        reload,
        onError: (e) => err.current(e),
      }),
    [api, reload],
  );

  const up = useMemo(
    () =>
      upkeepActions(api, {
        get: () => upkeepRef.current,
        set: (s) => {
          upkeepRef.current = s;
          setUpkeepState(s);
        },
        planEmpty: () => !viewRef.current || planEmpty(viewRef.current),
        reload,
        onError: (e) => err.current(e),
      }),
    [api, reload],
  );
  // 처음부터 다시 영수증은 10초
  useEffect(() => {
    if (!upkeep.receipt) return;
    const t = setTimeout(() => up.dismissReceipt(), 10_000);
    return () => clearTimeout(t);
  }, [upkeep.receipt, up]);

  const [altitude, turn] = useAltitude(!!view, view ? `${layersOf(view).join()}|${planEmpty(view)}` : "");
  const phone = useLayout() === "phone";
  if (!view) return <div className="plan plan--loading" aria-busy="true" />;
  return (
    <>
      <PlanBody view={view} beats={beats} add={add} board={board} act={act} ui={ui} edit={edit} life={life} altitude={altitude} onTurn={turn} pending={pending} upkeep={upkeep} up={up} phone={phone} />
      <Sheet open={upkeep.sheet} onClose={up.closeReset} title={resetTitle()} detent="half" halfAt={0.8}>
        <ResetSheetBody preview={upkeep.preview} busy={upkeep.busy} act={up} />
      </Sheet>
    </>
  );
}

/** 계획 자리 안 화면 고르기: #/plan · #/plan/interview · #/plan/review/<level>/<시작일> */
export function PlanSpace({ path, onError, api = planApi }: { path: string[]; onError?: (e: unknown) => void; api?: PlanApi }): ReactNode {
  if (path[0] === "interview") return <InterviewScreen api={api} {...(onError ? { onError } : {})} />;
  if (path[0] === "review") {
    const level = path[1] === "month" ? "month" : "week";
    return <ReviewScreen level={level} {...(path[2] ? { date: path[2] } : {})} {...(onError ? { onError } : {})} />;
  }
  return <PlanScreen api={api} {...(onError ? { onError } : {})} />;
}

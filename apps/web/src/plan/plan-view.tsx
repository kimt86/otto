// 계획 탭 화면(#/plan — U36, docs/frame.md 「계획」·O-17). 계산은 plan-model.ts, 자료는 plan-api.ts.
// 위에서부터 덩어리 넷: 이번 주(처음에 펼침) → 이번 달 → 올해 → 인생. 덩어리 머리는 눌러 펼치고, 주·달 머리에는 「돌아보기」(U36b 화면).
//   - 목표 줄: 셀 수 있으면 「3/4」, 셀 수 없으면 체크 상자(누르면 끝냄·되돌림). 묶인 프로젝트는 줄 아래 「이름, 요즘 상황」 한 줄.
//   - 목표 더하기: 문장 → OTTO 세는 법 한 줄 확인(숫자 고치기·체크로 바꾸기) + 위 목표 묶기 권함 → 「맞아요」 를 눌러야 저장.
//   - 상한을 넘으면 OTTO 한 마디 「… 하나 내려놓을까요?」(막지 않는다 — 저장은 된다).
//   - 인생: 방향 문장 + 영역 모습(숫자 없음), 「인터뷰로 다시 세우기」(#/plan/interview). 인터뷰 확정 전에는 비어 있다.
// 몸(PlanBody)은 상태 없는 부품 — 시험은 DOM 없이 정적 그림으로 보고 단추 일은 planActions 로 본다(NOTES 함정 U37b).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, LinkButton } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import type { ProjectBoard } from "../projects/projects-api.ts";
import { isCheck, planApi, type Goal, type Level, type PlanApi, type PlanOverview } from "./plan-api.ts";
import {
  BLOCK_LABEL,
  BLOCKS,
  capLine,
  confirmState,
  IDLE,
  initialOpen,
  INTERVIEW_HASH,
  lifeEmpty,
  parentChoices,
  periodText,
  progressText,
  projectsByGoal,
  reached,
  reviewHash,
  toggleBlock,
  willOverCap,
  withCheck,
  withParent,
  withTarget,
  type AddState,
  type GoalProject,
} from "./plan-model.ts";
import { InterviewScreen } from "./interview-view.tsx";
import { ReviewScreen } from "./review-view.tsx";
import "./plan.css";

export type AddMap = Record<Level, AddState>;
export const emptyAdd = (): AddMap => ({ week: IDLE, month: IDLE, year: IDLE });

// ── 단추 일(함수 — 시험이 이것을 부른다) ─────────────────────────────

export interface PlanActions {
  toggle(b: (typeof BLOCKS)[number]): void;
  /** 더하기 칸 상태 바꾸기(글 입력·숫자 고치기·위 목표 고르기) */
  setAdd(level: Level, s: AddState): void;
  /** 문장 → 세는 법 초안(아직 저장 안 함) */
  draft(level: Level, text: string): Promise<void>;
  /** 「맞아요」 — 이때만 만들기 API */
  confirm(level: Level): Promise<void>;
  /** 체크 목표 끝냄·되돌림 */
  check(goal: Goal): Promise<void>;
}

export function planActions(
  api: Pick<PlanApi, "draft" | "create" | "patchGoal">,
  o: {
    overview: () => PlanOverview | null;
    add: (level: Level) => AddState;
    setAdd: (level: Level, s: AddState) => void;
    reload: () => Promise<void> | void;
    toggle: (b: (typeof BLOCKS)[number]) => void;
    onError: (e: unknown) => void;
  },
): PlanActions {
  return {
    toggle: o.toggle,
    setAdd: o.setAdd,
    async draft(level, text) {
      const t = text.trim();
      if (!t) return;
      o.setAdd(level, { step: "text", text, busy: true });
      try {
        const d = await api.draft(t, level);
        const ov = o.overview();
        o.setAdd(level, confirmState(t, d, ov ? parentChoices(ov, level) : []));
      } catch (e) {
        o.setAdd(level, { step: "text", text });
        o.onError(e);
      }
    },
    async confirm(level) {
      const s = o.add(level);
      if (s.step !== "confirm" || s.busy) return;
      o.setAdd(level, { ...s, busy: true });
      try {
        const r = await api.create({ text: s.text, level, measure: s.measure, ...(s.parentId ? { parentId: s.parentId } : {}) });
        o.setAdd(level, { step: "saved", text: s.text, goalId: r.goal.id, overCap: r.cap.overCap, count: r.cap.count });
        await o.reload();
      } catch (e) {
        o.setAdd(level, { ...s, busy: false });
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
  };
}

// ── 그림(상태 없음) ─────────────────────────────

function GoalLine({ goal, projects, act }: { goal: Goal; projects: GoalProject[]; act: PlanActions }) {
  const n = progressText(goal);
  const done = reached(goal);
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
      </div>
      {projects.map((p) => (
        <a key={p.id} className="plan-goal__proj" href={`#/workshop/projects/${encodeURIComponent(p.id)}`} data-project={p.id}>
          {p.name}
          {p.line ? `, ${p.line}` : ""}
        </a>
      ))}
    </li>
  );
}

function AddBox({ level, s, ov, act }: { level: Level; s: AddState; ov: PlanOverview; act: PlanActions }) {
  if (s.step === "idle" || s.step === "saved")
    return (
      <div className="plan-add" data-add={s.step}>
        {s.step === "saved" && <p className="plan-muted" data-saved>「{s.text}」을 더했어요.</p>}
        <Button size="sm" variant="ghost" icon="plus" onClick={() => act.setAdd(level, { step: "text", text: "" })}>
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
          void act.draft(level, s.text);
        }}
      >
        <input
          className="plan-input"
          value={s.text}
          placeholder={level === "week" ? "예: 이번 주 운동 4번" : level === "month" ? "예: 이번 달 책 2권" : "예: 올해 책 24권"}
          aria-label={`${BLOCK_LABEL[level]} 목표 문장`}
          onChange={(e) => act.setAdd(level, { step: "text", text: e.target.value })}
        />
        <div className="plan-add__btns">
          <Button size="sm" variant="primary" type="submit" busy={!!s.busy} disabled={!s.text.trim()}>
            세는 법 보기
          </Button>
          <Button size="sm" variant="ghost" onClick={() => act.setAdd(level, IDLE)}>
            그만
          </Button>
        </div>
      </form>
    );
  const parents = parentChoices(ov, level);
  const counted = !isCheck(s.measure);
  return (
    <div className="plan-add plan-add--confirm" data-add="confirm">
      <p className="plan-add__goal">{s.text}</p>
      <p className="plan-otto" data-measure-line>
        <span className="plan-otto__who">OTTO</span> 이렇게 셀게요: {s.explain}
      </p>
      <div className="plan-add__fix">
        {counted && (
          <label className="plan-small">
            목표{" "}
            <input
              className="plan-input plan-input--num"
              type="number"
              min={1}
              value={s.measure.source !== "check" ? s.measure.target : 1}
              onChange={(e) => act.setAdd(level, withTarget(s, Number(e.target.value)))}
            />
          </label>
        )}
        {!isCheck(s.drafted) && (
          <Button size="sm" variant="ghost" onClick={() => act.setAdd(level, withCheck(s, counted))} data-to-check={counted || undefined}>
            {counted ? "셀 수 없음(체크로)" : "다시 세기로"}
          </Button>
        )}
      </div>
      {parents.length > 0 && (
        <div className="plan-add__parents" data-parents>
          <p className="plan-small">위 목표에 묶을까요?</p>
          {parents.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`plan-chip${s.parentId === p.id ? " plan-chip--on" : ""}`}
              aria-pressed={s.parentId === p.id}
              data-parent={p.id}
              onClick={() => act.setAdd(level, withParent(s, s.parentId === p.id ? null : p.id))}
            >
              {p.text}
              {s.suggestedParent === p.id && <span className="plan-chip__tag">권함</span>}
            </button>
          ))}
        </div>
      )}
      {willOverCap(ov, level) && (
        <p className="plan-otto plan-otto--warn" data-cap-warn>
          <span className="plan-otto__who">OTTO</span> {capLine(level, ov.levels[level].count + 1)}
        </p>
      )}
      <div className="plan-add__btns">
        <Button size="sm" variant="primary" icon="check" busy={!!s.busy} onClick={() => void act.confirm(level)} data-yes>
          맞아요
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act.setAdd(level, { step: "text", text: s.text })}>
          다시 쓰기
        </Button>
      </div>
    </div>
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
  open: Set<(typeof BLOCKS)[number]>;
  add: AddMap;
  board: ProjectBoard | null;
  act: PlanActions;
}

export function PlanBody({ view, open, add, board, act }: PlanBodyProps) {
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
                label={BLOCK_LABEL.life}
                open={isOpen}
                onToggle={() => act.toggle("life")}
                tail={
                  <LinkButton size="sm" variant="ghost" href={INTERVIEW_HASH} data-interview>
                    {empty ? "인터뷰로 세우기" : "인터뷰로 다시 세우기"}
                  </LinkButton>
                }
              />
              {isOpen &&
                (empty ? (
                  <p className="plan-muted" data-life-empty>
                    아직 세운 방향이 없어요. 인터뷰에서 OTTO 가 묻고, 고쳐서 확정하면 여기에 놓여요.
                  </p>
                ) : (
                  <div className="plan-life" data-life>
                    {view.life.direction && <p className="plan-life__dir">{view.life.direction}</p>}
                    <ul className="plan-life__areas">
                      {view.life.areas.map((a) => (
                        <li key={a.id} className="plan-life__area" data-area={a.name}>
                          <span className="plan-life__name">{a.name}</span>
                          <span className="plan-life__vision">{a.vision}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </section>
          );
        }
        const lv = view.levels[b];
        const review = reviewHash(b, lv.period.start);
        return (
          <section key={b} className="plan-block" data-block={b} data-open={isOpen}>
            <BlockHead
              label={BLOCK_LABEL[b]}
              sub={periodText(b, lv.period.start, lv.period.end)}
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
                      <GoalLine key={g.id} goal={g} projects={projects.get(g.id) ?? []} act={act} />
                    ))}
                  </ul>
                ) : (
                  <p className="plan-muted">아직 목표가 없어요.</p>
                )}
                {lv.overCap && (
                  <p className="plan-otto plan-otto--warn" data-cap>
                    <span className="plan-otto__who">OTTO</span> {capLine(b, lv.count)}
                  </p>
                )}
                <AddBox level={b} s={add[b]} ov={view} act={act} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ── 상태 든 화면 ─────────────────────────────

export function PlanScreen({ onError = () => {}, api = planApi }: { onError?: (e: unknown) => void; api?: PlanApi }) {
  const [view, setView] = useState<PlanOverview | null>(null);
  const [board, setBoard] = useState<ProjectBoard | null>(null);
  const [open, setOpen] = useState(initialOpen);
  const [add, setAddMap] = useState<AddMap>(emptyAdd);
  // 앱 틀이 그릴 때마다 onError 가 새 함수라 ref 로(NOTES 함정 TabScreen)
  const err = useRef(onError);
  err.current = onError;
  const viewRef = useRef(view);
  viewRef.current = view;
  const addRef = useRef(add);
  addRef.current = add;

  const reload = useCallback(async () => {
    try {
      setView(await api.overview());
    } catch (e) {
      err.current(e);
    }
    // 프로젝트 한 줄은 없어도 계획은 보인다
    api.board().then(setBoard, () => {});
  }, [api]);

  useEffect(() => {
    void reload();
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
        reload,
        toggle: (b) => setOpen((o) => toggleBlock(o, b)),
        onError: (e) => err.current(e),
      }),
    [api, reload],
  );

  if (!view) return <p className="plan-muted plan-pad">계획을 불러오는 중…</p>;
  return <PlanBody view={view} open={open} add={add} board={board} act={act} />;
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

// 계획 상의 도구(F1-3): 대화에서 「이번 주 목표 어때?」「이번 달 식비 얼마야?」에 답하고 목표를 같이 고친다(vision 「계획을 OTTO 와 상의해 세우고 계속 고치며」, O-02).
// 묶음과 등록 자리(모두 setup 에서 tools.registerTools·addTools 만 — agent.core() 를 부르지 않는다, NOTES 함정):
//  - "plan"(modules/plan.ts): goal_list(읽기)·goal_add·goal_update·goal_drop.
//    쓰기는 direct(승인 카드 없음) — 목표는 OTTO 자신의 DB(O-15)이고 내려놓기도 상태만 바꿔 goal_update 로 되살릴 수 있다.
//    한 줄 기록(records 묶음 record_line)과 같은 판단. 감사 로그는 PlanStore 가 actor agent 로 남긴다(docs/open-items/F1-3.md).
//  - review_read(modules/reviews.ts 가 "plan" 묶음에 addTools): 그 기간 돌아보기 초안 요약 — 저장하지 않는다(open 이 아니라 build·find).
//  - "candidates"(modules/candidates.ts): candidate_list(읽기)·candidate_accept·candidate_drop(write → 승인 카드).
//    넣기는 할 일을 만들거나(todos 묶음의 todo_add 가 승인 카드) 기록을 넣고, 버리기는 되돌리는 길이 없어 카드로 올린다.
//  - records_read(modules/record-lines.ts 가 "records" 묶음에 addTools): MCP 의 records_read(mcp/otto-tools.ts)를 그대로 감싼다.
//    기록 레지스트리 앱만 읽는다 — 비밀 보관함은 레지스트리 앱이 아니라 읽히지 않는다(값은 vault_read 만, 감사 vault.read).
// 계획 인터뷰는 도구가 아니라 주소(#/plan/interview) 안내만(PLAN_GUIDE).
import { z } from "zod";
import type { Registered } from "../approvals/service.ts";
import { fail, ottoTool, text, type OttoTool } from "../agent/registry.ts";
import { CandidateError, type Candidate, type CandidateStore } from "../candidates/store.ts";
import { t } from "../i18n.ts";
import { recordsReadTool } from "../mcp/otto-tools.ts";
import { ToolError } from "../mcp/server.ts";
import type { RecordRegistry } from "../records/registry.ts";
import type { RecordStore } from "../records/store.ts";
import { REVIEW_LEVELS, ReviewError, type ReviewLevel, type ReviewService } from "../rhythm/review.ts";
import { isDay, LEVEL_LABEL, LEVELS, periodOf, type Level } from "./period.ts";
import { PlanError, type Goal, type PlanStore } from "./store.ts";

export const PLAN_GROUP = "plan";
export const CANDIDATES_GROUP = "candidates";
export const ACTION_CANDIDATE_ACCEPT = "candidates.accept";
export const ACTION_CANDIDATE_DROP = "candidates.drop";

/** 계획 인터뷰 화면 주소(웹 nav — U36) */
export const PLAN_INTERVIEW_HASH = "#/plan/interview";

export const PLAN_GUIDE = [
  // i18n-ignore — 비서 지시문 조각
  "목표는 올해·이번 달·이번 주 세 층이에요. goal_list 로 층마다 목표·진척(예: 2/4)·세는 법을 보고, 계획을 같이 이야기할 때 그대로 짧게 알려 줘요.",
  // i18n-ignore — 비서 지시문 조각
  "목표 만들기(goal_add)·고치기(goal_update)·내려놓기(goal_drop)는 승인 카드 없이 바로 돼요(OTTO 자신의 계획이라서요) — 사용자가 그렇게 하자고 했을 때만 부르고, 바꾼 것을 한 줄로 알려 줘요.",
  // i18n-ignore — 비서 지시문 조각
  "층마다 권장 상한이 있어요. 넘으면 결과에 나오니 하나를 내려놓을지 물어봐요. 내려놓은 목표는 goal_update status=active 로 되살릴 수 있어요.",
  // i18n-ignore — 비서 지시문 조각
  "주·월 돌아보기는 review_read 로 초안 요약을 봐요(고르기·끝내기는 사용자가 돌아보기 화면에서 해요).",
  // i18n-ignore — 비서 지시문 조각
  `처음부터 계획을 세우고 싶다고 하면 계획 인터뷰 화면(${PLAN_INTERVIEW_HASH})을 열어 보라고 안내해요.`,
].join(" ");

export const CANDIDATES_GUIDE = [
  // i18n-ignore — 비서 지시문 조각
  "후보함에는 들은 대화에서 나온 할 일·약속·기록 후보가 모여요. candidate_list 로 기다리는 후보를 봐요.",
  // i18n-ignore — 비서 지시문 조각
  "넣기(candidate_accept — 할 일이 되거나 기록에 들어가요)·버리기(candidate_drop)는 승인 카드로 올라가요 — 사용자가 승인해야 실행돼요.",
].join(" ");

export const RECORDS_READ_GUIDE =
  // i18n-ignore — 비서 지시문 조각
  "records_read 로 기록(가계부·일기·식사·운동·독서 등)을 읽어요 — app 없이 부르면 앱 목록, app 과 from·to(YYYY-MM-DD)를 주면 그 기간 기록이에요. 가계부를 기간으로 읽으면 지출 합계(범주별)가 함께 와요. 비밀 보관함은 여기서 안 보여요(vault 묶음).";

// ── 목표 ─────────────────────────────

// 상태 낱말(t 는 부를 때 — 모듈 맨 위에서 부르지 않는다)
const statusWord = (s: Goal["status"]): string =>
  s === "active"
    ? t("coreWork.planDataStatusActive")
    : s === "done"
      ? t("coreWork.planDataStatusDone")
      : s === "carried"
        ? t("coreWork.planDataStatusCarried")
        : s === "shrunk"
          ? t("coreWork.planDataStatusShrunk")
          : t("coreWork.planDataStatusDropped");

/** 진척 한 마디: 셀 수 있으면 「2/4」, 체크면 「완료」·「체크 전」 */
export function progressText(g: Goal): string {
  const p = g.progress;
  if (p.kind === "check") return p.done ? t("coreWork.planDataProgressDone") : t("coreWork.planDataProgressUnchecked");
  return `${p.text}${p.over ? t("coreWork.planDataProgressOver") : p.achieved ? t("coreWork.planDataProgressAchieved") : ""}`;
}

/** 목표 한 줄: [id] 글 — 진척 · 상태 · 세는 법 */
export function goalLine(g: Goal): string {
  const bits = [progressText(g), g.status !== "active" ? statusWord(g.status) : "", t("coreWork.planDataGoalMeasure", { explain: g.explain }), g.parentId ? t("coreWork.planDataGoalParent", { id: g.parentId }) : ""].filter(Boolean);
  return `- [${g.id}] ${g.text} — ${bits.join(" · ")}`;
}

const levelEnum = z.enum(LEVELS as [Level, ...Level[]]);
const day = z.string().refine(isDay, "YYYY-MM-DD");
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function guarded(f: () => Promise<string> | string): Promise<ReturnType<typeof text>> {
  try {
    return text(await f());
  } catch (e) {
    if (e instanceof PlanError || e instanceof ReviewError || e instanceof CandidateError) return fail(e.message);
    throw e;
  }
}

export function planTools(plan: PlanStore): OttoTool[] {
  const must = (id: string) => {
    const g = plan.get(id);
    if (!g) throw new PlanError("not_found", t("coreWork.planDataErrNoGoal", { id }));
    return g;
  };
  return [
    ottoTool({
      kind: "read",
      name: "goal_list",
      description:
        // i18n-ignore — 도구 설명(모델이 읽는 글)
        "목표를 본다(읽기만). level 없이 부르면 그 날(기본 오늘)이 든 올해·이번 달·이번 주 목표와 진척(예: 2/4)·세는 법·상한. level 을 주면 그 층만. [id] 가 앞에 붙는다.",
      input: {
        level: levelEnum.optional().describe("year·month·week(없으면 세 층 모두)"), // i18n-ignore — 도구 입력 설명
        date: day.optional().describe("이 날이 든 기간(기본 오늘) YYYY-MM-DD"), // i18n-ignore — 도구 입력 설명
      },
      run: ({ level, date }) =>
        guarded(() => {
          const o = plan.overview(date);
          const out: string[] = [t("coreWork.planDataListDate", { date: o.date })];
          for (const l of level ? [level] : LEVELS) {
            const v = o.levels[l];
            out.push(
              t("coreWork.planDataListLevel", { level: LEVEL_LABEL[l], start: v.period.start, end: v.period.end, count: v.count, cap: v.cap }) + (v.overCap ? t("coreWork.planDataListOverCap") : ""),
            );
            out.push(...(v.goals.length ? v.goals.map(goalLine) : [`- ${t("coreWork.planDataNone")}`]));
          }
          if (!level && o.life.direction) out.push(t("coreWork.planDataListDirection", { direction: o.life.direction }));
          return out.join("\n");
        }),
    }),
    ottoTool({
      kind: "direct",
      name: "goal_add",
      description:
        // i18n-ignore — 도구 설명(모델이 읽는 글)
        "목표를 만든다(바로 — 승인 카드 없음). 세는 법은 문장에서 정한다(예: '주 4회 운동' → 운동 기록 4회 이상, 못 세면 완료 체크). 층은 level → 문장의 층 말 → 이번 주. 위 목표는 바로 위 층 하나.",
      input: {
        text: z.string().trim().min(1).max(300).describe("목표 문장(사용자와 정한 것)"), // i18n-ignore — 도구 입력 설명
        level: levelEnum.optional(),
        date: day.optional().describe("이 날이 든 기간에 만든다(기본 오늘)"), // i18n-ignore — 도구 입력 설명
        parent_id: z.string().max(100).optional().describe("위 층 목표 id(주 → 이번 달, 달 → 올해)"), // i18n-ignore — 도구 입력 설명
      },
      run: ({ text: goalText, level, date, parent_id }) =>
        guarded(async () => {
          const r = await plan.create({ text: goalText, ...(level ? { level } : {}), ...(date ? { date } : {}), ...(parent_id ? { parentId: parent_id } : {}) }, "agent");
          const g = r.goal;
          return [
            t("coreWork.planDataAdded", { level: LEVEL_LABEL[g.level], start: g.periodStart, end: g.periodEnd }),
            goalLine(g),
            r.cap.overCap ? t("coreWork.planDataAddedOverCap", { cap: r.cap.cap, count: r.cap.count }) : "",
            t("coreWork.planDataAddedUndo"),
          ]
            .filter(Boolean)
            .join("\n");
        }),
    }),
    ottoTool({
      kind: "direct",
      name: "goal_update",
      description:
        // i18n-ignore — 도구 설명(모델이 읽는 글)
        "목표를 고친다(바로 — 승인 카드 없음). 준 칸만 바꾼다: text(문장), target(셀 수 있는 목표의 목표 수), status(active·done — 체크 목표 완료나 내려놓은 것 되살리기), parent_id(\"\" 이면 떼기).",
      input: {
        id: z.string().min(1).max(100),
        text: z.string().trim().min(1).max(300).optional(),
        target: z.number().positive().max(1_000_000_000).optional().describe("셀 수 있는 목표의 목표 수"), // i18n-ignore — 도구 입력 설명
        status: z.enum(["active", "done"]).optional(),
        parent_id: z.string().max(100).optional().describe("위 목표 id(\"\" 이면 떼기)"), // i18n-ignore — 도구 입력 설명
      },
      run: ({ id, text: goalText, target, status, parent_id }) =>
        guarded(() => {
          const g = must(id);
          const patch: Record<string, unknown> = {};
          if (goalText !== undefined) patch.text = goalText;
          if (status !== undefined) patch.status = status;
          if (parent_id !== undefined) patch.parentId = parent_id || null;
          if (target !== undefined) {
            if (g.measure.source === "check") throw new PlanError("invalid", t("coreWork.planDataErrCheckTarget"));
            patch.measure = { ...g.measure, target };
          }
          if (!Object.keys(patch).length) throw new PlanError("invalid", t("coreWork.planDataErrNoPatch"));
          const next = plan.update(id, patch, "agent");
          return `${t("coreWork.planDataUpdated")}\n${goalLine(next)}`;
        }),
    }),
    ottoTool({
      kind: "direct",
      name: "goal_drop",
      // i18n-ignore — 도구 설명(모델이 읽는 글)
      description: "목표를 내려놓는다(바로 — 지우지 않고 상태만 내려놓음, 목록·상한에서 빠진다). 되살리기는 goal_update status=active.",
      input: { id: z.string().min(1).max(100) },
      run: ({ id }) =>
        guarded(() => {
          const g = must(id);
          if (g.status === "dropped") return t("coreWork.planDataAlreadyDropped", { text: g.text });
          plan.update(id, { status: "dropped" }, "agent");
          return t("coreWork.planDataDropped", { text: g.text, id });
        }),
    }),
  ];
}

// ── 돌아보기 ─────────────────────────────

export function reviewTools(reviews: ReviewService): OttoTool[] {
  return [
    ottoTool({
      kind: "read",
      name: "review_read",
      description:
        // i18n-ignore — 도구 설명(모델이 읽는 글)
        "주·월 돌아보기 초안 요약을 본다(읽기만 — 저장하지 않음). 한 것·못 한 것(권하는 선택)·다음 목표 제안·위 목표에 닿았나. 끝낸 돌아보기면 그때 남긴 것.",
      input: {
        level: z.enum(REVIEW_LEVELS as [ReviewLevel, ...ReviewLevel[]]).optional().describe("week·month(기본 week)"), // i18n-ignore — 도구 입력 설명
        date: day.optional().describe("이 날이 든 기간(기본 오늘)"), // i18n-ignore — 도구 입력 설명
      },
      run: ({ level, date }) =>
        guarded(() => {
          const l = level ?? "week";
          const d = date ?? reviews.today();
          const saved = reviews.find(l, d);
          const period = periodOf(l, d);
          const done = saved?.status === "done";
          const draft = done ? saved.draft : reviews.build(l, period, saved?.decisions);
          const out = [
            t(l === "week" ? "coreWork.planDataReviewWeek" : "coreWork.planDataReviewMonth", { start: period.start, end: period.end }) +
              (done ? t("coreWork.planDataReviewDone", { date: saved.doneAt?.slice(0, 10) ?? "" }) : saved ? t("coreWork.planDataReviewDraft") : t("coreWork.planDataReviewUnopened")),
            draft.body,
          ];
          // 중간 보기(G3-1)면 권하는 선택 없이 남은 날만 — body 첫 줄이 「중간 보기」
          if (!done && draft.missed.length)
            out.push(
              t("coreWork.planDataReviewMissed"),
              ...draft.missed.map((m) => (draft.early ? `- [${m.id}] ${m.text} — ${m.why}` : t("coreWork.planDataReviewMissedLine", { id: m.id, text: m.text, progress: m.progress, recommend: m.recommend, why: m.why }))),
            );
          if (done && saved.note) out.push(t("coreWork.planDataReviewNote", { note: saved.note }));
          out.push(t("coreWork.planDataReviewScreen", { hash: `#/plan/review/${l}/${period.start}` }));
          return out.join("\n");
        }),
    }),
  ];
}

// ── 후보함 ─────────────────────────────

// 후보 종류 낱말(t 는 부를 때). O-59 의 결정·알게 된 것·질문은 아직 글 묶음 자리가 없어 종류 이름 그대로(모델이 읽는 글)
const kindWord = (k: Candidate["kind"]): string =>
  k === "todo" ? t("coreWork.planDataKindTodo") : k === "promise" ? t("coreWork.planDataKindPromise") : k === "record" ? t("coreWork.planDataKindRecord") : k;

function candidateLine(c: Candidate): string {
  const when = [c.dueDate, c.dueTime].filter(Boolean).join(" ");
  const bits = [
    kindWord(c.kind),
    when,
    c.projectName ? t("coreWork.planDataCandProject", { name: c.projectName }) : "",
    c.talk?.title ? t("coreWork.planDataCandTalk", { title: c.talk.title }) : "",
    c.status === "accepted" ? t("coreWork.planDataCandAccepted") : c.status === "dropped" ? t("coreWork.planDataCandDropped") : c.status === "later" ? "later" : "",
  ].filter(Boolean);
  return `- [${c.id}] ${c.text} — ${bits.join(" · ")}`;
}

export interface CandidatePayload {
  id: number;
  text: string;
}

export function candidateTools(store: CandidateStore): OttoTool[] {
  const pending = (id: number) => {
    const c = store.get(id);
    if (!c) throw new Error(t("coreWork.planDataErrNoCand", { id }));
    if (c.status === "accepted" || c.status === "dropped") throw new Error(t(c.status === "accepted" ? "coreWork.planDataErrCandAccepted" : "coreWork.planDataErrCandDropped", { text: c.text }));
    return c;
  };
  return [
    ottoTool({
      kind: "read",
      name: "candidate_list",
      // i18n-ignore — 도구 설명(모델이 읽는 글)
      description: "후보함을 본다(읽기만). which=pending(기본): 기다리는 후보, all: 넣거나 버린 것까지(새것 먼저). [id] 가 앞에 붙는다.",
      input: {
        which: z.enum(["pending", "all"]).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      run: async ({ which, limit }) => {
        const list = store.list({ status: which === "all" ? "all" : "pending", limit: limit ?? 50 });
        return text([t(which === "all" ? "coreWork.planDataCandAll" : "coreWork.planDataCandPending", { count: list.length }), ...(list.length ? list.map(candidateLine) : [t("coreWork.planDataNone")])].join("\n"));
      },
    }),
    ottoTool({
      kind: "write",
      name: "candidate_accept",
      action: ACTION_CANDIDATE_ACCEPT,
      // i18n-ignore — 도구 설명(모델이 읽는 글)
      description: "후보를 넣는다(승인 카드). 할 일·약속·질문 후보는 할 일이 되고, 기록·결정·알게 된 것 후보는 한 줄 갈라 넣기로 기록에 들어간다.",
      input: { id: z.number().int().positive() },
      propose: ({ id }) => {
        const c = pending(id);
        const payload: CandidatePayload = { id, text: c.text };
        return { summary: t("coreWork.planDataCandAcceptSummary", { kind: kindWord(c.kind), text: c.text }), detail: c.kind === "record" || c.kind === "decision" || c.kind === "fact" ? t("coreWork.planDataCandAcceptRecord") : t("coreWork.planDataCandAcceptTodo"), payload };
      },
    }),
    ottoTool({
      kind: "write",
      name: "candidate_drop",
      action: ACTION_CANDIDATE_DROP,
      description: "후보를 버린다(승인 카드).", // i18n-ignore — 도구 설명
      input: { id: z.number().int().positive() },
      propose: ({ id }) => {
        const c = pending(id);
        const payload: CandidatePayload = { id, text: c.text };
        return { summary: t("coreWork.planDataCandDropSummary", { kind: kindWord(c.kind), text: c.text }), detail: "", payload };
      },
    }),
  ];
}

/** 승인 서비스에 등록할 후보함 행동(실행은 승인 뒤 — 감사 로그 actor agent) */
export function candidateActions(store: CandidateStore): Registered[] {
  return [
    {
      id: ACTION_CANDIDATE_ACCEPT,
      kind: "write",
      get label() {
        return t("coreWork.planDataCandAcceptLabel");
      },
      execute: async (payload) => {
        const { id } = payload as CandidatePayload;
        const r = await store.accept(id, "agent");
        if (r.todo) return { text: t("coreWork.planDataCandTodoMade", { id: r.todo.id, title: r.todo.title }), ref: String(r.todo.id) };
        return { text: t("coreWork.planDataCandRecorded", { text: r.candidate.text, line: String(r.recordLineId) }) };
      },
      // 되돌리기(G1-5, O-14): 만든 할 일을 지우거나 넣은 기록 줄을 되돌리고 후보를 pending 으로.
      // 기록 후보는 줄 되돌리기가 달렸을 때만(record-lines 모듈) — 없으면 되돌릴 수 없음으로 보아 카드
      reversible: (payload) => store.canUnaccept((payload as CandidatePayload).id),
      undo: async (payload) => {
        const c = await store.reopen((payload as CandidatePayload).id, "accepted", "wake");
        return t("coreWork.planDataCandUnaccepted", { text: c.text });
      },
    },
    {
      id: ACTION_CANDIDATE_DROP,
      kind: "write",
      get label() {
        return t("coreWork.planDataCandDropLabel");
      },
      execute: async (payload) => {
        const { id } = payload as CandidatePayload;
        const c = store.drop(id, "agent");
        return { text: t("coreWork.planDataCandDropDone", { text: c.text }) };
      },
      // 되돌리기(G1-5, O-14): 버린 후보를 다시 pending 으로
      reversible: true,
      undo: async (payload) => {
        const c = await store.reopen((payload as CandidatePayload).id, "dropped", "wake");
        return t("coreWork.planDataCandRestored", { text: c.text });
      },
    },
  ];
}

// ── 기록 읽기 ─────────────────────────────

/** 가계부 지출 합계(통화·범주별) — kind=expense 만(store.ledgerMonth 와 같은 뜻) */
export function ledgerSpend(rows: Record<string, unknown>[]): { currency: string; total: number; byCategory: Record<string, number> }[] {
  const by = new Map<string, { total: number; byCategory: Record<string, number> }>();
  for (const r of rows) {
    if (r.kind !== "expense" || typeof r.amount !== "number") continue;
    const cur = typeof r.currency === "string" && r.currency ? r.currency : "KRW";
    const cat = typeof r.category === "string" && r.category.trim() ? r.category.trim() : t("coreWork.planDataNoCategory");
    const s = by.get(cur) ?? { total: 0, byCategory: {} };
    s.total += r.amount;
    s.byCategory[cat] = (s.byCategory[cat] ?? 0) + r.amount;
    by.set(cur, s);
  }
  return [...by].map(([currency, s]) => ({ currency, ...s }));
}

/** 가계부를 기간으로 읽을 때 합계에 쓰는 최대 줄 수 */
const SPEND_MAX = 5_000;

/** records_read(MCP 와 같은 몸)를 비서 도구로. 가계부를 기간으로 읽으면 지출 합계(범주별)를 함께 */
export function recordsReadAgentTool(store: RecordStore, registry: RecordRegistry): OttoTool {
  const inner = recordsReadTool(store, registry);
  return ottoTool({
    kind: "read",
    name: "records_read",
    description:
      // i18n-ignore — 도구 설명(모델이 읽는 글)
      "기록을 읽는다(읽기만): 가계부·일기·캘린더·식사·독서·여행·메모·운동 등. app 없이 부르면 앱 목록(app id·이름). app 을 주면 그 앱 기록(최신 먼저), from..to(YYYY-MM-DD) 로 기간을 고른다. 가계부를 기간으로 읽으면 지출 합계(범주별)도 준다.",
    input: {
      app: z.string().max(60).optional().describe("앱 id(목록에서) — 없으면 앱 목록"), // i18n-ignore — 도구 입력 설명
      from: day.optional().describe("첫날 YYYY-MM-DD"), // i18n-ignore — 도구 입력 설명
      to: day.optional().describe("끝날 YYYY-MM-DD"), // i18n-ignore — 도구 입력 설명
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
    },
    run: async (args) => {
      try {
        const r = await inner.run(args as Record<string, unknown>);
        const out: Record<string, unknown> = { ...(r.data as Record<string, unknown>) };
        if (args.app === "ledger" && (args.from || args.to)) {
          const all = store.list("ledger", { ...(args.from ? { from: args.from } : {}), ...(args.to ? { to: args.to } : {}), limit: SPEND_MAX });
          out.spend = { from: args.from ?? null, to: args.to ?? null, rows: all.length, capped: all.length >= SPEND_MAX, byCurrency: ledgerSpend(all) };
        }
        return text(JSON.stringify(out));
      } catch (e) {
        if (e instanceof ToolError) return fail(e.message);
        return fail(why(e));
      }
    },
  });
}

// 「오토야」 말 명령 서비스(U29, docs/decisions.md O-14, docs/migration.md §3.7·frame 4차 「오토야 안전장치」).
//
// 들어오는 곳: 들은 것(안경·폰 마이크 — g2 모듈이 hint-command 의 부름을 보고 부름), 입력칸(POST /api/commands·대화 보내기),
// 에이전트 쓰기 도구(「오토야」로 연 턴 — agent/registry.ts WakeWriter).
//
// 판단(정책 decide 의 O-14 예외):
//  - wake(「오토야」로 시작한 말) + 되돌릴 수 있는 쓰기(승인 행동 선언 reversible) → 승인 카드 없이 바로 실행. command_runs done,
//    감사 로그 actor wake(decided_by wake), 결과 알림은 알림 엔진(kind command — 폰 푸시 + 안경 HUD 한 줄) + 「되돌리기」 동작.
//  - wake 라도 되돌릴 수 없는 쓰기(메일 보내기 등) → 실행 전 확인 카드(승인 서비스 propose), command_runs asked.
//  - wake 가 아닌 감지 명령: 읽기는 바로, 쓰기는 확인 카드(모모 그대로).
//  - 「오토야 취소」·「오토야 되돌려」 → 가장 최근 done(되돌릴 수 있는 것) 하나만 되돌린다.
// 푸시는 엔진만 거친다(push.notify 직접 부름 없음 — notify/engine.test grep).
import { localDay, localHm } from "@otto/shared/tz";
import type { ApprovalService, Registered } from "../approvals/service.ts";
import { ApprovalError, reversibleFor } from "../approvals/service.ts";
import type { ProposalText, ToolRegistry, ToolResult, WakeContext } from "../agent/registry.ts";
import type { ExecOutcome, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
// 말 앞의 부름(「오토야」·「오토,」)을 떼는 규칙은 hint-command 와 같은 것(otto-bridge stripWake)
import { stripWake as stripWakeWord } from "../g2/otto-bridge.ts";
import type { NotifyInput, NotifyResult } from "../notify/engine.ts";
import { kstDay } from "../notify/policy.ts";
import type { RecordCalItem } from "../records/calendar-items.ts";
import type { Todo } from "../todos/store.ts";
import { describeRepeat } from "../todos/repeat.ts";
import { parseCommand, type CommandIntent } from "./parse.ts";
import { language, t } from "../i18n.ts";

export type CommandVia = "glass" | "phone" | "input";
export const COMMAND_VIAS: readonly CommandVia[] = ["glass", "phone", "input"];
/** 말 「취소」(undoLast)가 거슬러 올라가는 한도 */
export const UNDO_LAST_WINDOW_MS = 30 * 60 * 1000;
export type RunStatus = "done" | "undone" | "asked" | "failed";

/** 말 명령 서비스가 직접 등록하는 도메인 행동(승인 서비스 ID) */
export const ACTION_RECORD_LINE = "records.line";
export const ACTION_PROJECT_CREATE = "projects.create";
/** 목표 만들기(H4-1 — 계획 저장소, 되돌리기 = 그 목표 지우기) */
export const ACTION_GOAL_ADD = "plan.goal_add";
/** 규칙 명령이 쓰는 도구(에이전트 레지스트리 — 카드 글·payload 는 그 도구의 propose 로 만든다) */
export const CALENDAR_TOOL = { group: "google", name: "calendar_create_event" } as const;
export const CALENDAR_READ_TOOL = { group: "google", name: "calendar_list_events" } as const;
export const TODO_ADD_TOOL = { group: "todos", name: "todo_add" } as const;
export const TODO_LIST_TOOL = { group: "todos", name: "todo_list" } as const;

/** 결과 알림이 여는 곳(들은 것 탭 — 명령 결과 줄과 되돌리기는 U44) */
export const COMMAND_URL = "/#/heard";

export interface CommandRun {
  id: number;
  utterance: string;
  via: CommandVia;
  wake: boolean;
  action: string;
  kind: "read" | "write";
  summary: string;
  notice: string;
  args: unknown;
  result: ExecOutcome | null;
  undo: { text: string; at: string } | null;
  reversible: boolean;
  status: RunStatus;
  decidedBy: string | null;
  approvalId: string | null;
  threadId: string | null;
  createdAt: string;
  undoneAt: string | null;
}

interface Row {
  id: number;
  utterance: string;
  via: CommandVia;
  wake: number;
  action: string;
  kind: "read" | "write";
  summary: string;
  notice: string;
  args_json: string;
  result_json: string | null;
  undo_json: string | null;
  reversible: number;
  status: RunStatus;
  decided_by: string | null;
  approval_id: string | null;
  thread_id: string | null;
  created_at: string;
  undone_at: string | null;
}

/**
 * 처리 결과. unknown: 규칙으로 못 읽음(부른 쪽이 에이전트·답 찾기로 넘긴다), agent: 규칙으로 만들 수 없는 쓰기(메일 — 에이전트로),
 * read: 바로 읽은 답(text), nothing: 되돌릴 것이 없음.
 */
export interface CommandOutcome {
  status: RunStatus | "read" | "unknown" | "agent" | "nothing";
  /** 사람이 읽는 한 줄(해요체) — 안경 힌트·API 응답 */
  notice: string;
  run?: CommandRun;
  /** 읽기 답 */
  text?: string;
  /** 결과 알림을 알림 엔진이 이미 보냈다(안경 HUD 한 줄 포함) — 부른 쪽이 같은 글을 또 띄우지 않는다 */
  told?: boolean;
}

export class CommandError extends Error {
  readonly code: "not_found" | "conflict" | "bad_request";
  constructor(code: CommandError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export interface CommandDeps {
  repo: Repo;
  approvals: ApprovalService;
  /** 알림 엔진(ctx.notify) — 결과 알림은 여기만 */
  notify: { notify(i: NotifyInput): Promise<NotifyResult> };
  bus?: EventBus;
  /** 에이전트 도구 레지스트리(일정·할 일 카드 글·읽기) — 처음 쓸 때 찾는다 */
  tools: () => ToolRegistry | undefined;
  /**
   * 그날(한국 YYYY-MM-DD)의 기록 캘린더 일정(H3-2 — 반복·기간 펼침은 records/calendar-items.ts 한 곳). 기록 캘린더가 없으면 null.
   * 없으면(시험·주입 안 함) 전처럼 Google 도구만 읽는다. DB 읽기만 — 바깥 호출 없음.
   */
  recordsOn?: (day: string) => RecordCalItem[] | null;
  /**
   * [start, end](한국 날짜, 양 끝 포함)에 마감이 든 열린 할 일(H4-1 — 「내일 할 일」「이번 주 할 일」). 할 일 저장소가 없으면 null.
   * 없으면 날짜 있는 할 일 읽기는 unknown(에이전트로) — 「오늘」로 줄여 답하지 않는다.
   */
  todosDue?: (start: string, end: string) => Todo[] | null;
  now?: () => number;
  log?: (m: string) => void;
}

/** 규칙이 만드는 쓰기 intent(부름 없는 감지 명령에서 handle 을 부를 것) */
const WRITE_KINDS: ReadonlySet<CommandIntent["kind"]> = new Set(["calendar_add", "todo_add", "record", "project_create", "goal_add"]);

/** 반복 규칙 → 알림 글(「매주 월요일」) */
// i18n-ignore — describeRepeat 의 한국어 글(todos/repeat.ts)을 다듬는 정규식
const repeatLabel = (rule: string) => describeRepeat(rule).replace(/^매주 ([월화수목금토일])$/, "매주 $1요일");

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/**
 * Google 도구 글의 한 덩이(첫 줄 + 들여쓴 줄들)가 시작하는 때 "YYYY-MM-DD HH:MM"(정렬 열쇠). 종일은 그날 "00:00",
 * 기간 앞서 시작했거나 못 읽으면 기간 첫날 "00:00".
 */
function googleBlockStart(block: string, range: { start: string; end: string }): string {
  const m = /^(?:(\d+)년 )?(\d+)월 (\d+)일 \([^)]\)(?: (\d{2}:\d{2}))?/.exec(block);
  const first = `${range.start} 00:00`;
  if (!m) return first;
  const [, y, mo, d, hm] = m;
  const pad = (s: string) => s.padStart(2, "0");
  // 해가 없으면 기간 첫날의 해(기간이 해를 넘고 달이 더 작으면 다음 해)
  let year = y ? Number(y) : Number(range.start.slice(0, 4));
  if (!y && Number(mo) < Number(range.start.slice(5, 7))) year += 1;
  const date = `${year}-${pad(mo!)}-${pad(d!)}`;
  if (date < range.start || date > range.end) return first;
  return `${date} ${hm ?? "00:00"}`;
}

/** 기록 일정 한 줄 — Google 도구 글과 같은 첫 줄 꼴(「12월 8일 (화) 21:00 ~ 22:00  제목」), 줄 하나(시각·제목만) */
function recordBlock(it: RecordCalItem, day: string): { start: string; text: string } {
  const [, mo, d] = day.split("-").map(Number);
  const wd = t("coreAgent.recWeekdays").split(" ")[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
  const head = t("coreAgent.recHead", { mo: mo!, d: d!, wd });
  const title = it.summary ?? t("coreAgent.untitled");
  const hm = (iso: string | null | undefined) => (iso ? localHm(Date.parse(iso)) : "");
  const s = it.start?.dateTime;
  if (!s) return { start: "00:00", text: t("coreAgent.recAllDay", { head, title }) };
  const startDay = localDay(Date.parse(s));
  const e = it.end?.dateTime;
  const range = e ? ` ~ ${hm(e)}` : "";
  // 여러 날 일정은 그날 앞서 시작했을 수 있다 — 시작 날짜를 그대로 밝힌다
  const h = startDay === day ? head : t("coreAgent.recStartDay", { mo: Number(startDay.slice(5, 7)), d: Number(startDay.slice(8, 10)) });
  return { start: startDay === day ? hm(s) : "00:00", text: `${h} ${hm(s)}${range}  ${title}` };
}

/**
 * 일정 답: Google 도구 결과(r — 없으면 null) + 기록 캘린더 일정을 시작 순 한 답으로(g2/hud-events.ts 규칙).
 * 합칠 수 없으면(Google 이 실패했고 기록 일정도 없는데 「연결 안 됨」이 아님) null → 부른 쪽이 Google 오류 그대로 failed.
 * Google 미연결·재연결 필요 + 기록 캘린더 있음 + 0개 → 「일정 없어요」 성공.
 */
function mergeCalendarText(r: ToolResult | null, records: { day: string; item: RecordCalItem }[], range: { start: string; end: string }, when: string): string | null {
  const gText = r ? textOf(r) : "";
  const gFail = !r || !!r.isError;
  // i18n-ignore — Google 도구 글(connectors)의 머리를 알아보는 표지
  const authLost = !r || gText.startsWith("Google 다시 연결 필요");
  if (gFail && !records.length) return authLost ? t("coreAgent.calNoEvents", { when }) : null;
  const blocks: { start: string; text: string }[] = [];
  if (!gFail) {
    // i18n-ignore — Google 도구 글(connectors)의 「없음」 표지
    for (const b of gText.split(/\n(?=\S)/)) if (b.trim() && !b.startsWith("(해당 기간에 일정 없음)")) blocks.push({ start: googleBlockStart(b, range), text: b });
  }
  // 기록 일정은 날마다 펼친 것 — 여러 날 일정은 날마다 같은 줄이 나오니 한 번만(기간 읽기, H4-1)
  const seen = new Set<string>();
  for (const { day, item } of records) {
    const rb = recordBlock(item, day);
    if (seen.has(rb.text)) continue;
    seen.add(rb.text);
    blocks.push({ start: `${day} ${rb.start}`, text: rb.text });
  }
  // 같은 시각이면 넣은 차례 그대로(Google 먼저)
  const sorted = blocks.map((b, i) => ({ b, i })).sort((a, c) => (a.b.start < c.b.start ? -1 : a.b.start > c.b.start ? 1 : a.i - c.i)).map((x) => x.b.text);
  if (!sorted.length) return t("coreAgent.calNoneInRange");
  return gFail && !authLost ? `${sorted.join("\n")}\n${t("coreAgent.calGoogleFailed")}` : sorted.join("\n");
}

const textOf = (r: ToolResult) => r.content.map((c) => c.text).join("\n").trim();

/** 날짜 있는 할 일 읽기 한 줄(todos/tools.ts todo_list 줄과 같은 꼴) */
function todoLine(x: Todo): string {
  const due = [x.dueDate, x.dueTime].filter(Boolean).join(" ");
  const bits = [due ? t("coreAgent.todoDue", { due }) : "", x.repeatText ? t("coreAgent.todoRepeatBit", { repeat: x.repeatText }) : "", x.projectName ? t("coreAgent.todoProject", { name: x.projectName }) : ""].filter(Boolean);
  return `- [${x.id}] ${x.title}${bits.length ? ` — ${bits.join(" · ")}` : ""}`;
}

/** 기간의 날들(양 끝 포함, 최대 62일) */
function daysIn(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 62; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) out.push(d);
  return out;
}

/** 감사 로그 주체: 「오토야」면 wake, 입력칸은 me, 들은 것(부름 없음)은 listen */
export const actorOf = (wake: boolean, via: CommandVia) => (wake ? "wake" : via === "input" ? "me" : "listen");

export class CommandService {
  private readonly d: CommandDeps;

  constructor(d: CommandDeps) {
    this.d = d;
  }

  private now(): number {
    return (this.d.now ?? Date.now)();
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  private view(r: Row): CommandRun {
    return {
      id: r.id,
      utterance: r.utterance,
      via: r.via,
      wake: r.wake === 1,
      action: r.action,
      kind: r.kind,
      summary: r.summary,
      notice: r.notice,
      args: JSON.parse(r.args_json) as unknown,
      result: r.result_json ? (JSON.parse(r.result_json) as ExecOutcome) : null,
      undo: r.undo_json ? (JSON.parse(r.undo_json) as CommandRun["undo"]) : null,
      // 되돌릴 수 있다 = 기록이 reversible 이고 지금 등록된 행동에 되돌리기 함수가 있다(없으면 화면이 「되돌리기」를 그리지 않는다)
      reversible: r.reversible === 1 && !!this.d.approvals.action(r.action)?.undo,
      status: r.status,
      decidedBy: r.decided_by,
      approvalId: r.approval_id,
      threadId: r.thread_id,
      createdAt: r.created_at,
      undoneAt: r.undone_at,
    };
  }

  get(id: number): CommandRun | null {
    const r = this.d.repo.db.prepare("SELECT * FROM command_runs WHERE id = ?").get(id) as Row | undefined;
    return r ? this.view(r) : null;
  }

  /** 최근 것부터 */
  list(limit = 50): CommandRun[] {
    const rows = this.d.repo.db.prepare("SELECT * FROM command_runs ORDER BY created_at DESC, id DESC LIMIT ?").all(Math.max(1, Math.min(200, limit))) as unknown as Row[];
    return rows.map((r) => this.view(r));
  }

  private insert(r: {
    utterance: string;
    via: CommandVia;
    wake: boolean;
    action: string;
    kind: "read" | "write";
    summary: string;
    notice: string;
    args: unknown;
    result: unknown;
    reversible: boolean;
    status: RunStatus;
    decidedBy: string | null;
    approvalId?: string | null;
    threadId?: string | null;
  }): CommandRun {
    const id = Number(
      this.d.repo.db
        .prepare(
          `INSERT INTO command_runs (utterance, via, wake, action, kind, summary, notice, args_json, result_json, reversible, status, decided_by, approval_id, thread_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          r.utterance,
          r.via,
          r.wake ? 1 : 0,
          r.action,
          r.kind,
          r.summary,
          r.notice,
          JSON.stringify(r.args ?? null),
          r.result === undefined || r.result === null ? null : JSON.stringify(r.result),
          r.reversible ? 1 : 0,
          r.status,
          r.decidedBy,
          r.approvalId ?? null,
          r.threadId ?? null,
          this.iso(),
        ).lastInsertRowid,
    );
    return this.get(id)!;
  }

  private publish(run: CommandRun): void {
    // threadId·createdAt(U44): 대화 시트가 자기 대화에서 나온 명령 결과 줄만 고르고, 들은 것 화면이 오늘 것만 보인다
    this.d.bus?.publish("command.run", { id: run.id, status: run.status, action: run.action, notice: run.notice, reversible: run.reversible, via: run.via, threadId: run.threadId, createdAt: run.createdAt });
  }

  /**
   * 말 한 줄 처리. wake = 「오토야」로 시작한 말(hint-command commandLike().startsWithWake). text 는 부름이 붙어 있어도 된다.
   * 규칙으로 못 읽으면 status unknown(부른 쪽이 에이전트·답 찾기로).
   */
  async handle(i: { text: string; via: CommandVia; wake: boolean; threadId?: string | null }): Promise<CommandOutcome> {
    const spoken = i.text.replace(/\s+/g, " ").trim();
    const body = stripWakeWord(spoken);
    const intent = parseCommand(body, kstDay(this.now()));
    if (!intent) return { status: "unknown", notice: "" };
    if (intent.kind === "undo") {
      if (!i.wake) return { status: "unknown", notice: "" };
      return this.undoLast(actorOf(true, i.via));
    }
    if (intent.kind === "agent") return { status: "agent", notice: "" };
    if (intent.kind === "calendar_read" || intent.kind === "todo_read") return this.read(intent, spoken, i);
    const w = await this.writeOf(intent);
    if (!w) return { status: "unknown", notice: "" };
    return this.runWrite({ utterance: spoken, via: i.via, wake: i.wake, action: w.action, proposal: w.proposal, ...(w.notice ? { notice: w.notice } : {}), threadId: i.threadId ?? null });
  }

  /**
   * 부름 없이 감지된 부탁(안경 hint-command) — 규칙으로 읽은 쓰기만 처리하고 안경에 띄울 한 줄을 돌려준다.
   * 읽기·못 읽음은 handle 을 부르지 않고 null(답 찾기가 읽는다 — Google 두 번 읽기·화면에 안 쓰인 읽기 기록을 막는다, U29 고침 3).
   * 정책 auto_approve 로 실행된 것(done)도 그 결과 한 줄을 돌려준다(답 찾기가 또 돌지 않게).
   */
  async heard(text: string, via: CommandVia): Promise<string | null> {
    const intent = parseCommand(stripWakeWord(text.replace(/\s+/g, " ").trim()), kstDay(this.now()));
    if (!intent || !WRITE_KINDS.has(intent.kind)) return null;
    const r = await this.handle({ text, via, wake: false });
    return r.status === "asked" || r.status === "failed" || r.status === "done" ? r.notice || null : null;
  }

  /** 규칙 intent → 승인 행동·카드 글 */
  private async writeOf(intent: CommandIntent): Promise<{ action: string; proposal: ProposalText; notice?: string } | null> {
    const tools = this.d.tools();
    const viaTool = async (ref: { group: string; name: string }, args: unknown) => {
      const t = tools?.tools(ref.group).find((x) => x.name === ref.name);
      if (!t || t.kind !== "write") return null;
      return { action: t.action, proposal: await t.propose(args as never, { threadId: "" }) };
    };
    switch (intent.kind) {
      case "calendar_add": {
        const w = await viaTool(CALENDAR_TOOL, { title: intent.title, start: intent.time ? `${intent.date}T${intent.time}` : intent.date });
        return w && { ...w, notice: t("coreAgent.calAdded", { when: intent.when, title: intent.title }) };
      }
      case "todo_add": {
        const w = await viaTool(TODO_ADD_TOOL, { title: intent.title, ...(intent.date ? { due_date: intent.date } : {}), ...(intent.time && intent.date ? { due_time: intent.time } : {}), ...(intent.repeat ? { repeat: intent.repeat } : {}) });
        if (!w) return null;
        // 출처 command(todos/tools.ts todoActions — payload.via 는 저장 칸이 아니라 출처 표시)
        const payload = { ...(w.proposal.payload as object), via: "command" };
        return { action: w.action, proposal: { ...w.proposal, payload }, notice: t("coreAgent.todoAdded", { when: intent.when ? t("coreAgent.todoWhen", { when: intent.when }) : "", repeat: intent.repeat ? t("coreAgent.todoRepeat", { label: repeatLabel(intent.repeat) }) : "", title: intent.title }) };
      }
      case "record":
        if (!this.d.approvals.action(ACTION_RECORD_LINE)) return null;
        return { action: ACTION_RECORD_LINE, proposal: { summary: t("coreAgent.recordSummary", { text: cut(intent.text, 60) }), detail: intent.text, payload: { text: intent.text } } };
      case "goal_add":
        if (!this.d.approvals.action(ACTION_GOAL_ADD)) return null;
        // 알림 글은 실행 결과(세는 법 한 줄 — 초안은 실행 때 정해진다)로: notice 를 주지 않으면 행동 선언의 notice 가 쓰인다
        return {
          action: ACTION_GOAL_ADD,
          proposal: { summary: t("coreAgent.goalSummary", { when: intent.when, text: cut(intent.text, 60) }), detail: t("coreAgent.goalDetail"), payload: { text: intent.text, level: intent.level, date: intent.date, when: intent.when } },
        };
      case "project_create":
        if (!this.d.approvals.action(ACTION_PROJECT_CREATE)) return null;
        return {
          action: ACTION_PROJECT_CREATE,
          proposal: { summary: t("coreAgent.projectSummary", { name: intent.name }), detail: t("coreAgent.projectDetail"), payload: { name: intent.name } },
          notice: t("coreAgent.projectCreated", { name: intent.name }),
        };
      default:
        return null;
    }
  }

  /** 읽기는 바로(「오토야」든 아니든) — command_runs 에 done·reversible 0 으로 남긴다 */
  private async read(intent: Extract<CommandIntent, { kind: "calendar_read" | "todo_read" }>, spoken: string, i: { via: CommandVia; wake: boolean; threadId?: string | null }): Promise<CommandOutcome> {
    if (intent.kind === "todo_read" && intent.date) return this.readTodosDue({ date: intent.date, ...(intent.end ? { end: intent.end } : {}), when: intent.when ?? intent.date }, spoken, i);
    const tools = this.d.tools();
    const ref = intent.kind === "calendar_read" ? CALENDAR_READ_TOOL : TODO_LIST_TOOL;
    const hasTool = !!tools?.tools(ref.group).some((t) => t.name === ref.name);
    const range = intent.kind === "calendar_read" ? { start: intent.date, end: intent.end ?? intent.date } : null;
    // 일정 읽기: 기록 캘린더(OTTO DB 가 원본, O-15·O-16)도 함께 — 기록 일정을 읽을 수 있으면 Google 도구가 없어도 간다.
    // 기간 읽기(이번 주 …)는 날마다 펼친다(H4-1)
    let records: { day: string; item: RecordCalItem }[] | null = null;
    if (range) {
      try {
        for (const day of daysIn(range.start, range.end)) {
          const got = this.d.recordsOn?.(day) ?? null;
          if (got === null) {
            records = null;
            break;
          }
          records = [...(records ?? []), ...got.map((item) => ({ day, item }))];
        }
      } catch {
        records = null;
      }
    }
    if (!hasTool && records === null) return { status: "unknown", notice: "" };
    const args = range ? { start: range.start, end: range.end } : { which: "today" };
    let r: ToolResult = { content: [{ type: "text", text: "" }], isError: true };
    if (hasTool) r = await tools!.invoke(ref.group, ref.name, args, { threadId: i.threadId ?? "" });
    let text = textOf(r);
    let failed = !!r.isError;
    if (range && records !== null) {
      const merged = mergeCalendarText(hasTool ? r : null, records, range, (intent as { when: string }).when);
      if (merged !== null) {
        text = merged;
        failed = false;
      }
    }
    const summary = intent.kind === "calendar_read" ? t("coreAgent.calReadSummary", { when: intent.when }) : t("coreAgent.todayTodosSummary");
    return this.saveRead({ spoken, i, action: `${ref.group}.${ref.name}`, summary, args, text, failed });
  }

  /** 날짜·기간 마감 할 일 읽기(「내일 할 일 뭐야」 — H4-1): 그 날(기간) 마감인 열린 할 일만, 머리 글도 그 날짜로 */
  private async readTodosDue(intent: { date: string; end?: string; when: string }, spoken: string, i: { via: CommandVia; wake: boolean; threadId?: string | null }): Promise<CommandOutcome> {
    const end = intent.end ?? intent.date;
    let list: Todo[] | null;
    try {
      list = this.d.todosDue?.(intent.date, end) ?? null;
    } catch {
      list = null;
    }
    if (list === null) return { status: "unknown", notice: "" };
    const span = end === intent.date ? intent.date : `${intent.date}~${end}`;
    const text = [t("coreAgent.todosDueHead", { when: intent.when, span, count: list.length }), ...(list.length ? list.map(todoLine) : [t("coreAgent.none")])].join("\n");
    return this.saveRead({ spoken, i, action: `${TODO_LIST_TOOL.group}.${TODO_LIST_TOOL.name}`, summary: t("coreAgent.todosDueSummary", { when: intent.when }), args: { start: intent.date, end }, text, failed: false });
  }

  /** 읽기 결과를 command_runs(done·reversible 0)·감사 로그·버스에 남긴다 */
  private saveRead(o: { spoken: string; i: { via: CommandVia; wake: boolean; threadId?: string | null }; action: string; summary: string; args: unknown; text: string; failed: boolean }): CommandOutcome {
    const { spoken, i, summary, args, text, failed } = o;
    const actor = actorOf(i.wake, i.via);
    const run = this.insert({
      utterance: spoken,
      via: i.via,
      wake: i.wake,
      action: o.action,
      kind: "read",
      summary,
      notice: cut(text.replace(/\s+/g, " "), 120),
      args,
      result: { text: cut(text, 2000) },
      reversible: false,
      status: failed ? "failed" : "done",
      decidedBy: null,
      threadId: i.threadId ?? null,
    });
    this.d.repo.audit(actor, failed ? "command.failed" : "command.read", run.action, { runId: run.id, via: i.via, summary });
    this.publish(run);
    return { status: failed ? "failed" : "read", notice: run.notice, text, run };
  }

  /**
   * 쓰기 하나. wake 이고 행동이 되돌릴 수 있으면 바로 실행(decided_by wake), 아니면 확인 카드(승인 서비스 propose — 정책 그대로).
   * 에이전트 쓰기 도구(「오토야」 턴)도 이 길로 온다(wakeWrite).
   */
  async runWrite(w: { utterance: string; via: CommandVia; wake: boolean; action: string; proposal: ProposalText; notice?: string; threadId?: string | null }): Promise<CommandOutcome> {
    const reg = this.d.approvals.action(w.action);
    if (!reg || reg.kind !== "write") throw new CommandError("bad_request", `선언되지 않은 쓰기 행동: ${w.action}`); // i18n-ignore — 개발자 오류(코드가 잘못 부름)
    const actor = actorOf(w.wake, w.via);
    // 되돌릴 수 있나는 payload 로 본다(참석자 있는 일정 만들기 = 초대 메일 → 되돌릴 수 없음 → 확인 카드)
    const reversible = reversibleFor(reg, w.proposal.payload);
    if (w.wake && reversible) return this.execNow(reg, w, actor);
    return this.ask(reg, w, actor, reversible);
  }

  /** 「오토야」 + 되돌릴 수 있음: 카드 없이 실행 */
  private async execNow(reg: Readonly<Registered>, w: Parameters<CommandService["runWrite"]>[0], actor: string): Promise<CommandOutcome> {
    const { summary, payload } = w.proposal;
    let out: ExecOutcome;
    try {
      out = await reg.execute!(payload);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const notice = t("coreAgent.failed", { what: `${cut(summary, 40)}: ${cut(msg, 80)}` });
      const run = this.insert({ utterance: w.utterance, via: w.via, wake: true, action: reg.id, kind: "write", summary, notice, args: payload, result: { text: msg }, reversible: true, status: "failed", decidedBy: "wake", threadId: w.threadId ?? null });
      this.d.repo.audit(actor, "command.failed", reg.id, { runId: run.id, decided_by: "wake", via: w.via, summary, error: cut(msg, 300) });
      this.publish(run);
      await this.tell({ kind: "command", title: notice, url: COMMAND_URL, tag: `otto-command-${run.id}`, ref: `command:${run.id}`, glass: notice });
      return { status: "failed", notice, run, told: true };
    }
    const notice = w.notice ?? reg.notice?.(payload, out) ?? t("coreAgent.done", { summary });
    const run = this.insert({ utterance: w.utterance, via: w.via, wake: true, action: reg.id, kind: "write", summary, notice, args: payload, result: out, reversible: true, status: "done", decidedBy: "wake", threadId: w.threadId ?? null });
    this.d.repo.audit(actor, "command.executed", reg.id, { runId: run.id, decided_by: "wake", via: w.via, utterance: cut(w.utterance, 200), summary, result: out.text });
    this.publish(run);
    await this.tell({
      kind: "command",
      title: notice,
      url: COMMAND_URL,
      tag: `otto-command-${run.id}`,
      ref: `command:${run.id}`,
      actions: [{ action: "undo", title: t("coreAgent.undo"), post: `/api/commands/${run.id}/undo` }],
      glass: notice,
    });
    return { status: "done", notice, run, told: true };
  }

  /** 확인 카드(되돌릴 수 없는 일, 또는 「오토야」 없이 감지된 쓰기) */
  private async ask(reg: Readonly<Registered>, w: Parameters<CommandService["runWrite"]>[0], actor: string, reversible: boolean): Promise<CommandOutcome> {
    const { summary, detail, payload } = w.proposal;
    let a;
    try {
      a = await this.d.approvals.propose({ source: "agent", threadId: w.threadId ?? null, action: reg.id, summary, detail, payload });
    } catch (e) {
      if (!(e instanceof ApprovalError)) throw e;
      const notice = t("coreAgent.failed", { what: cut(e.message, 100) });
      const run = this.insert({ utterance: w.utterance, via: w.via, wake: w.wake, action: reg.id, kind: "write", summary, notice, args: payload, result: { text: e.message }, reversible, status: "failed", decidedBy: null, threadId: w.threadId ?? null });
      this.d.repo.audit(actor, "command.failed", reg.id, { runId: run.id, via: w.via, summary, error: e.message });
      this.publish(run);
      return { status: "failed", notice, run };
    }
    // 정책 auto_approve 면 승인 서비스가 실행까지 했다
    const ran = a.status === "auto_approved";
    const status: RunStatus = ran ? (a.execStatus === "succeeded" ? "done" : "failed") : "asked";
    const notice = ran ? (a.execStatus === "succeeded" ? t("coreAgent.done", { summary }) : t("coreAgent.doneFailed", { summary })) : t("coreAgent.asked", { summary });
    const run = this.insert({
      utterance: w.utterance,
      via: w.via,
      wake: w.wake,
      action: reg.id,
      kind: "write",
      summary,
      notice,
      args: payload,
      result: ran ? a.execResult : null,
      reversible,
      status,
      decidedBy: ran ? "policy" : null,
      approvalId: a.id,
      threadId: w.threadId ?? null,
    });
    this.d.repo.audit(actor, "command.asked", reg.id, { runId: run.id, approvalId: a.id, via: w.via, wake: w.wake, reversible, summary });
    this.publish(run);
    return { status, notice, run };
  }

  /** 되돌리기 하나(알림의 「되돌리기」·API). done 이고 되돌릴 수 있는 것만 */
  async undo(id: number, actor = "me"): Promise<CommandOutcome> {
    const run = this.get(id);
    if (!run) throw new CommandError("not_found", t("coreAgent.errNoCommand", { id }));
    if (run.status !== "done" || !run.reversible) throw new CommandError("conflict", run.status === "undone" ? t("coreAgent.errAlreadyUndone") : t("coreAgent.errNotReversible"));
    const reg = this.d.approvals.action(run.action);
    if (!reg?.undo) throw new CommandError("conflict", t("coreAgent.errNoUndo"));
    // 동시에 두 번 누르면 하나만(먼저 done → undone 으로 잡는다)
    const at = this.iso();
    const claim = this.d.repo.db.prepare("UPDATE command_runs SET status = 'undone', undone_at = ? WHERE id = ? AND status = 'done'").run(at, id);
    if (!claim.changes) throw new CommandError("conflict", t("coreAgent.errAlreadyUndone"));
    let said: string;
    try {
      said = (await reg.undo(run.args, run.result ?? { text: "" })) || "";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.d.repo.db.prepare("UPDATE command_runs SET status = 'done', undone_at = NULL WHERE id = ?").run(id);
      this.d.repo.audit(actor, "command.undo_failed", run.action, { runId: id, error: cut(msg, 300) });
      throw new CommandError("conflict", t("coreAgent.errUndoFailed", { msg: cut(msg, 120) }));
    }
    // 「… 넣었어요 — 세는 법 한 줄」(목표 — H4-1)처럼 뒤에 덧붙은 설명도 뗀다
    // i18n-ignore — 한국어 알림 끝말 떼기(영어 알림은 아래 줄)
    let what = run.notice.replace(/\s*(넣었어요|만들었어요|했어요)(?:\s+—\s.*)?$/, "");
    if (language() === "en") what = what.replace(/^(?:Added (?:to-do )?|Created project )/, "").replace(/ — done$/, "");
    const notice = t("coreAgent.undone", { what: what || run.summary });
    this.d.repo.db.prepare("UPDATE command_runs SET undo_json = ? WHERE id = ?").run(JSON.stringify({ text: said || notice, at }), id);
    this.d.repo.audit(actor, "command.undone", run.action, { runId: id, decided_by: actor, summary: run.summary });
    const after = this.get(id)!;
    this.publish(after);
    await this.tell({ kind: "command", title: notice, url: COMMAND_URL, tag: `otto-command-${id}`, ref: `command:${id}:undone`, glass: notice });
    return { status: "undone", notice, run: after, told: true };
  }

  /**
   * 「오토야 취소」·「오토야 되돌려」: 최근 30분 안의 done(되돌릴 수 있는 것) 중 가장 최근 하나.
   * 알림 단추·API(id 지정 undo)는 시간 한도가 없다. 한도는 명령이 기록된 때(created_at) 기준.
   */
  async undoLast(actor = "wake"): Promise<CommandOutcome> {
    const since = new Date(this.now() - UNDO_LAST_WINDOW_MS).toISOString();
    const r = this.d.repo.db.prepare("SELECT id FROM command_runs WHERE status = 'done' AND reversible = 1 AND created_at >= ? ORDER BY created_at DESC, id DESC LIMIT 1").get(since) as { id: number } | undefined;
    if (r) return this.undo(r.id, actor);
    const older = this.d.repo.db.prepare("SELECT 1 AS x FROM command_runs WHERE status = 'done' AND reversible = 1 LIMIT 1").get();
    return { status: "nothing", notice: older ? t("coreAgent.nothingToUndoOlder") : t("coreAgent.nothingToUndo") };
  }

  /**
   * 확인 카드로 간 명령(asked)의 결과를 되비친다 — 버스 approval.updated 를 받은 모듈이 부른다(approval_id 로 찾음).
   * 승인 + 실행 성공 → done(decided_by me, result, reversible 그대로), 실행 실패 → failed, 거절·만료·철회 → failed + 「거절했어요」.
   * 아직 실행 중이거나 결정 전이면 아무것도 안 한다. 같은 이벤트가 또 와도 한 번만(asked 일 때만 바꿈).
   */
  async reflectApproval(approvalId: string): Promise<CommandRun | null> {
    const a = this.d.repo.getApproval(approvalId);
    if (!a) return null;
    let status: RunStatus;
    let notice: string;
    let result: ExecOutcome | null = null;
    if (a.status === "denied" || a.status === "expired" || a.status === "withdrawn") {
      status = "failed";
      notice = t("coreAgent.denied");
    } else if (a.execStatus === "succeeded") {
      status = "done";
      result = a.execResult;
    } else if (a.execStatus === "failed") {
      status = "failed";
      result = a.execResult;
    } else return null;
    const row = this.d.repo.db.prepare("SELECT * FROM command_runs WHERE approval_id = ? AND status = 'asked'").get(approvalId) as Row | undefined;
    if (!row) return null;
    const run0 = this.view(row);
    const reg = this.d.approvals.action(run0.action);
    if (status === "done") notice = reg?.notice?.(run0.args, result!) ?? t("coreAgent.done", { summary: run0.summary });
    else if (a.execStatus) notice = t("coreAgent.failed", { what: `${cut(run0.summary, 40)}${result?.text ? `: ${cut(result.text, 80)}` : ""}` });
    const decidedBy = status === "done" || a.execStatus ? "me" : null;
    const claim = this.d.repo.db
      .prepare("UPDATE command_runs SET status = ?, notice = ?, result_json = ?, decided_by = ? WHERE id = ? AND status = 'asked'")
      .run(status, notice!, result ? JSON.stringify(result) : null, decidedBy, run0.id);
    if (!claim.changes) return null;
    const run = this.get(run0.id)!;
    const actor = actorOf(run.wake, run.via);
    if (status === "done") this.d.repo.audit("me", "command.executed", run.action, { runId: run.id, decided_by: "me", via: run.via, wake: run.wake, utterance: cut(run.utterance, 200), summary: run.summary, result: result!.text });
    else this.d.repo.audit("me", "command.failed", run.action, { runId: run.id, decided_by: "me", via: run.via, summary: run.summary, ...(a.execStatus ? { error: cut(result?.text ?? "", 300) } : { reason: a.status }), asked_by: actor });
    this.publish(run);
    if (a.execStatus) {
      await this.tell({
        kind: "command",
        title: notice!,
        url: COMMAND_URL,
        tag: `otto-command-${run.id}`,
        ref: `command:${run.id}`,
        ...(status === "done" && run.reversible ? { actions: [{ action: "undo", title: t("coreAgent.undo"), post: `/api/commands/${run.id}/undo` }] } : {}),
        glass: notice!,
      });
    }
    return run;
  }

  /** 에이전트 쓰기 도구(「오토야」 턴) → 바로 실행 또는 확인 카드. 도구 결과 글로 돌려준다 */
  async wakeWrite(action: string, p: ProposalText, c: { threadId: string; wake: WakeContext }): Promise<ToolResult | null> {
    const reg = this.d.approvals.action(action);
    if (!reg || reg.kind !== "write") return null;
    const r = await this.runWrite({ utterance: c.wake.utterance, via: c.wake.via, wake: true, action, proposal: p, threadId: c.threadId });
    // 도구 결과(모델이 읽는 글) — 지시문 정책대로 한국어
    const out = (s: string, isError = false) => ({ content: [{ type: "text" as const, text: s }], ...(isError ? { isError } : {}) });
    if (r.status === "done") return out(`「오토야」 명령이라 바로 실행했어요(되돌리기는 결과 알림에): ${r.run?.result?.text ?? r.notice}`); // i18n-ignore
    if (r.status === "asked") return out(`되돌릴 수 없는 일이라 확인 카드를 올렸어요(아직 실행 안 됨): ${p.summary}`); // i18n-ignore
    return out(r.notice, r.status === "failed");
  }

  private async tell(i: NotifyInput): Promise<void> {
    try {
      await this.d.notify.notify(i);
    } catch (e) {
      this.d.log?.(`명령 결과 알림 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

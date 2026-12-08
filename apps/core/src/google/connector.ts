// Google 커넥터를 core 에 붙인다: 인증(Keychain), 행동을 승인 서비스에 등록, 모모용 MCP 도구 서버.
import { randomBytes } from "node:crypto";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import type { OttoTool } from "../agent/registry.ts";
import {
  listEvents,
  listTaskLists,
  listTasks,
  GoogleApi,
  GoogleApiError,
  GoogleAuth,
  GoogleAuthError,
  googleActions,
  policyId,
  type GoogleAction,
  type SecretStore,
  type WriteAction,
} from "@otto/connector-google";
import type { Approval, ExecOutcome } from "../db/repo.ts";
import { type ApprovalService } from "../approvals/service.ts";
import type { EventBus } from "../events/bus.ts";

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], ...(isError ? { isError } : {}) });

const LABELS: Record<string, string> = {
  calendar_list_calendars: "캘린더 목록",
  calendar_list_events: "일정 조회",
  calendar_create_event: "일정 만들기",
  calendar_update_event: "일정 바꾸기",
  calendar_delete_event: "일정 지우기",
  tasks_list_lists: "할 일 목록들",
  tasks_list_tasks: "할 일 조회",
  tasks_create_task: "할 일 추가",
  tasks_update_task: "할 일 바꾸기",
  tasks_complete_task: "할 일 완료",
  tasks_delete_task: "할 일 지우기",
  gmail_search: "메일 검색",
  gmail_read_thread: "메일 읽기",
  gmail_read_attachment: "메일 첨부 읽기",
  gmail_create_draft: "메일 초안 만들기",
  gmail_send: "메일 보내기",
  gmail_send_draft: "초안 보내기",
  drive_search: "Drive 검색",
  drive_read_file: "Drive 파일 읽기",
  drive_create_file: "Drive 파일 만들기",
  drive_update_file: "Drive 파일 고치기",
  drive_list_permissions: "Drive 공유 목록",
  drive_share_file: "Drive 공유",
  drive_unshare: "Drive 공유 빼기",
  docs_read: "문서 읽기",
  docs_create: "문서 만들기",
  docs_add_tab: "문서 탭 더하기",
  docs_write_tab: "문서 탭 쓰기",
  docs_rename_tab: "문서 탭 이름 바꾸기",
  docs_delete_tab: "문서 탭 지우기",
  sheets_list_tabs: "시트 탭 목록",
  sheets_read_range: "시트 범위 읽기",
  sheets_append_rows: "시트 줄 더하기",
  sheets_update_range: "시트 칸 고치기",
};

/** 「들은 대화」 카드 보내기 한 줄(talk-cards.ts) — 누름 = 승인 */
export type TalkPress =
  | { target: "tasks"; title: string; due: string | null; notes: string }
  | { target: "calendar"; title: string; date: string; time: string | null; description: string; endTime?: string; location?: string }
  | { target: "minutes"; name: string; content: string; folderName: string }
  /** 나날로그 탭 「기록」(momo/nanalog-drafts.ts): 시트에 줄 더하기 */
  | {
      target: "sheet";
      spreadsheet: string;
      tab: string;
      rows: (string | number | boolean)[][];
      /** 나날로그 본문 앱(10-30): 줄마다 본문 구글 문서를 먼저 만들어 그 주소를 row 의 col 칸에 넣는다(folder 는 「나날로그/일기/2026」 경로) */
      docs?: { row: number; col: number; folder: string; name: string; text: string }[];
    };

/** 실행·조회 오류를 사용자과 모모가 읽을 문장으로 */
export function describeGoogleError(e: unknown): string {
  if (e instanceof GoogleAuthError) return `Google 다시 연결 필요: ${e.message}`;
  if (e instanceof GoogleApiError) {
    // GCP 프로젝트에서 그 API(예: Sheets)를 켜지 않았으면 403 "… has not been used in project … or it is disabled"
    if (e.status === 403 && /has not been used in project|it is disabled|SERVICE_DISABLED/i.test(e.message)) {
      return `Google Cloud 프로젝트에서 이 API 가 꺼져 있음 — GCP 콘솔 API 라이브러리에서 사용 설정 필요(403) — ${e.message}`;
    }
    if (e.status === 403) return `권한 없음(403) — ${e.message}`;
    if (e.status === 404) return `찾을 수 없음(404) — ${e.message}`;
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export class GoogleConnector {
  readonly auth: GoogleAuth;
  private readonly actions: GoogleAction[];
  private readonly approvals: ApprovalService;
  private readonly states = new Map<string, number>();
  private readonly fetchFn: typeof fetch | undefined;

  constructor(deps: { secrets: SecretStore; redirectUri: string; ownerEmail: string; approvals: ApprovalService; bus: EventBus; fetch?: typeof fetch }) {
    this.auth = new GoogleAuth({ secrets: deps.secrets, redirectUri: deps.redirectUri, ownerEmail: deps.ownerEmail, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
    this.fetchFn = deps.fetch;
    this.auth.onStatusChange = () => deps.bus.publish("google.status_changed", {});
    this.actions = googleActions(new GoogleApi(this.auth, deps.fetch));
    this.approvals = deps.approvals;
    for (const a of this.actions) {
      this.approvals.register({
        id: policyId(a.name),
        kind: a.kind,
        label: LABELS[a.name] ?? a.name,
        ...(a.kind === "write"
          ? {
              execute: (p: unknown) => a.execute(p),
              ...(a.alwaysAsk ? { alwaysAsk: true } : {}),
              // 되돌리기 선언(U29): 일정·Google 할 일 만들기 → 지우기. 그 밖(메일 보내기 등)은 되돌릴 수 없음
              // reversible 이 함수면 payload 로 판단(일정 만들기: 참석자 있으면 초대 메일 — 되돌릴 수 없음)
              ...(a.reversible && a.undo ? { reversible: a.reversible, undo: (p: unknown, r: ExecOutcome) => a.undo!(p, r) } : {}),
            }
          : {}),
      });
    }
  }

  /** 다음 일정을 보려고 기본 캘린더의 일정 목록(G2 HUD) — 읽기만 */
  async events(timeMin: string, timeMax: string, max = 10) {
    const r = await listEvents(new GoogleApi(this.auth, this.fetchFn), { calendarId: "primary", timeMin, timeMax, max });
    return r.items ?? [];
  }

  /**
   * 모모 홈 "할 일"·할 일 전체(GET /api/tasks): 모든 목록(10개까지)의 안 끝난 할 일 전부(목록당 100개까지) — 읽기만.
   * 기한 없는 할 일도 받으려고 dueMax 를 주지 않는다(공식 문서는 dueMax 를 줄 때 기한 없는 것을 어떻게 하는지 말하지 않음 —
   * research/2026-10-23-모모탭/A-메모.md). 기한으로 고르기는 core(today.ts)가 한다.
   */
  async openTasks() {
    const api = new GoogleApi(this.auth, this.fetchFn);
    const lists = ((await listTaskLists(api)).items ?? []).slice(0, 10);
    const per = await Promise.all(
      lists.map(async (l) =>
        ((await listTasks(api, { listId: l.id, showCompleted: false, max: 100 })).items ?? []).map((t) => ({ ...t, listId: l.id, listTitle: l.title })),
      ),
    );
    return per.flat();
  }

  /**
   * 대화 정리 "할 일로 올리기": Google 할 일 추가 승인 카드만 만든다 — 정책 자동 실행이어도 늘 pending, 실행은 사용자 승인 뒤.
   * prepare 는 Google 을 부르지 않는다(글만 만듦).
   */
  async proposeTask(t: { title: string; due: string | null; notes: string }) {
    const a = this.actions.find((x) => x.name === "tasks_create_task");
    if (!a || a.kind !== "write") throw new Error("할 일 추가 행동이 없음");
    const p = await a.prepare({ title: t.title, notes: t.notes, ...(t.due ? { due: t.due } : {}) });
    return this.approvals.propose(
      { source: "agent", threadId: null, action: policyId(a.name), summary: p.summary, detail: p.detail, payload: p.payload },
      { neverAuto: true },
    );
  }

  /**
   * 「들은 대화」 카드 보내기(research/2026-10-24-대화기록/계획.md 1단계 계약): 사용자이 누른 것이 승인 — 행동의 prepare(글만, 회의록 폴더 찾기·만들기는 실행 때) → ApprovalService.pressed(approved, decided_by me) → 실행. created: 승인 기록을 만든 직후(실행 전).
   */
  async press(req: TalkPress, created?: (a: Approval) => void): Promise<Approval> {
    const pick = (name: string) => {
      const a = this.actions.find((x) => x.name === name);
      if (!a || a.kind !== "write") throw new Error(`행동이 없음: ${name}`);
      return a;
    };
    let a: WriteAction;
    let p: { summary: string; detail: string; payload: unknown };
    if (req.target === "tasks") {
      a = pick("tasks_create_task");
      p = await a.prepare({ title: req.title, notes: req.notes, ...(req.due ? { due: req.due } : {}) });
    } else if (req.target === "calendar") {
      a = pick("calendar_create_event");
      // 시각이 없으면 종일(그날 하루)
      p = await a.prepare({
        title: req.title,
        start: req.time ? `${req.date}T${req.time}` : req.date,
        ...(req.time && req.endTime ? { end: `${req.date}T${req.endTime}` } : {}),
        ...(req.location ? { location: req.location } : {}),
        ...(req.description ? { description: req.description } : {}),
      });
    } else if (req.target === "sheet") {
      a = pick("sheets_append_rows");
      p = await a.prepare({ spreadsheet: req.spreadsheet, tab: req.tab, rows: req.rows });
      // 본문 문서는 실행 때 만든다(actions.ts sheets_append_rows execute 의 docs — 모델 도구 입력에는 없다)
      if (req.docs?.length)
        p = {
          ...p,
          detail: `${p.detail}\n\n본문 문서 ${req.docs.length}개를 먼저 만들어 본문 칸에 주소를 넣습니다(줄 넣기가 실패하면 휴지통으로):\n${req.docs.map((d) => `- ${d.folder}/${d.name}`).join("\n")}`,
          payload: { ...(p.payload as object), docs: req.docs },
        };
    } else {
      a = pick("drive_create_file");
      const base = await a.prepare({ name: req.name, content: req.content, kind: "doc" });
      // 폴더는 실행 때 이름으로 찾고 없으면 만든다(actions.ts drive_create_file execute 의 folderName)
      p = { ...base, detail: `폴더: ${req.folderName}(없으면 만듦)\n${base.detail}`, payload: { ...(base.payload as object), folderName: req.folderName } };
    }
    return this.approvals.pressed({ source: "agent", threadId: null, action: policyId(a.name), summary: p.summary, detail: p.detail, payload: p.payload }, created);
  }

  /** OAuth state: 10분 동안 한 번만 쓸 수 있는 임의 값 (CSRF 방지) */
  newState(): string {
    const s = randomBytes(24).toString("base64url");
    const now = Date.now();
    for (const [k, t] of this.states) if (now - t > 10 * 60_000) this.states.delete(k);
    this.states.set(s, now);
    return s;
  }

  consumeState(s: string): boolean {
    const t = this.states.get(s);
    this.states.delete(s);
    return t !== undefined && Date.now() - t <= 10 * 60_000;
  }

  /** 읽기 도구만 든 서버(안경 힌트 「찾아봄」 g2/hint-info.ts) — 쓰기 도구는 아예 넣지 않는다 */
  createReadServer(names?: readonly string[]) {
    const reads = this.actions.filter((a) => a.kind === "read" && (!names || names.includes(a.name)));
    return createSdkMcpServer({
      name: "google",
      version: "0.1.0",
      tools: reads.map((a) =>
        tool(a.name, a.description, a.input, async (args: unknown) => {
          try {
            if (a.kind !== "read") return text("읽기 도구가 아님", true);
            return text(await a.run(args));
          } catch (e) {
            return text(describeGoogleError(e), true);
          }
        }),
      ),
    });
  }

  /** 승인된 쓰기 행동 실행(GoogleApprovalPort). 승인 서비스는 등록된 execute 를 직접 부르지만, 설정·시험·바깥 입구가 같은 길로 부르게 둔다 */
  async execute(action: string, payload: unknown): Promise<ExecOutcome> {
    const a = this.actions.find((x) => policyId(x.name) === action);
    if (!a || a.kind !== "write") throw new Error(`Google 쓰기 행동이 없음: ${action}`);
    return a.execute(payload);
  }

  /** 설정 화면에 보일 연결 상태 */
  status(): Promise<unknown> {
    return this.auth.status();
  }

  /**
   * 비서 도구 레지스트리에 넣을 도구들(U04 레지스트리, 묶음 이름 "google").
   * 읽기는 바로 실행하고, 쓰기는 prepare 로 승인 카드 글만 만든다 — 실행은 승인 서비스가 승인 뒤에(모모 D-05).
   */
  tools(): OttoTool[] {
    return this.actions.map((a): OttoTool => {
      if (a.kind === "read") {
        return { kind: "read", name: a.name, description: a.description, input: a.input, run: async (args: unknown) => text(await a.run(args).catch(wrap)) } as OttoTool;
      }
      return {
        kind: "write",
        name: a.name,
        description: a.description,
        input: a.input,
        action: policyId(a.name),
        propose: async (args: unknown) => a.prepare(args).catch(wrap),
      } as OttoTool;
    });
  }
}

/** 오류를 읽을 문장으로 바꿔 다시 던진다(레지스트리가 도구 오류로 돌려줌) */
function wrap(e: unknown): never {
  throw new Error(describeGoogleError(e));
}

/** 시스템 지시의 「도구 묶음」 칸에 들어갈 안내 */
export const GOOGLE_GUIDE =
  "Google(캘린더·할 일·Gmail·Drive·문서·시트) 도구예요. 조회는 바로 하고, 만들기·고치기·보내기·공유는 승인 카드만 올려요(승인 전에는 실행되지 않아요). " +
  "승인 카드를 올린 뒤에는 결과를 기다리지 말고 올렸다고만 알려 주세요. 할 일과 기록의 원본은 OTTO 이고, Google 은 바깥 일정·메일·파일에만 써요.";

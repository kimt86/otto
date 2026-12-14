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
  INTERACTIVE_RETRY_DELAYS_MS,
  googleActions,
  policyId,
  type GoogleAction,
  type SecretStore,
  type WriteAction,
} from "@otto/connector-google";
import type { Approval, ExecOutcome } from "../db/repo.ts";
import { type ApprovalService } from "../approvals/service.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";

const text = (s: string, isError = false) => ({ content: [{ type: "text" as const, text: s }], ...(isError ? { isError } : {}) });

/** 행동 이름 — 지금 언어 글(승인 서비스가 listActions 때 읽는다) */
const LABELS: Record<string, () => string> = {
  calendar_list_calendars: () => t("coreWork.recordsGoogleCalendarListCalendars"),
  calendar_list_events: () => t("coreWork.recordsGoogleCalendarListEvents"),
  calendar_create_event: () => t("coreWork.recordsGoogleCalendarCreateEvent"),
  calendar_update_event: () => t("coreWork.recordsGoogleCalendarUpdateEvent"),
  calendar_delete_event: () => t("coreWork.recordsGoogleCalendarDeleteEvent"),
  tasks_list_lists: () => t("coreWork.recordsGoogleTasksListLists"),
  tasks_list_tasks: () => t("coreWork.recordsGoogleTasksListTasks"),
  tasks_create_task: () => t("coreWork.recordsGoogleTasksCreateTask"),
  tasks_update_task: () => t("coreWork.recordsGoogleTasksUpdateTask"),
  tasks_complete_task: () => t("coreWork.recordsGoogleTasksCompleteTask"),
  tasks_delete_task: () => t("coreWork.recordsGoogleTasksDeleteTask"),
  gmail_search: () => t("coreWork.recordsGoogleGmailSearch"),
  gmail_read_thread: () => t("coreWork.recordsGoogleGmailReadThread"),
  gmail_read_attachment: () => t("coreWork.recordsGoogleGmailReadAttachment"),
  gmail_create_draft: () => t("coreWork.recordsGoogleGmailCreateDraft"),
  gmail_send: () => t("coreWork.recordsGoogleGmailSend"),
  gmail_send_draft: () => t("coreWork.recordsGoogleGmailSendDraft"),
  drive_search: () => t("coreWork.recordsGoogleDriveSearch"),
  drive_read_file: () => t("coreWork.recordsGoogleDriveReadFile"),
  drive_create_file: () => t("coreWork.recordsGoogleDriveCreateFile"),
  drive_update_file: () => t("coreWork.recordsGoogleDriveUpdateFile"),
  drive_list_permissions: () => t("coreWork.recordsGoogleDriveListPermissions"),
  drive_share_file: () => t("coreWork.recordsGoogleDriveShareFile"),
  drive_unshare: () => t("coreWork.recordsGoogleDriveUnshare"),
  docs_read: () => t("coreWork.recordsGoogleDocsRead"),
  docs_create: () => t("coreWork.recordsGoogleDocsCreate"),
  docs_add_tab: () => t("coreWork.recordsGoogleDocsAddTab"),
  docs_write_tab: () => t("coreWork.recordsGoogleDocsWriteTab"),
  docs_rename_tab: () => t("coreWork.recordsGoogleDocsRenameTab"),
  docs_delete_tab: () => t("coreWork.recordsGoogleDocsDeleteTab"),
  sheets_list_tabs: () => t("coreWork.recordsGoogleSheetsListTabs"),
  sheets_read_range: () => t("coreWork.recordsGoogleSheetsReadRange"),
  sheets_append_rows: () => t("coreWork.recordsGoogleSheetsAppendRows"),
  sheets_update_range: () => t("coreWork.recordsGoogleSheetsUpdateRange"),
};

/** 실행·조회 오류를 사용자과 모모가 읽을 문장으로 */
export function describeGoogleError(e: unknown): string {
  if (e instanceof GoogleAuthError) return t("coreWork.recordsGoogleErrReconnect", { msg: e.message });
  if (e instanceof GoogleApiError) {
    // GCP 프로젝트에서 그 API(예: Sheets)를 켜지 않았으면 403 "… has not been used in project … or it is disabled"
    if (e.status === 403 && /has not been used in project|it is disabled|SERVICE_DISABLED/i.test(e.message)) {
      return t("coreWork.recordsGoogleErrApiDisabled", { msg: e.message });
    }
    if (e.status === 403) return t("coreWork.recordsGoogleErr403", { msg: e.message });
    if (e.status === 404) return t("coreWork.recordsGoogleErr404", { msg: e.message });
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * core 의 Google 호출은 모두 사람이 답을 기다리는 길(말 명령·확인 카드 실행·오늘 화면·HUD)이라 잠깐의 장애 다시 부르기를 1초 안으로 줄인다.
 * 일괄 가져오기(scripts/cutover)는 GoogleApi 기본값(1·2·4·8초)을 그대로 쓴다. (C1-4)
 */
function interactiveApi(auth: GoogleAuth, fetchFn: typeof fetch | undefined) {
  return new GoogleApi(auth, fetchFn, undefined, INTERACTIVE_RETRY_DELAYS_MS);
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
    this.actions = googleActions(interactiveApi(this.auth, deps.fetch));
    this.approvals = deps.approvals;
    for (const a of this.actions) {
      this.approvals.register({
        id: policyId(a.name),
        kind: a.kind,
        get label() {
          return LABELS[a.name]?.() ?? a.name;
        },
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
    const r = await listEvents(interactiveApi(this.auth, this.fetchFn), { calendarId: "primary", timeMin, timeMax, max });
    return r.items ?? [];
  }

  /**
   * 모모 홈 "할 일"·할 일 전체(GET /api/tasks): 모든 목록(10개까지)의 안 끝난 할 일 전부(목록당 100개까지) — 읽기만.
   * 기한 없는 할 일도 받으려고 dueMax 를 주지 않는다(공식 문서는 dueMax 를 줄 때 기한 없는 것을 어떻게 하는지 말하지 않음 —
   * research/2026-10-23-모모탭/A-메모.md). 기한으로 고르기는 core(today.ts)가 한다.
   */
  async openTasks() {
    const api = interactiveApi(this.auth, this.fetchFn);
    const lists = ((await listTaskLists(api)).items ?? []).slice(0, 10);
    const per = await Promise.all(
      lists.map(async (l) =>
        ((await listTasks(api, { listId: l.id, showCompleted: false, max: 100 })).items ?? []).map((t) => ({ ...t, listId: l.id, listTitle: l.title })),
      ),
    );
    return per.flat();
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
            if (a.kind !== "read") return text(t("coreWork.recordsGoogleErrNotRead"), true);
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
    // i18n-ignore — 개발자 오류(등록 안 된 행동 id)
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
  // i18n-ignore — 모델 지시문
  "Google(캘린더·할 일·Gmail·Drive·문서·시트) 도구예요. 조회는 바로 하고, 만들기·고치기·보내기·공유는 승인 카드만 올려요(승인 전에는 실행되지 않아요). " +
  // i18n-ignore — 모델 지시문
  "승인 카드를 올린 뒤에는 결과를 기다리지 말고 올렸다고만 알려 주세요. 할 일과 기록의 원본은 OTTO 이고, Google 은 바깥 일정·메일·파일에만 써요.";

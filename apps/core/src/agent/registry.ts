// OTTO 비서 도구 레지스트리(U04). 모모 runtime 은 google·cc·listen·nanalog 도구 서버를 직접 import 했다.
// i18n-ignore-file — 개발자 오류(등록 검사)와 도구 결과(모델이 읽는 글) — 화면에 안 나감
// OTTO 는 각 단위가 제 모듈 setup 에서 registerTools(묶음 이름, 도구들)로 넣고, runtime 은 이 레지스트리만 본다
// (docs/migration.md §7 U04, docs/open-items.md 「에이전트 도구 묶음」).
//
// 도구 종류:
//  - read:   조회. 바로 실행(승인 카드 없음).
//  - direct: 쓰기지만 OTTO 자신의 것(기억 등)이라 승인 없이 바로. 감사 로그는 도구가 남긴다(모모 memory 도구와 같음).
//  - write:  바깥에 닿는 쓰기. 도구를 불러도 바로 실행하지 않고 승인 서비스에 제안한다 → 정책(policy.yaml)이
//            ask 면 승인 카드(pending), auto 면 실행까지(감사 로그). 에이전트는 결과를 기다리지 않는다(모모 D-05).
// 도구 이름은 SDK 에서 mcp__<묶음>__<도구> 로 보인다. tool-gate 는 등록된 이름만 허용한다.
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import type { z } from "zod";
import { ApprovalError, type ApprovalService } from "../approvals/service.ts";

export type ToolKind = "read" | "direct" | "write";

export interface ToolCtx {
  /** 이 도구를 부른 대화 */
  threadId: string;
  /**
   * 지금 턴이 「오토야」로 시작한 말 명령인가(U29 — O-14). 있으면 쓰기 도구는 승인 카드 대신 말 명령 서비스(InvokeDeps.wakeWrite)로:
   * 되돌릴 수 있는 행동은 바로 실행, 되돌릴 수 없는 것만 확인 카드. 턴마다 바뀌므로 함수로 받는다.
   */
  wake?: () => WakeContext | null;
  /**
   * 지금 턴이 바깥 에이전트(MCP otto_say — O-75)가 보낸 말인가. 있으면 externalBlock 이 막는 도구는 부르지 못한다
   * (비밀 보관함 · 카드 없이 바로 쓰는 direct 도구 · 사용자 브라우저·메일 본문 같은 남의 글 읽기). 쓰기는 평소처럼 승인 카드(「오토야」 길 아님).
   */
  external?: () => ExternalContext | null;
  /** 등록해 둔 자동화가 스스로 도는 턴인가(O-118). automationBlock 이 막는 도구는 부르지 못한다 */
  automation?: () => boolean;
  /** 이 턴의 답 아래에 문서를 띄운다(O-77 — 도구 doc_show·doc_update). 답 메시지 meta.docs 로 남는다 */
  attachDoc?: (d: TurnDoc) => void;
}

/** 답에 붙은 대화 안 문서 */
export interface TurnDoc {
  id: string;
  v: number;
  title: string;
  /** 없으면 문서(O-77), board 면 대시보드(O-81) */
  kind?: "board";
}

/** 바깥 에이전트 턴의 맥락(O-75) */
export interface ExternalContext {
  /** 토큰·OAuth 앱 이름 */
  client: string;
}

/** 바깥 에이전트 턴에서 통째로 닫는 도구 묶음: 비밀 보관함 · 사용자 브라우저·Aside 기억 읽기(asideread) · 화면(screen — 탭 이름과 문서에 봉인된 자료에서 온 글이 있을 수 있다, O-77) */
export const EXTERNAL_SEALED: ReadonlySet<string> = new Set(["vault", "asideread", "screen", "boards", "automations"]);
/**
 * 바깥 턴에서 닫는 낱개 읽기 도구(묶음.이름): 메일 본문·첨부, Drive·Docs·Sheets 내용, 저장소 파일 원문 — 남이 쓴 글이 바깥 앱으로 그대로 나가고,
 * 그 글 속 지시가 바깥 턴을 움직일 수 있어서. 일정·OTTO 자신의 데이터(할 일·기록·쪽·프로젝트) 읽기는 그대로 연다.
 */
export const EXTERNAL_SEALED_TOOLS: ReadonlySet<string> = new Set([
  "google.gmail_search",
  "google.gmail_read_thread",
  "google.gmail_read_attachment",
  "google.drive_read_file",
  "google.docs_read",
  "google.sheets_read_range",
  // 저장소 파일 원문(.env 같은 것이 섞일 수 있음) — 세션 목록·상태 문서는 그대로
  "claude_code.cc_read_file",
  // 카카오톡 대화·미리보기(O-76) — 남이 쓴 글
  "kakaotalk.kakao_list_chats",
  "kakaotalk.kakao_read_messages",
  "kakaotalk.kakao_view_image",
]);

/**
 * 바깥 턴(O-75)에서 이 도구를 막을 까닭(막지 않으면 null).
 * 카드 없이 바로 쓰는 direct 도구(기억 파일·기억 사실·쪽·계획·기록 줄·프로젝트 등)는 모두 막는다 — 바깥에서 온 글이
 * 기억 파일에 남으면 다음 턴마다 지시처럼 읽히는(오래 남는 프롬프트 주입) 길이라서. 쓰기(write)는 승인 카드로 가니 그대로.
 */
export function externalBlock(group: string, t: Pick<OttoTool, "kind" | "name">): string | null {
  if (group === "vault") return "이 말은 바깥 에이전트 앱을 거쳐 왔어요 — 비밀 보관함은 OTTO 앱에서 사용자가 직접 물을 때만 열어요."; // i18n-ignore — 모델에게 가는 글
  if (group === "screen") return "이 말은 바깥 에이전트 앱을 거쳐 왔어요 — 화면의 탭과 문서는 OTTO 앱에서만 다뤄요. 글로 답하세요."; // i18n-ignore — 모델에게 가는 글
  if (EXTERNAL_SEALED.has(group) || EXTERNAL_SEALED_TOOLS.has(`${group}.${t.name}`))
    return "이 말은 바깥 에이전트 앱을 거쳐 왔어요 — 브라우저·메일·문서 내용은 OTTO 앱에서 사용자가 직접 물을 때만 읽어요."; // i18n-ignore — 모델에게 가는 글
  if (t.kind === "direct") return "이 말은 바깥 에이전트 앱을 거쳐 왔어요 — 기억·쪽·계획·기록을 바로 바꾸는 도구는 OTTO 앱에서만 써요. 필요하면 사용자에게 OTTO 앱에서 말해 달라고 답하세요."; // i18n-ignore — 모델에게 가는 글
  return null;
}

/**
 * 자동화가 스스로 도는 턴(O-118)에서 막을 까닭. 사용자가 보고 있지 않고 남이 쓴 글(알림·카카오톡)을 읽는 차례라,
 * 그 글이 다음 턴까지 남는 길(자동화 등록·기억 쓰기)과 비밀 보관함·화면 탭을 닫는다. 바깥 쓰기는 평소처럼 승인 카드.
 */
export function automationBlock(group: string, t: Pick<OttoTool, "kind">): string | null {
  if (group === "vault" || group === "automations" || group === "screen" || (group === "memory" && t.kind !== "read"))
    return "자동화가 스스로 도는 차례에는 쓸 수 없는 도구예요 — 필요하면 답에 적어 사용자가 직접 시키게 하세요."; // i18n-ignore — 모델에게 가는 글
  return null;
}

/** 「오토야」 말 명령 턴의 맥락 */
export interface WakeContext {
  /** 들은·쓴 말 그대로 */
  utterance: string;
  via: "glass" | "phone" | "input";
}

/** 「오토야」 턴의 쓰기(command/service.ts CommandService.wakeWrite). null 이면 보통 길(승인 카드) */
export type WakeWriter = (action: string, p: ProposalText, c: { threadId: string; wake: WakeContext }) => Promise<ToolResult | null>;

/** 도구 결과 한 토막. 사진(O-76)은 MCP image 모양 그대로 SDK 로 넘어가 모델이 본다. 글만 쓰는 곳은 resultText 로 읽는다 */
export type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string; text?: undefined };

export interface ToolResult {
  [k: string]: unknown;
  content: ToolContent[];
  isError?: boolean;
}

type Shape = z.ZodRawShape;
type Args<S extends Shape> = z.infer<z.ZodObject<S>>;

interface ToolBase<S extends Shape> {
  /** 묶음 안 도구 이름(영문 소문자·숫자·밑줄) */
  name: string;
  description: string;
  input: S;
}

export interface RunTool<S extends Shape = Shape> extends ToolBase<S> {
  kind: "read" | "direct";
  run(args: Args<S>, ctx: ToolCtx): Promise<ToolResult>;
}

/** 승인 카드에 올릴 내용 */
export interface ProposalText {
  summary: string;
  detail: string;
  payload: unknown;
}

export interface WriteTool<S extends Shape = Shape> extends ToolBase<S> {
  kind: "write";
  /** 승인 서비스에 등록한 행동 ID(예: google.gmail_send). 등록·실행 함수는 그 단위가 approvals.register 로 넣는다 */
  action: string;
  /** 도구 입력 → 승인 카드 글. 입력이 틀리면 Error 를 던진다(도구 오류로 돌아감) */
  propose(args: Args<S>, ctx: ToolCtx): ProposalText | Promise<ProposalText>;
}

export type OttoTool = RunTool<any> | WriteTool<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** 타입을 살려 도구 하나를 만든다(입력 모양에서 run·propose 의 args 타입을 끌어냄) */
export function ottoTool<S extends Shape>(t: RunTool<S> | WriteTool<S>): OttoTool {
  return t as OttoTool;
}

/** 결과의 글만. 사진은 자리만 남긴다 */
export const resultText = (r: ToolResult): string => r.content.map((c) => (c.type === "text" ? c.text : "(사진)")).join("\n"); // i18n-ignore — 모델에게 가는 글

export const text = (t: string): ToolResult => ({ content: [{ type: "text", text: t }] });
export const fail = (t: string): ToolResult => ({ content: [{ type: "text", text: t }], isError: true });

const GROUP_RE = /^[a-z][a-z0-9_]{0,31}$/;
const TOOL_RE = /^[a-z][a-z0-9_]{0,63}$/;
/** 내장 MCP 이름 머리 */
export const MCP_PREFIX = "mcp__";

export interface InvokeDeps {
  approvals?: ApprovalService | undefined;
  /** 「오토야」 턴의 쓰기(U29). ctx.wake 가 있을 때만 부른다 */
  wakeWrite?: WakeWriter | undefined;
}

export class ToolRegistry {
  private readonly groups = new Map<string, OttoTool[]>();
  private readonly guideText = new Map<string, string>();

  /**
   * 도구 묶음 등록. 같은 묶음 이름을 두 번 넣거나 묶음 안 도구 이름이 겹치면 던진다.
   * guide: 시스템 지시의 「도구 묶음」 칸에 들어갈 안내(이 묶음을 언제·어떻게 쓰나) — 등록된 묶음만 지시에 나온다.
   */
  registerTools(name: string, tools: OttoTool[], o: { guide?: string } = {}): void {
    if (!GROUP_RE.test(name)) throw new Error(`도구 묶음 이름 형식이 잘못됨: ${name}`);
    if (this.groups.has(name)) throw new Error(`도구 묶음 중복 등록: ${name}`);
    const seen = new Set<string>();
    for (const t of tools) {
      if (!TOOL_RE.test(t.name)) throw new Error(`도구 이름 형식이 잘못됨: ${name}.${t.name}`);
      if (seen.has(t.name)) throw new Error(`도구 이름 중복: ${name}.${t.name}`);
      if (t.kind === "write" && !t.action) throw new Error(`쓰기 도구에 승인 행동 ID 가 없음: ${name}.${t.name}`);
      seen.add(t.name);
    }
    this.groups.set(name, [...tools]);
    if (o.guide?.trim()) this.guideText.set(name, o.guide.trim());
  }

  /**
   * 이미 등록된 묶음에 도구를 더한다(U20 — 프로젝트 모듈이 cc 묶음에 cc_projects 를 붙임: 묶음 주인 모듈이 그 서비스를 import 하지 않게).
   * 묶음이 없거나 이름이 겹치면 던진다. 대화 런타임은 처음 쓸 때 만들어지므로 모듈 setup 에서만 부른다.
   */
  addTools(name: string, tools: OttoTool[]): void {
    const cur = this.groups.get(name);
    if (!cur) throw new Error(`없는 도구 묶음에 더하기: ${name}`);
    const seen = new Set(cur.map((t) => t.name));
    for (const t of tools) {
      if (!TOOL_RE.test(t.name)) throw new Error(`도구 이름 형식이 잘못됨: ${name}.${t.name}`);
      if (seen.has(t.name)) throw new Error(`도구 이름 중복: ${name}.${t.name}`);
      if (t.kind === "write" && !t.action) throw new Error(`쓰기 도구에 승인 행동 ID 가 없음: ${name}.${t.name}`);
      seen.add(t.name);
    }
    cur.push(...tools);
  }

  /** 시스템 지시에 넣을 묶음 안내(등록 순) */
  guides(): { name: string; guide: string }[] {
    return [...this.guideText].map(([name, guide]) => ({ name, guide }));
  }

  /** 등록된 묶음 이름들(등록 순) */
  names(): string[] {
    return [...this.groups.keys()];
  }

  tools(group: string): readonly OttoTool[] {
    return this.groups.get(group) ?? [];
  }

  /** SDK 가 보는 이름(mcp__묶음__도구) → 도구. 없으면 null */
  find(fullName: string): { group: string; tool: OttoTool } | null {
    if (!fullName.startsWith(MCP_PREFIX)) return null;
    const rest = fullName.slice(MCP_PREFIX.length);
    const i = rest.indexOf("__");
    if (i <= 0) return null;
    const group = rest.slice(0, i);
    const t = this.groups.get(group)?.find((x) => x.name === rest.slice(i + 2));
    return t ? { group, tool: t } : null;
  }

  /** 도구 하나 부르기(SDK 서버 처리기와 시험이 같이 쓴다). write 는 승인 서비스를 거친다 */
  async invoke(group: string, name: string, args: unknown, ctx: ToolCtx, deps: InvokeDeps = {}): Promise<ToolResult> {
    const t = this.groups.get(group)?.find((x) => x.name === name);
    if (!t) return fail(`등록되지 않은 도구: ${group}.${name}`);
    if (ctx.external?.()) {
      const why = externalBlock(group, t);
      if (why) return fail(why);
    }
    if (ctx.automation?.()) {
      const why = automationBlock(group, t);
      if (why) return fail(why);
    }
    try {
      if (t.kind !== "write") return await t.run(args as never, ctx);
      const wake = ctx.wake?.() ?? null;
      if (wake && deps.wakeWrite) {
        const p = await t.propose(args as never, ctx);
        const r = await deps.wakeWrite(t.action, p, { threadId: ctx.threadId, wake });
        if (r) return r;
      }
      return await proposeWrite(t, args, ctx, deps.approvals);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  }

  /** 대화 하나에 줄 SDK 도구 서버들(묶음마다 하나). 등록이 없으면 {} */
  servers(ctx: ToolCtx, deps: InvokeDeps = {}): Record<string, McpSdkServerConfigWithInstance> {
    const out: Record<string, McpSdkServerConfigWithInstance> = {};
    for (const [group, tools] of this.groups) {
      out[group] = createSdkMcpServer({
        name: group,
        version: "0.1.0",
        tools: tools.map((t) => tool(t.name, t.description, t.input, (args) => this.invoke(group, t.name, args, ctx, deps))),
      });
    }
    return out;
  }
}

/** 쓰기 도구: 승인 서비스에 제안(정책 ask → 카드, auto → 실행). 바로 실행하지 않는다 */
async function proposeWrite(t: WriteTool, args: unknown, ctx: ToolCtx, approvals: ApprovalService | undefined): Promise<ToolResult> {
  if (!approvals) return fail("승인 서비스가 없어 쓰기 도구를 쓸 수 없어요");
  const p = await t.propose(args as never, ctx);
  try {
    const a = await approvals.propose({ source: "agent", threadId: ctx.threadId, action: t.action, summary: p.summary, detail: p.detail, payload: p.payload });
    if (a.status === "pending") return text(`승인 요청을 올렸어요(아직 실행 안 됨): ${a.summary}`);
    if (a.execStatus === "succeeded") return text(`자동 실행됨: ${a.execResult?.text ?? a.summary}`);
    if (a.execStatus === "failed") return fail(`자동 실행했지만 실패: ${a.execResult?.text ?? ""}`.trim());
    return text(`승인 상태: ${a.status}`);
  } catch (e) {
    if (e instanceof ApprovalError) return fail(e.message);
    throw e;
  }
}

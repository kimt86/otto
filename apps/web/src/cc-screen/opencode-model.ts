// opencode 로 이어 하기(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md 「웹」) — 화면 글을 정하는 순수 함수.
// 띠: 「opencode · DeepSeek」 표지 · 모델 짧은 이름 · 상태 · 누적 $ · 옮긴 칸 수. 상태 글은 기준 O2 의 「일하는 중 / 끝남 / 권한 기다림」.
import type { OcMessage, OcState } from "../api.ts";
import type { Tone } from "../ui/index.ts";

/** 사진·파일을 붙이려 할 때(core 409 글과 같게) */
export const OC_TEXT_ONLY = "opencode 모드에서는 글만 보냅니다";

/** 모델 만든 곳 이름(표지에). 모르는 이름은 첫 글자만 대문자 */
const VENDORS: Record<string, string> = {
  deepseek: "DeepSeek",
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  qwen: "Qwen",
  moonshotai: "Kimi",
  "x-ai": "xAI",
  mistralai: "Mistral",
  "meta-llama": "Llama",
  "z-ai": "GLM",
};

/** "openrouter/deepseek/deepseek-v4.1-flash" → "DeepSeek" (가운데 칸, 없으면 마지막 칸 앞부분) */
export function ocVendor(model: string): string {
  const parts = model.split("/").filter(Boolean);
  const raw = (parts.length >= 3 ? parts[parts.length - 2] : parts.length === 2 ? parts[0] : (parts[0] ?? "").split("-")[0]) ?? "";
  if (!raw) return "모델";
  return VENDORS[raw.toLowerCase()] ?? raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** "openrouter/deepseek/deepseek-v4.1-flash" → "deepseek-v4.1-flash" */
export function ocModelShort(model: string): string {
  const parts = model.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? model;
}

/** 표지 글: 「opencode · DeepSeek」 — Claude Code 세션과 헷갈리지 않게 */
export const ocTag = (model: string) => `opencode · ${ocVendor(model)}`;

/** 누적 비용: 0 이면 $0, 1달러 밑은 소수 넷째 자리, 위는 둘째 자리 */
export function ocCostText(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) return "$0";
  return `$${cost < 1 ? cost.toFixed(4) : cost.toFixed(2)}`;
}

/** 띠의 상태 글과 색. ready 는 옮기기 전(첫 명령 기다림)과 뒤(끝남)를 나눈다 */
export function ocStatusView(s: Pick<OcState, "status" | "ocSessionId" | "messages">): { text: string; tone: Tone } {
  switch (s.status) {
    case "busy":
      return { text: "일하는 중", tone: "blue" };
    case "permission":
      return { text: "권한 기다림", tone: "amber" };
    case "error":
      return { text: "오류", tone: "red" };
    case "off":
      return { text: "꺼짐", tone: "gray" };
    default:
      return s.ocSessionId === null && !s.messages.some((m) => m.role !== "handoff") ? { text: "첫 명령을 기다림", tone: "gray" } : { text: "끝남", tone: "green" };
  }
}

/** 옮긴 것 한 줄(접힌 handoff 줄): 「Claude Code 대화 12칸을 옮김」 */
export function handoffLine(h: OcState["handoff"]): string {
  return h ? `Claude Code 대화 ${h.turns.toLocaleString()}칸을 옮김` : "Claude Code 대화를 옮김";
}

/** 도구 줄 상태 → 기존 도구 줄 모양(ccs-toolrow--running|ok|failed) */
export const OC_TOOL_STATUS = { running: "running", completed: "ok", error: "failed" } as const;

/** 시:분(오늘) 또는 월/일 시:분 */
export function ocTime(iso: string, now: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return new Date(now).toDateString() === d.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/** 대화 끝의 기다림 줄: 일하는 중(답이 아직 안 왔거나 안 끝남) · 권한 기다림 · 없음 */
export function ocTail(s: Pick<OcState, "status" | "messages">): "busy" | "permission" | null {
  if (s.status === "permission") return "permission";
  if (s.status !== "busy") return null;
  return "busy";
}

/** 이 세션 화면을 opencode 모드로 그리나: 켰으면(available 이 나중에 false 가 돼도 띠로 까닭·돌아가기를 보인다) */
export const ocActive = (s: OcState | null | undefined): s is OcState => !!s?.on;

/** 머리 단추를 보이나: 쓸 수 있거나(켜기) 이미 켰으면(돌아가기) */
export const ocToggleShown = (s: OcState | null | undefined): s is OcState => !!s && (s.available || s.on);

export type { OcMessage, OcState };

/** 입력칸이 보는 마지막 내 명령: id 와, 그 뒤에 끝난 답(assistant done)이 있는지 — 실패한 명령의 글을 되돌릴 때(O6) */
export function ocLastTurn(messages: readonly OcMessage[]): { lastUserId: string | null; answered: boolean } {
  let i = messages.length - 1;
  while (i >= 0 && messages[i]!.role !== "user") i--;
  if (i < 0) return { lastUserId: null, answered: false };
  return { lastUserId: messages[i]!.id, answered: messages.slice(i + 1).some((m) => m.role === "assistant" && m.done === true) };
}

/** 보낸 opencode 명령을 지켜보다: restore = 그 명령이 실패로 끝남(글을 되돌림), clear = 답을 끝까지 받음, wait = 아직 */
export function ocSentWatch(
  sent: { before: string | null },
  oc: { busy: boolean; failed?: string | null; lastUserId?: string | null; answered?: boolean },
): "restore" | "clear" | "wait" {
  const last = oc.lastUserId ?? null;
  if (last === null || last === sent.before) return "wait"; // 보낸 명령이 아직 대화에 안 들어옴(옛 오류 상태는 보지 않는다)
  if (oc.failed) return "restore";
  return oc.answered && !oc.busy ? "clear" : "wait";
}

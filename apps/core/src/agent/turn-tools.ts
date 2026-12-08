// OTTO 답 메시지(모모 agent/turn-tools.ts 그대로)의 도구 줄·결과물 카드(2026-10-21 S2a 계약 7). 앞으로의 답에만 저장한다(옛 답은 없음).
//  - 도구 줄: 메인 턴(서브 에이전트 안 말고)에서 모델이 부른 도구 — 이름, 한 줄 요약(입력에서, 실패면 오류 첫 줄), 성공 여부.
//    요약은 비밀값처럼 보이는 것을 가리고 짧게 자른다(긴 도구 출력은 남기지 않는다).
//  - 결과물: 실제로 만들어진 것만 — 이 턴에 정책으로 자동 실행돼 성공한 승인, 그리고 이 턴을 열 때 OTTO 에게 알린(approval_updates)
//    승인 중 실행에 성공한 것. 승인 카드만 올린 것(아직 실행 전)은 결과물이 아니다.
import { clipText, redactSecrets } from "@otto/shared";
import type { Approval } from "../db/repo.ts";

export interface ToolLine {
  name: string;
  summary: string;
  ok: boolean;
}

export type ArtifactKind = "doc" | "draft" | "event" | "task" | "link";
export interface Artifact {
  kind: ArtifactKind;
  title: string;
  url?: string;
}

/** 한 턴에 남기는 도구 줄 수 상한 */
export const MAX_TOOL_LINES = 40;
const SUMMARY_MAX = 160;
const ERROR_MAX = 120;

/** 요약에 먼저 쓰는 입력 칸(앞쪽일수록 먼저) */
const SUMMARY_KEYS = ["query", "q", "title", "subject", "summary", "name", "file_path", "path", "url", "text", "content", "prompt", "description", "id"];

const SECRET_KEY = /pass|secret|token|key|pin|otp/i;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** 도구 입력 → 한 줄 요약(비밀값 가림, 160자) */
export function toolSummary(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const o = input as Record<string, unknown>;
  let out = "";
  for (const k of SUMMARY_KEYS) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) {
      out = v;
      break;
    }
    if (typeof v === "number") {
      out = `${k} ${v}`;
      break;
    }
  }
  if (!out) {
    const parts = Object.entries(o)
      // 비밀번호·토큰 같은 칸은 요약에 넣지 않는다(gmail_read_attachment 의 password 등)
      .filter(([k, v]) => !SECRET_KEY.test(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean"))
      .slice(0, 3)
      .map(([k, v]) => `${k}=${String(v)}`);
    out = parts.join(" ");
  }
  return clipText(oneLine(redactSecrets(out)), SUMMARY_MAX);
}

/** 도구 결과(tool_result content) → 첫 줄 글 */
export function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    for (const c of content) if (c && typeof c === "object" && (c as { type?: unknown }).type === "text") return String((c as { text?: unknown }).text ?? "");
  }
  return "";
}

/** 한 턴 동안 도구 사용을 모은다(tool_use → tool_result 짝짓기) */
export class ToolTracker {
  private readonly lines: (ToolLine & { id: string; done: boolean })[] = [];

  use(id: string, name: string, input: unknown): void {
    if (this.lines.length >= MAX_TOOL_LINES || this.lines.some((l) => l.id === id)) return;
    this.lines.push({ id, name: name.slice(0, 200), summary: toolSummary(input), ok: true, done: false });
  }

  result(id: string, isError: boolean, content: unknown): void {
    const l = this.lines.find((x) => x.id === id);
    if (!l) return;
    l.done = true;
    if (isError) {
      l.ok = false;
      const err = clipText(oneLine(redactSecrets(resultText(content).split("\n").find((x) => x.trim()) ?? "")), ERROR_MAX);
      if (err) l.summary = clipText(l.summary ? `${l.summary} — ${err}` : err, SUMMARY_MAX + ERROR_MAX);
    }
  }

  /** 끝난 턴의 도구 줄. 결과를 못 받은 도구(턴이 멈춤·실패)는 ok=false */
  finish(): ToolLine[] {
    return this.lines.map(({ name, summary, done, ok }) => ({ name, summary, ok: done && ok }));
  }
}

const KIND: Record<string, ArtifactKind> = {
  calendar_create_event: "event",
  calendar_update_event: "event",
  tasks_create_task: "task",
  tasks_update_task: "task",
  tasks_complete_task: "task",
  gmail_create_draft: "draft",
  drive_create_file: "doc",
  drive_update_file: "doc",
  drive_share_file: "doc",
  docs_create: "doc",
  docs_add_tab: "doc",
  docs_write_tab: "doc",
  docs_rename_tab: "doc",
  docs_delete_tab: "doc",
  sheets_append_rows: "doc",
  sheets_update_range: "doc",
};

/** 실행에 성공한 승인 → 결과물(종류를 모르고 링크도 없으면 없음) */
export function artifactOf(a: Pick<Approval, "action" | "summary" | "execStatus" | "execResult">): Artifact | null {
  if (a.execStatus !== "succeeded") return null;
  const name = a.action.replace(/^google\./, "");
  const link = a.execResult?.link;
  const url = typeof link === "string" && /^https:\/\//.test(link) ? link.slice(0, 2000) : undefined;
  const kind = KIND[name] ?? (url ? "link" : null);
  if (!kind) return null;
  return { kind, title: clipText(oneLine(redactSecrets(a.summary)), 200), ...(url ? { url } : {}) };
}

/** 이 턴의 결과물: 알림으로 받은 승인(정책 자동 실행 것은 빼고 — 그 턴에 이미 넣었다) + 이 턴에 자동 실행된 승인. 같은 승인은 한 번 */
export function turnArtifacts(notified: Approval[], autoInTurn: Approval[]): Artifact[] {
  const seen = new Set<string>();
  const out: Artifact[] = [];
  for (const a of [...notified.filter((x) => x.status !== "auto_approved"), ...autoInTurn]) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const art = artifactOf(a);
    if (art) out.push(art);
  }
  return out.slice(0, 20);
}

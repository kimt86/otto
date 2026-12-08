// 세션에서 지금 도는 쉘 명령·모니터(2026-11-02 사용자 「도는 쉘과 무슨 일인지」): 세션 기록(<세션 ID>.jsonl) 끝을 읽어
// Bash·Monitor 도구 호출 가운데 아직 안 끝난 것을 찾는다(Claude Code 2.1.31x 실측 모양).
//  - 앞쪽 Bash: tool_use 뒤 tool_result 가 아직 없음(화면이 일하는 중일 때만 live.ts 가 남긴다).
//  - 뒤쪽 Bash(run_in_background)·Monitor: tool_result 가 「… running in background with ID: <id>」·「Monitor started · task <id>」로 오고,
//    끝나면 <task-notification> 의 <tool-use-id>(또는 <task-id>)가 사용자 줄·queue-operation 줄로 온다. TaskStop·KillShell 로 멈춰도 끝.
//  - 대화 줄(type assistant·user)과 queue-operation 줄만 본다(api-request-blob 은 지난 요청 사본).
// 보내는 것은 도구 설명 한 줄과 명령 앞부분(비밀값 가림)뿐. 출력·결과 원문은 보내지 않는다. 오래전에 띄워 읽는 끝(2MB) 밖이면 못 본다.
import { open } from "node:fs/promises";
import { LIVE_SHELL_CMD_MAX, LIVE_SHELL_DESC_MAX, LIVE_SHELLS_MAX, redactSecrets, type LiveShell } from "@otto/shared";

const TAIL = 2 * 1024 * 1024;

type Json = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

interface Pending extends LiveShell {
  id: string;
  taskId: string | null;
  /** tool_result 를 받음(앞쪽이면 끝, 뒤쪽이면 띄워짐) */
  answered: boolean;
}

/** 명령 → 한 줄, 비밀값 가림, 앞부분만 */
export function shortCommand(cmd: string): string {
  const one = redactSecrets(cmd).replace(/\s+/g, " ").trim();
  return one.length > LIVE_SHELL_CMD_MAX ? `${one.slice(0, LIVE_SHELL_CMD_MAX - 1)}…` : one;
}

const resultText = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && typeof x === "object" ? str((x as Json).text) : "")).join("\n") : "";

/** 기록 줄들(오래된 것부터) → 지금 도는 쉘·모니터(먼저 띄운 것부터) */
export function runningShells(lines: readonly string[]): LiveShell[] {
  const byId = new Map<string, Pending>();
  const byTask = new Map<string, string>();
  const finish = (toolUseId: string | undefined, taskId: string | undefined) => {
    const id = toolUseId ?? (taskId ? byTask.get(taskId) : undefined);
    if (id) byId.delete(id);
  };
  for (const line of lines) {
    // 빠른 거르기: 관계있는 줄만 JSON 으로 푼다
    if (!line.includes('"tool_use"') && !line.includes('"tool_result"') && !line.includes("task-notification")) continue;
    let o: Json;
    try {
      o = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    // queue-operation 줄(content 가 글) — 끝남 알림
    if (typeof o.content === "string" && o.content.includes("<task-notification>")) {
      for (const n of notifications(o.content)) finish(n.toolUseId, n.taskId);
      continue;
    }
    // 대화 줄만 본다 — api-request-blob 같은 줄은 지난 요청 사본이라 옛 도구 호출이 다시 들어 있다(2.1.31x 실측)
    if (o.type !== "assistant" && o.type !== "user") continue;
    const msg = o.message as Json | undefined;
    const content = msg?.content;
    if (typeof content === "string") {
      if (content.includes("<task-notification>")) for (const n of notifications(content)) finish(n.toolUseId, n.taskId);
      continue;
    }
    if (!Array.isArray(content)) continue;
    const at = str(o.timestamp).slice(0, 40);
    for (const b of content as Json[]) {
      if (b?.type === "tool_use" && typeof b.id === "string") {
        const input = b.input && typeof b.input === "object" && !Array.isArray(b.input) ? (b.input as Json) : {};
        if (b.name === "Bash" || b.name === "Monitor") {
          const monitor = b.name === "Monitor";
          byId.set(b.id, {
            id: b.id,
            kind: monitor ? "monitor" : "shell",
            description: str(input.description).replace(/\s+/g, " ").trim().slice(0, LIVE_SHELL_DESC_MAX),
            command: shortCommand(str(input.command)),
            background: monitor || input.run_in_background === true,
            startedAt: at,
            taskId: null,
            answered: false,
          });
        } else if (b.name === "TaskStop" || b.name === "KillShell" || b.name === "KillBash") {
          finish(undefined, str(input.task_id) || str(input.shell_id) || str(input.id) || undefined);
        }
      } else if (b?.type === "tool_result" && typeof b.tool_use_id === "string") {
        const p = byId.get(b.tool_use_id);
        if (p) {
          const text = resultText(b.content);
          const task = /running in background with ID:\s*([A-Za-z0-9_-]+)/.exec(text) ?? /Monitor started\b.*?\btask\s+([A-Za-z0-9_-]+)/.exec(text);
          if (!p.background || b.is_error === true || !task) byId.delete(p.id);
          else {
            p.answered = true;
            p.taskId = task[1]!;
            byTask.set(p.taskId, p.id);
          }
        }
        if (typeof b.content === "string" && b.content.includes("<task-notification>")) for (const n of notifications(b.content)) finish(n.toolUseId, n.taskId);
      } else if (b?.type === "text" && typeof b.text === "string" && b.text.includes("<task-notification>")) {
        for (const n of notifications(b.text)) finish(n.toolUseId, n.taskId);
      }
    }
  }
  return [...byId.values()].slice(-LIVE_SHELLS_MAX).map(({ kind, description, command, background, startedAt }) => ({ kind, description, command, background, startedAt }));
}

/** <task-notification> 묶음마다 tool-use-id·task-id(끝난 것만 — status 가 running 이면 넘김) */
function notifications(text: string): { toolUseId?: string; taskId?: string }[] {
  const out: { toolUseId?: string; taskId?: string }[] = [];
  for (const m of text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
    const body = m[1]!;
    const status = /<status>([^<]*)<\/status>/.exec(body)?.[1]?.trim();
    if (status === "running") continue;
    const toolUseId = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(body)?.[1]?.trim();
    const taskId = /<task-id>([^<]+)<\/task-id>/.exec(body)?.[1]?.trim();
    out.push({ ...(toolUseId ? { toolUseId } : {}), ...(taskId ? { taskId } : {}) });
  }
  return out;
}

/** live 는 1~2초마다 온다 — 기록 파일이 그대로면(크기·고친 시각) 지난 답을 쓴다 */
const cache = new Map<string, { size: number; mtimeMs: number; shells: LiveShell[] }>();

/** 세션 기록 파일 끝(2MB)에서 지금 도는 쉘·모니터 */
export async function readRunningShells(file: string): Promise<LiveShell[]> {
  const fh = await open(file, "r");
  try {
    const st = await fh.stat();
    const size = st.size;
    const hit = cache.get(file);
    if (hit && hit.size === size && hit.mtimeMs === st.mtimeMs) return hit.shells;
    const len = Math.min(size, TAIL);
    const b = Buffer.alloc(len);
    const { bytesRead } = await fh.read(b, 0, len, size - len);
    const lines = b.toString("utf8", 0, bytesRead).split("\n");
    // 맨 앞 줄은 잘렸을 수 있다(파일 처음부터 읽은 때만 온전)
    const shells = runningShells(len === size ? lines : lines.slice(1));
    if (cache.size > 100) cache.clear();
    cache.set(file, { size, mtimeMs: st.mtimeMs, shells });
    return shells;
  } finally {
    await fh.close();
  }
}

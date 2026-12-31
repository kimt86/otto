// 세션이 끝나면 함께 사라지는 일(O-120 세션 옮기기의 조건): 뒤에서 도는 서브 에이전트·워크플로와 예약(Cron·Wakeup).
// 대화 기록에서 찾는다. 실측한 결과 글(2.1.358):
//   Agent    「Async agent launched successfully. … agentId: <id>」  · 끝나면 <task-notification>(<tool-use-id>·<task-id>)
//   Workflow 「Workflow launched in background. Task ID: <id>」
//   CronCreate 「Scheduled recurring job <id> (…)」·「Scheduled one-shot task <id> (분 시 일 월 *)」 · CronDelete 「Cancelled job <id>.」
//   ScheduleWakeup 「Next wakeup scheduled …」(입력 delaySeconds) · stop: true 로 거둔다
// 여기서 못 본 것은 /exit 때 Claude Code 가 묻는 창이 잡는다(그때도 옮기지 않는다).
import { createReadStream, statSync } from "node:fs";

type Json = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const textOf = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => str((x as Json | null)?.text)).join("\n") : "");

export interface SessionWork {
  /** 뒤에서 도는 서브 에이전트·워크플로 */
  agents: number;
  /** 예약된 일(다시 깨우기 포함) */
  jobs: number;
  /** 이번 프로세스에서 마지막으로 차례가 끝난 때(system 줄 stop_hook_summary·turn_duration). 없으면 null */
  lastTurn: number | null;
  /** 그 뒤에 끝났다고 알려 온 일의 id */
  ended: ReadonlySet<string>;
  /** Claude Code 가 댓글을 지켜보는 페이지의 수(artifact-autoreact-ledger 줄 — 이어 열면 여기 적힌 것을 다시 켠다) */
  watched: number;
}

const DAY = 24 * 3600_000;

/** 「17 19 31 12 *」 한 번짜리가 이미 지난 때인가. 읽지 못하면 아직이라고 본다 */
export function oneShotPassed(cron: string, madeAt: number, now: number): boolean {
  const m = /^(\d+) (\d+) (\d+) (\d+) \*$/.exec(cron.trim());
  if (!m) return false;
  const [min, hour, day, month] = m.slice(1).map(Number) as [number, number, number, number];
  const y = new Date(madeAt).getFullYear();
  let at = new Date(y, month - 1, day, hour, min).getTime();
  if (at < madeAt - 60_000) at = new Date(y + 1, month - 1, day, hour, min).getTime();
  // 일하는 중이면 조금 늦게 불린다
  return now > at + 10 * 60_000;
}

export class WorkReader {
  private readonly since: number;
  private readonly calls = new Map<string, { name: string; input: Json; at: number }>();
  private readonly agents = new Map<string, string>();
  private readonly jobs = new Map<string, { at: number; until: number | null; cron: string | null }>();
  private wake: number | null = null;
  private lastTurn: number | null = null;
  private readonly ended = new Set<string>();
  private watched = 0;

  /** since: 그 Claude 프로세스가 뜬 때 */
  constructor(since: number) {
    this.since = since;
  }

  line(l: string): void {
    if (!l.includes('"tool_use"') && !l.includes('"tool_result"') && !l.includes("task-notification") && !l.includes('"stop_hook_summary"') && !l.includes('"turn_duration"') && !l.includes('"artifact-autoreact-ledger"')) return;
    let o: Json;
    try {
      o = JSON.parse(l) as Json;
    } catch {
      return;
    }
    if (o.type === "artifact-autoreact-ledger") {
      this.watched = o.artifacts && typeof o.artifacts === "object" ? Object.keys(o.artifacts).length : 0;
      return;
    }
    if (o.type === "system" && (o.subtype === "stop_hook_summary" || o.subtype === "turn_duration")) {
      const t = Date.parse(str(o.timestamp)) || 0;
      if (t < this.since) return;
      this.lastTurn = t;
      this.ended.clear();
      return;
    }
    if (typeof o.content === "string") return this.notes(o.content);
    if ((o.type !== "assistant" && o.type !== "user") || o.isSidechain === true) return;
    const at = Date.parse(str(o.timestamp)) || 0;
    const content = (o.message as Json | undefined)?.content;
    if (typeof content === "string") return this.notes(content);
    if (!Array.isArray(content)) return;
    for (const b of content as (Json | null)[]) {
      if (b?.type === "tool_use") this.calls.set(str(b.id), { name: str(b.name), input: (b.input ?? {}) as Json, at });
      else if (b?.type === "tool_result") this.result(str(b.tool_use_id), textOf(b.content), b.is_error === true, at);
      else if (b?.type === "text") this.notes(str(b.text));
    }
  }

  private notes(text: string): void {
    for (const m of text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
      const pick = (tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(m[1]!)?.[1]?.trim();
      if (pick("status") === "running") continue;
      const id = pick("tool-use-id");
      if (id) this.agents.delete(id);
      this.stop(pick("task-id"));
    }
  }

  private stop(task: string | undefined): void {
    if (!task) return;
    this.ended.add(task);
    for (const [k, v] of this.agents) if (v === task) this.agents.delete(k);
  }

  private result(id: string, text: string, failed: boolean, at: number): void {
    const c = this.calls.get(id);
    this.calls.delete(id);
    // 앞 프로세스에서 띄우거나 예약한 것은 그 프로세스와 함께 없어졌다. 이어 열어도 돌아오지 않는다(「Stopped scheduled task」 — 실측 2.1.358)
    if (!c || failed || at < this.since) return;
    if (c.name === "TaskStop") this.stop(str(c.input.task_id));
    else if (c.name === "CronDelete") this.jobs.delete(str(c.input.id));
    else if (c.name === "ScheduleWakeup") this.wake = c.input.stop === true || typeof c.input.delaySeconds !== "number" ? null : at + c.input.delaySeconds * 1000;
    else if (c.name === "CronCreate") {
      const m = /Scheduled (recurring job|one-shot task) (\w+)(?: \(([^)]*)\))?/.exec(text);
      if (!m) return;
      const days = /expires after (\d+) days?/.exec(text);
      this.jobs.set(m[2]!, { at, until: m[1] === "recurring job" ? at + Number(days?.[1] ?? 30) * DAY : null, cron: m[1] === "recurring job" ? null : (str(c.input.cron) || m[3] || "") });
    } else {
      const m = /^Async agent launched[\s\S]*?agentId:\s*(\w+)/.exec(text) ?? /^Workflow launched in background\. Task ID:\s*(\w+)/.exec(text);
      if (m) this.agents.set(id, m[1]!);
    }
  }

  done(now: number): SessionWork {
    let jobs = this.wake !== null && this.wake + 60_000 > now ? 1 : 0;
    for (const j of this.jobs.values()) if (j.cron !== null ? !oneShotPassed(j.cron, j.at, now) : j.until! > now) jobs++;
    return { agents: this.agents.size, jobs, lastTurn: this.lastTurn, ended: new Set(this.ended), watched: this.watched };
  }
}

const cache = new Map<string, { since: number; offset: number; reader: WorkReader; busy: Promise<void> | null }>();

/**
 * 기록 파일 전체에서. 예약은 며칠 전 것도 살아 있어 끝만 읽지 않는다. 한 번 읽은 뒤로는 새로 붙은 줄만 읽는다
 * (실측: 300MB 1.4초, 4.5GB 17초 — 줄마다 글자로 먼저 거르고 파일은 흘려 읽는다).
 */
export async function readSessionWork(file: string, since: number, now = Date.now()): Promise<SessionWork> {
  let c = cache.get(file);
  if (!c || c.since !== since || statSync(file).size < c.offset) {
    if (cache.size > 50) cache.clear();
    cache.set(file, (c = { since, offset: 0, reader: new WorkReader(since), busy: null }));
  }
  const mine = c;
  mine.busy ??= readFrom(file, mine).finally(() => {
    mine.busy = null;
  });
  await mine.busy;
  return mine.reader.done(now);
}

/** offset 부터 끝맺은 줄(\n)까지 */
async function readFrom(file: string, c: { offset: number; reader: WorkReader }): Promise<void> {
  let rest: Buffer[] = [];
  for await (const chunk of createReadStream(file, { start: c.offset, highWaterMark: 1024 * 1024 }) as AsyncIterable<Buffer>) {
    const end = chunk.lastIndexOf(0x0a);
    if (end < 0) {
      rest.push(chunk);
      continue;
    }
    const whole = Buffer.concat([...rest, chunk.subarray(0, end + 1)]);
    rest = [chunk.subarray(end + 1)];
    c.offset += whole.length;
    for (const l of whole.toString("utf8").split("\n")) if (l) c.reader.line(l);
  }
}

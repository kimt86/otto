// 세션 옮기기의 할 일(O-120): move-cli.ts 가 파일로 맡기고 relay 가 하나씩 한다. 결과도 파일로 남긴다.
//   <relay 상태 폴더>/move/jobs/<id>.json    할 일(끝나면 지운다 — 기다리는 것을 그만두려면 이 파일을 지운다)
//   <relay 상태 폴더>/move/results/<id>.json 진행과 결과
//   <relay 상태 폴더>/move/current.json      옮기는 중인 세션의 걸음(move-session.ts)
// 셋 다 0600 이다. 남이 쓸 수 있는 할 일 파일은 읽지 않는다. 시작 인자가 들어 있어 기록(log)에는 싣지 않는다.
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { writePrivate } from "./private-file.ts";
import { type MoveResult, type SessionMover } from "./move-session.ts";
import { t as tr } from "./i18n.ts";

export const JOB_ID = /^[a-z0-9]{8,40}$/;
export const MoveJob = z.object({
  v: z.literal(1),
  id: z.string().regex(JOB_ID),
  kind: z.enum(["check", "move"]),
  /** 세션 ID(앞 8자부터) 또는 herdr 칸의 세션 전부 */
  targets: z.union([z.literal("all"), z.array(z.string().regex(/^[0-9a-f-]{8,36}$/)).min(1).max(200)]),
  /** 쉴 때까지 기다렸다 옮긴다 */
  whenIdle: z.boolean(),
  /** 옮긴 뒤 그 세션에 보낼 글 */
  then: z.string().min(1).max(20_000).optional(),
  createdAt: z.number(),
  /** 이때까지 옮기지 못하면 하지 않는다 */
  deadlineAt: z.number(),
});
export type MoveJob = z.infer<typeof MoveJob>;

export interface MoveItem {
  target: string;
  sessionId: string | null;
  name: string | null;
  pane: string | null;
  state: "waiting" | "moving" | "done";
  /** can·cannot 은 check 의 답. no 옮길 수 없음 · late 기한이 지남 · 나머지는 move-session.ts */
  outcome?: "can" | "cannot" | "no" | "late" | MoveResult["outcome"];
  why: string[];
  /** 막지는 않지만 알아 둘 것(잠깐 끊기는 것 등) */
  notes?: string[];
  /** 되살릴 시작 인자 */
  line: string | null;
  result?: MoveResult;
  then?: "sending" | "sent" | "failed";
  tries: number;
}
export interface MoveReport {
  v: 1;
  id: string;
  kind: MoveJob["kind"];
  state: "running" | "done";
  whenIdle: boolean;
  createdAt: number;
  updatedAt: number;
  deadlineAt: number;
  items: MoveItem[];
}

export const jobFile = (dir: string, id: string) => path.join(dir, "jobs", `${id}.json`);
export const reportFile = (dir: string, id: string) => path.join(dir, "results", `${id}.json`);

export function readReport(dir: string, id: string): MoveReport | null {
  try {
    return JSON.parse(readFileSync(reportFile(dir, id), "utf8")) as MoveReport;
  } catch {
    return null;
  }
}

/** 할 일 파일 하나. 남이 쓸 수 있거나 모양이 다르면 null */
export function readJob(dir: string, id: string): MoveJob | null {
  try {
    const f = jobFile(dir, id);
    const st = lstatSync(f);
    if (!st.isFile() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || st.size > 100_000) return null;
    const j = MoveJob.parse(JSON.parse(readFileSync(f, "utf8")));
    return j.id === id ? j : null;
  } catch {
    return null;
  }
}

/** 이만큼 이어서 쉬고 있어야 옮긴다(--when-idle — 답이 끝나자마자 사용자가 이어 쓰는 때를 피한다) */
const SETTLE_MS = 4_000;
/** 살피다 오류가 나면 이만큼은 다시 본다 */
const FAIL_MS = 30_000;
const KEEP_MS = 7 * 24 * 3600_000;

export interface MoveJobsDeps {
  dir: string;
  mover: Pick<SessionMover, "inspect" | "candidates" | "move" | "resume" | "leftover" | "finished" | "clear">;
  /** 떠 있는 세션들의 ID */
  running: () => string[];
  /** 그 칸의 그 세션에 글 하나 */
  say: (pane: string, sessionId: string, text: string) => Promise<void>;
  /** 그 글이 대화 기록에 이미 있나(보내다 relay 가 꺼졌을 때) */
  said: (sessionId: string, text: string) => boolean;
  log: (m: string) => void;
  now?: () => number;
  settleMs?: number;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class MoveJobs {
  private readonly d: MoveJobsDeps;
  private readonly now: () => number;
  private readonly okSince = new Map<string, number>();
  private readonly failing = new Map<string, number>();
  private timer: NodeJS.Timeout | undefined;
  private busy = false;

  constructor(d: MoveJobsDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  start(everyMs = 1_000): void {
    for (const d of ["jobs", "results"]) mkdirSync(path.join(this.d.dir, d), { recursive: true, mode: 0o700 });
    for (const f of readdirSync(path.join(this.d.dir, "results"))) {
      const r = readReport(this.d.dir, f.replace(/\.json$/, ""));
      if (r?.state === "done" && this.now() - r.updatedAt > KEEP_MS) rmSync(reportFile(this.d.dir, r.id), { force: true });
    }
    this.timer = setInterval(() => void this.tick(), everyMs);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      // 옮기다 만 것이 먼저다: 그 세션은 닫힌 채일 수 있다
      if (this.d.mover.leftover) await this.d.mover.resume();
      await this.collect();
      for (const job of this.pending()) await this.work(job);
    } catch (e) {
      this.d.log(`세션 옮기기 할 일 오류: ${errText(e)}`);
    } finally {
      this.busy = false;
    }
  }

  private pending(): MoveJob[] {
    let names: string[];
    try {
      names = readdirSync(path.join(this.d.dir, "jobs")).filter((f) => f.endsWith(".json"));
    } catch {
      return [];
    }
    const jobs: MoveJob[] = [];
    for (const f of names) {
      const id = f.slice(0, -5);
      const j = readJob(this.d.dir, id);
      if (j) jobs.push(j);
      else {
        this.d.log(`세션 옮기기 할 일 버림 ${id.slice(0, 40)} — 올바르지 않음`);
        rmSync(path.join(this.d.dir, "jobs", f), { force: true });
      }
    }
    return jobs.sort((a, b) => a.createdAt - b.createdAt);
  }

  private save(r: MoveReport): void {
    r.updatedAt = this.now();
    writePrivate(reportFile(this.d.dir, r.id), r);
  }

  private async report(job: MoveJob): Promise<MoveReport> {
    const old = readReport(this.d.dir, job.id);
    if (old) return old;
    const targets = job.targets === "all" ? await this.d.mover.candidates() : job.targets;
    const r: MoveReport = {
      v: 1, id: job.id, kind: job.kind, state: "running", whenIdle: job.whenIdle, createdAt: job.createdAt, updatedAt: 0, deadlineAt: job.deadlineAt,
      items: targets.map((target) => ({ target, sessionId: null, name: null, pane: null, state: "waiting", why: [], line: null, tries: 0 })),
    };
    this.save(r);
    return r;
  }

  private find(target: string): string | null {
    const hit = [...new Set(this.d.running())].filter((id) => id === target || id.startsWith(target));
    return hit.length === 1 ? hit[0]! : null;
  }

  private async work(job: MoveJob): Promise<void> {
    const r = await this.report(job);
    for (const [i, item] of r.items.entries()) {
      if (item.state === "done") {
        // 글을 보내다 꺼졌다
        if (item.then === "sending") await this.then(job, r, item, true);
        continue;
      }
      // 기다리는 것을 그만두려고 지웠다
      if (!readJob(this.d.dir, job.id)) {
        rmSync(reportFile(this.d.dir, job.id), { force: true });
        return;
      }
      await this.one(job, r, item, `${job.id}:${i}`);
    }
    if (r.items.every((i) => i.state === "done")) {
      r.state = "done";
      this.save(r);
      rmSync(jobFile(this.d.dir, job.id), { force: true });
    }
  }

  private async one(job: MoveJob, r: MoveReport, item: MoveItem, id: string): Promise<void> {
    const end = (outcome: NonNullable<MoveItem["outcome"]>, why: string[]) => {
      item.state = "done";
      item.outcome = outcome;
      item.why = why;
      this.save(r);
    };
    if (job.kind === "move" && this.now() > job.deadlineAt) return end("late", [tr("relay.moveExpired"), ...item.why]);
    const sessionId = this.find(item.target);
    if (!sessionId) return end(job.kind === "check" ? "cannot" : "no", [tr("relay.moveNotRunning")]);
    item.sessionId = sessionId;
    let look: Awaited<ReturnType<SessionMover["inspect"]>>;
    try {
      look = await this.d.mover.inspect(sessionId);
      this.failing.delete(id);
    } catch (e) {
      // herdr 가 잠깐 답하지 않은 것일 수 있다 — 조금 더 본다
      const since = this.failing.get(id) ?? this.now();
      this.failing.set(id, since);
      if (!job.whenIdle && this.now() - since < FAIL_MS) return;
      look = { ok: false, why: [{ text: errText(e), wait: true }], pane: null, name: null, line: null, notes: [] };
    }
    item.name = look.ok ? look.record.name : look.name;
    item.pane = look.ok ? look.record.old.pane : look.pane;
    item.line = look.line;
    item.notes = look.notes;
    if (job.kind === "check") return end(look.ok ? "can" : "cannot", look.ok ? [] : look.why.map((w) => w.text));

    if (!look.ok) {
      this.okSince.delete(id);
      const why = look.why.map((w) => w.text);
      if (!job.whenIdle || look.why.some((w) => !w.wait)) return end("no", why);
      if (JSON.stringify(why) !== JSON.stringify(item.why)) {
        item.why = why;
        this.save(r);
      }
      return;
    }
    if (job.whenIdle) {
      const since = this.okSince.get(id) ?? this.now();
      this.okSince.set(id, since);
      if (this.now() - since < (this.d.settleMs ?? SETTLE_MS)) return;
      this.okSince.delete(id);
    }
    item.state = "moving";
    item.why = [];
    item.tries++;
    this.save(r);
    await this.d.mover.move(id, look);
    await this.collect();
    // 거둔 것은 파일에 적혔다 — 들고 있는 것도 맞춘다
    const saved = readReport(this.d.dir, job.id);
    if (saved) r.items = saved.items;
  }

  /** 끝난 옮기기의 결과를 그 할 일에 적는다 */
  private async collect(): Promise<void> {
    const f = this.d.mover.finished;
    if (!f) return;
    const [jobId, index] = f.id.split(":") as [string, string];
    const job = readJob(this.d.dir, jobId);
    const r = readReport(this.d.dir, jobId);
    const item = r?.items[Number(index)];
    if (!r || !item) return this.d.mover.clear();
    const again = f.result.retry && f.result.outcome === "kept" && item.tries < (r.whenIdle ? 20 : 2);
    item.state = again ? "waiting" : "done";
    item.why = f.result.why ? [f.result.why] : [];
    if (!again) {
      item.outcome = f.result.outcome;
      item.result = f.result;
      item.pane = f.result.pane;
      if (job?.then && f.result.outcome !== "stuck") item.then = "sending";
    }
    this.save(r);
    this.d.mover.clear();
    if (job && item.then === "sending") await this.then(job, r, item, false);
  }

  private async then(job: MoveJob, r: MoveReport, item: MoveItem, again: boolean): Promise<void> {
    const text = item.outcome === "moved" ? job.then! : tr("relay.moveThenBack", { why: item.why.join(" · ") });
    try {
      if (!again || !this.d.said(item.sessionId!, text)) await this.d.say(item.pane!, item.sessionId!, text);
      item.then = "sent";
    } catch (e) {
      item.then = "failed";
      item.why.push(tr("relay.moveThenFailed", { error: errText(e) }));
    }
    this.save(r);
  }
}

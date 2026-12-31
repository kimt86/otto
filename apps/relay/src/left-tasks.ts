// 차례가 끝난 뒤에도 남은 일(Stop hook 의 background_tasks) — 세션 옮기기(O-120)가 끝내도 되는지 가르는 데 쓴다.
// 실측(2.1.357·2.1.358, 2026-12-31):
//   - 끝난 일은 목록에서 빠진다. 남은 것은 모두 status 가 running 이었다.
//   - 도는 셸·명령 Monitor 에는 command 칸이, 서브 에이전트에는 agent_type 칸이 있다.
//   - 페이지(artifact)를 올리면 Claude Code 가 스스로 켜는 「댓글 지켜보기」도 monitor 로 실린다. id·type·status·description 말고는 칸이 없다.
//     세션 기록의 artifact-autoreact-ledger 줄에 적혀 있고(수가 정확히 맞았다: 6·21·5), 이어 열면 다시 켜진다.
import { readFileSync } from "node:fs";
import { writePrivate } from "./private-file.ts";
import type { SessionWork } from "./session-work.ts";

export interface LeftTask {
  id: string;
  type: string;
  status: string;
  /** 페이지 댓글 지켜보기로 보이는 것 */
  watch: boolean;
}
export interface LastStop {
  at: number;
  /** null: 목록이 실려 오지 않았다(옛 Claude Code) */
  tasks: LeftTask[] | null;
}

const COMMON = new Set(["id", "type", "status", "description"]);
const FINISHED = new Set(["completed", "failed", "killed", "stopped", "cancelled", "canceled", "error"]);

/** background_tasks → 남은 일. 내용(명령·설명)은 버린다. 모양을 모르는 것도 버리지 않고 모르는 종류(?)로 남긴다 */
export function leftTasks(v: unknown): LeftTask[] | null {
  if (!Array.isArray(v)) return null;
  const word = (x: unknown) => (typeof x === "string" && x ? x.replace(/[^\w -]/g, "?").slice(0, 40) : "?");
  return v.map((t) => {
    const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    const type = word(o.type);
    const watch = type === "monitor" && Object.keys(o).every((k) => COMMON.has(k)) && typeof o.description === "string" && /artifact/i.test(o.description);
    return { id: typeof o.id === "string" ? o.id.slice(0, 80) : "", type, status: word(o.status), watch };
  });
}

/** 로그에 적을 글: 「monitor:running(지켜보기)×6 subagent:running」 */
export function taskSummary(tasks: readonly LeftTask[] | null): string {
  const n = new Map<string, number>();
  for (const t of tasks ?? []) {
    const k = `${t.type}:${t.status}${t.watch ? "(지켜보기)" : ""}`; // i18n-ignore — relay 로그
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n].map(([k, c]) => (c > 1 ? `${k}×${c}` : k)).join(" ");
}

/** Stop hook 을 받은 때와 기록에 적힌 차례 끝의 차이(실측 5~25ms). hook 이 늦게 닿는 것까지 넉넉히 */
const SAME_STOP_MS = 10_000;

export interface Left {
  /** 마지막 차례의 끝을 relay 가 보지 못해 알 수 없음 */
  unknown: boolean;
  /** 끝내면 잃는 일(모르는 종류 포함) */
  running: LeftTask[];
  /** 이어 열면 다시 켜지는 댓글 지켜보기의 수 */
  watches: number;
}

/**
 * 지금 남은 일. since: 그 Claude 프로세스가 뜬 때.
 * Stop 뒤에 끝난 것은 기록의 끝남 알림(work.ended)으로 뺀다 — 다음 Stop 이 없으면 목록이 옛것으로 남기 때문.
 */
export function leftNow(stop: LastStop | null, work: Pick<SessionWork, "lastTurn" | "ended" | "watched">, since: number): Left {
  const seen = stop && stop.at >= since ? stop : null;
  // 이번 프로세스에서 끝난 차례가 없으면 남긴 일도 없다
  if (!seen && work.lastTurn === null) return { unknown: false, running: [], watches: 0 };
  if (!seen?.tasks || (work.lastTurn ?? 0) > seen.at + SAME_STOP_MS) return { unknown: true, running: [], watches: 0 };
  const live = seen.tasks.filter((t) => !FINISHED.has(t.status) && !(t.id && work.ended.has(t.id)));
  const watch = live.filter((t) => t.watch);
  // 기록에 적힌 지켜보기보다 많으면 이어 열어도 돌아오지 않는 것이 섞여 있다. 어느 것인지 몰라 모두 도는 일로 본다
  const back = watch.length <= work.watched;
  return { unknown: false, running: live.filter((t) => !t.watch || !back), watches: back ? watch.length : 0 };
}

/** 세션마다 마지막 Stop. relay 를 다시 켜도 남게 파일에 적는다(종류·상태·id 만) */
export class LastStops {
  private readonly file: string;
  private readonly map = new Map<string, LastStop>();

  constructor(file: string) {
    this.file = file;
    try {
      for (const [k, v] of Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, LastStop>)) {
        if (typeof v?.at === "number" && (v.tasks === null || Array.isArray(v.tasks))) this.map.set(k, v);
      }
    } catch {
      // 없거나 깨졌으면 비운다 — 모르는 세션은 다음 차례가 끝날 때까지 옮기지 않는다
    }
  }

  get(sessionId: string): LastStop | null {
    return this.map.get(sessionId) ?? null;
  }

  set(sessionId: string, at: number, tasks: LeftTask[] | null): void {
    this.map.delete(sessionId);
    this.map.set(sessionId, { at, tasks });
    for (const k of this.map.keys()) {
      if (this.map.size <= 300) break;
      this.map.delete(k);
    }
    this.save();
  }

  delete(sessionId: string): void {
    if (this.map.delete(sessionId)) this.save();
  }

  private save(): void {
    try {
      writePrivate(this.file, Object.fromEntries(this.map));
    } catch {
      // 못 적어도 지금 relay 에서는 안다. 다시 켜면 모르는 것으로 본다
    }
  }
}

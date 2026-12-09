// 「오토야」 명령 결과 줄과 되돌리기(U44 — O-14 받는 쪽). core api/commands.ts(U29)를 부르는 곳은 여기 한 곳.
// 들은 것 첫 화면(명령 결과 띠)·대화 시트(입력칸에서 보낸 「오토야 …」 결과)가 같은 줄(CommandRunRow)과 단추 일(commandActions)을 쓴다.
//   POST /api/commands            {text, via:"input", wake:true} → {status, notice, run?, text?}(규칙으로 못 읽으면 status unknown → 대화로)
//   GET  /api/commands?limit=     최근 명령(새 것 먼저)
//   POST /api/commands/:id/undo   되돌리기 → {status:"undone", notice, run}
// 버스 command.run {id, status, action, notice, reversible, via, threadId, createdAt} 는 App 이 core-events.ts 로 알린다.
import { call } from "../api.ts";
import { Icon } from "../design/icon.tsx";

export type CommandStatus = "done" | "undone" | "asked" | "failed";
export type CommandVia = "glass" | "phone" | "input";

/** 화면이 쓰는 명령 한 줄(core CommandRun 의 일부 — 버스 command.run 과 GET /api/commands 가 같이 주는 칸) */
export interface CommandRunView {
  id: number;
  status: CommandStatus;
  action: string;
  notice: string;
  reversible: boolean;
  via: CommandVia;
  threadId?: string | null;
  createdAt?: string;
}

/** POST /api/commands·undo 의 답(core CommandOutcome) */
export interface CommandOutcome {
  status: CommandStatus | "read" | "unknown" | "agent" | "nothing";
  notice: string;
  run?: CommandRunView;
  text?: string;
}

export const commandsApi = {
  handle: (text: string) => call<CommandOutcome>("/api/commands", { method: "POST", body: JSON.stringify({ text, via: "input", wake: true }) }),
  recent: (limit = 30) => call<{ runs: CommandRunView[] }>(`/api/commands?limit=${limit}`),
  undo: (id: number) => call<CommandOutcome>(`/api/commands/${id}/undo`, { method: "POST", body: "{}" }),
};
export type CommandsApi = typeof commandsApi;

/** 「오토야」로 시작한 글인가(core g2/hint-command.ts WAKE_HEAD 의 한글 꼴 — 「오토야·오토 야·오토아·오토님」, 앞 군말 「어」 하나 허용, 뒤에 한글이 바로 붙으면 아님) */
export const isWakeText = (text: string): boolean => /^\s*(?:어\s*)?(?<![가-힣])오토(?:\s*야|아|\s*님)(?![가-힣])/.test(text);

/** 되돌리기 단추를 보일까: 바로 실행된(done) 되돌릴 수 있는 명령만 */
export const canUndo = (r: Pick<CommandRunView, "status" | "reversible">): boolean => r.status === "done" && r.reversible;

/** 버스 command.run 자료 → 줄(모르는 모양이면 null) */
export function runOfEvent(d: unknown): CommandRunView | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if (typeof o.id !== "number" || typeof o.status !== "string" || typeof o.notice !== "string") return null;
  return {
    id: o.id,
    status: o.status as CommandStatus,
    action: typeof o.action === "string" ? o.action : "",
    notice: o.notice,
    reversible: o.reversible === true || o.reversible === 1,
    via: (typeof o.via === "string" ? o.via : "input") as CommandVia,
    threadId: typeof o.threadId === "string" ? o.threadId : null,
    ...(typeof o.createdAt === "string" ? { createdAt: o.createdAt } : typeof o.ts === "string" ? { createdAt: o.ts } : {}),
  };
}

/** 목록에 한 줄 넣거나 바꾸기(번호로) — 새 것 먼저, 상한 max */
export function upsertRun(list: readonly CommandRunView[], r: CommandRunView, max = 20): CommandRunView[] {
  const at = list.findIndex((x) => x.id === r.id);
  if (at >= 0)
    return list.map((x, i) => {
      if (i !== at) return x;
      const createdAt = r.createdAt ?? x.createdAt;
      return { ...x, ...r, ...(createdAt ? { createdAt } : {}) };
    });
  return [r, ...list].sort((a, b) => b.id - a.id).slice(0, max);
}

export interface CommandActions {
  undo(id: number): Promise<void>;
}

/**
 * 되돌리기 단추 일. 같은 번호를 누르는 중이면 다시 부르지 않는다(core 도 done → undone 을 한 번만 받는다 — 겹치면 409).
 * 성공하면 onRun(되돌린 줄), 실패하면 onError.
 */
export function commandActions(
  a: Pick<CommandsApi, "undo">,
  o: { onRun: (r: CommandRunView, notice: string) => void; onError: (e: unknown) => void; busy?: (id: number | null) => void },
): CommandActions {
  const inflight = new Set<number>();
  return {
    undo: async (id) => {
      if (inflight.has(id)) return;
      inflight.add(id);
      o.busy?.(id);
      try {
        const r = await a.undo(id);
        if (r.run) o.onRun(r.run, r.notice);
      } catch (e) {
        o.onError(e);
      } finally {
        inflight.delete(id);
        o.busy?.(null);
      }
    },
  };
}

const VIA_KO: Record<CommandVia, string> = { glass: "안경", phone: "폰 마이크", input: "입력칸" };
const hhmm = (iso: string | undefined): string => {
  if (!iso) return "";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t + 9 * 3600_000).toISOString().slice(11, 16);
};

/** 줄 메타(쉼표): 「14:05, 안경」·「되돌림」 */
export function runMeta(r: CommandRunView): string {
  const parts = [hhmm(r.createdAt), VIA_KO[r.via] ?? ""];
  if (r.status === "undone") parts.push("되돌림");
  else if (r.status === "asked") parts.push("확인 카드");
  else if (r.status === "failed") parts.push("못 함");
  return parts.filter(Boolean).join(", ");
}

/** 명령 결과 한 줄 — 영수증 꼴(docs/design.md §3 Receipt): 「알림 글 · 14:05, 안경 — 되돌리기」(바로 실행된 되돌릴 수 있는 것만 되돌리기) */
export function CommandRunRow({ run, busy = null, onUndo }: { run: CommandRunView; busy?: number | null; onUndo: (id: number) => void }) {
  return (
    <li className={`d-receipt cmdrun cmdrun--${run.status}${run.status === "failed" ? " d-receipt--fail" : ""}`} data-run={run.id}>
      <span className="d-receipt__what cmdrun__main">
        {run.status === "failed" && <span className="t-label t-seal d-receipt__fail">확인 필요</span>}
        <span className="t-ui cmdrun__text">{run.notice}</span>
        <span className="t-caption d-receipt__where cmdrun__meta"> · {runMeta(run)}</span>
      </span>
      {canUndo(run) && (
        <span className="d-receipt__acts">
          <button type="button" className="d-receipt__act" disabled={busy !== null} aria-busy={busy === run.id || undefined} data-undo={run.id} onClick={() => onUndo(run.id)}>
            <Icon name="undo" size={16} />
            되돌리기
          </button>
        </span>
      )}
    </li>
  );
}

export function CommandRunList({ runs, busy = null, onUndo }: { runs: readonly CommandRunView[]; busy?: number | null; onUndo: (id: number) => void }) {
  if (!runs.length) return null;
  return (
    <ul className="cmdruns" data-block="command-runs">
      {runs.map((r) => (
        <CommandRunRow key={r.id} run={r} busy={busy} onUndo={onUndo} />
      ))}
    </ul>
  );
}

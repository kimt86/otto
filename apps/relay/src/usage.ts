// 상태줄 JSON(~/.otto-relay/statusline/<세션>.json, statusline-tee.ts 가 남김) → 세션 컨텍스트 사용률·계정 사용량.
// 실측(2026-10-19, Claude Code 2.1.300): context_window.{used_percentage, total_input_tokens, context_window_size},
// rate_limits.{five_hour, seven_day}.{used_percentage, resets_at(유닉스 초)}. 없는 값은 보내지 않는다(0 으로 채우지 않음).
// 상태줄은 메시지가 오갈 때마다 다시 그려진다 → 몇 초마다 바뀐 파일만 읽는다. 일주일 넘은 파일은 지운다.
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { cleanVersion, isEffortLevel, SESSION_ID_RE, type ContextUsage, type LimitWindow, type RelayToCore, type UsageLimits } from "@otto/shared";

type UsageMsg = Extract<RelayToCore, { t: "usage" }>;

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const pct = (v: unknown): number | undefined => {
  const n = num(v);
  return n === undefined ? undefined : Math.max(0, Math.min(100, n));
};

function window(o: unknown): LimitWindow | undefined {
  const w = o as { used_percentage?: unknown; resets_at?: unknown } | null | undefined;
  const percent = pct(w?.used_percentage);
  if (percent === undefined) return undefined;
  const r = num(w?.resets_at);
  return { percent, ...(r !== undefined && r > 0 ? { resetsAt: new Date(r * 1000).toISOString() } : {}) };
}

/** 상태줄 JSON 하나 → usage 메시지(세션 ID 가 없으면 null) */
export function usageFrom(payload: unknown, at: string): UsageMsg | null {
  const p = payload as { session_id?: unknown; context_window?: Record<string, unknown>; rate_limits?: Record<string, unknown>; effort?: { level?: unknown }; version?: unknown; model?: { id?: unknown } } | null;
  const sessionId = typeof p?.session_id === "string" ? p.session_id : "";
  if (!SESSION_ID_RE.test(sessionId)) return null;
  const msg: UsageMsg = { t: "usage", at, sessionId };
  const cw = p?.context_window;
  const percent = pct(cw?.used_percentage);
  if (percent !== undefined) {
    const tokens = num(cw?.total_input_tokens);
    const size = num(cw?.context_window_size);
    const ctx: ContextUsage = { percent };
    if (tokens !== undefined && tokens >= 0) ctx.tokens = Math.round(tokens);
    if (size !== undefined && size > 0) ctx.window = Math.round(size);
    msg.ctx = ctx;
  }
  const fiveHour = window(p?.rate_limits?.five_hour);
  const sevenDay = window(p?.rate_limits?.seven_day);
  if (fiveHour || sevenDay) {
    const limits: UsageLimits = {};
    if (fiveHour) limits.fiveHour = fiveHour;
    if (sevenDay) limits.sevenDay = sevenDay;
    msg.limits = limits;
  }
  // 지금 effort(11-12 — 상태줄 effort.level, 2.1.322 실측). 모르는 값(auto 등)은 보내지 않는다
  const effort = p?.effort?.level;
  if (isEffortLevel(effort)) msg.effort = effort;
  // 그 세션이 쓰는 Claude Code 판(11-12 세션 업데이트 — 상태줄 version)
  const version = cleanVersion(typeof p?.version === "string" ? p.version : null);
  if (version) msg.version = version;
  // 지금 모델(12-22 — 상태줄 model.id). 앱에서 바꾼 모델이 core 재시작 뒤에도 맞게 보이게
  const model = typeof p?.model?.id === "string" ? p.model.id.trim() : "";
  if (/^[A-Za-z0-9.\-[\]]{1,80}$/.test(model)) msg.model = model;
  return msg;
}

const KEEP_MS = 7 * 24 * 3600_000;

export class UsageWatcher {
  private readonly dir: string;
  private readonly send: (m: UsageMsg) => void;
  /** 파일 → 마지막으로 보낸 수정 시각 */
  private seen = new Map<string, number>();
  private timer: NodeJS.Timeout | undefined;

  constructor(dir: string, send: (m: UsageMsg) => void) {
    this.dir = dir;
    this.send = send;
  }

  start(everyMs = 5000): void {
    this.stop();
    this.timer = setInterval(() => this.scan(), everyMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** core 에 다시 붙었을 때: 지금 값들을 처음부터 다시 보낸다 */
  resend(): void {
    this.seen.clear();
    this.scan();
  }

  scan(now = Date.now()): void {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return; // 아직 중계가 아무것도 안 남김
    }
    for (const name of names) {
      if (!name.endsWith(".json") || name.startsWith(".")) continue;
      const f = path.join(this.dir, name);
      try {
        const mtime = statSync(f).mtimeMs;
        if (now - mtime > KEEP_MS) {
          rmSync(f, { force: true });
          this.seen.delete(f);
          continue;
        }
        if (this.seen.get(f) === mtime) continue;
        this.seen.set(f, mtime);
        const m = usageFrom(JSON.parse(readFileSync(f, "utf8")), new Date(mtime).toISOString());
        if (m) this.send(m);
      } catch {
        // 쓰는 도중이거나 깨진 파일 — 다음에 다시 본다
        this.seen.delete(f);
      }
    }
  }
}

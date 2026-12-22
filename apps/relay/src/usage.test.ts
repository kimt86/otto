import { mkdtempSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { usageFrom, UsageWatcher } from "./usage.ts";

const SID = "94f9ee7f-1d45-47c2-b3ca-8c4f9d3252c0";
// 2026-10-19 실측 모양(필요한 칸만)
const payload = {
  session_id: SID,
  context_window: { total_input_tokens: 466171, context_window_size: 1000000, used_percentage: 47, remaining_percentage: 53 },
  rate_limits: { five_hour: { used_percentage: 5, resets_at: 1792393200 }, seven_day: { used_percentage: 52, resets_at: 1792591200 } },
  cost: { total_cost_usd: 97.3 },
};

describe("상태줄 JSON → 사용량", () => {
  it("컨텍스트와 5시간·7일 사용량, 초기화 시각은 ISO 로", () => {
    expect(usageFrom(payload, "2026-10-19T02:10:00.000Z")).toEqual({
      t: "usage",
      at: "2026-10-19T02:10:00.000Z",
      sessionId: SID,
      ctx: { percent: 47, tokens: 466171, window: 1000000 },
      limits: {
        fiveHour: { percent: 5, resetsAt: new Date(1792393200 * 1000).toISOString() },
        sevenDay: { percent: 52, resetsAt: new Date(1792591200 * 1000).toISOString() },
      },
    });
  });

  it("없는 값은 빼고(0 으로 채우지 않음), 세션 ID 가 이상하면 null", () => {
    expect(usageFrom({ session_id: SID, context_window: { used_percentage: null } }, "2026-10-19T02:10:00.000Z")).toEqual({ t: "usage", at: "2026-10-19T02:10:00.000Z", sessionId: SID });
    expect(usageFrom({ session_id: SID, rate_limits: { five_hour: { used_percentage: 120 } } }, "2026-10-19T02:10:00.000Z")!.limits).toEqual({ fiveHour: { percent: 100 } });
    // 지금 모델(12-22, 상태줄 model.id) — 이상한 모양은 싣지 않는다
    expect(usageFrom({ session_id: SID, model: { id: "claude-opus-5-6", display_name: "Opus 5.6" } }, "2026-10-19T02:10:00.000Z")).toEqual({ t: "usage", at: "2026-10-19T02:10:00.000Z", sessionId: SID, model: "claude-opus-5-6" });
    expect(usageFrom({ session_id: SID, model: { id: "a b<c>" } }, "2026-10-19T02:10:00.000Z")!.model).toBeUndefined();
    // 지금 effort(11-12, 2.1.322 상태줄 effort.level) — 모르는 값은 싣지 않는다
    expect(usageFrom({ session_id: SID, effort: { level: "xhigh" } }, "2026-10-19T02:10:00.000Z")).toEqual({ t: "usage", at: "2026-10-19T02:10:00.000Z", sessionId: SID, effort: "xhigh" });
    expect(usageFrom({ session_id: SID, effort: { level: "auto" } }, "2026-10-19T02:10:00.000Z")!.effort).toBeUndefined();
    expect(usageFrom({ session_id: SID, effort: "high" }, "2026-10-19T02:10:00.000Z")!.effort).toBeUndefined();
    // 그 세션의 Claude Code 판(11-12)
    expect(usageFrom({ session_id: SID, version: "2.1.316" }, "2026-10-19T02:10:00.000Z")!.version).toBe("2.1.316");
    expect(usageFrom({ session_id: SID, version: "x" }, "2026-10-19T02:10:00.000Z")!.version).toBeUndefined();
    expect(usageFrom({ session_id: "../x" }, "2026-10-19T02:10:00.000Z")).toBeNull();
    expect(usageFrom(null, "2026-10-19T02:10:00.000Z")).toBeNull();
  });

  it("바뀐 파일만 보내고, 다시 붙으면 전부 다시. 일주일 넘은 파일은 지운다", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-usage-"));
    const f = path.join(dir, `${SID}.json`);
    writeFileSync(f, JSON.stringify(payload));
    const old = path.join(dir, "11111111-2222-3333-4444-555555555555.json");
    writeFileSync(old, JSON.stringify({ ...payload, session_id: "11111111-2222-3333-4444-555555555555" }));
    const weekAgo = (Date.now() - 8 * 24 * 3600_000) / 1000;
    utimesSync(old, weekAgo, weekAgo);
    writeFileSync(path.join(dir, `.${SID}.123`), "{"); // 쓰는 중인 임시 파일
    const got: string[] = [];
    const w = new UsageWatcher(dir, (m) => got.push(m.sessionId));
    w.scan();
    expect(got).toEqual([SID]);
    expect(existsSync(old)).toBe(false);
    w.scan();
    expect(got).toHaveLength(1);
    w.resend();
    expect(got).toHaveLength(2);
  });
});

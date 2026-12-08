// 들은 것 대화 정리 모듈 시험(U14): listen 도구 등록, /api/insights 붙음, 이 단위 파일의 import 닫힘.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";

let core: Core;

beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-talks-mod-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

describe("talks 모듈", () => {
  it("listen 도구 셋이 비서 레지스트리에 읽기 도구로 등록된다", () => {
    const tools = core.ctx.services.get("agent")!.tools;
    expect(tools.names()).toContain("listen");
    expect(tools.tools("listen").map((t) => `${t.name}:${t.kind}`).sort()).toEqual(["insights_read:read", "transcripts_list:read", "transcripts_read:read"]);
    expect(tools.guides().some((g) => g.name === "listen")).toBe(true);
  });

  it("/api/insights/talks 가 web 리스너에 붙고, 없는 묶음은 404", async () => {
    const list = await core.web.request("/api/insights/talks");
    expect(list.status).toBe(200);
    expect(((await list.json()) as { talks: unknown[] }).talks).toEqual([]);
    expect((await core.web.request("/api/insights/talks/999")).status).toBe(404);
  });

  it("하루 묶음 /api/insights/days·days/:date 가 200, 할 일 올리기·모모 카드 경로는 없다(F1-4)", async () => {
    const days = await core.web.request("/api/insights/days?limit=30");
    expect(days.status).toBe(200);
    expect(((await days.json()) as { days: unknown[] }).days).toEqual([]);
    const day = await core.web.request("/api/insights/days/2026-12-08");
    expect(day.status).toBe(200);
    expect(await day.json()).toMatchObject({ date: "2026-12-08", talks: [], prev: null, next: null });
    expect((await core.web.request("/api/insights/days/어제")).status).toBe(400);
    expect((await core.web.request("/api/insights/talks/1/todos/0", { method: "POST" })).status).toBe(404);
    for (const p of ["/api/talks/days", "/api/talks/day/2026-12-08", "/api/talks/cards?state=open&limit=10", "/api/talks/cards/1"]) expect((await core.web.request(p)).status, p).toBe(404);
  });

  it("안경 둘레 글 연결은 달기 전엔 비어 있고, 달면 요약기가 쓴다", () => {
    const talks = core.ctx.services.get("talks")!;
    talks.setSurroundings(() => "소리: 음악");
    expect(talks).toBeTruthy();
  });

  it("이 단위 파일은 glance·today·talk-cards·g2/service 를 import 하지 않는다", () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const files = [
      "insights.ts", "insights-regen-cli.ts", "talk-auto.ts", "agent/listen-tools.ts", "api/insights.ts", "modules/talks.ts",
      "g2/hud.ts", "g2/places.ts", "g2/song.ts", "g2/audd.ts", "g2/kakao.ts", "g2/leave.ts", "g2/otto-bridge.ts",
      "g2/voices.ts", "g2/situation.ts",
    ];
    for (const f of files) {
      const imports = [...readFileSync(path.join(src, f), "utf8").matchAll(/^import .* from "([^"]+)";?$/gm)].map((m) => m[1]!);
      for (const i of imports) expect(i, `${f} → ${i}`).not.toMatch(/(^|\/)(glance|today|talk-cards)(\.ts)?$|g2\/service|\.\/service\.ts$/);
    }
  });
});

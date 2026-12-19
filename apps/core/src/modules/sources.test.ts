// 자료 모듈(O-71): 실제 모듈 목록으로 core 를 만들어 비서 도구·공유 본문 넣는 곳·웹 찾기 자료 줄이 이어졌는지 본다. 시험 자료는 모두 가짜.
// testMode 라 임베딩 서버를 띄우지 않는다(낱말 찾기만). 공유는 링크 없는 글만 — 바깥으로 나가지 않는다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";
import { createSourcesModule } from "./sources.ts";

let core: Core | null = null;
afterEach(async () => {
  for (const m of core?.modules ?? []) await m.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(): Promise<Core> {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-sources-"));
  core = await buildCore({ env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" }, modules: MODULES, log: () => {} });
  return core;
}

describe("자료 모듈", () => {
  it("비서 도구 묶음 sources, 공유 글이 자료(share)로, 색인 뒤 웹 찾기에 자료 줄", async () => {
    const c = await make();
    const svc = c.ctx.services.get("sources")!;
    expect(svc.embedder).toBeNull();
    expect(c.ctx.services.get("agent")!.tools.names()).toContain("sources");
    const r = await c.ctx.services.get("share")!.share({ text: "가짜 고래 다큐 메모 — 혹등고래는 노래한다" });
    await new Promise((res) => setTimeout(res, 20));
    const row = svc.store.db.prepare("SELECT kind, ref, text FROM sources WHERE kind = 'share'").get() as { kind: string; ref: string; text: string };
    expect(row.text).toBe("가짜 고래 다큐 메모 — 혹등고래는 노래한다");
    expect(row.ref.startsWith("share:")).toBe(true);
    await svc.ingest.run();
    const j = (await (await c.web.request("/api/otto/search?q=혹등고래")).json()) as { hits: unknown[]; sources: { kind: string; threadId?: string }[]; keywordOnly?: boolean };
    expect(j.sources.map((x) => x.kind)).toEqual(["share"]);
    expect(j.sources[0]!.threadId).toBe(r.threadId);
    expect(j.keywordOnly).toBe(true);
  });

  it("OTTO_SOURCES=off 면 아무것도 하지 않는다", () => {
    expect(createSourcesModule({ OTTO_SOURCES: "off" })).toEqual({ name: "sources" });
  });
});

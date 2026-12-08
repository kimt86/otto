// 비서 모듈(U04) 시험: 모듈 등록 → 다른 모듈이 setup 에서 도구를 등록 → 대화 API 가 가짜 SDK 로 턴을 돌린다.
// 리스너를 열지 않고 web.request 로만 부른다(포트 없음). 가짜 SDK 라 바깥 네트워크·실제 계정을 쓰지 않는다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { CcSession } from "@otto/connector-claude-code";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ottoTool, text } from "../agent/registry.ts";
import type { QueryFn } from "../agent/session.ts";
import type { CcSendPort } from "../api/otto.ts";
import { buildCore, type OttoModule } from "../core.ts";
import { baseModule } from "./base.ts";
import { createAgentModule } from "./agent.ts";
import { MODULES } from "./index.ts";

function fakeSdk() {
  const options: Options[] = [];
  const prompts: string[] = [];
  const queryFn: QueryFn = ({ prompt, options: o }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): Query => {
    options.push(o);
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      yield { type: "system", subtype: "init", model: "fake-model" } as unknown as SDKMessage;
      for await (const m of prompt) {
        prompts.push(String(m.message.content));
        yield { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "알겠어요." } }, parent_tool_use_id: null, uuid: "u", session_id: "s" } as unknown as SDKMessage;
        yield { type: "result", subtype: "success", result: "알겠어요.", total_cost_usd: 0 } as unknown as SDKMessage;
      }
    }
    const g = gen() as Query;
    g.close = () => {};
    g.interrupt = async () => {};
    return g;
  };
  return { options, prompts, queryFn };
}

const env = (): NodeJS.ProcessEnv => ({
  OTTO_DATA_DIR: mkdtempSync(path.join(tmpdir(), "otto-agent-mod-")),
  OTTO_SECRETS: "memory",
  OTTO_TEST_MODE: "1",
  OTTO_ACCESS: "off",
  OTTO_BACKGROUND: "off",
});

/** 뒤 단위 흉내: 제 모듈 setup 에서 레지스트리에 도구를 등록한다 */
const toolModule: OttoModule = {
  name: "fake-tools",
  setup(ctx) {
    ctx.services.get("agent")!.tools.registerTools("fake", [ottoTool({ kind: "read", name: "fake_read", description: "읽기", input: { q: z.string() }, run: async () => text("ok") })], { guide: "가짜 묶음" });
  },
};

const json = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("비서 모듈", () => {
  it("모듈 목록에 agent 가 base 바로 뒤에 있다", () => {
    expect(MODULES.map((m) => m.name).slice(0, 2)).toEqual(["base", "agent"]);
  });

  it("대화 요청의 context {tab, screen} 이 첫 사용자 메시지 앞머리 <view> 로 가고, 뒤 모듈이 등록한 도구 묶음이 세션에 붙는다", async () => {
    const sdk = fakeSdk();
    const core = await buildCore({ env: env(), log: () => {}, modules: [baseModule, createAgentModule({ queryFn: sdk.queryFn }), toolModule] });
    const t = (await (await core.web.request("/api/threads", json({}))).json()) as { id: string };
    const res = await core.web.request(`/api/threads/${t.id}/messages`, json({ text: "이거 줄여 줘", context: { tab: "계획", screen: "주 목표 · 글쓰기" } }));
    expect(res.status).toBe(200);
    const sse = await res.text();
    expect(sse).toContain("event: done");
    expect(sdk.prompts[0]).toContain("<view>지금 보는 탭: 계획 · 화면: 주 목표 · 글쓰기</view>");
    expect(sdk.prompts[0]!.indexOf("<view>")).toBeLessThan(sdk.prompts[0]!.indexOf("이거 줄여 줘"));
    expect(Object.keys(sdk.options[0]!.mcpServers ?? {})).toEqual(["memory", "fake"]);
    expect(String(sdk.options[0]!.systemPrompt)).toContain("가짜 묶음");
    expect(sdk.options[0]!.settingSources).toEqual([]);
    expect(sdk.options[0]!.cwd).toBe(path.join(core.cfg.dataDir, "agent-workdir"));
    // 사용자 메시지에는 본문만, 연 화면은 meta.view 에
    const msgs = (await (await core.web.request(`/api/threads/${t.id}`)).json()) as { messages: { role: string; content: string; meta: unknown }[] };
    expect(msgs.messages[0]).toMatchObject({ role: "user", content: "이거 줄여 줘", meta: { view: { tab: "계획", screen: "주 목표 · 글쓰기" } } });
    expect(msgs.messages[1]).toMatchObject({ role: "assistant", content: "알겠어요." });
    // 잘못된 context 는 400
    expect((await core.web.request(`/api/threads/${t.id}/messages`, json({ text: "x", context: { tab: "" } }))).status).toBe(400);
    core.ctx.repo.db.close();
  });

  it("cc·briefing 이 없으면 그 칸만 꺼진다(404), 소식 줄 읽기·작업 기억은 된다", async () => {
    const sdk = fakeSdk();
    const core = await buildCore({ env: env(), log: () => {}, modules: [baseModule, createAgentModule({ queryFn: sdk.queryFn })] });
    const otto = (await (await core.web.request("/api/otto")).json()) as { thread: { id: string }; features: unknown; messages: unknown[] };
    expect(otto.features).toEqual({ sendToSession: false, briefing: false });
    expect(otto.messages).toEqual([]);
    expect((await core.web.request("/api/otto/send-to-session", json({ host: "h", sessionId: "s", text: "x" }))).status).toBe(404);
    expect((await core.web.request("/api/otto/briefing", json({}))).status).toBe(404);
    expect((await core.web.request("/api/otto/nanalog", json({}))).status).toBe(404);
    const put = await core.web.request("/api/otto/working", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "## 진행 중인 일\n- 이사 준비" }) });
    expect(put.status).toBe(200);
    expect(((await (await core.web.request("/api/otto/shifts")).json()) as { working: { text: string } }).working.text).toContain("이사 준비");
    expect(core.ctx.repo.listAudit(20).some((a) => a.action === "otto.working.edited")).toBe(true);
    expect((await core.web.request("/api/memory")).status).toBe(200);
    core.ctx.repo.db.close();
  });

  it("cc·briefing 을 주입하면: 세션에 바로 보내기는 대화에 ccSent 로 남고, 다음 턴 기록에 「직접 보냄」이 들어간다. 브리핑 바로 한 번은 request 를 부른다", async () => {
    const sdk = fakeSdk();
    const sent: string[] = [];
    let briefings = 0;
    const session = { host: "mac", sessionId: "sess-1" } as unknown as CcSession;
    const cc: CcSendPort = {
      sendPrompt: async (_h, _s, t) => (sent.push(t), t === "실패" ? { ok: false, error: "끝난 세션" } : { ok: true }),
      session: (h, s) => (h === "mac" && s === "sess-1" ? session : undefined),
      displayName: () => "otto-dev",
    };
    const inject: OttoModule = {
      name: "ports",
      setup(ctx) {
        ctx.services.provide("cc.send", cc);
        ctx.services.provide("otto.briefing", { request: () => void briefings++ });
      },
    };
    const core = await buildCore({ env: env(), log: () => {}, modules: [baseModule, createAgentModule({ queryFn: sdk.queryFn }), inject] });
    const r = await core.web.request("/api/otto/send-to-session", json({ host: "mac", sessionId: "sess-1", text: "시험 돌려 줘" }));
    expect(r.status).toBe(200);
    expect(sent).toEqual(["시험 돌려 줘"]);
    expect((await core.web.request("/api/otto/send-to-session", json({ host: "mac", sessionId: "sess-1", text: "실패" }))).status).toBe(409);
    const otto = (await (await core.web.request("/api/otto")).json()) as { thread: { id: string }; messages: { meta: { ccSent?: unknown } }[]; features: unknown };
    expect(otto.features).toEqual({ sendToSession: true, briefing: true });
    expect(otto.messages[0]!.meta.ccSent).toEqual({ host: "mac", sessionId: "sess-1", name: "otto-dev" });
    // 소식 줄에서 다음 턴을 보내면 「[사용자가 otto-dev 세션에 직접 보냄] …」이 기록에 들어간다(한 번만)
    await (await core.web.request(`/api/threads/${otto.thread.id}/messages`, json({ text: "어때?" }))).text();
    expect(sdk.prompts[0]).toContain("[사용자가 otto-dev 세션에 직접 보냄] 시험 돌려 줘");
    expect((await core.web.request("/api/otto/briefing", json({}))).status).toBe(200);
    expect(briefings).toBe(1);
    core.ctx.repo.db.close();
  });
});

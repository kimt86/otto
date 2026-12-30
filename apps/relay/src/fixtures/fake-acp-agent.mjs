#!/usr/bin/env node
// 시험용 가짜 ACP 에이전트(O-58) — 실제 CLI 없이 relay acp-host 를 시험한다. 메시지 모양은 agy 실측(acp-agy.fixture.ts)을 따랐다.
// 요청 글로 동작을 고른다: 「hi」 글 조각 둘 · 「write」 승인 요청(허락이면 completed, 거절이면 failed) · 「plan」 계획 · 「slow」 멈추기까지 기다림 ·
// 「die」 프로세스가 끝남. 기록은 cwd 의 .fake-acp-<id>.json 에 남겨 session/load 가 다시 흘린다.
// 환경: FAKE_ACP_PLAIN_ID=1 이면 uuid 가 아닌 세션 id, FAKE_ACP_NO_LOAD=1 이면 loadSession 을 모름, FAKE_ACP_AUTH=1 이면 session/new 가 로그인 오류.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

let buf = "";
let nextId = 0;
const waiting = new Map();
const cancels = new Map();
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
const update = (sessionId, u) => send({ method: "session/update", params: { sessionId, update: u } });
const store = (id) => path.join(process.cwd(), `.fake-acp-${id.replace(/[^\w-]/g, "_")}.json`);
const hist = (id) => (existsSync(store(id)) ? JSON.parse(readFileSync(store(id), "utf8")) : []);
const remember = (id, u) => writeFileSync(store(id), JSON.stringify([...hist(id), u]));
const say = (id, u) => {
  update(id, u);
  remember(id, u);
};
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = String(++nextId);
    waiting.set(id, resolve);
    send({ id, method, params });
  });
const MODELS = { availableModels: [{ modelId: "fake-pro", name: "Fake Pro" }, { modelId: "fake-flash", name: "Fake Flash" }], currentModelId: "fake-pro" };
const MODES = { currentModeId: "default", availableModes: [{ id: "default", name: "Default", description: "Ask first" }, { id: "auto", name: "Auto" }] };

async function prompt(p) {
  const id = p.sessionId;
  const text = (p.prompt ?? []).filter((b) => b.type === "text").map((b) => b.text).join("");
  remember(id, { sessionUpdate: "user_message_chunk", content: { type: "text", text } });
  if (text.includes("die")) process.exit(3);
  if (text.includes("slow")) {
    await new Promise((r) => cancels.set(id, r));
    return { stopReason: "cancelled" };
  }
  if (text.includes("plan")) {
    say(id, { sessionUpdate: "plan", entries: [{ content: "read", priority: "high", status: "completed" }, { content: "write", priority: "high", status: "in_progress" }] });
  }
  if (text.includes("write")) {
    const tc = { toolCallId: "call_1", name: "write_file", kind: "edit", title: "File hello.txt", locations: [{ path: "/tmp/x/hello.txt" }], rawInput: { Path: "/tmp/x/hello.txt", Content: "hi\n" } };
    say(id, { sessionUpdate: "tool_call", ...tc, status: "pending" });
    const r = await ask("session/request_permission", {
      sessionId: id,
      toolCall: { ...tc, status: "pending", content: [{ type: "diff", path: "/tmp/x/hello.txt", newText: "hi\n" }] },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "always", name: "Always", kind: "allow_always" }, { optionId: "deny", name: "Deny", kind: "reject_once" }],
    });
    const ok = r?.outcome?.outcome === "selected" && r.outcome.optionId !== "deny";
    if (r?.outcome?.outcome === "cancelled") return { stopReason: "cancelled" };
    say(id, { sessionUpdate: "tool_call_update", toolCallId: "call_1", status: ok ? "completed" : "failed", rawOutput: ok ? "wrote" : "user denied" });
    if (ok) say(id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "done" }, messageId: "m2" });
    return { stopReason: "end_turn" };
  }
  say(id, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "thinking" }, messageId: "t1" });
  say(id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "h" }, messageId: "m1" });
  say(id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "i" }, messageId: "m1" });
  update(id, { sessionUpdate: "session_info_update", title: "Greeting" });
  return { stopReason: "end_turn" };
}

async function handle(m) {
  const p = m.params ?? {};
  switch (m.method) {
    case "initialize":
      return { protocolVersion: 1, agentCapabilities: { loadSession: !process.env.FAKE_ACP_NO_LOAD, sessionCapabilities: { close: {}, ...(process.env.FAKE_ACP_NO_LOAD ? {} : { load: {} }) } }, authMethods: [] };
    case "session/new": {
      if (process.env.FAKE_ACP_AUTH) throw { code: -32000, message: "Authentication required" };
      const id = process.env.FAKE_ACP_PLAIN_ID ? `sess_${Date.now()}` : randomUUID();
      setTimeout(() => update(id, { sessionUpdate: "available_commands_update", availableCommands: [{ name: "plan", description: "Plan first" }] }), 5);
      return { sessionId: id, models: MODELS, modes: MODES };
    }
    case "session/load":
      for (const u of hist(p.sessionId)) update(p.sessionId, u);
      return { models: MODELS, modes: MODES };
    case "session/prompt":
      return prompt(p);
    case "session/set_model":
      return {};
    case "session/set_mode":
      update(p.sessionId, { sessionUpdate: "current_mode_update", currentModeId: p.modeId });
      return {};
    case "session/close":
      return {};
    default:
      throw { code: -32601, message: "method not found" };
  }
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const m = JSON.parse(line);
    if (m.method === "session/cancel") {
      cancels.get(m.params.sessionId)?.();
      continue;
    }
    if (!m.method) {
      waiting.get(String(m.id))?.(m.result);
      waiting.delete(String(m.id));
      continue;
    }
    handle(m).then(
      (result) => send({ id: m.id, result }),
      (e) => send({ id: m.id, error: { code: e?.code ?? -32603, message: e?.message ?? String(e) } }),
    );
  }
});
process.stdin.on("end", () => process.exit(0));

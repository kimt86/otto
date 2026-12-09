// 미리 보기 가짜 relay(D2-6): 가짜 데이터 폴더의 demo-relay.json → 소켓 없이 붙은 호스트가 기록·문서·승인을 답한다.
import { describe, expect, it } from "vitest";
import { DEMO_CANNOT, DEMO_CAPS, demoAnswer, demoPermRequest, type DemoRelayFixture } from "./demo-relay.ts";
import { RelayHub } from "./hub.ts";
import type { Repo } from "../db/repo.ts";

const SID = "0d7e5c1a-6b2f-4c8e-9a11-0000000a0001";
const fx: DemoRelayFixture = {
  host: "demo-studio",
  transcripts: {
    [SID]: [
      { kind: "user", id: "u", at: "2026-12-09T00:00:00Z", text: "시안 만들어 줘", images: [] },
      { kind: "assistant", id: "a", at: "2026-12-09T00:01:00Z", text: "만들었어요" },
    ],
  },
  docs: { "/Users/demo/p": { items: [{ path: "CURRENT.md", kind: "state", size: 4, mtime: "2026-12-09T00:00:00Z", date: null, title: "CURRENT", summary: null, mime: "text/markdown", binary: false }], texts: { "CURRENT.md": "# 상태" } } },
  statusDocs: { "/Users/demo/p": "# 상태" },
  perms: [{ reqId: "demo-perm-0001", sessionId: SID, cwd: "/Users/demo/p", toolName: "Bash", toolInput: { command: "ls" } }],
};

describe("가짜 relay 답", () => {
  it("대화 기록: 끝에서부터 한 쪽, after 는 새로 붙은 것, 보낸 말은 기록 끝에 붙는다(pane = 세션 ID)", () => {
    const ans = demoAnswer(fx, () => Date.parse("2026-12-09T01:00:00Z"));
    const first = ans({ t: "transcript", cmdId: "c", sessionId: SID, limit: 50 });
    expect(first).toMatchObject({ ok: true, page: { start: 0, end: 2 } });
    expect(ans({ t: "transcript", cmdId: "c", sessionId: SID, limit: 50, after: 2 })).toMatchObject({ ok: true, page: { items: [], end: 2 } });
    expect(ans({ t: "prompt", cmdId: "p", pane: SID, text: "고마워", images: [] })).toEqual({ ok: true });
    const next = ans({ t: "transcript", cmdId: "c", sessionId: SID, limit: 50, after: 2 });
    expect(next.ok && "page" in next ? next.page.items.map((i) => i.kind) : []).toEqual(["user", "assistant"]);
  });
  it("문서 목록·글·상태 문서는 저장소 폴더(아래 폴더 포함)로 찾는다, 모르는 일은 「미리 보기에서는 할 수 없어요」", () => {
    const ans = demoAnswer(fx);
    expect(ans({ t: "docs.list", cmdId: "c", cwd: "/Users/demo/p/apps" })).toMatchObject({ ok: true, items: [{ path: "CURRENT.md" }] });
    expect(ans({ t: "docs.read", cmdId: "c", cwd: "/Users/demo/p", path: "CURRENT.md" })).toMatchObject({ ok: true, status: "ok", text: "# 상태" });
    expect(ans({ t: "docs.read", cmdId: "c", cwd: "/Users/demo/p", path: "없음.md" })).toEqual({ ok: true, status: "missing" });
    expect(ans({ t: "status.doc", cmdId: "c", cwd: "/Users/demo/p" })).toMatchObject({ ok: true, doc: { path: "/Users/demo/p/CURRENT.md", text: "# 상태" } });
    expect(ans({ t: "session.exit", cmdId: "c", pane: SID })).toEqual({ ok: false, error: DEMO_CANNOT });
  });
  it("파일 고치기: 쓰기를 알고, liveEdits 파일은 첫 저장만 「디스크가 바뀜」(conflict), 지금 판으로 다시 저장하면 받는다", () => {
    expect(DEMO_CAPS).toContain("files.write");
    const ans = demoAnswer({ ...fx, liveEdits: { "/Users/demo/p": { "CURRENT.md": "- 세션이 덧붙임\n" } } });
    const r0 = ans({ t: "docs.read", cmdId: "c", cwd: "/Users/demo/p", path: "CURRENT.md" });
    const base = r0.ok && "sha256" in r0 ? r0.sha256! : "";
    const c = ans({ t: "docs.write", cmdId: "w", cwd: "/Users/demo/p", path: "CURRENT.md", text: "# 새 글", base });
    expect(c).toMatchObject({ ok: true, status: "conflict" });
    const r1 = ans({ t: "docs.read", cmdId: "c", cwd: "/Users/demo/p", path: "CURRENT.md" });
    expect(r1).toMatchObject({ status: "ok", text: "# 상태\n- 세션이 덧붙임\n" });
    const now = r1.ok && "sha256" in r1 ? r1.sha256! : "";
    expect(ans({ t: "docs.write", cmdId: "w", cwd: "/Users/demo/p", path: "CURRENT.md", text: "# 새 글", base: now })).toMatchObject({ ok: true, status: "ok", size: 9 });
    expect(ans({ t: "docs.read", cmdId: "c", cwd: "/Users/demo/p", path: "CURRENT.md" })).toMatchObject({ text: "# 새 글" });
    expect(ans({ t: "docs.write", cmdId: "w", cwd: "/Users/demo/p", path: "없음.md", text: "x", base: now })).toEqual({ ok: true, status: "missing" });
  });
  it("승인 하나: 지금 시각 + 9시간 기다림", () => {
    const r = demoPermRequest(fx.perms![0]!, Date.parse("2026-12-09T01:00:00Z"));
    expect(r).toMatchObject({ t: "perm.request", reqId: "demo-perm-0001", sessionId: SID, toolName: "Bash", deadline: "2026-12-09T10:00:00.000Z" });
  });
});

describe("RelayHub.attachLocal", () => {
  it("소켓 없이 붙은 호스트는 연결됨이고, 요청은 답 함수가 바로 답한다", async () => {
    const hub = new RelayHub({} as Repo, () => {});
    expect(hub.isConnected("demo-studio")).toBe(false);
    hub.attachLocal("demo-studio", DEMO_CAPS, demoAnswer(fx));
    expect(hub.isConnected("demo-studio")).toBe(true);
    expect(hub.hasCap("demo-studio", "docs")).toBe(true);
    expect(hub.hasCap("demo-studio", "cc.live")).toBe(false);
    const r = await hub.transcript("demo-studio", SID, { limit: 10 });
    expect(r.ok && r.page.items).toHaveLength(2);
    hub.close();
    expect(hub.isConnected("demo-studio")).toBe(false);
  });
});

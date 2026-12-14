// 미리 보기 가짜 relay(D2-6): 가짜 데이터 폴더의 demo-relay.json → 소켓 없이 붙은 호스트가 기록·파일 탭·승인을 답한다.
import { createHash } from "node:crypto";
import type { FilesOp } from "@otto/shared";
import { describe, expect, it } from "vitest";
import { demoCannot, DEMO_CAPS, demoAnswer, demoPermRequest, type DemoRelayFixture } from "./demo-relay.ts";
import { RelayHub } from "./hub.ts";
import type { Repo } from "../db/repo.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const SID = "0d7e5c1a-6b2f-4c8e-9a11-0000000a0001";
const fx: DemoRelayFixture = {
  host: "demo-studio",
  transcripts: {
    [SID]: [
      { kind: "user", id: "u", at: "2026-12-09T00:00:00Z", text: "시안 만들어 줘", images: [] },
      { kind: "assistant", id: "a", at: "2026-12-09T00:01:00Z", text: "만들었어요" },
    ],
  },
  docs: { "/Users/demo/p": { texts: { "CURRENT.md": "# 상태", "docs/a.html": "<!doctype html><body><p>안녕</p></body>" } } },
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
  it("파일 탭 목록·찾기·읽기·상태 문서는 저장소 폴더(아래 폴더 포함)로 찾는다, 모르는 일은 「미리 보기에서는 할 수 없어요」", () => {
    const ans = demoAnswer(fx);
    const files = (op: FilesOp) => ans({ t: "files", cmdId: "c", cwd: "/Users/demo/p/apps", op });
    expect(files({ op: "list", dir: "" })).toMatchObject({ ok: true, r: { status: "ok", list: { entries: [{ path: "docs", type: "dir" }, { path: "CURRENT.md", type: "file" }] } } });
    expect(files({ op: "list", dir: "docs" })).toMatchObject({ ok: true, r: { list: { entries: [{ path: "docs/a.html" }] } } });
    expect(files({ op: "find", q: "a.h" })).toMatchObject({ ok: true, r: { matches: [{ path: "docs/a.html" }] } });
    expect(files({ op: "read", path: "없음.md" })).toEqual({ ok: true, r: { status: "missing" } });
    expect(files({ op: "resolve", paths: ["./CURRENT.md:3", "x.md"] })).toEqual({ ok: true, r: { status: "ok", files: [{ input: "./CURRENT.md:3", path: "CURRENT.md" }] } });
    expect(ans({ t: "status.doc", cmdId: "c", cwd: "/Users/demo/p" })).toMatchObject({ ok: true, doc: { path: "/Users/demo/p/CURRENT.md", text: "# 상태" } });
    expect(ans({ t: "session.exit", cmdId: "c", pane: SID })).toEqual({ ok: false, error: demoCannot() });
  });
  it("HTML 글자 저장: liveEdits 파일은 첫 저장만 changed, 새 sha256 으로 다시 보내면 받는다", () => {
    expect(DEMO_CAPS).toContain("files.tab");
    const ans = demoAnswer({ ...fx, liveEdits: { "/Users/demo/p": { "docs/a.html": "<p>세션</p>" } } });
    const files = (op: FilesOp) => ans({ t: "files", cmdId: "c", cwd: "/Users/demo/p", op }) as { ok: true; r: Record<string, unknown> };
    const src = "<!doctype html><body><p>안녕</p></body>";
    const at = src.indexOf("안녕");
    const edits = [{ start: at, end: at + 2, text: "반가워" }];
    const c = files({ op: "edit", path: "docs/a.html", baseSha256: sha(src), edits });
    expect(c.r).toMatchObject({ status: "changed" });
    const now = c.r.sha256 as string;
    expect(files({ op: "edit", path: "docs/a.html", baseSha256: now, edits }).r).toMatchObject({ status: "ok" });
    const raw = files({ op: "raw", path: "docs/a.html", offset: 0 }).r;
    expect(Buffer.from(raw.chunk as string, "base64").toString()).toBe("<!doctype html><body><p>반가워</p><p>세션</p></body>");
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

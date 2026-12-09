// 워크스페이스 구분(research/2026-10-22-워크스페이스-구분/계획.md W1~W3): 이름 규칙 · 묶음 · 찾기 · 마크업.
// 운영 모양: 워크스페이스 6개, 세션 이름이 모두 "main".
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CcSession } from "../api.ts";
import { ApprovalCard } from "../approvals.tsx";
import { sessionDisplayName, workspaceName } from "@otto/shared/workspace";
import { SessionLabel, SessionsContext } from "../sessions.tsx";
import { buildList, matchesQuery } from "./list-model.ts";
import { ccRows } from "./cc-home-model.ts";
import { SessionHeader } from "./session-header.tsx";
import { ses } from "./test-fixtures.ts";

const now = Date.parse("2026-10-21T01:05:00Z");
const WS = ["momo", "nanalog", "app-w-bot", "atelier", "math-room", "serve-time"];
const six = WS.map((w, i) => ses(`s${i}`, "working", { name: "main", workspace: w, cwd: `/Users/a/Projects/${w}` }));

describe("이름 규칙: workspaceName · sessionDisplayName", () => {
  it("워크스페이스 이름 = workspace(앞뒤 공백 정리), 없거나 빈 글이면 폴더 이름", () => {
    expect(workspaceName({ workspace: "  app-w-bot ", cwd: "/x/other" })).toBe("app-w-bot");
    expect(workspaceName({ workspace: null, cwd: "/Users/a/Projects/nanalog/" })).toBe("nanalog");
    expect(workspaceName({ workspace: "   ", cwd: "/Users/a/Projects/nanalog" })).toBe("nanalog");
    expect(workspaceName({ cwd: "/Users/a/Projects/atelier" })).toBe("atelier"); // 옛 core: 필드 없음
    expect(workspaceName({ cwd: null })).toBe(""); // shared: 둘 다 모르면 빈 글 — 화면은 SessionLabel·묶음 머리가 따로 처리
  });
  it("「워크스페이스 · 세션 이름」, 같으면 한 번만", () => {
    expect(sessionDisplayName(six[0]!)).toBe("momo · main");
    expect(sessionDisplayName(ses("x", "working", { name: "", title: "", workspace: null, cwd: "/Users/a/Projects/momo" }))).toBe("momo");
    expect(sessionDisplayName(ses("x", "working", { name: "momo", workspace: "momo" }))).toBe("momo");
    expect(new Set(six.map(sessionDisplayName)).size).toBe(6);
  });
});

describe("마크업: SessionLabel", () => {
  it("알약(워크스페이스) 다음 세션 이름, 같으면 알약 하나", () => {
    expect(renderToStaticMarkup(<SessionLabel s={six[1]!} />)).toBe('<span class="sname"><span class="sname__ws">nanalog</span><span class="sname__title">main</span></span>');
    expect(renderToStaticMarkup(<SessionLabel s={ses("x", "working", { name: "momo", workspace: "momo" })} wrap />)).toBe('<span class="sname sname--wrap"><span class="sname__ws">momo</span></span>');
    // 대소문자만 다르면 같은 이름(shared sessionDisplayName 과 같은 규칙)
    expect(renderToStaticMarkup(<SessionLabel s={ses("x", "working", { name: "Momo", workspace: "momo" })} />)).toBe('<span class="sname"><span class="sname__ws">momo</span></span>');
    // 워크스페이스·폴더를 모르면 빈 알약 없이 세션 이름 → 세션 ID 앞 8자
    expect(renderToStaticMarkup(<SessionLabel s={ses("x", "working", { name: "main", cwd: null })} />)).toBe('<span class="sname"><span class="sname__title">main</span></span>');
    expect(renderToStaticMarkup(<SessionLabel s={ses("1234567890", "working", { name: "", cwd: null })} />)).toBe('<span class="sname"><span class="sname__title">12345678</span></span>');
  });
  it("세션 머리에 워크스페이스 이름이 세션 이름 앞에. (코드 첫 화면 줄은 12-01 첫 화면과 함께 없앰)", () => {
    const rows = ccRows(six, [], new Map(), now, false).working;
    // 한 줄 목록(왼쪽)은 이름이 모두 main 이라 워크스페이스를 앞에 붙여 가른다
    expect(rows.map((r) => r.listName).sort()).toEqual(WS.map((w) => `${w} · main`).sort());
    const head = renderToStaticMarkup(
      <SessionHeader
        session={six[2]!}
        now={now}
        layout="wide"
        back={false}
        showHost={false}
        sendable
        infoOpen={false}
        onBack={() => {}}
        onInfo={() => {}}
        onInterrupt={() => {}}
        onMore={() => {}}
      />,
    );
    // 프로젝트(워크스페이스)는 이름 위 mono caption, 이름 칸은 세션 이름만(D2-6 — 폰에서 이름이 잘리지 않게)
    expect(head).toMatch(/<p class="ccs-head__proj">app-w-bot<\/p><h1 class="ccs-head__name" title="app-w-bot · main">main<\/h1>/);
  });
  it("세션 이름이 없으면(ID 앞자리뿐) 워크스페이스 이름이 줄 이름 — 아래에 또 적지 않는다", () => {
    const [r] = ccRows([ses("1234567890", "done", { name: "", title: "", workspace: "momo" })], [], new Map(), now, false).idle;
    expect([r!.name, r!.sub]).toEqual(["momo", ""]);
  });
  it("승인 카드: 세션 목록에 있으면 워크스페이스 + 세션 이름", () => {
    const a = {
      id: "ap",
      source: "cc",
      action: "claude_code.permission",
      summary: "Claude Code 권한 · main: Bash ls",
      detail: "세션: main (w1:p1)\n도구: Bash",
      payload: { host: "mbp", sessionId: "s4", toolName: "Bash" },
      status: "pending",
      createdAt: "2026-10-21T01:00:00Z",
      expiresAt: "2026-10-21T01:10:00Z",
    } as unknown as Parameters<typeof ApprovalCard>[0]["approval"];
    const plain = renderToStaticMarkup(<ApprovalCard approval={a} onChange={() => {}} />);
    expect(plain).toContain('apc-meta__session apc-meta__session--text" href="#/workshop/session/mbp/s4" title="main">main</a>');
    const withList = renderToStaticMarkup(
      <SessionsContext.Provider value={six}>
        <ApprovalCard approval={a} onChange={() => {}} />
      </SessionsContext.Provider>,
    );
    expect(withList).toContain('title="math-room · main"><span class="sname"><span class="sname__ws">math-room</span><span class="sname__title">main</span>');
  });
});

describe("묶음 · 찾기", () => {
  it("묶음 머리는 워크스페이스 이름 — 같은 폴더라도 워크스페이스가 다르면 따로, 다른 폴더라도 같으면 한 묶음", () => {
    const list: CcSession[] = [
      ses("a", "working", { name: "main", workspace: "momo", cwd: "/Users/a/Projects/momo" }),
      ses("b", "working", { name: "main", workspace: "웹 리디자인", cwd: "/Users/a/Projects/momo" }),
      ses("c", "working", { name: "main", workspace: "momo", cwd: "/Users/a/Projects/momo/apps/web" }),
      ses("d", "working", { name: "main", workspace: null, cwd: "/Users/a/Projects/nanalog" }),
    ];
    const { groups } = buildList(list, "all", "", now);
    expect(groups.map((g) => [g.label, g.sessions.map((s) => s.sessionId)]).sort()).toEqual([
      ["momo", ["a", "c"]],
      ["nanalog", ["d"]],
      ["웹 리디자인", ["b"]],
    ]);
    // 폴더가 섞인 묶음은 경로를 하나로 말하지 않는다
    expect(groups.find((g) => g.label === "momo")!.path).toBeNull();
    expect(groups.find((g) => g.label === "nanalog")!.path).toBe("/Users/a/Projects/nanalog");
    // 운영 모양: 6개 워크스페이스 → 묶음 6개
    expect(buildList(six, "all", "", now).groups.map((g) => g.label).sort()).toEqual([...WS].sort());
  });
  it("찾기에 워크스페이스 이름이 걸린다(폴더와 달라도)", () => {
    const s = ses("x", "working", { name: "main", workspace: "웹 리디자인", cwd: "/Users/a/Projects/momo" });
    expect(matchesQuery(s, "리디자인")).toBe(true);
    expect(matchesQuery(s, "momo")).toBe(true);
    expect(six.filter((x) => matchesQuery(x, "app-w")).map((x) => x.workspace)).toEqual(["app-w-bot"]);
  });
});

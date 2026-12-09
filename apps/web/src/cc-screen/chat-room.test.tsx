// 대화방 구조(2026-12-03 회청방): 말풍선 · 도구 묶음 칩 · 말풍선 밖 첨부 카드 · 입력창 위 카드 · 프로젝트 얼굴 · 방 정보 머리.
import { Conversation, OttoMessage } from "../otto-chat.tsx";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CcSession } from "../api.ts";
import { RoomHead } from "./side-panel.tsx";
import { bubbleTime, ReplyBlock, ReplyText, RequestBubble, ToolGroup } from "./turn.tsx";
import { groupReply, splitBlocks, toolGroupLabel, toolGroupNames, toTurns, type ToolStep } from "./turns.ts";

const step = (id: string, name: string, status: ToolStep["status"] = "ok", result: string | null = "ok"): ToolStep => ({ id, name, summary: `${name} 요약`, input: "{}", status, result });
const here = import.meta.dirname;

describe("도구 묶음", () => {
  it("연달은 도구 줄은 한 묶음, 글·질문·알림이 끼면 끊긴다", () => {
    const [turn] = toTurns([
      { kind: "user", id: "u", at: "", text: "해 줘", images: [] },
      { kind: "tool", id: "t1", at: "", toolUseId: "a", name: "Read", summary: "a.ts", input: "{}" },
      { kind: "result", id: "r1", at: "", toolUseId: "a", text: "ok", isError: false },
      { kind: "tool", id: "t2", at: "", toolUseId: "b", name: "Bash", summary: "pnpm test", input: "{}" },
      { kind: "assistant", id: "x", at: "", text: "끝났습니다" },
      { kind: "tool", id: "t3", at: "", toolUseId: "c", name: "Edit", summary: "b.ts", input: "{}" },
    ]);
    const g = groupReply(turn!.reply);
    expect(g.map((x) => (x.kind === "tools" ? x.steps.map((s) => s.name).join("+") : x.part.kind))).toEqual(["Read+Bash", "text", "Edit"]);
  });

  it("칩 글: 몇 개를 썼는지, 도는 중이면 「쓰는 중」, 실패 수, 도구 이름은 셋까지", () => {
    expect(toolGroupLabel([step("1", "Bash"), step("2", "Read")])).toBe("도구 2개를 썼습니다");
    expect(toolGroupLabel([step("1", "Bash"), step("2", "Read", "running", null)])).toBe("도구 2개를 쓰는 중");
    // 하나뿐이면 수 대신 그 도구 이름(6단위), 이름은 칩 글에 있으므로 이름 칸은 비운다
    expect(toolGroupLabel([step("1", "Bash")])).toBe("Bash 를 썼습니다");
    expect(toolGroupLabel([step("1", "Bash", "running", null)])).toBe("Bash 를 쓰는 중");
    expect(toolGroupLabel([step("1", "Bash", "failed")])).toBe("Bash 를 썼습니다, 실패");
    expect(toolGroupNames([step("1", "Bash")])).toBe("");
    expect(toolGroupLabel([step("1", "Bash"), step("2", "Bash", "failed")])).toBe("도구 2개를 썼습니다, 실패 1개");
    expect(toolGroupNames([step("1", "Bash"), step("2", "Bash"), step("3", "mcp__momo__notify")])).toBe("Bash, momo · notify");
    expect(toolGroupNames(["A", "B", "C", "D", "E"].map((n, i) => step(String(i), n)))).toBe("A, B, C 외 2");
  });

  it("칩은 접힌 details — 펼치면 도구마다 한 줄이 그대로(이름·요약·입력·결과), 아티팩트 페이지 주소는 칩에도", () => {
    const html = renderToStaticMarkup(
      <ToolGroup steps={[step("1", "Bash"), { ...step("2", "Artifact"), result: "올렸습니다 https://claude.ai/artifact/abc-123" }]} />,
    );
    expect(html).toMatch(/^<details class="ccs-tools"><summary class="ccs-tools__chip">/);
    expect(html).not.toContain("<details class=\"ccs-tools\" open");
    expect(html).toContain("도구 2개를 썼습니다");
    expect(html.match(/<details class="ccs-toolrow /g)).toHaveLength(2);
    expect(html).toContain('<a class="ccs-tools__open" href="https://claude.ai/artifact/abc-123"');
  });
});

describe("말풍선과 첨부 카드", () => {
  it("맨 앞 줄에서 시작하는 코드 블록과 빈 줄 뒤 표는 말풍선 밖으로, 나머지 글은 말풍선으로 — 내용은 빠지지 않는다", () => {
    const md = "첫 글\n\n```ts\nconst a = 1;\n\n| 표 | 아님 |\n```\n가운데 글\n\n| 칸 | 값 |\n|---|---|\n| a | 1 |\n\n끝 글";
    const segs = splitBlocks(md);
    expect(segs.map((s) => s.kind)).toEqual(["prose", "code", "prose", "table", "prose"]);
    expect(segs[1]!.text).toBe("```ts\nconst a = 1;\n\n| 표 | 아님 |\n```");
    expect(segs[3]!.text).toBe("| 칸 | 값 |\n|---|---|\n| a | 1 |");
    for (const piece of ["첫 글", "const a = 1;", "가운데 글", "| a | 1 |", "끝 글"]) expect(segs.map((s) => s.text).join("\n")).toContain(piece);
  });

  it("목록 안에 들여쓴 코드, 글 속 | 는 떼지 않는다. 닫히지 않은 ``` 는 끝까지 코드", () => {
    expect(splitBlocks("- 항목\n  ```sh\n  ls\n  ```\n- a | b 는 표가 아님").map((s) => s.kind)).toEqual(["prose"]);
    expect(splitBlocks("글\n```\n끝이 없는 코드\n줄").map((s) => s.kind)).toEqual(["prose", "code"]);
    expect(splitBlocks("")).toEqual([]);
  });

  it("답 글: 글은 ccs-bubble, 코드·표는 ccs-attach(코드 복사 단추·표 그대로)", () => {
    const html = renderToStaticMarkup(<ReplyText text={"고쳤습니다\n\n```ts\nconst a = 1;\n```\n\n| 칸 | 값 |\n|---|---|\n| a | 1 |"} />);
    expect(html.match(/class="ccs-bubble"/g)).toHaveLength(1);
    expect(html).toMatch(/<div class="ccs-attach ccs-attach--code"><div class="ccs-reply__text sd__reply"><div class="cb">/);
    expect(html).toMatch(/<div class="ccs-attach ccs-attach--table"><div class="ccs-reply__text sd__reply"><table>/);
    expect(html.indexOf("ccs-bubble")).toBeLessThan(html.indexOf("ccs-attach--code"));
  });

  it("한 차례의 답은 얼굴 한 번 — 말풍선이 여럿이어도", () => {
    const [turn] = toTurns([
      { kind: "user", id: "u", at: "", text: "해 줘", images: [] },
      { kind: "assistant", id: "a", at: "", text: "하나" },
      { kind: "tool", id: "t", at: "", toolUseId: "x", name: "Bash", summary: "ls", input: "{}" },
      { kind: "assistant", id: "b", at: "", text: "둘" },
    ]);
    const html = renderToStaticMarkup(<ReplyBlock turn={turn!} />);
    expect(html.match(/class="ccs-avatar"/g)).toHaveLength(1);
    expect(html.match(/class="ccs-bubble"/g)).toHaveLength(2);
    expect(html.match(/class="ccs-tools/g)!.length).toBeGreaterThan(0);
  });

  it("긴 답도 말풍선 안에서 접지 않는다(11-19 「접는거 없애」) — 더보기·펼치기 단추 없음", () => {
    const html = renderToStaticMarkup(<ReplyText text={`${"가나다 ".repeat(3000)}끝`} />);
    expect(html).toContain("끝");
    for (const no of ["더 보기", "더보기", "펼치기", "ccs-fold", "<details"]) expect(html).not.toContain(no);
    const css = readFileSync(join(here, "cc-screen.css"), "utf8");
    const bubble = css.slice(css.indexOf("\n.ccs-bubble {"), css.indexOf("}", css.indexOf("\n.ccs-bubble {")));
    expect(bubble).not.toMatch(/max-height|line-clamp|overflow:\s*hidden/);
  });

  it("내 말풍선 옆에 보낸 시각, 시각을 모르면 없음", () => {
    const at = new Date(2026, 11, 3, 10, 42).toISOString();
    expect(bubbleTime(at)).toBe("오전 10:42");
    expect(bubbleTime(new Date(2026, 11, 3, 0, 5).toISOString())).toBe("오전 12:05");
    expect(bubbleTime(new Date(2026, 11, 3, 15, 0).toISOString())).toBe("오후 3:00");
    expect(bubbleTime("")).toBe("");
    const req = { text: "좋아", images: [] };
    expect(renderToStaticMarkup(<RequestBubble request={req} at={at} onPhoto={() => {}} />)).toContain('class="ccs-req__time"');
    expect(renderToStaticMarkup(<RequestBubble request={req} onPhoto={() => {}} />)).not.toContain("ccs-req__time");
  });

  it("기다리는 질문 카드가 있으면 기록은 물음·선택지를 또 그리지 않고 한 줄만(카드와 겹치지 않게)", () => {
    const [turn] = toTurns([
      { kind: "user", id: "u", at: "", text: "해 줘", images: [] },
      { kind: "tool", id: "t", at: "", toolUseId: "x", name: "AskUserQuestion", summary: "어느 쪽?", input: JSON.stringify({ questions: [{ question: "어느 쪽으로 할까요?", header: "방향", options: [{ label: "가", description: "" }, { label: "나", description: "" }], multiSelect: false }] }) },
    ]);
    const withCard = renderToStaticMarkup(<ReplyBlock turn={turn!} askCard />);
    expect(withCard).toContain("입력창 위 승인 카드에서 답할 수 있습니다");
    expect(withCard).not.toContain("어느 쪽으로 할까요?");
    const noCard = renderToStaticMarkup(<ReplyBlock turn={turn!} />);
    expect(noCard).toContain("어느 쪽으로 할까요?");
    expect(noCard).toContain("터미널에서 답하세요");
  });
});

describe("opencode 대화", () => {
  it("도구 줄은 Claude Code 대화처럼 묶음 칩 하나 — 펼치면 도구마다 한 줄, 도는 중·실패 수", async () => {
    const { OcToolGroup } = await import("./opencode.tsx");
    const html = renderToStaticMarkup(
      <OcToolGroup tools={[{ name: "read", line: "a.md", status: "completed" }, { name: "shell", line: "ls", status: "error" }, { name: "shell", line: "pnpm test", status: "running" }]} />,
    );
    expect(html).toMatch(/^<details class="ccs-tools ccs-tools--running ccs-tools--failed"><summary class="ccs-tools__chip">/);
    expect(html).toContain("도구 3개를 쓰는 중, 실패 1개");
    expect(html).toContain('<span class="ccs-tools__names">read, shell</span>');
    expect(html.match(/class="ccs-toolrow ccs-octool /g)).toHaveLength(3);
  });
});

describe("카드 자리 · 얼굴", () => {
  it("이 세션의 승인·질문은 입력 줄 바로 위로 올라오는 지면(ApprovalRise) 한 곳 — 기록 안(.ccs-chatcards)에는 더 두지 않는다", () => {
    const src = readFileSync(join(here, "session-view.tsx"), "utf8");
    expect(src).not.toContain("ccs-chatcards");
    expect(src.match(/<ApprovalRise /g)).toHaveLength(1);
    // 대화 탭에서는 위 칸에 또 그리지 않는다
    expect(src).toContain('{!sidePanel && tab !== "chat" && cards && <div className="ccs-top">{cards}</div>}');
    // 자리: 기록(SessionPathContext) 뒤, 입력창(PromptComposer) 앞
    const dock = src.indexOf("<ApprovalRise ");
    expect(src.lastIndexOf("</SessionPathContext.Provider>", dock)).toBeGreaterThan(0);
    expect(src.indexOf("<PromptComposer", dock)).toBeGreaterThan(dock);
  });

  it("방 정보 머리 한 줄(리디자인 7): 글자 얼굴 없이 세션 이름 · 프로젝트(대표 이미지는 있을 때만)", () => {
    const s = { host: "mbp", sessionId: "abcdef0123", cwd: "/Users/x/Projects/momo", workspace: "momo", name: "입력창 PDF 첨부", title: null } as unknown as CcSession;
    const html = renderToStaticMarkup(<RoomHead s={s} />);
    expect(html).toMatch(/<header class="ccs-room"><h2 class="ccs-room__name">입력창 PDF 첨부<\/h2><p class="ccs-room__project">momo<\/p><\/header>/);
  });

  it("말풍선 색은 색 테마 토큰을 쓴다 — 말풍선 규칙은 chat-parts.css 한 곳(U41: cc-screen.css 에서 겹치는 규칙을 뺌)", () => {
    const css = readFileSync(join(here, "../chat-parts.css"), "utf8");
    const own = readFileSync(join(here, "cc-screen.css"), "utf8");
    for (const sel of [".ccs-req__bubble {", ".ccs-bubble {", ".ccs-tools__chip {", ".ccs-dock {"]) expect(own, sel).not.toContain(`\n${sel}`);
    for (const t of ["--bubble-me", "--on-bubble-me", "--bubble-cl", "--on-bubble-cl", "--attach", "--ask"]) expect(css, t).toContain(`var(${t}`);
  });
});

// ── 2단위(12-04): OTTO 와의 대화도 같은 부품 ─────────────────────────
describe("대화방 공통 부품(chat-parts.tsx) — 세션 대화와 OTTO 대화가 같이 쓴다", () => {
  const read = (f: string) => readFileSync(join(import.meta.dirname, f), "utf8");
  it("말풍선·답 한 차례·답 글·도구 칩·카드 자리의 마크업은 chat-parts 한 곳에만 있다(복제 없음)", () => {
    for (const f of ["turn.tsx", "opencode.tsx", "session-view.tsx", "../otto-chat.tsx", "../side-conversation.tsx"]) {
      const src = read(f);
      for (const cls of ['className="ccs-req"', 'className="ccs-req__bubble"', 'className="ccs-reply__body"', "ccs-attach--", 'className="ccs-tools__chip"', 'className="ccs-top ccs-dock"']) expect(src, `${f} ${cls}`).not.toContain(cls);
    }
    const parts = read("../chat-parts.tsx");
    for (const cls of ["ccs-req__bubble", "ccs-reply__body", "ccs-attach--", "ccs-tools__chip", "ccs-top ccs-dock"]) expect(parts).toContain(cls);
    expect(read("turn.tsx")).toMatch(/<MeBubble[\s\S]*<ReplyRow[\s\S]*<MdBubbles[\s\S]*<ToolChip/);
    expect(read("../otto-chat.tsx")).toMatch(/<ToolChip[\s\S]*<ReplyRow[\s\S]*<MdBubbles[\s\S]*<MeBubble/);
    expect(read("../side-conversation.tsx")).toContain("<CardDock>");
  });
  it("OTTO 답: 얼굴 한 번 + 글은 말풍선, 표·코드는 첨부 카드 — 대화도 소식 카드도 같은 부품(6단위)", () => {
    const m = { id: "a", threadId: "t", role: "assistant" as const, content: "일정입니다.\n\n| 날 | 일 |\n| --- | --- |\n| 월 | 회의 |\n\n```sh\nls\n```\n\n끝.", status: "complete" as const, model: null, meta: null, createdAt: "2026-12-04T01:00:00Z" };
    const h = renderToStaticMarkup(<OttoMessage m={m} />);
    expect(h.match(/class="ccs-avatar ccs-avatar--momo"/g)).toHaveLength(1);
    expect([...h.matchAll(/<div class="(ccs-bubble|ccs-attach ccs-attach--\w+)"/g)].map((x) => x[1])).toEqual(["ccs-bubble", "ccs-attach ccs-attach--table", "ccs-attach ccs-attach--code", "ccs-bubble"]);
    expect(h).not.toContain('class="msg__body"');
  });
  it("OTTO 대화: 기다리는 승인은 입력창 위에만(dockPending) — 기록에는 결정된 카드만", () => {
    const appr = (id: string, status: "pending" | "executed") => ({ id, threadId: "t", status, kind: "calendar_create_event", summary: `카드 ${id}`, detail: "", createdAt: "2026-12-04T01:00:00Z", expiresAt: "2026-12-05T01:00:00Z", decidedAt: null, result: null, error: null }) as never;
    const props = { messages: [], hasMore: false, loadingOlder: false, loaded: true, onOlder: () => {}, onApprovalChange: () => {}, draft: null, reporting: false };
    const both = renderToStaticMarkup(<Conversation {...props} approvals={[appr("p", "pending"), appr("d", "executed")]} />);
    expect(both).toContain("카드 p");
    const docked = renderToStaticMarkup(<Conversation {...props} approvals={[appr("p", "pending"), appr("d", "executed")]} dockPending />);
    expect(docked).not.toContain("카드 p");
    expect(docked).toContain("카드 d");
  });
});

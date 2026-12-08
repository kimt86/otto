// 대화 시트(U18): 입력칸에서 보내면 시트가 열리고(이벤트), 대화를 정하고(이어 쓰기·새 대화), OTTO 답이 SSE 로 흘러와 붙는다.
// 승인 카드의 승인·거절은 /api/approvals 를 부른다. 승인 카드 글의 http(s) 주소만 새 창 링크(모모 NOTES 13행). 화면 글에 「모모」가 없다.
// DOM 이 없는 시험 환경이라 시트 안 부품은 같은 함수(resolveOpen·runTurn·decideApproval)와 첫 그리기(renderToStaticMarkup)로 본다.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Approval, Message } from "./api.ts";
import { onChatSheet, sendAsk, type ChatSheetOpen } from "./ask-bar.tsx";
import { ApprovalCard, decideApproval } from "./approvals.tsx";
import { CHAT_CONTINUE_MS, contextLabel, continueThreadId, parseLastThread, readLastThread, resolveOpen, saveLastThread, sheetTitle } from "./chat-sheet.tsx";
import { parseHash } from "./nav.ts";
import { newDraft, pendingFirst, type Draft } from "./otto-chat.ts";
import { Composer, Conversation, DraftReply, OttoMessage } from "./otto-chat.tsx";
import { runTurn, sendPendingFirst } from "./side-conversation.tsx";

const route = (h: string) => parseHash(h).route;
const NOW = Date.parse("2026-12-08T03:00:00.000Z");

afterEach(() => {
  vi.unstubAllGlobals();
  pendingFirst.clear();
});

/** 가짜 SSE 응답: 조각을 하나씩 내보낸다(pull 마다 한 조각 — 흘러오는 동안의 초안을 볼 수 있게) */
function sseResponse(blocks: { event: string; data: unknown }[]): Response {
  const enc = new TextEncoder();
  const chunks = blocks.map((b) => enc.encode(`event: ${b.event}\ndata: ${JSON.stringify(b.data)}\n\n`));
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < chunks.length) c.enqueue(chunks[i++]!);
      else c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

const userMsg = (threadId: string, content: string): Message => ({ id: "m-user", threadId, role: "user", content, status: "complete", model: null, meta: null, createdAt: "2026-12-08T03:00:00.000Z" });

describe("이어 쓸 대화(마지막으로 쓴 지 30분 안)", () => {
  it("30분 안이면 그 대화, 넘었거나 없거나 시계가 거꾸로면 새 대화(null)", () => {
    const last = { threadId: "t1", at: NOW - 5 * 60_000 };
    expect(continueThreadId(last, NOW)).toBe("t1");
    expect(continueThreadId({ threadId: "t1", at: NOW - CHAT_CONTINUE_MS }, NOW)).toBeNull();
    expect(continueThreadId({ threadId: "t1", at: NOW + 60_000 }, NOW)).toBeNull();
    expect(continueThreadId(null, NOW)).toBeNull();
    expect(CHAT_CONTINUE_MS).toBe(30 * 60_000);
  });
  it("저장 값 읽기: 망가진 값은 버림, 적고 지우기", () => {
    expect(parseLastThread('{"threadId":"t1","at":5}')).toEqual({ threadId: "t1", at: 5 });
    for (const bad of [null, "", "{", '{"threadId":"","at":5}', '{"threadId":"t1"}', '{"threadId":1,"at":5}']) expect(parseLastThread(bad)).toBeNull();
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    saveLastThread({ threadId: "t2", at: 9 }, s);
    expect(m.get("otto.chatSheet")).toBe('{"threadId":"t2","at":9}');
    expect(readLastThread(s)).toEqual({ threadId: "t2", at: 9 });
    saveLastThread(null, s);
    expect(readLastThread(s)).toBeNull();
  });
});

describe("입력칸에서 보내면 시트가 열린다", () => {
  it("보낸 글·맥락으로 시트 열림 이벤트 → 이어 쓸 대화가 없으면 새 대화를 만들어 첫 글로 맡긴다", async () => {
    const target = new EventTarget();
    const opened: ChatSheetOpen[] = [];
    onChatSheet((d) => opened.push(d), target);
    expect(sendAsk("  내일 일정 알려 줘 ", route("#/plan"), target)).not.toBeNull();
    expect(opened).toEqual([{ text: "내일 일정 알려 줘", context: { tab: "plan", screen: "plan" } }]);

    const createThread = vi.fn(async () => ({ id: "t-new" }));
    const v = await resolveOpen(opened[0]!, { last: null, now: NOW, nonce: 1, createThread });
    expect(createThread).toHaveBeenCalledTimes(1);
    expect(v).toEqual({ kind: "thread", threadId: "t-new", context: { tab: "plan", screen: "plan" }, nonce: 1 });
    expect(pendingFirst.get("t-new")).toEqual({ text: "내일 일정 알려 줘", attachments: [] });
  });
  it("30분 안에 쓰던 대화가 있으면 그 대화에 잇는다(대화를 새로 만들지 않음)", async () => {
    const createThread = vi.fn(async () => ({ id: "x" }));
    const v = await resolveOpen({ text: "그리고 모레는?", context: { tab: "today", screen: "today" } }, { last: { threadId: "t-old", at: NOW - 60_000 }, now: NOW, nonce: 2, createThread });
    expect(createThread).not.toHaveBeenCalled();
    expect(v).toMatchObject({ kind: "thread", threadId: "t-old" });
    expect(pendingFirst.get("t-old")?.text).toBe("그리고 모레는?");
  });
  it("⌘K·승인 카드에서 고른 대화는 그 대화를 연다, 글도 대화도 없으면 빈 새 대화", async () => {
    const createThread = vi.fn(async () => ({ id: "x" }));
    const deps = { last: null, now: NOW, nonce: 3, createThread };
    expect(await resolveOpen({ threadId: "t-9", context: { tab: "heard", screen: "heard" } }, deps)).toEqual({ kind: "thread", threadId: "t-9", context: { tab: "heard", screen: "heard" }, nonce: 3 });
    expect(await resolveOpen({ text: "  ", context: { tab: "today", screen: "today" } }, deps)).toEqual({ kind: "new", context: { tab: "today", screen: "today" } });
    expect(createThread).not.toHaveBeenCalled();
    expect(pendingFirst.size).toBe(0);
  });
  it("대화를 만들지 못하면 예외(시트는 보낸 글과 「열지 못했습니다」)", async () => {
    await expect(resolveOpen({ text: "안녕", context: { tab: "today", screen: "today" } }, { last: null, now: NOW, nonce: 1, createThread: () => Promise.reject(new Error("전송 실패 (500)")) })).rejects.toThrow("전송 실패");
    expect(pendingFirst.size).toBe(0);
  });
  it("시트 머리: 맥락 한 줄과 제목", () => {
    expect(contextLabel({ tab: "today", screen: "today" })).toBe("오늘");
    expect(contextLabel({ tab: "records", screen: "records/meal" })).toBe("기록 · meal");
    expect(contextLabel({ tab: "workshop", screen: "workshop/session/mbp/s1" })).toBe("작업실 · 세션");
    expect(contextLabel({ tab: "settings", screen: "settings/connect" })).toBe("설정 · connect");
    expect(sheetTitle({ kind: "new", context: { tab: "today", screen: "today" } }, null)).toBe("새 대화");
    expect(sheetTitle({ kind: "thread", threadId: "t", context: { tab: "today", screen: "today" }, nonce: 1 }, { id: "t", title: "  ", createdAt: "", updatedAt: "" })).toBe("새 대화");
    expect(sheetTitle({ kind: "thread", threadId: "t", context: { tab: "today", screen: "today" }, nonce: 1 }, { id: "t", title: "내일 일정", createdAt: "", updatedAt: "" })).toBe("내일 일정");
  });
});

describe("입력칸에서 넘어온 첫 글 보내기(sendPendingFirst)", () => {
  const thread = (busy: boolean) => ({ id: "t-old", title: "내일 일정", createdAt: "", updatedAt: "", busy });
  const first = { text: "그리고 모레는?", attachments: [] };
  it("30분 안 이어 쓰기: 앞 대화를 먼저 읽고(앞 글이 바로 보인다) 그 뒤에 보낸다", async () => {
    const order: string[] = [];
    let loaded = false;
    const r = await sendPendingFirst(first, {
      load: async () => {
        await Promise.resolve();
        order.push("load");
        loaded = true;
        return thread(false);
      },
      send: async (t) => {
        order.push(`send:${t}:${loaded ? "앞 글 읽음" : "아직"}`);
      },
      fill: (t) => order.push(`fill:${t}`),
      busy: () => order.push("busy"),
    });
    expect(r).toBe("sent");
    expect(order).toEqual(["load", "send:그리고 모레는?:앞 글 읽음"]);
  });
  it("그 대화가 아직 답하는 중(시트를 닫아도 서버 턴은 계속)이면 보내지 않고 입력창에 글을 돌려준다", async () => {
    const send = vi.fn(async () => {});
    const fill = vi.fn();
    const busy = vi.fn();
    expect(await sendPendingFirst(first, { load: async () => thread(true), send, fill, busy })).toBe("busy");
    expect(send).not.toHaveBeenCalled();
    expect(fill).toHaveBeenCalledWith("그리고 모레는?");
    expect(busy).toHaveBeenCalledTimes(1);
  });
  it("대화를 읽지 못하면(없는 대화·오류) 보내지 않고 글을 돌려준다", async () => {
    const send = vi.fn(async () => {});
    const fill = vi.fn();
    expect(await sendPendingFirst(first, { load: async () => null, send, fill, busy: () => {} })).toBe("unloaded");
    expect(send).not.toHaveBeenCalled();
    expect(fill).toHaveBeenCalledWith("그리고 모레는?");
  });
  it("읽은 뒤 보냈는데 그 사이 턴이 시작돼 409 면 BusyError — 보내기 쪽(send)이 입력창에 돌려준다", () => {
    const src = readFileSync(join(import.meta.dirname, "side-conversation.tsx"), "utf8");
    const busyBranch = src.slice(src.indexOf("e instanceof BusyError"), src.indexOf("} else if (draftRef.current"));
    expect(busyBranch).toContain("composer.current?.fill(text)");
  });
});

describe("OTTO 답이 스트리밍으로 붙는다(가짜 SSE)", () => {
  it("첫 글을 맥락과 함께 보내고, 흘러오는 조각마다 초안에 붙는다 — 도는 도구·글·끝", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      sseResponse([
        { event: "user", data: userMsg("t-new", "내일 일정 알려 줘") },
        { event: "tool", data: { type: "tool", name: "mcp__google__calendar_list" } },
        { event: "delta", data: { type: "delta", text: "내일은 " } },
        { event: "delta", data: { type: "delta", text: "10시에 **회의**가 있어요." } },
        { event: "done", data: { type: "done", content: "내일은 10시에 **회의**가 있어요." } },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    const users: Message[] = [];
    let draft: Draft | null = newDraft("t-new", "내일 일정 알려 줘");
    const seen: Draft[] = [];
    await runTurn("t-new", "내일 일정 알려 줘", [], { tab: "plan", screen: "plan" }, {
      user: (m) => users.push(m),
      draft: (f) => {
        draft = f(draft);
        if (draft) seen.push(draft);
      },
    });

    // 보낸 곳·몸통: 맥락 {tab, screen} 이 함께(core 가 <view> 로 받는다)
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/threads/t-new/messages");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ text: "내일 일정 알려 줘", context: { tab: "plan", screen: "plan" } });
    expect(users.map((m) => m.content)).toEqual(["내일 일정 알려 줘"]);

    // 흘러온 차례: 도구 → 글 조각 하나 → 둘(done 은 초안을 그대로 두고, 저장된 답을 다시 읽는다)
    expect(seen.map((d) => [d.phase, d.tool, d.text])).toEqual([
      ["waiting", "mcp__google__calendar_list", ""],
      ["streaming", null, "내일은 "],
      ["streaming", null, "내일은 10시에 **회의**가 있어요."],
      ["streaming", null, "내일은 10시에 **회의**가 있어요."],
    ]);

    // 시트에 그려지는 모양: 도구가 도는 동안 「… 중」, 글이 오면 말풍선(마크다운)
    const running = renderToStaticMarkup(<DraftReply draft={seen[0]!} />);
    expect(running).toContain("일정 살펴보는 중");
    const half = renderToStaticMarkup(<DraftReply draft={seen[1]!} />);
    expect(half).toContain("내일은");
    expect(half).not.toContain("회의");
    const full = renderToStaticMarkup(<DraftReply draft={seen[2]!} />);
    expect(full).toContain("<strong>회의</strong>");
    expect(full).toContain('aria-label="OTTO"');
  });

  it("말하는 중(409)이면 BusyError, 로그인 만료(401)면 AuthError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 409 })));
    await expect(runTurn("t", "안녕", [], undefined, { user: () => {}, draft: () => {} })).rejects.toThrow("OTTO가 아직 말하는 중");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    await expect(runTurn("t", "안녕", [], undefined, { user: () => {}, draft: () => {} })).rejects.toThrow("로그인이 필요합니다");
  });

  it("맥락 없이 보내면 몸통은 예전 모양 그대로({ text })", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => sseResponse([{ event: "done", data: { type: "done", content: "" } }]));
    vi.stubGlobal("fetch", fetchMock);
    await runTurn("t", "안녕", [], undefined, { user: () => {}, draft: () => {} });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ text: "안녕" });
  });
});

const card = (o: Partial<Approval> = {}): Approval => ({
  id: "ap1",
  source: "agent",
  threadId: "t-new",
  action: "calendar.create",
  summary: "일정 추가: 금요일 치과",
  detail: "제목: 치과\n자세히: https://example.com/clinic, 예약 확인",
  status: "pending",
  decidedBy: null,
  payload: {},
  createdAt: "2026-12-08T03:00:00.000Z",
  expiresAt: "2099-01-01T00:00:00.000Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
  ...o,
});

describe("승인 카드(대화 시트 입력창 위)", () => {
  it("기다리는 카드: 거절·승인하고 실행 단추, 글 속 https 주소만 새 창 링크(끝 쉼표는 밖)", () => {
    const h = renderToStaticMarkup(<ApprovalCard approval={card()} compact onChange={() => {}} />);
    expect(h).toContain(">거절<");
    expect(h).toContain(">승인하고 실행<");
    expect(h).toContain('<a class="linktext" href="https://example.com/clinic" target="_blank" rel="noreferrer">');
    expect(h).toContain("https://example.com/clinic</a>, 예약 확인");
  });

  it("승인·거절 단추가 부르는 것: POST /api/approvals/<id>/approve·deny, 답한 카드를 돌려준다", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => Response.json(card({ status: url.endsWith("/approve") ? "approved" : "denied", decidedBy: "me" })));
    vi.stubGlobal("fetch", fetchMock);
    expect((await decideApproval("ap1", "approve")).status).toBe("approved");
    expect((await decideApproval("ap1", "deny")).status).toBe("denied");
    expect(fetchMock.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ["/api/approvals/ap1/approve", "POST"],
      ["/api/approvals/ap1/deny", "POST"],
    ]);
    // 질문 카드의 답은 몸통으로
    await decideApproval("ap1", "approve", { "몇 줄?": "세 줄" });
    expect(JSON.parse(String(fetchMock.mock.calls[2]![1]?.body))).toEqual({ answers: { "몇 줄?": "세 줄" } });
  });

  it("결정된 카드는 단추 없이 결과, 「이 요청이 나온 대화 보기」는 주소가 아니라 시트로 여는 단추", () => {
    const h = renderToStaticMarkup(<ApprovalCard approval={card({ status: "approved", decidedBy: "me", execStatus: "succeeded", execResult: { text: "일정을 넣었습니다" } })} showThreadLink onChange={() => {}} />);
    expect(h).not.toContain(">승인하고 실행<");
    expect(h).toContain("일정을 넣었습니다");
    expect(h).toMatch(/<button type="button" class="apc-thread">이 요청이 나온 대화 보기<\/button>/);
    expect(h).not.toContain("#/t/");
  });
});

describe("화면 글에 「모모」가 없다", () => {
  it("대화 시트 부품의 첫 그리기", () => {
    const msg: Message = { id: "a1", threadId: "t", role: "assistant", content: "네", status: "error", model: null, meta: { report: true, error: "x" }, createdAt: "2026-12-08T03:00:00.000Z" };
    const handle = { current: null };
    const html = [
      renderToStaticMarkup(<Conversation messages={[]} approvals={[]} hasMore={false} loadingOlder={false} loaded onOlder={() => {}} onApprovalChange={() => {}} draft={null} reporting={false} side agentMissing onPick={() => {}} />),
      renderToStaticMarkup(<Conversation messages={[msg]} approvals={[card()]} hasMore loadingOlder={false} loaded onOlder={() => {}} onApprovalChange={() => {}} draft={newDraft("t", "x")} reporting agentMissing />),
      renderToStaticMarkup(<OttoMessage m={msg} onContinue={() => {}} />),
      renderToStaticMarkup(<Composer handle={handle} draftKey="t" disabled={false} suggest attach onSend={() => {}} onStop={() => {}} onFocus={() => {}} onSendTo={async () => null} onBriefing={() => {}} />),
      renderToStaticMarkup(<Composer handle={handle} draftKey="t" disabled={false} suggest={false} home keyLabel="⌘K" onSearch={() => {}} onSend={() => {}} onStop={() => {}} onFocus={() => {}} onSendTo={async () => null} projects={[{ key: "p", name: "p" }]} onSendProject={() => {}} />),
    ].join("\n");
    expect(html).toContain("OTTO");
    expect(html).not.toContain("모모");
  });

  it("옮긴 화면 파일의 글(주석 빼고)", () => {
    const dir = import.meta.dirname;
    const files = ["otto-chat.ts", "otto-chat.tsx", "otto-attach.ts", "mo-parts.tsx", "chat-parts.tsx", "threads.tsx", "side-conversation.tsx", "approvals.tsx", "dictate.ts", "dictate-button.tsx", "chat-sheet.tsx", "ask-bar.tsx"];
    expect(readdirSync(dir)).toEqual(expect.arrayContaining(files));
    for (const f of files) {
      const code = readFileSync(join(dir, f), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/\s\/\/ .*$/gm, "");
      expect({ f, hit: code.match(/.{0,30}모모.{0,30}/)?.[0] ?? null }).toEqual({ f, hit: null });
    }
  });
});

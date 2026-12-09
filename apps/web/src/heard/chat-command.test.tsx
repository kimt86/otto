// 대화 시트·OTTO 줄의 「오토야 …」(U44 — O-14 받는 쪽, 얼굴은 D2-8 otto/): 말 명령 규칙으로 먼저 보내고, 영수증 줄에 「되돌리기」, 누르면 undo API.
// 규칙으로 못 읽으면 대화로(routeWake null). DOM 이 없어 같은 함수(routeWake·commandActions)와 첫 그리기(CommandResult)로 본다.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendAsk, type ChatSheetOpen } from "../shell/line-events.ts";
import { CommandResult } from "../otto/conversation.tsx";
import { routeWake } from "../otto/conversation-model.ts";
import { parseHash } from "../nav.ts";
import { commandActions, commandsApi, type CommandOutcome } from "./commands.tsx";

afterEach(() => vi.unstubAllGlobals());

const RUN = { id: 12, status: "done" as const, action: "google.calendar_create_event", notice: "내일 15:00 치과 넣었어요", reversible: true, via: "input" as const, threadId: null, createdAt: "2026-12-08T03:00:00.000Z" };

function fakeFetch(route: (url: string) => unknown) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
      return Response.json(route(url));
    }),
  );
  return calls;
}

describe("대화 시트에서 「오토야 내일 3시 치과 넣어」", () => {
  it("입력칸 → 시트 열림 → 말 명령 규칙(POST /api/commands, via input·wake) → 결과 줄에 「되돌리기」 → 누르면 undo API", async () => {
    const target = new EventTarget();
    const opened: ChatSheetOpen[] = [];
    target.addEventListener("otto:chat-sheet", (e) => opened.push((e as CustomEvent<ChatSheetOpen>).detail));
    sendAsk("오토야 내일 3시 치과 넣어", parseHash("#/heard").route, target);
    expect(opened[0]!.text).toBe("오토야 내일 3시 치과 넣어");

    const calls = fakeFetch((url) =>
      url === "/api/commands"
        ? { status: "done", notice: RUN.notice, run: RUN, told: true }
        : { status: "undone", notice: "되돌렸어요 — 내일 15:00 치과", run: { ...RUN, status: "undone" } },
    );
    const outcome = await routeWake(opened[0]!.text!);
    expect(outcome?.status).toBe("done");
    expect(calls[0]).toEqual({ url: "/api/commands", method: "POST", body: { text: "오토야 내일 3시 치과 넣어", via: "input", wake: true } });

    const v = { kind: "command" as const, text: opened[0]!.text!, context: opened[0]!.context, outcome };
    const html = renderToStaticMarkup(<CommandResult v={v} acts={{ onUndo: () => {} }} onChat={() => {}} />);
    expect(html).toContain('data-block="command-result"');
    expect(html).toContain("오토야 내일 3시 치과 넣어");
    expect(html).toContain("일정 넣음");
    expect(html).toContain('data-undo="12"');
    expect(html).toContain(">되돌리기<");
    expect(html).toContain("대화로 이어 가기");

    let after: CommandOutcome | null = outcome;
    const act = commandActions(commandsApi, { onRun: (run, notice) => (after = { ...after!, status: run.status, notice, run }), onError: (e) => { throw e; } });
    await act.undo(12);
    expect(calls[1]).toEqual({ url: "/api/commands/12/undo", method: "POST", body: {} });
    const undone = renderToStaticMarkup(<CommandResult v={{ ...v, outcome: after }} acts={{ onUndo: () => {} }} onChat={() => {}} />);
    expect(undone).not.toContain('data-undo="12"');
    expect(undone).toContain("되돌림");
  });

  it("처리 중이면 OTTO 점 생각 중 줄(점 세 개 없음), 확인 카드로 간 것은 되돌리기 없이 OTTO 한 마디", () => {
    const ctx = { tab: "today" as const, screen: "today" };
    const wait = renderToStaticMarkup(<CommandResult v={{ kind: "command", text: "오토야 메일 보내", context: ctx, outcome: null }} onChat={() => {}} />);
    expect(wait).toContain('data-state="thinking"');
    expect(wait).not.toMatch(/…|\.\.\./);
    const asked = renderToStaticMarkup(
      <CommandResult v={{ kind: "command", text: "오토야 메일 보내", context: ctx, outcome: { status: "asked", notice: "되돌릴 수 없는 일이라 확인 카드를 올렸어요", run: { ...RUN, id: 13, status: "asked", reversible: false } } }} acts={{ onUndo: () => {} }} onChat={() => {}} />,
    );
    expect(asked).not.toContain("data-undo");
    expect(asked).toContain("확인 카드");
  });

  it("규칙으로 못 읽었거나(unknown)·명령 API 실패·「오토야」가 아니면 null — 그 글은 대화로 간다(그 턴도 wake)", async () => {
    let calls = fakeFetch(() => ({ status: "unknown", notice: "" }));
    expect(await routeWake("오토야 이번 주 회의 정리해서 보내 줘")).toBeNull();
    expect(calls).toHaveLength(1);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    expect(await routeWake("오토야 내일 3시 치과 넣어")).toBeNull();
    calls = fakeFetch(() => ({ status: "done" }));
    expect(await routeWake("내일 3시 치과 넣어")).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

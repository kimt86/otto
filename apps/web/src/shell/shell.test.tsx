// 앱 뼈대(D1-F2 — docs/design.md §4): 줄 하나로 모든 길(route-line) · 뜻 칩 미리 읽기 · 데스크 · 자리 줄 · 목차 단 · 세 단 틀 · 스크롤 접힘 · 렌즈 약속.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHash, TABS, type Route } from "../nav.ts";
import { lensList, mergeEntries, type LensDef } from "../records/lens-types.ts";
import { ContentsColumn } from "./contents-column.tsx";
import { deskState, deskUnder, dotState, IntentChips, meDotLabel, placeholderOf, Desk } from "./desk.tsx";
import { Frame, layoutOf, navKey, placeTransition, placeVtMode, REVEAL_EVENT, revealAfterNav, revealSelector, VT_ATTR, watchNav } from "./frame.tsx";
import { recordDayHash, recordItems, recordLineIds } from "../otto/find.tsx";
import { CHAT_SHEET_EVENT, onChatSheet, sendAsk, type ChatSheetOpen } from "./line-events.ts";
import { plainLead, todaysWords } from "./margin-column.tsx";
import { neighborPlace, PlaceRow, placeAlerts } from "./place-row.tsx";
import { isQuestion as sharedIsQuestion } from "@otto/shared/ask";
import { isQuestion, lineApi, lineReceipt, type LineDeps, placeIntent, previewBranches, readIntent, realDeps, routeLine, shortWhen, splitTodoWhen, undoReceipt } from "./route-line.ts";
import { StatusDotView, MeRows } from "./status-dot.tsx";
import { DeskUsage, UsageLine } from "./usage-glance.tsx";
import { orderProjects, summariesOf } from "./summaries.ts";
import { roomOf, withRoomToken, type LineController } from "./use-line.ts";
import type { TodayView } from "../today/today-api.ts";

const route = (h: string): Route => parseHash(h).route;

/** 가짜 fetch: 부른 주소·몸을 적고 정해 둔 답을 준다 */
function fakeFetch(answer: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const f = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
    const a = answer(url, init);
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", f);
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

const projects = [{ id: "p1", name: "OTTO 새 화면", archivedAt: null }];

describe("줄 하나로 모든 길(route-line) — 네 길이 맞는 API 를 부른다", () => {
  it("1. #이름 … 은 시키기: 명령 API 를 부르지 않고 프로젝트 id 로 고르기 시작", async () => {
    const calls = fakeFetch(() => ({ status: 200, body: {} }));
    const o = await routeLine("#OTTO 새 화면 데스크 그림자 줄여 줘", { intent: "ask", route: route("#/today"), projects });
    expect(o).toEqual({ kind: "dispatch", key: "p1", name: "OTTO 새 화면", body: "데스크 그림자 줄여 줘" });
    expect(calls).toEqual([]);
    // 고르기 자체는 DispatchFlow 가 POST /api/projects/:id/dispatch {dryRun}
    const c2 = fakeFetch(() => ({ status: 200, body: { project: { id: "p1", name: "x" }, options: [], confident: false } }));
    await lineApi.dispatch("p1", "데스크", { dryRun: true });
    expect(c2[0]).toMatchObject({ url: "/api/projects/p1/dispatch", method: "POST", body: { text: "데스크", dryRun: true } });
  });

  it("2. 말 명령으로 읽으면 POST /api/commands(via input) 하나로 끝, 영수증에 되돌리기", async () => {
    const calls = fakeFetch(() => ({ status: 200, body: { status: "done", notice: "내일 15:00 치과를 넣었어요", run: { id: 7, status: "done", action: "calendar_add", notice: "", reversible: true, via: "input" } } }));
    const o = await routeLine("내일 3시 치과", { intent: "ask", route: route("#/today"), projects });
    expect(calls.map((c) => c.url)).toEqual(["/api/commands"]);
    expect(calls[0]!.body).toMatchObject({ text: "내일 3시 치과", via: "input" });
    expect(o).toEqual({ kind: "receipt", what: "내일 15:00 치과를 넣었어요", undo: { kind: "command", id: 7 } });
  });

  it("3. 못 읽었고 칩이 적기면 POST /api/records/line, 할 일이면 POST /api/todos", async () => {
    const calls = fakeFetch((url) =>
      url === "/api/commands"
        ? { status: 200, body: { status: "unknown", notice: "" } }
        : url === "/api/records/line"
          ? {
              status: 201,
              // 실제 /api/records/line 응답 꼴(core records/line.ts finish) — notice 는 낡은 앱 이름이라 화면이 쓰지 않는다
              body: {
                line: { id: 41, text: "점심 김치찌개 12,000원", via: "text", receivedAt: "", status: "applied" },
                made: [
                  { app: "ledger", id: 3, text: "가계부(지출 12,000원 식비 김치찌개)" },
                  { app: "meal", id: 5, text: "식사(점심 김치찌개)" },
                ],
                notice: "가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요",
                records: [],
              },
            }
          : { status: 201, body: { todo: { id: 9, title: "우유 사기" }, created: true } },
    );
    const w = await routeLine("점심 김치찌개 12,000원", { intent: "write", route: route("#/records"), projects });
    expect(calls.map((c) => c.url)).toEqual(["/api/commands", "/api/records/line"]);
    expect(calls[1]!.body).toEqual({ text: "점심 김치찌개 12,000원", via: "text" });
    expect(w).toMatchObject({ kind: "receipt", what: "돈·먹은 것에 넣었어요", undo: { kind: "line", id: 41 } });
    expect(JSON.stringify(w)).not.toMatch(/가계부|식사|\(/);
    const t = await routeLine("우유 사기", { intent: "todo", route: route("#/today"), projects });
    expect(calls.slice(2).map((c) => c.url)).toEqual(["/api/commands", "/api/todos"]);
    expect(t).toMatchObject({ kind: "receipt", undo: { kind: "todo", id: 9 } });
  });

  it("4. 나머지는 대화: 대화 이벤트에 글·맥락·routed(대화 쪽이 명령을 다시 묻지 않게)", async () => {
    fakeFetch(() => ({ status: 200, body: { status: "unknown", notice: "" } }));
    const got: ChatSheetOpen[] = [];
    const t = new EventTarget();
    onChatSheet((d) => got.push(d), t);
    const o = await routeLine("이번 달 어디까지 왔어?", { intent: "ask", route: route("#/plan") , projects }, { ...realDeps, chat: (d) => void t.dispatchEvent(new CustomEvent(CHAT_SHEET_EVENT, { detail: d })) });
    expect(got).toEqual([{ text: "이번 달 어디까지 왔어?", context: { tab: "plan", screen: "plan", target: { kind: "plan", id: "plan" } }, routed: true }]);
    expect(o?.kind).toBe("chat");
  });

  it("명령 API 가 잠깐 실패해도 다음 길로 간다", async () => {
    fakeFetch((url) => (url === "/api/commands" ? { status: 500, body: { message: "x" } } : { status: 201, body: { line: { id: 1, text: "", via: "text", receivedAt: "", status: "applied" }, made: [], notice: "넣었어요" } }));
    expect(await routeLine("달리기 5km", { intent: "write", route: route("#/records"), projects })).toMatchObject({ kind: "receipt", undo: { kind: "line", id: 1 } });
  });

  it("읽기 답·확인 필요·실패는 영수증 꼴로", async () => {
    fakeFetch(() => ({ status: 200, body: { status: "read", notice: "", text: "오늘 일정은 셋이에요." } }));
    expect(await routeLine("오늘 일정 확인해 줘", { intent: "ask", route: route("#/today"), projects })).toEqual({ kind: "answer", text: "오늘 일정은 셋이에요." });
    fakeFetch(() => ({ status: 200, body: { status: "failed", notice: "캘린더가 끊겼어요" } }));
    expect(await routeLine("내일 3시 치과", { intent: "ask", route: route("#/today"), projects })).toEqual({ kind: "fail", text: "캘린더가 끊겼어요" });
  });

  it("물음 꼴은 명령 API 를 부르지 않고 바로 대화로 — 기록·할 일이 늘지 않는다(J5-1)", async () => {
    const calls = fakeFetch(() => ({ status: 200, body: { status: "done", notice: "운동(러닝)에 넣었어요", run: { id: 3, status: "done", action: "records.line", notice: "", reversible: true, via: "input" } } }));
    for (const [q, at] of [
      ["이번 주 러닝 몇 번 했어?", "#/today"],
      ["오늘 몇 km 뛰었지?", "#/records"],
      ["오늘 몇 km 뛰었지", "#/records"],
    ] as const) {
      const got: ChatSheetOpen[] = [];
      const intent = readIntent(q, placeIntent(route(at)));
      expect(intent, q).toBe("ask");
      const o = await routeLine(q, { intent, route: route(at), projects }, { ...realDeps, chat: (d) => void got.push(d) });
      expect(o?.kind, q).toBe("chat");
      expect(got.map((g) => g.text)).toEqual([q]);
    }
    expect(calls).toEqual([]);
  });

  it("기록 자리(기본 칩 적기)에서 물음표 없는 물음은 명령·기록 0번, 대화 1번(J5-1 다듬기)", async () => {
    const at = route("#/records");
    expect(placeIntent(at)).toBe("write");
    for (const q of ["오늘 운동 했나", "어제 5km 뛰었나", "점심값 12,000원 맞나요", "오늘 러닝 30분 했니"]) {
      const n = { command: 0, recordLine: 0, todo: 0, chat: 0 };
      const deps: LineDeps = {
        command: async () => (n.command++, { status: "unknown", notice: "" } as never),
        recordLine: async () => (n.recordLine++, { ok: false, line: null, notice: "" }),
        todo: async () => (n.todo++, { todo: { id: 1, title: "" }, created: true }),
        chat: () => void n.chat++,
      };
      const intent = readIntent(q, placeIntent(at));
      expect(intent, q).toBe("ask");
      const o = await routeLine(q, { intent, route: at, projects }, deps);
      expect(o?.kind, q).toBe("chat");
      expect(n, q).toEqual({ command: 0, recordLine: 0, todo: 0, chat: 1 });
    }
  });

  it("물음 꼴에 사람이 「적기」를 직접 고르면 force 로 넣고, core 가 물음으로 돌려보내면 대화로(J5-1 다듬기)", async () => {
    const calls = fakeFetch(() => ({ status: 201, body: { line: { id: 8, text: "", via: "text", receivedAt: "", status: "applied" }, made: [{ app: "workout", id: 1, text: "" }], notice: "x" } }));
    const o = await routeLine("어제 5km 뛰었나", { intent: "write", route: route("#/records"), projects });
    expect(calls.map((c) => c.url)).toEqual(["/api/records/line"]);
    expect(calls[0]!.body).toEqual({ text: "어제 5km 뛰었나", via: "text", force: true });
    expect(o).toMatchObject({ kind: "receipt", undo: { kind: "line", id: 8 } });
    // 화면 규칙이 놓친 물음을 core 가 422 question 으로 돌려보내면 — 아무것도 안 만들었고 대화로
    fakeFetch((url) => (url === "/api/commands" ? { status: 200, body: { status: "unknown", notice: "" } } : { status: 422, body: { error: "question", line: null, notice: "묻는 말은 기록으로 넣지 않아요" } }));
    const got: ChatSheetOpen[] = [];
    const q = await routeLine("달리기 5km 했던가", { intent: "write", route: route("#/records"), projects }, { ...realDeps, chat: (d) => void got.push(d) });
    expect(q?.kind).toBe("chat");
    expect(got.map((g) => g.text)).toEqual(["달리기 5km 했던가"]);
  });

  it("화면 isQuestion 은 core 와 같은 함수(@otto/shared/ask) 위에 화면 덧붙임만 더한다", () => {
    for (const s of ["이번 주 러닝 몇 번 했어?", "오늘 몇 km 뛰었지", "오늘 운동 했나", "어제 5km 뛰었나", "점심값 12,000원 맞나요", "점심 김치찌개 12,000원", "내일 3시 치과 예약 전화하기", "5km 32분 뛰었어", ""]) {
      expect(isQuestion(s), s).toBe(sharedIsQuestion(s));
    }
    expect(isQuestion("오늘 일정 알려 줘")).toBe(true);
    expect(sharedIsQuestion("오늘 일정 알려 줘")).toBe(false);
  });

  it("쓰기는 그대로: 「점심 김치찌개 12,000원」은 돈·먹은 것, 「내일 3시 치과 예약 전화하기」는 할 일 + 되돌리기(J5-1)", async () => {
    const calls = fakeFetch((url) =>
      url === "/api/commands"
        ? { status: 200, body: { status: "unknown", notice: "" } }
        : url === "/api/records/line"
          ? { status: 201, body: { line: { id: 50, text: "", via: "text", receivedAt: "", status: "applied" }, made: [{ app: "ledger", id: 1, text: "" }, { app: "meal", id: 2, text: "" }], notice: "x" } }
          : { status: 201, body: { todo: { id: 12, title: "치과 예약 전화하기" }, created: true } },
    );
    expect(isQuestion("점심 김치찌개 12,000원")).toBe(false);
    expect(isQuestion("내일 3시 치과 예약 전화하기")).toBe(false);
    const meal = "점심 김치찌개 12,000원";
    const w = await routeLine(meal, { intent: readIntent(meal, placeIntent(route("#/today"))), route: route("#/today"), projects });
    expect(w).toMatchObject({ kind: "receipt", what: "돈·먹은 것에 넣었어요", undo: { kind: "line", id: 50 } });
    const todo = "내일 3시 치과 예약 전화하기";
    const intent = readIntent(todo, placeIntent(route("#/today")));
    expect(intent).toBe("todo");
    const t = await routeLine(todo, { intent, route: route("#/today"), projects, today: "2026-12-09" });
    expect(t).toMatchObject({ kind: "receipt", what: "치과 예약 전화하기", where: "내일 15:00", undo: { kind: "todo", id: 12 } });
    expect(calls.map((c) => c.url)).toEqual(["/api/commands", "/api/records/line", "/api/commands", "/api/todos"]);
    expect(calls[3]!.body).toEqual({ title: "치과 예약 전화하기", dueDate: "2026-12-10", dueTime: "15:00" });
  });

  it("영수증 되돌리기: 명령·기록 줄·할 일이 각자의 되돌리기 API", async () => {
    const calls = fakeFetch((url) => ({ status: 200, body: url.includes("commands") ? { status: "undone", notice: "치과를 지웠어요" } : url.includes("records") ? { line: {}, deleted: 2, notice: "두 줄을 지웠어요" } : { ok: true } }));
    expect(await undoReceipt({ kind: "command", id: 7 })).toBe("치과를 지웠어요");
    expect(await undoReceipt({ kind: "line", id: 41 })).toBe("되돌렸어요 · 2개 지움");
    expect(await undoReceipt({ kind: "todo", id: 9 })).toBe("할 일을 지웠어요");
    expect(await undoReceipt({ kind: "photo", id: 4 })).toBe("사진을 뺐어요");
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/commands/7/undo", "POST /api/records/line/41/undo", "DELETE /api/todos/9", "DELETE /api/photos/4"]);
  });

  it("명령 길이 기록 한 줄을 넣어도(실제 /api/commands 응답 꼴) 영수증은 「돈·먹은 것에 넣었어요」", async () => {
    const notice = "가계부(지출 5,000원 식비 라면) · 식사(저녁 라면)에 넣었어요";
    fakeFetch(() => ({ status: 200, body: { status: "done", notice, run: { id: 6, action: "records.line", notice, reversible: true, status: "done", via: "input" }, told: true } }));
    const o = await routeLine("저녁 라면 5000원", { intent: "write", route: route("#/records"), projects });
    expect(o).toEqual({ kind: "receipt", what: "돈·먹은 것에 넣었어요", open: "#/records", undo: { kind: "command", id: 6 } });
  });

  it("기록 영수증은 갈래(app)만 뽑아 삶의 결 이름으로 짓는다 — 낡은 앱 이름·괄호 내용 없음", () => {
    const line = { id: 2, text: "", via: "text", receivedAt: "", status: "applied" } as never;
    expect(lineReceipt({ ok: true, line, made: [{ app: "meal", id: 1, text: "식사(점심)" }, { app: "ledger", id: 2, text: "가계부(지출)" }], notice: "x" })).toMatchObject({ what: "돈·먹은 것에 넣었어요" });
    expect(lineReceipt({ ok: true, line, made: [{ app: "workout", id: 1, text: "운동(달리기)" }, { app: "workout", id: 2, text: "운동" }], notice: "x" })).toMatchObject({ what: "몸에 넣었어요" });
    expect(lineReceipt({ ok: true, line, made: [{ app: "my-plants", id: 1, text: "식물(물)" }], notice: "x" })).toMatchObject({ what: "기록에 넣었어요" });
    expect(lineReceipt({ ok: false, line: null, notice: "어디에 넣을지 못 알아들었어요 — 기록 앱에서 직접 넣어 주세요" })).toEqual({ kind: "fail", text: "어디에 넣을지 못 알아들었어요" });
  });

  it("빈 글은 아무것도 부르지 않는다", async () => {
    const calls = fakeFetch(() => ({ status: 200, body: {} }));
    expect(await routeLine("   ", { intent: "ask", route: route("#/today"), projects })).toBeNull();
    expect(calls).toEqual([]);
  });

  it("화면 안 단추의 바로 보내기(sendAsk): #이름 은 시키기 이벤트, 그 밖은 대화 이벤트", () => {
    const t = new EventTarget();
    expect(sendAsk("#otto 고쳐 줘", route("#/today"), t)).toMatchObject({ dispatch: true });
    expect(sendAsk("안녕", route("#/heard"), t)).toEqual({ text: "안녕", context: { tab: "heard", screen: "heard" } });
  });
});

describe("뜻 칩 — 자리 기본값과 미리 읽기", () => {
  it("기본 칩: 기록 = 적기, 작업실 프로젝트 방 = 시키기, 그 밖 = 묻기", () => {
    expect(placeIntent(route("#/records"))).toBe("write");
    expect(placeIntent(route("#/workshop/projects/p1"))).toBe("order");
    expect(placeIntent(route("#/workshop/projects"))).toBe("ask");
    expect(placeIntent(route("#/today"))).toBe("ask");
  });
  it("미리 읽기: # → 시키기 · 물음 → 묻기 · 금액·끼니·운동 → 적기 · 할 일 꼴 → 할 일", () => {
    expect(readIntent("#otto 고쳐", "ask")).toBe("order");
    expect(readIntent("이번 달 식비 얼마야?", "write")).toBe("ask");
    expect(readIntent("점심 김치찌개 12,000원", "ask")).toBe("write");
    expect(readIntent("5km 32분 달렸어", "ask")).toBe("write");
    expect(readIntent("내일 보험 서류 제출하기", "ask")).toBe("todo");
    expect(readIntent("우유 사기", "ask")).toBe("todo");
    expect(readIntent("밀린 것 정리해 줘", "ask")).toBe("ask");
    expect(readIntent("테스트 돌려 줘", "order")).toBe("order");
    expect(readIntent("", "write")).toBe("write");
  });
  it("날짜·시각 낱말 + 명사형/「-기」 끝 + 물음 아님 → 할 일(J1-5) — 「…할 일로 넣어줘」 없이 한 번에", () => {
    // 할 일
    expect(readIntent("내일 오전 10시 세탁소 들르기", "ask")).toBe("todo");
    expect(readIntent("모레 3시 치과", "ask")).toBe("todo");
    expect(readIntent("금요일 보고서 제출", "ask")).toBe("todo");
    expect(readIntent("12월 20일 카드값 내기", "ask")).toBe("todo");
    expect(readIntent("15일 관리비 이체", "ask")).toBe("todo");
    expect(readIntent("내일 저녁 7시 동창 모임", "ask")).toBe("todo");
    expect(readIntent("내일 점심 약속", "write")).toBe("todo");
    expect(readIntent("오늘 오후 2시 은행 들르기", "ask")).toBe("todo");
    // 할 일 아님
    expect(readIntent("이번 달 식비 얼마야?", "ask")).toBe("ask");
    expect(readIntent("내일 회의 몇 시야", "ask")).toBe("ask");
    expect(readIntent("내일 3시 회의 있어?", "ask")).toBe("ask");
    expect(readIntent("점심 김치찌개 12,000원", "write")).toBe("write");
    expect(readIntent("오늘 점심 김치찌개", "write")).toBe("write");
    expect(readIntent("오늘 5km 달렸어", "ask")).toBe("write");
    expect(readIntent("내일 비 온대", "ask")).toBe("ask");
    expect(readIntent("어제 3시에 회의 했음", "ask")).toBe("ask");
    expect(readIntent("오늘 회의 길었어", "write")).toBe("write");
  });
  it("묻기 유지(J1-5 다듬기): 물음표 없는 짧은 조회·혼잣말은 할 일이 아니다", () => {
    for (const t of ["오늘 날씨", "내일 날씨", "오늘 일정", "내일 계획", "오늘 매출", "오늘 한 일", "오늘 기분 별로", "오늘 너무 피곤", "내일 일요일", "오늘 회의", "이번 주 할 일", "3일 동안 여행"])
      expect([t, readIntent(t, "ask")]).toEqual([t, "ask"]);
    expect(readIntent("이번 달 식비 얼마야?", "ask")).toBe("ask");
    // 기록 자리는 적기 그대로
    expect(readIntent("점심 김치찌개 12,000원", "write")).toBe("write");
    expect(readIntent("오늘 기분 별로", "write")).toBe("write");
    // 할 일은 그대로
    expect(readIntent("내일 오전 10시 세탁소 들르기", "ask")).toBe("todo");
    expect(readIntent("오늘 우체국 가기", "ask")).toBe("todo");
    expect(readIntent("3일 뒤 병원 예약", "ask")).toBe("todo");
    // 오늘 + 시각 + 과거 말끝 없음 → 끼니 낱말보다 할 일 먼저
    expect(readIntent("오늘 저녁 7시 하람이랑 저녁", "ask")).toBe("todo");
    expect(readIntent("오늘 저녁 7시 하람이랑 저녁", "write")).toBe("todo");
    expect(readIntent("오늘 점심 김치찌개", "write")).toBe("write");
  });
  it("할 일 날짜·시각 떼기: 제목에서 빼고 마감으로(오늘 2026-12-09 수)", () => {
    const today = "2026-12-09";
    expect(splitTodoWhen("내일 오전 10시 세탁소 들르기", today)).toEqual({ title: "세탁소 들르기", dueDate: "2026-12-10", dueTime: "10:00", when: "내일 10:00" });
    expect(splitTodoWhen("모레 3시 치과", today)).toEqual({ title: "치과", dueDate: "2026-12-11", dueTime: "15:00", when: "모레 15:00" });
    expect(splitTodoWhen("금요일까지 보고서 제출", today)).toEqual({ title: "보고서 제출", dueDate: "2026-12-11", dueTime: null, when: "금요일" });
    expect(splitTodoWhen("다음 주 월요일 오후 2시 반 미용실", today)).toEqual({ title: "미용실", dueDate: "2026-12-14", dueTime: "14:30", when: "다음 주 월요일 14:30" });
    expect(splitTodoWhen("1월 3일 카드값 내기", today)).toEqual({ title: "카드값 내기", dueDate: "2027-01-03", dueTime: null, when: "1월 3일" });
    expect(splitTodoWhen("5일 관리비 이체", today)).toEqual({ title: "관리비 이체", dueDate: "2027-01-05", dueTime: null, when: "1월 5일" });
    expect(splitTodoWhen("저녁 8시 약 먹기", today)).toEqual({ title: "약 먹기", dueDate: "2026-12-09", dueTime: "20:00", when: "오늘 20:00" });
    expect(splitTodoWhen("우유 사기", today)).toEqual({ title: "우유 사기", dueDate: null, dueTime: null, when: "" });
    expect(splitTodoWhen("할 일: 내일 18:30 택배 받기", today)).toEqual({ title: "택배 받기", dueDate: "2026-12-10", dueTime: "18:30", when: "내일 18:30" });
    // 기간·차례 「N일 동안·째·간·전」은 날짜가 아니다, 「N일 뒤·후」는 오늘부터
    expect(splitTodoWhen("3일 동안 여행", today)).toEqual({ title: "3일 동안 여행", dueDate: null, dueTime: null, when: "" });
    expect(splitTodoWhen("3일째 운동", today).dueDate).toBeNull();
    expect(splitTodoWhen("3일 뒤 병원 예약", today)).toEqual({ title: "병원 예약", dueDate: "2026-12-12", dueTime: null, when: "3일 뒤" });
    expect(splitTodoWhen("15일 전에 관리비 이체", today)).toMatchObject({ title: "관리비 이체", dueDate: "2026-12-15" });
    // 날짜 낱말 없이 시각만 — 지났으면 내일, 아직이면 오늘. 「오늘」이라고 말하면 그대로
    expect(splitTodoWhen("10시 세탁소", today, "13:10")).toEqual({ title: "세탁소", dueDate: "2026-12-10", dueTime: "10:00", when: "내일 10:00" });
    expect(splitTodoWhen("3시 회의", today, "13:10")).toMatchObject({ dueDate: "2026-12-09", when: "오늘 15:00" });
    expect(splitTodoWhen("오늘 10시 세탁소", today, "13:10")).toMatchObject({ dueDate: "2026-12-09", when: "오늘 10:00" });
    // 다 떼면 제목이 없으니 글 그대로
    expect(splitTodoWhen("내일 3시", today).title).toBe("내일 3시");
  });
  it("할 일로 보내면 POST /api/todos 에 제목·dueDate·dueTime, 영수증은 「세탁소 들르기 · 내일 10:00 — 되돌리기」", async () => {
    const calls = fakeFetch((url) => (url === "/api/commands" ? { status: 200, body: { status: "unknown", notice: "" } } : { status: 201, body: { todo: { id: 12, title: "세탁소 들르기" }, created: true } }));
    const o = await routeLine("내일 오전 10시 세탁소 들르기", { intent: "todo", route: route("#/today"), projects, today: "2026-12-09" });
    expect(calls.map((c) => c.url)).toEqual(["/api/commands", "/api/todos"]);
    expect(calls[1]!.body).toEqual({ title: "세탁소 들르기", dueDate: "2026-12-10", dueTime: "10:00" });
    expect(o).toEqual({ kind: "receipt", what: "세탁소 들르기", where: "내일 10:00", undo: { kind: "todo", id: 12 }, open: "#/today" });
    const u = await routeLine("우유 사기", { intent: "todo", route: route("#/today"), projects, today: "2026-12-09" });
    expect(calls[3]!.body).toEqual({ title: "우유 사기" });
    expect(u).toMatchObject({ what: "세탁소 들르기", where: "할 일" });
  });
  it("영수증 언제 낱말: 「다음 주 월요일 15:30」 → 「다음 주 월 15:30」, 요일만은 그대로", () => {
    expect(shortWhen("다음 주 월요일 15:30")).toBe("다음 주 월 15:30");
    expect(shortWhen("금요일")).toBe("금요일");
    expect(shortWhen("내일 10:00")).toBe("내일 10:00");
  });
  it("기록 자리 갈래 미리보기: 「점심 김치찌개 12,000원」 → 먹은 것 · 점심 김치찌개 / 돈 · 식비 12,000", () => {
    expect(previewBranches("점심 김치찌개 12,000원")).toEqual([
      { grain: "food", label: "먹은 것", text: "점심 김치찌개" },
      { grain: "money", label: "돈", text: "식비 12,000" },
    ]);
    expect(previewBranches("택시 3만원")).toEqual([{ grain: "money", label: "돈", text: "30,000" }]);
    expect(previewBranches("오늘 기분 좋음")).toEqual([]);
  });
  it("프로젝트 방에서 시키기는 #이름 을 앞에 붙인다", () => {
    const room = roomOf(route("#/workshop/projects/p1"), projects);
    expect(room?.name).toBe("OTTO 새 화면");
    expect(withRoomToken("그림자 줄여", room, "order")).toBe("#OTTO 새 화면 그림자 줄여");
    expect(withRoomToken("#다른 것 해", room, "order")).toBe("#다른 것 해");
    expect(withRoomToken("요약해 줘", room, "ask")).toBe("요약해 줘");
  });
});

const fakeLine = (o: Partial<LineController> = {}): LineController => ({
  text: "",
  setText: () => {},
  intent: "ask",
  picked: false,
  pickIntent: () => {},
  focused: false,
  setFocused: () => {},
  busy: false,
  receipt: null,
  clearReceipt: () => {},
  fail: () => {},
  undo: () => {},
  dispatch: null,
  cancelDispatch: () => {},
  dispatchNow: () => {},
  pickOption: () => {},
  pickSimilar: () => {},
  closeDispatch: () => {},
  send: async () => {},
  attach: async () => {},
  inputRef: { current: null },
  room: null,
  token: null,
  dropToken: () => {},
  ...o,
});
const none = { home: null, momo: null, ccWorking: 0, ccWaiting: 0, ccError: false, g2Off: false, nanalog: 0, settingsDot: false };
const hashOf = (t: string) => `#/${t}`;

describe("데스크(§4.2)", () => {
  it("상태: 듣는 중 > 셈 > 쓰는 중 > 영수증 > 쉼", () => {
    const base = { listening: false, dispatch: null, focused: false, text: "", receipt: null };
    expect(deskState(base)).toBe("idle");
    expect(deskState({ ...base, receipt: { key: 1, what: "x" } })).toBe("receipt");
    expect(deskState({ ...base, focused: true, receipt: { key: 1, what: "x" } })).toBe("writing");
    expect(deskState({ ...base, listening: true, focused: true })).toBe("listening");
  });
  it("OTTO 점의 쓰는 중 세로선은 글자가 있을 때만(빈 줄 초점이면 커서가 둘로 보이지 않게)", () => {
    expect(dotState("writing", false, null, "")).toBe("idle");
    expect(dotState("writing", false, null, "점")).toBe("typing");
    expect(dotState("idle", false, null, "")).toBe("idle");
    const lineOf = (h: string) => (h.match(/class="d-otto[^"]*" data-state="(\w+)"/)?.[1] ?? "") + (h.includes("d-otto__line") ? "+line" : "");
    // 빈 채 초점 → 세로선 없음
    expect(lineOf(renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "" })} tab="today" onOpen={() => {}} />))).toBe("idle");
    // 한 글자 입력 → 세로선
    expect(lineOf(renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "점" })} tab="today" onOpen={() => {}} />))).toBe("typing+line");
    // 보낸 뒤(글이 비고 초점은 남음, 영수증) → 사라짐
    expect(lineOf(renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "", receipt: { key: 1, what: "넣었어요" } })} tab="today" onOpen={() => {}} />))).toBe("idle");
  });
  it("폰 OTTO 점 = 「나와 OTTO」 단추(O-46): 연결·확인할 것을 달고, 마이크 왼쪽에 말로 조작 켜기", () => {
    let opened = 0;
    const h = renderToStaticMarkup(
      <Desk line={fakeLine()} tab="today" places={<p>자리</p>} onOpen={() => {}} me={{ onOpen: () => opened++, conn: "reconnecting", alert: true }} voice={<button className="voice-toggle voice-toggle--dot">v</button>} />,
    );
    expect(h).toMatch(/<button type="button" class="shell-line__dot shell-line__me" data-conn="reconnecting" data-alert="true" aria-label="나와 OTTO 열기 — 끊김 · 다시 붙는 중, 확인할 것 있음"/);
    expect(h).toContain('aria-haspopup="dialog"');
    // 차례: OTTO 점 단추 · 입력 · 말로 조작 · 마이크
    const order = ["shell-line__me", "shell-line__input", "voice-toggle--dot", "shell-line__mic"].map((k) => h.indexOf(k));
    expect(order.every((x, i) => x > -1 && (i === 0 || x > order[i - 1]!))).toBe(true);
    expect(meDotLabel("open", false)).toBe("나와 OTTO 열기 — 이어짐");
    expect(opened).toBe(0);
    // 넓은 화면(여백 단·시트 안 줄)은 표식만
    const dock = renderToStaticMarkup(<Desk line={fakeLine()} tab="today" onOpen={() => {}} variant="dock" />);
    expect(dock).toContain('<span class="shell-line__dot">');
    expect(dock).not.toContain("shell-line__me");
    // 말로 조작 듣는 중이면 빈 줄 자리표시가 바뀐다
    expect(renderToStaticMarkup(<Desk line={fakeLine()} tab="plan" onOpen={() => {}} voiceOn />)).toContain('placeholder="말로 조작 듣는 중"');
  });
  it("자리표시는 자리마다 한 줄", () => {
    expect(TABS.map((t) => placeholderOf(t.tab, null))).toEqual(["OTTO 에게", "목표를 이야기하기", "한 줄 적기", "OTTO 에게", "#프로젝트 에 시키기", "들은 것을 묻기"]);
    // 방: 토큰이 줄 앞에 그려지면 자리표시는 그 뒤 말만, 토큰을 지우면 평소 OTTO
    expect(placeholderOf("workshop", { name: "이사 준비" }, true)).toBe("에 시키기");
    expect(placeholderOf("workshop", { name: "이사 준비" })).toBe("OTTO 에게");
  });
  it("방: 줄 맨 앞에 #이름 토큰을 실제로 그린다(누르면 지움)", () => {
    const room = { id: "p1", name: "OTTO 새 화면", archivedAt: null };
    const h = renderToStaticMarkup(<Desk line={fakeLine({ room, token: room, intent: "order" })} tab="workshop" onOpen={() => {}} />);
    expect(h).toMatch(/class="shell-line__token"[^>]*>#OTTO 새 화면</);
    expect(h).toContain('placeholder="에 시키기"');
    const off = renderToStaticMarkup(<Desk line={fakeLine({ room, token: null })} tab="workshop" onOpen={() => {}} />);
    expect(off).not.toContain("shell-line__token");
    expect(off).toContain('placeholder="OTTO 에게"');
  });
  it("쉼: OTTO 점 + 명조 자리표시 + 마이크, 아래 자리 줄 낱말 여섯(아이콘 탭 없음)", () => {
    const places = <PlaceRow current="records" alerts={placeAlerts(none)} hashOf={hashOf as never} />;
    const h = renderToStaticMarkup(<Desk line={fakeLine()} tab="records" places={places} onOpen={() => {}} />);
    expect(h).toContain('data-state="idle"');
    expect(h).toContain('class="d-otto"');
    expect(h).toContain('placeholder="한 줄 적기"');
    expect(h).toContain("shell-line__mic");
    const words = [...h.matchAll(/class="shell-place__word">([^<]+)</g)].map((m) => m[1]);
    expect(words).toEqual(["오늘", "계획", "기록", "심부름", "작업실", "들은 것"]);
    expect(h).toMatch(/class="shell-place shell-place--on" href="#\/records" aria-current="page"/);
    expect(h).not.toContain("<svg class=\"d-icon\" width=\"21\"");
  });
  it("쓰는 중: 자리 줄 자리에 뜻 칩 줄 「적기 · 할 일 · 묻기 · 시키기」, 글이 있으면 마이크가 보내기로, 기록 자리면 갈래 미리보기", () => {
    const h = renderToStaticMarkup(<Desk line={fakeLine({ focused: true, text: "점심 김치찌개 12,000원", intent: "write" })} tab="records" places={<p>자리</p>} onOpen={() => {}} />);
    expect(h).toContain('data-state="writing"');
    expect(h).not.toContain("<p>자리</p>");
    const chips = [...h.matchAll(/role="radio" aria-checked="(true|false)"[^>]*>([^<]+)</g)].map((m) => `${m[2]}${m[1] === "true" ? "*" : ""}`);
    expect(chips).toEqual(["적기*", "할 일", "묻기", "시키기"]);
    expect(h).toContain('aria-label="보내기"');
    expect(h).toContain("book-split");
    expect(h).toContain("식비 12,000");
  });
  it("영수증: 넣은 것 + 되돌리기, 실패는 「확인 필요 · 다시」", () => {
    const ok = renderToStaticMarkup(<Desk line={fakeLine({ receipt: { key: 1, what: "돈·먹은 것에 넣었어요", undo: { kind: "line", id: 1 } } })} tab="today" onOpen={() => {}} />);
    expect(ok).toContain('data-state="receipt"');
    expect(ok).toContain("돈·먹은 것에 넣었어요");
    expect(ok).toContain("되돌리기");
    const bad = renderToStaticMarkup(<Desk line={fakeLine({ receipt: { key: 2, what: "못 넣었어요", fail: true, retry: "x" } })} tab="today" onOpen={() => {}} />);
    expect(bad).toContain("확인 필요");
    expect(bad).toContain("다시");
  });
  it("영수증과 데스크는 한 장(J2-5): 영수증 칸과 OTTO 줄이 같은 장 안, 틈 없이 괘선 하나로 나뉜다", () => {
    const h = renderToStaticMarkup(<Desk line={fakeLine({ receipt: { key: 1, what: "돈·먹은 것에 넣었어요", undo: { kind: "line", id: 1 } } })} tab="records" places={<p>자리</p>} onOpen={() => {}} />);
    const sheet = h.indexOf("shell-desk__sheet");
    expect(sheet).toBeGreaterThan(-1);
    expect(h.indexOf("shell-desk__above")).toBeGreaterThan(sheet);
    expect(h.indexOf("shell-desk__card")).toBeGreaterThan(h.indexOf("돈·먹은 것에 넣었어요"));
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    // 면·모서리·그림자는 장 하나에만, 안쪽 카드·영수증은 맨면
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__sheet \{[^}]*background: var\(--paper-raised\);[^}]*border-radius: var\(--r-3\);[^}]*box-shadow: var\(--lift-desk\);[^}]*overflow: hidden/);
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__card,[^{]*\{[^}]*background: transparent;[^}]*box-shadow: none/);
    // 틈 0 · 괘선 하나
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__above \{[^}]*gap: 0;[^}]*margin-bottom: 0;[^}]*border-bottom: 1px solid var\(--rule\)/);
    expect(css).toMatch(/\.shell-desk--float \.shell-desk__above > \* \{[^}]*background: transparent;[^}]*box-shadow: none/);
    // 폰: 데스크 뒤 --paper 페이드가 화면 아래 끝(safe-area 포함)까지 — 데스크 아래로 본문 조각이 비치지 않게
    const fade = css.match(/\.shell-desk--float::before \{[^}]*\}/)?.[0] ?? "";
    expect(fade).toContain("var(--paper)");
    expect(fade).toContain("pointer-events: none");
    expect(fade).toMatch(/bottom: calc\(-1 \* \(var\(--s-2\) \+ env\(safe-area-inset-bottom\)\)\)/);
  });
  it("셈: OTTO 점 countdown + 「main 세션으로 보냅니다 · 취소」", () => {
    const plan = { project: { id: "p1", name: "otto" }, text: "x", confident: true, score: 1, via: "rule" as const, reason: "", dryRun: true, sent: null, options: [{ target: "session" as const, session: { host: "h", sessionId: "s", name: "main", state: "idle" }, newSession: null, label: "" }] };
    const h = renderToStaticMarkup(<Desk line={fakeLine({ dispatch: { phase: "countdown", plan, left: 5 } })} tab="workshop" onOpen={() => {}} />);
    expect(h).toContain('data-state="countdown"');
    expect(h).toContain('data-state="countdown"');
    expect(h).toContain("main 세션으로 보냅니다");
    expect(h).toContain("취소");
    // 고리는 줄의 OTTO 점 하나만(알림 줄에는 고리 없음)
    expect(h.match(/class="d-otto__ring"/g)?.length).toBe(1);
    expect(h).not.toContain(">지금<");
  });
  it("뜻 칩 줄에 # 프로젝트 · @ 날짜 · + 사진·파일(낱말이 보인다)", () => {
    const h = renderToStaticMarkup(<IntentChips line={fakeLine()} />);
    expect(h).toContain('aria-label="# 프로젝트"');
    expect(h).toContain('aria-label="@ 날짜"');
    expect(h).toContain('aria-label="+ 사진·파일"');
    expect(h).toMatch(/>프로젝트</);
    expect(h).toMatch(/>날짜</);
    expect(h).toContain('type="file"');
  });
});

describe("자리 줄(§4.2)", () => {
  it("알림: 작업실 = 승인을 기다리는 세션 수(caption 숫자 — 사실만, O-30), 들은 것 = 듣는 중 숨쉼, 오늘 = 승인·소식 점", () => {
    const a = placeAlerts({ ...none, ccWaiting: 2, home: { n: 5, label: "승인 기다림 5개", warn: true }, momo: { n: 1, label: "승인 대기 1건" } }, { listening: true });
    expect(a.workshop).toEqual({ kind: "count", n: 2, label: "승인 기다림 2" });
    expect(a.heard).toEqual({ kind: "breathe", label: "듣는 중" });
    expect(a.today).toEqual({ kind: "dot", label: "승인 대기 1건" });
    expect(a.plan).toBeNull();
    const h = renderToStaticMarkup(<PlaceRow current="today" alerts={a} hashOf={hashOf as never} />);
    expect(h).toContain('<span class="shell-place__count" aria-hidden="true">2</span>');
    expect(h).toContain("shell-place__alert--breathe");
  });
  it("켜진 자리에는 알림 점을 그리지 않는다 — 켜짐 점 하나만(J1-5). 낭독에는 알림이 남는다", () => {
    const a = placeAlerts({ ...none, momo: { n: 1, label: "승인 대기 1건" } }, { listening: true });
    const on = renderToStaticMarkup(<PlaceRow current="today" alerts={a} hashOf={hashOf as never} />);
    const today = on.match(/<a[^>]*aria-current="page"[^>]*>.*?<\/a>/)![0];
    expect(today).not.toContain("shell-place__alert");
    expect(today).toContain('aria-label="오늘 — 승인 대기 1건"');
    // 꺼진 자리(들은 것)는 그대로 숨쉼 점
    expect(on).toContain("shell-place__alert--breathe");
    const off = renderToStaticMarkup(<PlaceRow current="plan" alerts={a} hashOf={hashOf as never} />);
    expect(off).toMatch(/<\/svg><span class="shell-place__alert"/);
    // 자리마다 아이콘 + 낱말(O-73)
    expect(off).toContain('<span class="shell-place__word">오늘</span>');
  });
  it("좌우로 밀면 옆 자리(끝이면 없음)", () => {
    expect(neighborPlace("today", 1)).toBe("plan");
    expect(neighborPlace("today", -1)).toBeNull();
    expect(neighborPlace("heard", 1)).toBeNull();
    expect(neighborPlace("settings", 1)).toBeNull();
  });
});

describe("틀(§4.1·§4.3) — 머리 막대·아이콘 탭·레일 없음", () => {
  const contents = <ContentsColumn current="today" currentProject={null} lines={{ today: "할 일 3 · 일정 2", plan: "이번 주 2/4", records: "", errands: "확인 필요 1", workshop: "승인 기다림 1", heard: "듣는 중" }} alerts={placeAlerts(none)} projects={[{ id: "p1", name: "OTTO 새 화면", approvals: 1, quiet: false }, { id: "p2", name: "가족 사진첩", approvals: 0, quiet: true }]} hashOf={hashOf as never} onMe={() => {}} alert={false} />;
  it("폰: 지면 + 상태 점 + 데스크, 목차 단·여백 단 없음", () => {
    const h = renderToStaticMarkup(
      <Frame route={route("#/today")} layout="phone" onBack={() => {}} contents={contents} margin={<p>여백</p>} desk={<div className="shell-desk" />} status={<StatusDotView state="open" />}>
        <p>지면</p>
      </Frame>,
    );
    expect(h).toContain('data-layout="phone"');
    expect(h).toContain("shell-status");
    expect(h).not.toContain("shell-contents");
    expect(h).not.toContain("여백");
    for (const old of ["topbar", "tabbar", "rail", "snav", "askbar"]) expect(h).not.toContain(`class="${old}`);
  });
  it("넓은 화면: 목차 단 · 본문 단 · OTTO 여백 단, 떠 있는 입력 없음. 세션 화면은 여백 단 없이", () => {
    const h = renderToStaticMarkup(
      <Frame route={route("#/today")} layout="wide" onBack={() => {}} contents={contents} margin={<p>여백</p>}>
        <p>지면</p>
      </Frame>,
    );
    expect(h).toContain("data-margin");
    expect(h).toContain('<nav class="shell-contents" aria-label="목차">');
    expect(h).toContain('<aside class="shell-margin" aria-label="OTTO">');
    expect(h).not.toContain("shell-desk--float");
    expect(h).not.toContain("shell-main__status");
    const s = renderToStaticMarkup(
      <Frame route={route("#/workshop/session/mbp/a1")} layout="wide" onBack={() => {}} contents={contents} margin={<p>여백</p>} bare>
        <p>세션</p>
      </Frame>,
    );
    expect(s).not.toContain("shell-margin");
    expect(s).toContain("data-session");
  });
  it("목차 단(O-76): 워드마크 · 대화 · 내 기록 여섯 · 심부름·작업실·들은 것 + 요약 · 오늘·계획 낱말, 나와 OTTO", () => {
    const h = renderToStaticMarkup(contents);
    expect(h).toContain("d-wordmark");
    expect([...h.matchAll(/class="shell-toc[^"]*" href="([^"]+)"/g)].map((m) => m[1])).toEqual(["#/otto", "#/records", "#/pages", "#/records/money", "#/records/body", "#/records/food", "#/records/words", ...(["errands", "workshop", "heard"] as const).map((x) => hashOf(x))]);
    expect(h).toContain("승인 기다림 1");
    expect(h).toMatch(/shell-contents__link--on" href="#\/today"/);
    expect(h).not.toContain("shell-proj--mine");
    expect(h).not.toContain("shell-proj__turn");
    // 기다리는 프로젝트만(나머지는 작업실·위쪽 탭이 맡는다)
    expect(h).toContain("OTTO 새 화면");
    expect(h).not.toContain("가족 사진첩");
    expect(h).toContain("나와 OTTO");
    // 맨 아래 작은 길 「자료실」(O-34 — 숫자 없음, 아래 탭은 여섯 그대로)
    expect(h).toContain('href="#/workshop/drafts">자료실</a>');
    expect(renderToStaticMarkup(<ContentsColumn current="workshop" currentProject={null} lines={{ today: "", plan: "", records: "", errands: "", workshop: "", heard: "" }} alerts={placeAlerts(none)} projects={[]} hashOf={hashOf as never} onMe={() => {}} alert={false} libraryOn />)).toContain('shell-contents__link shell-contents__link--on" href="#/workshop/drafts" aria-current="page">자료실');
    // 켜진 자리(오늘)에는 알림 점 없이 낭독 글만, 꺼진 자리(계획)는 알림 점(J1-5)
    const alerted = renderToStaticMarkup(
      <ContentsColumn current="today" currentProject={null} lines={{ today: "", plan: "", records: "", errands: "", workshop: "", heard: "" }} alerts={placeAlerts({ ...none, momo: { n: 1, label: "승인 대기 1건" } }, { planDue: true })} projects={[]} hashOf={hashOf as never} onMe={() => {}} alert={false} />,
    );
    expect(alerted).toContain('오늘<span class="d-sr"> — 승인 대기 1건</span>');
    expect(alerted).toContain('계획<span class="shell-toc__alert" aria-label="돌아볼 때" role="img"></span>');
  });
  it("깊이 1 화면은 지면 안 「← 자리」 한 줄(세션처럼 제 머리를 그리면 없음)", () => {
    const h = renderToStaticMarkup(<Frame route={route("#/plan/review")} layout="phone" onBack={() => {}} />);
    expect(h).toContain("shell-back");
    expect(h).toContain("<span>계획</span>");
    // 기록장은 렌즈·줌도 한 지면(깊이 0)
    expect(renderToStaticMarkup(<Frame route={route("#/records/money/month/2026-12")} layout="phone" onBack={() => {}} />)).not.toContain("shell-back");
    expect(renderToStaticMarkup(<Frame route={route("#/records")} layout="phone" onBack={() => {}} />)).not.toContain("shell-back");
  });
  it("꼴 나눔: 700 아래 폰, 1100 아래 중간, 그 위 넓은", () => {
    expect([390, 699, 700, 1099, 1100, 1440].map(layoutOf)).toEqual(["phone", "phone", "mid", "mid", "wide", "wide"]);
  });
  it("자리 줄은 스크롤로 접지 않는다(O-46): 쓰는 중·받아쓰는 중에만 그 칸이 뜻 칩 줄", () => {
    expect((["idle", "receipt", "countdown"] as const).map(deskUnder)).toEqual(["places", "places", "places"]);
    expect((["writing", "listening"] as const).map(deskUnder)).toEqual(["chips", "chips"]);
    // 틀에도 데스크에도 접힘 표시가 없다
    const h = renderToStaticMarkup(<Frame route={route("#/today")} layout="phone" onBack={() => {}} desk={<Desk line={fakeLine()} tab="today" places={<p>자리</p>} onOpen={() => {}} />} />);
    expect(h).not.toContain("data-folded");
    expect(h).toContain("<p>자리</p>");
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    expect(css).not.toContain("[data-folded]");
  });
  it("긴 영수증도 되돌리기는 화면 안(320·390): 데스크 위 칸이 minmax(0,1fr) 이고 글만 말줄임", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    const above = css.match(/\.shell-desk__above \{[^}]*\}/)?.[0] ?? "";
    expect(above).toContain("grid-template-columns: minmax(0, 1fr)");
    const rec = css.match(/\.shell-desk__above > \.d-receipt--floating \{[^}]*\}/)?.[0] ?? "";
    expect(rec).toContain("min-width: 0");
    expect(rec).toContain("max-width: 100%");
    expect(css).toMatch(/\.shell-desk__above \.d-receipt__what > \.t-ui \{[^}]*text-overflow: ellipsis/);
    // 갈래 잇는 선은 세로 1px, 갈래 이름은 꺾이지 않는다(갈래 미리보기는 기록장 book.css)
    const book = readFileSync(join(import.meta.dirname, "..", "records", "book", "book.css"), "utf8");
    expect(book).toMatch(/\.book-split__piece \+ \.book-split__piece \.book-split__dot::before \{[^}]*width: 1px/);
    expect(book).toMatch(/\.book-split__where \{[^}]*white-space: nowrap/);
    // 여백 단 OTTO 줄은 상자 없음(위 괘선만)
    expect(css).toMatch(/\.shell-desk--dock \.shell-desk__card \{[^}]*border-radius: 0;[^}]*box-shadow: none;[^}]*border-top: 1px solid var\(--rule\)/);
  });

  it("넓은 화면 CSS: 목차 단 232 · 여백 단 360(토큰 변수, 색 값 직접 쓰기 없음)", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    expect(css).toContain("--contents-w: 232px");
    expect(css).toContain("--margin-w: 360px");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/font-weight:\s*(700|800|900|bold)/);
  });
});

describe("주소가 바뀌면 덮개를 닫는다(J4-6)", () => {
  /** 가짜 창: 주소와 hashchange·popstate 를 손으로 일으킨다 */
  const fakeWindow = (hash: string) => {
    const t = new EventTarget();
    const w = { t, hash, go: (h: string, ev: "hashchange" | "popstate" = "hashchange") => ((w.hash = h), t.dispatchEvent(new Event(ev))) };
    return w;
  };

  it("주소 열쇠: 앞 #/·끝 / 를 떼고, 빈 주소는 오늘", () => {
    expect(navKey("#/records")).toBe("records");
    expect(navKey("#/records/")).toBe("records");
    expect(navKey("")).toBe("today");
    expect(navKey("#/")).toBe("today");
    expect(navKey("#/today?thread=7")).toBe("today?thread=7");
  });

  it("찾기를 연 채 주소가 #/records 로 바뀌면(알림·결과 줄) 닫는다 — 같은 주소로 다시 쓴 것은 닫지 않는다", () => {
    const w = fakeWindow("#/today");
    let find = true;
    let me = true;
    const seen: [string, string][] = [];
    const off = watchNav(w.t, () => w.hash, (from, to) => {
      seen.push([from, to]);
      find = false;
      me = false;
    });
    w.go("#/today/");
    expect(find && me).toBe(true);
    w.go("#/records");
    expect(find).toBe(false);
    expect(me).toBe(false);
    expect(seen).toEqual([["today", "records"]]);
    off();
    find = true;
    w.go("#/plan");
    expect(find).toBe(true);
  });

  it("뒤로 가기(popstate)·조각만 바뀐 주소(#/records → #/records/money)도 닫는다", () => {
    const w = fakeWindow("#/records");
    let closed = 0;
    watchNav(w.t, () => w.hash, () => closed++);
    w.go("#/records/money");
    w.go("#/today", "popstate");
    // 같은 바뀜에 hashchange 가 뒤따라 와도 한 번만
    w.t.dispatchEvent(new Event("hashchange"));
    expect(closed).toBe(2);
  });

  it("찾기 결과의 기록 줄: 기록장 그 날의 주소로 가고, 기록장 줄 id 후보로 그 줄을 찾는다", () => {
    const today = "2026-12-09";
    expect(recordDayHash("2026-12-03", today)).toBe("#/records/all/day/2026-12-03");
    expect(recordDayHash(today, today)).toBe("#/records");
    expect(recordDayHash("", today)).toBe("#/records");
    const [it1] = recordItems([{ app: "ledger", label: "가계부", titleField: "memo", dateField: "date" }], {
      ledger: [{ id: 7, sourceLineId: null, extId: null, createdAt: "2026-12-03T03:00:00.000Z", updatedAt: "2026-12-03T03:00:00.000Z", memo: "동네 빵집 식빵", amount: 4500, date: "2026-12-03" } as never],
    }, today);
    expect(it1!.href).toBe("#/records/all/day/2026-12-03");
    expect(parseHash(it1!.href!).route).toMatchObject({ view: "tab", tab: "records", path: ["all", "day", "2026-12-03"] });
    expect(recordLineIds(it1!.id)).toEqual(["ledger:7", "money:7", "ledger-7"]);
    expect(recordLineIds("r:diary/3")).toEqual(["diary:3", "words:3", "diary-3"]);
    expect(recordLineIds("p:1")).toEqual([]);
    expect(revealSelector(["ledger:7", 'x"y'])).toBe('[data-entry="ledger:7"],[data-entry="x\\"y"]');
  });

  it("줄 보이기 요청은 창 사건으로 간다(빈 목록은 보내지 않는다)", () => {
    const t = new EventTarget();
    vi.stubGlobal("window", t);
    const got: unknown[] = [];
    t.addEventListener(REVEAL_EVENT, (e) => got.push((e as CustomEvent).detail));
    revealAfterNav([]);
    revealAfterNav(["ledger:7"]);
    expect(got).toEqual([["ledger:7"]]);
  });

  it("인주 물 CSS: data-entry 줄에만, 옆으로 넓힌 바탕은 box-shadow(괘선은 그대로)", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    expect(css).toContain("[data-entry][data-reveal]");
    expect(css).toMatch(/@keyframes shell-reveal[\s\S]*box-shadow/);
  });
});

describe("상태 점 · 「나와 OTTO」", () => {
  it("줄 = 이름 + 오른쪽 지금 값(연결은 낱말)", () => {
    const usage = { percent: 46, stage: "ok" as never, title: "", time: "14:05 기준", windows: [{ label: "5시간", text: "46%", stage: "ok" as never, percent: 46, resetAt: "오후 4:20", short: "16:20" }] };
    const h = renderToStaticMarkup(<MeRows conn="reconnecting" usage={usage} accounts={null} accountValue={null} keyLabel={null} newBuild googleReconnect={false} open="usage" onToggle={() => {}} onSearch={() => {}} onSettings={() => {}} onUpdate={() => {}} />);
    for (const w of ["새 버전이 있어요", "찾기", "연결", "끊김 · 다시 붙는 중", "사용량", "5시간 46%", "오후 4:20 초기화", "설정", "자료실"]) expect(h).toContain(w);
    expect(h).not.toContain("Claude 계정");
    // 대화는 하나(O-69) — 「지난 대화」 줄 없음
    expect(h).not.toContain("지난 대화");
  });
});

describe("살아 있는 요약(/api/today)", () => {
  it("할 일·일정 · 이번 주 n/m · 기록 빈 곳 · 승인 기다림 · 듣는 중", () => {
    const v = {
      events: [{ ended: false }, { ended: true }, { ended: false }],
      ladder: { todos: [{}, {}, {}], levels: [{ level: "week", count: 4, reached: 2 }], candidates: 0 },
      strip: { gaps: [{ app: "diary", label: "일기" }, { app: "meal", label: "식사" }, { app: "x", label: "운동" }], review: null },
      board: { projects: [{ id: "a", name: "조용", approvals: 0, folded: true }, { id: "b", name: "내것", approvals: 1, folded: false }, { id: "c", name: "움직임", approvals: 0, folded: false }], others: null },
      g2: { state: "listening", battery: null, talksToday: 2 },
    } as unknown as TodayView;
    const s = summariesOf(v);
    expect(s.lines).toEqual({ today: "할 일 3 · 일정 2", plan: "이번 주 2/4", records: "아직 일기 · 식사 외 1", errands: "", workshop: "승인 기다림 1", heard: "듣는 중" });
    expect(s.projects.map((p) => p.name)).toEqual(["내것", "움직임", "조용"]);
    expect(s.listening).toBe(true);
    expect(orderProjects([])).toEqual([]);
  });
});

describe("OTTO 여백 단 빈 상태", () => {
  it("오늘 OTTO 가 한 말만 새 것부터 셋, 마크다운 걷어냄", () => {
    const now = Date.parse("2026-12-09T03:00:00Z");
    const m = (id: string, at: string, content: string, role: "user" | "assistant" = "assistant") => ({ id, threadId: "t", role, content, status: "complete" as const, model: null, meta: null, createdAt: at });
    const w = todaysWords([m("0", "2026-12-08T10:00:00Z", "어제"), m("1", "2026-12-08T22:31:00Z", "**좋은 아침**이에요. 일정이 셋. 넷째 문장. 다섯째."), m("2", "2026-12-09T01:00:00Z", "나", "user")], now);
    expect(w).toEqual([{ id: "1", at: "07:31", text: "좋은 아침이에요. 일정이 셋. 넷째 문장." }]);
    expect(plainLead("- [링크](http://x) 하나")).toBe("링크 하나");
  });
});

describe("기록장 렌즈 약속(records/lens-types.ts)", () => {
  const lens = (id: string, order: number, hidden = false): LensDef => ({ id, label: id, grain: `--grain-${id}`, order, load: async () => [], Line: () => null, ...(hidden ? { hidden } : {}) });
  it("glob 결과를 order 차례로, 같은 id 는 하나", () => {
    expect(lensList({ "./lenses/b/lens.tsx": { default: lens("body", 2) }, "./lenses/m/lens.tsx": { default: lens("money", 1) }, "./lenses/m2/lens.tsx": { default: lens("money", 0) } }).map((l) => l.id)).toEqual(["money", "body"]);
  });
  it("전부 렌즈는 날짜·시각 새 것 먼저, 보관함은 섞지 않는다", () => {
    const e = (id: string, date: string, time?: string) => ({ id, lens: "x", date, title: id, raw: null, ...(time ? { time } : {}) });
    const out = mergeEntries([
      { lens: lens("money", 1), entries: [e("a", "2026-12-08", "09:00"), e("b", "2026-12-09", "08:00")] },
      { lens: lens("body", 2), entries: [e("c", "2026-12-09", "19:00")] },
      { lens: lens("vault", 9, true), entries: [e("v", "2026-12-09", "23:00")] },
    ]);
    expect(out.map((x) => x.id)).toEqual(["c", "b", "a"]);
  });
});

describe("자리 바꿈 전환(J5-2) — 본문 단 한 장이 통째로, 판 색이 넘어가면 --m-turn", () => {
  /** 가짜 문서: .shell 바탕색을 bg 로 돌려주고, startViewTransition 은 콜백을 바로 부른다 */
  function fakeDoc(bg: { now: string }, vt = true) {
    const attrs = new Map<string, string>();
    let done: () => void = () => {};
    const finished = new Promise<void>((r) => (done = r));
    const doc = {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
      },
      querySelector: (s: string) => (s === ".shell" ? { bg } : null),
      ...(vt ? { startViewTransition: (f: () => void) => (f(), { finished }) } : {}),
    };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("getComputedStyle", (el: { bg: { now: string } }) => ({ backgroundColor: el.bg.now }));
    return { attrs, done: () => done() };
  }

  it("판 색이 바뀌면 turn, 같거나 모르면 없음(순수)", () => {
    expect(placeVtMode("rgb(27, 25, 21)", "rgb(246, 242, 234)")).toBe("turn");
    expect(placeVtMode("rgb(246, 242, 234)", "rgb(246, 242, 234)")).toBeNull();
    expect(placeVtMode("", "rgb(246, 242, 234)")).toBeNull();
  });

  it("저녁판(먹지) → 계획(종이): 바뀐 뒤 색을 재서 <html data-vt=turn> 을 달고, 전환이 끝나면 뗀다", async () => {
    const bg = { now: "rgb(27, 25, 21)" };
    const { attrs, done } = fakeDoc(bg);
    let changed = false;
    placeTransition(() => {
      changed = true;
      bg.now = "rgb(246, 242, 234)";
    }, "today", "plan");
    expect(changed).toBe(true);
    expect(attrs.get(VT_ATTR)).toBe("turn");
    done();
    await new Promise((r) => setTimeout(r, 0));
    expect(attrs.has(VT_ATTR)).toBe(false);
  });

  it("같은 판 색끼리(밝은 오늘 → 계획)는 turn 이 아니다 · 같은 자리면 전환 없이 바로 바꾼다", () => {
    const { attrs } = fakeDoc({ now: "rgb(246, 242, 234)" });
    placeTransition(() => {}, "today", "plan");
    expect(attrs.has(VT_ATTR)).toBe(false);
    let n = 0;
    placeTransition(() => n++, "plan", "plan");
    expect(n).toBe(1);
  });

  it("View Transitions 가 없으면 바로 바꾼다", () => {
    fakeDoc({ now: "x" }, false);
    let n = 0;
    placeTransition(() => n++, "today", "plan");
    expect(n).toBe(1);
  });

  it("CSS: 본문 단이 제 바탕을 칠하고, 두 장을 plus-lighter 로 더하며, turn 은 --m-turn 제자리 페이드, 줄인 움직임은 120ms 페이드만", () => {
    const css = readFileSync(join(import.meta.dirname, "shell.css"), "utf8");
    // 스냅샷이 글만 든 투명 판이면 바탕 칠한 줄만 네모로 떴다 — 본문 단 자체가 --paper 한 장
    expect(css).toMatch(/\.shell-main \{[^}]*background: var\(--paper\);[^}]*view-transition-name: shell-main;/);
    expect(css).toMatch(/::view-transition-old\(shell-main\) \{[^}]*shell-vt-out var\(--m-settle\)[^}]*mix-blend-mode: plus-lighter/);
    expect(css).toMatch(/::view-transition-new\(shell-main\) \{[^}]*shell-vt-in var\(--m-settle\)[^}]*mix-blend-mode: plus-lighter/);
    // 판 색이 넘어갈 때: 뿌리·데스크도 같은 --m-turn, 본문 단은 어긋남 없이 페이드
    expect(css).toMatch(/:root\[data-vt="turn"\]::view-transition-group\(\*\),[^{]*::view-transition-new\(shell-desk\) \{[^}]*animation-duration: var\(--m-turn-d\);[^}]*animation-timing-function: var\(--m-turn-e\)/);
    expect(css).toMatch(/:root\[data-vt="turn"\]::view-transition-old\(shell-main\) \{[^}]*shell-vt-fade-out var\(--m-turn\)/);
    expect(css).toMatch(/:root\[data-vt="turn"\]::view-transition-new\(shell-main\) \{[^}]*d-fade var\(--m-turn\)/);
    expect(css).toMatch(/@keyframes shell-vt-fade-out \{\s*to \{ opacity: 0; \}/);
    // 줄인 움직임: 이름 붙은 규칙까지 모두 120ms 페이드(이동 없음)
    const reduce = css.slice(css.indexOf("/* 줄인 움직임: 이동 없이 120ms 페이드만"));
    for (const n of ["*", "root", "shell-main", "shell-desk"]) {
      expect(reduce).toContain(`:root[data-vt="turn"]::view-transition-old(${n})`);
      expect(reduce).toContain(`::view-transition-new(${n})`);
    }
    expect(reduce).toMatch(/::view-transition-old\(shell-desk\) \{\s*animation: shell-vt-fade-out var\(--m-quick-d\) linear both;/);
    expect(reduce).toMatch(/::view-transition-new\(shell-desk\) \{\s*animation: d-fade var\(--m-quick-d\) linear both;/);
    expect(reduce).toMatch(/::view-transition-group\(\*\),[^{]*\{\s*animation: none;/);
  });
});

describe("프로젝트 목록 순서(최근 들른 순)", () => {
  it("들른 것은 최근 들른 순, 들른 적 없는 것은 최근 움직인 순, 저장은 60개까지", async () => {
    const { orderByVisit, markVisited, readVisits } = await import("./project-visits.ts");
    const ps = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
    expect(orderByVisit(ps, { c: 200, a: 100 }, { b: 5, d: 9 }).map((p) => p.id)).toEqual(["c", "a", "d", "b"]);
    expect(orderByVisit(ps, {}).map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    for (let i = 0; i < 70; i++) markVisited(`p${i}`, i, store);
    const v = readVisits(store);
    expect(Object.keys(v)).toHaveLength(60);
    expect(v.p69).toBe(69);
    expect(v.p0).toBeUndefined();
  });
});

describe("늘 보이는 사용량(O-40)", () => {
  const m = (percent: number, stage: "ok" | "warn") => ({ percent, stage, text: "5시간 42% · 7일 61%", reset: "초기화 17:20 · 목 9:00", short: "5시간 84%", title: "사용량 5시간 42%, 17:20 초기화" });
  it("목차 단 한 줄: 작업실 사용량으로, 막대 폭 = 높은 쪽, 80% 넘으면 data-high", () => {
    const h = renderToStaticMarkup(<UsageLine m={m(61, "ok")} />);
    expect(h).toContain('href="#/workshop/usage"');
    expect(h).toContain("scaleX(0.61)");
    expect(h).toContain("17:20 초기화");
    expect(h).toContain("초기화 17:20 · 목 9:00");
    expect(h).not.toContain("data-high");
    expect(renderToStaticMarkup(<UsageLine m={m(84, "warn")} />)).toContain("data-high");
  });
  it("폰 데스크 괘선: 평소 한마디 없음, 높을 때만 「5시간 84%」", () => {
    expect(renderToStaticMarkup(<DeskUsage m={m(61, "ok")} />)).not.toContain("5시간 84%");
    expect(renderToStaticMarkup(<DeskUsage m={m(61, "ok")} />)).toContain("inset(0 39% 0 0)");
    expect(renderToStaticMarkup(<DeskUsage m={m(84, "warn")} />)).toContain("5시간 84%");
  });
  it("폰 데스크 괘선: 평소엔 보기만(누름 칸 없음), 높을 때만 한마디가 작업실 사용량 링크(O-49)", () => {
    expect(renderToStaticMarkup(<DeskUsage m={m(61, "ok")} />)).not.toContain("href=");
    expect(renderToStaticMarkup(<DeskUsage m={m(84, "warn")} />)).toContain('href="#/workshop/usage"');
  });
});

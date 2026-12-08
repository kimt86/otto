// 기록 첫 화면 한 줄 입력(line-input.tsx — U28 갈라 넣기의 화면): 가짜 API 로 보내기 → 넣은 곳 알림 + 되돌리기 → undo API.
// apps/web 시험에는 DOM 이 없다 — 단추 일은 LineStore 를 바로 부르고, 알림은 상태로 그린다(NOTES 함정).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "../api.ts";
import { headlineOf, LineInput, LineNotice, LineStore, type LineState } from "./line-input.tsx";
import { installFakeApi } from "./test-fake-api.ts";

afterEach(() => vi.unstubAllGlobals());

const labels: Record<string, string> = { ledger: "가계부", meal: "식사" };
const labelOf = (app: string) => labels[app];
const notice = (s: LineState) => renderToStaticMarkup(<LineNotice state={s} onUndo={() => {}} onClose={() => {}} />);

describe("한 줄 입력 → 넣은 곳 알림 → 되돌리기", () => {
  it("「점심 김치찌개 12,000원」 을 보내면 POST /api/records/line, 「가계부·식사에 넣었어요」 + 되돌리기 단추, 누르면 undo API", async () => {
    const api = installFakeApi();
    const store = new LineStore();
    const s = await store.send("점심 김치찌개 12,000원", labelOf);
    expect(api.calls).toEqual([{ method: "POST", path: "/api/records/line", body: { text: "점심 김치찌개 12,000원", via: "text" } }]);
    expect(s).toMatchObject({ phase: "done", lineId: 7, headline: "가계부·식사에 넣었어요" });
    const h = notice(s);
    expect(h).toContain("가계부·식사에 넣었어요");
    expect(h).toMatch(/<button[^>]*>(?:<[^>]+>)*되돌리기/);
    // 만든 기록 줄은 그 앱 화면으로
    expect(h).toContain('<a href="#/records/ledger">가계부(지출 12,000원 식비 김치찌개)</a>');
    expect(h).toContain('<a href="#/records/meal">식사(점심 김치찌개)</a>');
    // 입력칸이 이 상태를 그대로 보인다
    expect(renderToStaticMarkup(<LineInput store={store} labelOf={labelOf} />)).toContain("가계부·식사에 넣었어요");

    const u = await store.undo();
    expect(api.calls[1]).toEqual({ method: "POST", path: "/api/records/line/7/undo", body: null });
    expect(u).toEqual({ phase: "undone", notice: "되돌렸어요 — 기록 2개를 지웠어요" });
    expect(notice(u)).toContain("되돌렸어요 — 기록 2개를 지웠어요");
    expect(notice(u)).not.toContain("되돌리기");
    // 이미 되돌린 줄은 다시 부르지 않는다
    await store.undo();
    expect(api.calls).toHaveLength(2);
  });

  it("못 알아들으면(422) 알림만 — 되돌리기 단추 없음, 글은 고쳐 다시 보낼 수 있게", async () => {
    installFakeApi({
      lineAnswer: (text) =>
        new Response(JSON.stringify({ error: "unparsed", line: { id: 8, text, via: "text", receivedAt: "", status: "failed" }, notice: "어디에 넣을지 못 알아들었어요 — 기록 앱에서 직접 넣어 주세요" }), { status: 422 }),
    });
    const store = new LineStore();
    const s = await store.send("음 그냥", labelOf);
    expect(s).toEqual({ phase: "unparsed", text: "음 그냥", notice: "어디에 넣을지 못 알아들었어요 — 기록 앱에서 직접 넣어 주세요" });
    const h = notice(s);
    expect(h).toContain("nll-note--bad");
    expect(h).not.toContain("되돌리기");
  });

  it("빈 글은 보내지 않는다, 서버 오류는 오류 알림, 로그인 만료는 던진다(틀이 받는다)", async () => {
    const api = installFakeApi({ lineAnswer: () => new Response(JSON.stringify({ message: "꺼짐" }), { status: 500 }) });
    const store = new LineStore();
    expect(await store.send("   ")).toEqual({ phase: "idle" });
    expect(api.calls).toHaveLength(0);
    expect(await store.send("가짜 줄")).toEqual({ phase: "error", text: "가짜 줄", error: "꺼짐 (500)" });
    installFakeApi({ lineAnswer: () => new Response("", { status: 401 }) });
    await expect(store.send("가짜 줄")).rejects.toBeInstanceOf(AuthError);
  });

  it("알림 제목: 같은 앱은 한 번, 레지스트리 이름이 없으면 한 마디의 앞 이름", () => {
    expect(headlineOf([{ app: "ledger", id: 1, text: "가계부(지출 3,000원)" }, { app: "ledger", id: 2, text: "가계부(지출 4,000원)" }], labelOf)).toBe("가계부에 넣었어요");
    expect(headlineOf([{ app: "workout", id: 1, text: "운동(러닝 5km)" }])).toBe("운동에 넣었어요");
  });
});

import { describe, expect, it } from "vitest";
import { EXTERNAL_SEALED_TOOLS, resultText } from "../agent/registry.ts";
import { KakaoClient, kakaoActions, kakaoTools } from "./tools.ts";

function fakeFetch(calls: { url: string; init?: RequestInit }[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    calls.push({ url, ...(init ? { init } : {}) });
    if (url.includes("/chats?")) return Response.json({ chats: [{ name: "테니스", members: 5, time: "오후 1:00", preview: "안녕" }] });
    if (url.includes("/messages?")) return Response.json({ chat: "테니스", messages: [{ kind: "date", text: "2026년 12월 20일" }, { kind: "message", sender: "가", text: "안녕", time: "오후 1:00" }, { index: 7, kind: "media", mine: true, time: "오후 1:01", images: [{ n: 0, label: "사진 1/1" }] }] });
    if (url.includes("/media/")) return new Response(new Uint8Array([255, 216, 255]), { headers: { "content-type": "image/jpeg", "x-media-key": "a".repeat(40) } });
    if (init?.method === "POST") return Response.json({ ok: true, chat: "테니스" });
    return Response.json({ error: "nope" }, { status: 404 });
  }) as typeof fetch;
}

describe("카카오톡 도구", () => {
  it("목록·읽기는 카카오톡 서버 /api 를 부르고 글로 돌려준다", async () => {
    const calls: { url: string }[] = [];
    const tools = kakaoTools(new KakaoClient({ url: "http://k", fetch: fakeFetch(calls) }));
    const list = tools.find((t) => t.name === "kakao_list_chats")!;
    const read = tools.find((t) => t.name === "kakao_read_messages")!;
    if (list.kind === "write" || read.kind === "write") throw new Error("read tools");
    const a = await list.run({ query: "테니" }, { threadId: "t" });
    expect(a.content[0]!.text).toContain("테니스 (5명 · 오후 1:00): 안녕");
    expect(calls[0]!.url).toBe("http://k/api/chats?q=%ED%85%8C%EB%8B%88&limit=20");
    const b = await read.run({ chat: "테니스" }, { threadId: "t" });
    expect(b.content[0]!.text).toBe("# 테니스\n-- 2026년 12월 20일 --\n오후 1:00 가: 안녕\n오후 1:01 나: [사진 1/1 #7/0]");
  });

  it("보내기는 승인 카드로만 올라가고, 승인 뒤 실행이 POST 한다", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const client = new KakaoClient({ url: "http://k", fetch: fakeFetch(calls) });
    const send = kakaoTools(client).find((t) => t.name === "kakao_send_message")!;
    if (send.kind !== "write") throw new Error("write tool");
    expect(send.action).toBe("kakaotalk.send");
    const p = await send.propose({ chat: "테니스", text: "곧 가요" }, { threadId: "t" });
    expect(p.payload).toEqual({ chat: "테니스", text: "곧 가요" });
    expect(calls).toHaveLength(0);
    const r = await kakaoActions(client)[0]!.execute!(p.payload);
    expect(calls[0]!.url).toBe("http://k/api/chats/%ED%85%8C%EB%8B%88%EC%8A%A4/messages");
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({ text: "곧 가요" });
    expect(r.text).toContain("테니스");
  });

  it("사진은 그림으로 돌려주고, 답에 넣을 주소를 함께 준다", async () => {
    const calls: { url: string }[] = [];
    const view = kakaoTools(new KakaoClient({ url: "http://k", fetch: fakeFetch(calls) })).find((t) => t.name === "kakao_view_image")!;
    if (view.kind === "write") throw new Error("read tool");
    const r = await view.run({ chat: "테니스", index: 7 }, { threadId: "t" });
    expect(calls[0]!.url).toBe("http://k/api/chats/%ED%85%8C%EB%8B%88%EC%8A%A4/media/7/0");
    expect(r.content[0]).toEqual({ type: "image", data: "/9j/", mimeType: "image/jpeg" });
    expect(resultText(r)).toContain(`](/api/kakaotalk/media/${"a".repeat(40)})`);
    expect(EXTERNAL_SEALED_TOOLS.has("kakaotalk.kakao_view_image")).toBe(true);
  });

  it("서버에 닿지 않으면 도구 오류로 돌려준다", async () => {
    const client = new KakaoClient({ url: "http://k", fetch: (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch });
    const list = kakaoTools(client)[0]!;
    if (list.kind === "write") throw new Error("read tool");
    const r = await list.run({}, { threadId: "t" });
    expect(r.isError).toBe(true);
  });
});

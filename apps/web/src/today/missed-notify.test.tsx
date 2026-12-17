// 오늘 띠 「놓친 알림」(O-65 D) 그리기 — 지어낸 방·글.
import { renderToStaticMarkup } from "react-dom/server";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { beforeAll, describe, expect, it } from "vitest";
import { addBundle } from "../i18n.ts";
import { MissedNotify } from "./missed-notify.tsx";

const M = {
  total: 12,
  rooms: [
    { roomId: 1, name: "김가짜", app: "카카오톡", isGroup: false, level: "high" as const, count: 2, lines: ["내일 저녁 7시 어때?", "답 줘"] },
    { roomId: 2, name: "가짜 단톡", app: "카카오톡", isGroup: true, level: "normal" as const, count: 6, lines: ["가: 사진 올렸어요", "나: 좋네요"] },
    { roomId: 3, name: "가짜팀", app: "Gmail", isGroup: true, level: "normal" as const, count: 2, lines: ["다: 회의 자료 공유"] },
    { roomId: 4, name: "네이버 메일", app: "네이버 메일", isGroup: false, level: "normal" as const, count: 2, lines: ["가짜몰 주문 안내"] },
  ],
  more: 1,
  questions: [{ id: 5, room: "김가짜", sender: "", text: "내일 저녁 7시 어때?", at: "2030-03-04T01:00:00.000Z" }],
};

beforeAll(() => addBundle("en", en));

describe("놓친 알림", () => {
  it("앞 셋 방은 펼치고 넷째부터 한 줄, 물음마다 「확인」", () => {
    setLanguage("ko");
    const html = renderToStaticMarkup(<MissedNotify m={M} close={async () => {}} />);
    expect(html).toContain("놓친 알림 12건");
    expect((html.match(/today-missed__lines/g) ?? []).length).toBe(3);
    expect(html).toContain(" — 가짜몰 주문 안내");
    expect(html).toContain("외 1곳");
    expect(html).toContain("답 기다리는 물음");
    expect(html).toContain('data-question="5"');
    expect(html).toContain(">확인<");
  });

  it("영어", () => {
    setLanguage("en");
    const html = renderToStaticMarkup(<MissedNotify m={M} close={async () => {}} />);
    expect(html).toContain("12 missed notifications");
    expect(html).toContain("Questions waiting for you");
    setLanguage("ko");
  });

  it("방도 물음도 없으면 그리지 않는다", () => {
    expect(renderToStaticMarkup(<MissedNotify m={{ total: 0, rooms: [], more: 0, questions: [] }} />)).toBe("");
  });
});

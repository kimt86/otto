// 설정 「iPhone 알림」 줄(O-57 N5): 받은 알림 한 줄 글, 단계 다섯, 패널 그리기. 시험 자료는 가짜 값.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhoneNotifyPanel } from "./me/links.tsx";
import { notificationLine, PHONE_NOTIFY_STEPS, phoneNotifyUrl, SHARE_STEPS } from "./phone-notify-api.ts";

const N = { id: 1, app: "토스", title: "결제 완료", subtitle: "", body: "가짜상점에서 12,300원 결제했어요", receivedAt: "2026-12-15T02:32:00Z", result: null };
const noop = () => {};

describe("iPhone 알림 줄", () => {
  it("한 줄 글: 시각 · 앱 · 제목 — 본문", () => {
    expect(notificationLine(N, "Asia/Seoul")).toBe("12. 15. 11:32 · 토스 · 결제 완료 — 가짜상점에서 12,300원 결제했어요");
    expect(notificationLine({ ...N, body: "가".repeat(100) }, "Asia/Seoul")).toMatch(/…$/);
  });

  it("주소와 단계", () => {
    expect(phoneNotifyUrl()).toBe("https://otto-api.akadia.app/ingest/notify");
    expect(PHONE_NOTIFY_STEPS).toHaveLength(5);
    expect(PHONE_NOTIFY_STEPS[1]).toContain("즉시 실행");
    expect(SHARE_STEPS).toHaveLength(5);
    expect(SHARE_STEPS[4]).toContain("영상 → 글");
  });

  it("패널: 토큰 없으면 만들기·단계, 있으면 최근 받은 알림", () => {
    const off = renderToStaticMarkup(<PhoneNotifyPanel s={{ configured: false, path: "/ingest/notify", recent: [] }} reload={noop} onError={noop} />);
    expect(off).toContain("토큰 만들기");
    expect(off).toContain("즉시 실행");
    expect(off).not.toContain('data-part="recent"');
    const on = renderToStaticMarkup(<PhoneNotifyPanel s={{ configured: true, path: "/ingest/notify", recent: [N] }} reload={noop} onError={noop} />);
    expect(on).toContain('data-part="recent"');
    expect(on).toContain("가짜상점에서 12,300원");
    // 공유 단축어(O-60) 칸은 늘 보이고, 단계는 펼쳤을 때만
    expect(on).toContain('data-part="share"');
    expect(off).toContain("공유 시트에 표시");
  });
});

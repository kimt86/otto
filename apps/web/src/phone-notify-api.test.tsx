// 설정 「iPhone 알림」 줄(O-57 N5): 받은 알림 한 줄 글, 단계 다섯, 패널 그리기. 시험 자료는 가짜 값.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhoneNotifyPanel } from "./me/links.tsx";
import { countsLine, expiryWhen, notificationLine, PHONE_NOTIFY_STEPS, phoneNotifyUrl, resultLabel, roomLine, SHARE_STEPS, type NotifyReadsState } from "./phone-notify-api.ts";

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

  it("처리 결과·방 목록(O-65 N9): 종류별 수, 결과 꼬리, 방 끄기 낱말, 목소리 제안", () => {
    const reads: NotifyReadsState = {
      counts: { pay: 3, request: 1, meeting: 0, chat: 12, notice: 2, ad: 4, security: 0, expiry: 1, other: 0, pending: 0, unread: 0 },
      rooms: [
        { id: 1, app: "카카오톡", key: "가짜 단톡", name: "가짜 단톡", isGroup: true, muted: false, received: 12, accepted: 0, dropped: 0, level: "normal", voice: null, lastAt: "2030-03-04T01:00:00Z" },
        { id: 2, app: "카카오톡", key: "김가짜", name: "김가짜", isGroup: false, muted: true, received: 2, accepted: 0, dropped: 0, level: "muted", voice: { id: 9, name: "김가짜" }, lastAt: "2030-03-04T01:00:00Z" },
      ],
      recent: [{ id: 1, kind: "pay", by: "rule", candidateId: null, ledgerLine: 12 }],
    };
    expect(countsLine(reads.counts)).toBe("결제 3 · 부탁 1 · 대화 12 · 공지 2 · 광고 4 · 구독·만료 1");
    expect(resultLabel(reads.recent[0])).toBe("가계부 줄 12");
    expect(resultLabel({ id: 2, kind: "request", by: "model", candidateId: 4, ledgerLine: null })).toBe("후보함");
    expect(roomLine(reads.rooms[0]!)).toBe("가짜 단톡 · 카카오톡 · 단톡 · 받은 12");
    const html = renderToStaticMarkup(<PhoneNotifyPanel s={{ configured: true, path: "/ingest/notify", recent: [N] }} reload={noop} onError={noop} reads={reads} />);
    expect(html).toContain('data-part="reads"');
    expect(html).toContain("→ 가계부 줄 12");
    expect(html).toContain('data-part="rooms"');
    expect(html).toContain(">끄기<");
    expect(html).toContain(">켜기<");
    expect(html).toContain("들은 것의 「김가짜」와 같은 사람일 수도");
  });

  it("곧 끝나는 것(O-65 F): 남은 날·날짜·가계부, 처리함·빼기", () => {
    const x = { id: 3, title: "가짜앱 체험 종료", source: "네이버 메일", endsOn: "2030-03-07", daysLeft: 3, ledger: { memo: "가짜앱", amount: 9900 }, status: "open" as const };
    expect(expiryWhen(x)).toBe("3일 뒤 · 2030-03-07 · 가계부 가짜앱 9,900원");
    expect(expiryWhen({ ...x, endsOn: null, daysLeft: null, ledger: null })).toBe("날짜 모름");
    const html = renderToStaticMarkup(<PhoneNotifyPanel s={{ configured: true, path: "/ingest/notify", recent: [N] }} reload={noop} onError={noop} reads={null} expiries={[x]} />);
    expect(html).toContain('data-part="expiries"');
    expect(html).toContain(">처리함<");
    expect(html).toContain(">빼기<");
  });
});

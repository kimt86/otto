import { describe, expect, it } from "vitest";
import { momoMark, tabBadges, waitingCount } from "./badges.ts";

const cc = (host: string, sessionId: string) => ({ status: "pending" as const, source: "cc" as const, payload: { host, sessionId } });
const ses = (sessionId: string, state: "needs_attention" | "working" | "error" | "done" | "ended") => ({ host: "mbp", sessionId, state });

describe("한눈에 배지(나를 기다리는 것)", () => {
  it("승인 + 승인 없이 응답 필요한 세션을 더한다(팀장 작업은 10-28 없앰)", () => {
    const n = waitingCount(
      [cc("mbp", "s1"), { status: "pending", source: "agent", payload: {} }],
      [ses("s1", "needs_attention"), ses("s2", "needs_attention"), ses("s3", "working")],
    );
    // 승인 2(세션 s1 권한 + 모모 승인) + 응답 필요 s2 1 — s1 은 권한 카드로만 센다
    expect(n).toBe(3);
  });

  it("권한 카드가 있는 응답 필요 세션은 한 번만, 카드가 둘이면 둘", () => {
    expect(waitingCount([cc("mbp", "s1")], [ses("s1", "needs_attention")])).toBe(1);
    expect(waitingCount([cc("mbp", "s1"), cc("mbp", "s1")], [ses("s1", "needs_attention")])).toBe(2);
  });

  it("다른 호스트의 같은 세션 ID 는 겹치지 않는다", () => {
    expect(waitingCount([cc("other", "s1")], [ses("s1", "needs_attention")])).toBe(2);
  });

  it("목록에서 빠진 세션의 권한 요청도 센다(예전 '다른 승인')", () => {
    expect(waitingCount([cc("mbp", "gone")], [])).toBe(1);
  });

  it("결정된 승인은 세지 않고, 그 세션이 아직 응답 필요면 세션으로 센다", () => {
    expect(waitingCount([{ ...cc("mbp", "s1"), status: "approved" }], [ses("s1", "needs_attention")])).toBe(1);
  });

  it("아무것도 없으면 0", () => {
    expect(waitingCount([], [ses("s1", "working"), ses("s2", "done")])).toBe(0);
  });
});

describe("탭 점", () => {
  it("오류 세션이 있으면 Claude Code 점, 새 버전·Google 다시 연결이면 설정 점", () => {
    expect(tabBadges([], [ses("s1", "error")], { newBuild: false, googleReconnect: false })).toEqual({ now: 0, ccDot: true, settingsDot: false });
    expect(tabBadges([], [ses("s1", "done")], { newBuild: true, googleReconnect: false }).settingsDot).toBe(true);
    expect(tabBadges([], [], { newBuild: false, googleReconnect: true }).settingsDot).toBe(true);
    expect(tabBadges([], [], { newBuild: false, googleReconnect: false })).toEqual({ now: 0, ccDot: false, settingsDot: false });
  });
});

describe("모모 메뉴 표시(한눈에가 모모 안으로, 작업 #43)", () => {
  it("기다리는 것이 먼저, 없으면 안 읽은 보고, 둘 다 없으면 바쁠 때만 점", () => {
    expect(momoMark(3, 2, true)).toEqual({ kind: "count", n: 3, label: "기다리는 것 3개, 새 보고 2개" });
    expect(momoMark(0, 2, true)).toEqual({ kind: "count", n: 2, label: "새 보고 2개" });
    expect(momoMark(1, 0, false)).toEqual({ kind: "count", n: 1, label: "기다리는 것 1개" });
    expect(momoMark(0, 0, true)).toEqual({ kind: "busy" });
    expect(momoMark(0, 0, false)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { Message } from "./api.ts";
import { briefingRows, dateLabel, dateShort, eventEnded, plain, unreadReports, upcomingRows } from "./home.ts";

const NOW = Date.parse("2026-10-20T00:12:00.000Z"); // 09:12 KST 화요일

const msg = (id: string, role: "user" | "assistant", at: string, report = false): Message => ({
  id,
  threadId: "t1",
  role,
  content: id,
  status: "complete",
  model: null,
  meta: report ? { report: true } : null,
  createdAt: at,
});

describe("모모 홈 계산", () => {
  it("날짜 줄(한국 시각)", () => {
    expect(dateLabel(NOW)).toBe("10월 20일 화요일");
    expect(dateLabel(Date.parse("2026-10-20T15:30:00.000Z"))).toBe("10월 21일 수요일"); // 00:30 KST
  });

  it("다가오는 일정 칸: core 차례 그대로 앞 n개 + 「외 N건」(core 가 못 담은 수 더함), 열어 둔 채 끝난 일정은 바로 뺀다", () => {
    const ev = (title: string, start: string, end: string | null, allDay = false) => ({ title, start, end, allDay, now: false });
    const events = [
      ev("짧은 회의", "2026-10-20T09:00:00+09:00", "2026-10-20T09:30:00+09:00"),
      ev("치과", "2026-10-20T14:00:00+09:00", "2026-10-20T15:00:00+09:00"),
      ev("근무", "2026-10-20T09:00:00+09:00", "2026-10-20T18:00:00+09:00"),
      ev("휴가", "2026-10-20", "2026-10-21", true),
      ev("출장", "2026-10-19", null, true),
      ev("KTX", "2026-10-21T08:30:00+09:00", null),
    ];
    const t = (h: string) => Date.parse(`2026-10-20T${h}:00+09:00`);
    expect(upcomingRows(events, 2, t("09:12"), 4)).toEqual({ rows: events.slice(0, 4), more: 1 + 2 }); // 출장(어제 하루)은 끝남
    // 09:30 에 짧은 회의가 끝남 → 다음 받기 전에도 빠지고 칸이 당겨진다
    expect(upcomingRows(events, 2, t("09:30"), 4).rows.map((e) => e.title)).toEqual(["치과", "근무", "휴가", "KTX"]);
    expect(upcomingRows(events, 2, t("09:30"), 4).more).toBe(2);
    // 옛 core(남은 수 없음), 다 끝남
    expect(upcomingRows(events, undefined, t("09:12"), 5).more).toBe(0);
    expect(upcomingRows(events.slice(0, 2), 0, t("15:00"), 4)).toEqual({ rows: [], more: 0 });
    // 끝 기준: 시간 일정은 끝 시각(없으면 시작), 종일은 끝 날짜(없으면 다음 날)
    expect(eventEnded(events[1]!, t("14:59"))).toBe(false);
    expect(eventEnded(events[1]!, t("15:00"))).toBe(true);
    expect(eventEnded(events[3]!, Date.parse("2026-10-20T23:59:00+09:00"))).toBe(false);
    expect(eventEnded(events[3]!, Date.parse("2026-10-21T00:00:00+09:00"))).toBe(true);
    expect(eventEnded(events[4]!, t("09:00"))).toBe(true); // 어제 하루짜리
    expect(eventEnded(events[5]!, Date.parse("2026-10-21T08:30:00+09:00"))).toBe(true);
  });

  it("안 읽은 보고: 마지막으로 본 뒤의 보고만, 처음 쓰는 기기는 0", () => {
    const ms = [msg("a", "assistant", "2026-10-20T00:01:00Z", true), msg("b", "user", "2026-10-20T00:02:00Z"), msg("c", "assistant", "2026-10-20T00:03:00Z", true), msg("d", "assistant", "2026-10-20T00:04:00Z")];
    expect(unreadReports(ms, "2026-10-20T00:01:00Z")).toBe(1);
    expect(unreadReports(ms, "2026-10-20T00:00:00Z")).toBe(2);
    expect(unreadReports(ms, "2026-10-20T00:04:00Z")).toBe(0);
    expect(unreadReports(ms, null)).toBe(0);
  });

  it("미리보기 글: 코드 블록·마크다운 기호·링크 주소 빼기", () => {
    expect(plain("## 끝냈어요\n- **테스트** 200개 통과 `pnpm test`\n```ts\nconst x = 1\n```\n[PR](https://x.y) 봐 주세요")).toBe("끝냈어요 테스트 200개 통과 pnpm test [코드] PR 봐 주세요");
    expect(plain("```\n안 닫힌 코드")).toBe("[코드]");
  });

  it("짧은 날짜(새 대화 첫 화면)", () => {
    expect(dateShort(NOW)).toBe("10월 20일 (화)");
  });

  it("브리핑 본문: 줄마다 **라벨** 한 줄 → 라벨·글(마크다운 기호 뺌), 라벨 줄이 없으면 null(마크다운 그대로)", () => {
    expect(briefingRows("**일정** 10시 회의\n\n**할 일**: `치과` 예약\n- **프로젝트** momo 진행\n그 밖 한 줄")).toEqual([
      { label: "일정", text: "10시 회의" },
      { label: "할 일", text: "치과 예약" },
      { label: "프로젝트", text: "momo 진행" },
      { label: null, text: "그 밖 한 줄" },
    ]);
    expect(briefingRows("그냥 보고 글입니다.\n둘째 줄")).toBeNull();
  });
});

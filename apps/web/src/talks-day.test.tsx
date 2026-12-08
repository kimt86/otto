// 하루 대화 기록(talks-day.tsx — F1-4): 가짜 fetch 로 화면이 부르는 같은 길(loadTalkDays·loadTalkDay → /api/insights/days…)을 부르고,
// 받은 자료로 몸(TalkDayBody)을 정적 그림으로 본다(DOM 없는 시험 환경 — effect 는 안 돈다). 404 물러남 없이 그 자료로 그려지는지가 요점. 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GlanceTalk, TalkDay, TalkDayData } from "./api.ts";
import { glassesLine, loadTalkDay, loadTalkDays, TalkDayBody, TalkDayView, TalkLineRow, type TalkDayBodyProps } from "./talks-day.tsx";
import { talkLines } from "./talks.ts";

const NOW = Date.parse("2026-10-26T11:30:00.000Z"); // 20:30 KST 월
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const noop = () => {};

afterEach(() => vi.unstubAllGlobals());

const talk = (id: number, startedAt: string, endedAt: string, summary: string | null, hints = 0): GlanceTalk => ({
  id,
  startedAt,
  endedAt,
  conversations: 1,
  segments: 30,
  chars: 800,
  state: "done",
  summary,
  summaryState: summary ? "ready" : "short",
  counts: { points: 1, decisions: 0, todos: 0, questions: 0, hints },
});
const meeting = talk(72, "2026-10-26T01:00:00.000Z", "2026-10-26T01:46:00.000Z", "다음 달 4일 오전에 새 서버 장비가 들어온다.", 2);
const call = talk(80, "2026-10-26T03:05:00.000Z", "2026-10-26T03:08:00.000Z", "치과 예약, 금요일 15:00");
const yday = talk(60, "2026-10-25T09:00:00.000Z", "2026-10-25T09:20:00.000Z", "주말 장보기 목록을 정함");

/** 가짜 core: 하루 묶음 API 만 200, 모모 카드 경로는 404(있으면 안 부르는지 본다) */
function fakeCore() {
  const calls: string[] = [];
  const days: TalkDay[] = [
    { date: "2026-10-26", count: 2 },
    { date: "2026-10-25", count: 1 },
  ];
  const byDate: Record<string, TalkDayData> = {
    "2026-10-26": { date: "2026-10-26", talks: [call, meeting], prev: "2026-10-25", next: null },
    "2026-10-25": { date: "2026-10-25", talks: [yday], prev: null, next: "2026-10-26" },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith("/api/insights/days?")) return Response.json({ now: new Date(NOW).toISOString(), minDate: "2026-09-26", days });
      const m = url.match(/^\/api\/insights\/days\/(\d{4}-\d{2}-\d{2})$/);
      if (m) return Response.json(byDate[m[1]!] ?? { date: m[1], talks: [], prev: null, next: null });
      return Response.json({ error: "not_found" }, { status: 404 });
    }),
  );
  return calls;
}

const body = (o: Partial<TalkDayBodyProps>) =>
  html(<TalkDayBody wanted={null} now={NOW} g2={{ state: "listening", battery: 82, talksToday: 2 }} days={null} data={{}} problem={null} shown={2} sheet={false} {...o} />);

describe("하루 묶음 API 로 그린다(404 물러남 없음)", () => {
  it("#/heard/talks: 대화가 있는 날 → 앞 두 날의 대화를 받아 날짜별 줄로", async () => {
    const calls = fakeCore();
    const days = await loadTalkDays();
    const data = Object.fromEntries(await Promise.all(days.slice(0, 2).map(async (d) => [d.date, await loadTalkDay(d.date)] as const)));
    expect(calls).toEqual(["/api/insights/days?limit=30", "/api/insights/days/2026-10-26", "/api/insights/days/2026-10-25"]);
    const h = body({ days, data });
    const t = text(h);
    expect(h).toContain('aria-label="오늘 대화 2개를 들었습니다."');
    expect(h).toContain('data-day="2026-10-26"');
    expect(h).toContain('data-day="2026-10-25"');
    // 오늘 띠: 새 것부터(12:05 전화 → 10:00 회의), 어제 띠 머리에는 개수
    expect(h.indexOf('href="#/heard/talks/80"')).toBeLessThan(h.indexOf('href="#/heard/talks/72"'));
    expect(h).toContain('href="#/heard/talks/60"');
    expect(t).toContain("어제, 10월 25일 일요일 1개");
    expect(t).toContain("다음 달 4일 오전에 새 서버 장비가 들어온다.");
    expect(t).toContain("찾기");
    // 옛 물러남 화면(대화 정리 목록·카드 목록)이 아니다
    for (const no of ["대화 정리", "정리할 것", "talks__tools", "tk-list"]) expect(h).not.toContain(no);
  });

  it("#/heard/talks/day/<날짜>: 그날 대화와 앞날·다음 날 링크, 첫 문장도 그날 것", async () => {
    const calls = fakeCore();
    const day = await loadTalkDay("2026-10-25");
    expect(calls).toEqual(["/api/insights/days/2026-10-25"]);
    const h = body({ wanted: "2026-10-25", days: null, data: { "2026-10-25": day } });
    const t = text(h);
    expect(h).toContain('aria-label="어제 대화 1개를 들었습니다."');
    expect(h).toContain('href="#/heard/talks/60"');
    expect(t).toContain("주말 장보기 목록을 정함");
    expect(h).toContain('href="#/heard/talks/day/2026-10-26"');
    expect(t).toContain("다음 날 10/26(월)");
    expect(t).not.toContain("앞날");
    expect(h).toContain('href="#/heard/talks"');
    // 날짜 화면에는 실시간·폰 마이크·찾기가 없다
    expect(t).not.toContain("찾기");
  });

  it("빈 날·대화 없는 core: 안내 글, 오류 화면 아님", async () => {
    fakeCore();
    const empty = await loadTalkDay("2026-10-20");
    expect(text(body({ wanted: "2026-10-20", data: { "2026-10-20": empty } }))).toContain("이 날 들은 대화가 없습니다.");
    expect(text(body({ days: [] }))).toContain("안경으로 들은 대화는 끝나면 저절로 정리되어 여기에 날짜별로 쌓입니다.");
  });

  it("첫 그리기(effect 전): 안경 상태 한 줄 · 아래 작은 줄 링크 · 날짜 고르기 — 종류 칩·카드는 없다", () => {
    const h = html(<TalkDayView date={null} now={NOW} talkKey={0} g2={{ state: "listening", battery: 82, talksToday: 3 }} onBack={noop} onError={noop} />);
    expect(text(h)).toContain("안경 듣는 중, 배터리 82%");
    expect(h).toContain('href="#/heard/device"');
    const foot = h.slice(h.indexOf("tkl-foot"));
    expect([...foot.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]])).toEqual([
      ["#/heard/hints", "힌트"],
      ["#/heard/sounds", "소리·장소"],
      ["#/heard/voices", "목소리"],
      ["#/heard/device", "기기"],
      ["#/heard/talks/raw", "받아쓴 원문"],
    ]);
    expect(text(h)).toContain("날짜 고르기");
    for (const no of ["tkd-split", "tkd-side", "ui-chip", "tkl__kind"]) expect(h).not.toContain(no);
  });

  it("날짜 고르기 시트: 대화가 있는 날과 수", () => {
    const h = body({ days: [{ date: "2026-10-26", count: 2 }, { date: "2026-10-25", count: 1 }], sheet: true });
    expect(h).toContain('href="#/heard/talks/day/2026-10-25"');
    expect(text(h)).toContain("1개");
  });
});

describe("줄(대화 묶음 하나가 한 줄)", () => {
  it("상세로 가는 링크 하나 — 시각 · 길이 · 한 줄 요약 · 힌트 수", () => {
    const h = html(<TalkLineRow row={talkLines([meeting])[0]!} />);
    expect(h).toMatch(/^<a class="hr tkl" href="#\/heard\/talks\/72"/);
    const t = text(h);
    for (const x of ["10:00", "46분", "다음 달 4일 오전에"]) expect(t).toContain(x);
    expect(h).toContain('title="안경에 띄운 힌트 2개"');
    expect(html(<TalkLineRow row={talkLines([call])[0]!} />)).not.toContain("tkl__hints");
  });
  it("안경 상태 한 줄(glassesLine): 가진 값만", () => {
    expect(glassesLine(undefined)).toBe("안경 …");
    expect(glassesLine(null)).toBe("안경 상태 모름");
    expect(glassesLine({ state: "off", battery: null, talksToday: 0 })).toBe("안경 연결 끊김");
    expect(glassesLine({ state: "quiet", battery: 40, talksToday: 0 })).toBe("안경 연결됨, 조용함, 배터리 40%");
  });
});

// 들은 것 탭 화면 고르기(docs/migration.md U43): #/heard 아래 주소 → 화면, 모모 꼴 #/g2… 알림 주소 옮겨 적기, 탭 틀이 이 화면을 연다,
// 폰 마이크가 끊긴 동안 소리를 3분까지 모아 둔다(모모 NOTES 50행 FrameQueue).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TabScreen } from "./App.tsx";
import { G2_LIVE_HASH, G2_SECTIONS, heardScreen, isDeep, parseHash, talkDayHash, talkHash, TALKS_HASH } from "./nav.ts";
import { FRAME_MS, FrameQueue, MAX_QUEUE_MS } from "./phone-mic.ts";

const screenOfHash = (h: string) => {
  const r = parseHash(h).route;
  return r.view === "tab" && r.tab === "heard" ? heardScreen(r.path) : null;
};

describe("#/heard 주소 → 들은 것 화면", () => {
  it("#/heard 는 하루 대화 줄(깊이 0), 날짜·번호·모든 대화·원문·안 칸은 깊이 1", () => {
    expect(screenOfHash("#/heard")).toEqual({ kind: "day", date: null });
    expect(isDeep(parseHash("#/heard").route)).toBe(false);
    expect(screenOfHash(talkDayHash("2026-12-08"))).toEqual({ kind: "day", date: "2026-12-08" });
    expect(screenOfHash(talkHash(72))).toEqual({ kind: "talk", id: 72 });
    expect(screenOfHash(TALKS_HASH)).toEqual({ kind: "all" });
    expect(screenOfHash(`${TALKS_HASH}/raw`)).toEqual({ kind: "pane", pane: "raw" });
    expect(screenOfHash(G2_LIVE_HASH)).toEqual({ kind: "pane", pane: "live" });
    for (const s of G2_SECTIONS) expect(parseHash(s.hash).canonical, s.hash).toBeNull();
    for (const h of [talkHash(72), TALKS_HASH, G2_LIVE_HASH, "#/heard/device"]) expect(isDeep(parseHash(h).route), h).toBe(true);
  });
  it("모르는 조각·깨진 날짜는 첫 화면", () => {
    expect(screenOfHash("#/heard/nope")).toEqual({ kind: "day", date: null });
    expect(screenOfHash("#/heard/talks/day/2026-1-1")).toEqual({ kind: "day", date: null });
    expect(screenOfHash("#/heard/talks/12/x")).toEqual({ kind: "day", date: null });
  });
  it("core 가 아직 내는 #/g2… 알림·북마크 주소는 #/heard 아래로 옮겨 적는다", () => {
    expect(parseHash("#/g2").canonical).toBe("#/heard");
    expect(parseHash("#/g2/talks").canonical).toBe("#/heard");
    expect(parseHash("#/g2/talks/day/2026-12-08").canonical).toBe("#/heard/talks/day/2026-12-08");
    expect(parseHash("#/g2/talks/72").canonical).toBe("#/heard/talks/72");
    expect(parseHash("#/g2/talks/raw").canonical).toBe("#/heard/talks/raw");
    expect(parseHash("#/g2/hints").canonical).toBe("#/heard/hints");
    expect(parseHash("#/g2/live").canonical).toBe("#/heard/live");
    expect(parseHash("#/g2/모르는것").canonical).toBe("#/heard");
  });
});

describe("탭 틀이 들은 것 화면을 연다", () => {
  it("#/heard 는 빈 틀 문구 대신 들은 것 첫 화면을 그린다", () => {
    const h = renderToStaticMarkup(<TabScreen route={parseHash("#/heard").route} now={Date.parse("2026-12-08T03:00:00Z")} />);
    expect(h).toContain('data-tab="heard"');
    expect(h).not.toContain("곧 여기에 놓입니다");
  });
  it("#/heard/talks 는 날짜별 모든 대화(하루 묶음 API — talks-day), 날짜 주소는 그날만 — 옛 카드 목록·물러남 없음(F1-4)", () => {
    const now = Date.parse("2026-12-08T03:00:00Z");
    const h = renderToStaticMarkup(<TabScreen route={parseHash("#/heard/talks").route} now={now} />);
    expect(h).toContain('data-tab="heard"');
    expect(h).not.toContain("곧 여기에 놓입니다");
    expect(h).toContain("tkl-page");
    expect(h).toContain("날짜 고르기");
    for (const no of ["정리할 것", "tk-list", "talks__tools"]) expect(h).not.toContain(no);
    const d = renderToStaticMarkup(<TabScreen route={parseHash(talkDayHash("2026-12-07")).route} now={now} />);
    expect(d).toContain('data-day="2026-12-07"');
    expect(parseHash("#/g2/talks/72").canonical).toBe("#/heard/talks/72");
    const src = readFileSync(join(import.meta.dirname, "heard-screen.tsx"), "utf8");
    expect(src).not.toMatch(/dayGate|talkGate|onOld|TalkRecord/);
    expect(readFileSync(join(import.meta.dirname, "talks-view.tsx"), "utf8")).toContain('from "./insights-view.tsx"');
  });
  it("#/heard/talks/<번호> 는 대화 정리 상세 + 이 대화의 후보함", () => {
    const h = renderToStaticMarkup(<TabScreen route={parseHash(talkHash(72)).route} now={Date.parse("2026-12-08T03:00:00Z")} />);
    expect(h).toContain('data-block="talk-candidates"');
  });
  it("#/heard/live 는 실시간 보기를 그린다", () => {
    const h = renderToStaticMarkup(<TabScreen route={parseHash("#/heard/live").route} />);
    expect(h).toContain("실시간 자막에 붙는 중");
  });
});

describe("폰 마이크가 끊긴 동안", () => {
  it("소리를 3분까지 모아 두고, 넘으면 오래된 것부터 버린다", () => {
    expect(MAX_QUEUE_MS).toBe(180_000);
    const q = new FrameQueue();
    const n = MAX_QUEUE_MS / FRAME_MS;
    for (let i = 0; i < n; i++) q.push(new Uint8Array([i % 250]));
    expect(q.length).toBe(n);
    expect(q.droppedMs).toBe(0);
    q.push(new Uint8Array([251]));
    expect(q.length).toBe(n);
    expect(q.droppedMs).toBe(FRAME_MS);
  });
});

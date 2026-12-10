import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { G2Service } from "../g2/service.ts";
import { g2Routes } from "./g2.ts";

describe("힌트 기록 API", () => {
  it("목록(점수로 거르기)·여러 개 점수·기간별 집계·점수별 예시·설정, 잘못된 값은 400", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-hapi-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir });
    const app = g2Routes(g2);
    const j = (method: string, body?: unknown) => ({ method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const now = new Date().toISOString();
    const ids = [1, 2, 3].map(
      (i) =>
        repo.addSuggestion({
          scene: "commitment", deviceId: "g2", conversationId: 1, segmentId: i, kind: "task", title: `할 일 ${i}`, due: null, dueTime: null,
          confidence: 0.8, quote: "인용", rule: "v1:deadline", saidAt: now, createdAt: now, lagMs: 1000,
        }).id,
    );

    const list = (await (await app.request("/g2/hints")).json()) as { hints: unknown[]; settings: unknown; keepDays: unknown };
    expect(list.hints).toHaveLength(3);
    expect(list.settings).toEqual({ glasses: true, intervalMin: 0, showSec: 10 });
    expect(list.keepDays).toEqual({ bare: 30, scored: 30 });

    const scored = await app.request("/g2/hints/score", j("POST", { ids: [ids[0], ids[1]], score: "bad" }));
    expect(await scored.json()).toEqual({ ok: true, changed: 2 });
    expect(((await (await app.request("/g2/hints?score=none")).json()) as { hints: { id: number }[] }).hints.map((h) => h.id)).toEqual([ids[2]]);
    expect(((await (await app.request("/g2/hints?score=bad")).json()) as { hints: unknown[] }).hints).toHaveLength(2);

    const stats = (await (await app.request("/g2/hints/stats?by=day")).json()) as { buckets: unknown[]; total: Record<string, number> };
    expect(stats.buckets).toHaveLength(14);
    expect(stats.total).toMatchObject({ total: 3, bad: 2, unscored: 1 });
    const ex = (await (await app.request("/g2/hints/examples?per=1")).json()) as Record<string, unknown[]>;
    expect([ex.good!.length, ex.ok!.length, ex.bad!.length]).toEqual([0, 0, 1]);

    const set = await app.request("/g2/hints/settings", j("POST", { glasses: false, intervalMin: 10 }));
    expect(await set.json()).toEqual({ ok: true, settings: { glasses: false, intervalMin: 10, showSec: 10 } });
    expect(g2.suggestions.settings()).toEqual({ glasses: false, intervalMin: 10, showSec: 10 });
    // 0 = 제한 없음(기본)으로 되돌리기
    const unlimit = await app.request("/g2/hints/settings", j("POST", { intervalMin: 0 }));
    expect(await unlimit.json()).toEqual({ ok: true, settings: { glasses: false, intervalMin: 0, showSec: 10 } });
    // 장면별 켬/끔은 없앴다(2026-10-27) — scenes 만 보내면 400(아래)

    // 힌트 보이는 시간(초, 3~60, 기본 10)
    const show = await app.request("/g2/hints/settings", j("POST", { showSec: 20 }));
    expect(await show.json()).toEqual({ ok: true, settings: { glasses: false, intervalMin: 0, showSec: 20 } });

    for (const [url, init] of [
      ["/g2/hints/settings", j("POST", { showSec: 2 })],
      ["/g2/hints/settings", j("POST", { showSec: 61 })],
      ["/g2/hints/settings", j("POST", { showSec: 7.5 })],
      ["/g2/hints?score=great", undefined],
      ["/g2/hints?limit=0", undefined],
      ["/g2/hints/score", j("POST", { ids: [], score: "good" })],
      ["/g2/hints/score", j("POST", { ids: ["1"], score: "good" })],
      ["/g2/hints/score", j("POST", { ids: [1], score: "right" })],
      ["/g2/hints/stats?by=month", undefined],
      ["/g2/hints/stats?from=2026-10-20&to=2026-10-01", undefined],
      ["/g2/hints/examples?per=0", undefined],
      ["/g2/hints/settings", j("POST", { intervalMin: -1 })],
      ["/g2/hints/settings", j("POST", { intervalMin: 1.5 })],
      ["/g2/hints/settings", j("POST", { glasses: "yes" })],
      ["/g2/hints/settings", j("POST", {})],
      ["/g2/hints/settings", j("POST", { scenes: { curious: false } })],
    ] as const)
      expect((await app.request(url, init)).status, url).toBe(400);
    g2.close();
  });
});

describe("G2 설정 API", () => {
  it("screenSec: 3~60 정수만, 번역과 함께 보내도 된다", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-gset-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir });
    const app = g2Routes(g2);
    const post = (body: unknown) => app.request("/g2/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post({ screenSec: 15 })).status).toBe(200);
    expect(g2.screenSec()).toBe(15);
    expect((await post({ translate: false, screenSec: 8 })).status).toBe(200);
    expect(g2.screenSec()).toBe(8);
    expect((await post({ screenAlways: true })).status).toBe(200);
    expect(g2.screenAlways()).toBe(true);
    expect((await post({ screenAlways: "on" })).status).toBe(400);
    for (const bad of [{ screenSec: 2 }, { screenSec: 61 }, { screenSec: 7.5 }, { screenSec: "10" }, { translate: true, screenSec: 0 }, {}])
      expect((await post(bad)).status, JSON.stringify(bad)).toBe(400);
    expect(g2.screenSec()).toBe(8);
    g2.close();
  });
  it("liveNotes(회의록 쓰기): 기본 끔, 켜고 끌 수 있다. 기능이 없는 core(ask 없음)면 null", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-gnotes-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, ask: async () => "{}" });
    const app = g2Routes(g2);
    const post = (body: unknown) => app.request("/g2/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(g2.liveNotesOn()).toBe(false);
    expect((await post({ liveNotes: true })).status).toBe(200);
    expect(g2.liveNotesOn()).toBe(true);
    expect((await post({ liveNotes: false })).status).toBe(200);
    expect(g2.liveNotesOn()).toBe(false);
    expect((await post({ liveNotes: "on" })).status).toBe(400);
    g2.close();
    const none = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir });
    expect(none.liveNotesOn()).toBeNull();
    none.close();
  });
});

describe("소리 흐름 API", () => {
  it("한국 날짜 하루의 1분 요약(같은 분은 합침)과 이어진 토막, 잘못된 날짜는 400", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-snd-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir });
    const app = g2Routes(g2);
    const row = (iso: string, main: string, windows = 20) => repo.addSoundMinute({ deviceId: "g", minuteAt: iso, windows, main, groups: { [main]: windows }, top: [["music", windows]] });
    row("2026-10-26T14:59:00.000Z", "talk"); // 10-26 23:59 KST — 다른 날
    row("2026-10-26T15:00:00.000Z", "music", 8); // 10-27 00:00 KST
    row("2026-10-26T15:00:00.000Z", "music", 12);
    row("2026-10-26T15:01:00.000Z", "music");
    const r = (await (await app.request("/g2/sounds?day=2026-10-27")).json()) as { day: string; on: boolean; minutes: { minuteAt: string; windows: number }[]; runs: unknown[] };
    expect(r.day).toBe("2026-10-27");
    expect(r.on).toBe(false);
    expect(r.minutes.map((m) => [m.minuteAt, m.windows])).toEqual([
      ["2026-10-26T15:00:00.000Z", 20],
      ["2026-10-26T15:01:00.000Z", 20],
    ]);
    expect(r.runs).toEqual([{ from: "2026-10-26T15:00:00.000Z", to: "2026-10-26T15:02:00.000Z", main: "music", minutes: 2 }]);
    expect((await app.request("/g2/sounds?day=10-27")).status).toBe(400);
    g2.close();
  });
});

describe("위치 점·머문 곳 API", () => {
  it("플러그인 locs 메시지 모양을 받아 저장하고(이상한 점은 버림), 하루 머문 곳과 마지막 위치를 준다", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-loc-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir });
    const app = g2Routes(g2);
    // 어제 KST 정오 — 「지금 − 1시간」은 KST 00~01시에 점들이 자정을 넘어 두 날로 갈려 깨졌다(2026-12-11 실측)
    const t = Date.parse(`${new Date(Date.now() + 9 * 3600_000 - 86_400_000).toISOString().slice(0, 10)}T12:00:00+09:00`);
    const pts = [0, 5, 10, 20].map((m) => ({ lat: 37.5007 + m * 0.00001, lon: 127.0365, acc: 10, at: t + m * 60_000 }));
    (g2 as unknown as { locations: (d: string, p: unknown[]) => void }).locations("g2-a", [...pts, { lat: 200, lon: 1, at: t }]);
    expect(repo.locations("2000-01-01T00:00:00.000Z", "2100-01-01T00:00:00.000Z")).toHaveLength(4);
    const day = new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
    const r = (await (await app.request(`/g2/places?day=${day}`)).json()) as { points: number; stays: { points: number }[] };
    expect(r.points).toBe(4);
    expect(r.stays).toEqual([expect.objectContaining({ points: 4 })]);
    expect(g2.status().location).toMatchObject({ lat: 37.5007 + 20 * 0.00001, acc: 10 });
    expect((await app.request("/g2/places?day=x")).status).toBe(400);
    g2.close();
  });
});

describe("머문 곳 이름(Kakao)", () => {
  it("이름 없는 머문 곳에만 한 번 묻고 캐시, 하루 보기에 이름이 붙는다", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-kk-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    let asked = 0;
    const kakao = { name: async () => (asked++, { region: "역삼1동", regionFull: null, place: "시험카페 역삼점", category: "카페", distance: 20, others: [] }) };
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, kakao: kakao as never });
    // 어제 KST 정오 — 「지금 − 1시간」은 KST 00~01시에 점들이 자정을 넘어 두 날로 갈려 깨졌다(2026-12-11 실측)
    const t = Date.parse(`${new Date(Date.now() + 9 * 3600_000 - 86_400_000).toISOString().slice(0, 10)}T12:00:00+09:00`);
    (g2 as unknown as { locations: (d: string, p: unknown[]) => void }).locations("g2-a", [0, 10].map((m) => ({ lat: 37.5007, lon: 127.0365, acc: 10, at: t + m * 60_000 })));
    expect(await g2.nameStays()).toBe(1);
    expect(await g2.nameStays()).toBe(0);
    expect(asked).toBe(1);
    const day = new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
    expect(g2.placeDay(day)).toMatchObject({ naming: true, stays: [{ name: { region: "역삼1동", place: "시험카페 역삼점" } }] });
    g2.close();
  });
});

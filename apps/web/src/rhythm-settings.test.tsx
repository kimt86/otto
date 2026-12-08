// 설정 리듬 칸 화면 시험(U30, 가짜 API): 칸을 고치면 PUT /api/settings/rhythm 이 나가고, 다시 열면(GET) 고친 값이 읽혀 칸에 보인다.
// apps/web 시험엔 DOM 이 없어 저장은 rhythm.ts 함수로, 그리기는 RhythmForm 을 static 으로 본다.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type RhythmPatch, type RhythmSettings, type RhythmState } from "./api.ts";
import { commitDraft, editDraft, fieldValue, nextLine, patchFor, saveRhythmField, shownValue, type RhythmDrafts, type RhythmField } from "./rhythm.ts";
import { RhythmForm } from "./settings.tsx";

afterEach(() => vi.unstubAllGlobals());

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

/** 가짜 core: GET·PUT /api/settings/rhythm 을 메모리에 둔다 */
function fakeServer() {
  const settings: RhythmSettings = { weekday: { briefing: "07:30", wrap: "21:30" }, weekend: { briefing: "09:00", wrap: "21:30" }, midweek: "12:00", quiet: { from: "22:30", to: "07:00" }, suggestCap: 3 };
  const state = (): RhythmState => ({
    settings: structuredClone(settings),
    next: { briefing: `2026-12-09T${settings.weekday.briefing}:00+09:00`, wrap: "2026-12-08T21:30:00+09:00", midweek: "2026-12-09T12:00:00+09:00" },
  });
  const puts: RhythmPatch[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== "/api/settings/rhythm") return json({ error: "not_found" }, 404);
    if ((init?.method ?? "GET") === "PUT") {
      const p = JSON.parse(String(init!.body)) as RhythmPatch;
      puts.push(p);
      Object.assign(settings.weekday, p.weekday ?? {});
      Object.assign(settings.weekend, p.weekend ?? {});
      Object.assign(settings.quiet, p.quiet ?? {});
      if (p.suggestCap !== undefined) settings.suggestCap = p.suggestCap;
    }
    return json(state());
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, puts };
}

const draw = (state: RhythmState) => renderToStaticMarkup(<RhythmForm state={state} onSave={() => {}} />);
const inputValue = (h: string, name: string) => new RegExp(`name="${name}"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*name="${name}"`).exec(h)?.slice(1).find(Boolean);

describe("설정 리듬 칸", () => {
  it("평일 브리핑 시각을 08:00 으로 바꾸면 PUT 이 나가고 다시 열면 08:00 이 읽힌다", async () => {
    const f = fakeServer();
    const first = await api.rhythm();
    expect(inputValue(draw(first), "weekdayBriefing")).toBe("07:30");
    const r = await saveRhythmField(api, first.settings, "weekdayBriefing", "08:00");
    expect(r).toMatchObject({ ok: true });
    expect(f.puts).toEqual([{ weekday: { briefing: "08:00" } }]);
    const put = f.fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PUT")!;
    expect(put[0]).toBe("/api/settings/rhythm");
    // 다시 열기
    const again = await api.rhythm();
    expect(again.settings.weekday.briefing).toBe("08:00");
    const h = draw(again);
    expect(inputValue(h, "weekdayBriefing")).toBe("08:00");
    expect(inputValue(h, "weekdayWrap")).toBe("21:30");
    expect(h).toContain("다음 브리핑 12월 9일 08:00");
  });

  it("조용 시간·하루 상한 칸도 같은 식으로 저장된다", async () => {
    const f = fakeServer();
    let s = (await api.rhythm()).settings;
    for (const [field, v] of [["quietFrom", "23:00"], ["quietTo", "06:30"], ["suggestCap", "5"], ["weekendBriefing", "10:00"]] as const) {
      const r = await saveRhythmField(api, s, field, v);
      expect(r, field).toMatchObject({ ok: true });
      if (r?.ok) s = r.state.settings;
    }
    expect(f.puts).toEqual([{ quiet: { from: "23:00" } }, { quiet: { to: "06:30" } }, { suggestCap: 5 }, { weekend: { briefing: "10:00" } }]);
    const again = await api.rhythm();
    expect(again.settings).toMatchObject({ quiet: { from: "23:00", to: "06:30" }, suggestCap: 5, weekend: { briefing: "10:00" } });
    const h = draw(again);
    expect(inputValue(h, "quietFrom")).toBe("23:00");
    expect(inputValue(h, "quietTo")).toBe("06:30");
    expect(h).toMatch(/<option value="5" selected="">5개<\/option>/);
  });

  it("같은 값·틀린 값은 PUT 을 보내지 않는다", async () => {
    const f = fakeServer();
    const s = (await api.rhythm()).settings;
    expect(await saveRhythmField(api, s, "weekdayWrap", "21:30")).toBeNull();
    expect(await saveRhythmField(api, s, "weekdayWrap", "9시")).toMatchObject({ ok: false });
    expect(await saveRhythmField(api, s, "suggestCap", "-1")).toMatchObject({ ok: false });
    expect(f.puts).toHaveLength(0);
    expect(patchFor("quietTo", "07:00")).toEqual({ quiet: { to: "07:00" } });
    expect(fieldValue(s, "suggestCap")).toBe("3");
  });

  it("시각 칸 초안: 치는 동안 중간 값은 PUT 0번, 칸을 떠날 때(확정) 1번", async () => {
    const f = fakeServer();
    let state = await api.rhythm();
    // 화면 RhythmCard.onSave 와 같은 일: saveRhythmField 로 저장하고 상태를 바꾼다
    const save = async (field: RhythmField, raw: string) => {
      const r = await saveRhythmField(api, state.settings, field, raw);
      if (r?.ok) state = r.state;
      return r;
    };
    let d: RhythmDrafts = {};
    // 데스크톱 시 칸에 '0','8' — 브라우저는 00:30 → 08:30 → (분 칸) 08:00 처럼 중간 값을 낸다
    for (const v of ["00:30", "08:30", "08:00"]) d = editDraft(d, "weekdayBriefing", v);
    expect(f.puts).toHaveLength(0);
    expect(shownValue(state.settings, d, "weekdayBriefing")).toBe("08:00");
    d = await commitDraft(d, "weekdayBriefing", save);
    expect(f.puts).toEqual([{ weekday: { briefing: "08:00" } }]);
    expect(d).toEqual({});
    expect(shownValue(state.settings, d, "weekdayBriefing")).toBe("08:00");
    expect((await api.rhythm()).settings.weekday.briefing).toBe("08:00");
  });

  it("시각 칸 초안: 빈 값·초안 없음·같은 값은 조용히 넘어간다(PUT·실패 없음)", async () => {
    const f = fakeServer();
    const state = await api.rhythm();
    const results: unknown[] = [];
    const save = async (field: RhythmField, raw: string) => results.push(await saveRhythmField(api, state.settings, field, raw));
    let d = editDraft({}, "quietFrom", "");
    d = await commitDraft(d, "quietFrom", save);
    expect(d).toEqual({});
    expect(shownValue(state.settings, d, "quietFrom")).toBe("22:30");
    d = await commitDraft(d, "quietTo", save); // 초안 없이 칸만 떠남
    d = await commitDraft(editDraft(d, "weekdayWrap", "21:30"), "weekdayWrap", save); // 휠을 돌렸다 제자리
    expect(f.puts).toHaveLength(0);
    expect(results).toEqual([null]);
  });

  it("칸 묶음: 평일·주말·조용 시간·하루 상한, 불러오기 전엔 입력 없음", () => {
    const st: RhythmState = {
      settings: { weekday: { briefing: "07:30", wrap: "21:30" }, weekend: { briefing: "09:00", wrap: "21:30" }, midweek: "12:00", quiet: { from: "22:30", to: "07:00" }, suggestCap: 3 },
      next: { briefing: "2026-12-08T22:30:00Z", wrap: "2026-12-08T12:30:00Z", midweek: "2026-12-09T03:00:00Z" },
    };
    const h = draw(st);
    for (const g of ["평일", "주말", "조용 시간", "하루 상한"]) expect(h).toContain(`<b>${g}</b>`);
    expect(h.match(/type="time"/g)).toHaveLength(6);
    expect(nextLine(st)).toBe("다음 브리핑 12월 9일 07:30, 다음 정리 12월 8일 21:30");
    expect(renderToStaticMarkup(<RhythmForm state={null} onSave={() => {}} />)).not.toContain("<input");
  });
});

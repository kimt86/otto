// 진행 띠·완료 줄·추천·안내 줄(1차 A+C)의 순수 계산과 그린 모양. 값은 지어내지 않고 실제 견본을 parseLive 로 푼 것(원문 8절 함정 — 가짜 모양이 다르면 ↓ ↓ 를 놓친다).
import { readFileSync } from "node:fs";
import { parseLive, type LiveState } from "@otto/shared/cc-live";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PromptComposer } from "./composer.tsx";
import {
  anchoredElapsed,
  anchorOf,
  bandElapsed,
  bandOf,
  bandText,
  doneText,
  formatElapsed,
  isFillKey,
  isStopKey,
  LIVE_CONFLICT_MS,
  nextAnchor,
  nextDelay,
  noLineReason,
  shouldShowDone,
  STOP_HIDE_MS,
  suggestionOf,
  tipsOf,
  type ElapsedAnchor,
  type LiveStatus,
} from "./live.ts";
import { DoneLine, LiveBand } from "./live-band.tsx";
import type { LiveData } from "./use-live.ts";
import { ses } from "./test-fixtures.ts";

const fx = (name: string): LiveState => parseLive(readFileSync(new URL(`../../../../packages/shared/src/fixtures/cc-live/${name}.ansi`, import.meta.url), "utf8"));
const WORKING = fx("working");
const DONE_SUG = fx("done-suggestion");
const WAITING = fx("waiting-background-suggestion");
const AT = 1_800_000_000_000;
const ok = (live: LiveState, at = AT): LiveStatus => ({ kind: "ok", live, at });
const key = (k: string, o: Partial<{ shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; isComposing: boolean }> = {}) => ({
  key: k,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  isComposing: false,
  ...o,
});

describe("주기", () => {
  it("작업 중 1.5초, 아니면 5초, 409·404 20초, 실패 5→10→20→30초", () => {
    expect(nextDelay(ok(WORKING), false)).toBe(1500);
    expect(nextDelay(ok(DONE_SUG), true)).toBe(1500);
    expect(nextDelay(ok(DONE_SUG), false)).toBe(5000);
    expect(nextDelay({ kind: "unavailable", why: "old", reason: "", fails: 0 }, true)).toBe(LIVE_CONFLICT_MS);
    expect(nextDelay({ kind: "unavailable", why: "missing", reason: "", fails: 0 }, false)).toBe(20_000);
    expect([1, 2, 3, 4, 5, 9].map((fails) => nextDelay({ kind: "unavailable", why: "error", reason: "", fails }, true))).toEqual([5000, 10_000, 20_000, 30_000, 30_000, 30_000]);
  });
});

describe("띠", () => {
  const s = ses("a", "working", { lastPromptAt: "2026-10-26T00:00:00Z" });

  it("화면이 작업 중이면 동사·경과(1초마다 늘림)·토큰 — 토큰은 받은 글 뒤에 「토큰」만(화살표 한 번)", () => {
    const b = bandOf(ok(WORKING), s, null, AT)!;
    expect(b.kind).toBe("live");
    expect(bandText(b, AT)).toEqual({ main: "Billowing…", elapsed: "11분 41초", tokens: "↓ 53.2k 토큰" });
    expect(bandElapsed(b, AT + 3_400)).toBe(704);
    expect(bandText(b, AT + 19_000).elapsed).toBe("12분 0초");
    expect(bandText(b, AT).tokens).not.toMatch(/↓\s*↓/);
  });

  it("기다림 줄(M2)은 「백그라운드 에이전트 N개 기다리는 중」", () => {
    expect(bandText(bandOf(ok(WAITING), s, null, AT)!, AT).main).toBe("백그라운드 에이전트 2개 기다리는 중");
  });

  it("화면이 쉬고 세션도 쉬면 띠 없음, 중지를 누르면 10초 동안 숨김", () => {
    expect(bandOf(ok(DONE_SUG), ses("a", "done"), null, AT)).toBeNull();
    expect(bandOf(ok(WORKING), s, AT - 1000, AT)).toBeNull();
    expect(bandOf(ok(WORKING), s, AT - STOP_HIDE_MS, AT)).not.toBeNull();
  });

  it("화면엔 진행·기다림 줄이 없는데 세션은 작업 중(서브 에이전트를 기다리는 메인 세션) → 409 때 모양으로 대신, title 에 까닭", () => {
    const b = bandOf(ok(DONE_SUG), s, null, Date.parse("2026-10-26T00:00:12Z"))!;
    expect(b).toMatchObject({ kind: "fallback", source: "noline", reason: noLineReason(), since: "2026-10-26T00:00:00Z" });
    expect(bandText(b, Date.parse("2026-10-26T00:00:12Z"))).toEqual({ main: "작업 중…", elapsed: "12초", tokens: null });
    expect(bandText(bandOf(ok(DONE_SUG), { ...s, background: 3 }, null, AT)!, AT).main).toBe("작업 중… 백그라운드 에이전트 3개");
    // 중지 직후엔 숨김, 응답 기다림·쉼이면 없음
    expect(bandOf(ok(DONE_SUG), s, AT - 1000, AT)).toBeNull();
    expect(bandOf(ok(DONE_SUG), ses("a", "needs_attention"), null, AT)).toBeNull();
    const html = renderToStaticMarkup(<LiveBand band={b} canStop stopping={false} onStop={() => {}} />);
    expect(html).toContain("ccs-live--fallback");
    expect(html).toContain('data-source="noline"');
    expect(html).toContain(`title="Claude Code 화면에 진행 줄이 없어 세션 상태(작업 중)로 대신 보입니다 — ${noLineReason()}"`);
  });

  it("화면을 못 읽으면(409 등) 세션이 작업 중일 때만 「작업 중…」 + 마지막 지시 뒤 경과로 대신(모양 다름·까닭)", () => {
    const old: LiveStatus = { kind: "unavailable", why: "old", reason: "relay 업데이트가 필요합니다", fails: 0 };
    const b = bandOf(old, s, null, Date.parse("2026-10-26T00:01:34Z"))!;
    expect(b).toMatchObject({ kind: "fallback", reason: "relay 업데이트가 필요합니다" });
    expect(bandText(b, Date.parse("2026-10-26T00:01:34Z"))).toEqual({ main: "작업 중…", elapsed: "1분 34초", tokens: null });
    expect(bandText(bandOf(old, { ...s, background: 2 }, null, AT)!, AT).main).toBe("작업 중… 백그라운드 에이전트 2개");
    expect(bandOf(old, ses("a", "done"), null, AT)).toBeNull();
    expect(bandOf({ kind: "loading" }, s, null, AT)).toBeNull();
    expect(bandOf({ kind: "off", reason: "herdr 밖" }, s, null, AT)).toMatchObject({ kind: "fallback", reason: "herdr 밖" });
  });

  it("경과 시간 글", () => {
    expect([0, 12, 59, 60, 94, 3599, 3600, 3720, 86_400, 93_600].map(formatElapsed)).toEqual([
      "0초",
      "12초",
      "59초",
      "1분 0초",
      "1분 34초",
      "59분 59초",
      "1시간 0분",
      "1시간 2분",
      "1일 0시간",
      "1일 2시간",
    ]);
  });

  it("그린 진행 줄: 장비 글은 글자로만(태그가 되지 않음), 낱말 「멈추기」 — Esc 글자는 없다(키는 그대로)", () => {
    const evil = { ...WORKING, verb: '<img src=x onerror="alert(1)">', tokens: "<b>9</b>" };
    const html = renderToStaticMarkup(<LiveBand band={bandOf(ok(evil), ses("a", "working"), null, AT)!} canStop stopping={false} onStop={() => {}} />);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;img src=x");
    expect(html).toContain("멈추기");
    expect(html).toContain('aria-label="중지 — 지금 하는 일을 멈춥니다"');
    expect(html).not.toContain("Esc");
    expect(html).not.toContain("ui-btn");
    expect(html).toContain('data-live="live"');
    const fb = renderToStaticMarkup(
      <LiveBand band={bandOf({ kind: "unavailable", why: "old", reason: "relay 업데이트가 필요합니다", fails: 0 }, ses("a", "working"), null, AT)!} canStop={false} stopping={false} onStop={() => {}} />,
    );
    expect(fb).toContain("ccs-live--fallback");
    expect(fb).toContain('data-source="unread"');
    expect(fb).toContain('title="Claude Code 화면을 읽지 못해 세션 상태로 대신 보입니다 — relay 업데이트가 필요합니다"');
    expect(fb).not.toContain("멈추기");
    expect(fb).toContain("ccs-live__pulse");
  });
});

describe("경과 시간: 1초마다 1씩, 뒤로 가지 않음(측정 M1 FAIL 고침)", () => {
  const s = ses("a", "working");
  const liveAt = (elapsedSec: number, at: number, verb = "Billowing") => bandOf(ok({ ...WORKING, verb, elapsedSec }, at), s, null, at)!;

  it("같은 작업이면 새 응답이 와도 기준점을 지킨다(화면 값이 1초 앞서는 정도는 따라가지 않음)", () => {
    let a = nextAnchor(null, liveAt(701, AT));
    expect(a).toEqual({ key: "live|Billowing|", base: 701, at: AT });
    a = nextAnchor(a, liveAt(703, AT + 1500)); // 앱 값 702, 화면 703 — 1초 차이
    expect(a).toEqual({ key: "live|Billowing|", base: 701, at: AT });
    a = nextAnchor(a, liveAt(700, AT + 3000)); // 화면 값이 조금(4초) 작아도 뒤로 가지 않는다
    expect(anchoredElapsed(a!, AT + 3000)).toBe(704);
    // 1시간이 넘으면 화면은 분 단위(1h 2m = 3720)라 앱 값이 59초 앞서도 그대로
    let h = nextAnchor(null, liveAt(3720, AT));
    h = nextAnchor(h, liveAt(3720, AT + 59_000));
    expect(anchoredElapsed(h!, AT + 59_500)).toBe(3779);
  });

  it("화면 값이 훨씬 작으면(같은 동사의 새 작업) 새 기준점", () => {
    const a = nextAnchor(nextAnchor(null, liveAt(701, AT)), liveAt(12, AT + 3000));
    expect(a).toEqual({ key: "live|Billowing|", base: 12, at: AT + 3000 });
  });

  it("화면 값이 2초 이상 앞서면 화면 값으로(앞으로만), 다른 작업(동사·띠 종류가 바뀜)이면 새 기준점", () => {
    const a0 = nextAnchor(null, liveAt(701, AT));
    const a1 = nextAnchor(a0, liveAt(705, AT + 1500)) as ElapsedAnchor;
    expect(a1).toEqual({ key: "live|Billowing|", base: 705, at: AT + 1500 });
    expect(nextAnchor(a1, liveAt(3, AT + 3000, "Sautéed"))).toEqual({ key: "live|Sautéed|", base: 3, at: AT + 3000 });
    const fb = bandOf({ kind: "unavailable", why: "old", reason: "", fails: 0 }, { ...s, lastPromptAt: "2026-10-26T00:00:00Z" }, null, AT)!;
    expect(nextAnchor(a1, fb)).toEqual(anchorOf(fb));
    // 경과를 모르는 띠(경과 없는 기다림 줄 등)면 기준점 없음
    expect(nextAnchor(a1, bandOf(ok({ ...WORKING, elapsedSec: null }), s, null, AT)!)).toBeNull();
  });

  it("1.5초마다 응답이 와도(화면 시각은 아무 때나 흐름) 보이는 값은 1초마다 1씩 — 0.1초마다 10초 읽기", () => {
    for (const phase of [0, 137, 499, 870, 999]) {
      const T0 = AT + phase; // 화면 시계가 701초였던 때
      const screen = (t: number) => 701 + Math.floor((t - T0) / 1000);
      let a: ElapsedAnchor | null = null;
      let nextPoll = AT;
      const seen: { t: number; v: number }[] = [];
      for (let t = AT; t <= AT + 10_000; t += 100) {
        if (t >= nextPoll) {
          // 읽는 데 40ms, 그 뒤 받음
          a = nextAnchor(a, liveAt(screen(t), t + 40));
          nextPoll += 1500;
        }
        const v = anchoredElapsed(a!, t);
        if (!seen.length || seen.at(-1)!.v !== v) seen.push({ t, v });
      }
      const steps = seen.slice(1).map((x, i) => x.v - seen[i]!.v);
      const gaps = seen.slice(1).map((x, i) => x.t - seen[i]!.t);
      expect(steps.every((d) => d === 1)).toBe(true);
      expect(gaps.every((g) => g >= 900 && g <= 1100)).toBe(true);
      expect(seen.every((x) => Math.abs(x.v - screen(x.t)) <= 1)).toBe(true);
    }
  });
});

describe("완료 줄", () => {
  it("작업 중 → 쉼으로 바뀐 때만, 중지했으면 없음, 처음 열 때 남은 지난 완료 줄은 안 띄움", () => {
    expect(shouldShowDone(true, DONE_SUG, false)).toBe(true);
    expect(shouldShowDone(true, DONE_SUG, true)).toBe(false);
    expect(shouldShowDone(false, DONE_SUG, false)).toBe(false);
    expect(shouldShowDone(true, WORKING, false)).toBe(false);
    expect(shouldShowDone(true, { ...DONE_SUG, done: null }, false)).toBe(false);
  });
  it("글: ✻ 동사 · 걸린 시간(흐림)", () => {
    expect(doneText(DONE_SUG.done!)).toBe("✻ Churned · 28초");
    expect(renderToStaticMarkup(<DoneLine done={DONE_SUG.done!} />)).toContain('title="끝난 시각 12:54 PM"');
  });
});

describe("추천·안내 줄", () => {
  const idle = ses("a", "done");
  it("흐린 추천이 있고 입력창이 비면 — 작업 중·기다림·응답 기다림·보낸 뒤 지운 추천이면 없음", () => {
    expect(suggestionOf(ok(DONE_SUG), idle, "", null)).toBe("드라이브에서 악보 찾아봐");
    expect(suggestionOf(ok(DONE_SUG), idle, "내가 친 글", null)).toBeNull();
    expect(suggestionOf(ok(DONE_SUG), idle, "", "드라이브에서 악보 찾아봐")).toBeNull();
    expect(suggestionOf(ok(DONE_SUG), ses("a", "working"), "", null)).toBeNull();
    expect(suggestionOf(ok(DONE_SUG), ses("a", "needs_attention"), "", null)).toBeNull();
    expect(suggestionOf(ok(WAITING), idle, "", null)).toBeNull();
    expect(suggestionOf({ kind: "unavailable", why: "old", reason: "", fails: 0 }, idle, "", null)).toBeNull();
  });
  it("안내 줄은 ` · ` 로 이어 한 줄", () => {
    expect(tipsOf(ok(DONE_SUG))).toBe("✔ Update installed, Restart to apply");
    expect(tipsOf(ok({ ...DONE_SUG, tips: [] }))).toBeNull();
  });
  it("Tab·→ 로 채움(수정 키·한글 조합 중이면 아님), Esc 는 중지", () => {
    expect(isFillKey(key("Tab"))).toBe(true);
    expect(isFillKey(key("ArrowRight"))).toBe(true);
    for (const m of ["shiftKey", "altKey", "ctrlKey", "metaKey", "isComposing"] as const) {
      expect(isFillKey(key("Tab", { [m]: true }))).toBe(false);
      expect(isFillKey(key("ArrowRight", { [m]: true }))).toBe(false);
    }
    expect(isFillKey(key("Enter"))).toBe(false);
    expect(isStopKey(key("Escape"))).toBe(true);
    expect(isStopKey(key("Escape", { isComposing: true }))).toBe(false);
  });
});

describe("입력창에 그린 모양", () => {
  const liveData = (status: LiveStatus, o: Partial<LiveData> = {}): LiveData => ({ status, done: null, stoppedAt: null, markStopped: () => {}, refresh: () => {}, ...o });
  const render = (s: Parameters<typeof PromptComposer>[0]["s"], live?: LiveData) => renderToStaticMarkup(<PromptComposer s={s} {...(live ? { live } : {})} onSent={() => {}} onError={() => {}} />);

  it("쉬는 세션 + 흐린 추천: 겹침 글과 낱말 「채우기」(Tab 글자 없음), 자리 표시 글은 비움, 안내 줄", () => {
    const html = render(ses("a", "done"), liveData(ok(DONE_SUG)));
    expect(html).toContain('class="ccs-composer__ghost" aria-hidden="true" data-suggestion="">드라이브에서 악보 찾아봐<');
    expect(html).toMatch(/class="ccs-composer__fill"[^>]*>채우기<\/button>/);
    expect(html).not.toContain("ui-kbd");
    expect(html).toContain('placeholder=""');
    expect(html).toContain('class="ccs-composer__tips" title="✔ Update installed, Restart to apply"');
    expect(html).not.toContain("ccs-live");
  });

  it("작업 중: 띠가 보이면 입력창 옆 중지 버튼은 숨는다(중지는 띠 안 하나)", () => {
    const html = render(ses("a", "working"), liveData(ok(WORKING, Date.now())));
    expect(html).toContain('data-live="live"');
    // 띠 안 중지(글자 있는 버튼 — title 만) 하나, 입력창 옆 아이콘 중지(aria-label)는 없음
    expect(html.match(/중지 — 지금 하는 일을 멈춥니다/g)).toHaveLength(1);
    expect(html).toContain("ccs-live__stop");
    expect(html).not.toContain("ccs-composer__stop");
    expect(html).not.toContain("ccs-composer__ghost");
    // 띠가 없으면(화면 읽기 전·옛 웹 흐름) 예전처럼 입력창 옆 아이콘 중지
    const plain = render(ses("a", "working"));
    expect(plain).toContain('class="ccs-composer__icon ccs-composer__stop" aria-label="중지 — 지금 하는 일을 멈춥니다"');
    expect(plain).not.toContain("ccs-live");
  });

  it("화면은 막 끝났는데 세션 상태가 아직 작업 중이면 대신 띠(noline)보다 완료 줄을 먼저, 완료 줄이 지나면 대신 띠", () => {
    const withDone = render(ses("a", "working"), liveData(ok(DONE_SUG), { done: DONE_SUG.done }));
    expect(withDone).toContain('class="ccs-live-done"');
    expect(withDone).not.toContain("ccs-live--fallback");
    const after = render(ses("a", "working"), liveData(ok(DONE_SUG)));
    expect(after).toContain('data-source="noline"');
    expect(after).not.toContain("ccs-composer__ghost");
  });

  it("끝난 뒤 완료 줄(띠 없을 때)", () => {
    const html = render(ses("a", "done"), liveData(ok(DONE_SUG), { done: DONE_SUG.done }));
    expect(html).toContain('class="ccs-live-done"');
    expect(html).toContain("✻ Churned · 28초");
  });
});

describe("장비 글은 innerHTML 로 넣지 않는다", () => {
  it("새 파일들에 innerHTML·dangerouslySetInnerHTML 이 없다", () => {
    for (const f of ["live.ts", "live-band.tsx", "use-live.ts", "composer.tsx"]) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src).not.toMatch(/innerHTML|dangerouslySetInnerHTML/);
    }
  });
});

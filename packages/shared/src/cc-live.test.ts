// 화면 해석 시험(계획 L4): Claude Code 2.1.310 견본 7개(fixtures/cc-live — research/2026-10-26-cc-진행표시/fixtures 를 옮김)와
// 원문 9절 L4 경계 사례, 계획 M1·M2 에서 더한 경우.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ansiCells, bgCountOf, durationSeconds, EMPTY_LIVE, LIVE_SUGGESTION_MAX, LiveState, parseLive } from "./cc-live.ts";
import { CAP_LIVE, CoreToRelay, RELAY_CAPS, RelayToCore } from "./relay.ts";

/** 쉘 수(bgCount, 2026-11-02)·권한 모드(mode, 11-10)는 따로 잰다 — 예전 시험은 그 칸을 빼고 비교 */
const noBg = (l: LiveState) => {
  const { bgCount: _, mode: _m, ...rest } = l;
  return rest;
};
const fx = (name: string) => readFileSync(new URL(`./fixtures/cc-live/${name}.ansi`, import.meta.url), "utf8");

const E = "\x1b";
const dim = (s: string) => `${E}[0m${E}[2m${s}${E}[0m`;
const grey = (s: string) => `${E}[0m${E}[38;2;153;153;153m${s}${E}[0m`;
const TOP = `${E}[0m${E}[38;2;136;136;136m${"─".repeat(60)} main ─${E}[0m`;
const BOTTOM = `${E}[0m${E}[38;2;136;136;136m${"─".repeat(72)}${E}[0m`;
const STATUS = `  ${E}[0m${E}[2m${E}[38;5;7mhost${E}[0m │ ctx 19%\n  ${E}[0m${E}[38;2;255;193;7m⏵⏵ auto mode on${E}[0m`;
const HINT = `${" ".repeat(40)}${E}[0m${E}[38;2;78;186;101m✔ Update installed · Restart to apply${E}[0m`;
/** 지어낸 화면: 대화 영역 줄들 + 위 테두리 + 입력 상자 + 아래 테두리 + 상태줄 */
const screen = (above: string[], box: string[] = ["❯\xa0"]) => [...above, TOP, ...box, BOTTOM, STATUS].join("\n");

describe("견본 7개(Claude Code 2.1.310)", () => {
  it("working: 진행 줄 동사·경과·토큰, 추천 없음, 안내 줄", () => {
    expect(noBg(parseLive(fx("working")))).toEqual({
      busy: true,
      verb: "Billowing",
      elapsedSec: 701,
      tokens: "↓ 53.2k",
      done: null,
      suggestion: null,
      tips: ["✔ Update installed", "Restart to apply"],
      waitingAgents: null,
    });
  });

  it("done-suggestion: 완료 줄(앞 글자와 글이 한 SGR) + 흐린 추천(❯ 뒤 NBSP)", () => {
    expect(noBg(parseLive(fx("done-suggestion")))).toEqual({
      ...EMPTY_LIVE,
      done: { verb: "Churned", durationSec: 28, at: "12:54 PM" },
      suggestion: "드라이브에서 악보 찾아봐",
      tips: ["✔ Update installed", "Restart to apply"],
    });
  });

  it("done-suggestion-narrow: 73칸 폭, 앞 글자만 따로 SGR, 안내 줄 앞 공백 34칸", () => {
    expect(noBg(parseLive(fx("done-suggestion-narrow")))).toEqual({
      ...EMPTY_LIVE,
      done: { verb: "Brewed", durationSec: 282, at: "7:41 AM" },
      suggestion: "좋아 휴대폰에서 확인해볼게",
      tips: ["✔ Update installed", "Restart to apply"],
    });
  });

  it("waiting-background-suggestion: 기다림 줄은 busy(M2) — 추천은 숨김, 아래 에이전트 목록은 무시", () => {
    expect(noBg(parseLive(fx("waiting-background-suggestion")))).toEqual({
      ...EMPTY_LIVE,
      busy: true,
      waitingAgents: 2,
      tips: ["✔ Update installed", "Restart to apply"],
    });
  });

  it("idle-prev-prompt: 대화 영역 ❯ 줄에서 멈춘다(그 위 날짜 붙은 지난 완료 줄을 안 읽음), 빈 입력 상자", () => {
    expect(noBg(parseLive(fx("idle-prev-prompt")))).toEqual({ ...EMPTY_LIVE, tips: ["✔ Update installed", "Restart to apply"] });
  });

  it("idle-done-autoupdating: 영어 아닌 글자가 든 동사(Sautéed), 안내 줄 끝이 …", () => {
    expect(noBg(parseLive(fx("idle-done-autoupdating")))).toEqual({
      ...EMPTY_LIVE,
      done: { verb: "Sautéed", durationSec: 10, at: "1:08 PM" },
      tips: ["Auto-updating…"],
    });
  });

  it("done-background-running: 완료 줄 꼬리(· 2 shells, 1 monitor still running)는 at 에 섞지 않는다(M1)", () => {
    expect(parseLive(fx("done-background-running"))).toEqual({
      ...EMPTY_LIVE,
      done: { verb: "Churned", durationSec: 896, at: "7:58 AM" },
      tips: ["✔ Update installed", "Restart to apply"],
      bgCount: { shells: 2, monitors: 1 },
      mode: "auto",
    });
  });
  it("권한 모드(11-10): 입력 상자 아래 상태 줄에서 — 실측 화면은 auto, manual 줄이면 default, 줄이 없으면 칸 없음", () => {
    expect(parseLive(fx("working")).mode).toBe("auto");
    expect(parseLive(`✻ Baked for 5s\n${TOP}\n❯\xa0\n${TOP}\n  ⏸ manual mode on · ← 2 agents`).mode).toBe("default");
    expect(parseLive(`✻ Baked for 5s\n${TOP}\n❯\xa0\n${TOP}\n  ⏸ plan mode on (shift+tab to cycle)`).mode).toBe("plan");
    expect(parseLive(`✻ Baked for 5s\n${TOP}\n❯\xa0\n${TOP}`).mode).toBeUndefined();
  });

  it("도는 쉘·모니터 수(2026-11-02): 입력 상자 아래 줄이 완료 줄 꼬리보다 앞선다, 글이 없으면 칸 없음", () => {
    expect(bgCountOf("⏵⏵ auto mode on · 2 shells, 1 monitor · ← 2 agents")).toEqual({ shells: 2, monitors: 1 });
    expect(bgCountOf("1 shell still running")).toEqual({ shells: 1, monitors: 0 });
    expect(bgCountOf("3 monitors")).toEqual({ shells: 0, monitors: 3 });
    expect(bgCountOf("Ran 2 shell commands")).toBeNull();
    expect(bgCountOf("⏵⏵ auto mode on (shift+tab to cycle) · ← 2 agents")).toBeNull();
    const below = parseLive(`✻ Baked for 5s · done 2:04 PM · 2 shells still running\n${TOP}\n❯\xa0\n${TOP}\n  ⏵⏵ auto mode on · 1 shell`);
    expect(below.bgCount).toEqual({ shells: 1, monitors: 0 });
    // 모드 줄은 보이는데 수가 없으면 0(완료 줄 꼬리의 지난 수보다 앞선다)
    expect(parseLive(fx("working")).bgCount).toEqual({ shells: 0, monitors: 0 });
    expect(parseLive(`✻ Baked for 5s · done 2:04 PM · 2 shells still running\n${TOP}\n❯\xa0\n${TOP}\n  ⏵⏵ auto mode on`).bgCount).toEqual({ shells: 0, monitors: 0 });
    expect(parseLive(`✻ Baked for 5s · done 2:04 PM · 2 shells still running\n${TOP}\n❯\xa0\n${TOP}`).bgCount).toEqual({ shells: 2, monitors: 0 });
  });

  it("견본 결과는 모두 스키마를 지킨다", () => {
    for (const n of ["working", "done-suggestion", "done-suggestion-narrow", "waiting-background-suggestion", "idle-prev-prompt", "idle-done-autoupdating", "done-background-running"]) {
      expect(LiveState.safeParse(parseLive(fx(n))).success).toBe(true);
    }
  });
});

describe("경계 사례(원문 9절 L4)", () => {
  it("테두리 두 줄이 없으면 모두 없음", () => {
    expect(noBg(parseLive(""))).toEqual(EMPTY_LIVE);
    expect(noBg(parseLive(`✽ Wrangling… (12s)\n${TOP}\n❯\xa0${dim("추천")}`))).toEqual(EMPTY_LIVE);
    expect(noBg(parseLive("아무 글\n둘째 줄"))).toEqual(EMPTY_LIVE);
  });

  it("진행 줄 없음 → busy false", () => {
    const r = parseLive(screen(["⏺ 다 했습니다.", ""]));
    expect(r.busy).toBe(false);
    expect(r.verb).toBeNull();
    expect(r.done).toBeNull();
  });

  it("흐리지 않은 입력(사용자가 터미널에 친 글)은 추천이 아니다 — 한 글자라도 안 흐리면", () => {
    expect(parseLive(screen([], ["❯\xa0터미널에 직접 친 글"])).suggestion).toBeNull();
    expect(parseLive(screen([], [`❯\xa0${dim("흐린 앞")}안 흐린 끝`])).suggestion).toBeNull();
    expect(parseLive(screen([], [`❯\xa0${dim("모두 흐림")}`])).suggestion).toBe("모두 흐림");
  });

  it("대화 영역의 ❯ 줄은 입력 상자가 아니다 — 그 위 지난 완료 줄도 읽지 않는다", () => {
    const prev = `${E}[0m${E}[38;2;153;153;153m${E}[48;2;55;55;55m❯${E}[0m${E}[48;2;55;55;55m ${E}[0m${dim("예전 지시")}`;
    const r = parseLive(screen([grey("✻ Baked for 55s · done 2:04 PM"), "", prev, "  ⎿  Interrupted · What should Claude do instead?", ""]));
    expect(r.done).toBeNull();
    expect(r.busy).toBe(false);
    expect(r.suggestion).toBeNull();
  });

  it("토큰 없는 진행 줄, 괄호 없는 진행 줄, ... 로 끝나는 동사", () => {
    expect(parseLive(screen([grey("✶ Wrangling… (12s)")]))).toMatchObject({ busy: true, verb: "Wrangling", elapsedSec: 12, tokens: null });
    expect(parseLive(screen([grey("✻ Thinking…")]))).toMatchObject({ busy: true, verb: "Thinking", elapsedSec: null, tokens: null });
    expect(parseLive(screen([grey("* Pondering... (↓ 1.2k tokens)")]))).toMatchObject({ busy: true, verb: "Pondering", elapsedSec: null, tokens: "↓ 1.2k" });
  });

  it("시간 형식 12s · 1m 34s · 1h 2m · 1d 2h, 거꾸로·같은 단위 두 번은 모르는 값", () => {
    expect(durationSeconds("12s")).toBe(12);
    expect(durationSeconds("1m 34s")).toBe(94);
    expect(durationSeconds("1h 2m")).toBe(3720);
    expect(durationSeconds("1d 2h")).toBe(93_600);
    expect(durationSeconds("3s 1m")).toBeNull();
    expect(durationSeconds("1m 2m")).toBeNull();
    expect(durationSeconds("")).toBeNull();
    expect(parseLive(screen([grey("✽ Wrangling… (1m 34s · ↓ 4.1k tokens)")]))).toMatchObject({ elapsedSec: 94, tokens: "↓ 4.1k" });
    expect(parseLive(screen([grey("✽ Wrangling… (1h 2m · ↓ 4.1k tokens)")]))).toMatchObject({ elapsedSec: 3720 });
    // 거꾸로면 시간만 없음(진행 줄인 것은 맞다)
    expect(parseLive(screen([grey("✽ Wrangling… (3s 1m · ↓ 4.1k tokens)")]))).toMatchObject({ busy: true, elapsedSec: null, tokens: "↓ 4.1k" });
    // 완료 줄 시간이 거꾸로면 완료 줄로 치지 않는다
    expect(parseLive(screen([grey("✻ Baked for 3s 1m · done 2:04 PM")])).done).toBeNull();
    expect(parseLive(screen([grey("✻ Baked for 1h 2m")])).done).toEqual({ verb: "Baked", durationSec: 3720, at: null });
  });

  it("색 SGR 안의 2 는 흐림이 아니다(38;2;r;g;b · 38;5;n · 48·58) — 사용자 입력이 추천으로 보이지 않게", () => {
    const typed = `❯\xa0${E}[38;2;2;2;2m글${E}[48;5;2m자${E}[58;2;10;2;2m들${E}[0m`;
    expect(parseLive(screen([], [typed])).suggestion).toBeNull();
    // 한 SGR 안에 흐림과 색이 섞여도 흐림은 읽는다
    expect(parseLive(screen([], [`❯\xa0${E}[2;38;2;153;153;153m흐린 글${E}[0m`])).suggestion).toBe("흐린 글");
    // 22 와 빈 SGR 은 흐림 끝
    expect(parseLive(screen([], [`❯\xa0${E}[2m흐림${E}[22m안흐림`])).suggestion).toBeNull();
    expect(parseLive(screen([], [`❯\xa0${E}[2m흐림${E}[m안흐림`])).suggestion).toBeNull();
  });

  it("흐림은 줄을 넘어 이어진다(여러 줄 추천은 공백 하나로)", () => {
    expect(parseLive(screen([], [`❯\xa0${E}[2m첫 줄`, `  둘째   줄${E}[0m`])).suggestion).toBe("첫 줄 둘째 줄");
    const c = ansiCells(`${E}[2m가\n나${E}[0m다`);
    expect(c.map((l) => l.map((x) => `${x.ch}${x.dim ? "·" : ""}`).join(""))).toEqual(["가·", "나·다"]);
  });

  it("작업 중(busy)에는 추천이 없다, 자리 표시 Try \"…\" 는 추천이 아니다", () => {
    expect(parseLive(screen([grey("✽ Wrangling… (5s)")], [`❯\xa0${dim("흐린 글")}`])).suggestion).toBeNull();
    expect(parseLive(screen([], [`❯\xa0${dim('Try "fix lint errors"')}`])).suggestion).toBeNull();
  });

  it("추천이 1000자를 넘으면 버린다", () => {
    expect(parseLive(screen([], [`❯\xa0${dim("가".repeat(LIVE_SUGGESTION_MAX))}`])).suggestion).toHaveLength(LIVE_SUGGESTION_MAX);
    expect(parseLive(screen([], [`❯\xa0${dim("가".repeat(LIVE_SUGGESTION_MAX + 1))}`])).suggestion).toBeNull();
  });

  it("제어 문자·글 방향 글자는 버린다", () => {
    const r = parseLive(screen([], [`❯\xa0${dim("앞‮뒤⁦끝\x07")}`]));
    expect(r.suggestion).toBe("앞뒤끝");
    expect(parseLive(screen([grey("✽ Wr‏angling… (5s)")])).verb).toBe("Wrangling");
  });

  it("진행 줄은 위 테두리에서 30줄 안에서만 찾는다", () => {
    const far = [grey("✽ Wrangling… (5s)"), ...Array.from({ length: 30 }, (_, i) => `  할 일 ${i}`)];
    expect(parseLive(screen(far)).busy).toBe(false);
    expect(parseLive(screen(far.slice(0, 30))).busy).toBe(true);
  });

  it("진행 줄과 입력 상자 사이의 할 일 목록·Tip 줄은 넘어간다", () => {
    const r = parseLive(screen([grey("✢ Billowing… (2m 3s · ↓ 9k tokens)"), "  ⎿  ☐ 시험 고치기", "     ☒ 계획 쓰기", grey("  ⎿  Tip: Use /btw …")]));
    expect(r).toMatchObject({ busy: true, verb: "Billowing", elapsedSec: 123, tokens: "↓ 9k" });
  });

  it("대화 영역 ⏺ … 23s… 줄은 진행 줄이 아니다(앞 글자가 다름)", () => {
    expect(parseLive(screen([`${E}[38;2;153;153;153m⏺${E}[0m Calling claude-in-chrome 4 times · 23s…`])).busy).toBe(false);
  });
});

describe("계획 M1·M2", () => {
  it("M1 ❯ 뒤 NBSP 는 공백 — 흐림 시작 앞에 있어도 추천을 잡는다", () => {
    expect(parseLive(screen([], [`❯\xa0${E}[0m${E}[2m추천 글${E}[0m`])).suggestion).toBe("추천 글");
    expect(parseLive(screen([], [`❯ ${dim("보통 공백도")}`])).suggestion).toBe("보통 공백도");
  });

  it("M1 완료 줄 꼬리는 버리고, 날짜가 붙은 시각은 글 그대로", () => {
    expect(parseLive(screen([grey("✻ Cooked for 2m 5s · done Thursday, Oct 15 at 3:15 PM")])).done).toEqual({
      verb: "Cooked",
      durationSec: 125,
      at: "Thursday, Oct 15 at 3:15 PM",
    });
    expect(parseLive(screen([grey("✻ Churned for 14m 56s · done 7:58 AM · 2 shells, 1 monitor still running")])).done).toEqual({
      verb: "Churned",
      durationSec: 896,
      at: "7:58 AM",
    });
    expect(parseLive(screen([grey("✻ Churned for 5s · 1 shell still running")])).done).toEqual({ verb: "Churned", durationSec: 5, at: null });
  });

  it("M1 동사는 \\p{L}(Sautéed · 조합형 é), 여러 낱말 완료 동사", () => {
    expect(parseLive(screen([grey("✻ Sautéed… (3s)")])).verb).toBe("Sautéed");
    expect(parseLive(screen([grey("✻ Sautéed… (3s)")])).verb).toBe("Sautéed");
    expect(parseLive(screen([grey("✻ Worked hard for 9s")])).done).toEqual({ verb: "Worked hard", durationSec: 9, at: null });
  });

  it("M2 기다림 줄: busy, waitingAgents, 동사 없음, 추천 숨김", () => {
    const line = `${grey("✻")} ${grey("Waiting for ")}${E}[1m${E}[38;2;153;153;153m1${E}[0m${grey(" background agent to finish")}`;
    expect(noBg(parseLive(screen([line], [`❯\xa0${dim("추천")}`])))).toEqual({ ...EMPTY_LIVE, busy: true, waitingAgents: 1 });
  });

  it("안내 줄: 앞 공백 10칸 이상일 때만, ` · ` 로 나눔, 진행·완료 줄로 쓴 줄은 안내 줄이 아니다", () => {
    expect(parseLive(screen([HINT])).tips).toEqual(["✔ Update installed", "Restart to apply"]);
    expect(parseLive(screen([`${" ".repeat(9)}new task? /clear to save 164.2k tokens`])).tips).toEqual([]);
    expect(parseLive(screen([`${" ".repeat(20)}new task? /clear to save 164.2k tokens · ✔ Update installed`])).tips).toEqual([
      "new task? /clear to save 164.2k tokens",
      "✔ Update installed",
    ]);
    // 오른쪽 정렬된 완료 줄처럼 보여도 완료 줄로 쓰면 안내 줄이 아니다
    expect(parseLive(screen([`${" ".repeat(20)}✻ Baked for 5s`])).tips).toEqual([]);
  });

  it("모르는 모양은 null — 지어내지 않는다", () => {
    expect(noBg(parseLive(screen(["1. Yes", "2. No"])))).toEqual(EMPTY_LIVE);
    expect(parseLive(screen([grey("✽ " + "W".repeat(61) + "… (5s)")]))).toMatchObject({ busy: true, verb: null });
  });
});

describe("relay 프로토콜 live·live.result(caps cc.live)", () => {
  const live = parseLive(fx("working"));
  it("live 명령은 cmdId·pane 만", () => {
    expect(CoreToRelay.parse({ t: "live", cmdId: "c1", pane: "w1:p1" })).toEqual({ t: "live", cmdId: "c1", pane: "w1:p1" });
    expect(CoreToRelay.safeParse({ t: "live", cmdId: "c1", pane: "" }).success).toBe(false);
  });
  it("live.result 는 해석한 값만 — 화면 원문 같은 모르는 필드는 버린다, 상한을 넘으면 메시지째 거절", () => {
    expect(RELAY_CAPS).toContain(CAP_LIVE);
    expect(CAP_LIVE).toBe("cc.live");
    const m = RelayToCore.parse({ t: "live.result", cmdId: "c1", ok: true, live: { ...live, screen: "원문" }, screen: "원문" });
    expect(JSON.stringify(m)).not.toContain("원문");
    expect(m).toEqual({ t: "live.result", cmdId: "c1", ok: true, live });
    expect(RelayToCore.safeParse({ t: "live.result", cmdId: "c1", ok: true, live: { ...live, verb: "W".repeat(61) } }).success).toBe(false);
    expect(RelayToCore.safeParse({ t: "live.result", cmdId: "c1", ok: true, live: { ...live, tokens: 4100 } }).success).toBe(false);
    expect(RelayToCore.safeParse({ t: "live.result", cmdId: "c1", ok: true, live: { ...live, tips: Array(11).fill("a") } }).success).toBe(false);
    expect(RelayToCore.parse({ t: "live.result", cmdId: "c2", ok: false, error: "Claude Code 화면이 아닙니다" })).toMatchObject({ ok: false });
  });
});

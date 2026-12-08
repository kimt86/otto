// 코드 세션 모델 바꾸기(2026-11-10): 가짜 pane 으로 차례 확인 — 선택 창 줄 모양은 shared fixtures/cc-model(2.1.321 실측)과 같게
import { describe, expect, it } from "vitest";
import { switchModel, type ModelPane } from "./model-switch.ts";

// 실측(11-12, 2.1.322): 같은 종류에 판이 여럿 — 옛 판(Fable 5.1 …)은 「▸ More models」 아래 접혀 있다(SHOWN 개까지가 보이는 줄)
const ROWS = ["Default (recommended)", "Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Fable 5.1", "Haiku 4.5"];
const SHOWN = 5;
const T = { waitMs: 200, pollMs: 5 };

/** Claude Code 흉내: /model → 선택 창, down/up/s/enter/esc. warm 이면 s 뒤 확인 창 */
function fakePane(o: { current: number; warm?: boolean; noPicker?: boolean; stuck?: boolean; narrow?: boolean; lagOnce?: boolean }) {
  let lag = !!o.lagOnce;
  let mode: "idle" | "picker" | "confirm" | "done" = "idle";
  // 커서 자리: 0~4 보이는 줄, 5 = More 줄, 6~ 펼친 줄(펼쳐야 보임). 지금 모델이 옛 판이면 처음부터 펼쳐져 있다(실측)
  let cursor = o.current < SHOWN ? o.current : o.current + 1;
  let expanded = o.current >= SHOWN;
  const atMore = () => cursor === SHOWN;
  const rowIndex = (pos: number) => (pos < SHOWN ? pos : pos - 1);
  const maxPos = () => (expanded ? ROWS.length : SHOWN);
  let chosen = "";
  const keys: string[] = [];
  const prompts: string[] = [];
  const picker = () => {
    const line = (i: number) => `   ${rowIndex(cursor) === i && !atMore() ? "❯" : " "} ${i + 1}.  ${ROWS[i]}${i === o.current ? " ✔" : ""}              설명`;
    const visible = (i: number) => !o.narrow || Math.abs(i - rowIndex(cursor)) <= 1;
    const top = ROWS.slice(0, SHOWN).map((_, i) => i).filter(visible).map(line);
    const more = `   ${atMore() ? "❯" : " "} ${expanded ? "▾" : "▸"}   More models`;
    const rest = expanded ? ROWS.slice(SHOWN).map((_, k) => SHOWN + k).filter(visible).map(line) : [];
    const hint = atMore() ? [`   Enter to ${expanded ? "collapse" : "expand"} · Esc to cancel`] : o.narrow ? ["   Enter to set as default · s to use this session", "   only · Esc to cancel"] : ["   Enter to set as default · s to use this session only · Esc to cancel"];
    return ["   Select model", "   Switch between Claude models. Your pick becomes the default for new sessions.", "", ...top, ...(o.narrow && !expanded ? ["      … +4 models"] : []), more, ...rest, "", ...hint].join("\n");
  };
  const io: ModelPane = {
    async prompt(_p, text) {
      prompts.push(text);
      if (text === "/model" && !o.noPicker) mode = "picker";
    },
    async sendKeys(_p, ks) {
      for (const k of ks) {
        keys.push(k);
        if (mode === "picker" && !o.stuck && k === "down") cursor = Math.min(maxPos(), cursor + 1);
        else if (mode === "picker" && !o.stuck && k === "up") cursor = Math.max(0, cursor - 1);
        else if (mode === "picker" && k === "enter" && atMore()) expanded = !expanded;
        else if (mode === "picker" && k === "enter") throw new Error("Enter 는 기본값까지 바꾼다 — 보내면 안 된다");
        else if (mode === "picker" && k === "s" && !atMore()) {
          chosen = ROWS[rowIndex(cursor)]!;
          mode = o.warm ? "confirm" : "done";
        } else if (mode === "confirm" && k === "enter") mode = "done";
        else if (k === "esc") mode = "idle";
      }
    },
    async readVisible() {
      if (mode === "picker") return picker();
      if (mode === "confirm") return `   Switch model?\n   Your next response will be slower\n\n   ❯ 1. Yes, switch to ${chosen}\n     2. No, go back`;
      if (mode === "done" && lag) {
        lag = false;
        // s 직후 한 번: 창은 닫혔지만 새 결과 줄이 아직 — 앞서 바꾼 결과만 보인다
        return `❯ /model\n  ⎿  Set model to Sonnet 5.5 for this session only\n\n❯ `;
      }
      if (mode === "done") return `❯ /model sonnet\n  ⎿  Set model to Sonnet 5.5 and saved as your default for new sessions\n\n❯ /model\n  ⎿  Set model to ${chosen} for this session only\n\n❯ `;
      return "❯ ";
    },
  };
  return { io, keys, prompts };
}

describe("모델 바꾸기 차례(그 세션만)", () => {
  it("답에 선택 창에서 본 종류별 줄 이름을 싣는다(시트 버전 — 11-10)", async () => {
    const f = fakePane({ current: 1 });
    const r = await switchModel(f.io, "p1", "sonnet", T);
    expect(r.ok && r.labels.length).toBeGreaterThan(0);
    expect(r.ok && r.labels.every((l) => /^(Opus|Fable|Sonnet|Haiku) \d/.test(l))).toBe(true);
    // 판 줄 전부(창 순서, 11-12)
    expect(r.ok && r.rows).toEqual(["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"]);
  });
  it("판 이름으로 고르기(11-12): 지금 Fable 5.1 인데 종류 fable 만 주면 그대로지만, label 「Fable 5.2」를 주면 그 줄로 간다", async () => {
    // 지금 Fable 5.1(옛 판 — 창은 펼쳐진 채 뜸): 종류만 주면 그대로, 판 이름을 주면 위로 네 칸(More 줄 지나) → Fable 5.2
    const same = fakePane({ current: 5 });
    expect(await switchModel(same.io, "p1", "fable", T)).toMatchObject({ ok: true, model: "Fable 5.1", changed: false });
    const f = fakePane({ current: 5 });
    expect(await switchModel(f.io, "p1", "fable", T, "Fable 5.2")).toMatchObject({ ok: true, model: "Fable 5.2", changed: true });
    expect(f.keys).toEqual(["up", "up", "up", "up", "s"]);
    expect(f.io && (await switchModel(fakePane({ current: 5 }).io, "p1", "fable", T, "Fable 5.2"))).toMatchObject({ ok: true });
    // 판 이름 「Fable 5.1」을 Opus 5.5 에서: 접힌 「More models」까지 내려가 Enter(펼침) → 한 칸 더 → s
    const g = fakePane({ current: 1 });
    expect(await switchModel(g.io, "p1", "fable", T, "Fable 5.1")).toMatchObject({ ok: true, model: "Fable 5.1", changed: true });
    expect(g.keys).toEqual(["down", "down", "down", "down", "enter", "down", "s"]);
    expect(g.io && true).toBe(true);
    // 좁은 칸(두 줄만 보임)에서도 한 칸씩 찾아간다
    const n = fakePane({ current: 1, narrow: true });
    expect(await switchModel(n.io, "p1", "fable", T, "Fable 5.1")).toMatchObject({ ok: true, model: "Fable 5.1" });
    // 펼친 뒤 답의 rows 에 옛 판 줄도 들어간다
    const h2 = fakePane({ current: 1 });
    const r2 = await switchModel(h2.io, "p1", "haiku", T, "Haiku 4.5");
    expect(r2.ok && r2.rows).toEqual(["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Fable 5.1", "Haiku 4.5"]);
    // 없는 판 이름이면 Esc 로 닫고 까닭
    const x = fakePane({ current: 1 });
    expect(await switchModel(x.io, "p1", "fable", T, "Fable 9")).toMatchObject({ ok: false, error: expect.stringContaining("Fable 9") });
    expect(x.keys.at(-1)).toBe("esc");
  });
  it("Opus → Sonnet: /model, 아래 두 번, s — Enter 는 쓰지 않는다", async () => {
    const f = fakePane({ current: 1 });
    expect(await switchModel(f.io, "p1", "sonnet", T)).toMatchObject({ ok: true, model: "Sonnet 5.5", changed: true });
    expect(f.prompts).toEqual(["/model"]);
    expect(f.keys).toEqual(["down", "down", "s"]);
  });
  it("Haiku → Opus 는 위로 세 번", async () => {
    const f = fakePane({ current: 4 });
    expect(await switchModel(f.io, "p1", "opus", T)).toMatchObject({ ok: true, model: "Opus 5.5" });
    expect(f.keys).toEqual(["up", "up", "up", "s"]);
  });
  it("좁은 칸이라 목록이 두 줄만 보이면 한 칸씩 옮기며 찾는다(실측 54칸)", async () => {
    const f = fakePane({ current: 1, narrow: true });
    expect(await switchModel(f.io, "p1", "haiku", T)).toMatchObject({ ok: true, model: "Haiku 5.5", changed: true });
    expect(f.keys).toEqual(["down", "down", "down", "s"]);
  });
  it("앞서 바꾼 결과 줄(다른 모델)이 남아 있어도 이번 결과로 읽지 않는다(실측)", async () => {
    const f = fakePane({ current: 3, lagOnce: true });
    expect(await switchModel(f.io, "p1", "haiku", T)).toMatchObject({ ok: true, model: "Haiku 5.5", changed: true });
  });
  it("대화 도중(확인 창)이면 Yes 줄에서 Enter 한 번", async () => {
    const f = fakePane({ current: 1, warm: true });
    expect(await switchModel(f.io, "p1", "fable", T)).toMatchObject({ ok: true, model: "Fable 5.2", changed: true });
    expect(f.keys).toEqual(["down", "s", "enter"]);
  });
  it("이미 그 모델이면 Esc 로 창만 닫는다", async () => {
    const f = fakePane({ current: 3 });
    expect(await switchModel(f.io, "p1", "sonnet", T)).toMatchObject({ ok: true, model: "Sonnet 5.5", changed: false });
    expect(f.keys).toEqual(["esc"]);
  });
  it("선택 창이 안 뜨면 Esc 를 보내지 않는다(일하는 세션을 멈추지 않게)", async () => {
    const f = fakePane({ current: 1, noPicker: true });
    const r = await switchModel(f.io, "p1", "sonnet", T);
    expect(r.ok).toBe(false);
    expect(f.keys).toEqual([]);
  });
  it("커서가 안 움직이면 s 를 누르지 않고 Esc 로 닫는다", async () => {
    const f = fakePane({ current: 1, stuck: true });
    const r = await switchModel(f.io, "p1", "haiku", T);
    expect(r).toMatchObject({ ok: false, error: "Haiku 줄로 옮기지 못했습니다" });
    expect(f.keys).toEqual(["down", "down", "down", "esc"]);
  });
});

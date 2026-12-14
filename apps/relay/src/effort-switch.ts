// 코드 세션 effort 바꾸기(2026-11-12, @otto/shared cc-effort.ts): 그 세션만.
// 차례: `/effort`(이름 없이) → 슬라이더 → ←/→ 로 그 단계까지(옮길 때마다 ▲ 가 옮겨졌는지 다시 읽음) → ▲ 가 그 단계인지 보고 `s`
//       → 슬라이더가 닫히고 「Set effort level to X (this session only)」 를 보고 끝.
// 슬라이더가 안 뜨면 Esc 를 보내지 않는다(세션이 일하는 중이면 Esc 가 하던 일을 멈춘다). 창이 뜬 뒤 막히면 Esc 로 창을 닫고 까닭을 돌려준다.
// Enter 는 쓰지 않는다 — 슬라이더의 Enter 는 그 모델의 기본값(settings.json modelSettings)까지 바꾼다.
import { effortSessionResult, isEffortSlider, parseEffortSlider, type EffortLevel } from "@otto/shared";
import type { ModelPane, ModelTiming } from "./model-switch.ts";
import { t as tr } from "./i18n.ts";

/**
 * openMs: `/effort` 뒤 슬라이더가 처음 뜨기를 기다리는 시간. 다시 띄운 직후(큰 대화 기록을 읽는 중)에는 5초 넘게 걸린다 —
 * 2026-11-18 some-photo(기록 118MB): 5초 안에 안 떠 실패로 끝났는데 창은 그 뒤에 떴고, 23초 뒤 사용자가 보낸 글이 열린 창에 들어가 사라졌다.
 */
export type EffortTiming = ModelTiming & { openMs?: number };
const TIMING: EffortTiming = { waitMs: 5000, pollMs: 150, openMs: 20_000 };

export type EffortSwitchResult = { ok: true; level: EffortLevel; changed: boolean } | { ok: false; error: string };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function switchEffort(io: ModelPane, pane: string, level: EffortLevel, t: EffortTiming = TIMING): Promise<EffortSwitchResult> {
  const until = async <T>(pick: (screen: string) => T | null, waitMs = t.waitMs): Promise<T | null> => {
    const end = Date.now() + waitMs;
    for (;;) {
      const v = pick(await io.readVisible(pane));
      if (v !== null) return v;
      if (Date.now() >= end) return null;
      await sleep(t.pollMs);
    }
  };
  const close = async (error: string): Promise<EffortSwitchResult> => {
    // 창이 아직 떠 있을 때만 Esc(창이 이미 닫혔으면 Esc 가 세션 쪽으로 간다)
    const s = await io.readVisible(pane).catch(() => "");
    if (isEffortSlider(s)) await io.sendKeys(pane, ["esc"]).catch(() => {});
    return { ok: false, error };
  };

  await io.prompt(pane, "/effort");
  const first = await until(parseEffortSlider, Math.max(t.waitMs, t.openMs ?? 0));
  if (!first) return { ok: false, error: tr("relay.effortNoPicker") };
  if (!first.levels.includes(level)) return close(tr("relay.effortLevelUnavailable", { level }));
  const was = first.level;
  let cur = first.level;
  // 한 칸씩 옮기고 ▲ 가 옮겨졌는지 본다(키가 빠지거나 겹쳐도 단계를 잃지 않게)
  for (let moves = 0; cur !== level; moves++) {
    if (moves >= first.levels.length) return close(tr("relay.effortMoveFailed", { level }));
    const right = first.levels.indexOf(level) > first.levels.indexOf(cur);
    await io.sendKeys(pane, [right ? "right" : "left"]);
    const before = cur;
    const next = await until((sc) => {
      const r = parseEffortSlider(sc);
      return r && r.level !== before ? r.level : null;
    });
    if (!next) return close(tr("relay.effortMoveFailed", { level }));
    cur = next;
  }
  await io.sendKeys(pane, ["s"]);
  // 결과는 창이 닫히고 고른 단계의 「this session only」 일 때만(창이 떠 있는 동안엔 앞서 바꾼 결과 줄이 남아 있다)
  const done = await until((s) => (isEffortSlider(s) ? null : effortSessionResult(s) === level ? level : null));
  if (!done) return close(tr("relay.effortNoConfirm"));
  return { ok: true, level: done, changed: was !== level };
}

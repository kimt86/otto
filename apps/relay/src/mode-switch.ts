// 코드 세션 권한 모드 바꾸기(2026-11-10, @otto/shared cc-mode.ts): Shift+Tab(ESC [ Z, pane.send_text — herdr 의 shift+tab 키는 그냥 Tab)을
// 한 번 보내고 상태 줄 모드가 바뀌기를 기다리기를, 그 모드가 될 때까지(한 바퀴 돌면 멈춤). 모드를 못 읽으면(허락 창 등) 누르지 않는다 — 그 창의 Shift+Tab 은 허락이다.
// 못 가면 처음 모드로 되돌린다: 지나던 모드(편집 자동 허용 등)에 남지 않게.
import { MODE_LABEL, MODE_MAX_PRESSES, modeOfScreen, SHIFT_TAB, type PermissionMode, type SettableMode } from "@otto/shared";
import { t as tr } from "./i18n.ts";

export interface ModePane {
  sendText(pane: string, text: string): Promise<void>;
  readVisible(pane: string): Promise<string>;
}

export interface ModeTiming {
  /** 한 번 누른 뒤 모드가 바뀌기를 기다리는 최대 시간 */
  waitMs: number;
  pollMs: number;
  /** 되돌리기 전에 가린 창이 닫히기를 기다리는 최대 시간(core 는 답을 30초 기다린다) */
  clearMs: number;
}
const TIMING: ModeTiming = { waitMs: 3000, pollMs: 120, clearMs: 8000 };

/** absent: 한 바퀴를 다 돌았는데 그 모드가 없었다 */
export type ModeSwitchResult = { ok: true; mode: PermissionMode; changed: boolean } | { ok: false; error: string; mode?: PermissionMode; absent?: true };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function switchMode(io: ModePane, pane: string, target: SettableMode, t: ModeTiming = TIMING): Promise<ModeSwitchResult> {
  /** ok 인 모드가 보일 때까지. 끝내 아니면 마지막에 본 것 */
  const until = async (ms: number, ok: (m: PermissionMode) => boolean): Promise<PermissionMode | null> => {
    const end = Date.now() + ms;
    for (;;) {
      const m = modeOfScreen(await io.readVisible(pane));
      if ((m && ok(m)) || Date.now() >= end) return m;
      await sleep(t.pollMs);
    }
  };
  /** 한 번 누른 뒤의 모드. 안 바뀌었으면 before 그대로, 못 읽으면 null */
  const press = async (before: PermissionMode): Promise<PermissionMode | null> => {
    await io.sendText(pane, SHIFT_TAB);
    return until(t.waitMs, (m) => m !== before);
  };

  const start = modeOfScreen(await io.readVisible(pane));
  if (!start) return { ok: false, error: tr("relay.modeUnreadable") };
  if (start === target) return { ok: true, mode: start, changed: false };

  const passed = new Set<PermissionMode>([start]);
  let cur: PermissionMode | null = start;
  let around = false;
  for (let i = 0; i < MODE_MAX_PRESSES && cur && !around; i++) {
    const next = await press(cur);
    if (next === target) return { ok: true, mode: next, changed: true };
    if (next === cur) break;
    around = next !== null && passed.has(next);
    if (next) passed.add(next);
    cur = next;
  }

  // 되돌린다. 처음 모드가 순환에 없으면(don't ask) 수동에 둔다
  const home: PermissionMode = around && cur !== start ? "default" : start;
  cur ??= await until(t.clearMs, () => true);
  for (let i = 0; i < MODE_MAX_PRESSES && cur && cur !== home; i++) {
    const next = await press(cur);
    if (next === cur) break;
    cur = next;
  }
  if (!cur) return { ok: false, error: tr("relay.modeLeftUnknown", { start: MODE_LABEL[start] }) };
  if (around) return { ok: false, error: tr("relay.modeNotReached", { target: MODE_LABEL[target], now: MODE_LABEL[cur] }), mode: cur, absent: true };
  if (cur !== start) return { ok: false, error: tr("relay.modeLeft", { now: MODE_LABEL[cur], start: MODE_LABEL[start] }), mode: cur };
  return { ok: false, error: tr("relay.modeUnchanged"), mode: cur };
}

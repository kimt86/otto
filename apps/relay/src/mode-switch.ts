// 코드 세션 권한 모드 바꾸기(2026-11-10, @otto/shared cc-mode.ts): Shift+Tab(ESC [ Z, pane.send_text — herdr 의 shift+tab 키는 그냥 Tab)을
// 한 번 보내고 상태 줄 모드가 바뀌기를 기다리기를, 그 모드가 될 때까지(최대 MODE_MAX_PRESSES 번, 한 바퀴 돌아 처음 모드면 멈춤). 지금 모드를 못 읽으면(창이 떠 있음 등) 아무것도 보내지 않는다.
import { MODE_LABEL, MODE_MAX_PRESSES, modeOfScreen, SHIFT_TAB, type PermissionMode, type SettableMode } from "@otto/shared";

export interface ModePane {
  sendText(pane: string, text: string): Promise<void>;
  readVisible(pane: string): Promise<string>;
}

export interface ModeTiming {
  /** 한 번 누른 뒤 모드가 바뀌기를 기다리는 최대 시간 */
  waitMs: number;
  pollMs: number;
}
const TIMING: ModeTiming = { waitMs: 3000, pollMs: 120 };

export type ModeSwitchResult = { ok: true; mode: PermissionMode; changed: boolean } | { ok: false; error: string; mode?: PermissionMode };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function switchMode(io: ModePane, pane: string, target: SettableMode, t: ModeTiming = TIMING): Promise<ModeSwitchResult> {
  let cur = modeOfScreen(await io.readVisible(pane));
  if (!cur) return { ok: false, error: "화면에서 지금 모드를 읽지 못했습니다 — 창이 떠 있으면 먼저 닫아 주세요" };
  if (cur === target) return { ok: true, mode: cur, changed: false };
  const start: PermissionMode = cur;
  for (let i = 0; i < MODE_MAX_PRESSES; i++) {
    const before: PermissionMode = cur;
    await io.sendText(pane, SHIFT_TAB);
    const end = Date.now() + t.waitMs;
    let next: PermissionMode | null = null;
    for (;;) {
      next = modeOfScreen(await io.readVisible(pane));
      if (next && next !== before) break;
      if (Date.now() >= end) break;
      await sleep(t.pollMs);
    }
    if (!next || next === before) return { ok: false, error: "Shift+Tab 을 보냈지만 모드가 바뀌지 않았습니다 — 세션 화면을 확인해 주세요", mode: before };
    cur = next;
    if (cur === target) return { ok: true, mode: cur, changed: true };
    // 한 바퀴 돌아 처음 모드로 돌아왔으면 그 모드는 돌이에 없다(처음 모드 그대로 두고 멈춤)
    if (cur === start) break;
  }
  return { ok: false, error: `${MODE_LABEL[target]} 모드로 가지 못했습니다(이 세션에서 쓸 수 없는 모드일 수 있습니다) — 지금 ${MODE_LABEL[cur]}`, mode: cur };
}

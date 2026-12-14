import { t as tr } from "./i18n.ts";
// /exit 때 뜨는 「Background work is running」 창(2026-11-12 사용자: 「무조건 기존 프로세스 백그라운드로 옮기고 종료를 선택하도록」).
// 돌던 백그라운드 셸·서브 에이전트가 있으면 Claude Code 가 끝내기 전에 묻는다. 실측(11-12 tmux, 2.1.316·2.1.322 같음):
//    Background work is running
//    The following will stop when you exit:
//
//    shell · sleep 900; echo done-bg
//
//    ❯ 1. Exit and stop tasks          ← 커서가 처음 서는 줄(Enter 를 그냥 누르면 돌던 것을 끈다)
//      2. Move to background and exit
//      3. Stay
//
//    Enter to confirm · Esc to cancel
// 「Move to background and exit」을 고르면 돌던 것은 새 ID 의 백그라운드 세션(claude agents 에 보임)으로 옮겨지고 원래 세션은 끝난다 —
// 그 뒤 `claude --resume <원래 ID>` 는 원래 ID 로 새로 뜬다(실측). 화살표 개수를 세지 않고, 줄을 글로 찾아 커서가 거기 선 것을 화면에서 본 뒤에만 Enter.

export interface ExitDialogRow {
  n: number;
  text: string;
  cursor: boolean;
}
export interface ExitDialog {
  /** 아는 창(제목 「Background work is running」)인지. false 면 줄 번호·Enter 안내는 있지만 모르는 창 */
  known: boolean;
  rows: ExitDialogRow[];
}

const TITLE = /^\s*Background work is running\s*$/;
const FOOTER = /Enter to confirm\b.*\bEsc to cancel/;
const ROW = /^\s*(❯)?\s*(\d+)\.\s+(\S.*?)\s*$/;
const TARGET = /^Move to background and exit$/i;

/** 화면 맨 아래의 고르기 창을 읽는다(없으면 null). 맨 아래 「Enter to confirm · Esc to cancel」 줄에서 위로 번호 줄을 모은다 */
export function parseExitDialog(screen: string): ExitDialog | null {
  const lines = screen.split("\n").map((l) => l.replace(/\s+$/, ""));
  let end = lines.length - 1;
  while (end >= 0 && lines[end] === "") end--;
  if (end < 0 || !FOOTER.test(lines[end]!)) return null;
  const rows: ExitDialogRow[] = [];
  let i = end - 1;
  while (i >= 0 && lines[i] === "") i--;
  for (; i >= 0; i--) {
    const m = ROW.exec(lines[i]!);
    if (!m) break;
    rows.unshift({ n: Number(m[2]), text: m[3]!, cursor: m[1] !== undefined });
  }
  if (rows.length === 0) return null;
  // 제목은 번호 줄 위 몇 줄 안(그 사이엔 돌던 것 목록)
  const known = lines.slice(Math.max(0, i - 30), i + 1).some((l) => TITLE.test(l));
  return { known, rows };
}

export interface ExitDialogIo {
  readVisible(pane: string): Promise<string>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
}

export type ExitDialogAnswer =
  | { kind: "none" }
  | { kind: "answered" }
  /** 창은 떴는데 고를 줄을 못 찾았거나 커서를 못 맞춤 — Enter 를 누르지 않았다 */
  | { kind: "stuck"; why: string };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 창이 떠 있으면 「Move to background and exit」 줄에 커서를 맞추고 Enter. 커서가 그 줄에 선 것을 화면에서 다시 읽어 확인한 때만 Enter 를 보낸다.
 * 모르는 창·줄 없음·커서가 안 움직임이면 아무것도 고르지 않고 stuck.
 */
export async function answerExitDialog(io: ExitDialogIo, pane: string, stepMs = 150): Promise<ExitDialogAnswer> {
  let moves = 0;
  for (;;) {
    const d = parseExitDialog(await io.readVisible(pane).catch(() => ""));
    if (!d) return moves === 0 ? { kind: "none" } : { kind: "stuck", why: tr("relay.dialogGone") };
    if (!d.known) return { kind: "stuck", why: tr("relay.dialogUnknown") };
    const target = d.rows.findIndex((r) => TARGET.test(r.text));
    if (target < 0) return { kind: "stuck", why: tr("relay.dialogNoBackgroundRow") };
    const cursors = d.rows.filter((r) => r.cursor).length;
    const at = d.rows.findIndex((r) => r.cursor);
    if (cursors !== 1) return { kind: "stuck", why: tr("relay.dialogNoCursor") };
    if (at === target) {
      await io.sendKeys(pane, ["enter"]);
      return { kind: "answered" };
    }
    if (moves >= d.rows.length + 2) return { kind: "stuck", why: tr("relay.dialogCursorStuck") };
    await io.sendKeys(pane, [at < target ? "down" : "up"]);
    moves++;
    await sleep(stepMs);
  }
}

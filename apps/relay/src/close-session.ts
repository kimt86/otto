// 웹에서 Claude Code 세션 닫기: 쉬고 있는 세션에 /exit 를 보내 Claude Code 가 스스로 끝나게 한다.
// - 프로세스를 죽이지 않는다. herdr pane.close·tab.close 는 그 안의 프로세스를 바로 끝내서(herdr 0.7.5 CHANGELOG
//   "Closing a pane … reliably terminates the processes") SessionEnd hook·기록 정리를 못 할 수 있다.
//   /exit 는 사람이 터미널에서 치는 것과 같다 — SessionEnd hook 이 오고, 기록이 남아 claude --resume 으로 이어 할 수 있다(2026-10-21 실측: 1초 안에 끝남).
// - herdr 가 작업 중·응답 기다림(blocked)·모름으로 보면 보내지 않는다. 권한 대화상자가 떠 있을 때 글을 넣으면 그 대화상자의 답으로 읽힐 수 있다.
// - Claude Code 가 빠져나가면 남은 빈 셸 탭을 닫는다 — 그 탭에 pane 이 하나뿐이고, 셸 말고 도는 것이 없고, 작업공간의 마지막 탭이 아닐 때만
//   (마지막 탭을 닫으면 작업공간까지 닫힌다 — worktree 작업공간이면 작업 폴더와 엮여 있다). 아니면 셸은 남긴다.
// - 11-12 사용자: /exit 때 「Background work is running」 창이 뜨면 세션 업데이트와 똑같이 「Move to background and exit」을 스스로 고른다(exit-dialog.ts —
//   돌던 것은 끄지 않고 새 ID 의 백그라운드 세션으로). 모르는 창이면 아무것도 고르지 않고 멈춘다.
import type { HerdrStatus } from "@otto/shared";
import { answerExitDialog } from "./exit-dialog.ts";
import type { PaneInfo } from "./herdr.ts";

export class ExitError extends Error {}

export interface ExitHerdr {
  paneInfo(pane: string): Promise<PaneInfo | null>;
  prompt(pane: string, text: string): Promise<void>;
  paneProcesses(pane: string): Promise<{ shellPid: number | null; foreground: number[] }>;
  tabPaneCount(tabId: string): Promise<number>;
  workspaceTabCount(workspaceId: string): Promise<number>;
  closeTab(tabId: string): Promise<void>;
  readVisible(pane: string): Promise<string>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
}

export interface ExitTiming {
  /** /exit 뒤 Claude Code 가 빠져나가기를 기다리는 최대 시간 */
  exitTimeoutMs: number;
  pollMs: number;
}

/** 닫아도 되는 herdr 상태: 쉬는 중·끝냄. 작업 중·응답 기다림·모름은 안 된다. */
const CLOSABLE: ReadonlySet<HerdrStatus> = new Set(["idle", "done"]);

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class SessionCloser {
  private readonly herdr: ExitHerdr;
  private readonly timing: ExitTiming;

  constructor(herdr: ExitHerdr, timing: ExitTiming = { exitTimeoutMs: 10_000, pollMs: 300 }) {
    this.herdr = herdr;
    this.timing = timing;
  }

  async exit(pane: string): Promise<{ tabClosed: boolean; note?: string }> {
    const before = await this.herdr.paneInfo(pane);
    if (!before) return { tabClosed: false, note: "herdr 에 그 pane 이 없습니다 — 이미 닫혀 있었습니다" };
    if (before.agent !== "claude") return { tabClosed: false, note: "그 pane 에 Claude Code 가 없습니다 — 이미 끝나 있었습니다" };
    if (before.status === "working") throw new ExitError("작업 중이라 닫지 않았습니다. 먼저 멈추기를 하세요.");
    if (before.status === "blocked") throw new ExitError("응답(권한·질문)을 기다리는 중이라 닫지 않았습니다. 먼저 답하세요.");
    if (!CLOSABLE.has(before.status)) throw new ExitError("herdr 가 세션 상태를 모르는 중이라 닫지 않았습니다. 잠시 뒤 다시 하세요.");

    await this.herdr.prompt(pane, "/exit");
    const { after, moved } = await this.waitGone(pane);
    if (after === "still") throw new ExitError("/exit 를 보냈지만 Claude Code 가 아직 끝나지 않았습니다. 터미널에서 확인하세요.");
    const movedNote = moved ? "돌던 백그라운드 작업은 끄지 않고 백그라운드 세션으로 옮겼습니다(터미널 claude agents 에서 보입니다)." : undefined;
    const done = after === null ? { tabClosed: false } : await this.tidy(pane, after);
    const note = [movedNote, done.note].filter(Boolean).join(" ");
    return note ? { tabClosed: done.tabClosed, note } : { tabClosed: done.tabClosed };
  }

  /**
   * Claude Code 가 pane 에서 빠져나갈 때까지. 빠져나간 뒤의 pane 정보(pane 까지 사라졌으면 null), 시간 안에 안 끝나면 "still".
   * 그동안 「Background work is running」 창이 뜨면 「Move to background and exit」을 고른다(moved). 못 고르면 Enter 를 누르지 않고 멈춘다.
   */
  private async waitGone(pane: string): Promise<{ after: PaneInfo | null | "still"; moved: boolean }> {
    let until = Date.now() + this.timing.exitTimeoutMs;
    let moved = false;
    for (;;) {
      await sleep(this.timing.pollMs);
      const p = await this.herdr.paneInfo(pane).catch(() => undefined);
      if (p === null) return { after: null, moved };
      if (p && p.agent !== "claude") return { after: p, moved };
      if (!moved) {
        const a = await answerExitDialog(this.herdr, pane, Math.min(150, this.timing.pollMs * 3));
        if (a.kind === "stuck") throw new ExitError(`닫기 멈춤 — 터미널에서 확인하세요. /exit 때 뜬 창에 답하지 못했습니다(${a.why}). 아무것도 고르지 않았습니다.`);
        if (a.kind === "answered") {
          moved = true;
          until = Date.now() + this.timing.exitTimeoutMs;
        }
      }
      if (Date.now() >= until) return { after: "still", moved };
    }
  }

  /** 남은 빈 셸 탭 닫기(조건이 다 맞을 때만). 못 닫아도 세션은 이미 끝났으니 실패로 치지 않는다. */
  private async tidy(pane: string, p: PaneInfo): Promise<{ tabClosed: boolean; note?: string }> {
    const keep = (why: string) => ({ tabClosed: false, note: `herdr 탭은 남겨 둠(${why})` });
    try {
      if (!p.tabId || !p.workspaceId) return keep("탭을 알 수 없음");
      const procs = await this.herdr.paneProcesses(pane);
      if (procs.shellPid === null || procs.foreground.some((pid) => pid !== procs.shellPid)) return keep("셸에서 다른 것이 돎");
      if ((await this.herdr.tabPaneCount(p.tabId)) !== 1) return keep("같은 탭에 다른 pane 이 있음");
      if ((await this.herdr.workspaceTabCount(p.workspaceId)) < 2) return keep("작업공간의 마지막 탭");
      await this.herdr.closeTab(p.tabId);
      return { tabClosed: true };
    } catch (e) {
      return keep(`정리 못 함: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

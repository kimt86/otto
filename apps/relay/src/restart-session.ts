// 세션 업데이트(2026-11-12 사용자 「모모앱에서는 업데이트를 못하니 페이블 5.2 모델을 고를 수가 없어」): 쉬는 코드 세션을 새 Claude Code 판으로 다시 띄운다.
// 11-12: /exit 때 「Background work is running」 창이 뜨면 「Move to background and exit」을 스스로 고른다(exit-dialog.ts).
// 차례: herdr 상태가 idle·done 인지 → 화면에서 지금 권한 모드를 읽어 둠 → `/exit`(close-session.ts 와 같은 흐름 — 프로세스를 죽이지 않고 탭도 남김)
//       → 같은 칸의 셸에 `clear; claude --resume <세션 ID>` 를 쳐서 띄운다(herdr agent.start 의 args 는 11-12 실측에서 아무것도 띄우지 않았다 — 셸로 띄우면 herdr 가 claude 를 알아본다)
//       옛 프로세스가 다 끝난 것(herdr 가 agent 를 지운 뒤에도 1~2초 더 살아 있다 — 11-12 실측, 그 사이 띄우면 새 판이 안 뜨거나 옛 판 화면이 남는다)은 칸의 앞 프로세스가 셸뿐인지로 본다.
//       → 새 프로세스가 상태줄 JSON(~/.otto-relay/statusline/<세션>.json)을 다시 쓰면 뜬 것으로 본다(herdr 의 agent 알아보기·화면 버퍼는 늦거나 옛 줄이 남아 믿지 않는다 — 11-12 실측).
//         그 version 이 새 판. 화면에 「No conversation found」가 뜨면(대화 기록이 없는 세션) 실패.
//       → 권한 모드가 달라졌으면 원래대로(mode-switch.ts).
// 실측(11-12 tmux, 2.1.322): `claude --resume <id>` 는 같은 세션 ID 로 이어지고(기록 JSONL 이 이어 쌓임), 권한 모드 auto 는 그대로였다(설정 기본값 — 세션만 바꾼 모드는 되돌린다).
// 그 세션만 바꾼 모델·effort 는 --model·--effort 로 준다(O-120). core 도 뜬 뒤에 다시 맞춘다(service.ts restartSession — 이미 같으면 그대로).
import { statSync, readFileSync } from "node:fs";
import { isTrustScreen, modeOfScreen, SETTABLE_MODES, type PermissionMode, type SettableMode } from "@otto/shared";
import type { ExitHerdr } from "./close-session.ts";
import { answerExitDialog } from "./exit-dialog.ts";
import { resumeLine } from "./keeper-terminal.ts";
import type { ModelNow } from "./session-model.ts";
import { switchMode } from "./mode-switch.ts";
import { t as tr } from "./i18n.ts";

export class RestartError extends Error {}

export interface RestartHerdr extends Pick<ExitHerdr, "paneInfo" | "prompt" | "paneProcesses"> {
  readVisible(pane: string): Promise<string>;
  /** 셸·Claude Code 입력칸에 글자 그대로(Enter 는 "\n") */
  sendText(pane: string, text: string): Promise<void>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
  /** 셸만 남은 칸에 한 줄(지킴이 칸은 sendText 를 셸에 쓰지 못한다) */
  runInShell?(pane: string, line: string): Promise<void>;
  /** 그 세션을 다시 여는 명령(없으면 claude --resume <id>) */
  resumeCommand?(pane: string, sessionId: string, mode: PermissionMode | null, now?: ModelNow | null): string | null;
  /** since 뒤에 그 세션의 Claude 가 떴나. undefined 면 알 길이 없는 칸 — 상태줄 파일로 본다 */
  claudeUp?(pane: string, sessionId: string, since: number): Promise<{ version: string | null } | null | undefined>;
}

export type ModelOf = (sessionId: string, mode: PermissionMode | null) => Promise<ModelNow | null>;

export interface RestartTiming {
  exitTimeoutMs: number;
  readyTimeoutMs: number;
  /** 옛 프로세스가 끝난 뒤 셸이 자리를 잡을 때까지 더 쉬는 시간(실측 11-12: 바로 띄우면 옛 판으로 떴다 — 터미널을 아직 옛 프로세스가 쥔 채로 보임, 가설) */
  settleMs: number;
  pollMs: number;
}
const TIMING: RestartTiming = { exitTimeoutMs: 10_000, readyTimeoutMs: 40_000, settleMs: 2000, pollMs: 300 };

export interface RestartResult {
  version?: string;
  mode?: PermissionMode;
  modeRestored?: boolean;
  note?: string;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 상태줄 JSON 파일 하나의 version(없으면 null) */
export function statusVersion(file: string): { version: string | null; mtime: number } | null {
  try {
    const st = statSync(file);
    const d = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown };
    return { version: typeof d.version === "string" ? d.version : null, mtime: st.mtimeMs };
  } catch {
    return null;
  }
}

/** 막 뜬 Claude Code 화면 머리줄 「Claude Code v2.1.322」 → "2.1.322"(없으면 null) */
export function headerVersion(screen: string): string | null {
  const m = /Claude Code v(\d+\.\d+\.\d+)/.exec(screen);
  return m ? m[1]! : null;
}

export class SessionRestarter {
  private readonly herdr: RestartHerdr;
  private readonly statusFile: (sessionId: string) => string;
  private readonly timing: RestartTiming;
  private readonly log: (m: string) => void;
  /** 그 세션이 지금 쓰는 모델과 띄울 때 준 모델(session-model.ts) */
  private readonly model: ModelOf;

  constructor(herdr: RestartHerdr, statusFile: (sessionId: string) => string, timing: RestartTiming = TIMING, log: (m: string) => void = () => {}, model: ModelOf = async () => null) {
    this.model = model;
    this.herdr = herdr;
    this.statusFile = statusFile;
    this.timing = timing;
    this.log = log;
  }

  /** want: 다시 연 뒤의 권한 모드(없으면 지금 모드 그대로) */
  async restart(pane: string, sessionId: string, want: SettableMode | null = null): Promise<RestartResult> {
    const before = await this.herdr.paneInfo(pane);
    if (!before) throw new RestartError(tr("relay.restartNoPane"));
    if (before.agent !== "claude") throw new RestartError(tr("relay.noClaudeInPane"));
    if (before.status === "working") throw new RestartError(tr("relay.restartWorking"));
    if (before.status === "blocked") throw new RestartError(tr("relay.restartBlocked"));
    if (before.status !== "idle" && before.status !== "done") throw new RestartError(tr("relay.restartUnknownState"));
    const wasMode = modeOfScreen(await this.herdr.readVisible(pane).catch(() => ""));
    const mode = want ?? wasMode;

    // 끝내면 프로세스를 볼 수 없다. 그대로 이어 열면 마지막 답의 모델로 돌아간다
    const now = await this.model(sessionId, wasMode).catch(() => null);

    await this.herdr.prompt(pane, "/exit");
    const gone = await this.waitGone(pane);
    if (!gone.ok) throw new RestartError(tr("relay.restartStill"));
    if (!(await this.waitShellOnly(pane))) throw new RestartError(tr("relay.restartLeftover"));
    await sleep(this.timing.settleMs);

    // 빠져나간 셸에 띄운다. clear 로 앞 화면을 지워 옛 입력칸·결과 줄을 새 것으로 읽지 않게(실측: 스크롤백의 옛 줄이 그대로 보였다)
    const launchedAt = Date.now();
    const line = `clear; ${this.herdr.resumeCommand?.(pane, sessionId, mode, now) ?? resumeLine("claude", sessionId, want, null, now)}`;
    if (this.herdr.runInShell) await this.herdr.runInShell(pane, line);
    else await this.herdr.sendText(pane, `${line}\n`);
    const up = await this.waitUp(pane, sessionId, launchedAt);
    if (up === "missing") throw new RestartError(tr("relay.restartNoConversation"));
    if (up === "trust") throw new RestartError(tr("relay.restartTrust"));
    if (!up) throw new RestartError(tr("relay.restartNoStatusLine"));

    const out: RestartResult = {};
    if (gone.movedToBackground) out.note = tr("relay.movedToBackground");
    const version = up.version ?? headerVersion(await this.herdr.readVisible(pane).catch(() => ""));
    if (version) out.version = version;
    const nowMode = modeOfScreen(await this.herdr.readVisible(pane).catch(() => ""));
    if (nowMode) out.mode = nowMode;
    if (mode && nowMode && mode !== nowMode && (SETTABLE_MODES as readonly string[]).includes(mode)) {
      const r = await switchMode(this.herdr, pane, mode as SettableMode);
      out.modeRestored = r.ok && r.mode === mode;
      if (r.mode) out.mode = r.mode;
      else out.note = [out.note, tr("relay.restartModeNotRestored", { mode, error: String(r.error) })].filter(Boolean).join(" ");
      this.log(`세션 다시 띄움 ${pane} — 권한 모드 ${nowMode}→${mode} ${out.modeRestored ? "되돌림" : "못 되돌림"}`);
    }
    return out;
  }

  /**
   * Claude Code 가 칸에서 빠져나갈 때까지. 그동안 「Background work is running」 창이 뜨면 「Move to background and exit」을 고른다(exit-dialog.ts —
   * 사용자 11-12: 돌던 것은 끄지 않는다). 모르는 창이거나 고를 줄을 못 찾으면 Enter 를 누르지 않고 멈춘다.
   */
  private async waitGone(pane: string): Promise<{ ok: boolean; movedToBackground: boolean }> {
    let until = Date.now() + this.timing.exitTimeoutMs;
    let moved = false;
    for (;;) {
      await sleep(this.timing.pollMs);
      const p = await this.herdr.paneInfo(pane).catch(() => undefined);
      if (p === null) throw new RestartError(tr("relay.restartPaneGone"));
      if (p && p.agent !== "claude") return { ok: true, movedToBackground: moved };
      if (!moved) {
        const a = await answerExitDialog(this.herdr, pane, Math.min(150, this.timing.pollMs * 3));
        if (a.kind === "stuck") throw new RestartError(tr("relay.restartStuck", { why: a.why }));
        if (a.kind === "answered") {
          moved = true;
          until = Date.now() + this.timing.exitTimeoutMs;
          this.log(`세션 다시 띄움 ${pane} — 돌던 백그라운드 작업을 백그라운드 세션으로 옮기고 종료`);
        }
      }
      if (Date.now() >= until) return { ok: false, movedToBackground: moved };
    }
  }

  /** 칸의 앞 프로세스가 셸뿐일 때까지(옛 Claude Code 가 완전히 끝남) */
  private async waitShellOnly(pane: string): Promise<boolean> {
    const until = Date.now() + this.timing.exitTimeoutMs;
    for (;;) {
      const p = await this.herdr.paneProcesses(pane).catch(() => null);
      if (p && p.shellPid !== null && p.foreground.every((pid) => pid === p.shellPid)) return true;
      if (Date.now() >= until) return false;
      await sleep(this.timing.pollMs);
    }
  }

  /** 새 프로세스가 상태줄을 다시 쓸 때까지(최대 readyTimeoutMs). 그동안 화면에 「No conversation found」·신뢰 질문이 뜨면 그것 */
  private async waitUp(pane: string, sessionId: string, launchedAt: number): Promise<{ version: string | null } | "missing" | "trust" | null> {
    const until = Date.now() + this.timing.readyTimeoutMs;
    for (;;) {
      const up = await this.herdr.claudeUp?.(pane, sessionId, launchedAt).catch(() => null);
      if (up) return up;
      const st = statusVersion(this.statusFile(sessionId));
      if (st && st.mtime > launchedAt) return { version: st.version };
      const screen = await this.herdr.readVisible(pane).catch(() => "");
      if (/No conversation found with session ID/.test(screen)) return "missing";
      if (isTrustScreen(screen)) return "trust";
      if (Date.now() >= until) return null;
      await sleep(this.timing.pollMs);
    }
  }

}


// 세션에 줄 환경: 지킴이 자신의 환경 + 요청의 env. 둘 다 같은 규칙으로 거른 뒤 정해진 값을 넣는다.
import os from "node:os";
import { paneOf } from "@otto/shared/keeper";

/** 비밀로 보이는 이름, 그리고 다른 세션·다른 터미널에 속한 표지 */
const DROP = [/^(OTTO_|MOMO_|CLAUDE|HERDR)/i, /(^|_)(KEY|PAT)$/i, /API_?KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL/i, /^DATABASE_URL$/i];
/** 지킴이를 처음 띄운 터미널의 흔적 — 세션은 그 터미널 안에 있지 않다(남기면 CLI 가 그 터미널의 키·그림 방식을 쓴다) */
const TERMINAL = /^(TERM_PROGRAM|TERM_SESSION_ID|TMUX|STY$|WINDOWID$|TERMCAP$|COLUMNS$|LINES$|ITERM_|LC_TERMINAL|KITTY_|GHOSTTY_|WEZTERM_|ALACRITTY_|VTE_|WT_|ZELLIJ|VSCODE_|SSH_(TTY|CLIENT|CONNECTION)$|npm_|INIT_CWD$|SHLVL$|OLDPWD$|_$)/;

export const isDropped = (name: string): boolean => DROP.some((r) => r.test(name));

export function sessionEnv(base: NodeJS.ProcessEnv, extra: Record<string, string> | undefined, id: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !isDropped(k) && !TERMINAL.test(k)) env[k] = v;
  for (const [k, v] of Object.entries(extra ?? {})) if (!isDropped(k)) env[k] = v;
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.LANG ??= "ko_KR.UTF-8";
  // hook 머리말이 읽는 칸 이름. HERDR_ENV·HERDR_SOCKET_PATH 는 넣지 않는다(herdr 안이라고 여기지 않게)
  env.OTTO_PANE_ID = paneOf(id);
  env.HERDR_PANE_ID = paneOf(id);
  return env;
}

/** 로그인 셸. launchd 아래에서는 SHELL 이 없을 수 있다 */
export function loginShell(env: NodeJS.ProcessEnv = process.env): string {
  return env.SHELL || os.userInfo().shell || (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh");
}

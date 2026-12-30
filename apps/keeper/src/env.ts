// 세션에 줄 환경: 정한 몇 이름 + 요청의 env. 거른 뒤 정해진 값을 넣는다. 나머지는 로그인 셸이 만든다.
import { accessSync, constants } from "node:fs";
import os from "node:os";
import { paneOf } from "@otto/shared/keeper";

/** 비밀로 보이는 이름, 그리고 다른 세션·다른 터미널에 속한 표지 */
const DROP = [
  /^(OTTO_|MOMO_|CLAUDE|HERDR)/i,
  /(^|_)(KEY|PAT|PASS|DSN)$/i,
  /API_?KEY|ACCESS_KEY|TOKEN(?!IZERS_)|SECRET|PASSWORD|PASSWD|CREDENTIAL|WEBHOOK/i,
  /^(DATABASE_URL|NODE_OPTIONS)$/i, // NODE_OPTIONS: 지킴이를 띄운 쪽의 node 설정이 세션의 모든 node 에 물려 간다
];
export const isDropped = (name: string): boolean => DROP.some((r) => r.test(name));

/** 지킴이를 띄운 쪽(launchd·relay·사람의 터미널)에서 물려받는 이름. 누가 띄웠느냐에 따라 세션이 달라지지 않게 이것뿐이다 */
const KEEP = /^(HOME|PATH|USER|LOGNAME|SHELL|TMPDIR|LANG|LC_(ALL|COLLATE|CTYPE|MESSAGES|MONETARY|NUMERIC|TIME)|SSH_AUTH_SOCK)$/;

/** 지킴이 프로세스에 줄 환경 */
export function baseEnv(from: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(from)) if (v !== undefined && KEEP.test(k)) env[k] = v;
  const me = os.userInfo();
  env.HOME ??= me.homedir;
  env.USER ??= me.username;
  env.LOGNAME ??= env.USER;
  env.PATH ??= "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
  env.SHELL = loginShell(from);
  env.LANG ??= "ko_KR.UTF-8";
  return env;
}

export function sessionEnv(base: NodeJS.ProcessEnv, extra: Record<string, string> | undefined, id: string): Record<string, string> {
  const env = baseEnv(base);
  for (const [k, v] of Object.entries(extra ?? {})) if (!isDropped(k)) env[k] = v;
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  // hook 머리말이 읽는 칸 이름. HERDR_ENV·HERDR_SOCKET_PATH 는 넣지 않는다(herdr 안이라고 여기지 않게)
  env.OTTO_PANE_ID = paneOf(id);
  env.HERDR_PANE_ID = paneOf(id);
  return env;
}

/** 로그인 셸. launchd 아래에서는 SHELL 이 없을 수 있고, 적힌 셸이 지워졌을 수도 있다 */
export function loginShell(env: NodeJS.ProcessEnv = process.env): string {
  for (const f of [env.SHELL, os.userInfo().shell, "/bin/zsh", "/bin/bash"]) {
    try {
      if (!f) continue;
      accessSync(f, constants.X_OK);
      return f;
    } catch {
      // 다음 것
    }
  }
  return "/bin/sh";
}

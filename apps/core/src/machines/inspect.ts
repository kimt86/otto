// 살펴보기 — 연결해 보면서 운영체제·아키텍처·node·설치된 코딩 CLI 를 한 번에 읽는다.
// CLI 는 실행 파일이 있는지만 본다. 띄우지 않고, 로그인 정보·설정 파일·환경 변수는 읽지 않는다.
// 대본은 표준 입력으로 보낸다(argv 는 고정된 `sh -s`). 기기가 낸 글은 믿지 않고 정한 꼴만 받는다.
import { AGENTS } from "@otto/shared/agents";
import type { MachineFacts } from "@otto/shared/machines";

const BINS = AGENTS.flatMap((a) => a.bins.map((b) => [a.id, b] as const));

/** 로그인 셸의 PATH 에 흔한 자리를 더한다. ssh 로 들어간 셸의 PATH 에는 homebrew·nvm 이 없다 */
export const FIND_PATH = `P=$("\${SHELL:-/bin/sh}" -lc 'printf "otto-path:%s\\n" "$PATH"' 2>/dev/null </dev/null | sed -n 's/^otto-path://p' | tail -n 1)
PATH="$P:$PATH:$HOME/.local/bin:$HOME/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.bun/bin:$HOME/.volta/bin:$HOME/.npm-global/bin:$HOME/.opencode/bin:$HOME/.local/share/mise/shims:$HOME/.asdf/shims"
for d in "$HOME"/.nvm/versions/node/*/bin; do [ -d "$d" ] && PATH="$PATH:$d"; done
export PATH
`;

export const INSPECT_COMMAND = ["sh", "-s"] as const;
export const INSPECT_SCRIPT = `
echo "otto:ok=1"
echo "otto:os=$(uname -s 2>/dev/null)"
echo "otto:arch=$(uname -m 2>/dev/null)"
if [ -x /usr/bin/sw_vers ]; then echo "otto:ver=$(/usr/bin/sw_vers -productVersion 2>/dev/null)"
elif [ -r /etc/os-release ]; then echo "otto:ver=$(. /etc/os-release 2>/dev/null; echo "$NAME $VERSION_ID")"
fi
if [ "$(uname -s 2>/dev/null)" = Linux ]; then
  if [ -e "/var/lib/systemd/linger/$(id -un)" ]; then echo "otto:linger=1"; elif command -v loginctl >/dev/null 2>&1; then echo "otto:linger=0"; fi
fi
${FIND_PATH}for c in ${BINS.map(([, b]) => b).join(" ")}; do command -v "$c" >/dev/null 2>&1 && echo "otto:cli=$c"; done
command -v node >/dev/null 2>&1 && echo "otto:node=$(node --version 2>/dev/null </dev/null)"
echo "otto:end=1"
`;

/** 읽지 못했으면 null */
export function parseFacts(out: string, now: number): MachineFacts | null {
  const got: Record<string, string[]> = {};
  for (const line of out.split("\n")) {
    const m = /^otto:([a-z]+)=(.*)$/.exec(line.trim());
    if (m) (got[m[1]!] ??= []).push(m[2]!.replace(/[\p{C}]/gu, "").trim().slice(0, 80));
  }
  if (!got.ok) return null;
  const word = (k: string, re: RegExp) => (got[k]?.[0] && re.test(got[k][0]) ? got[k][0] : "");
  const os = word("os", /^[A-Za-z0-9_.-]{1,40}$/);
  return {
    at: now,
    os: os === "Darwin" ? "macOS" : os,
    osVersion: word("ver", /^[\p{L}\p{N} ._()/:-]{1,80}$/u),
    arch: word("arch", /^[A-Za-z0-9_.-]{1,40}$/),
    node: word("node", /^v\d+\.\d+\.\d+[A-Za-z0-9.-]{0,40}$/) || null,
    linger: got.linger?.[0] === "1" ? true : got.linger?.[0] === "0" ? false : null,
    clis: [...new Set((got.cli ?? []).flatMap((b) => BINS.filter(([, x]) => x === b).map(([id]) => id as string)))],
  };
}

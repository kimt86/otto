// Claude Code 상태줄(statusLine) 중계: 상태줄 JSON 을 ~/.otto-relay/statusline/<세션>.json 에 남기고 원래 상태줄에 그대로 넘긴다(사용자 동의 2026-10-19, 모모에서 이어 옴).
// i18n-ignore-file — 이 파일의 한글은 맥에 까는 셸 스크립트의 주석(사람 화면이 아님, O-51 ②-2b).
// 이 JSON 에만 컨텍스트 사용률(context_window)·5시간/7일 사용량(rate_limits)이 있다 — 대화 기록 파일에는 없다.
// 화면의 상태줄은 그대로다. 원래 statusLine 설정은 ~/.otto-relay/statusline-original.json 에 두고, 해제할 때 되돌린다.
// 모모 relay 중계가 이미 걸려 있으면 그것을 「원래 설정」으로 보관해 이어 부른다(두 relay 가 같이 떠도 둘 다 받음, 해제하면 모모 중계로 돌아감).
import path from "node:path";

export type StatusLine = { type?: string; command?: string; [k: string]: unknown };
type WithStatus = { statusLine?: StatusLine; [k: string]: unknown };

export const TEE_COMMAND = "bash ~/.otto-relay/statusline-tee.sh";

/** 중계 명령: 기본 폴더(<HOME>/.otto-relay)면 ~ 꼴, 다른 폴더면 그 절대 경로 */
export function teeCommand(relayDir: string, home: string): string {
  return path.resolve(relayDir) === path.join(path.resolve(home), ".otto-relay")
    ? TEE_COMMAND
    : `bash '${path.join(path.resolve(relayDir), "statusline-tee.sh")}'`;
}

export const isTee = (sl: StatusLine | undefined, cmd = TEE_COMMAND) => sl?.type === "command" && sl.command === cmd;

/** 중계를 넣는다. 돌려주는 original 은 따로 보관할 원래 설정(이미 중계 중이면 undefined — 보관본을 그대로 둔다). */
export function addStatusTee<S extends WithStatus>(s: S, cmd = TEE_COMMAND): { next: S; original: StatusLine | null | undefined } {
  if (isTee(s.statusLine, cmd)) return { next: s, original: undefined };
  const original = s.statusLine ?? null;
  return { next: { ...s, statusLine: { ...(original ?? {}), type: "command", command: cmd } }, original };
}

/** 중계를 빼고 원래 설정으로. 중계가 아니면 그대로(사용자가 그 사이 바꿨으면 손대지 않는다). */
export function removeStatusTee<S extends WithStatus>(s: S, original: StatusLine | null, cmd = TEE_COMMAND): S {
  if (!isTee(s.statusLine, cmd)) return s;
  if (original) return { ...s, statusLine: original };
  const { statusLine: _drop, ...rest } = s;
  return rest as S;
}

/** 중계 스크립트. 저장이 실패해도 원래 상태줄은 나온다. 원래 명령은 statusline-original.json 의 command 를 그대로 실행한다. */
export function teeScript(relayDir: string): string {
  const dir = path.join(relayDir, "statusline");
  const orig = path.join(relayDir, "statusline-original.cmd");
  return `#!/bin/bash
# OTTO(otto-relay) 상태줄 중계 — 받은 JSON 을 남기고 원래 상태줄에 그대로 넘긴다. 되돌리기: pnpm relay:uninstall
umask 077
IFS= read -r -d '' payload || :
sid=$(printf '%s' "$payload" | grep -o '"session_id" *: *"[0-9a-f-]\\{36\\}"' | head -1 | grep -o '[0-9a-f-]\\{36\\}')
if [ -n "$sid" ] && mkdir -p '${dir}' 2>/dev/null; then
  printf '%s' "$payload" > '${dir}/.'"$sid.$$" 2>/dev/null && mv -f '${dir}/.'"$sid.$$" '${dir}/'"$sid.json" 2>/dev/null
fi
if [ -s '${orig}' ]; then
  printf '%s' "$payload" | /bin/bash -c "$(cat '${orig}')"
fi
`;
}

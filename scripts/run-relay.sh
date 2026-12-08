#!/bin/zsh
# launchd 가 otto-relay 를 띄울 때 쓰는 래퍼(모모 scripts/run-relay.sh 에서 복사 — U07).
# 호스트 토큰은 Keychain(otto-relay-token, 계정 otto)에서 읽어 환경 변수로만 넘긴다(파일·로그에 쓰지 않음).
# 토큰은 pnpm relay:install 이 넣는다. 이 스크립트는 launchd 에 등록하지 않는다(바꿔치기 runbook docs/cutover.md 에서 사용자가).
set -eu
cd "${0:A:h}/.."

token="$(security find-generic-password -s otto-relay-token -a otto -w 2>/dev/null || true)"
if [[ -n "$token" ]]; then
  export OTTO_RELAY_TOKEN="$token"
fi
unset token

export PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
exec /opt/homebrew/bin/node apps/relay/src/main.ts

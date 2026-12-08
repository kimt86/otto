#!/bin/zsh
# launchd 가 otto-core 를 띄울 때 쓰는 래퍼(모모 scripts/run-core.sh 에서 복사 — U03).
# 비밀값은 Keychain(otto-*)에서 읽어 환경변수로만 넘긴다(파일·로그에 쓰지 않음). 값은 사용자가 넣는다:
#   security add-generic-password -s otto-claude-oauth-token -a otto -w   (값은 물음에 붙여 넣기)
# 나머지 설정은 저장소 루트 .env. 이 스크립트는 launchd 에 등록하지 않는다(바꿔치기 runbook docs/cutover.md 에서 사용자가).
set -eu
cd "${0:A:h}/.."

# Keychain 이름 → 환경 변수. 없으면 건너뛴다(그 기능만 꺼짐)
read_secret() {
  security find-generic-password -s "$1" -w 2>/dev/null || true
}

token="$(read_secret otto-claude-oauth-token)"
if [[ -n "$token" ]]; then
  export CLAUDE_CODE_OAUTH_TOKEN="$token"
fi
unset token
# G2 받아쓰기(Soniox 실시간) 키 — 없으면 맥북 Qwen3 로 돈다
soniox="$(read_secret otto-soniox-api-key)"
if [[ -n "$soniox" ]]; then
  export OTTO_SONIOX_API_KEY="$soniox"
fi
unset soniox
# 머문 곳 이름(Kakao Local REST) 키 — 없으면 머문 곳은 좌표만
kakao="$(read_secret otto-kakao-rest-key)"
if [[ -n "$kakao" ]]; then
  export OTTO_KAKAO_REST_KEY="$kakao"
fi
unset kakao
# 음악 찾기(AudD) 키 — 없으면 음악 찾기를 안 한다
audd="$(read_secret otto-audd-api-token)"
if [[ -n "$audd" ]]; then
  export OTTO_AUDD_API_TOKEN="$audd"
fi
unset audd

export PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
exec /opt/homebrew/bin/node --env-file-if-exists=.env apps/core/src/main.ts

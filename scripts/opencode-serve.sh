#!/bin/zsh
# launchd(com.akadia.otto-opencode — plist 틀은 scripts/launchd/com.akadia.otto-opencode.plist.template, 등록은 바꿔치기 날 사용자)가 opencode serve 를 띄울 때 쓰는 래퍼(2026-11-04 opencode 로 이어 하기).
# - OpenRouter 키: 키체인 otto-openrouter(사용자가 넣음, 날 값) → OPENROUTER_API_KEY. 없으면 서버는 뜨지만 모델을 부르면 「Model unavailable」.
# - 서버 암호: 키체인 otto-opencode-server(같은 모양). 없으면 무작위로 만들어 넣는다(사용자 비밀이 아니라 OTTO 가 만든 값 — core 가 같은 곳에서 읽음).
# - 127.0.0.1 에서만 받는다. 작업 폴더는 홈(세션마다 core 가 location.directory 로 폴더를 준다).
# - 로그에 키·암호를 쓰지 않는다: opencode 가 시작 때 암호를 찍으면 걸러 버린다.
# 시험: OTTO_OPENCODE_PORT(기본 4096)·OTTO_OPENCODE_PASSWORD_ITEM(기본 otto-opencode-server)·OTTO_OPENCODE_DATA(opencode 데이터 폴더, 기본 opencode 기본값)
set -eu
export PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
port="${OTTO_OPENCODE_PORT:-4096}"
item="${OTTO_OPENCODE_PASSWORD_ITEM:-otto-opencode-server}"
if [[ -n "${OTTO_OPENCODE_DATA:-}" ]]; then
  export XDG_DATA_HOME="$OTTO_OPENCODE_DATA/data" XDG_STATE_HOME="$OTTO_OPENCODE_DATA/state"
  mkdir -p "$XDG_DATA_HOME" "$XDG_STATE_HOME"
fi

key="$(security find-generic-password -s otto-openrouter -w 2>/dev/null || true)"
if [[ -n "$key" ]]; then
  export OPENROUTER_API_KEY="$key"
else
  echo "[opencode-serve] $(date '+%F %T') OpenRouter 키가 없습니다(키체인 otto-openrouter) — 모델을 부르면 오류가 납니다" >&2
fi
unset key

pw="$(security find-generic-password -s "$item" -w 2>/dev/null || true)"
if [[ -z "$pw" ]]; then
  pw="$(openssl rand -hex 24)"
  # 값이 ps 에 안 보이게 인자 대신 security -i 의 표준입력으로(hex 라 따옴표 걱정 없음 — core keychain.ts 와 같은 방식, 11-04 측정 관찰)
  printf 'add-generic-password -U -s "%s" -a "%s" -w "%s"\n' "$item" "$USER" "$pw" | security -i >/dev/null
  echo "[opencode-serve] $(date '+%F %T') 서버 암호를 새로 만들어 키체인 $item 에 넣었습니다"
fi
export OPENCODE_SERVER_PASSWORD="$pw"

cd "$HOME"
echo "[opencode-serve] $(date '+%F %T') 시작 127.0.0.1:$port ($(opencode --version 2>/dev/null || echo '판 모름'))"
# 줄마다 암호를 가린다(sed 인자로 넘기면 ps 에 보이니 셸 안에서). opencode 가 끝나면 이 스크립트도 끝나 launchd 가 다시 띄운다
opencode serve --hostname 127.0.0.1 --port "$port" 2>&1 | while IFS= read -r line; do print -r -- "${line//$pw/[가림]}"; done

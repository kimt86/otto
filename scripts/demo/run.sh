#!/bin/zsh
# 공개 데모(otto-demo.akadia.app). 가짜 데이터를 새로 만들고, 상자 안의 core 와 읽기 전용 문(gate.mjs)을 띄운다.
# launchd(com.akadia.otto-demo)가 부른다. 날짜가 낡지 않게 gate 가 날마다 새벽 4시에 끝나고 launchd 가 다시 띄운다.
set -eu
REPO="${0:A:h:h:h}"
cd "$REPO"
NODE="$(realpath "${OTTO_DEMO_NODE:-/opt/homebrew/bin/node}")"
ROOT="${OTTO_DEMO_ROOT:-$HOME/Library/Application Support/otto-demo}"
DIST="$(realpath "${OTTO_DEMO_DIST:-$REPO/apps/web/dist}")"
mkdir -p "$ROOT/data" "$ROOT/data/home"
ROOT="$(realpath "$ROOT")"
DATA="$ROOT/data"
GATE_PORT="${OTTO_DEMO_PORT:-8830}"

# 환경은 비우고 필요한 것만 넘긴다(.env·Keychain 을 읽지 않는다)
# exec 로 바꿔 타므로 늘 괄호나 & 로 부른다(그래야 $! 가 node 자신이다)
box() {
  exec /usr/bin/env -i PATH=/usr/bin:/bin HOME="$DATA/home" TMPDIR="$DATA/home" LANG=ko_KR.UTF-8 TZ=Asia/Seoul \
    OTTO_TEST_MODE=1 OTTO_ACCESS=off OTTO_SECRETS=memory OTTO_BACKGROUND=off \
    OTTO_WEB_PORT=$((GATE_PORT + 1)) OTTO_MACHINE_PORT=$((GATE_PORT + 2)) OTTO_RELAY_PORT=$((GATE_PORT + 3)) \
    OTTO_DATA_DIR="$DATA" OTTO_WEB_DIST_DIR="$DIST" OTTO_VIDEO_BLOG_DIR="$DATA/blog" OTTO_PAGES_EXPORT_DIR=off \
    OTTO_ASIDE_BIN=off OTTO_HIGGSFIELD_BIN=off OTTO_AGY_BIN=off \
    /usr/bin/sandbox-exec -D REPO="$REPO" -D DATA="$DATA" -D DIST="$DIST" -D NODE="$NODE" -f "$REPO/scripts/demo/core.sb" "$NODE" "$@"
}

(box scripts/demo/seed.ts --data-dir "$DATA" >/dev/null)
box apps/core/src/main.ts &
core=$!
trap 'kill $core 2>/dev/null || true' EXIT INT TERM
OTTO_DEMO_PORT=$GATE_PORT OTTO_DEMO_CORE=$((GATE_PORT + 1)) OTTO_DEMO_CORE_PID=$core OTTO_DEMO_DATA="$DATA" "$NODE" scripts/demo/gate.mjs

#!/bin/sh
# 「OTTO 터미널」 앱(맥의 허락이 붙는 신분)을 만들고 깐다. 까닭은 apps/keeper/README.md 「맥의 허락」.
#
#   scripts/otto-terminal-app.sh install            ~/Applications/OTTO 터미널.app 에 깐다. 바뀐 것이 없으면 그대로 둔다
#   scripts/otto-terminal-app.sh build <폴더.app>    만들기만 한다
#
# 서명 신분은 OTTO_SIGN_IDENTITY(이름이나 해시), 없으면 ~/.config/otto/sign-identity 의 첫 줄. 저장소에는 적지 않는다.
# 신분이 없으면 adhoc 서명이다: 앱을 다시 만들 때마다 허락이 사라진다. 서명된 앱을 adhoc 으로 덮는 일은 --adhoc 을 줄 때만 한다.
# 자리는 OTTO_TERMINAL_APP 로 바꿀 수 있다(시험). 키체인은 OTTO_SIGN_KEYCHAIN.
set -eu
umask 022
[ "$(uname)" = Darwin ] || { echo "macOS only" >&2; exit 1; }

ID=com.akadia.otto-terminal
SRC=$(cd "$(dirname "$0")/../apps/keeper/mac" && pwd)
CMD=${1:-}
[ $# -gt 0 ] && shift
ADHOC=
OUT=
for a in "$@"; do
  case $a in
    --adhoc) ADHOC=1 ;;
    *) OUT=$a ;;
  esac
done
CONF=$HOME/.config/otto/sign-identity
WHO=${OTTO_SIGN_IDENTITY:-}
[ -z "$WHO" ] && [ -f "$CONF" ] && WHO=$(head -n 1 "$CONF")
[ -n "$ADHOC" ] && WHO=
STAMP=$(cd "$SRC" && cat main.c Info.plist ko.lproj/InfoPlist.strings en.lproj/InfoPlist.strings | shasum -a 256 | cut -c1-16)

team() { codesign -dv "$1" 2>&1 | sed -n 's/^TeamIdentifier=//p' | grep -v '^not set$' || true; }
is_adhoc() { codesign -dv "$1" 2>&1 | grep -q '^Signature=adhoc'; }
sign() {
  t=$1
  shift
  if [ -z "$WHO" ]; then codesign -f -s - "$t" 2>/dev/null; return; fi
  [ -z "${OTTO_SIGN_KEYCHAIN:-}" ] || set -- --keychain "$OTTO_SIGN_KEYCHAIN" "$@"
  codesign -f --timestamp=none -s "$WHO" "$@" "$t"
}

build() {
  mkdir -p "$1/Contents/MacOS" "$1/Contents/Resources"
  clang -Wall -Wextra -Werror -Os -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 -framework CoreFoundation -o "$1/Contents/MacOS/otto-terminal" "$SRC/main.c"
  cp "$SRC/Info.plist" "$1/Contents/Info.plist"
  cp -R "$SRC/ko.lproj" "$SRC/en.lproj" "$1/Contents/Resources/"
  echo "$STAMP" >"$1/Contents/Resources/source"
  sign "$1"
  # 허락은 「이 이름 + 이 팀」에 붙인다. 그대로 두면 인증서 이름에 묶여, 인증서를 새로 받으면 허락이 사라질 수 있다
  T=$(team "$1")
  if [ -n "$T" ]; then sign "$1" -r="designated => anchor apple generic and identifier \"$ID\" and certificate leaf[subject.OU] = \"$T\""; fi
  codesign --verify --strict "$1"
}

case $CMD in
  build)
    [ -n "$OUT" ] || { echo "usage: $0 build <path.app>" >&2; exit 2; }
    [ ! -e "$OUT" ] || { echo "$OUT already exists" >&2; exit 1; }
    build "$OUT"
    ;;
  install)
    APP=${OTTO_TERMINAL_APP:-$HOME/Applications/OTTO 터미널.app}
    DIR=$(dirname "$APP")
    mkdir -p "$DIR"
    if [ -e "$APP" ]; then
      if ! is_adhoc "$APP" && [ -z "$WHO" ] && [ -z "$ADHOC" ]; then
        echo "the installed app is signed but no signing identity is set (OTTO_SIGN_IDENTITY or $CONF). Replacing it would lose its permissions. Use --adhoc to do it anyway" >&2
        exit 1
      fi
      same=
      if is_adhoc "$APP"; then [ -z "$WHO" ] && same=1; else [ -n "$WHO" ] && same=1; fi
      if [ -n "$same" ] && [ "$(cat "$APP/Contents/Resources/source" 2>/dev/null)" = "$STAMP" ] && codesign --verify --strict "$APP" 2>/dev/null; then
        echo "already installed: $APP"
        exit 0
      fi
    fi
    NEW=$DIR/.otto-terminal-new-$$.app
    trap 'rm -rf "$NEW"' EXIT
    build "$NEW"
    # 도는 지킴이의 신분은 제 앱 파일이 남아 있어야 유지된다 → 옛 앱은 옆으로 옮겨 두고, 쓰는 것이 없어진 뒤에 지운다
    [ ! -e "$APP" ] || mv "$APP" "$DIR/.otto-terminal-old-$(date +%s)-$$.app"
    mv "$NEW" "$APP"
    for o in "$DIR"/.otto-terminal-old-*.app; do
      [ -e "$o" ] || continue
      [ -n "$(/usr/sbin/lsof -t "$o/Contents/MacOS/otto-terminal" 2>/dev/null)" ] || rm -rf "$o"
    done
    echo "installed: $APP"
    if [ -z "$WHO" ]; then echo "warning: signed adhoc. macOS forgets the permissions whenever this app is rebuilt" >&2; fi
    ;;
  *)
    echo "usage: $0 install [--adhoc] | build <path.app> [--adhoc]" >&2
    exit 2
    ;;
esac

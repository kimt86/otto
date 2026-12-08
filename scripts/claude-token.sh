#!/bin/zsh
# 지금 Claude 계정의 setup-token 을 표준 출력으로 낸다(줄바꿈 없음). 못 읽으면 아무것도 내지 않고 1 로 끝난다.
# 지금 계정 = ~/.otto-relay/account 한 줄(OTTO 계정 전환·자동 전환이 바꾼다 — apps/core/src/accounts.ts, account-auto.ts).
# 계정 → 키체인 항목 이름은 config/accounts.json(모르는 이름·빈 줄이면 첫 계정). 값은 키체인에서만 읽고 어디에도 적지 않는다.
# --primary: 지금 계정 대신 평소 계정(config/accounts.json 의 auto.primary = A)의 열쇠. 자동 전환과 상관없이 늘 A.
# --primary 는 자동 전환과 상관없이 늘 평소 계정을 써야 하는 예약 작업용(모모에서 이어받음).
root=${0:A:h:h}
if [[ "$1" == --primary ]]; then
  id=$(/usr/bin/python3 -I -c '
import json, sys
try:
    print((json.load(open(sys.argv[1], encoding="utf-8")).get("auto") or {}).get("primary") or "")
except Exception:
    sys.exit(1)
' "$root/config/accounts.json") || exit 1
else
  id=$(head -n 1 "$HOME/.otto-relay/account" 2>/dev/null | tr -d '[:space:]')
fi
svc=$(/usr/bin/python3 -I -c '
import json, sys
try:
    accts = json.load(open(sys.argv[1], encoding="utf-8")).get("accounts") or []
except Exception:
    sys.exit(1)
pick = next((a for a in accts if a.get("id") == sys.argv[2]), accts[0] if accts else None)
if not pick or not isinstance(pick.get("keychain"), str):
    sys.exit(1)
print(pick["keychain"])
' "$root/config/accounts.json" "$id") || exit 1
token=$(/usr/bin/security find-generic-password -s "$svc" -w 2>/dev/null) || exit 1
[[ -n "$token" ]] || exit 1
print -rn -- "$token"

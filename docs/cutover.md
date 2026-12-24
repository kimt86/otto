# OTTO 바꿔치기 runbook (모모 → OTTO)

> U49. **실행은 사용자가 한다.** 에이전트는 이 문서의 명령을 돌리지 않는다 — 합성 DB 로 `scripts/cutover/dry-run.mjs` 만 돌린다.
> 근거: docs/migration.md §4.3·§5, docs/decisions.md O-06(모모 DB 이어받기), NOTES.md, 모모 docs/DECISIONS.md D-04(터널·DNS).
> 모모는 지우지 않는다. plist·data·DNS·ingress 를 남겨 두어 「15. 모모로 되돌리기」가 몇 분 안에 끝나게 한다.

## 한눈에

| 무엇 | 모모 | OTTO |
|---|---|---|
| 웹 주소 | momo.akadia.app → 127.0.0.1:8780 | **otto.akadia.app** → 127.0.0.1:8800 (Access 뒤) |
| 기계 주소 | momo-api.akadia.app → 127.0.0.1:8781 | **otto-api.akadia.app** → 127.0.0.1:8801 (Access 없음, 경로별 Bearer) |
| relay 리스너 / hook | 8782 / 8790 | 8802 / 8810 (터널에 붙이지 않음) |
| launchd Label | com.akadia.momo-core · com.akadia.momo-relay | **com.akadia.otto-core** · **com.akadia.otto-relay** |
| DB | ~/Projects/momo/data/momo.db | ~/Projects/otto/data/otto.db |
| Keychain | momo.* · momo-* | otto-* (아래 짝 표) |

순서: 0 미리 해 보기 → 1 멈춤 전 확인 → 2 멈추기·백업 → 3 Keychain → 4 이어받기 → 5 기록·보관함 가져오기 → 6 launchd → 7 Cloudflare → 8 Google OAuth(+ 할 일 가져오기) → 9 웹 푸시 → 10 안경 → 11 MCP → 12 relay → 13 그대로 두는 것 → 14 점검 → (안 되면) 15 되돌리기.
migration.md §5.2 순서에서 바꾼 것: Keychain 을 이어받기 앞으로(가져오기가 나날로그 열쇠·보관함 열쇠를 읽는다), 할 일 가져오기를 Google OAuth 뒤로(Google 할 일은 OTTO 본 연결 grant 로 읽는다) — docs/open-items/U49.md.

---

## 0. 미리 해 보기(바꿔치기 며칠 전, 모모는 켜 둔 채)

> 2026-12-09 미리 보기 연결을 해 두었다: DNS CNAME otto·otto-api(터널 8fde3367…), Access 앱 「otto」(owner 정책, momo 와 같은 로그인·세션), `~/.cloudflared/config.yml` 에 otto 두 줄(백업 config.yml.bak.before-otto), `com.akadia.otto-core` 등록(빈 data/otto.db, `.env` 의 OTTO_BACKGROUND=off). 그래서 본 바꿔치기 때 6절 launchd 등록·7절 Cloudflare 는 이미 되어 있다 — 6절은 `.env` 에서 OTTO_BACKGROUND=off 줄을 지우고 이어받기 뒤 `launchctl kickstart -k gui/$(id -u)/com.akadia.otto-core` 만 한다. 미리 보기 되돌리기: `launchctl bootout gui/$(id -u)/com.akadia.otto-core`, config.yml 을 백업으로 되돌리고 `launchctl kickstart -k gui/$(id -u)/com.cloudflare.cloudflared`.

```sh
cd ~/Projects/otto
pnpm install
pnpm -r typecheck && pnpm -r --workspace-concurrency=1 test && node scripts/check-secrets.mjs
node scripts/cutover/momo-coverage.mjs          # 모모 소스 파일 대조(O-02) — 「빠짐 0」 이어야 한다
node scripts/cutover/dry-run.mjs                 # 합성 DB 로 끝까지 — 「dry-run 통과」
```

모모 DB 사본으로 한 번 더(운영 DB 를 직접 주면 거절한다 — 사본만):

```sh
mkdir -p ~/otto-cutover
sqlite3 ~/Projects/momo/data/momo.db ".backup '$HOME/otto-cutover/momo-rehearsal.db'"
node scripts/cutover/dry-run.mjs --momo-db ~/otto-cutover/momo-rehearsal.db --keep
```

- dry-run 이 하는 일: 임시 폴더에서 이어받기·기록·보관함·할 일 네 스크립트를 `--apply` 로 돌리고(Google 은 가짜), 그 DB 로 otto-core 를 `OTTO_SECRETS=memory`·`OTTO_BACKGROUND=off` 로 28800~28899 빈 포트에 띄워 `/api/today`·`/api/plan`·`/api/records/ledger`·`/api/projects` 가 200 인지 본 뒤, lsof 로 찾은 그 PID 만 끈다. 바깥 네트워크 호출은 막고 센다(0 이어야 통과).
- `--ports` 로 포트를 고를 수 있지만 28800~28899 만 받는다. 8800·8801·8802·8803·8810·8780·8781·8782·8783·8790 은 거절.
- 실제 Google 읽기 미리 보기는 각 가져오기 스크립트의 기본 `--dry-run`(DB 사본에서 셈)으로 — 4·5·8절의 첫 명령.

- 처음 켤 때 볼 로그 줄(G1-7 — 뒤 작업을 켠 채 실제 모듈 전체를 띄우는 길은 시험 `core-background.test.ts` 가 바깥을 모두 끈 채로만 확인했다. 운영 첫 기동에서 바깥에 닿는 것 목록은 docs/open-items.md 「G1-7」 칸): 켠 지 30초 뒤 `HUD 실패` 줄이 없는지(Open-Meteo 날씨 — 끄는 env 없음), `계정 사용량 읽기 실패` 가 반복되지 않는지(cswap), `맡긴 일: Aside 를 쓰지 않음` 줄이 의도와 맞는지, `whisper-server 또는 모델이 없어` 줄이 나오지 않는지, `영상 글: 채널 N개` 줄, `리듬 스케줄러 실패`·`소식 보고 실패` 줄이 없는지.

## 1. 모모 멈춤 전 확인

- [ ] 모모 화면에 기다리는 승인 카드가 없다(있으면 처리하거나 거절).
- [ ] 진행 중인 Claude Code 세션이 「내 차례」에서 멈춰 있지 않다. 돌고 있는 세션은 끝나기를 기다린다.
- [ ] 안경 회의·실시간 듣기를 쓰고 있지 않다(안경 앱을 끔).
- [ ] 정한 알림 시각(아침 브리핑·저녁 정리) 직전이 아니다.
- [ ] 0절 dry-run 이 「통과」, momo-coverage 가 「빠짐 0」.
- [ ] 디스크 여유가 모모 data/ 크기의 3배 이상(`du -sh ~/Projects/momo/data`, `df -h ~`).
- [ ] 지금 상태를 적어 둔다(되돌릴 때 비교):
  ```sh
  launchctl print gui/$(id -u)/com.akadia.momo-core | head -20
  launchctl print gui/$(id -u)/com.akadia.momo-relay | head -20
  lsof -nP -iTCP:8780 -iTCP:8781 -iTCP:8782 -iTCP:8790 -sTCP:LISTEN
  lsof -nP -iTCP:8800 -iTCP:8801 -iTCP:8802 -iTCP:8810 -sTCP:LISTEN   # 비어 있어야 한다
  ```

## 2. 모모 멈추기·백업

```sh
# 멈추기(plist 파일은 지우지 않는다 — 되돌리기용)
launchctl bootout gui/$(id -u)/com.akadia.momo-core
launchctl bootout gui/$(id -u)/com.akadia.momo-relay
lsof -nP -iTCP:8780 -iTCP:8781 -iTCP:8782 -sTCP:LISTEN   # 비어 있어야 한다

# 백업(WAL 이라 cp 가 아니라 .backup — 모모 NOTES 35행)
STAMP=$(date +%Y%m%d-%H%M)
sqlite3 ~/Projects/momo/data/momo.db ".backup '$HOME/otto-cutover/momo-$STAMP.db'"
sqlite3 ~/otto-cutover/momo-$STAMP.db "PRAGMA integrity_check"         # ok
ditto ~/Projects/momo/data ~/otto-cutover/momo-data-$STAMP              # data/ 통째(기억·안경·영상 글·첨부)
cp ~/.cloudflared/config.yml ~/otto-cutover/cloudflared-config-$STAMP.yml
cp ~/.claude/settings.json ~/otto-cutover/claude-settings-$STAMP.json  # relay hook 되돌리기용(호스트마다)
ls -l ~/Projects/momo/data/momo.db-wal 2>/dev/null                     # 0 바이트이거나 없어야 한다(이어받기가 확인함)
```

## 3. Keychain — momo.* → otto-* 짝 표(값은 사용자가 넣는다)

이름만 적는다. 값은 화면·로그·셸 기록·프로세스 인자에 남기지 않는다. 계정 이름은 모두 `otto`.
저장 꼴이 두 가지다: 「글」 = 값 그대로(run-core.sh·accounts.ts 가 `security … -w` 로 읽음), 「b64」 = core 비밀 저장소 꼴(값의 base64 — apps/core/src/secrets/keychain.ts). 모모도 같은 꼴(계정만 momo)이라 Keychain 에 든 글자를 **풀지 않고 그대로** 옮기면 된다:

```sh
# 모모 항목 글자를 그대로 OTTO 이름으로(값은 화면·인자에 안 나옴 — printf 는 셸 안 명령, security -i 는 표준입력)
copy_kc() { local v; v="$(security find-generic-password -s "$1" -w)" || return 1; printf 'add-generic-password -U -s %s -a otto -w %s\n' "$2" "$v" | security -i; }
copy_kc momo.claude-oauth-token otto-claude-oauth-token
# 새 값을 손으로 넣을 때는 -w 뒤를 비워 물음에 붙여 넣는다(글 꼴만):
security add-generic-password -U -s otto-soniox-api-key -a otto -w
```

| 모모 이름 | OTTO 이름 | 꼴 | 비고 |
|---|---|---|---|
| momo.claude-oauth-token | otto-claude-oauth-token | 글 | run-core.sh 가 읽음 |
| momo.claude-token.<계정 id> | otto-claude-token-<계정 id> | 글 | 계정마다(config/accounts.json) |
| momo.soniox-api-key | otto-soniox-api-key | 글 | run-core.sh |
| momo.kakao-rest-key | otto-kakao-rest-key | 글 | run-core.sh |
| momo.audd-api-token | otto-audd-api-token | 글 | run-core.sh |
| momo.google-oauth-client | otto-google-oauth-client | b64 | 같은 OAuth 클라이언트 JSON(8절에서 리디렉트만 더함) |
| momo.google-oauth-grant | otto-google-oauth-grant | b64 | 옮기지 않는다 — 8절에서 새로 연결하면 생김 |
| momo.nanalog-oauth-client | otto-nanalog-oauth-client | b64 | `node scripts/cutover/copy-nanalog-keys.mjs` |
| momo.nanalog-oauth-grant | otto-nanalog-oauth-grant | b64 | `node scripts/cutover/copy-nanalog-keys.mjs` |
| momo.webpush-vapid | otto-webpush-vapid | b64 | 구독은 비우므로 새 열쇠여도 됨(비워 두면 core 가 만든다) |
| momo.relay-token | otto-relay-token | 글 | 12절 `pnpm relay:install` 이 물어서 넣음 |
| momo-openrouter | otto-openrouter | 글 | 비서 |
| momo-aside-openrouter | otto-aside-openrouter | b64 | 값 꼴이 다름(모모는 글, OTTO 는 비밀 저장소 꼴) — copy_kc 금지, 아래 node 한 줄로 |
| (없음) | otto-vault-key | b64 | 새로 — `node scripts/vault-key.mjs`(복구 문구는 `--export-once` 로 종이에) |

- otto-aside-openrouter(글 → b64, 값은 찍지 않음):
  ```sh
  cd ~/Projects/otto && node --input-type=module -e "import { execFileSync } from 'node:child_process'; import { KeychainSecrets } from './apps/core/src/secrets/keychain.ts'; const v = execFileSync('security', ['find-generic-password', '-s', 'momo-aside-openrouter', '-w'], { encoding: 'utf8' }).trim(); await new KeychainSecrets().set('otto-aside-openrouter', v);"
  ```
- momo-opencode-server → otto-opencode-server 줄은 2026-12-10 opencode 기능을 지우며 뺐다(otto-opencode-server·momo-opencode-server 는 2026-12-10 사용자 결정으로 지웠다).
- 이 표는 `scripts/cutover/inherit/run.ts` KEYCHAIN_PAIRS 와 같다(이어받기도 끝에 이 표를 출력한다 — 시험 `scripts/cutover/cutover-doc.test.ts` 가 둘이 같은지 본다).
- 확인: `security find-generic-password -s otto-claude-oauth-token >/dev/null && echo 있음`(값은 찍지 않는다).
- 계정 목록(C3-1): 저장소의 `config/accounts.json` 은 자리표시자(acct-a·b·c@example.com)라 그대로 쓰면 claude-swap 이 아는 메일과 달라 계정 바꾸기·자동 전환(primary → fallback)이 돌지 않는다. 실제 목록은 커밋하지 않는 `config/accounts.local.json` 에 두고, core 는 그것이 있으면 먼저 읽는다(`OTTO_ACCOUNTS_FILE` 이 있으면 그것이 우선). 모모 설정(읽기만)에서 만든다 — id·email·auto 그대로, keychain 이름만 otto-*:
  ```sh
  cd ~/Projects/otto && node scripts/cutover/make-accounts-local.mjs ~/Projects/momo/config/accounts.json config/accounts.local.json
  git check-ignore -q config/accounts.local.json && echo 추적 안 됨
  launchctl kickstart -k gui/$(id -u)/com.akadia.otto-core
  ```
  확인: 설정 → 계정 화면에 example.com 이 없고, 세 계정의 keychain 이름이 모두 `security find-generic-password -s <이름>` 으로 있음(값은 찍지 않는다). 2026-12-10 바꿔치기 때 이 단계가 빠져 03시대에 따로 했다(NOTES.md C3-1).

## 4. 이어받기(모모 DB·data/ → OTTO)

```sh
cd ~/Projects/otto
node scripts/cutover/inherit-momo.mjs --momo-db ~/Projects/momo/data/momo.db --otto-data ~/Projects/otto/data            # 미리 보기(아무것도 안 씀)
node scripts/cutover/inherit-momo.mjs --momo-db ~/Projects/momo/data/momo.db --otto-data ~/Projects/otto/data --apply    # otto.db·data/ 를 씀
```

- 모모 DB 는 `immutable=1` 로 읽기만 하고 `.backup` 으로 복사한다. 모모 DB 는 바뀌지 않는다.
- 하는 일: 마이그레이션 27~ · projects 채우기 · push_subscriptions 비우기 · 대기 제안 → 후보함 · data/ 의 memory·g2·videos·drafts·agent-workdir·momo-uploads·models·voice 복사(account* 제외). 모모 data 의 samples·model-eval·backups 는 OTTO 가 읽지 않아 옮기지 않는다.
- 대화의 에이전트 세션 기록(C2-1): `sdk_session_started=1` 인 thread 가 가리키는 `<sdk_session_id>.jsonl` 만 모모 `data/claude-config/projects/-Users-…-momo-data-agent-workdir/` → OTTO `data/claude-config/projects/-Users-…-otto-data-agent-workdir/` 로 복사한다(있으면 건너뜀, 수정 시각 그대로). claude-config 전체(1만 7천여 파일)는 옮기지 않는다. 이게 없으면 지난 대화에 이어 말할 때 resume 이 「No conversation found with session ID」로 실패한다(2026-12-10 바꿔치기 때 빠져 손으로 21개 복사 — NOTES.md). 모모 쪽에 없는 세션은 출력에 id 를 남기고, OTTO 는 그 대화를 이어 말할 때 DB 최근 원문을 씨앗으로 새 세션으로 연다.
- 확인: `sqlite3 -readonly data/otto.db "select sdk_session_id from threads where sdk_session_started=1" | while read id; do [ -f "data/claude-config/projects/-Users-akadia-Projects-otto-data-agent-workdir/$id.jsonl" ] || echo "없음 $id"; done` 가 아무것도 찍지 않는다.
- 이미 `data/otto.db` 가 있으면 멈춘다(`--force` 는 다시 할 때만).

## 5. 기록·보관함 가져오기(나날로그 Google → OTTO DB)

열쇠: 3절의 otto-nanalog-oauth-*(copy-nanalog-keys.mjs)·otto-vault-key 가 먼저.

```sh
node scripts/cutover/import-google-records.mjs              # 미리 보기(DB 사본에서 셈)
node scripts/cutover/import-google-records.mjs --apply
node scripts/cutover/import-google-vault-photos.mjs         # 사진 수·용량·디스크 여유를 먼저 보임
node scripts/cutover/import-google-vault-photos.mjs --apply
```

- Google 은 읽기만. 다시 돌려도 같은 행은 한 줄(ext_id). 할 일은 8절 뒤(import-tasks).

## 6. launchd — com.akadia.otto-core · com.akadia.otto-relay 등록

```sh
cd ~/Projects/otto
cp .env.example .env     # 처음 한 번 — OTTO_OWNER_EMAIL·CF_ACCESS_TEAM_DOMAIN·CF_ACCESS_AUD(7절)·OTTO_OWNER_NAME 을 채움. 비밀값은 .env 가 아니라 Keychain
pnpm --filter @otto/web build                       # core 가 apps/web/dist 를 바로 내준다
mkdir -p ~/Library/Logs/otto
sed -e "s#__REPO__#$HOME/Projects/otto#g" -e "s#__HOME__#$HOME#g" \
  scripts/launchd/com.akadia.otto-core.plist.template > ~/Library/LaunchAgents/com.akadia.otto-core.plist
plutil -lint ~/Library/LaunchAgents/com.akadia.otto-core.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.akadia.otto-core.plist
curl -s http://127.0.0.1:8800/healthz; curl -s http://127.0.0.1:8801/healthz; curl -s http://127.0.0.1:8802/healthz
tail -f ~/Library/Logs/otto/core.log                 # 「web http://127.0.0.1:8800 · machine … · relay …」 줄
```

- com.akadia.otto-relay 는 12절 `pnpm relay:install <호스트> --load` 가 plist 를 쓰고 등록한다(저장소에서 launchctl 을 부르는 곳은 relay install --load 한 곳뿐).
- opencode LaunchAgent 는 등록하지 않는다(13절). OTTO 의 opencode 기능은 2026-12-10 지웠다(plist 틀도 지움).

## 7. Cloudflare — 터널 ingress·DNS·Access 앱

새 터널을 만들지 않는다. 이 맥의 로컬 관리형 터널(`~/.cloudflared/config.yml`)에 두 줄을 더한다(맨 끝 catch-all 앞). 모모 두 줄은 지우지 않는다(되돌리기용).

```yaml
ingress:
  # … 모모 줄(momo.akadia.app → 8780, momo-api.akadia.app → 8781)은 그대로 …
  - hostname: otto.akadia.app
    service: http://127.0.0.1:8800
  - hostname: otto-api.akadia.app
    service: http://127.0.0.1:8801
  - service: http_status:404
```

- `cloudflared tunnel ingress validate` 로 검사한 뒤 cloudflared 를 쓰던 방식대로 다시 띄운다.
- **DNS 는 대시보드에서** 만든다: akadia.app 존 → CNAME `otto`·`otto-api` → `<터널 ID>.cfargotunnel.com`(Proxied). `cloudflared tunnel route dns` 는 쓰지 않는다 — 이 맥의 cert.pem 이 다른 존에 묶여 있어 엉뚱한 레코드를 만든 적이 있다(모모 D-04).
- **Access 앱**: Zero Trust → Access → Applications → Self-hosted, 도메인 `otto.akadia.app`, 정책은 사용자 이메일 하나. 앱의 AUD 태그를 `.env` 의 `CF_ACCESS_AUD` 에, 팀 도메인을 `CF_ACCESS_TEAM_DOMAIN` 에 넣고 core 를 다시 띄운다: `launchctl kickstart -k gui/$(id -u)/com.akadia.otto-core`.
- `otto-api.akadia.app` 에는 Access 앱을 두지 않는다(안경·MCP·건강 받기·Google 콜백이 경로별 Bearer·일회용 state 로 막는다). relay 는 터널을 쓰지 않으므로 모모의 /relay 서비스 토큰 앱도 필요 없다.
- 확인: 브라우저로 https://otto.akadia.app → Access 로그인 → OTTO 화면. `curl -s -o /dev/null -w '%{http_code}' https://otto-api.akadia.app/healthz` → 200, `https://otto-api.akadia.app/api/today` → 404(기계 주소에는 앱 API 가 없다).

## 8. Google OAuth — 리디렉트 추가, 새로 연결, 할 일 가져오기

- Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → otto-google-oauth-client 에 넣은 OAuth 클라이언트 → 승인된 리디렉션 URI 에 **`https://otto-api.akadia.app/google/callback`** 을 더한다(모모 것은 되돌리기용으로 남김).
- OTTO 설정 → Google → 연결(새 동의). otto-google-oauth-grant 가 생긴다.
- 할 일 가져오기:
  ```sh
  node scripts/cutover/import-tasks.mjs            # 미리 보기
  node scripts/cutover/import-tasks.mjs --apply    # 열린 할 일만(끝난 것도 원하면 --include-done)
  ```

## 9. 웹 푸시 다시 구독

- 이어받기가 옛 구독(momo.akadia.app 출처)을 비웠다. 폰·맥에서 https://otto.akadia.app 를 열고 홈 화면에 추가(새 PWA) → 설정 → 알림 켜기 → 「시험 알림」.
- 모모 PWA 아이콘은 지워도 된다(되돌릴 때 다시 추가).

## 10. 안경 플러그인 새 판(기기 토큰 그대로)

```sh
pnpm --filter @otto/g2 pack        # apps/g2/otto.ehpk — 서버 주소 wss://otto-api.akadia.app/g2/stream
```

- Even Hub 로 otto.ehpk 를 설치한다(패키지 app.akadia.otto).
- 기기 토큰은 해시로 kv `g2.devices` 에 이어받았다 — 같은 기기 ID·토큰으로 붙으면 다시 짝 맺지 않는다. 새 패키지가 저장소를 따로 써서 토큰이 없으면 첫 연결에 4자리 번호가 한 번 뜬다 → OTTO 설정 → 안경에서 허용. 옛 기기 줄은 그 뒤 「끊기」.

## 11. MCP 주소 바꾸기(토큰 그대로)

- MCP 토큰은 해시로 이어받았다. 클라이언트(테오) 설정의 주소만 `https://momo-api.akadia.app/mcp` → **`https://otto-api.akadia.app/mcp`**. Bearer 토큰 값은 그대로.
- 확인: 클라이언트에서 tools/list 가 todo_list·records_read 를 포함.

## 12. relay — 호스트마다 otto-relay 설치·hook 다시 걸기(8810)

momo-relay 를 쓰던 호스트마다(이 맥 포함):

```sh
launchctl bootout gui/$(id -u)/com.akadia.momo-relay 2>/dev/null   # 2절에서 이미 했으면 넘어감
cd ~/Projects/otto
pnpm relay:install <호스트 이름> --load    # 토큰을 물음(웹 설정에서 받은 값 또는 모모 relay 토큰 값) → Keychain otto-relay-token · ~/.otto-relay · hook · com.akadia.otto-relay 등록
pnpm relay:hooks                           # relay 를 고친 뒤 hook 만 다시 쓸 때
grep -c '127.0.0.1:8790' ~/.claude/settings.json   # 0 이어야 한다 — 남았으면 그 모모 hook 줄만 지운다(백업은 2절)
grep -c '127.0.0.1:8810' ~/.claude/settings.json   # 1 이상
```

- relay 는 core 의 127.0.0.1:8802 에 붙는다(터널 아님 — 모모 D-13 과 같음). 새로 연 Claude Code 세션부터 OTTO 작업실에 보인다.

## 13. 그대로 두는 것

- **opencode LaunchAgent**(모모 app.momo.opencode — opencode serve 127.0.0.1:4096): 2026-12-10 사용자 결정으로 폐기 — bootout·plist 지움(사본 ~/otto-cutover/app.momo.opencode.plist). 되돌리기에서도 다시 켜지 않는다.
- **herdr LaunchAgent**(com.akadia.herdr): 그대로. `/opt/homebrew/bin/herdr server` 를 바로 띄워 모모 폴더에 기대지 않는다.
- **herdr-attach LaunchAgent**(com.akadia.herdr-attach): 2026-12-24 OTTO 로 옮겼다(O-110). 파일은 scripts/launchd/herdr-attach-once.py 와 com.akadia.herdr-attach.plist.template.
- 모모 plist 파일·저장소·data/·momo.akadia.app DNS·ingress 줄·Access 앱·OAuth 리디렉트: 한 주 동안 그대로(되돌리기용).

## 14. 점검 목록

- [ ] `lsof -nP -iTCP:8800 -iTCP:8801 -iTCP:8802 -iTCP:8810 -sTCP:LISTEN` — 넷 다 LISTEN, 8780·8781·8782·8790 은 없음.
- [ ] `launchctl print gui/$(id -u)/com.akadia.otto-core` state = running, `…/com.akadia.otto-relay` running.
- [ ] https://otto.akadia.app — Access 로그인 뒤 오늘·계획·기록·작업실·들은 것 다섯 탭이 열린다.
- [ ] 오늘: 일정(Google)·할 일(가져온 것)이 보인다. 계획: 목표 화면. 기록: 가계부·일기 줄 수가 5절 출력과 같다.
- [ ] 작업실: 프로젝트가 이어받기 출력의 수만큼, 새 Claude Code 세션이 보이고 권한 카드가 온다.
- [ ] 대화 시트: 모모 대화가 「OTTO 소식」 한 줄로 이어졌고 새 말에 답한다.
- [ ] 시험 알림이 폰에 온다(9절).
- [ ] 안경: 받아쓰기 자막이 뜬다(10절). 들은 것 탭에 대화가 쌓인다.
- [ ] MCP 클라이언트가 붙는다(11절).
- [ ] 설정 → 계정 화면에 자리표시자 메일(example.com)이 없다 — 있으면 3절 「계정 목록」을 빠뜨린 것.
- [ ] 설정 → 사용량·계정 화면이 열린다. 기억 화면에 모모 기억 파일이 있다.
- [ ] 설정 > 연결 > 운동 자동 가져오기 토큰을 만들고 단축어로 한 번 보내 본다(docs/health-ingest.md 「단축어 만들기」 — 답의 created·merged 를 보고, 그날 말로 적은 운동이 있으면 merged 1 로 한 줄에 맞춰졌는지 기록 「운동」에서 본다).
- [ ] `tail -100 ~/Library/Logs/otto/core.log` 에 반복 오류가 없다. `~/.otto-relay` 로그에 끊김 반복이 없다.
- [ ] 하루 뒤: 아침 브리핑·저녁 정리 알림이 정한 시각에 왔다.

## 15. 모모로 되돌리기

OTTO 를 쓴 동안 OTTO 에만 쌓인 것(새 대화·할 일·기록·후보)은 모모로 돌아가지 않는다. 되돌리기 전에 `sqlite3 ~/Projects/otto/data/otto.db ".backup '$HOME/otto-cutover/otto-rollback-$(date +%Y%m%d-%H%M).db'"` 로 남겨 둔다.

```sh
# 1) OTTO 멈추기(plist 는 남겨도 됨)
launchctl bootout gui/$(id -u)/com.akadia.otto-relay
launchctl bootout gui/$(id -u)/com.akadia.otto-core
lsof -nP -iTCP:8800 -iTCP:8801 -iTCP:8802 -iTCP:8810 -sTCP:LISTEN   # 비어 있어야 한다

# 2) relay hook 되돌리기(호스트마다) — 2절 백업으로
cp ~/otto-cutover/claude-settings-<STAMP>.json ~/.claude/settings.json

# 3) 모모 다시 켜기 — 모모 DB 는 이어받기가 읽기만 했으므로 그대로다
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.akadia.momo-core.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.akadia.momo-relay.plist
lsof -nP -iTCP:8780 -iTCP:8781 -iTCP:8782 -iTCP:8790 -sTCP:LISTEN
```

- 모모 DB 가 이상하면 2절 백업으로: 모모를 멈춘 채 `cp ~/otto-cutover/momo-<STAMP>.db ~/Projects/momo/data/momo.db`(옆 -wal·-shm 은 먼저 치움).
- Cloudflare: 모모 ingress·DNS·Access 는 지우지 않았으므로 할 일 없음. otto 두 줄을 빼려면 config.yml 을 2절 백업으로 되돌리고 cloudflared 를 다시 띄운다.
- 푸시: 모모 PWA 에서 알림을 다시 켠다(OTTO 이어받기는 모모 구독을 건드리지 않았다).
- 안경: 12-10 사용자 지시로 Even Hub 의 모모 앱(app.akadia.momo, 빌드 49개)을 지웠다. 되돌리려면 `~/otto-cutover/momo-g2-0.4.1.ehpk`(마지막 Beta 판)를 `evenhub create` 로 다시 올리고 Beta 로 promote·테스터 초대 뒤 폰에서 Install. MCP: 클라이언트 주소를 momo-api 로.
- OTTO 안경 앱: 12-10 Even Hub 에 app.akadia.otto 를 `evenhub create` 로 새로 만들고 0.5.3 을 Beta 로 올렸다. 테스터 초대가 필요하다(계정 주인도 초대를 받아들여야 목록에 뜸 — 가설).
- Keychain otto-* 는 남겨도 모모에 영향이 없다.

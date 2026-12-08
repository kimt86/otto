# 열린 항목 — 묻지 않고 기본값으로 정한 것

> 구현 중 정해지지 않은 선택은 추천 기본값으로 정하고 여기에 한 줄씩 남긴다. 형식: 「무엇을 · 어떻게 정했나 · 왜」. 최종 검토 때 사용자가 보고 바꿀 수 있다.
> 단위 번호는 docs/migration.md §7.

## 계획 단계(2026-12-08)
- 표 구조 · 모모 마이그레이션 1~26 을 글자 그대로 두고 OTTO 표는 27 부터 붙인다 · 모모 DB 를 `.backup` 으로 열면 옮기기 스크립트 없이 이어지고(O-06), 대가는 `momo_shifts`·kv `momo.*` 같은 모모 이름이 남는 것뿐이다.
- 포트 · web 8800·machine 8801·relay 리스너 8802·relay hook 8810 · 작업 지시의 8800/8801 에 모모와 같은 간격(+2·+10)을 맞췄다.
- Keychain 이름 · 모모 `momo.xxx`·`momo-xxx` 를 모두 `otto-xxx` 로(예: otto-claude-oauth-token, otto-google-oauth-grant) · 작업 지시 「otto-*」 한 가지 꼴로 통일.
- 환경 변수·폴더 · `OTTO_*`, relay 폴더 `~/.otto-relay`, 패키지 `@otto/*` · 모모와 섞여 돌 때 서로 읽지 않게.
- 비밀 보관함 열쇠 백업(O-16 「구현 전에 정할 것」) · AES-256-GCM 열쇠는 Keychain otto-vault-key, 백업은 `scripts/vault-key.mjs --export-once` 가 복구 문구를 화면에 한 번만 보여 주고 사용자가 따로 보관(파일로 쓰지 않음) · 열쇠가 디스크·백업에 평문으로 남지 않고, 맥을 잃어도 복구 문구로 되살린다.
- 사진 양과 맥 디스크(O-16 「구현 전에 정할 것」) · 가져오기 스크립트(U47)가 먼저 개수·총용량을 세고 디스크 여유보다 크면 멈춘다. 실제 양은 바꿔치기 전 사용자가 dry-run 으로 잰다 · 아직 재지 않은 값으로 정하지 않으려고.
- Apple 건강·Garmin 가져오기 길(O-16 「조사 뒤 정한다」) · 둘 다 `POST /ingest/health`(Bearer 토큰, JSON 한 꼴)로 받는다. Apple 건강은 iOS 단축어 자동화로 보내고, Garmin 은 Garmin Connect → Apple 건강 동기화를 거쳐 같은 길로 들어오게 하는 것을 기본으로 한다 · 입구를 하나로 두면 core 코드가 하나고, Garmin API 승인 절차 없이 시작할 수 있다(가설: Garmin Connect 의 Apple 건강 쓰기가 운동 종류를 충분히 넘김 — 바꿔치기 뒤 확인).
- 목표 권장 상한 · 주 5·월 3·연 5(kv 로 바꿈) · frame 계획 탭 회의 2 의 예시 값 중 주는 위쪽(3~5 의 5)을 골라 처음엔 덜 잔소리하게.
- 브리핑·정리 시각 · 평일 07:30·21:30, 주말 09:00·21:30 · frame 성격·알림 회의 2 의 예시 값 그대로.
- 주 중반 점검 시각 · 수요일 12:00 · 「수요일쯤」(O-18)에서 점심 무렵이 조용 시간·업무 시작과 겹치지 않아서.
- 회의 감지 조건(회의록 권함) · 같은 대화가 10분 넘게 이어지고 화자 2명 이상 · 모모 대화 묶음 규칙(10분)과 맞추고, 혼잣말·짧은 통화를 거르려고. 써 보며 고친다.
- 한 줄 갈라 넣기 길 · 규칙 파서 먼저, 모르면 light 모델 · 흔한 줄(금액·거리·세트)은 모델 없이 빠르고 비용이 없다.
- 세는 법 제안 길 · 규칙 먼저, 모르면 light 모델 · 같은 까닭.
- 할 일·목표·프로젝트 권하기 · 첫 판은 낱말 겹침 규칙, 모델은 인터페이스만 · 시험할 수 있고 비용이 없다. 써 보며 모델로 바꿀 수 있게.
- 반복 할 일 규칙 · 매일·평일·매주 요일·매월 날짜 네 가지 · Google 할 일·나날로그에서 쓰던 범위.
- 「프로젝트에 시키기」 고르기 · 코드 일(저장소가 붙은 프로젝트 + 고치기·시험·커밋 같은 낱말)이면 세션, 웹·앱 일(사이트·예약·주문 같은 낱말)이면 Aside, 확신 낮으면 후보 둘 · O-19 문장을 그대로 규칙으로.
- 「오토야」 되돌릴 수 없는 행동 목록 · 메일 보내기, 바깥 메시지 보내기, Claude Code 세션에 명령 보내기(보낸 글은 못 거둠), 보관함 값 지우기 · 되돌리기 함수를 만들 수 없는 것만 묻는다(O-14).
- 기록 앱 종류 · 가계부·일기·캘린더·운동·식사·독서·여행·메모·비밀 보관함·사진·직접 만드는 앱·영상 글 · O-15·O-16·frame 기록 회의(할 일 앱은 뺌, 사진은 나날로그 media 를 따로 앱으로).
- 나날로그 하루 정리(모모 momo/nanalog-daily — 전날 대화로 기록 초안) · 따로 두지 않고 대화 정리에서 나온 기록 후보를 후보함(kind=record)으로 넣고 저녁 정리에서 확인 · 후보함 하나로 모으면 확인하는 곳이 하나다(frame 들은 것 회의 1).
- 모모 「소식」(reporter) · 알림 엔진(U30)으로 옮기고, 설정 안 소식 목록은 남긴다 · O-18 「받는 곳은 푸시 한 줄 + 오늘 띠」.
- 웹 푸시 구독 · 이어받을 때 비운다(사용자가 otto.akadia.app 에서 다시 켬) · 주소(origin)가 바뀌면 옛 구독을 못 쓴다.
- G2 플러그인 · 같은 화면, 서버 주소만 otto-api 로 바꾼 새 판. 기기 토큰은 kv `g2.devices` 해시를 이어받아 다시 짝 맺지 않는다 · frame 들은 것 회의 2 「연결만 옮긴다」.
- MCP 도구 · 모모 도구 그대로 + OTTO 할 일·기록 읽기 도구 둘(todo_list·records_read), 쓰기 도구는 넣지 않음 · 테오가 회의 중 할 일·기록을 볼 수 있게 하되 바깥에서 쓰는 길은 열지 않는다.
- opencode serve·herdr LaunchAgent · 모모 것(app.momo.opencode, com.akadia.herdr*)을 그대로 같이 쓴다 · 모모 전용이 아니고, 바꾸면 운영 설정을 건드리게 된다. 이름 정리는 바꿔치기 뒤.
- org_* 표(모모 팀장 체계 — 코드 없음) · 표만 남기고 코드는 옮기지 않는다 · 모모에서도 쓰는 코드가 없다(db.ts 에만 있음).
- 나날로그 lib · 웹 앱 화면에는 옮기지 않고, 가져오기 스크립트(U47)가 읽는 부분만 scripts/cutover/nanalog-read/ 로 복사 · 기록 원본이 OTTO DB 라(O-15) 시트 형식 코드가 앱에 필요 없다.
- 시험 수 셈 · 모모 시험 수는 grep 셈(it/test 줄)으로 쟀다 · vitest 를 모모 폴더에서 돌리지 않으려고(모모 저장소는 읽기만). vitest 실행 수와 조금 다르다.

## 계획 고침(2026-12-08, advisor 검토)
- 후보함 promise·record 넣기 · promise 는 후보 글의 날짜를 붙인 할 일(날짜 없으면 오늘, U27), record 는 한 줄 갈라 넣기로 보내고 되돌리기를 그대로 씀(U28) · 새 길을 만들지 않고 이미 있는 할 일·한 줄 경로를 다시 쓰면 확인·되돌리기가 한 가지다.
- 로컬 받아쓰기 서버 포트 · OTTO_WHISPER_PORT 기본 8803(exact 8804·영어 8805·qwen 8808 — 모모의 +1·+2·+5 간격), 시험·OTTO_BACKGROUND=off 에서는 띄우지 않음 · 모모 8783~8788 과 겹치지 않고 OTTO 포트 줄(88xx)에 둔다.
- 뒤 작업 끔 스위치 · OTTO_BACKGROUND=off 면 계정 자동 전환·영상 감시·스케줄러·whisper/qwen·소리 분류·opencode·Aside 폴링을 돌리지 않고, OTTO_SECRETS=memory 면 Keychain 을 안 씀. Access 끔은 127.0.0.1·시험 모드에서만 · 시험·dry-run 서버가 실제 계정·모델·바깥 네트워크를 건드리지 않게.
- relay 설치 · 기본은 plist·hook 설정을 파일로만 쓰고 launchctl 은 --load 를 줄 때만(그 분기 하나만 grep 허용 목록) · 모모 install.ts 는 launchctl 을 바로 부르는데, 바꿔치기 전에 운영 launchd 를 건드리지 않으려고.
- 에이전트 도구 묶음 · runtime 은 주입식 레지스트리, 도구는 제 단위에서 등록, 나날로그 도구는 안 옮김 · 단위 순서대로 typecheck 가 통과하게(모모 runtime 은 cc·google·listen·projects 를 직접 import).
- glance·today 의 들은 것 함수 · U14 에서 쓰는 함수만 core/src/heard/day-view.ts 로 떼고 glance 는 U35a 에서 다시 짬 · insights·listen-tools·talk-auto 가 glance·today 를 import 해서.
- 기록 표 공통 칸 · 모든 rec_*·custom_rows·vault_items·rec_photos 에 source_line_id 와 ext_id(UNIQUE, NULL 허용), todos 는 (source, source_ref) UNIQUE · 되돌리기와 가져오기 다시 돌리기가 표마다 같은 방식으로 된다.
- 프로젝트 목표 태그 권함 · 목표나 프로젝트가 생길 때 낱말 겹침으로 project_goal_tags(suggested=1), 사용자가 확인하면 suggested=0 · 다른 권하기와 같은 첫 판 규칙(모델은 인터페이스만).
- 큰 단위 나누기 · U35(→a /api/today·화면 틀, b 할 일 화면), U36b 돌아보기 화면, U37(→a 공간·홈·한 줄, b 가계부·일기·캘린더·메모), U42(→a core 라우터, b 화면), U47b 보관함·사진 · 한 커밋에 시험이 통과할 크기로. 단위 수 49 → 55.

## 계획 고침 2차(2026-12-08, advisor 의존 검토)
- relay U07·U08 · 한 단위(U07 heavy)로 합침 · relay main.ts 가 U08 처리기 13개를 import 해서 나누면 typecheck 가 깨지고, 「등록 목록」으로 바꾸는 것보다 6,172줄 복사를 한 번에 하는 편이 모모 코드에서 덜 벗어난다.
- 작업실 웹 U40·U41 · 순서를 바꿔 U40 = 잎·탭(문서·메모·아티팩트·사용량·opencode·시안·셸), U41 = 세션 화면 조립 · session-view·screen·composer 가 탭·drafts·opencode-model 을 import 하므로 잎 먼저. 한 단위로 합치면 13,003줄+CSS 6,145 로 한 커밋에 너무 크다.
- 웹 잎 당기기 · prompt-file·prompt-image·hints·drafts.ts·sessions·usage·home·todo-model·phone-mic(통째로)는 U16, side-width·draft-window·drafts.tsx·draft-view·account-menu·accounts·path-links 는 U17 · 앞 단위 복사 파일(api·approvals·momo-chat·dictate·badges·nav-width·root·rail)이 import 하는 잎이라 typecheck 를 단위마다 닫으려고. phone-mic 은 api.ts 만 써서 쪼개지 않고 통째로.
- news-feed·news-waiting·insights-view · 새 단위 U41b 로 미룸 · glance(U35a 다시 짬)·sessions·momo-chat 을 import 해서 U19 시점에는 닫히지 않는다.
- cc 프로젝트 도구 · U09 의 cc/tools 에서 빼고 U20 에서 등록 · ProjectsService 는 U20 에서 새로 짜므로 인터페이스를 미리 만들 까닭이 없다.
- cc/tokens·api/cc-opencode · U09 로 당김 · 각각 repo·cc/opencode 만 써서 잎이고, cc.test·opencode.test 를 U09 에서 통과시키려고.
- config 의 retentionConfig·opencode DEFAULT_MODEL · U01 에서는 config.ts 안 임시 상수, U09·U12 에서 원래 모듈로 옮김 · U01 에 그 모듈이 없다.
- api/approvals 의 Google · U03 은 실행 함수 하나짜리 인터페이스 주입, U05 가 실제 커넥터를 붙임 · U03 이 U05 를 기다리지 않게.
- api/otto(모모 api/momo) 의 CcService·Briefing · 선택 주입(없으면 그 칸 끔), NanalogDaily 는 뺌 · U04 시점에 cc·briefing 이 없고 나날로그는 안 옮김(O-15).
- O-14 받는 쪽 · 대화 시트 결과 줄 되돌리기와 웹 푸시 undo action(서비스 워커 notificationclick)은 U44, g2 HUD 한 줄은 U29 · 되돌리기 API 가 U29 에서 생기므로 화면 쪽은 그 뒤 한 단위에 모음.
- 설정 리듬 칸 화면 · U30 에서 설정 화면(U19 자리)에 브리핑·정리 시각·조용 시간·하루 상한을 이어 화면 시험까지 · 값을 만드는 단위가 화면도 닫는 편이 빠짐이 없다.
- 나날로그 settings-view·wipe·settings-nanalog · 안 옮김(§2.1) · 나날로그 Google 시트 설정·지우기라 기록 원본이 OTTO DB 인 OTTO 에는 할 일이 없다.
- 모모 소스 대조 · U49 에 scripts/cutover/momo-coverage.mjs(모모는 읽기만) — 모든 모모 소스 파일이 OTTO 에 있거나 §2.1 안 옮김 목록에 있어야 통과 · O-02(모모 전부)를 사람 눈이 아니라 시험으로 확인.

## U01 에서 정한 기본값(2026-12-08)
- Keychain 키 이름 · otto-claude-oauth-token·otto-opencode-server·otto-openrouter·otto-soniox-api-key 로 정함(config.ts KEYCHAIN_NAMES) · 모모의 momo.*·momo-* 와 겹치지 않고 머리 otto- 로 한 번에 찾는다.
- DB 파일 경로 · config 에 dbFile(기본 otto.db, OTTO_DB_FILE)을 두고 dbPath() 로 합침 · 모모는 main.ts 에 문자열로 박았음.
- 모노레포 패키지 위치 · @otto/core·web·relay·g2 는 apps/, @otto/shared 는 packages/, 커넥터 둘은 connectors/ · 모모와 같은 배치.
- 루트 test 스크립트 · pnpm -r --workspace-concurrency=1 --if-present test · 모모에서 병렬 시험이 시간을 넘긴 적 있어서.
- 임시 retention·DEFAULT_MODEL · config.ts 안에 두고 환경 변수 이름만 OTTO_RETENTION_*·OTTO_OPENCODE_MODEL 로 바꿈 · U09·U12 에서 원래 모듈로 옮김.
- ModelTier 타입 · packages/shared index 에 먼저 둠 · config 가 쓰고, U06 에서 shared 나머지가 들어옴.

## U02(2026-12-08)
- 모모 마이그레이션 개수 · 계획은 25개로 적었으나 모모 db.ts 의 MIGRATIONS 는 실제 26개(v26 = Aside 셋째 판, aside_master_messages·aside_kv)라 26개를 글자 그대로 옮기고 OTTO 표는 27 부터, 고정본은 momo-schema-v26.sql 로 했다 · 일부만 옮기면 U34(Aside 마스터)와 모모 DB 이어받기에서 표가 모자란다. docs/migration.md·NOTES.md 의 숫자를 같이 고쳤다.
- 임시 타입 · core db/repo.ts 가 쓰는 ApprovalStatus·CcSessionState·ContextUsage(shared), CcSession·CcSituation(connector-claude-code), SecretStore(connector-google)만 타입으로 먼저 두었다(U05·U06 에서 모모 코드 전체로 덮어씀) · 단위 순서대로 typecheck 가 통과하게.
- 비밀 저장소 위치 · keychain.ts 의 계정 이름 `otto`, 메모리 구현은 memory-secrets.ts 한 곳(keychain.ts 안 중복 제거) · 중복 구현이 어긋나지 않게.
- .gitignore · `secrets/` → `/secrets/`(루트만) · 모모는 apps/core/src/secrets/keychain.ts 가 git 에서 빠져 있었다(worktree 에 없음).
- 고정본 만들기 · snapshot 스크립트는 모모 db.ts 를 import 하지 않고 소스에서 MIGRATIONS 배열만 잘라 실행 · 모모의 다른 코드를 돌리지 않으려고. 개수가 26이 아니면 멈춘다.

## U03(2026-12-08)
- 모듈 등록 모양 · `OttoModule { name, setup?, routes?: {web?, machine?, relay?}, attach?, background?, close? }`, 차례는 setup(모두) → routes → 리스너 → attach → background. 모듈끼리 나누는 서비스는 `ctx.services.provide/get` 이고 이름표 `ServiceMap` 은 각 모듈 파일이 `declare module` 로 늘린다 · 뒤 단위가 core.ts 를 고치지 않고 제 파일 + modules/index.ts 한 줄로 끝나게. setup 을 따로 두어 앞 모듈 routes 가 뒤 모듈 서비스(google 등)를 읽는다.
- 시험 모드 · `OTTO_TEST_MODE=1` 을 새로 둠(Access 끔은 이것 + 바인드 127.0.0.1 일 때만). `OTTO_ACCESS` 는 `OTTO_ACCESS_MODE` 의 짧은 이름(둘 다 있으면 _MODE) · 작업 지시의 「OTTO_ACCESS=off」와 U01 config 의 이름을 둘 다 살림.
- 바인드 주소 · `OTTO_BIND_HOST`(기본 127.0.0.1)를 두되 127.0.0.1 이 아니면 core 가 시작을 거절 · 바깥 노출은 cloudflared 만(모모 main.ts HOST 상수). 설정으로 열 수 있는 길을 막으려고.
- 승인 만료 처리(1분 sweep) · 바탕 모듈의 background 로 둠 → OTTO_BACKGROUND=off 면 타이머 없음 · 끔 서버에 타이머가 하나도 없게. 승인·거절 직전에도 sweep 하므로 만료는 그대로 지켜진다.
- api/approvals 의 Google · `GoogleApprovalPort { execute(action, payload), status? }` + `registerGoogleActions(approvals, port, decls)` · U05 는 GoogleConnector 를 이 입구에 맞추고 제 모듈 setup 에서 등록·`services.provide("google.approvals")` 만 하면 된다.
- 웹 푸시 API(/api/push*) · 모모는 api/cc.ts 끝에 있었으나 api/push.ts 로 떼어 바탕 모듈에 둠 · 푸시는 승인·알림이 쓰는 바탕이라 cc(U09)를 기다리지 않게. U09 는 cc.ts 에서 이 부분을 빼고 옮긴다.
- 푸시 알림 이벤트 이름 · 모모 `momo.report` → `otto.report`(제목 「OTTO」), 나날로그 카드 조용히(muteApproval)는 일반 훅으로만 · U30 알림 엔진이 otto.report 를 낸다.
- VAPID 열쇠 이름 · `otto-webpush-vapid`(모모 momo.webpush-vapid) · Keychain 이름 한 꼴(otto-*). 모모 구독은 이어받지 않으므로(위 「웹 푸시 구독」) 열쇠도 새로 만든다.
- machine /g2/app/*·/g2/probe · U03 apps.ts 에서 빼고 g2 모듈(U14b)의 machine routes 로 시험과 함께 옮김 · G2 기기 토큰(g2 서비스)이 그 단위에서 생긴다. machine 앱은 모듈이 /api/* 를 내도 404 로 먼저 막는다.
- relay 리스너 · U03 은 /healthz 만 있는 Hono 앱을 relay 포트(127.0.0.1)에 열고, RelayHub WebSocket 은 U09 cc 모듈이 attach 로 upgrade 를 붙임 · 세 리스너 분리를 지금 시험하려고.
- shared workspace.ts · U06 몫이지만 push 알림의 세션 이름(sessionDisplayName)에 필요해 U03 에서 먼저 복사(relay 규약 시험 부분은 U06 으로) · 잎 파일이라 그대로 두면 U06 과 겹치지 않는다.
- run-core.sh Keychain 이름 · otto-claude-oauth-token·otto-soniox-api-key·otto-kakao-rest-key·otto-audd-api-token 을 읽어 CLAUDE_CODE_OAUTH_TOKEN·OTTO_SONIOX_API_KEY·OTTO_KAKAO_REST_KEY·OTTO_AUDD_API_TOKEN 으로 · 모모 run-core.sh 와 같은 넷(이름만 otto). config KEYCHAIN_NAMES 에 셋을 더함.
- launchctl grep 규칙 · scripts/·apps/** 에서 `launchctl … bootstrap|bootout|load|unload|kickstart|enable|disable|submit|remove` 줄과 `"launchctl"` 문자열 인자를 찾고, 허용은 apps/relay/src/install.ts 안 「launchctl 허용 시작」~「launchctl 허용 끝」 주석 구간 하나 · 설명 글의 낱말은 걸리지 않고 execFile 꼴도 잡게. U07 이 그 주석 구간 안에 --load 분기를 둔다.
- 공개 페이지 시행일 · 2026-12-08 로 씀 · OTTO 이름으로 처음 내는 날. 내용(쓰는 Google 데이터)은 모모와 같게 두고 U05 에서 범위가 바뀌면 고친다.

## U04(2026-12-08)
- 도구 레지스트리 모양 · `registerTools(묶음, 도구들, {guide})`, 도구 종류 read(바로)·direct(승인 없이 쓰기 — 기억처럼 OTTO 자신의 것)·write(승인 서비스 propose → 정책 ask 면 카드, auto 면 실행). 레지스트리는 agent 모듈 setup 이 만들어 `ctx.services.get("agent").tools` 로 내주고, 묶음 안내(guide)는 등록된 것만 시스템 지시에 들어간다 · 모모처럼 도구마다 승인 코드를 따로 쓰지 않고 쓰기 길을 하나로 묶었다. 없는 도구를 지시가 말하지 않게.
- agent 모듈 자리 · 모듈 목록에서 base 바로 뒤. 런타임·소식 줄은 모든 setup 이 끝난 뒤(routes·background 에서) 처음 쓸 때 만든다 · 뒤 단위가 setup 에서 도구를 등록하고, 교대 해시·시스템 지시가 그 등록을 다 본 뒤에 정해지게.
- 코치 지시 자리 · 시스템 지시에는 「코치 자리(브리핑·돌아보기·주 중반 점검)」 안내만 두고, 코치 지시 본문은 그 자리 턴(kind briefing·review·midweek)의 머리 `<coach>` 에 붙인다. `buildSystemPrompt({coach:true})` 는 코치 전용 세션용으로만 · 소식 줄 세션 하나에 보통 대화와 코치 턴이 섞여도 시스템 지시(캐시·교대 해시)가 바뀌지 않게.
- 탭·화면 맥락 · 대화 보내기 몸통 `context: {tab(40자), screen?(120자)}` → 턴 머리 `<view>지금 보는 탭: … · 화면: …</view>`, 사용자 메시지 meta.view 에도 남김(꺾쇠·줄바꿈은 지움) · 웹(U19·U44)이 같은 칸을 쓰고, 미리 찾기(사실 회상)에서는 머리를 뗀다.
- 부르는 이름 · 지시·기록 글의 사용자 이름은 「사용자」, 운영에서 바꾸려면 `OTTO_OWNER_NAME`(config.ownerName) · 커밋·시험 자료에 실제 이름을 넣지 않는다(CLAUDE.md).
- 모모 자료 값 그대로 둔 것 · kv 열쇠(momo.thread·momo.working·momo.daily·momo.ccSent.fed·memory.*), 표 momo_shifts, 첨부 폴더 data/momo-uploads, 사실 said_by 의 사용자 값(표 DEFAULT 와 같은 값, 코드 상수 OWNER — 모델에는 「me」로 보임) · 모모 DB·data/ 를 그대로 이어받으므로(O-06).
- 새로 쓰는 이름 · 이벤트 otto.report·otto.shift, 감사 로그 otto.<kind>.failed·otto.line.created·otto.working.edited·otto.shift.manual·otto.briefing.requested, 사실 created_by "otto"(모모 때 줄은 "momo" 로 남음), API /api/otto…(모모 /api/momo…) · push 서비스(U03)가 이미 otto.report 를 듣는다. 웹(U19)은 created_by momo·otto 둘 다 「OTTO」로 보이면 된다.
- 나날로그 · POST /momo/nanalog·nanalog 정리 턴(쓰기 도구 막기)을 뺐다 · O-15.
- 뒤 작업 타이머 · 모모 runtime 은 생성자에서 30초 타이머(유휴 세션 닫기·교대 판단)를 돌렸다. OTTO 는 runtime.tick() 으로 내고 agent 모듈 background 가 30초·정리 60초로 부른다 → OTTO_BACKGROUND=off 면 세션이 유휴로 닫히지 않고(열린 수 상한으로만 닫힘) 새벽 교대·쉴 때 정리가 없다 · 끔 서버에 타이머가 없게(U03 규칙).
- 모델 등급 라우터 · agent/models.ts 의 일 → 등급 표(대화·작업 기억·정리·코치 = chat, 분류·실시간 = light, 긴 글 = heavy), 등급 → 이름은 OTTO_MODEL_* · 모모 main.ts 에서 쓰던 값 그대로 한 곳에 모음.
- 세션 바로 보내기 글 상한 · api/otto.ts 에 MAX_SEND_CHARS 200,000(모모 shared relay MAX_PROMPT_CHARS 와 같은 값) 임시 상수 · U06 이 relay.ts 를 가져오면 그 상수로 바꾼다.
- shared redact·report-summary · U06 몫이지만 turn-tools(도구 줄 가림)·runtime(보고 제목)이 써서 U04 에서 먼저 복사. redact.test 의 relay 규약 시험은 U06 이 relay.ts 와 함께 되살린다.
- 시험 나누기 · 모모 momo-tab.test 는 전부 cc(hub·service·tools)·projects 의존이라 U09·U20 으로, failed-turn.test 의 「Briefing·Reporter 와 함께」 두 시험은 U30·U31 로. U04 는 그 대신 modules/agent.test.ts 에서 cc·briefing 을 가짜 포트로 주입해 /api/otto 의 켜짐·꺼짐을 시험한다.

## U05(2026-12-08)
- OAuth 콜백 자리 · 동의 시작(`/api/google/connect`)은 web(Access 뒤), 콜백은 machine 리스너 `https://otto-api.akadia.app/google/callback`(Access 없음, state 일회용 10분이 열쇠) · 리디렉트 주소를 publicMachineUrl 에서 만들라는 지시대로. 모모는 콜백도 web 이라 Access 를 거쳤다. 결과는 웹 공개 주소 `/#/settings?google=…` 로 돌려보냄. GCP 콘솔 승인된 리디렉션 URI 를 이 주소로 바꿔 넣어야 한다(사용자 몫, 바꿔치기 runbook 에 넣을 것).
- Keychain 이름 · otto-google-oauth-client / otto-google-oauth-grant(config KEYCHAIN_NAMES 와 커넥터 SECRET_* 가 같은지 시험). 모모 grant 를 옮기지 않는다 — OTTO 는 새로 연결(redirect 주소가 달라 어차피 새 동의 필요).
- OAuth 범위 · 모모 그대로(calendar·calendar.events·tasks·gmail.readonly·gmail.compose·drive). O-16 으로 기록에서 Google 을 떼도 바꿔치기 날 가져오기(U47·U48)에 시트·문서·Drive·할 일 읽기가 필요해서 줄이지 않았다. 가져온 뒤 범위를 줄일지는 U47 뒤에 정한다.
- 도구 묶음 · 모모 도구 34개를 그대로 `google` 묶음으로 등록(읽기 바로, 쓰기는 승인 카드). 「Google 할 일」도구도 둠 — 가져오기 전까지 읽기에 필요. 할 일 원본이 OTTO(U21)가 되면 시스템 지시 안내(GOOGLE_GUIDE)대로 Google 할 일에는 쓰지 않도록 U21 이 tasks_create 쪽 승인 행동을 줄일지 정한다.
- 나날로그 대리 · google/nanalog*·api/nanalog* 안 옮김. 단 모모 actions 의 sheets_append_rows 에 붙은 본문 문서(docs) 실행 경로와 connector.press 의 sheet 대상은 U14(들은 것 카드)·U47 가져오기가 읽을 수 있어 일단 그대로 둠 — U28 이 기록을 OTTO DB 로 돌리면 지운다.
- GoogleConnector · 승인 행동 등록은 모모처럼 생성자에서 직접(registerGoogleActions 대신). `execute(action,payload)`·`status()` 를 더해 GoogleApprovalPort 입구를 겸한다(서비스 google·google.approvals 둘 다 같은 객체). fetch 를 주입할 수 있어 시험은 가짜 Google.
- 시험 나누기 · calendar-pick.test 의 「안경 상태 줄(pickNextEvent)과 같은 것을 맨 앞에」 한 시험만 g2/hud 의존이라 U14 로. connector.test·api 시험은 모듈 시험(modules/google.test.ts)으로 다시 짬.
- api/approvals.test·core.test 는 U05 부터 MODULES 에 google 이 있어 가짜 Google 모듈과 겹치지 않게 google 을 뺀 목록을 쓴다.

## U06(2026-12-08)
- shared index.ts · 모모 것으로 덮어씀(zod 스키마 IngestSource·ModelTier·ApprovalStatus·CcSessionState·EventEnvelope + 모든 cc-*·relay 재수출). U01 때의 임시 타입(ModelTier·ApprovalStatus·CcSessionState·ContextUsage)은 같은 이름의 zod 타입으로 대체되어 core typecheck 가 그대로 통과 · 모모와 같은 모양을 유지해 뒤 단위가 그대로 import.
- connector-claude-code index.ts · 임시 타입(CcSession·CcSituation)을 모모 index(permission-policy·session-state 재수출)로 덮어씀. CcSession·CcSituation 타입은 session-state.ts 에서 그대로 나옴.
- 사용자 폴더 안 이름 `.momo/memos`·`.momo/icon`·`.momo-worktrees` · 바꾸지 않음 · 사용자 저장소에 이미 쌓인 메모·아이콘·작업 폴더를 바꿔치기 뒤에도 그대로 읽으려고(바꾸면 옮기기 필요). 나중에 `.otto` 도 함께 읽게 하는 것은 U07 relay 에서 정한다.
- 시험 자료(fixtures) · 모모 화면 캡처에 든 실제 사용자 이름(akadia)을 같은 길이의 가짜 이름(tkuser)으로 바꿈(칸 폭이 어긋나지 않게). redact.test 의 「S2a 프로토콜 섞임」은 U04 에서 빼 둔 것을 되살림.
- 시험 추가 · relay hello 모르는 칸 버림, 권한 정책 복합 명령은 사람에게(둘 다 모모 NOTES 17·38행). g2 그림 칸 4개 시험은 모모 g2-layout.test 에 이미 있음.
- api/otto.ts MAX_SEND_CHARS · U04 의 임시 상수를 shared MAX_PROMPT_CHARS 로 바꿈.
- 시험 자료 이름 가리기(고침) · fixtures 의 실제 사용자 이름 「사용자」→「길동」(한글 2자, 같은 폭), 사업장 프로젝트 이름 sample-math→sample-webapp, 사람 이름이 든 기계 이름 seopung-wol-ui-MacBookPro→example-user-s-MacBookPro(모두 같은 길이로 칸 폭 유지), 시험 이름·주석의 「사용자」은 「사용자」로 · 공통 규칙(시험 자료에 실제 이름 금지), U04 고침(da13693)과 같은 기준.
- cc-docs.test 의 「사용자 결정이 필요한 것」·「결정 — 사용자」 · 그대로 둠 · cc-docs.ts SECTION_NAMES.userDecision 이 이미 쌓인 사용자 문서(CURRENT.md 등)의 제목을 읽는 실제 동작과 묶인 기대값이라, 바꾸면 그 동작을 시험하지 못한다(제목 이름을 OTTO 식으로 바꿀 때 함께 고친다).

## U07(2026-12-08)
- install 명령 모양 · `relay:install <호스트> [--home DIR] [--load]`·`relay:hooks [--home DIR]`·`relay:uninstall [--home DIR] [--load]`, 대상 HOME 은 --home > OTTO_INSTALL_HOME > 실제 HOME, relay 폴더는 OTTO_RELAY_DIR > <HOME>/.otto-relay · 기본은 파일(config·settings.json·plist·로그 폴더)과 Keychain 만, uninstall 도 --load 일 때만 서비스를 내린다(같은 한 곳의 허용 구간을 쓰려고 옵션 이름을 하나로).
- install 의 토큰 확인·Keychain · 모모처럼 core 에 토큰을 물어본 뒤(ws://127.0.0.1:8802/relay) Keychain `otto-relay-token`(계정 otto)에 security -i 표준입력으로 넣음. 바깥 명령(security·plutil·launchd)과 파일 쓰기는 주입식 · 시험이 가짜 실행기·임시 HOME 으로만 돌게.
- 바꿔치기 순서(runbook U49 에 넣을 것) · **모모 relay 를 먼저 해제(pnpm relay:uninstall, 모모 저장소)한 뒤** OTTO `relay:install <호스트> --load` · 둘 다 걸려 있으면 권한 요청 hook 을 두 relay 가 같이 붙잡고, OTTO 가 모모 상태줄 중계를 「원래 설정」으로 보관한 채 모모를 해제하면 상태줄이 비게 된다(모모 중계 스크립트가 지워짐). 같이 걸린 경우를 위해 OTTO 는 모모 중계를 이어 부르기는 한다(install.test).
- 사용자 저장소 안 `.momo/memos`·`.momo-worktrees` · 그대로 쓰고 `.otto` 를 함께 읽지도 않음(U06 이 U07 로 넘긴 것) · 이미 쌓인 메모·작업 폴더를 옮기기 없이 이어 쓰고, 두 이름을 같이 읽으면 같은 메모가 두 번 보일 수 있어서. 바꾸려면 옮기기 스크립트와 함께.
- 셸 환경 · `OTTO_*`·`MOMO_*`·토큰류를 모두 빼고 `OTTO_WEB_SHELL=1` 을 붙임(모모 MOMO_WEB_SHELL) · 두 이름의 relay 토큰이 셸로 새지 않게.
- 사용자에게 보이는 글 · 권한 거절 기본 글 「OTTO 웹에서 거절함」, 신뢰 질문 안내 「OTTO 승인함의 신뢰 카드」, settings.json 백업 `*.otto-backup-<시각>`, 상태줄 중계 스크립트 머리 「OTTO(otto-relay)」, herdr 요청 id `otto-relay:<n>`.
- 상태줄 중계 명령 · 기본 폴더면 `bash ~/.otto-relay/statusline-tee.sh`, OTTO_RELAY_DIR 이 다른 폴더면 그 절대 경로(teeCommand) · 모모는 늘 ~ 꼴이라 폴더를 바꾸면 중계가 엉뚱한 곳을 불렀다.
- spawn-helper 권한 · nodePtySpawn 안 코드를 fixSpawnHelper(pkgDir) 로 떼어 시험(임시 폴더 + 설치된 node-pty) · 동작은 모모와 같음.
- 시험 자료 이름 가리기 · 실제 사용자 계정·프로젝트 이름을 U06 과 같은 가짜 값(tkuser·acmeco)으로, 시험 이름·주석의 사용자 실명은 「사용자」로 · 공통 규칙. 시험 임시 폴더 머리는 otto-.
- 시험 더함(otto-relay.test·install.test) · 기본 설정(~/.otto-relay·8802·8810, OTTO_RELAY_DIR), ack 전 남기·다시 붙으면 다시 보내기, 세션 닫기는 /exit(pane 닫기 메서드 안 부름), spawn-helper, 설치 파일만·--load·해제·Keychain 이름·임시 HOME 밖 쓰기 0, run-relay.sh. relay 시험 287개(모모 265).

## U09(2026-12-08)
- relay WebSocket 자리 · U03 이 연 relay 리스너(127.0.0.1:8802, /healthz)에 cc 모듈 attach 가 `/relay` upgrade 를 붙임(RelayHub.attach). 모모처럼 hub 가 제 서버를 여는 listen() 은 시험·단독용으로 남김 · 세 리스너를 core 가 한 곳에서 열고 닫게(U03 규칙).
- hub 끄기 · close() 가 연결 표를 먼저 비우고 늦게 오는 close·message 를 버림 · OTTO core 는 끈 뒤에도 프로세스가 살 수 있어(시험·재시작) 닫힌 DB 를 건드리던 것을 막음. 모모는 끄면 프로세스가 끝나 드러나지 않았다.
- cc 도구 모양 · 모모 SDK 서버(createClaudeCodeServer)를 레지스트리 도구(ccTools, 묶음 `claude_code`)로 바꿈. 조회 6개는 read, 보내기·새 세션·이름 바꾸기는 write(행동 ID 는 모모 그대로 claude_code.*) — 승인 카드는 레지스트리가 올리고, CcService 에는 카드 글만 만드는 promptProposal·startSessionProposal·renameSessionProposal 을 더함(모모 proposeX 는 이것을 쓰는 얇은 함수로 남김) · write 로 두어야 tool-gate·설정의 정책 판단(ask/auto)이 다른 쓰기 도구와 같아진다. 도구가 돌려주는 말은 모모 「승인 요청을 올렸다(id …)」 대신 레지스트리 공통 문구.
- cc 도구 안내(CC_GUIDE) · 모모 시스템 지시의 「Claude Code 세션」·「부하」 칸을 해요체 네 문장으로 줄여 묶음 안내로 · OTTO 시스템 지시는 등록된 묶음 안내만 싣는다(U04).
- 프로젝트 도구 · cc_projects 는 이번에 없음(U20 이 새 프로젝트 서비스로 등록). cc_read_status_doc 설명도 cc_projects 를 가리키지 않게 고침.
- 웹 푸시 /push* · api/cc.ts 에서 지움(U03 api/push.ts 에 이미 있음). 푸시의 워크스페이스 이름은 PushService.setWorkspaceOf 로 cc 모듈 setup 이 붙임 · 푸시는 바탕이 cc 보다 먼저 만들어서.
- 토큰 기록의 에이전트 호스트 이름 · 새 줄은 호스트 「OTTO」·프로젝트 「OTTO 앱」(AGENT_HOST·AGENT_PROJECT, 모모 MOMO_HOST 「모모」), 이어받은 「모모」 줄도 세션 표에서 찾지 않는 이름으로 같이 봄(LEGACY_AGENT_HOSTS) · 새 기록에 모모 이름이 보이지 않게 하되 쌓인 기록은 그대로 읽으려고. 사용량 화면(U10·U40)에서 둘을 한 줄로 합칠지는 그때.
- 결정 칸 머리 규칙(decisions.ts HEAD) · 「사용자 결정이 필요한 것」 꼴도 계속 알아봄(정규식의 사용자|사용자) · 사용자 저장소 문서에 이미 그 제목이 있어서(U06 cc-docs 와 같은 까닭). 시험 자료에는 실제 이름을 넣지 않아 그 갈래는 「사용자」 쪽으로만 시험한다.
- 사용자에게 보이는 글 · 모모 글의 「사용자」→「사용자」, 「모모」→「OTTO」(예: 「OTTO 질문 카드」, 「OTTO에게 요약」), 로그 머리 [otto-core], 꺼짐 안내 OTTO_OPENCODE_URL, Keychain otto-opencode-server·otto-openrouter.
- 가벼운 모델 · 요약·상황 줄·결정 낌새 가르기는 models.ts 의 light 등급, 열쇠(claudeOauthToken)가 없으면 붙이지 않음(대신 글만, 결정 카드는 칸 머리 있는 답만) · 모모는 결정 가르기를 늘 붙여 열쇠가 없을 때 실패 로그가 났다.
- opencode 와 뒤 작업 스위치 · opencode.start()(켠 세션 살피기 1.5초)·OTTO 에이전트 토큰 읽기(1분)·토큰 지우기(6시간)는 background 에. OTTO_BACKGROUND=off 면 opencode serve 를 부르지 않는다. 사용자가 앱에서 opencode 모드로 직접 보낼 때만 부르며, OTTO_SECRETS=memory 면 Keychain 암호를 읽지 않아 그때도 부르기 전에 멈춘다 · 시험 core 가 운영 맥의 opencode serve(127.0.0.1:4096)에 닿지 않게.
- 계정 쪽 연결(onStopFailure — 로그인 복구 카드·한도 알림) · U09 에선 붙이지 않음 → U10 이 붙임(아래 U10 칸).
- 시험 나누기 · cc.test 의 Reporter 확인 3줄(「(Claude Code · momo · main) 작업을 마침」)은 U30, route.test 의 POST /api/projects/:key/route 3개는 U20, momo-tab.test(→ api/otto-tab.test.ts)의 cc_projects 부분과 /api/projects(M1)는 U20, 「OTTO 가 맡은 세션」(Reporter.isManaged) 확인은 U30 — 여기서는 cc.managed 이벤트로 대신 확인. failed-turn.test 에는 cc 의존분이 없었다(U04 에서 넘어온 「Briefing·Reporter」 둘은 U30·U31 그대로).
- 시험 자료 이름 · /Users/akadia → /Users/tkuser, akadiv → acmeco(U06·U07 과 같은 값), 다른 프로젝트 이름 soom → demo.

## U10(2026-12-08)
- 계정 목록 config/accounts.json · 모모의 실제 계정 id·이메일 대신 자리표시자 acct-a·acct-b·acct-c(@example.com), auto = a → c · 저장소에 실제 계정을 넣지 않으려고. 바꿔치기 날 사용자가 실제 id·이메일로 고친다(이메일은 cswap 이 아는 것과 같아야 함). Keychain 이름은 otto-claude-oauth-token(A, run-core.sh 가 읽는 것과 같음)·otto-claude-token-<id>(값은 사용자가 넣는다).
- 모듈 자리 · 새 모듈 modules/accounts.ts(목록에서 cc 뒤). 모모 main.ts 의 계정 전환·자동 전환·바꿀지 묻기·한도 푸시·로그인 복구·모델 한도 부분을 AccountsController 로 옮김. cc 모듈은 CcService onStopFailure 를 ctx.services "accounts" 로 부르게만 고침(부를 때 찾으므로 순서와 상관없음).
- 계정 자동 전환 스위치 · 자동 전환·바꿀지 묻기 카드·한도 푸시·로그인 복구 카드는 모듈 background 가 시작된 뒤에만 한다(OTTO_BACKGROUND=off 면 사용량을 읽어도 아무것도 안 바꾸고, 구독 사용률 표본만 DB 에 쌓임) · 시험·임시 실행이 계정·푸시를 건드리지 않게. 사용량 읽기 타이머(첫 20초·5분마다)와 구독 표본 지우기(90초 뒤·6시간)도 background.
- 시험 core 경로 · OTTO_SECRETS=memory 면 계정 파일 dataDir/account, Keychain 은 「있음·값 없음」 가짜, cswap 은 dataDir/fake-cswap(없으면 「claude-swap 이 설치되어 있지 않습니다」). 운영은 ~/.otto-relay/account·~/.local/bin/cswap·macOS Keychain. 시험이 가짜 cswap 스크립트를 두고 부른 기록 0건을 본다.
- 열쇠 읽는 때 · cfg.claudeOauthToken 을 「지금 계정 열쇠」 getter 로 바꿈(accounts setup). cc 모듈 setup 은 그보다 앞이라 요약 모델 연결 여부는 환경(run-core.sh 가 넣는 A 열쇠)으로 정해지고, 호출 때마다 쓰는 열쇠는 지금 계정 것.
- 안경 모델 한도 · 모델 호출이 한도 글을 받으면(agent/ask.ts onModelLimit) 그 계정을 풀리는 때까지 「한도」로 적고 폰 알림 + ctx.services "g2.limitNotice"(U11~ g2 모듈이 내줌, 없으면 건너뜀). 안경 호출용 열쇠는 ctx.services "accounts".service.realtimeToken() — U11 이 childEnv 의 토큰 칸에 연결한다(askG2·한도면 다른 계정으로 한 번 더).
- 사용자에게 보이는 글 · 푸시 제목 「OTTO · …」, 새로 쓰는 카드 글은 해요체(account-limit.ts 한도 푸시 본문은 모모 글 그대로 「…했습니다」 — 해요체 통일은 U31 알림 엔진 때), 행동 ID otto.account_switch(모모 momo.account_switch — 새 행동이라 이어받을 승인 기록 없음).
- 옮긴 시험 · sub-usage·accounts·account-auto·account-limit·api/usage·api/tokens·cc-to-opencode(66개, 시험 자료의 실제 계정·프로젝트 이름은 가짜로) + 모듈 시험 14개(고정 시각 자동 전환: A 5시간 99% → C, A 7일 99% → C, C 도 막히면 그대로, A 풀림 → A, B 는 손으로만, 끔이면 안 돎, 가짜 실행기 기록 0건).
- 더함 · scripts/launchd/com.akadia.otto-opencode.plist.template(파일만 — opencode-serve.sh 래퍼용, 등록은 사용자). scripts/claude-token.sh --primary 설명에서 모모 전용 예약 작업 이름을 뺌.

## U11(2026-12-08)
- 모듈 자리 · 새 모듈 modules/asr.ts(목록에서 accounts 뒤, 이름 "asr"). setup 은 서비스 객체만 만들고(바깥 안 건드림) ctx.services "g2.asr" 로 내줌, 자식 프로세스(whisper·qwen)와 소리 분류 도구 빌드는 background 에서만 · 모모 main.ts 의 해당 줄을 모듈로 옮기고, OTTO_BACKGROUND=off·시험에서 spawn 이 불리지 않게(가짜 spawn 기록 0건 시험). U14b 안경 서비스가 "g2.asr" 를 받아 쓴다.
- 소리 분류(SoundScene) · 생성자에 한 시간 타이머가 있어 setup 이 아니라 background 에서 만든다(asr.sounds() 가 그 뒤부터 값을 줌, OTTO_G2_SOUND=off 면 안 만듦). Swift 소스 apps/core/native/sound-classify.swift 도 같이 복사(빌드 파일 이름 otto-sound-classify) · sound.test 가 swiftc 로 임시 폴더에 빌드해 시험.
- spawn 주입 · Whisper·QwenAsr 옵션에 spawn 을 더함(기본은 node:child_process) · 가짜로 기록만 남기는 시험을 하려고. 동작은 모모와 같음.
- Qwen3 가 있으면 whisper 는 안 띄움 · 모모 main 그대로(GPU 를 비워 줌). 실행 파일·모델이 없으면 둘 다 안 띄우고 로그만.
- 환경 변수 · MOMO_G2_*·MOMO_WHISPER_* 등은 OTTO_ 로 이름만 바꿈(OTTO_G2_LOUD_RATIO 따위), 모모 변수는 읽지 않음. config.listen 에 모아 둠(Soniox 키·포트·실행 파일·모델·파이썬).
- 번역 켬/끔 · kv g2.translate(모모와 같은 열쇠 — 이어받은 값 그대로) 가 "off" 일 때만 꺼짐, 없으면 켬. 규칙은 translations.ts translateEnabled 로 떼어 시험하고 U14b service 가 이것을 씀 · 번역은 항상 켬이 기본(frame 들은 것 회의 2).
- 입력창 받아쓰기 길 · POST /api/dictate 는 web 리스너 /api 아래(Access 뒤), WebSocket 은 web 리스너 upgrade 에서 DICTATE_PATH 만 받음 — 다른 upgrade 처리기(U14b 폰 마이크)가 붙어 있으면 모르는 경로를 끊지 않고 넘김. 토큰은 해시로만 들고 붙으면 지움.
- onnxruntime-node 1.30.0 을 core 의존성에 더함(Silero 말소리 판별 — 모모와 같은 버전, 설치 스크립트는 안 돌림: pnpm-workspace allowBuilds false).
- 사용자 이름 · 옮긴 주석의 「사용자」은 「사용자」로, 「모모」는 「OTTO」로(코드 식별자·kv 열쇠는 그대로).
- 시험 · 옮긴 시험(soniox·sonioxline·sound·silero·vadshadow·stream·captions·filter·languages·translations·rolling·segmenter·dictate) + 새로: 소리 거르기 기본값 1.6·500·200, 번역 기본 켬(3), dictate 토큰 해시·붙으면 삭제, config 포트 8803(+1·+2·+5)·8783 아님, modules/asr.test(spawn 0건·포트·구성·409·토큰), g2/closure.test(g2/service·api·main 을 import 하지 않음). sonioxline.replay 는 U14b.
- (고침) apps/asr 포트 · qwen_server.py --port 기본값과 README 손 확인 예시를 모모 운영 qwen 포트(8788)에서 OTTO 8808(8803+5)로 · 그대로 두면 README 대로 띄울 때 모모 포트를 잡거나 모모 서버에 curl 을 보냄. config.test 저장소 검사에 apps/asr 와 8784·8785·8788(모모 whisper +1·+2·+5)을 더함.
- (고침) 루트 .gitignore 에 .venv/ · 모모는 apps/asr/.gitignore 로 뺐는데 옮기지 않아 uv venv(수 GB)가 추적 안 된 파일로 떴음. 루트 한 줄로 저장소 어디의 가상환경이든 뺌.
- (고침) 근거 문서 · 옮긴 주석·apps/asr/README 가 가리키던 docs/DECISIONS.md D-14·worklog/…·g2/refine.ts 는 OTTO 에 없음 → 주석은 「모모 D-14」(근거만 이어받음)로 밝히고, README 는 OTTO 기준(g2/rolling.ts·captions.ts Engines.rolling·modules/asr.ts·포트 8808)으로 다시 씀. 「모모」→「OTTO」 바꾸기의 예외: 모모 결정·기록을 가리키는 곳은 「모모」 그대로.
- OTTO_G2_VAD · .env.example 에 있으나 이 단위 코드 어디서도 읽지 않음(모모 main 의 vadMode·SileroModel.load 배선은 U14b g2/service·main 에서 옮김) · 지금은 설정해도 효과 없음, .env.example 줄에 같은 말을 주석으로 남김.
- NOTES.md 줄 정리 · 50줄 상한을 맞추려고 「.gitignore secrets/ 가 apps/core/src/secrets/keychain.ts 를 git 에서 뺀 모모 함정」 줄을 지웠음 · 같은 내용이 .gitignore 의 /secrets/ 주석에 남아 있고 루트 전용 /secrets/ 로 이미 막아 둬서 NOTES 에서는 우선순위가 낮다고 봄.

## U12(2026-12-08)
- 보관 환경 변수 · 모모 MOMO_RETENTION_* 를 OTTO_RETENTION_AUDIO_DAYS·TRANSCRIPT_DAYS·DELETE 로, retention-cli 의 DB 는 dbPath(cfg)(data/otto.db) · 기본 dry-run·기한 7/30일은 모모와 같음(모모 NOTES 46행 — 파일 위치로 시각을 세지 않음).
- 보관 정리 자리 · 모모 main.ts 의 타이머를 modules/retention.ts 로(시작 1분 뒤·6시간마다, background 라 OTTO_BACKGROUND=off 면 안 돎). 감사 로그 이름 g2.retention.deleted 는 모모와 같음.
- retention.test 의 힌트 기록 기한(KEEP_MS·KEEP_SCORED_MS, suggestions 의존) 단언 둘은 빼고 U13 에서 되돌림. 나머지 시험은 그대로.
- recap.test 는 g2/service 를 import 하므로 U14b 로 남김(순수 RecapTeller 시험도 같은 파일이라 같이). live-notes 는 모모 NOTES 24행대로 기본 끔(kv g2.liveNotes)을 그대로 이어받음 — 켜는 화면은 U14b 이후.
- 시험에서 모모 자료 이름(kv momo.working·createdBy momo)은 그대로 둠(이어받기 때문). 시험 임시 폴더 이름만 otto-*.

## U13(2026-12-08)
- 부르는 말 · hint-command 의 부름을 호격 꼴만으로 정함: 「오토야·오토아·오토님」(뒤에 한글이 이어지지 않을 때)·オトヤ·オートヤ·otto ya. 맨 「오토」·オート·otto 는 부름이 아님 — 「모모」와 달리 「오토」는 흔한 앞말(오토캠핑·오토매틱, 일본어 オート=자동)이라 「오토 캠핑장 예약해 줘」 같은 옆 사람 말이 O-14 의 확인 없는 쓰기로 이어질 수 있어서(advisor 고칠 점). 맨 「오토」는 그 말만 있거나 쉼표·마침표가 바로 붙을 때(「오토, 일정 알려 줘」)만 wake 이고 startsWithWake 는 거짓. 「모모」·「오토바이」·「오토 야구」도 부름 아님. commandLike 는 {wake, startsWithWake} 를 돌려줌(startsWithWake = 문장 맨 앞 호격, 「어」 군말 하나까지 허용) — O-14 의 「오토야」 예외(쓰기 바로 실행)는 U29 가 startsWithWake 로 갈림.
- 부탁 끝맺음 넣기 · 「넣어·추가해·등록해·예약해·잡아 줘」를 REQUEST_END 에 추가(「내일 3시 치과 넣어」가 부름 없이도 wake=false 로 감지되도록). 감지된 쓰기는 확인 카드 경로 그대로.
- 이름 바꾼 곳 · hint-command deps.momo → deps.otto, 가르기 JSON to_momo → to_otto, 힌트 장면 키 momo → otto(옛 「momo」는 이어받은 DB 읽기용으로 PRIORITY_SCENES·SCENE_HEAD 에 남김), 머리글 「오토」. U14 의 브리지 파일은 g2/otto-bridge.ts 로 부를 것.
- heard/day-view.ts · glance.ts 의 묶음(groupTalks·TalkSummarizer·GROUP_GAP_MS·TALK_WINDOW_MS·TALKS_SHOWN·요약 상태 상수)과 kstDate(re-export)·GlanceTalk 만 뗌. 한눈에 일정·GlanceService·today 는 U35a. 시험은 모모 glance.test 의 묶음·요약 캐시·묻는 글 시험을 GlanceService 없이 옮김(heard/day-view.test.ts).
- 모모 talk-insights 는 따로 시험 파일이 없어 「해당분」은 glance.test 의 묻는 글·답 읽기 시험(day-view.test 로 옮김). retention.test 의 KEEP_MS·KEEP_SCORED_MS 단언을 되돌리고 closure-u12 의 허용 목록에 ./suggestions.ts 추가.
- 닫힘 시험 · heard/u13-closure.test.ts 가 옮긴 파일에 glance·today·hud·service import 가 없음을 확인.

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
- 세는 법 제안 길 · 규칙 먼저, 모르면 light 모델 · 같은 까닭. (H2-2 에서 모델을 붙여 구현과 맞음.)
- 할 일·목표·프로젝트 권하기 · 첫 판은 낱말 겹침 규칙, 모델은 인터페이스만 · 시험할 수 있고 비용이 없다. 써 보며 모델로 바꿀 수 있게.
- 반복 할 일 규칙 · 매일·평일·매주 요일·매월 날짜 네 가지 · Google 할 일·나날로그에서 쓰던 범위.
- 「프로젝트에 시키기」 고르기 · 코드 일(저장소가 붙은 프로젝트 + 고치기·시험·커밋 같은 낱말)이면 세션, 웹·앱 일(사이트·예약·주문 같은 낱말)이면 Aside, 확신 낮으면 후보 둘 · O-19 문장을 그대로 규칙으로.
- 「오토야」 되돌릴 수 없는 행동 목록 · 메일·초안 보내기(gmail_send·gmail_send_draft), 바깥 메시지(참석자 있는 일정 만들기·고치기 — 초대·변경 메일), Drive 공유·공유 빼기, Claude Code 세션에 명령 보내기·새 세션 띄우기, Claude 계정 바꾸기, 지우기(일정·Google 할 일·Docs 탭), 덮어쓰기(Drive 파일·Docs 탭·Sheets 범위 고치기), 새 파일·문서·탭 만들기(Drive·Docs — alwaysAsk), Sheets 줄 붙이기, 메일 초안 만들기 · 되돌리기 함수를 만들 수 없는(또는 아직 안 만든) 것만 묻는다(O-14). 선언(reversible + undo)이 없으면 묻는 쪽이 기본(approvals/service.ts reversibleFor).
- 기록 앱 종류 · 가계부·일기·캘린더·운동·식사·독서·여행·메모·비밀 보관함·사진·직접 만드는 앱·영상 글 · O-15·O-16·frame 기록 회의(할 일 앱은 뺌, 사진은 나날로그 media 를 따로 앱으로).
- 나날로그 하루 정리(모모 momo/nanalog-daily — 전날 대화로 기록 초안) · 따로 두지 않고 대화 정리에서 나온 기록 후보를 후보함(kind=record)으로 넣고 저녁 정리에서 확인 · 후보함 하나로 모으면 확인하는 곳이 하나다(frame 들은 것 회의 1).
- 모모 「소식」(reporter) · 알림 엔진(U30)으로 옮기고, 설정 안 소식 목록은 남긴다 · O-18 「받는 곳은 푸시 한 줄 + 오늘 띠」.
- 웹 푸시 구독 · 이어받을 때 비운다(사용자가 otto.akadia.app 에서 다시 켬) · 주소(origin)가 바뀌면 옛 구독을 못 쓴다.
- G2 플러그인 · 같은 화면, 서버 주소만 otto-api 로 바꾼 새 판. 기기 토큰은 kv `g2.devices` 해시를 이어받아 다시 짝 맺지 않는다 · frame 들은 것 회의 2 「연결만 옮긴다」.
- MCP 도구 · 모모 도구 그대로 + OTTO 할 일·기록 읽기 도구 둘(todo_list·records_read), 쓰기 도구는 넣지 않음 · 테오가 회의 중 할 일·기록을 볼 수 있게 하되 바깥에서 쓰는 길은 열지 않는다. → O-75(2026-12-20)가 대신함: 쓰기 범위를 받은 연결만 쓰기 도구(말하기·세션 보내기·프로젝트 시키기·할 일).
- opencode serve·herdr LaunchAgent · 모모 것(app.momo.opencode, com.akadia.herdr*)을 그대로 같이 쓴다 · 모모 전용이 아니고, 바꾸면 운영 설정을 건드리게 된다. 이름 정리는 바꿔치기 뒤. (2026-12-10: OTTO 의 opencode 기능을 지워 opencode serve 는 더 쓰지 않는다 — decisions O-21.)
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
- 계정 목록 config/accounts.json · 모모의 실제 계정 id·이메일 대신 자리표시자 acct-a·acct-b·acct-c(@example.com), auto = a → c · 저장소에 실제 계정을 넣지 않으려고. 바꿔치기 날 사용자가 실제 id·이메일로 고친다(이메일은 cswap 이 아는 것과 같아야 함). → 닫힘(C3-1, 2026-12-10): 실제 목록은 커밋하지 않는 config/accounts.local.json 에 두고 core 가 먼저 읽는다(scripts/cutover/make-accounts-local.mjs). Keychain 이름은 otto-claude-oauth-token(A, run-core.sh 가 읽는 것과 같음)·otto-claude-token-<id>(값은 사용자가 넣는다).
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

## U14(2026-12-08) — 들은 것 core 4
- api/talks · 옮기지 않음 · 모모 api/talks.ts 는 전 경로(카드·days·day)가 talk-cards 를 써서 카드 없는 경로가 없다. U27 이 후보함 API 로 새로 만든다. 웹 talks 화면 연결도 U27·U43.
- 안경 → 대화 보내기(g2/otto-bridge) · 부름은 hint-command 의 WAKE_LEAD(「오토야」·「오토,」)를 그대로 쓰고(export 추가), kv 키 g2.momo_thread 는 모모 이름 그대로 둔다 · 이어받은 「안경 대화」를 계속 쓰려고. 안경 서비스에 다는 일은 U14b.
- 대화 정리 모델 · chat 등급, OTTO_TALK_MODEL 로 바꿈(모모 MOMO_TALK_MODEL) · 모모 측정에서 haiku 가 전화 묶음을 못 나눔.
- listen 도구 · SDK 서버 대신 U04 레지스트리 읽기 도구 셋으로(묶음 이름 listen), 안내 글은 LISTEN_GUIDE.
- 안경 둘레 글(surroundings) · TalksService.setSurroundings 로 U14b 안경 서비스가 단다 · talk-scene 의 G2Service 시험은 U14b 로.
- HUD 응답의 「세션 요약」 · HudService 는 모모처럼 시각(날씨 받은 시각)·날씨·비·다음 일정·승인 수만 담고 세션 수는 안 보낸다(모모 시험이 못 박음). 세션 요약 칸은 안경 서비스(U14b)가 HUD 메시지에 얹는다.
- 요약 보관 기한 지우기(모모 glance.sweep) · glance 를 다시 짜는 U35a 에서.
- leave·places·song·audd·kakao·hud 는 모듈에 아직 안 붙임(안경 서비스 U14b 가 만들어 쓴다) · 이 파일들은 g2/service 없이는 쓸 곳이 없다.
- g2/voices.ts·situation.ts 는 U14 에서 옮김(situation 프롬프트의 사용자 이름은 「사용자」로) · 시험(voices.test·situation.test)은 G2Service·api/g2 를 import 하므로 U14b 에서 옮긴다. 둘 다 안경 서비스(U14b)가 만들어 쓴다.

## U16(2026-12-08) — 웹 바탕
- 웹 잎 당기기 · prompt-file·prompt-image(api.ts 가 import)·hints·drafts.ts·sessions.tsx·usage.ts·home.ts·cc-screen/todo-model.ts(badges 가 import)·phone-mic.ts(통째로)를 U16 에서 옮김 · 뒤 단위 복사 파일이 import 하는 잎이라 typecheck 를 단위마다 닫으려고. phone-mic·phone-mic-busy 시험은 U43.
- api.ts 는 통째로 옮김(자르지 않음) · 뒤 단위가 쓰는 부분을 가려내면 U17~U44 가 매번 더 당겨야 한다. 바뀐 것은 주소 `/api/momo*` → `/api/otto*`(core U04 가 이 이름을 냄)와 화면에 보이는 글의 「모모」→「OTTO」뿐. 함수·타입 이름(api.momo·momoShifts·MomoAttachment·momoMark 등)과 자료 값(source "momo"·스레드 id `momo:main`)은 그대로 둠 · 이름 바꾸기는 그걸 쓰는 화면 단위(U18 otto-chat 등)가 한꺼번에 하도록. 나날로그·tasks 등 OTTO 에서 빠지거나 바뀌는 API 줄은 그 단위가 걷는다.
- localStorage 열쇠 · momo.theme·momo.colorTheme·momo.updateMark·momo.drafts.v1 → otto.* (public/theme.js 와 같이), 청크 새로 받기 표지 momo-chunk-reload → otto-chunk-reload · 주소(출처)가 달라 모모 값이 이어지지 않으므로 이름을 맞춰도 잃을 것이 없다.
- main.tsx 는 글꼴·styles·color-themes·ui.css 만 import · momo.css·talks·nanalog·videos css 는 U18·U43 등이 자기 단위에서 더함. 앱 틀 Root 는 U17 이 다시 짜므로 src/root.tsx 는 빌드가 되게 하는 자리 표시(OTTO 글자 하나)만 둠 → U17 병합 때 이 파일은 U17 것으로.
- PWA · manifest name·short_name OTTO, 설명 「1인 전용 라이프 비서」, 바로가기는 모모의 나날로그 넷 대신 오늘·계획·기록·작업실(#/today·#/plan·#/records·#/workshop), 개발 서버 프록시 8800. 아이콘은 OTTO 글자 도형(SVG 에서 qlmanage·sips 로 PNG 3장)을 임시로, 주소 ?v=20261208 · 정식 로고는 정해지면 바꾼다. push-sw.js 알림 제목 기본값 OTTO.
- 옮기지 않은 것 · cc-screen/update.tsx(Claude Code 버전 올리기 화면, model-sheet 를 import — 작업실 단위), vite.config 의 nanalog 컴파일 설정·mock/ 서버(모모 화면 미리보기 도구, 화면 단위가 필요할 때), color-theme 시험의 nanalog-space.css 줄(그 파일이 OTTO 에 없음 — 기록 화면 단위가 기록 색 기본값 시험을 다시 둔다).
- SSE · 끊겼다 우리가 새로 열 때는 `?since=<마지막 번호>`(EventSource 는 머리를 못 단다), 브라우저가 스스로 다시 붙을 땐 Last-Event-ID 머리 · core api/events.ts 가 둘을 같게 받는다. 시험은 events-resume.test.ts.
- 시험 빌드 · build.test.ts 가 vite build 를 임시 폴더(os.tmpdir)에 내고 지운다 — apps/web/dist 는 건드리지 않는다(모모 NOTES 34행). vitest.config.ts 가 __APP_BUILD__ 를 시험 값으로 정의(모모는 vite.config 를 그대로 읽었음).
- 주석에 남은 사용자 이름(「사용자」)은 「사용자」로 바꿨다(CLAUDE.md: 실제 이름 금지).

## U20(2026-12-08) — 프로젝트 1급 core
- 마이그레이션 번호 · OTTO 첫 마이그레이션 v27(MIGRATIONS 배열 27번째, 작업 지시의 「26」은 0부터 센 자리) · NOTES 「모모 1~26 글자 그대로, OTTO 표는 27 부터」와 맞춘다. db.test 는 「26 까지 올리면 모모 고정본과 같다」로 바꿨다.
- 프로젝트 id · randomUUID 문자열 · 이름은 바꿀 수 있어 키로 쓰지 않는다. API·도구는 id 또는 이름(대소문자 무시, 보관 안 한 것 먼저)으로 찾는다.
- 저장소 한 곳 한 프로젝트 · project_repos 의 (host, path) 가 기본 키 · 「같은 저장소는 같은 프로젝트」. 다른 프로젝트에 붙은 저장소를 붙이면 옮기고, 비게 된 저절로 만든 프로젝트는 지우지 않고 보관(뒤 단위의 project_id 참조가 끊기지 않게).
- 세션 → 프로젝트 고르기 · 워크스페이스 이름이 맞는 저장소 줄 먼저(호스트 무관 — 모모 묶기와 같음), 다음은 같은 호스트에서 세션 폴더가 그 아래에 드는 가장 깊은 저장소 폴더 · 직접 만든 프로젝트의 저장소에서 아래 폴더 세션을 띄워도 그 프로젝트로.
- (고침) 얕은 폴더 · 두 갈래 중 「홈·홈 바로 아래 같은 얕은 폴더는 아래 폴더를 잇지 않음」을 골랐다(rules isShallowDir: /, 한 칸, /Users/<이름>·/home/<이름>·/root·/var/root 와 그 바로 아래). 얕은 저장소 줄은 정확히 같은 폴더 세션만 잇고, 워크스페이스가 적힌 얕은 줄은 폴더로 잇지 않는다. 워크스페이스 세션의 폴더가 얕으면 줄로 붙이지 않고 워크스페이스 이름으로만 소속(그 워크스페이스에 아직 저장소 줄이 없으면 프로젝트를 만들지 않고, 다른 pane 이 저장소 폴더에서 보일 때 만든다) · 다른 갈래(저절로 붙은 줄은 정확히 같은 폴더만)는 「같은 저장소의 아래 폴더 세션은 같은 프로젝트」(완료 기준)를 깨서 버렸다. 판단은 match 때 경로 모양으로 하므로 이미 쌓인 얕은 줄도 다시 삼키지 않는다(칸 추가·마이그레이션 없음). 대가: 홈 바로 아래 둔 저장소(~/repo)는 아래 폴더 세션이 따로 프로젝트가 되고, 사용자가 직접 붙인 얕은 줄도 정확히 같은 폴더만 잇는다.
- (풀림 F2-4) 보이는 순서 · 새 relay(caps cc.repoRoot)는 세션 소식에 git 맨 위 폴더를 실어 아래 폴더 세션이 먼저 보여도 프로젝트는 맨 위 폴더로 하나, 이미 갈린 저절로 만든 프로젝트는 그 폴더가 알려질 때 합친다(F2-4 칸). 옛 relay(바꿔치기 전 호스트)의 세션은 예전처럼 갈릴 수 있다(service.test 「repoRoot 가 없으면(옛 relay) 예전 그대로」).
- (고침) 만들기 한 번에 · create 는 저장소·목표 id 를 먼저 다 검사하고 만들기·붙이기·옮기기·감사 로그를 BEGIN/COMMIT 한 덩이로(실패하면 ROLLBACK), 이벤트는 커밋 뒤에 · 뒤 저장소가 틀려 400 이 나도 프로젝트·앞 저장소·옮김이 남지 않게.
- (고침) project_create 도구의 저장소 · 이미 다른 프로젝트에 붙은 저장소는 옮기지 않고 건너뛰며 어느 프로젝트에 있는지 알려 준다(create keepOwned) · 승인 없는 direct 도구가 다른 프로젝트를 바꾸고 보관까지 하지 않게. 사용자의 API 붙이기(POST /api/projects, /repos)는 지금대로 옮긴다.
- 저장소 폴더 다듬기 · 모모 /.momo-worktrees/ 꼬리에 더해 /.claude/worktrees/ 꼬리도 뗀다 · Claude Code worktree 세션이 따로 프로젝트를 만들지 않게.
- 저장소로 먼저 만든 프로젝트가 워크스페이스 안에서 보이면 · 저절로 만든 repo 프로젝트면 kind=workspace·이름=워크스페이스로 바꾼다(직접 만든 것은 이름 그대로, 저장소 줄에 워크스페이스만 적음) · 새로 만들면 같은 저장소가 둘로 갈린다.
- 폴더를 모르는 워크스페이스 세션 · 프로젝트를 만들지 않는다 · 묶을 저장소 줄이 없다(herdr 세션은 늘 폴더가 있다).
- 되살리기 조건 · 보관 시각보다 뒤에 시작한(startedAt) 세션이 그 프로젝트로 오면 archived_at 을 비움 · 보관 전부터 돌던 세션의 상태 변화만으로는 되살리지 않는다.
- 내 차례 · needs_attention·error, 또는 waiting_input·done 이면서 상황 줄 wait 가 마지막 답의 것(from = lastMessageAt) · 모모 홈 「내 차례」 규칙에서 승인 카드 수를 뺀 것(카드는 U30 알림·U35a 보고판이 더함).
- 보고판 · 내 차례 수 → 최근 활동 순, 내 차례 없이 24시간 조용하면 folded, 30일 넘게 조용하면 projects 에서 빼 quietOver30d 로 · 조용함은 지금 세션 활동과 DB last_active_at 중 늦은 것, 둘 다 없으면 created_at.
- 요약 · 대표 폴더(가장 최근 세션이 든 저장소, 없으면 첫 저장소)의 CURRENT.md(없으면 HANDOFF.md) 「## 요약」 칸 3줄을 projects.summary(줄바꿈으로 이음)·summary_at(문서 고친 때)에. 문서가 없거나 칸이 없으면 비우고, 못 읽으면 DB 값 그대로. haiku 대신 요약은 두지 않음(OTTO 한 줄은 U42a·U42b) · 작업 지시대로.
- 상태 문서 읽는 길 · relay status.doc 먼저, 실패(끊김·옛 relay·없는 호스트)면 core 맥의 같은 폴더를 직접 읽음 · 직접 만든 프로젝트의 core 맥 저장소도 요약이 나오게. 가설: 다른 호스트 저장소가 core 맥의 같은 경로에도 있으면 그쪽 문서를 읽을 수 있다(relay 가 붙어 있으면 relay 답이 먼저라 드묾).
- 도구 종류 · project_list·cc_projects 는 read, project_create 는 direct(승인 카드 없이, 감사 로그 actor agent) · OTTO DB 안 자료이고 바깥(세션·저장소)을 건드리지 않으며 사용자가 방에서 고치거나 보관할 수 있다. 같은 이름(보관 안 한 것)이 있으면 만들지 않는다.
- cc_projects 붙이는 길 · ToolRegistry.addTools(묶음, 도구) 를 새로 두고 프로젝트 모듈이 setup 에서 cc 묶음(claude_code)에 붙임 · cc/tools.ts 가 프로젝트 서비스를 import 하지 않게(U09 grep 시험 유지). createClaudeCodeServer 에 extra 인자(시험용).
- 세션 따라가기 · 버스 cc.session_updated 구독(setup) + 시작 때 한 번·목록 때마다 지금 세션 전부 · 타이머·바깥 호출이 아니라 OTTO_BACKGROUND=off 에서도 돈다. 구조가 바뀔 때만 projects.updated 이벤트(활동 시각만 바뀌면 안 냄 — 이벤트 표가 불지 않게).
- API 모양 · GET /api/projects(?archived=1), GET /api/projects/:id, POST /api/projects, PATCH /api/projects/:id {name, goalTags}, POST·DELETE /api/projects/:id/repos, DELETE /api/projects/:id/goals/:goalId, POST /api/projects/:id/archive·unarchive, 모모 그대로 POST /api/projects/:key/route(+/log) · 키는 id 또는 이름.
- 프로젝트 칸 셋(aside_chats·aside_scripts·listen_talk_summaries.project_id) · 외래 키 없는 TEXT · 칸만 두고 채우기는 U34·U27(모모 줄은 NULL 그대로).
- goal_id · TEXT, 외래 키 없음 · U26 의 goals.id 꼴이 정해지면 그때 잇는다(정수 id 면 U26 이 바꿈).

## U22(2026-12-08) — 기록 core 1
- 마이그레이션 번호 · 이 브랜치에서는 MIGRATIONS 끝(27번째)에 한 덩이로 붙였고 db.ts 에 `MOMO_MIGRATIONS = 26` 을 두어 db.test 가 「1~26 = 모모 고정본」만 보게 바꿈 · 다른 단위(U20 projects 등)도 27 을 쓰므로 합칠 때 단위 순서대로 다시 줄 세운다(표끼리 의존 없음 — rec_* 는 record_lines 만 가리킴). · (합침 W1) U20 다음에 합쳐 rec_*·record_lines 는 v28, 되돌리기 user_version = 27
- 가계부 종류 · kind 는 expense·income·transfer(지출·수입·이체) 셋 · 나날로그는 복식(어디로·어디서)이라 카드값 갚기·통장 사이 옮김이 있다. 계획표의 「지출·수입」 둘로는 그 줄을 같은 뜻으로 못 옮긴다. 이체는 월 합계 지출·수입에서 빠진다.
- 가계부 범주·결제 수단 · 나날로그 DEFAULT_ACCOUNTS 이름 그대로(범주: 식비·교통·주거·통신·생활·문화·여가·건강·기타 지출 / 월급·기타 수입, 결제 수단: 현금·은행 통장·신용카드). 범주·결제 수단은 고르기 도움(suggestions)만이고 다른 값도 받는다 · 사용자가 나날로그에서 계정을 늘렸을 수 있어 가져오기(U47)가 막히지 않게. 복식 → 단식 바꾸는 규칙은 registry.ts 머리 주석(U47 가 따름).
- 가계부 「내용」·「메모」 · 나날로그 내용 → memo, 메모 → note(칸 하나 더함) · 계획표 칸에는 memo 하나뿐인데 나날로그 두 칸을 합치면 뜻이 섞인다.
- 금액 · REAL, 0보다 커야 함, currency 기본 KRW, 월 합계는 통화별(기본 KRW) · 외화 줄을 원화 합계에 섞지 않는다.
- 값 코드 · select 값은 영어 코드(meal.slot breakfast·lunch·dinner·snack, reading.status reading·want·done·paused·dropped, calendar.repeat weekly·monthly·yearly, memo.color yellow… — 「기본」은 NULL, meal.nutri estimated·measured), 화면 글은 레지스트리 label(나날로그 말 그대로). 입력은 코드와 화면 글 둘 다 받는다(「점심」 → lunch) · 식별자는 영어 규칙. 한 줄 갈라 넣기(U28)·가져오기(U47)가 한국어 낱말을 그대로 넘겨도 된다. 일기 기분·날씨는 나날로그 이모지 그대로가 값.
- 나날로그에서 더 옮긴 칸 · 계획표 칸 밖으로 나날로그 칸을 더함: 일기 weather·place·people·tags, 캘린더 start_time·end_time·place·repeat, 식사 kcal·protein_g·nutri·rating·note, 독서 link, 여행 tags·body_md, 메모 title·color·date · 「같은 뜻으로 옮긴다」를 지키려면 가져오기 때 버리는 칸이 없어야 한다. 식사 사진 칸은 rec_photos(U24)로.
- 목록 칸 · people·tags 는 JSON 배열 글자(쉼표 글자도 받아 나눔, 겹침·빈 것 버림).
- record_lines.status · pending 을 더해 pending·applied·undone·failed, 기본 pending · 줄을 받자마자 남기고 갈라 넣은 뒤 applied 로(U28 이 씀).
- source_line_id · record_lines(id) 를 가리키는 FK, ON DELETE SET NULL. 만들 때 없는 줄 번호는 거절 · 되돌리기는 줄을 지우지 않고 status=undone 으로 남기므로 SET NULL 은 줄을 손으로 지울 때만.
- ext_id · 칸은 NULL 허용, `CREATE UNIQUE INDEX … WHERE ext_id IS NOT NULL`, 저장소가 앞뒤 빈칸을 떼고 빈 글자는 NULL 로 · 「비어 있으면 제외」를 DB 와 코드 두 곳에서. 다시 돌리기는 upsertByExtId(있으면 준 칸만 고침, source_line_id 는 그대로).
- 날짜 범위 기준 칸 · 가계부·일기·식사·메모 date, 캘린더 date~end_date·여행 start_date~end_date(기간이 겹치면 고름), 독서 started(시작일 없는 책은 범위 목록에서 빠짐, 범위 없이 부르면 나옴) · 메모 날짜는 비워 둘 수 있다(나날로그도 선택 칸).
- 「기록 빈 곳」 대상 · 레지스트리 daily=true 인 가계부·일기 둘. 식사 등은 대상 아님 · 저녁 정리에서 매일 묻기 알맞은 것만. 뒤 단위가 daily 를 켜면 늘어난다.
- 감사 로그 · records.created·updated·deleted(target `<app>:<id>`, detail 은 칸 이름·ext_id·source_line_id 만 — 값은 안 남김), records.line.added(글자 수만)·records.line.status. 이벤트 records.changed {app,id,op} · 일기 본문 같은 개인 글이 감사 로그에 쌓이지 않게.
- API 모양 · /api/records/apps·gaps·ledger/summary·lines·:app(목록 ?from&to&line&limit&offset)·:app/:id·PUT :app/ext/:extId. 만들기 몸은 {fields, extId?, sourceLineId?} 또는 칸을 바로 담은 꼴 둘 다 · 웹은 짧게, 가져오기·갈라 넣기는 메타를 함께. 앱 이름에 apps·gaps·lines·summary 는 못 씀(레지스트리가 막음).
- 레지스트리 넓히기 · 뒤 단위는 setup 에서 `ctx.services.get("records.registry").register(def)` — 표가 없는 앱(U25 영상 글)도 등록만 가능, 저장소 CRUD 는 표가 있는 앱만 · 등록 순서 = 화면 순서.
- 계획 셈 함수 · RecordStore.aggregate(app, {from,to,agg:count|sum, field(summable), where}) 를 미리 둠 · U26 measure_json {source, filter, agg} 가 그대로 부를 수 있게.
- 비서 도구·records_read(U45) · 이 단위에서는 붙이지 않음 · 계획표 범위 밖, 도구는 U28·U45 에서.

## U14b(2026-12-08) — 들은 것 core 5: 안경 서비스 조립·짝 맺기·/g2/stream
- 모듈 자리 · 새 모듈 modules/g2.ts(이름 "g2", 목록에서 talks 뒤 — asr·talks·agent·google·accounts 서비스를 받아 조립). ctx.services "g2"(G2Service)·"g2.limitNotice"(accounts 가 모델 한도 때 부름)를 내주고 talks.setSurroundings 를 단다 · 모모 main.ts 의 G2 조립 200여 줄을 한 파일로.
- 타이머 자리 · 모모 G2Service 는 생성자에서 타이머 9개(대화 닫기 10초·오늘 합 1분·HUD 30초·지금 상황·요점 1분·회의록 5초·곡 5초·머문 곳 이름 10분·힌트 기록 1시간)와 대화 다시 판단(모델)을 돌렸다. OTTO 는 start() 로 떼고 생성자 옵션 start(기본 true — 모모 시험 그대로)를 모듈이 false 로 준 뒤 background 에서 부른다 · OTTO_BACKGROUND=off 에 타이머가 없게(U03 규칙). 끔이면 소리는 받아 쌓지만 대화가 저절로 닫히지 않고 HUD 는 기기가 붙을 때만 받는다.
- 음악 찾기·기한 다시 알림·떠날 때 챙길 것 · 모두 background(1분 tick, 끄기 OTTO_G2_SONG·DEADLINE·LEAVE=off). 음악 찾기는 소리 분류(asr background)가 있을 때만 — asr 가 g2 보다 앞이라 g2 background 때 이미 있다.
- 소리 분류 넘겨받기 · G2Service deps.sounds 가 함수도 받게 함(asr.sounds() — 뒤늦게 생김). 함수로 받으면 닫기는 asr 몫(G2Service.close 가 닫지 않음).
- 기기 토큰 · kv g2.devices 에 [{id, tokenHash: sha256 hex, createdAt, lastSeenAt}] — 모모와 같은 열쇠·모양(코드 그대로). 이어받은 DB 의 안경은 다시 짝 맺지 않는다(modules/g2.test 가 합성 값으로 확인).
- 웹 리스너 upgrade · 폰 마이크(WEB_MIC_PATH)는 g2, 입력창 받아쓰기(DICTATE_PATH)는 asr. g2 처리기가 둘 다 아니면 끊는다(/g2/stream 포함). machine 리스너는 /g2/stream 만 받고 모르는 경로는 받을 이가 g2 하나뿐이면 끊는다(뒤 단위가 upgrade 를 더하면 그쪽이 끊음).
- web 리스너 /g2/* · apps.ts 에 app.all("/g2/*") 404 한 줄 · 운영 web 은 SPA 대체로 모르는 경로에 index.html 을 주므로, 기계용 경로가 web 에서 200 이 되지 않게.
- GET /api/g2(상태) · 되살림 · 모모 11-14 wip(fb0f522)에서 이 줄이 빠져 모모 웹 api.g2() 가 404 를 받고 있었다(모모 코드 읽기로 확인, 모모 운영은 안 봄). OTTO 웹(U43)이 그대로 부를 수 있게.
- 플러그인 약속 이름 · /g2/app 의 머리 x-momo-device·/g2/probe 의 전역 __momoProbe 는 그대로(U15 가 모모 플러그인을 그대로 옮김), x-otto-device 도 같은 뜻으로 받음. WebSocket 내부 이벤트 momo:ready → otto:ready(밖에 안 보임).
- 이름 바꾼 곳 · momoHint → ottoHint, 힌트 장면 "momo" → "otto"(머리글 「오토」 — suggestions SCENE_HEAD 에 이미 있음), 로그 머리 [otto-core]. 바깥 마이크 예제 docs/external-mic/momo-mic.mjs → otto-mic.mjs(OTTO_MIC_*·otto-api·~/.otto-mic.json, 기기 ID 기본 머리 theo → ext).
- 환경 변수 · MOMO_G2_* → OTTO_G2_*(SITUATION·RECAP·NOTES·PHRASES·SONG·PERSON·QUESTION·COMMAND·DEADLINE·LEAVE·VAD), MOMO_WEATHER_* → OTTO_WEATHER_*(기본 부산 그대로), Kakao·AudD 는 run-core.sh 가 이미 내는 OTTO_KAKAO_REST_KEY·OTTO_AUDD_API_TOKEN. OTTO_G2_VAD 는 이제 읽힘(.env.example 고침 — U11 줄 180 의 「효과 없음」은 이 단위로 풀림).
- 안경 모델 호출 · 가벼운 모델(modelFor light), 답 찾기·찾아봄은 chat. 열쇠는 accounts.realtimeToken(한도 아닌 계정), 한도 오류면 계정이 바뀐 때 한 번 더(모모 askG2 그대로). Claude 토큰이 없으면 모델 쓰는 것(힌트 장면·요점·상황·번역 다듬기)은 모두 안 만든다.
- 안경 → OTTO 대화 · G2OttoBridge 의 runtime 은 처음 보낼 때 agent.core() 를 부르는 얇은 감싸개 · setup 에서 agent.core() 를 부르면 뒤 등록 도구가 교대 해시에 빠진다(NOTES 함정).
- 시험 자리 · 모모 apps.test 의 /g2/app·/g2/probe 시험은 api/g2-app.test.ts 로, talk-scene 의 G2Service.surroundings 시험은 talk-scene.test.ts 끝에(가게·가수 이름은 가짜로). accounts.test 의 g2.limitNotice 는 손 provide 대신 g2 서비스 limitNotice 엿보기로(이제 g2 모듈이 내줌). core.test 의 /api/status 모듈 배열에 "g2".
- 운영 키 Kakao·AudD 의 Keychain 값 넣기 · 사용자 몫(바꿔치기 runbook).

## U17(2026-12-08) — 5탭 앱 틀 + 모든 탭 아래 입력칸
- 폰 아래 탭 · 정확히 다섯(오늘·계획·기록·작업실·들은 것), 모모의 맨 끝 「더보기」 단추는 없애고 더보기 시트(찾기·계정·사용량·연결·설정)는 폰 머리 오른쪽 「더보기」 단추로 연다 · 받아들임 기준 「아래 탭이 정확히 5개」를 지키면서 아이콘 줄 메뉴를 폰에서도 그대로 쓰게(모모 NOTES 23행).
- 탭 링크 기억 · 작업실 규칙(다른 탭에서 누르면 마지막 작업실 주소, 이미 작업실이면 #/workshop/projects)을 모모 「공간별 마지막 자리」처럼 다섯 탭 모두에 적용(localStorage otto.tabLast), 작업실만 첫 화면이 목록 · 모모에서 사용자가 요청해 쓰던 동작을 잃지 않으려고. 다른 탭도 「한 번 더 누르면 첫 화면」.
- 작업실 첫 주소 · #/workshop 은 #/workshop/projects 로 옮겨 적는다(목록 = 깊이 0) · 「다시 누르면 목록」의 목록 주소를 하나로.
- 세션 주소 · U16 sessions.tsx 꼴 #/sessions/<호스트>/<세션>(/docs/…) 를 그대로 받아 작업실 탭에 둔다(깊이 1) · path-links·sessions 가 이미 이 꼴을 쓴다. U35a 계획의 #/workshop/session/:id 로 바꿀지는 U41 이 세션 화면을 조립할 때 정한다(바꾸면 sessionHash·docsHash·nav 세 곳).
- (닫음, F1-6) 모모 꼴 주소 옮겨 적기 · #/cc→#/workshop/projects, #/cc/usage·#/cc/drafts(/id)→작업실 같은 자리, #/g2…→#/heard, #/nanalog…→#/records, #/tasks…→작업실 목록, #/news·#/approvals·#/t/·#/c/·#/memory·#/youtube→#/today · core 가 아직 모모 꼴 알림 주소(/#/approvals·/#/cc/approvals·/#/g2/device·/#/news·/#/t/ 등)를 내서. core 쪽 주소를 OTTO 꼴로 바꾸는 것은 그 알림을 가진 단위(U30·U31·U43 등) 몫.
- 입력칸이 붙는 화면 · 탭 화면 모두(깊이 1 포함), 설정·코드 세션 화면은 뺌 · 세션 화면은 코드 세션에 보내는 제 입력창이 있어 둘이면 헷갈린다. 설정은 탭이 아니다.
- 시트 열림 약속 · window CustomEvent "otto:chat-sheet", detail {text?, threadId?, context: {tab, screen}} — ask-bar.tsx openChatSheet·onChatSheet·sendAsk. 화면 id 는 nav.ts screenOf(「탭/조각…」, 세션 「workshop/session/<호스트>/<세션>」, 「settings/<묶음>」) · U18 시트와 U42b 「#이름」 갈래가 기댈 한 곳.
- ⌘K 지난 대화 · 주소가 아니라 시트로 연다(PaletteAction {type:"thread", id} → openChatSheet threadId) · OTTO 대화는 시트 안이라 따로 연 대화 주소(#/c/<id>)가 없다. 묶음 순서는 지난 대화 · 세션 · 화면 · 하기.
- 설정 묶음 id · 모모 「모모」 묶음 id momo → otto(이름 OTTO), 나머지(connect·account·push·app·log) 그대로. 설정 화면은 빈 틀 + 「앱」 묶음만 app-panel 그대로 · 설정 안은 U19.
- 표지 · 아이콘 줄 표지는 고리 둘(OTTO 의 두 O) 임시 SVG · public 아이콘이 U16 에서 「OTTO 글자 임시」라 맞춤 그림은 아이콘을 정할 때.
- 배지 · badges.ts spaceBadges 그대로 쓰고 오늘=home, 작업실=cc 셋, 들은 것=g2Off, 기록=nanalog 칸에 잇는다. App 은 승인·세션만 읽고 안 읽은 보고·안경 끊김은 0·false(오늘·들은 것 화면 단위 U35a·U43 이 채움).
- 당긴 파일 · cc-screen/drafts.css 도 당김(draft-window·drafts.tsx 가 import — U40 목록에 있지만 typecheck 를 닫으려고). app-panel.tsx 도 당김(설정 「앱」 묶음 자리).
- path-links 시험 · ReplyBlock·ToolRow(cc-screen/turn.tsx — U41) 를 쓰던 4개는 remark 플러그인·PathLink 를 바로 보는 시험으로 바꿈. 그 마크업 시험은 U41 이 turn.tsx 와 함께 되살린다.
- side-nav 시험 · 모모 목록 안(코드 세션 묶음·나날로그 앱 목록) 시험은 목록이 오는 단위(U41·U42b 작업실, U37a 기록)로. OTTO SideNav 는 칸·이름·스크롤 자리만 맡고 안은 children.
- draft-view · 앱 안 아티팩트 주소 #/workshop/drafts/<id> 와 옛 #/cc/drafts/<id> 를 둘 다 가로챈다 · 시안 스크립트(draft.mjs, U40)가 아직 모모 꼴을 찍을 수 있어서. PUBLIC_ORIGIN 은 https://otto.akadia.app.
- 시험 자료의 계정 · 모모 시험의 계정 이름·메일을 acct-alpha·acct-beta@example.com 으로, Keychain 이름을 otto-claude-oauth-token·otto-claude-token-<id> 꼴로 바꿈.

## U21(2026-12-08) — 할 일 core
- 마이그레이션 번호 · v29 todos(병렬 단위가 같은 번호를 쓰면 합칠 때 합친 순서로 다시 줄 세움 — NOTES 함정 줄). migration.md §5 칸에 더한 것: repeat_from(반복으로 만든 앞 할 일 id, 부분 UNIQUE — 완료를 두 번 해도 다음 것은 하나), source 값 agent(OTTO 도구로 만든 것 — command 는 U29 「오토야」 말 명령 몫으로 남김) · 다음 것 중복을 표가 막게.
- id · INTEGER(프로젝트는 TEXT uuid) · 도구·말 명령에서 [12] 처럼 부르기 쉽게. 후보함(U27) candidates.todo_id 도 정수로.
- 시각 칸 · due_date 한국 날짜 YYYY-MM-DD, due_time HH:MM(한국), remind_at ISO UTC(입력은 시간대 붙은 ISO 만). 「오늘」은 Asia/Seoul 날짜.
- 반복 규칙 · RRULE 부분집합만(FREQ=DAILY · WEEKLY;BYDAY · MONTHLY;BYMONTHDAY), 줄임말 daily·weekdays 도 받음. INTERVAL·COUNT·UNTIL·YEARLY 는 오류 · 범위가 매일·평일·매주 요일·매월 날짜라서. 매월 31일처럼 그달에 없는 날은 말일.
- 다음 날짜 · 마감일(없으면 오늘) 다음 날부터, 완료한 날까지는 건너뛴 첫 규칙 날 · 밀린 반복 할 일을 늦게 끝내도 다음 것이 이미 지난 날짜·오늘로 생기지 않게. 시각·메모·목표·프로젝트·반복·출처는 그대로, 알림 시각은 같은 날 수만큼 민다. 반복인데 마감일 없이 만들면 오늘부터 첫 규칙 날을 마감일로.
- 되살리기·버리기 · 되살려도 이미 만든 다음 것은 그대로(다시 완료해도 새로 안 만듦). 버리기(dropped)는 다음 것을 만들지 않는다. 지우기는 줄을 없앰(다음 것의 repeat_from 은 NULL).
- (source, source_ref) 중복 · 이미 있으면 새로 만들지도 고치지도 않고 그 줄을 돌려줌(API 200, created false) · 가져오기(U48)를 다시 돌려도 사용자가 고친 것을 덮지 않게.
- 오늘 목록 순서 · 마감 있는 것(이른 날·이른 시각) 먼저, 날짜 없음은 sort·만든 순. 지난 마감은 overdue 표시.
- 끝낸 목록 · done 은 done_at 늦은 순(from·to 는 끝낸 한국 날짜), dropped 는 ?view=dropped 로 따로.
- 쓰기 도구 · todo_add·todo_done·todo_link 셋 다 write(승인 행동 todos.add·todos.done·todos.link, 정책 기본 ask). todo_list 만 read · 범위의 「쓰기는 승인 정책을 거침」대로. 프로젝트 project_create 는 direct 였지만 할 일은 사용자 목록을 바꾸므로 카드. 자주 쓰면 사용자가 policy.yaml auto_approve 에 todos.add 를 적는다. 「오토야」 바로 실행은 U29.
- 도구 실행의 감사 로그 actor · agent(승인 뒤 실행), API 는 me. 감사 로그에는 제목·메모 글을 넣지 않고 칸 이름만.
- 권하기 · 낱말 겹침(WordOverlapSuggester): 글자·숫자 아닌 것으로 자르고, 숫자로 시작하는 낱말(30분)과 꼬리 낱말(하기·가기·매일 등)은 뺌, 짧은 쪽이 2글자 이상이면 조사 꼬리 2글자까지 같은 말로 봄(운동을=운동, 운동장에서≠운동). 이미 묶인 목표·프로젝트와 보관한 프로젝트는 뺀다. 모델 권하기는 TodoSuggester 를 구현해 TodoStore.setSuggester 로(이번엔 없음).
- 목표 출처 · goals 표(U26)가 있으면 status='active' 줄의 id·text 를 읽고, 없으면 빈 목록. U26 은 setGoalSource 로 바꿔 끼워도 된다 · U26 전에 묶을 수 있게 goal_id 는 느슨한 참조.
- Google 할 일 쓰기 도구(U05 넘김) · 이번엔 그대로 둠(가져오기 U48 전 읽기·옮기기에 필요). 시스템 지시 TODOS_GUIDE 에 「Google 할 일 도구로 만들지 말고 todo_add」를 넣음. Google tasks 쓰기 행동을 뺄지는 U48 가져오기 뒤에.
- 웹 · 이번엔 core 만(화면은 U35a·U35b).

## U23(2026-12-08) — 기록 core 2: 운동·건강 입구·직접 만드는 앱
- 마이그레이션 번호 · 이 브랜치에서는 MIGRATIONS 끝(v29 — v28 records 다음)에 한 덩이로 붙임(rec_workout·rec_workout_sets·custom_apps·custom_rows) · 다른 단위(U24 등)도 29 를 쓰면 합칠 때 합친 순서대로 다시 줄 세운다. 되돌리기 줄은 db.ts 주석(user_version = 28). · (합침 W2) U21 todos(v29) 다음에 합쳐 v30, 되돌리기 user_version = 29
- 운동 종류 값 · kind 는 run·weight·body·other(화면 글 러닝·웨이트·몸·운동 한 번), source 는 manual·health·garmin·import(직접·Apple 건강·Garmin·가져오기) · U22 「select 값은 영어 코드·화면 글은 나날로그 말」 규칙 그대로. 입력은 코드와 화면 글 둘 다 받는다.
- 운동 종류마다 다른 칸 · 거리(distance_m, m)·시간(duration_s, 초)만 제 칸, 나머지(시작 시각·페이스 글·심박·케이던스·장소·보폭·수직 비율·수직 진폭·지면 접촉·칼로리·체중·골격근량·체지방량·체지방률·내장지방·측정 기계)는 metrics_json 안 · 레지스트리 FieldDef 에 `json` 을 더해 저장소·검사·계획 셈(json_extract)이 같은 칸 정의로 돈다. 종류가 늘어도 표를 바꾸지 않는다. JSON 칸은 낱값 종류만(목록·본문·잇기 안 됨).
- 나날로그 운동 칸 옮김 · 러닝 거리 km → m, 시간 duration → 초, 장소 실내·실외 → indoor·outdoor, 러닝 메모·웨이트 비고 → note, 웨이트 태그 → tags(제 칸), 체성분 → kind body. 측정 기계는 select 가 아니라 글 + 고르기 도움(인바디 270·H30) · 기계가 바뀌어도 가져오기·입력이 막히지 않게.
- 페이스 · 읽을 때 계산(derive): paceSecPerKm = 시간 ÷ (거리/1000), paceLabel = 적힌 페이스 글이 있으면 그것, 없으면 `6'24"/km` 꼴(나날로그 runPace 와 같은 규칙). 러닝 밖에도 거리·시간이 둘 다 있으면 낸다 · DB 에 두 번 적지 않으려고.
- 시간 칸 입력 · 숫자는 초, 글자는 나날로그 parseDurationText 그대로(`mm:ss`·`h:mm:ss`·숫자만은 분) · 「32:00」을 그대로 넣을 수 있게. 숫자 45 와 글자 "45" 의 뜻이 다른 것은 대가.
- 웨이트 세트 · rec_workout_sets(workout_id, seq) 기본 열쇠, seq 는 준 순서대로 1.., 바꾸기는 통째로(PUT /api/workouts/:id/sets). 종목 필수, 무게(kg)·횟수는 비울 수 있음(맨몸 운동), 0 이상. 세트는 웨이트·운동 한 번에만 · 운동을 지우면 세트도 지워진다(ON DELETE CASCADE). 세트 바꾸기 감사 로그는 records.updated fields ["sets"].
- 운동 API 자리 · 운동 줄 CRUD·ext_id·한 줄은 U22 공통 /api/records/workout 그대로, 세트·주 횟수만 /api/workouts(POST 운동+세트, GET :id 세트 포함, PUT :id/sets, GET week) · 공통 경로를 다시 짜지 않고 세트만 더한다. GET /api/records/workout/:id 에는 세트가 없다(세트는 /api/workouts/:id).
- 주 운동 횟수 · WorkoutStore.weekCount(date?, now) — 그 날이 든 주 월~일(한국 날짜, +9시간 고정), 러닝·웨이트·운동 한 번을 줄 수로 세고 몸(체성분 측정)은 뺀다, 운동한 날 수(days)·종류별 수도 같이 · 「운동 횟수」 목표에 체중 재기가 들어가면 안 되고, 하루 두 번 운동은 두 번으로 센다(날 수가 필요하면 days).
- 건강 입구 형식 · JSON 한 가지 {source: health|garmin, workouts:[{id, start, type?, kind?, end?, durationS?, distanceM|distanceKm?, energyKcal?, avgHr?, cadence?, title?, note?, weightKg?…}]} — docs/health-ingest.md · 단축어로 만들기 쉬운 평평한 꼴. ext_id = `<source>:<id>` 라 Apple 건강과 Garmin 이 같은 id 를 써도 안 섞인다. 모르는 칸은 그 운동만 실패(단축어 실수를 조용히 버리지 않게), 맨 위 꼴이 틀리면 400.
- 건강 입구 날짜 · start 를 한국 시각으로 바꿔 date·startTime 을 채움 · 기록 날짜는 한국 날짜(U22 규칙). 새벽 운동이 UTC 날짜로 전날에 들어가지 않게.
- 건강 입구 다시 보냄 · 같은 ext_id 면 보낸 칸만 고침(사용자가 손으로 고친 title·kind 도 다시 보낸 값으로 덮임) · 단축어가 기간을 넉넉히 잡아 다시 보내도 줄이 늘지 않게. 손으로 고친 값을 지키는 것은 써 보고 필요하면.
- 건강 입구 토큰 · Bearer 하나, kv `health.ingest.token_sha256` 에 sha256 만, 만들기·지우기는 web /api/health/ingest/token(값은 만들 때 답에서 한 번만), 확인은 timingSafeEqual. 토큰을 안 만들었으면 늘 401 · 작업 지시 「토큰 해시는 kv」. Keychain 이 아니라 kv 인 까닭: 값이 아니라 해시만 두므로 DB 에 있어도 된다(U11 받아쓰기 토큰과 같은 방식).
- 건강 입구 상한 · 한 번에 운동 500개, 몸 1MB(넘으면 413) · 단축어 한 번(하루~며칠)에 넉넉하고, 공개 리스너에 큰 몸을 막는다.
- 직접 만드는 앱 정의 · spec_json = {format:1, cols:[{key, header, kind, options?, unit?, max?, required?, hidden?}], date?, record?{title, sub?}} + 그 밖 열쇠(icon·hue·desc·views·ai)는 그대로 둠 · 나날로그 custom spec 의 칸 이름·검사 규칙(checkCol) 그대로라 가져오기(U47)가 칸 정의를 거의 그대로 옮긴다. 보기·AI 힌트 검사는 화면 단위(U39)에서.
- 직접 만드는 앱 칸 종류 · 나날로그 CUSTOM_KINDS 에서 files(사진) 를 뺌, doc 는 구글 문서 대신 마크다운 글 · 사진은 rec_photos(U24)가 맡는다. U24 뒤 사진 칸이 필요하면 files 를 rec_photos 잇기로 더한다.
- 직접 만드는 앱 탭 · 앱 하나 = 탭 하나 · 계획표 custom_rows 에 탭 칸이 없다. 나날로그에서 탭이 여럿인 앱은 가져오기(U47)가 탭마다 앱 하나(이름 「앱 · 탭」)로 만든다.
- 직접 만드는 앱 정의 고치기 · 있던 칸은 지우지 못하고(hidden: true 로 숨김) 종류도 못 바꿈, 새 칸 더하기·이름·options 고치기는 됨 · 나날로그 「칸은 지우지 않는다」와 같은 규칙, 이미 적힌 값의 뜻이 바뀌지 않게. date 칸을 바꾸면 줄의 date 칸을 다시 채운다.
- 직접 만드는 앱 이름 · 보관 안 한 앱끼리 이름이 겹치지 않음(20자까지), 보관한 앱을 되살릴 때도 겹침 검사 · 기록 탭에서 이름으로 고르므로.
- custom_rows ext_id · 앱마다 UNIQUE(app_id, ext_id) — 부분 인덱스(NULL 제외), 빈 글자는 NULL · 시트 행 id 가 앱(시트)마다 따로라 전역 UNIQUE 면 다른 앱의 같은 id 가 부딪친다. custom_apps 에도 ext_id(나날로그 앱 id, 전역 UNIQUE)를 둠.
- custom_rows 값 · 빈 값은 저장하지 않음(고칠 때 빈 값 = 그 칸 지움), 정의에 없는 칸은 400(problems 「정의에 없는 칸: x」), 꼭 채울 칸은 합친 뒤 검사 · 작업 지시 「spec 에 없는 칸은 거절」.
- 직접 만드는 앱 자리 · 기록 레지스트리(정적 칸 정의)에 넣지 않고 /api/custom-apps 따로, 서비스 "custom-apps" · 정의가 DB 에 있고 사용자가 바꾼다. 줄 감사 로그·이벤트는 기록과 같은 records.created·updated·deleted(target `custom:<앱>:<줄>`, 값 없이 칸 이름만), 앱은 custom.app.created·updated·archived·unarchived·deleted.
- 한 줄 되돌리기와 직접 만드는 앱 · RecordStore.deleteByLine 은 레지스트리 앱만 지운다 → custom_rows 는 CustomStore.deleteByLine 을 따로 부른다 · 두 저장소가 서로 import 하지 않게. U28 이 둘 다 부른다.
- 계획 셈 · 운동 횟수는 workout.weekCount, 직접 만드는 앱은 CustomStore.countRows(appId, {from,to}) 를 미리 둠 · U26 source 레지스트리가 그대로 부를 수 있게.

## U24(2026-12-08) — 기록 core 3: 비밀 보관함 암호화·사진 저장
- 마이그레이션 번호 · 이 브랜치에서는 MIGRATIONS 끝에 v29(vault_items·rec_photos) 한 덩이 · 병렬 단위(U23 등)도 v29 를 쓸 수 있어 합칠 때 합친 순서로 다시 줄 세운다(두 표는 record_lines 만 가리킴). 되돌리기 user_version 은 그 앞 번호로 고친다. · (합침 W2) U21 v29·U23 v30 다음에 합쳐 v31, 되돌리기 user_version = 30
- 보관함 칸 · 평문 칸은 title(나날로그 「서비스」)·kind·tags·date(「적은 날」)뿐, 값·계정(「계정·이름」)·메모는 JSON {v,value,account,note} 하나로 암호화 · 계정 이름(메일 주소 등)과 메모도 비밀일 수 있어 보수적으로. 목록·찾기는 이름·태그로 충분.
- 보관함 종류 · kind 는 password·pin·card·bank·key·note·other, 기본 password(화면 글 비밀번호·PIN·카드·계좌·열쇠·토큰·비밀 메모·그 밖, 입력은 코드·화면 글 둘 다) · 나날로그에는 종류 칸이 없어 가져오기(U47b)는 password.
- 열쇠 모양 · Keychain otto-vault-key(계정 otto, keychain.ts 와 같은 base64 감싸기) 값은 글자 `v<판>:<base64 32바이트>` · 판을 열쇠와 함께 두어 바꿀 때(다음 판) 옛 암호문의 key_version 과 맞춰 볼 수 있게. 열쇠 돌리기(재암호화)는 아직 없음 — 필요할 때 단위로.
- 추가 인증 자료(AAD) · `otto-vault:v<판>` 만(줄 id 에 묶지 않음) · 만들 때 id 를 모르고, 가져오기·내보내기에서 줄 id 가 바뀌어도 열려야 해서.
- 열쇠 지문 · kv vault.key_fp = sha256("otto-vault-fp"·판·열쇠) 앞 16자, 처음 암호화할 때 남김. 지문이 다른 열쇠면 쓰기·읽기 모두 503 wrong_key · 두 열쇠로 섞여 쓰인 보관함을 막는다. 지문은 열쇠를 되살릴 수 없는 해시.
- 열쇠 없음 응답 · /api/vault/status 밖 모든 /api/vault 경로(목록 포함)가 503 {error:vault_unavailable, reason:no_key·bad_key·wrong_key·key_error·decrypt_failed, message} · 화면(U39)이 한 곳에서 안내 글을 띄우게. 목록은 암호문을 안 열지만 같이 막는다.
- 값 읽기 API · POST /api/vault/:id/reveal(GET 아님, cache-control no-store) · 미리 가져오기·캐시로 읽기가 불리지 않게(읽기마다 감사 로그가 남으므로).
- 감사 로그 · vault.read(target vault:<id>, detail {id,title,via:api·agent,threadId?,ok}) 읽기마다 한 줄 — 열지 못한 시도도 ok:false 로. vault.created·updated·deleted 는 칸 이름만 · 값은 어디에도 안 남김.
- 비서 도구 · 묶음 vault: vault_list(이름·종류·태그)·vault_read(값) 둘 다 read(승인 카드 없이) · 모모도 비서가 보관함을 읽는 것은 막지 않았다(모모 NOTES 21행). 고치기·지우기 도구는 두지 않음(지우기는 되돌릴 수 없는 행동 목록). 가설: 비서가 답에 값을 쓰면 그 답 글은 대화 메시지(messages)로 DB 에 평문으로 남는다 — 도구 결과 자체는 저장하지 않지만 답 글은 남는다. 막으려면 U29·U42 에서 답 가림을 정할 것.
- 열쇠 만들기·백업 명령 · scripts/vault-key.mjs: 기본 만들기(있으면 그대로), --status(값 안 읽음), --export-once(복구 문구 OTTO1-XXXXX-…를 화면에 한 번, Keychain otto-vault-key-exported 에 날짜 표지 — 표지가 있으면 거절, 다시 보려면 표지를 손으로 지움), --import(표준입력의 복구 문구로 되살림, 있으면 거절 — 덮어쓰지 않음) · 값은 security -i 표준입력으로만(ps 에 안 보임), 출력·인자에 열쇠 값 없음. 실행기 주입, 시험은 가짜만(에이전트는 실행하지 않음).
- 복구 문구 모양 · Crockford base32(열쇠 32 + sha256 검사 2바이트) 55자를 5자씩 11묶음, 머리 OTTO<판> · 종이에 옮겨 적기 쉽고(I·L·O·U 없음, 읽을 때 I·L→1, O→0), 한 글자 틀리면 검사가 잡는다. BIP39 낱말은 낱말 목록을 저장소에 들여야 해서 뺌.
- 사진 자리 · data/photos/YYYY/MM/<sha256>.<ext>, YYYY/MM 은 찍은 때(없으면 올린 날 KST). 찍은 때를 고쳐도 파일은 안 옮김 · 경로가 바뀌면 붙인 링크가 깨진다.
- 사진 형식 · 바이트 머리로 jpg·png·gif·webp·heic 만, 올린 이름·MIME 은 안 믿음. 한 장 50MB · HEIC 변환·썸네일은 이 단위 밖(U39 화면에서 필요하면).
- 같은 사진 · sha256 UNIQUE. 같은 바이트·같은 ext_id 를 다시 올리면 있는 줄(200, created:false). 그때 준 붙일 기록·캡션은 비어 있을 때만 채움(이미 다른 기록에 붙은 것은 안 바꿈). 줄은 있는데 파일이 없으면 다시 씀.
- 기록에 붙이기 · 사진 하나 = 기록 하나(record_kind·record_id), 기록 앱은 레지스트리에 표가 있는 앱만, 줄이 있어야 붙임. 외래 키 없음 → 기록을 지워도 사진은 남음 · 앱마다 표가 달라 FK 를 못 건다. 기록 지울 때 사진 떼기·지우기는 U28·U37b 가 정함.
- 사진 API · GET /api/photos(?recordKind&recordId), POST(multipart file+칸 또는 바이트 몸+쿼리), GET /:id, GET /:id/file, GET /file/YYYY/MM/<sha>.<ext>, PATCH /:id(recordKind·recordId null = 떼기), DELETE /:id(줄+파일). 그 밖 /api/photos/* 는 400 bad_path.
- 경로 탈출 막기 · 세 겹: ① web 리스너 맨 앞에서 날 요청 줄에 . · .. 조각(%2e 포함)이 있으면 400(apps.ts hasDotSegment — node 서버가 라우팅 전에 /api/photos/../../etc 를 /etc 로 접어 버려서), ② 사진 경로 조각마다 정규식(YYYY·MM·64자 hex.ext), ③ 실제 경로(realpath)가 photos 폴더 안인지(심볼릭 링크 포함) · ①은 웹 리스너 전체에 걸린다(정상 웹 주소에 . 조각은 없음).
- 사진 감사 로그 · photos.added·updated·deleted(해시 앞 12자·크기·붙은 기록·칸 이름, 캡션 글은 안 남김), 이벤트 photos.changed·vault.changed.

## U25(2026-12-08) — 영상 글 core

- 글 폴더: `OTTO_VIDEO_BLOG_DIR`(기본 `~/video-blog`, 모모와 같은 폴더 — 이어받기 뒤 그대로). 상태 파일은 `data/videos/` 그대로. 모듈 끄기 `OTTO_VIDEOS=off`, 아카디브 첫 가져오기 `OTTO_AKADIV_DIR`(읽기만, 기본 없음).
- 편수 집계의 「만든 날」: 머리말 `created` 날짜, 없으면 `published`. 양 끝 포함, YYYY-MM-DD. 주(월~일)·KST 기간 계산은 U26 이 한다. `VideoBlog.countPosts(from, to)` / 서비스 `videos`.
- 「영상 글」 기록 앱은 저장 표가 없는 레지스트리 앱(app=`videos`, 글은 글 폴더). 쓰기는 `/api/videos` 로, `/api/records/videos` 는 표가 없어 목록·만들기를 주지 않는다(U38 화면은 /api/videos 를 쓴다).
- 영상 감시(init·15초 tick)는 모듈 background — `OTTO_BACKGROUND=off` 면 안 돈다. 이때 jobs.json 은 읽히지 않아 `/api/videos` 의 jobs 가 비어 보인다(시험 모드 한정).
- 감사 로그 actor: 글 만들기 `otto`(모모는 `momo`).

## U15(2026-12-08) — G2 플러그인 옮김: 정해 둔 기본값

- 서버 주소 wss://otto-api.akadia.app(app.json 화이트리스트·SERVER·shell BASE), 앱 이름 OTTO, package_id app.akadia.otto.
- 플러그인과 core 의 약속 이름(머리 x-momo-device, 전역 __momoShell/__momoSdk, 저장 키 momo.*, 그림 칸 이름 momo)은 core g2-app.ts 와 맞추려 바꾸지 않았다. 사람이 보는 글의 "모모" 는 "OTTO" 로 바꿨다.
- 예외 · 힌트 장면 이름은 core 쪽이 U14b 에서 "momo" → "otto" 로 바뀌었으므로 플러그인 우선 장면(main.ts PRIORITY_HINT_SCENES)에 "otto" 를 더했다("momo" 는 옛 core 와 섞일 때를 위해 남김 — 모모 NOTES 「옛/새가 섞여 돈다」). 빠뜨리면 OTTO 부름 답이 말 틈(최대 6초)까지 밀린다. 시험 main.test 「scene "otto"」.
- 화면·배치는 모모 그대로. 패키지(otto.ehpk)는 만들기만 하고 올리지 않는다(.gitignore). 허브 올리기(scripts/hub.mjs)는 운영 배포라 돌리지 않았다.
- 모모 apps/g2/vitest 설정이 없어 vite.config.ts 의 define(__G2_BUILD__)을 쓴다 — 기존 vitest.config.ts 는 지웠다.

## U18(2026-12-08) — 대화 시트·승인 카드·받아쓰기 단추
- 입력칸 글이 갈 대화 · 마지막으로 쓴 대화(localStorage otto.chatSheet {threadId, at})가 30분(CHAT_CONTINUE_MS) 안이면 잇고, 넘었으면 새 대화를 만든다(POST /api/threads). 시트 머리 「새 대화」로 언제든 끊는다 · 모모는 홈 입력칸마다 새 대화였는데, 시트는 닫았다 여는 일이 잦아 한 생각이 대화 여럿으로 쪼개지지 않게. 기본 대화(momo:main — 보고·브리핑이 오는 곳)에는 보내지 않는다(소식은 U41b).
- 맥락 · 시트를 연 탭·화면(ask-bar AskContext)을 그 시트에서 보내는 모든 글에 context {tab, screen} 으로 붙인다(api.ts sendMessage 여섯째 인자, core api/chat.ts ViewBody). 맥락이 없으면 몸통은 예전 모양 그대로 { text }.
- 시트 모양 · ui Sheet size lg, 몸 안에서 대화만 굴러가고 입력창은 아래에 붙음(frame.css .chatsheet — 높이 min(72dvh, 720px), 폰은 화면 높이 − 120px). 발(footer)은 비워 숨김(.ui-sheet__foot:empty). 모모 넓은 화면 오른쪽 「이 대화」 칸(ConvSide·madeIn)은 시트 폭(760px)에 안 맞아 뺐다 — 결과물은 답 아래 카드로 보인다.
- 대화 주소 없음 · 모모 #/c/<id>·#/t/<id> 를 쓰던 곳은 시트 열기로: 승인 카드 「이 요청이 나온 대화 보기」는 단추(ask-bar openThreadSheet — 맥락은 지금 주소), threads.tsx continueReport 는 onOpen(threadId) 콜백, ConvMenu 의 viewing·location.hash 는 onArchived 로(지우면 시트가 새 대화로).
- 이름 바꾸기(U16 이 미룬 것) · api.ts 의 MomoAttachment·MomoWorking·MomoShift → OttoAttachment·OttoWorking·OttoShift, api.momo·momoOlder·momoShifts·momoSetWorking·momoShiftNow·momoBriefing·momoSendToSession → otto*. 화면 부품 MomoMessage → OttoMessage, planMomoAttach → planOttoAttach, momo-attach.ts → otto-attach.ts, momo.css → otto.css, momo-screens.css → otto-screens.css. 그대로 둔 것: CSS 클래스 이름(msg--momo·ccs-avatar--momo·mo-skel--momo — styles.css(U16)·tasks-view(U34)가 같이 씀), badges.ts momoMark(U17). 입력칸 남김 열쇠 머리는 otto:<threadId>(모모 momo:<id> — 출처가 달라 어차피 이어지지 않음).
- 대화방 CSS · chat-parts.tsx 가 쓰는 ccs-req·ccs-reply·ccs-avatar·ccs-bubble·ccs-attach·ccs-tools·ccs-top·ccs-dock 규칙을 모모 cc-screen/cc-screen.css 에서 떼어 chat-parts.css 로(chat-parts.tsx 가 import). U41 이 cc-screen.css 를 옮길 때 겹치는 규칙은 그쪽에서 빼고 이 파일을 쓴다.
- 받아쓰기 단추 · 대화 시트 입력창(Composer, 모모 그대로)과 모든 탭 아래 입력칸(AskBar)에 DictateButton. 소리는 U16 phone-mic.ts(MIC_RATE·Resampler), 서버는 U11 POST /api/dictate·WebSocket.
- 구독 토큰 없음 띠 · App 이 /api/status 의 agentAuthConfigured 가 false 일 때만 켠다. 지금 OTTO core status 는 이 칸을 안 내므로 늘 꺼짐 — 칸을 내는 것은 core(agent 모듈 또는 U19) 몫.
- 대화 이벤트 · App 이 chat.turn_started·chat.turn_completed·approval.created·approval.updated 를 받으면 시트 신호를 올려 열린 대화를 다시 읽고, chat.thread_created·thread_updated 면 ⌘K 대화 목록을 다시 읽는다. 이벤트 연결이 다시 붙어도(onReopen) 시트 신호를 올린다.
- 시험 나누기 · momo-views.test 는 설정 「앱」 묶음(AppPanel)과 대화 시트 조각만 otto-views.test 로. 소식 「바로 해야 할 것」(news-waiting)은 U41b, 기억(memory-view)·설정 첫 화면(settings MomoPlaces)은 U19. trust-card.test 는 카드 그리기만 — 토스트(live-toasts)는 U43, 한눈에 줄(glance actParts·trustRow)은 U35a, 승인함 focusCardOf(cc-screen/approvals-pane)는 U41 이 되살린다. cc-screen/test-fixtures.ts(ses)는 시험이 써서 당김. link-text.test 는 U16 에 이미 있고, 승인 카드 글의 링크는 chat-sheet.test 에서 카드째 본다.
- DOM 없는 시험 · apps/web 에 jsdom·happy-dom 이 없어(모모도 없음) 시트 흐름은 같은 함수(resolveOpen·runTurn·decideApproval)와 첫 그리기로 시험한다(chat-sheet.test). 가짜 SSE 는 fetch 를 갈아 끼운 ReadableStream. 눌러 보는 시험(클릭)이 필요해지면 그때 happy-dom 을 들인다.
- frame.test 의 「시트 빈 틀」 시험(ChatSheetBody — U17 자리 표시)은 지웠고, 그 자리에 openThreadSheet 시험을 넣었다. ask-bar.tsx 의 ChatSheetHost·ChatSheetBody 는 chat-sheet.tsx 로 옮김.
- 옮기지 않은 것 · approvals.tsx ApprovalsView(모모 #/approvals 화면)는 그대로 두었지만 쓰는 곳이 없다 — 승인함 자리는 U41(작업실)·U35a(오늘)가 정한다. O-14 결과 줄 되돌리기는 U44.

## U26(2026-12-08) — 계획 core: 목표·인생·세는 법·셈·상한·프로젝트 목표 태그 권함
- 마이그레이션 번호 · v32 goals·life_plan·life_areas·plan_tag_seen + 트리거(병렬 단위가 같은 번호를 쓰면 합칠 때 합친 순서로 다시 줄 세움 — db.test 의 migrateTo(db, 31/32) 숫자도 같이). migration.md §5 칸에 더한 것: goals.updated_at, 표 plan_tag_seen(이미 권한 프로젝트·목표 짝).
- goals.id · TEXT(UUID) · v27 project_goal_tags.goal_id·v29 todos.goal_id 가 TEXT 라 표를 다시 만들지 않고 잇는다(정수로 하면 두 표를 다시 만들어야 함).
- 「잇는다」의 모양 · 외래 키 대신 트리거: todos·project_goal_tags 에 없는 goal_id 를 넣거나 바꾸면 RAISE(goal_not_found), 목표를 지우면 할 일 goal_id 는 NULL·태그는 지움. 할 일·프로젝트 서비스는 트리거 전에 먼저 보고 400(「없는 목표」) · SQLite 는 있는 칸에 외래 키를 못 더함(표를 다시 만들어야 함).
- v31 까지의 느슨한 goal_id · 마이그레이션이 비운다(todos.goal_id NULL, project_goal_tags 지움) · goals 표가 새로 생기므로 가리킬 목표가 없다. 모모 DB 이어받기에는 이 칸 값이 없다(모모에 목표가 없음).
- 위 목표 묶기 · 바로 위 층만(주 → 월, 월 → 연), 기간이 하루라도 겹쳐야 함(월 경계에 걸친 주 때문에 「안에 듦」이 아니라 「겹침」), 하나만(parentId 배열은 400 「하나만」). 올해 목표는 위 묶음 없음. 위 목표를 지우면 묶음만 빠짐(FK SET NULL).
- 층 정하기 · 준 level → 문장의 층 말(이번 주·이번 달·올해 등) → 주. 세는 기간(measure.period)은 늘 목표 층으로 맞춤 · 「주 목표인데 달로 센다」 같은 어긋남을 막음.
- 기간 · 그 날(기본 오늘 KST)이 든 층 기간. 주 월~일(records/workout.ts weekRange 그대로), 달 1일~말일, 해 1/1~12/31.
- 세는 법 모양 · {source, filter?, agg, field?, period, target, direction?} / 셀 수 없으면 {source:"check"}(measure_json 기본값도 이것). direction 은 계획표 밖으로 더함: atLeast(기본)·atMost(「지출 30만원 이하」) · 지출 목표는 대개 상한이라. atMost 는 기간을 마쳐야 achieved, 넘으면 over.
- source 레지스트리 · workout(운동 기록 횟수 — 러닝·웨이트·운동 한 번, 몸 빼고, 거르기 kind) · expense(가계부 kind=expense 만, 통화 기본 KRW, 합 또는 건수, 거르기 category·method·currency) · diary(일기 편수) · reading(다 읽은 책 권수 — 완독일 finished 가 기간 안이고 상태가 done 이거나 비었음. 레지스트리 날짜 칸은 시작일이라 aggregate 대신 SQL) · videos(영상 글 편수 — videos.countPosts, 서비스 없으면 current null) · todos(할 일 완료 수 — done_at 의 한국 날짜, 거르기 goalId·projectId). H2-2 에서 income(가계부 kind=income 합·건수)·meal(식사 기록 줄 수, 거르기 slot)·travel(여행 기록 수, 시작일 기준) 더함. 운동·가계부·일기는 RecordStore.aggregate 로.
- 규칙 초안 · source 말(운동·러닝·웨이트·지출·식비·일기·책·영상 글·할 일…)과 숫자(4번·네 번·24권·30만원)를 둘 다 읽어야 세는 법, 아니면 light 모델(MeasureModel 인터페이스 — ~~이번에 붙인 모델 없음~~ → H2-2 에서 붙임: plan/measure-model.ts, 열쇠 있고 시험 모드 아닐 때만) → check. 모델이 틀린 모양을 주면 check · 「억지 숫자 금지」(O-04).
- 한 줄 설명 · 「<무엇>, <기간 — 월~일·1일~말일·1월~12월>, <목표><이면|이하면> 달성」. 만원 단위는 「30만원」.
- 만들기에서 measure 를 안 주면 · 초안을 그대로 저장(응답 draft 에 by). 확인 줄(「맞아요」)은 U36 화면이 draft API → 만들기(measure 포함) 순서로 한다.
- 권장 상한 · kv plan.cap.week·month·year(기본 5·3·5), 그 층·같은 기간의 active·done 목표 수가 상한보다 크면 overCap(만들기는 막지 않음). 이어가기·줄이기·내려놓기로 끝난 목표는 세지 않음. PUT /api/plan/caps 로 바꿈(1~50).
- 상태와 done_at · status 를 done 으로 바꾸면 done_at 을 찍고 다른 상태면 비움. 셀 수 있는 목표가 달성해도 상태를 저절로 done 으로 바꾸지 않음(progress.achieved 만) · 돌아보기(U32)가 상태를 정한다.
- 인생 층 · life_plan 은 한 줄(id=1), PUT /api/plan/life 는 {direction, areas:[{name, vision}]} 만(strict — target 같은 칸은 400), 영역은 통째로 바꿈. 숫자가 든 글(「마흔에…」)까지 막지는 않음 · 「숫자 없음」은 숫자 목표 칸이 없다는 뜻으로 봄.
- 프로젝트 목표 태그 권함 · 낱말 겹침은 할 일 권하기(todos/suggest.ts suggestByWords)를 그대로. 때: 목표를 만들 때·문장을 고칠 때(그 목표 × 보관 안 한 프로젝트), 버스 projects.updated 의 why create·session·rename(그 프로젝트 × 진행 중 목표). 권한 짝은 plan_tag_seen 에 남겨 사용자가 뗀 권함(POST /plan/tags/dismiss)을 다시 권하지 않음. 이미 있는 태그(확인한 것)는 권함으로 되돌리지 않음(ProjectsService.suggestGoalTag 는 ON CONFLICT DO NOTHING). 확인은 POST /plan/tags/confirm 또는 기존 PATCH /api/projects/:id goalTags. 코어를 켤 때 이미 있던 프로젝트는 다음 이벤트·다음 목표 만들기 때 권함.
- 프로젝트 진척% · 계산하지 않음(frame 2차).
- 할 일 권하기 목표 출처 · 계획 모듈이 TodoStore.setGoalSource(진행 중 목표)로 바꿔 끼움.
- 비서 도구(목표 읽기·만들기) · 이번엔 없음(범위 밖 — U28·U33·U45).
- 웹 · 이번엔 core 만(화면은 U36).

## U27(2026-12-08) — 후보함 + 들은 것 개편 core(일상 기본·회의록 권함·프로젝트 붙임)

- 마이그레이션 번호 · 이 브랜치에서는 MIGRATIONS 끝(v32 — v31 vault·photos 다음; W3 합침에서 U26 plan v32 뒤 v33 으로 줄 세움)에 candidates·listen_meetings 한 덩이 · 병렬 단위가 v32 를 쓰면 합칠 때 합친 순서로 다시 줄 세우고 되돌리기 줄의 user_version 을 그 앞 번호로 고친다.
- candidates 칸 더함 · 계획 표(id, kind, text, talk_ref, project_id, status, todo_id, created_at, decided_at)에 due_date·due_time(정리가 준 날짜·시각)과 record_line_id(U28 이 채움)를 더함 · 약속의 날짜를 넣기 전까지 들고 있고, record 넣기 결과를 되돌리기(U28)와 잇는다.
- talk_ref 모양 · 「talk:<묶음 첫 대화 번호>」(listen_talk_summaries.first_conversation_id, /api/insights/talks/:id 와 같은 번호). 같은 talk_ref·kind·text 는 부분 UNIQUE 로 한 줄 · 다시 정리(insights:regen)해도 후보가 늘지 않게. U46 이어받기(listen_suggestions → candidates)는 talk_ref 를 「suggestion:<id>」처럼 다른 머리로 쓰면 겹치지 않는다.
- 정리 → 후보 짝 · todos(who=me) → todo, events(날짜 정한 앞일) → promise, nanalog(일기·가계부·메모 재료) → record. theirs(남이 하기로 한 것)는 넣지 않음 · 할 일·약속은 내 것만(frame 들은 것 회의 1), 나날로그 하루 정리를 후보함 record 로(계획 단계 open-items).
- 후보 넣는 때 · 버스 g2.talk_summarized 를 setup 에서 구독(모델·타이머 없음 — 저장된 정리만 읽음) · 화면이 부른 정리·저절로 정리·다시 정리 모두 나오자마자 후보가 된다. OTTO_BACKGROUND=off 여도 화면 정리는 후보가 됨.
- promise 날짜 · 정리가 준 날짜 → 후보 글의 날짜 말(g2/schedule.ts findWhen — 일정 확인 힌트와 같은 풀이, 기준은 그 대화 시작 시각, 대화가 없으면 지금) → 오늘. 지난 날짜로 풀리면 오늘 · 날짜 풀이를 한 곳에 두려고. 「오늘」만(시각 없음)은 findWhen 이 애매로 빼서 따로 오늘로 받음.
- todo 넣기 날짜 · 정리가 준 날짜만 쓰고 글에서 날짜를 찾지 않음(없으면 날짜 없는 할 일) · 계획 문장이 promise 에만 「글의 날짜」를 말함. 써 보며 todo 도 글 날짜를 쓸지 정한다.
- 넣기로 만든 할 일 · source candidate, source_ref 「candidate:<id>」, 메모에 「대화 「제목」 날짜 에서 나온 할 일/약속」 한 줄 · 같은 후보를 두 번 넣어도 할 일은 하나(U21 (source, source_ref) UNIQUE).
- 프로젝트 물려받기 · 넣기 때 후보의 project_id → 없으면 그 묶음의 정리 줄 project_id → 회의 줄 project_id. 묶음에 프로젝트를 고르면 그 묶음의 pending 후보도 옮김(넣은·버린 것은 그대로) · 회의가 끝나 프로젝트를 고르기 전에 후보가 먼저 생겨도 물려받게.
- record 넣기 · U28 이 CandidateStore.setRecordSink 로 단다. 그전에는 넣기 API 가 503 unavailable(후보는 pending 그대로) · 계획대로 연결은 U28.
- 「할 일로 올리기」(/api/insights/talks/:id/todos/:n — Google 할 일 승인 카드) · 이 단위에서는 그대로 둠 · U14 시험이 지키는 경로이고 웹 화면이 아직 없음. 들은 것 화면(U44)이 후보함으로 바꾸면 그때 지운다.
- 들은 것 기본 「일상」 · 회의록 쓰기(kv g2.liveNotes)는 이미 기본 끔(값이 "on" 일 때만) — 이 단위는 그 위에 권함·끝 처리를 더함. 요점·지금 상황·힌트·번역은 건드리지 않음 · frame 회의 2 「안경 화면 그대로」·「번역 늘 켬」, 무거운 처리 중 권함으로 바꾸는 것은 회의록만.
- 회의 조건 · 이어지는 중(live — 열린 대화가 있는) 같은 기기 묶음(10분 틈)에서 첫 문장~마지막 문장이 10분 넘고 화자 2명 이상. 화자는 연결(stream)마다 센 것 중 큰 값 · Soniox 화자 번호는 연결마다 새로 매겨진다(모모 NOTES 50행).
- 알아채는 때 · 자막 알림(g2.caption)마다 15초에 한 번 check, background 에서만 버스에 붙음 · 타이머를 더 만들지 않고 말이 들릴 때만 본다. OTTO_BACKGROUND=off 면 권하지 않음.
- 권함 한 번 · listen_meetings 에 묶음 줄이 있으면(권함·거절·끝 모두) 다시 권하지 않음 · 「한 번만」. 회의록 쓰기가 이미 켜져 있으면 권하지 않고 받아들인 것으로 적되 끝날 때 끄지 않음(turned_on 0).
- 회의 끝 · 받아들인 회의 묶음의 대화가 닫히면(g2.conversation_closed — 말이 2분 멎으면 닫힘) 끝. 우리가 켠 회의록 쓰기는 끔(일상으로) · 묶음이 done(10분+판단)이 되기를 기다리면 회의록이 쓸데없이 10분 더 돈다. 대가: 2분 넘게 쉬었다 이어지는 회의는 끝으로 보고 다시 권하지 않는다(같은 묶음) — 써 보며 고친다.
- 답 없는 권함 닫기 · 받아들이지 않은 권함도 그 묶음의 대화가 닫힐 때(g2.conversation_closed) ended_at 을 적어 닫는다(프로젝트 권함·meeting.ended 없음). 켜기(accept)는 묶음이 이어지는 중(live)일 때만 — 끝난 묶음은 invalid 「이미 끝난 대화예요」. 거절(dismiss)은 받아들인·끝난·이미 거절한 회의면 invalid(감사 로그 없음) · 끝난 묶음에서 켜면 다시 끌 대화가 없어 회의록 쓰기가 켜진 채 남는다(「기본은 일상」이 깨짐). 답 없는 권함이 active 목록에 영영 남지 않게.
- 프로젝트 권하기 · 낱말 겹침(todos/suggest.ts suggestByWords) — 대상 글은 프로젝트 이름 + 저장소 폴더 이름 + 워크스페이스 이름, 대화 글은 정리(제목·요약·핵심·결정·할 일) → 실시간 회의록 → 받아쓴 말 순, 3개까지. 정리가 끝나 저장되면 정리 글로 다시 권함 · U21 권하기와 같은 규칙.
- 프로젝트는 사용자가 고름 · 권함만 하고 listen_talk_summaries.project_id 는 POST /api/talks/:id/project 로만 적음. 정리 줄이 아직 없으면 listen_meetings.project_id 에 두었다가 정리 저장 때 옮김(background 버스) · frame 「OTTO 가 프로젝트를 권하고」. 프로젝트 없는 대화는 아무것도 안 붙임.
- 이벤트 이름 · meeting.suggest {groupId, deviceId, startedAt, minutes, speakers}, meeting.accepted {groupId}, meeting.ended {groupId, projects[{id,name}]}, talk.project {groupId, projectId}, candidates.changed {id, op, pending} · U44 화면이 받는다.
- API 자리 · /api/candidates*, /api/talks/:id/candidates·project, /api/heard/mode·meetings* 를 한 라우터(api/candidates.ts)로 · 모모 api/talks 카드 경로 자리. 웹 화면은 U35b·U44.

## U43(2026-12-08) — 들은 것 탭 1(화면 복사)

- 들은 것 주소 · 첫 화면 `#/heard`(하루 대화 줄), 날 `#/heard/talks/day/<날짜>`, 상세 `#/heard/talks/<번호>`, 모든 대화 `#/heard/talks`, 원문 `#/heard/talks/raw`, 안 칸 `#/heard/hints|sounds|voices|device|live` · U17 nav.test 가 이미 `#/heard/talks/day/…` 꼴을 기대했고, 모모 `?all=1` 은 탭 경로가 query 를 안 받아 조각(`talks`)으로 바꿨다.
- (닫음, F1-6) 모모 꼴 `#/g2…` · core 알림·북마크가 아직 이 꼴을 낸다 → nav.ts legacyG2Hash 가 `#/heard…` 로 옮겨 적는다(모르는 하위는 첫 화면). core 알림 주소를 바꾸는 것은 뒤 단위.
- 홈 틀 css · 모모 home.css(1,021줄)는 오늘 화면(U35a) 몫이라 들은 것이 쓰는 규칙(hsec·hr·hband·home__col/date/say/foot·sp)만 heard-home.css 로 떼었다 · U35a 가 home.css 를 들여와도 같은 규칙이 겹칠 뿐 충돌은 없다(합칠 때 한쪽으로 모을 수 있다).
- glance·today-model·home-lines 의 들은 것 함수 · talk-lines.ts 로 떼었다(talkWhen·talkLine·g2StateText·SayPart·sayText) · U35a 가 glance 를 다시 짜도 들은 것이 안 깨지게. insights.ts·insights-view.tsx·chat-parts.tsx·dictate*(받아쓰기 단추)는 모모 그대로 복사(이 화면이 import 해서).
- App 과 이벤트 · 모모 App 의 talkKey·refreshKey 상태를 HeardScreen 안으로 옮기고, App 은 core 이벤트(talk.card_updated·g2.*)를 window `otto:heard` 로 알리기만 한다(heard-screen.tsx heardEvent) · App 이 들은 것 상태를 안 갖고, 이 화면이 열려 있을 때만 다시 읽는다.
- 사용자에게 보이는 「모모」 글 · 안경 연결·위치·힌트 안내 문구의 「모모」를 「OTTO」로 바꿨다. 「모모 회의록」 Google 폴더 이름과 talks-view 의 「나날로그가 열릴 때 「모모에서 온 후보」」 안내는 그대로(나날로그 후보함 개편은 U44 에서 문구까지 정리).
- cc-screen/test-fixtures.ts · live-toasts 시험이 쓰는 세션 만들기를 모모 그대로 복사(U40 이 같은 파일을 들여오면 내용이 같아 합쳐진다).
- (고침) 화면 css · talks.css·talks-day.css 를 모모는 main.tsx 에서 import 했는데 복사 때 빠졌다 → talks-day.tsx 가 talks.css·talks-day.css 를(모모 순서 그대로), talks-view.tsx 가 talks.css 를 import · 화면이 자기 css 를 들고 다니게(main.tsx 에 두지 않음 — U16 줄). build.test 가 묶음 css 에 .tkl-glass·.tkl-more__btn·.tk-item__guess·.tks-all·.glv-head·.hsec 이 있는지 본다.
- (고침) 사용자 이름 · 시험 자료는 가짜 이름(「랙 정리는 길동」), 화면 글 「(이름) 것만」→「내 것만」, 주석 속 「(이름) …」 인용은 「사용자」로(U04·U16 과 같은 기준: 옮긴 파일의 주석·시험 이름·자료에 실제 이름을 두지 않는다. 남의 단위 파일은 그 단위가). 목소리 칸 기본 이름 BASE_NAMES 는 ["나", "모름"] · core g2/voices.ts 는 본인 이름을 정하지 않고 붙인 글을 labels.json 에 그대로 둔다 — talk-insights 프롬프트의 안경 주인("나")과 같은 말로. 이어받은 모모 labels.json 의 본인 이름은 data.names 로 그대로 보이고, 고르면 바뀐다(코드는 건드리지 않음).
- (고침) 옛 주소 · talks-day 의 기기 링크를 `${HEARD_HASH}/device` 로, g2-*·g2-live.css·api.ts 머리 주석의 #/g2/… 를 #/heard/… 로 · legacyG2Hash 는 core 알림·북마크용으로만 남는다.
- (닫음, F1-4) 대화 목록 API 없음 · 첫 화면·모든 대화·날 화면이 부르는 /api/talks/days·/api/talks/day/<날짜>·/api/talks/cards(/:id) 가 OTTO core 에 없다(U14 줄 199: 모모 api/talks 는 talk-cards 에 묶여 옮기지 않음, U27 은 /talks/:id/candidates·project 만). 첫 화면은 U44(첫 화면 개편 — 오늘 대화 목록)가 core 목록 API 와 함께 다시 짤 때까지 하루 대화 줄 자료가 없다. 그동안의 동작(정함) · 빈 안내를 따로 두지 않고 모모의 옛 core 물러남을 그대로 쓴다: days 404 → dayGate → 모든 대화(TalkRecord) → cards 404 → talkGate → 대화 정리 목록(insights-view TalksList, /api/insights/talks — U14 core 에 있음), 대화 상세도 cards/:id 404 → /api/insights/talks/:id · 오류 화면이 아니라 받아쓴 대화 정리가 보이고, 게이트가 404 를 기억해 다시 부르지 않는다. 안 칸(hints·sounds·voices·device·live)은 core 경로가 있다.
- (열림 → U41) 화면 안 토스트 · live-toasts.ts(sessionToast·approvalToast)와 시험은 옮겼지만 부르는 곳이 아직 없다(모모는 App 이 SSE 의 세션·승인 이벤트에서 부름). 세션 화면을 조립하는 U41 이 App 이벤트 처리(session.*·approval.created)에 붙이고 href 를 작업실 주소로 맞춘다.

## U47(2026-12-08) — Google 시트·문서 → OTTO 기록 가져오기

- 스크립트 자리 · CLI 는 `scripts/cutover/import-google-records.mjs`(인자·Keychain 연결만), 본체는 TS `scripts/cutover/google-records/`(source·convert·run·target) · .mjs 는 typecheck 밖이라 짧게 두고 논리는 검사되는 TS 에. node 25 가 .ts 를 바로 읽어 빌드 없이 돈다.
- 시험 자리 · `scripts/cutover` 를 워크스페이스 패키지 `@otto/cutover` 로(pnpm-workspace.yaml 에 한 줄, 의존 없음 — core·커넥터는 상대 경로로 import) · `pnpm test`·`pnpm typecheck` 가 그대로 돈다. U46·U48·U49 도 같은 패키지에 시험을 두면 된다(합칠 때 pnpm-workspace 줄이 겹치면 하나로).
- nanalog-read 검사 · 복사본은 모모처럼 나날로그 원본 컴파일 설정(nanalog-read/tsconfig.json, composite)으로 따로 검사하고, 바깥(google-records)은 프로젝트 참조(`tsc -b`)로 그 선언만 본다 · OTTO 설정(noUncheckedIndexedAccess·exactOptionalPropertyTypes)으로 보면 원본을 고쳐야 해서.
- nanalog-read 범위 · ledger/ledger·store/schema·doc/blocks·diary·calendar(spec·calendar)·workout(spec·workout)·meal·reading·travel·memo(spec·모듈)·custom(spec·evolve·aggregate·feeds·examples)과 그 시험 11개를 복사. 바꾼 것은 상대 import 끝 `.ts` 뿐(각 파일 첫 줄에 적음). doc/store.ts·shell/today.ts 는 타입 하나(DocHome·TodayLine)만 둔 어댑터 — 원본은 gapi·할 일을 import 해서 · 구글 부르는 쪽(google.ts·drive.ts·store/table.ts·cache)은 옮기지 않고 source.ts 가 같은 요청 모양(appProperties nanalog=…, batchGet UNFORMATTED_VALUE·SERIAL_NUMBER, documents.get body)으로 대신한다.
- Google 입구 · `NanalogSource`(findByProp·batchGet·readJson·readDoc — 읽기만) 를 `googleSource(GoogleApi)` 로 만든다. main(argv, deps) 는 deps.api 를 주입받고, 없을 때만 Keychain 나날로그 전용 열쇠(otto-nanalog-oauth-client·grant — 아래 「나날로그 열쇠」)로 GoogleApi 를 만든다(realDeps.api) · 시험은 가짜 auth·가짜 fetch 로 만든 진짜 GoogleApi 를 넣어 요청 모양까지 본다.
- 문서 읽기 · documents.get 을 includeTabsContent 없이(옛 body 꼴) · 나날로그 parseDoc 이 body 를 읽는다. 커넥터 getDocument 는 탭 꼴(body 가 빔)이라 쓰지 않음.
- dry-run · 기본. 원본 DB 를 읽기 전용으로 열어 `VACUUM INTO` 임시 사본을 만들고 사본에 실제로 써서 센다(끝나면 지움). DB 파일이 없으면 메모리 DB · 새로·고침·건너뜀 수가 --apply 와 같게 나오고 원본은 바이트까지 그대로(시험이 sha256 으로 봄).
- --apply 와 DB · DB 파일이 없으면 거절(OTTO 를 한 번 띄워 만든 뒤). openDb 라 마이그레이션 끝까지 올림. 쓰는 동안 OTTO core 를 꺼 둘 필요는 없지만(WAL·busy_timeout) 바꿔치기 runbook(U49)은 core 를 끈 상태에서 돌리라고 적기를 권함.
- ext_id 형식 · `nanalog:<앱>:<시트 행 ID>`, 운동은 `nanalog:workout:<run|body|weight>:<ID>`, 직접 만드는 앱 줄은 `nanalog:app:<나날로그 앱 id>:<탭 번호>:<ID>`, 직접 만드는 앱 자체(custom_apps.ext_id)는 `nanalog:app:<앱 id>:<탭 번호>` · U47b 가 사진을 붙일 기록을 이 열쇠로 찾는다(convert.ts extIdOf).
- ID 없는 줄·ID 겹친 줄 · 값의 sha256 앞 16자를 붙여(`…:h:<해시>`, 겹친 것은 `…:<ID>:h:<해시>`) 넣는다 · 버리면 사람이 시트에 직접 적은 기록을 잃고, 줄 번호를 쓰면 정렬 뒤 다시 돌릴 때 중복. 대가: 값을 고친 뒤 다시 돌리면 그 줄은 한 줄 더 생긴다.
- 다시 돌리기 · 있으면 모든 칸을 시트 값으로 덮음(빈 칸은 비움), 웨이트 세트는 통째로 바꿈 · 바꿔치기 날 가져오기는 나날로그가 원본이라. OTTO 에서 손으로 고친 값을 지키는 것은 바꿔치기 뒤 다시 돌릴 일이 생기면.
- 가계부 복식 → 단식 · registry.ts 머리 규칙 그대로(어디로가 비용 → 지출, 어디서가 수입 → 수입, 나머지 이체). 비용 계정에서 나온 돈(지출 환불)과 계정 탭에 없는 이름은 이체로 넣고 「확인」에 적음 · 금액이 양수만이라 환불을 지출에서 뺄 수 없고, 수입으로 넣으면 수입이 부풀어서. 날짜·금액(0 이하 포함)을 못 읽는 줄은 건너뛰고 까닭을 보고.
- 웨이트 본문 → 세트 · 줄마다: 단위 꼴(`스쿼트 60kg 5회 3세트` — kg·킬로 / 회·reps·개 / 세트·sets, 무게나 횟수 하나는 있어야), 곱하기 꼴(`60x5x3` = 무게×횟수×세트), 쉼표로 이은 조각(숫자로 시작하면 앞 종목), 글머리 뗌, 숫자 뒤 남은 글은 세트 메모. 단위 없는 숫자가 남거나 종목이 없으면 그 줄 전체를 못 읽은 줄로 → 운동 note 끝에 「본문에서 세트로 못 읽은 줄:」 아래 그대로, 수는 보고 끝줄 · 반만 읽어 틀린 세트를 넣느니 사람이 보게. 맨몸·시간 운동(`플랭크 3세트`)은 못 읽은 줄이 된다.
- 본문 → 마크다운 · 제목 문단 #~######, 글머리 -, 문단 안 줄바꿈 그대로, 링크 문단 [글](주소), 표는 마크다운 표, 목차 등은 주석. 사진은 `![사진](drive:<드라이브 파일 id>)` 자리만 남기고 파일은 U47b 가 옮김(그때 이 자리를 rec_photos 로 바꿈) · 사진 수는 보고에.
- select 값 · 레지스트리 앱(기분·날씨·끼니·상태·색·반복·장소)에 없는 값은 비우고 「확인」에 적음 · OTTO 는 목록 안 값만 받는다. 직접 만드는 앱은 반대로 시트에 적힌 값을 options 에 더함(30개까지) — 사용자가 정한 목록이라.
- 별점 0 · 나날로그 0(안 매김) → OTTO NULL(1~5만 받음).
- 직접 만드는 앱 · 나날로그 탭 하나 = OTTO 앱 하나(U23), 탭이 여럿이면 이름 「앱 · 탭」(20자 자름), 보관 안 한 앱과 이름이 겹치면 `(2)`… 사진(files) 칸은 정의에서 빼고(U47b), record 모양이 뺀 칸을 부르면 record 를 뺌. icon·hue·desc·그 탭의 views(tab 0 으로)·ai(첫 탭만)·nanalog{id,tab,revision}는 정의에 그대로 · 보기·힌트 검사는 U39. 시트 ID 열 자리가 정의서와 안 맞으면(나날로그에서 칸을 늘리다 끊김) 그 탭은 건너뜀. 다시 돌릴 때 나날로그에서 빠진 칸은 hidden 으로 남김(OTTO 는 칸을 못 지움).
- 같은 표시 파일이 여럿 · 먼저 만든 것만(나날로그 findByProp 와 같은 규칙)하고 수를 보고에.
- 건너뛰는 파일 · 할 일(todo — U48), 비밀 보관함(vault — U47b)은 있으면 「건너뜀」 한 줄만, 값은 읽지 않음(시험이 그 시트 요청 0 을 봄). 가계부 시험용 ledger-bench 는 아예 찾지 않음.
- 감사 로그 actor · `import` · 가져오기로 만든 줄을 사람이 한 것과 가른다(값은 RecordStore 규칙대로 안 남김).
- 나날로그 열쇠(advisor 고침) · 가져오기는 OTTO 본 연결(otto-google-oauth-*)이 아니라 나날로그 전용 Keychain `otto-nanalog-oauth-client`·`otto-nanalog-oauth-grant`(값 형식은 GoogleAuth 그대로, 권한은 모모 NANALOG_SCOPES 그대로 — drive 포함)를 쓴다 · 나날로그 파일은 appProperties `nanalog=<표시>` 로 찾는데 표시는 그것을 붙인 OAuth 클라이언트(나날로그 GCP 프로젝트)로만 보인다. 모모도 이 때문에 momo.nanalog-oauth-client·grant 를 따로 둠(모모 apps/core/src/google/nanalog.ts 머리). OTTO 본 클라이언트가 나날로그와 같은 프로젝트라는 근거가 없어 따로 둠.
- 나날로그 열쇠 넣기 · 기본은 모모 Keychain 값을 옮김: `node scripts/cutover/copy-nanalog-keys.mjs`(momo.nanalog-oauth-* → otto-nanalog-oauth-*, 모모 쪽은 읽기만, 이미 있으면 --force 없이는 안 덮음, 값은 출력 안 함). 모모에 없으면 모모 설정에서 나날로그 연결을 먼저 하거나 나날로그 클라이언트로 새로 동의해 넣는다(OTTO 에는 나날로그 동의 화면을 만들지 않음 — 바꿔치기 날 한 번 쓰는 열쇠라). runbook(U49)에 넣을 줄: 가져오기 dry-run 전에 이 명령.
- 파일이 하나도 안 보일 때 · 고른 앱의 표시 파일이 0개면 「표시는 나날로그 OAuth 클라이언트로만 보인다 — 열쇠를 확인」 안내와 함께 exit 1, DB 를 열기 전(--apply 는 쓰기 전)에 멈춤(run.ts assertFilesVisible) · 열쇠가 다른 프로젝트 것이면 모든 찾기가 빈 목록이라 조용히 「0건」으로 끝나던 함정. 할 일·보관함만 보이는 것도 실패(가져올 것이 없음). 앱 몇 개만 없으면 지금처럼 그 앱만 「없음 — 건너뜀」.
- 드라이브 찾기 쪽 나누기 · findByProp 는 nextPageToken 을 따라 끝까지(쪽 100개, 100쪽 넘으면 멈춤) · 직접 만드는 앱 정의서가 100개를 넘어도 말없이 잘리지 않게.
- 실행 · 사용자 몫. runbook(U49 docs/cutover.md)에 넣을 줄: `node scripts/cutover/copy-nanalog-keys.mjs` → `node scripts/cutover/import-google-records.mjs` 로 dry-run 보고를 보고 → OTTO core 끔 → `--apply` → 같은 명령을 한 번 더 돌려 「새로 0」 확인. 옵션 --db·--only.

## U19(2026-12-08) — 설정·기억·계정·사용량 화면

- 설정 묶음에 「사용량」·「기억」을 더했다(connect·account·usage·memory·otto·push·app·log). 기억은 별도 화면 #/memory 대신 #/settings/memory(칸은 ?pane=working|log, 펼칠 사실은 ?fact=<id>). 옛 #/memory 주소는 설정 기억으로 옮겨 적는다.
- 사용량 묶음은 지금 계정의 5시간·7일·크레딧 한 장(usage-panel.tsx). 날·프로젝트·세션별 구독 사용량(cc-screen/usage)은 작업실 #/workshop/usage 라 U40 이 채우고, 여기서는 링크만 건다.
- 「소식」 줄은 설정에서 뺐다(news-feed·news-waiting 은 U41b). 설정 첫 화면의 「모모」 칸도 없앴다(기억이 묶음 줄로 올라옴).
- 나날로그 구글 연결 카드·wipe·settings-nanalog(.ts·시험)는 옮기지 않았다(기록 원본 = OTTO DB). 감사 로그의 nanalog.* 이름 줄도 뺐다.
- 리듬 칸 자리(RhythmCard, data-slot="rhythm")는 OTTO 묶음 맨 위에 안내만 둔다. 브리핑·정리 시각 값 저장·읽기는 U30 이 이 칸에 잇는다.
- 묶음 id momo → otto, 열쇠 이름은 otto-*, 외부 도구(MCP) 안내 명령 이름은 otto.
- tokens.test.ts: 직접 글자 크기 목록은 「허용 목록의 부분집합」으로 느슨하게 했다(화면 CSS 가 단위별로 들어오므로). 키 이름은 otto.theme·otto.colorTheme.
- SettingsView 의 hosts 는 선택(없으면 첫 화면이 api.ccHosts 로 직접 읽음), TabScreen 이 newBuild·refreshKey 를 받아 넘긴다.

## U28(2026-12-08) — 한 줄 → 기록 갈라 넣기 + 되돌리기 + 기록 후보 넣기

- 마이그레이션 · 없음 · record_lines(U22)·source_line_id(U22~U24)·candidates.record_line_id(U27)가 이미 있다.
- 모듈 · modules/record-lines.ts(이름 record-lines), customAppsModule 뒤 · records·workout·custom-apps·candidates·agent 서비스를 다 쓴다. 서비스 이름 "records.line"(LineService).
- 경로 붙이는 곳 · POST /api/records/line·/records/line/:id/undo 는 api/record-lines.ts 에 두고, records 모듈이 routes 에서 "records.line" 서비스가 있으면 recordRoutes(…, first) 로 /records/:app 보다 먼저 붙인다. 레지스트리 RESERVED 에 "line" 더함 · 모듈마다 /api 아래 Hono 를 붙이는 순서대로 잡혀서, 뒤 모듈이 붙이면 /records/:app 이 "line" 을 앱 이름으로 먹는다(404 unknown_app). routes 는 모든 setup 뒤라 서비스가 이미 있다.
- 줄 상태 흐름 · 받자마자 pending → 하나라도 만들면 applied, 못 읽음·하나도 못 만듦은 failed, 되돌리면 undone. 되돌리기는 applied 에서만(undone 두 번·failed 는 409 conflict) · open-items U22 「record_lines.status」 그대로.
- parsed_json 모양 · {source: rule|model, items(계획), made[{app,id}], skipped?[{app,problem}], droppedApps?(모델 답의 모르는 앱), modelError?, candidateId?} · 무엇을 왜 넣었는지 되짚을 수 있게. 값이 들어 있으니 감사 로그가 아니라 record_lines 에만.
- 규칙 파서 범위(records/line-parse.ts) · 날짜 말(오늘·어제·그제/그저께), 금액(12,000원·1만2천원·8천원·₩3,000), 거리(km·킬로·키로·k·m·미터), 시간(N시간 N분 N초·N초·mm:ss·h:mm:ss), 웨이트(<종목> Nkg N회 N세트 · <종목> N x N x N, kg 이나 세트 중 하나는 있어야), 몸(몸무게·체중 Nkg, 체지방률 N%), 끼니(아침·점심·브런치=lunch·저녁·간식·야식=snack), 「먹었」, 결제 수단(카드→신용카드·현금·계좌/통장→은행 통장), 수입(월급·급여·용돈 받·받았·입금·수입) · 계획 문장 「금액·거리·시간·무게×횟수·끼니 낱말」을 넘지 않게. 하나라도 읽으면 규칙 결과만 쓰고 모델을 부르지 않는다.
- 식사 만들기 조건 · 끼니 낱말이나 「먹었」이 있고 메뉴 낱말이나 금액이 있을 때만 · 「저녁에 3km 달렸어」가 빈 식사를 만들지 않게. 금액도 「먹었」도 없을 때 끼니 낱말에 때 조사(에·에는·엔)가 붙었거나 남은 낱말에 먹기 아닌 동사 말꼬리(았·었·했·났 등)·시각(N시)이 있으면 식사가 아니라 때로 보고 규칙 결과에서 뺀다(「아침 7시에 일어났어」·「점심에 친구 만났어」 → null → 모델). 「점심 김치찌개」는 그대로 식사.
- 기록 후보 넣기 겹침(advisor) · CandidateStore 가 넣기 진행 중인 후보 번호를 잡아 두어 같은 후보 두 번째 넣기·버리기는 sink 전에 conflict, sink 뒤 UPDATE 가 conflict 면 sink 가 준 undo 로 방금 만든 줄을 되돌린다 · 두 번 누름·한꺼번에 넣기로 가계부 줄이 겹치지 않게(한 프로세스 안 잠금 — core 는 하나만 뜬다).
- 가계부 범주 · 식사가 같이 나오면 식비, 아니면 낱말 표(커피·카페… → 식비, 택시·버스… → 교통, 월세·통신비… → 주거·통신, 영화·책… → 문화·여가, 병원·약국… → 건강, 마트·옷… → 생활), 모르면 범주를 비움(「기타 지출」로 채우지 않음) · 틀린 범주보다 빈 범주가 고치기 쉽다. 내용(memo)은 남은 낱말(메뉴), 없으면 끼니 낱말.
- 운동 종류 · 뛰/달리/러닝/조깅 → run, 걷기·산책·자전거·수영·등산·요가·필라테스 → other(title 에 이름). 종류 낱말 없이 거리만 있으면 run. 시간만 있고 종류 낱말이 없으면 운동이 아님(「회의 30분」) · 러닝이 가장 흔한 한 줄.
- 가계부↔식사 잇기 · 가계부를 먼저 만들고 같은 줄의 식사 중 ledgerId 가 빈 것에 그 가계부 id · 모델 답도 같은 규칙(모델에는 ref 칸을 주지 않고 받아도 버림).
- 여러 기록 만들기 · 트랜잭션으로 묶지 않음(WorkoutStore.writeSets 가 제 BEGIN 을 열어 겹치면 오류). 값 검사 실패(RecordError)는 그 항목만 건너뛰고 skipped 에, 뜻밖의 오류는 그 줄로 만든 것을 모두 지우고 failed 로 적은 뒤 던진다 · 반쯤 들어간 줄이 남지 않게.
- 모델 · light 등급(models.ts classify), Agent SDK outputFormat json_schema(LINE_SCHEMA)·도구 없음(구조화 출력 도구 이름에 structured 가 든 것만 허용)·maxTurns 3·effort low, structured_output 이 없으면 답 글에서 JSON 을 꺼냄. 구독 토큰(cfg.claudeOauthToken)이 없으면 모델 없음 → 규칙이 못 읽은 줄은 failed. 모델에는 표가 있는 레지스트리 앱의 칸 정의(key·type·label·required·unit·options 「값(화면 글)」·suggestions, 운동은 sets 가능)를 준다. 운동 source 칸은 주지 않음 · 가설: 구조화 출력이 maxTurns 1 이면 모자랄 수 있다(실측 안 함 — 운영에서 첫 실패 글을 보고 고친다). 계정 한도 전환(g2 의 realtimeToken)은 쓰지 않고 기본 열쇠.
- 모델 답 거르기 · 모르는 앱 이름(표 없는 앱 포함)은 그 항목째 버리고 droppedApps 에, 그 앱에 없는 칸·ref 칸은 뺌, 항목 8개까지, 세트는 종목 없는 것을 뺌. 값 검사는 저장소가 함. 날짜 칸이 필수인데 비었으면 오늘 · 「모델 답은 믿지 않는다」.
- 결과 알림 · 응답 notice(「가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요」)와 버스 이벤트 records.line {id, status, notice, made}. 폰 푸시·안경 HUD 는 U30 알림 엔진·U29 가 이 이벤트를 받아 붙인다 · 알림 엔진이 아직 없다.
- 도구 묶음 records · record_line·record_line_undo 둘 다 direct(승인 카드 없음, 감사 actor agent) · 기록은 OTTO 자신의 DB(O-15)이고 결과 알림 + 되돌리기가 안전장치(O-14 의 「되돌리기」와 같은 뜻). 할 일 도구(write·승인)와 다르다 — advisor 판단받을 것. U45 records_read 는 addTools("records", …) 로 더한다.
- 줄 via · API 는 몸의 via(기본 text), 도구는 text, 후보함 넣기는 voice(들은 대화에서 나온 것) · U29 「오토야」 명령은 command 를 쓸 것.
- 후보함 kind=record 넣기 · setRecordSink → LineService.submit(후보 글, via voice, candidateId 를 parsed 에). 못 읽으면 CandidateError invalid(400) — 줄은 failed 로 남고 후보는 pending 그대로. 넣은 뒤 그 줄을 되돌려도 후보는 accepted 그대로(record_line_id 가 undone 줄을 가리킴) · 후보를 pending 으로 되살리면 「넣기」가 두 길이 된다. 다시 넣고 싶으면 한 줄 입력으로.
- 전날 대화의 기록 후보 · 더 할 것 없음 — U27 이 정리의 nanalog 재료를 나오자마자 kind=record 후보로 넣는다(나날로그 하루 정리 POST /momo/nanalog 는 옮기지 않음, api/otto.ts 주석). 저녁 정리(U31)에서 남은 후보를 한꺼번에 확인.
- 직접 만드는 앱 · 갈라 넣기 대상이 아님(모델에도 주지 않음). 되돌리기는 CustomStore.deleteByLine 도 부른다(NOTES 함정) · 정의가 DB 에 있어 레지스트리 밖. 써 보며 넣을지 정한다.
- 보관함·사진 · 갈라 넣기 대상이 아니고 되돌리기도 건드리지 않음 · 비밀 값은 한 줄로 받지 않는다.
- 화면 · 이 단위에 없음 — 기록 홈 한 줄 입력·넣은 곳 알림·되돌리기 단추는 U37a.

## U33(2026-12-08) — 계획 인터뷰(인생·연 계획) core

- 상태 자리 · threads 표에 메타 칸이 없어 kv `plan.interview.<threadId>`(JSON, v:1)를 그 대화의 메타로 쓴다. 마지막 인터뷰는 kv `plan.interview.latest`. 묻고 답한 글은 그 대화의 메시지(meta.interview {step, questionId})로도 남긴다 · 마이그레이션을 더하면 병렬 단위와 번호가 겹친다. threads.meta 칸이 생기면 옮기면 된다(열쇠 한 곳 — plan/interview.ts kvKey).
- 모듈 · 새 모듈을 만들지 않고 plan 모듈이 서비스 "plan.interview" 와 /api/plan/interview 를 함께 붙인다 · modules/index.ts·core.test 모듈 목록을 건드리지 않게.
- 단계 · areas → vision(영역마다) → direction → goals → measures → draft → confirmed. 범위 scope: all(기본)·life(영역·모습·방향만, 올해 목표 없음)·year(올해 목표·세는 법만, 인생 층은 지금 저장된 것을 초안에 보여 주기만).
- 기본 해 · 오늘(KST)의 해, 12월이면 다음 해(연말에 세우는 것은 새해 계획 — O-08 「2027 계획」). start {year} 로 올해·다음 해만 고를 수 있음.
- 질문 묶음 · plan/interview.ts QUESTIONS 상수 + 영역 보기 AREA_CHOICES(건강·일·가족·관계·돈·배움·마음·취미·놀이). 모델(InterviewModel.refine)은 앞 답을 보고 질문 글만 다듬는다. measures 질문은 세는 법 줄이 바뀌면 안 되므로 다듬지 않음.
- 다듬은 글 받기 · 비었거나 300자 넘으면 버림, 글 전체를 감싼 따옴표만 벗김, 인생 층 단계(areas·vision·direction)는 숫자가 들면 버리고 바탕 질문 · O-04 인생 층 숫자 없음.
- 실제 모델 · 열쇠(CLAUDE_CODE_OAUTH_TOKEN)가 있으면 light 모델 askOnce(effort low, 20초), 인터뷰 쪽 기다림 상한 25초 → 넘거나 실패하면 바탕 질문. 열쇠가 없으면 바탕 질문만.
- 답 읽기 · 영역: 배열 또는 글(쉼표·、·/·줄바꿈·띄운 「 · 」로 나눔, 붙은 「취미·놀이」는 한 이름), 겹침 뺌, 1~12개. 모습·방향: 빈 글 거절(1000자). 목표: 배열 또는 한 줄에 하나(앞 번호·글머리 뺌), 1~20개(권장 상한 5 는 막지 않음). 세는 법: 글·true 면 초안 그대로, {measures:[Measure|"check"|null…]} 이면 준 자리만 바꿈(세는 기간은 올해로).
- 세는 법 초안 · 목표마다 PlanStore.draft(text, "year")(규칙 → MeasureModel → check — U26 그대로).
- 상한 표시 · 초안 cap {cap, count, overCap} = 그 해 이미 있는 올해 목표(같은 문장은 뺌) + 초안 목표 수. 목표마다 overCap = 이미 있는 수 + 자리 번호 ≥ 상한(빈 해면 6번째부터 true). 세는 법 확인 질문에 「권장 상한을 넘어요」 한 마디.
- 겹친 답 · 같은 thread 에서 모델을 기다리는 동안 들어온 답은 409 busy, questionId 가 지금 질문과 다르면 409 conflict.
- 초안 고치기 · draft 단계에서만. 준 칸(direction·areas·yearGoals)을 통째로 바꿈. 목표 문장을 바꾸고 세는 법을 안 주면 세는 법을 다시 초안(같은 문장이면 있던 세는 법). areas 는 strict({name, vision} 만 — target 등은 400). scope year 에서 인생 층, scope life 에서 올해 목표를 고치면 400.
- 확정 · 쓰기 전에 세는 법을 모두 검사. 인생 층은 PlanStore.saveLife(통째로 바꿈), 올해 목표는 PlanStore.create(level year, 그 해 1/1, sort 순서) — 더하기만 하고 그 해에 같은 문장 목표(active·done)가 있으면 만들지 않음(skipped). 그 밖의 이미 있는 목표는 그대로(내려놓기는 계획 탭·돌아보기) · 다시 하기에서 겹치지 않게 하되 지우는 일은 사용자가.
- 이어 하기 · POST /api/plan/interview {threadId} 에 상태가 있으면 200 resumed + 남은 질문(메시지를 더하지 않음). 확정한 인터뷰도 그대로 보여 줌. 새로 하려면 threadId 없이.
- 그만두기 · DELETE /api/plan/interview/:threadId 는 상태만 지움(대화 메시지는 남음).
- 비서 도구(대화에서 인터뷰 열기) · 이번엔 없음. 화면(질문·초안 고치기·확정)은 U36.

## U34(2026-12-08) — Aside 맡긴 일 + 프로젝트 묶기

- 뒤 작업 끔이면 Aside 를 아예 안 붙임 · OTTO_BACKGROUND=off 면 맡긴 일 모듈이 Aside CLI 를 붙이지 않는다(목록·대본 보기만, 맡기기·이어 말하기는 409 「뒤 작업이 꺼져 있습니다」). recover(하는 중이던 대화 다시 따라가기·놓친 대화 가져오기 1분 타이머)는 background 에서만 부른다 · 「폴링만 끄기」로 두면 시험·dry-run 서버에서 맡기기 한 번이 실제 Aside(실제 브라우저 계정)를 부른다. 옮긴 DB 의 하는 중 대화도 background 가 꺼져 있으면 실패로 닫지 않는다.
- 맡길 때 프로젝트 고르기 기본값 · 「OTTO 권함」이 기본이다. 보낼 때 낱말 겹침 권함(프로젝트 이름·저장소 폴더 이름·워크스페이스 이름 — todos/suggest.ts 규칙, 보관한 프로젝트 빼고 3개까지)을 받아, 있으면 한 번 묻고(권한 프로젝트 단추 · 「그 밖으로」 · 「취소」), 없으면 「그 밖」(project_id NULL)으로 바로 보낸다. 고르기 칸에서 프로젝트나 「그 밖」을 고르면 묻지 않는다 · 입력창(Composer)이 글이 바뀔 때 알리지 않아 쓰는 동안 권할 수 없다. 묻지 않고 저절로 묶으면 잘못 묶인 일을 사용자가 못 알아챈다.
- 마스터가 맡긴 일의 프로젝트 · 마스터(assign 도구)는 프로젝트를 안 정한다(「그 밖」). 대화별 옮기기 API(PUT /api/aside/chats/:id/project)로 나중에 옮긴다 · 마스터 도구 설명에 프로젝트를 더하면 시스템 글이 바뀌어(모모 12-03 사용자 「도구 설명만」) 따로 정할 일.
- 맥서버에서 직접 한 대화(가져옴, source aside)의 프로젝트 · 「그 밖」 · 가져올 때 권함을 저절로 묶지 않는다(위와 같은 까닭).
- 「그 밖」 범위 · project_id 가 NULL 이거나 묶인 프로젝트 줄이 없어진 맡긴 일(느슨한 참조) · 보관한 프로젝트의 일은 그 프로젝트에 남는다(보관 프로젝트 방에서 보임).
- 보고판 「그 밖」 한 줄 조회 · TaskService.othersLine(since?) = {total, running, failed, latest}, 방 띠는 byProject(projectId)(하는 중 먼저 → 최근), 프로젝트 줄 표시는 runningByProject() · 오늘 탭(U35a)·프로젝트 방(U42b)이 서비스 "aside" 로 읽는다. API 는 GET /api/aside/others·/api/aside/projects/:id.
- 대본의 프로젝트 · 대본은 만든 대화의 프로젝트를 따르고(aside_scripts.project_id), 대화를 옮기면 그 대화에서 만든 대본도 같이 옮긴다 · 대본만 따로 고르는 화면은 만들지 않았다.
- 화면 자리 · 맡긴 일 화면은 작업실 탭 안 #/workshop/aside(/new·/master·/c/<id>·/s/<n>), tasks-nav.ts tasksRoute(path) 로 TasksSpace route 를 만든다. 모모 #/tasks/… 는 nav.ts LEGACY 가 #/workshop/aside 로 옮겨 적는다. 작업실 탭이 path[0]==="aside" 일 때 TasksSpace 를 그리는 연결과 왼쪽 목록(TaskList) 자리는 작업실 조립 단위(U41·U42b) 몫 — U34 는 부품과 주소만 · 작업실 화면 조립(U40·U41)이 아직 없어 붙일 곳이 없다.
- 소스 이름 · 웹·core 의 source 값 "momo" → "otto". DB v26 기본값과 모모에서 이어받은 줄은 'momo' 그대로 두고 core 가 읽을 때 otto 로 바꾼다 · 마이그레이션 글을 바꾸지 않으려고(O-06).
- 마스터 키 · Keychain otto-aside-openrouter 를 core 비밀 저장소(KeychainSecrets — 계정 otto, 값 base64)로 읽는다(모모는 `security` 를 직접 불러 원문). OTTO_SECRETS=memory 면 Keychain 을 안 읽는다. 모모 momo-aside-openrouter(원문)를 옮기는 것은 바꿔치기(cutover) 몫 — 값 꼴이 다르니 그대로 복사하면 안 된다.
- 기기 기억 열쇠 · 맡길 곳(프로필·마스터) localStorage 열쇠를 momo.aside.profile → otto.aside.profile 로 · 출처가 달라 어차피 이어지지 않는다(U18 입력칸 남김과 같은 판단).
- 상태 점 CSS · tasks-view 가 쓰던 모모 home.css 의 .hr__dot 을 tasks.css 에 `.atk` 안으로만 옮겼다 · OTTO home.css 는 U35a 가 다시 짠다.
- 그대로 둔 것 · api.ts 의 `tasks: () => call(… "/api/aside")`(「안 끝난 할 일」 — Google 할 일 꼴인데 /api/aside 를 부름)는 모모에도 같은 줄이 있는 옛 흔적이라 손대지 않았다(U21·U35a 가 할 일 API 를 정할 때 지울 것).

## U40(2026-12-08) — 작업실 1: 세션 화면의 잎·탭

- 옮긴 잎 · cc-screen 의 docs-model·docs-tab·docs-views·docs-edit·use-docs·docs.css·memo-model·memo-tab·memo.css·artifacts-tab·usage(.tsx·.css)·opencode(.tsx·-model·.css)·side-panel·panel-tabs·activity·shells·running-shells·layout, 웹 shell-view·shell-dock · 아직 어느 화면에도 붙이지 않음 — 세션 화면 조립(U41)이 붙이고, 사용량 화면 자리(#/workshop/usage)는 U41 이 작업실 화면을 짤 때 UsagePane 을 넣는다.
- import 닫힘으로 같이 당긴 것 · cc-screen/turns.ts·turn.tsx(opencode 가 ReplyText, activity 가 turns)·list-model.ts(side-panel 의 displayState·taskLineOf)·project-icon.tsx·ask-sheet.tsx(side-panel)·term-keys.tsx·terminal-screen.ts(shell-view) 와 시험 turns·list-model·terminal-screen · U41 목록에 이름이 있지만 잎이라 typecheck 를 이 단위에서 닫으려고. U41 은 다시 복사하지 않는다. U35a 도 list-model 을 당기면 같은 파일이니 합칠 때 하나로.
- composer 끊기 · 모모 composer.tsx 안의 sendBlock·sentPreview(순수 함수)를 cc-screen/send-rules.ts 로 떼고 memo-model·ask-sheet 가 거기서 import · 잎이 composer 를 import 하지 않게(grep 시험 cc-screen/leaves.test.ts). U41 의 composer.tsx 는 이 두 함수를 send-rules 에서 import 한다(자기 안에 다시 두지 않음).
- U41 로 미룬 시험 조각 · docs.test 「넓은 화면 파일 탭」(CcScreen·SessionHeader), opencode.test 「켜기 전: 지금 화면 그대로(O8)」 묶음 전체와 「입력창은 글만」의 마크업 시험(SessionView·SessionHeader·MoreSheet·PromptComposer — 409 글 시험은 남김), panel.test 「여러 세션에 같은 지시」(broadcast)·「승인함 자동 판단」(approvals-pane autoRows)·「폰 펼친 질문 카드」(cc-screen.css) · 그 부품·css 가 U41 에 온다. U41 은 모모 시험 파일에서 이 조각을 가져온다.
- 되살린 시험 · U17 이 path-links.test 에서 뺀 ReplyBlock·ToolRow 경로 링크 시험 6개를 cc-screen/turn-paths.test.tsx 로 · turn.tsx 가 이 단위에 왔으므로.
- 시안 게시판 core · drafts.ts·draft-previews.ts·api/drafts.ts 를 modules/drafts.ts(이름 drafts, 자리 accounts 뒤)로 등록, 서비스 drafts·drafts.previews. 읽는 폴더 data/drafts(OTTO_DATA_DIR 기준), 미리보기 data/draft-previews. 미리보기 살피기(ffmpeg)·5초 폴더 도장 감시 → 버스 drafts.updated 는 background(OTTO_BACKGROUND=off 면 안 돎). 환경 OTTO_DRAFTS=off(모듈 끔)·OTTO_FFMPEG·OTTO_FFPROBE(기본 /opt/homebrew/bin) · 모모 main.ts 의 같은 일을 모듈 틀로.
- 아티팩트 경로 모양 · 틀린 id·판 번호·파일 이름(/·\·NUL·점으로 시작 — 인코딩한 ../ 포함)은 400 bad_path(모모는 404), 모양은 맞는데 없는 것만 404. 날 요청 줄의 . · .. 조각은 web 리스너 맨 앞 hasDotSegment 가 400 · 받아들임 기준 「경로 탈출은 400」. 웹 drafts.tsx 는 404 만 「없음」으로 따로 보고 400 은 일반 오류 글로 보인다(사람이 고친 주소에서만 생김).
- scripts/draft.mjs · 환경 OTTO_DATA_DIR·OTTO_PUBLIC_WEB_URL(기본 https://otto.akadia.app), 찍는 주소 #/workshop/drafts/<id>(draft-view 는 옛 #/cc/drafts 도 받음), 쓰는 곳은 원래 저장소(worktree 면 git common dir 의 부모) data/drafts · 모모 것 그대로 이름만.
- 주소 · 사용량 #/workshop/usage(옛 #/cc/usage 는 nav LEGACY 가 옮겨 적음), 세션 아티팩트 탭 「크게 보기」는 nav workshopDraftHash · U17 nav 그대로.
- 이 기기 저장 키 · otto.ccUsageRange·otto.docs.treeHidden·otto.projectIcons·otto.shell.font(모모 momo.* 값은 이어받지 않음 — 기기마다 기본값으로 다시 시작) · U17 이 정한 「브라우저 키는 otto.*」 그대로. 메모 폴더 <저장소>/.momo/memos 는 relay 규약이라 그대로(U06).
- 의존 · @xterm/xterm 6.0.0·@xterm/addon-fit 0.11.0 을 apps/web 에 더함(모모와 같은 판) · shell-view 가 씀.
- 화면 글 · 「모모 서버」→「OTTO 서버」, 요약 출처 「OTTO 가 만든 요약」, 질문 카드 없음 「OTTO 에서 답할 카드가 없습니다」. 주석의 사용자 이름은 날짜·말만 남기고 뺌.
- 시험 자료 · 모모 시험의 실제 계정 이름·메일을 acct-a·acct-b@example.com 으로, 프로젝트·채널 이름을 sample·sample-app·sample-youtube 로, 세션 기록의 「모모」 호스트를 「OTTO」로 바꿈. docs.test 의 「답해야 할 것」 칸 다른 이름 시험은 사용자 이름이 든 머리 대신 「2) 사용자가 답해야 하는 것:」 꼴로.
- 시험 포트 · modules/drafts.test 「실제 리스너」는 28843~28845(photos.test 가 28840~28842 를 씀).

## U47b(2026-12-08) — Google 보관함·Drive 사진 → OTTO 가져오기

- 스크립트 자리 · 따로 `scripts/cutover/import-google-vault-photos.mjs`(CLI) + 본체 `scripts/cutover/google-records/vault-photos.ts`. U47 import-google-records 에 단계를 더하지 않음 · 다시 돌리기·열쇠(otto-vault-key)·디스크 검사가 기록 가져오기와 따로 돌 수 있게, U47 파일을 덜 건드리려고. 대가: 사용자가 두 번 돌린다(기록 → 보관함·사진 순서).
- 순서 · 기록 가져오기(`import-google-records.mjs --apply`)를 먼저. 사진을 붙일 기록이 OTTO 에 없으면 사진만 넣고 「확인」에 적음, 기록을 넣은 뒤 다시 돌리면 빈 사진에 붙인다 · runbook(U49)에 「기록 → 보관함·사진」 순서로 적을 것.
- 사진 ext_id · `drive:<드라이브 파일 id>` · U47 본문 마크다운 자리 `![사진](drive:<id>)` 와 같은 꼴이라 찾기 쉬움.
- 사진 자리(어디서 모으나) · 가계부 거래 「내용」·「메모」 칸의 드라이브 파일 링크(→ record_kind=ledger), 식사 사진 칸(meal), 일기·여행·메모 본문 문서의 사진(diary·travel·memo), 웨이트 본문 문서 사진(workout), 직접 만드는 앱 files 칸(custom) · 나날로그 가계부에는 사진 칸이 없어 영수증은 메모에 링크로 붙인 것으로 봄. 기록에 안 적힌 드라이브 사진(앱 폴더에만 있는 것)은 옮기지 않음.
- 직접 만드는 앱 줄의 사진 · record_kind=`custom`, record_id=custom_rows.id · 레지스트리 앱이 아니라 core photos 모듈 lookup 은 「unknown_app」 으로 본다 — U39 가 사진 붙이기 화면에서 custom 을 받게 하거나 다른 이름을 정하면 여기도 맞출 것.
- 같은 사진이 여러 기록에 · 처음 기록에만 붙이고 「확인」에 적음 · PhotoStore 규칙(사진 하나는 기록 하나에).
- 본문 마크다운 자리 · 일기·여행·메모 body_md 의 `](drive:<id>)` 를 `](/api/photos/<사진 id>/file)` 로 바꿈(RecordStore.update, actor import) · 같은 출처 주소라 웹이 바로 그림. U47 을 다시 돌리면 자리가 drive: 로 돌아가므로 U47b 도 다시 돌린다. 직접 만드는 앱 doc 칸 마크다운은 바꾸지 않음(사진은 rec_photos 에 붙어 있음).
- 찍은 때 · 드라이브 사진 메타(imageMediaMetadata.time, EXIF 꼴 → ISO) → 기록 날짜 → 드라이브 createdTime 순 · data/photos/YYYY/MM 자리가 이것으로 정해진다.
- 건너뛰는 파일 · image/* 가 아닌 것(동영상·녹음 첨부는 수만 보고), 50MB 넘는 것(PHOTO_MAX_BYTES), 드라이브에 없는 것(404), 바이트 머리가 사진이 아닌 것 · 까닭은 보고에.
- 디스크 검사 · 새로 받을 사진(이미 OTTO 에 있고 파일도 있는 것 빼고)의 드라이브 size 합 + 남길 몫 512MB 가 data 디스크 여유(statfs, 폴더가 없으면 가장 가까운 위 폴더)보다 크면 아무것도 쓰기 전에 멈춤(exit 1). dry-run 도 같은 검사로 멈춤 · 실제 양은 사용자가 바꿔치기 전 dry-run 으로 잰다(open-items 12행).
- 보관함 · 나날로그 비밀 시트(SECRETS) 한 줄 = vault_items 한 줄. title=서비스, kind=password(나날로그에 종류 없음 — U24), tags·date 는 평문 칸, 값·계정·메모는 VaultService 가 AES-256-GCM 으로. ext_id `nanalog:vault:<행 ID>`(convert.ts extIdOf — ID 없는 줄은 서비스·태그·적은 날만의 해시, 값·계정·메모는 해시에도 넣지 않음: 짧은 비밀번호는 해시로 되짚을 수 있어서). 서비스 이름 없는 줄은 나날로그 validateSecret 으로 건너뜀. 다시 돌리면 덮어씀(새 iv 로 다시 암호화, 감사 vault.updated).
- 보관함 열쇠 · --apply 인데 otto-vault-key 가 없거나 틀리면 사진도 받기 전에 멈춤. dry-run 은 열쇠가 없으면 암호화 없이 줄 수만 세고 까닭을 알림 · 열쇠는 사용자가 `scripts/vault-key.mjs` 로 먼저.
- 평문 · 보고·로그에는 「비밀 N행」 줄 번호와 서비스 이름 없이 수만. 건너뛴 까닭도 검사 글만(VaultError) · dry-run 사본 DB(os.tmpdir)에도 암호문만.
- dry-run · 기본. U47 과 같은 VACUUM INTO 사본에 보관함을 넣어 세고, 사진은 받지 않고(파일 정보만 읽음) data 폴더를 만들지 않는다.
- nanalog-read 범위 더함 · vault(spec·vault·시험)를 복사. 「media 읽기 쪽」은 모모 lib 에 media 폴더가 없고 doc/blocks.ts 의 mediaOf(이미 복사됨)·doc/store.ts mediaInfo(gapi — 안 옮김, vault-photos.ts driveMedia 가 같은 files.get 으로 대신) · 화면 쪽 media.tsx·photo.tsx 는 U39.
- Google 입구 · NanalogSource 는 그대로 두고 사진용 `DriveMedia`(files.get 메타·alt=media 바이트)를 같은 GoogleApi 위에 따로 · U47 인터페이스를 넓히지 않으려고.
- 가짜 Google · fake-google.ts 에 사진 바이트(bytes·mimeType·imageTime·size)와 files.get 파일 정보 응답을 더함.

## U30(2026-12-08) — 알림 정책·스케줄러(조용 시간·하루 3개·오늘 띠)
- 엔진 자리 · 알림 엔진(notify/engine.ts NotificationEngine)은 모듈이 아니라 core 바탕(ctx.notify)에 둔다. 스케줄러·소식·API 는 모듈 rhythm · 바탕 이벤트(승인 요청 등)와 앞 모듈(accounts)의 알림도 엔진을 거쳐야 하고, 뒤 단위(U29 command)가 setup 에서 바로 부를 수 있게.
- push 직접 부름 · PushService.attach(버스 → 푸시)를 없애고 엔진이 버스를 받는다. push.notify 를 부르는 곳은 notify/engine.ts 와 설정 「시험 알림」(api/push.ts) 둘만(grep 시험) · 「모든 알림은 이 엔진만 거쳐」를 기계로 확인.
- 조용 시간 예외 · command(방금 시킨 명령 결과), briefing·wrap·pre_event(사용자가 정한 시각 — 할 일 알림 포함), live(승인 카드·안경 끊김·세션 완료(선택)·계정 전환·한도처럼 지금 하는 일이 기다리는 알림)는 조용 시간에도 바로. 나머지(my_turn 보고·suggest·midweek·review)는 모았다가 끝나는 때(07:00) 뒤 · 밤에 Claude Code 권한 카드를 아침까지 막으면 세션이 멈춘다. 브리핑·정리를 22:30 뒤로 정한 사람은 그 시각에 받고 싶은 것.
- 밤사이 모은 알림 · 07:00 뒤 첫 tick 에 여럿이면 푸시 한 줄(「OTTO · 알림 N개」, 제목들을 · 로)로 묶음 · 아침에 푸시 여러 개가 한꺼번에 울리지 않게.
- 상한 세는 것 · capped 아닌 suggest·midweek 만(그날 한국 날짜). 브리핑·정리 안의 제안은 알림 줄이 아니라 그 본문이라 세지 않음. 넘친 것은 deferred_to = 그날(정리가 이미 나갔으면 다음 날), 저녁 정리 알림이 「미뤄 둔 권유 N개」로 묶고 folded_into 를 적는다.
- 할 일 알림 종류 · remind_at → kind pre_event(「일정·할 일 전 알림」), ref todo:<id>:<remind_at> 로 한 번만. core 가 꺼져 있던 동안 놓친 것은 6시간까지 거슬러 보낸다 · 종류 목록(8개)이 정해져 있어 새 종류를 만들지 않았다.
- 리듬 시각 늦게 뜬 core · 예정 시각을 3시간 넘겨 처음 돌면 그날 것은 내지 않음(오후에 아침 브리핑 안 옴). 「냈음」은 초안을 부르기 전에 kv rhythm.fired.<kind> 에 적음(초안 실패가 30초마다 되풀이되지 않게).
- 주 중반 점검 · 스케줄러가 수요일(kv rhythm.midweek, 기본 12:00)에 초안 제공자 draft("midweek") 를 부르고 null 이면 안 냄. 기본 제공자는 null — 늦어지는 목표 판단은 U31(또는 U32) 제공자 몫. 상한에 센다.
- 일정 전 준비(회의 10분 전) · 이 단위에서는 스케줄러에 넣지 않음(종류 pre_event 만 있음) · 일정 재료(Google 캘린더)·회의록 묶기는 U31 이후 단위가 엔진에 kind pre_event 로 보낸다.
- 초안 제공자 · 기본은 할 일 수만(「오늘 할 일 N개예요」, 저녁 「끝낸 N개, 남은 M개」 — 모델 없음). U31 이 rhythm 서비스 setDraftProvider 로 바꾼다 · 모델 비용 없이 띠가 비지 않게.
- OTTO 보고(otto.report) 종류 · coach briefing→briefing, review→review, midweek→midweek, 나머지→my_turn. ref msg:<messageId>, 주소 /#/today(모모 /#/news 대신 — 소식 화면 없음) · U31 이 브리핑 턴을 열면 이 길로 한 번만 나가게 ref 를 둠.
- 소식(Reporter) 밤 · 모모 23~8시 고정 → 알림 정책 조용 시간(kv) 그대로 씀. 조용 시간엔 급한 소식만 보고 턴을 열고(대화에 보임), 그 푸시는 엔진이 07:00 까지 모음 · 급한 것(권한 요청·질문)은 승인 카드 푸시(live)가 따로 바로 간다.
- 소식 맡은 세션 추적 · Reporter 는 rhythm 모듈 setup 에서 버스를 받아 두고(OTTO_BACKGROUND=off 여도 맡은 세션 표는 쌓임), 보고 턴(tick)은 background 에서만. 맡은 세션 표 kv 는 momo.managed 그대로(모모 DB 이어받기).
- 리듬 kv 열쇠 · rhythm.weekday.briefing·rhythm.weekday.wrap·rhythm.weekend.briefing·rhythm.weekend.wrap·rhythm.midweek·notify.quiet.from·notify.quiet.to·notify.suggest_cap. 틀린 값은 기본값으로 읽음.
- 설정 리듬 칸 · 평일·주말 브리핑·정리, 조용 시간 시작·끝, 하루 권유(0~10 고르기, API 는 0~20). 칸이 바뀔 때 그 칸만 PUT(같은 값·틀린 값은 안 보냄). 주 중반 점검 시각은 화면에 칸을 두지 않음(kv·API 로만) · 화면 칸을 지시 범위로 줄임.
- 계정 알림 주소 · accounts 모듈 알림은 엔진으로만 옮기고(kind my_turn, live) 주소(/#/settings·/#/cc/usage·/#/g2)는 그대로 · 웹이 옛 주소를 옮겨 적는다(U17).
- 알림 표 보관 · notifications 줄은 지우지 않음(정리 기한 없음) · 하루 수십 줄이라 당장 문제없음(가설). 보관 기한은 써 보고 정함.
- 시험 시계 · CoreOptions.now → ctx.now(엔진·스케줄러·소식) · 시험이 core 전체를 고정 시계로 만든다.

## U37a(2026-12-08) — 기록 탭 1: 공간·kit·기록 홈·한 줄 입력

> 합칠 때 docs/open-items.md 끝에 이 절을 그대로 옮긴다. 「§2.1 에 더할 줄」은 docs/migration.md §2.1 로.

- 폴더 이름 · 웹 `apps/web/src/records/`(모모 `nanalog/`) · 주소 #/records·API /api/records 와 같은 낱말, 화면 코드에 nanalog 이름이 남지 않게(no-google.test 가 웹 전체에서 nanalog 폴더 import 0 을 본다). CSS 클래스 머리(nls-·nlk-·nld-·nlr-·nlmm-·nlv-·nle-·nlde-·nlp-·nlm-)는 모모 그대로 — U37b~U39 가 옮기는 화면이 같은 이름을 쓴다. tokens.test 허용 목록의 `nanalog/ledger/ledger.css` → `records/ledger/ledger.css`(U37b 가 그 자리에 둔다).
- 데이터 층 · `records/records-api.ts` 한 곳(레지스트리·목록·만들기·PATCH·DELETE·한 줄·되돌리기·직접 만드는 앱 목록·사진 올리기). api.ts 의 `call` 을 export 해서 씀(재시도·로그인 만료 같은 규칙 하나). 한 줄 422(못 알아들음)는 오류가 아니라 결과라 fetch 를 바로 읽음 · api.ts 에 기록 줄을 더하지 않아 다른 화면 단위와 덜 겹친다.
- 칸 모양 · `records/model.ts` Col·Row·Value(모모 lib store/schema.ts 자리)를 레지스트리 FieldDef 에서 만듦. markdown→doc, bool→check, int→number(int 표시), ref→숨김, select 는 값(영어 코드)·화면 글 짝(Opt). Row 는 시트 행 번호 없이 DB 번호(글자) · kit·col-form·record-list 를 모모 그대로 두고 데이터만 바꾸려고.
- 앱 목록 · 레지스트리(GET /api/records/apps) 등록 순서 그대로 + 비밀 보관함(레지스트리 밖 — 끝에, 레지스트리에 vault 가 오면 하나만) + 직접 만드는 앱 `u-<번호>`(보관한 것 뺌). 할 일 없음. 레지스트리를 못 읽으면 FALLBACK_APPS(core 순서 그대로)와 오류 띠 · open-items U22 「등록 순서 = 화면 순서」.
- 앱 배치(순서·숨김) · 옮기지 않음 · 모모는 드라이브 `나날로그 앱 배치.json` + 나날로그 설정 화면(§2.1 안 옮김)이었다. 쓰다가 필요하면 kv 로.
- 앱 설명 글 · apps.ts APP_DESC(나날로그 설명에서 구글 시트·문서·복식 말을 뺌, 가계부 「지출·수입을 한 줄씩」 — U22 한 줄 = 지출·수입·이체).
- 직접 만드는 앱 아이콘 · 지금은 격자(grid) 하나, 색만 정의서 hue · 나날로그 아이콘 이름 → 웹 아이콘 표(모모 custom/icons.ts)는 U39 가 custom 화면과 함께 옮긴다.
- 첫 화면 · 날짜 한 줄 · 첫 문장(GET /api/records/gaps?date=<이 기기 오늘> — 「오늘 가계부·일기가 아직 비어 있어요.」, 없으면 「오늘 기록에 빈 곳이 없어요.」, 모르면 「오늘 무엇을 적을까요?」) · 한 줄 입력 · 앱 격자(띠 하나). 홈 틀 클래스는 heard-home.css(U43 이 떼어 둔 것)를 같이 씀 · 오늘 탭 home.css(U35a)를 기다리지 않게.
- 한 줄 입력 알림 · 제목은 만든 기록의 앱 이름을 「·」로 이은 「가계부·식사에 넣었어요」(같은 앱은 한 번), 그 아래 만든 기록 한 마디(서버 made[].text)마다 그 앱 화면 링크 + 「되돌리기」·닫기. 못 알아들으면(422) 서버 notice 만, 글은 입력칸에 그대로(넣었으면 비움). 상태는 화면 밖 LineStore(탭을 오가도 마지막 알림이 남음) · 서버 notice 전체는 길어서 제목 한 줄 + 줄 목록으로 나눔.
- 한 줄 via · 화면 입력은 "text" 만. 받아쓰기로 넣은 글도 text(입력칸에 받아쓴 뒤 보냄) · voice 는 들은 것(안경·폰 말)에서 온 줄에 남긴다(U29).
- #/records/:app 화면 자리 · 앱 화면이 있으면 APP_SCREENS(space.tsx — React.lazy, U37b~U39 가 한 줄씩 더함), 없고 표가 있는 레지스트리 앱이면 공통 목록 화면 GenericApp(목록·찾기·보기 판·새로 쓰기·고치기는 바뀐 칸만·밀어 지우기 6초 되돌리기), 표 없는 앱(영상 글)·보관함·직접 만드는 앱은 「준비 중」 · 앱 화면이 오기 전에도 모든 표 앱을 쓸 수 있게. 본문(markdown) 칸은 GenericApp 입력 판에 없다(문서 기록 화면 DocEntry 는 U37b 일기·메모가 씀).
- 본문 · DB 마크다운 ↔ 블록(records/doc-blocks.ts): 제목 #~###(그 밑은 ###), 목록 줄 「- 」, 사진 한 장 줄 `![](주소)`, 표·코드는 잠긴 블록(원문 그대로 다시 씀), 그 밖 줄은 글 문단(문단 안 줄바꿈 그대로). 번호 목록은 글 문단으로 둠. 문단 글이 「# 」·「- 」로 시작하면 다시 읽을 때 제목·목록이 된다(가설: 드묾 — 써 보며 확인).
- 문서 충돌 · 없앰 · 모모는 구글 문서 3-way 병합 + 고르기 창. OTTO 는 원본이 DB 한 곳이고 저장은 바뀐 칸만 PATCH 라 같은 칸을 두 기기에서 고치면 나중 것이 이김(1인용이라 충분 — 가설). updatedAt 으로 막기는 쓰다가 필요하면.
- 본문 사진 · 편집기 「사진 넣기」는 POST /api/photos(multipart)에 올리고 본문에 `![](/api/photos/<번호>/file)`. 사진을 기록에 붙이기(record_kind·record_id)는 하지 않음 · 새 기록은 아직 번호가 없고, 붙이기 규칙은 U39 사진 화면이 정한다(open-items U24 「기록 지울 때 사진 떼기」와 함께).
- 보기 화면 링크·사진 주소 · 링크는 https·http·같은 출처 /경로만, 사진은 /api/·https·blob: 만(javascript: 등은 링크·그림으로 안 만듦).
- 첨부 동영상·녹음 · 본문 줄이 `[이름.mov](/api/...)` 하나뿐이면 <video>·<audio>. 첫 장면 기억 poster.ts 는 옮겼지만(캐시 이름 otto-record-posters-v1) 붙이는 것은 U39 media 화면 · 모모 media.tsx·photo.tsx 는 U39 이름 목록이라 옮기지 않았다(본문 사진은 viewer.tsx Photo 가 <img> 로).
- 사진 칸(files)·드라이브 사진 고르기(PhotoPicker·DrivePhoto) · col-form 에서 뺌 · OTTO 기록 칸에 사진 칸이 없다(rec_photos 따로). U39 가 사진 붙이기 화면을 만든다.
- 「구글 시트에서 열기」·「구글 문서」 단추 · 뺌. SheetActions 는 새로고침 + 앱 화면이 더하는 줄(extra) · 기록 원본이 OTTO DB.
- 옆 목록 · App.tsx sideListOf(route) 가 기록 탭 안쪽(넓은 화면 SideNav·폰 목록 시트)에 RecordsList(기록 첫 화면 + 앱들)를 단다 · U17 이 비워 둔 칸. 작업실 목록은 U41·U42b 가 같은 함수에 한 줄 더하면 된다.
- 폰 머리 겹침 · 앱 화면에서 OTTO 틀 머리(‹ 기록)와 PageHead(‹ 앱 목록 · 앱 이름)가 둘 다 보인다 · 그대로 둠(PageHead 의 ‹ 는 문서 기록에서 「목록으로」 일도 한다). 써 보고 하나로 줄일지 정한다.
- 모모 초안(nanalog-view.tsx·nanalog.ts) · 옮기지 않음 · 나날로그 하루 정리 초안(/api/nanalog/drafts)은 OTTO 에 없다 — 전날 대화의 기록 후보는 후보함 kind=record(U27) → 한 줄 갈라 넣기(U28)로 바뀜. api.ts 의 nanalog 초안·나날로그 구글 연결 API 줄과 타입(NanalogDraft 등)을 걷었다(open-items U16 「OTTO 에서 빠지는 API 줄은 그 단위가 걷는다」). 카드 보내기 대상 SendTarget "nanalog"(g2 카드)는 그 화면 단위 몫이라 남김.
- 옮긴 시험 · 모모 space.test 의 주소·앱 목록·공통 부품(ColInput·cellText·matchRow·RecordView·Viewer·groupBlocks·editKey)·첫 화면은 OTTO 꼴로 다시 씀(records/space.test.tsx). 나날로그 구글 연결(연결 안내·옛 버전·범위 hasScopes)·모모 초안·앱 배치 시험은 기능이 없어 뺌. undoDelete.test → delete-queue.test(그대로), poster.test(캐시 이름만). color-theme 「기록 색 기본값」 시험을 records-space.css 로 되살림(U16 이 미룬 것).

### §2.1 에 더할 줄(합칠 때 docs/migration.md §2.1 로)
- `apps/web/src/nanalog-view.tsx`·`apps/web/src/nanalog.ts`(와 시험) — 나날로그 하루 정리 초안 화면. 후보함 kind=record(U27)·한 줄 갈라 넣기(U28)로 대체
- `apps/web/src/nanalog/lib/ui/undoDelete.ts` 는 lib 이지만 앱이 쓰는 순수 셈이라 `apps/web/src/records/delete-queue.ts` 로 옮겼다(momo-coverage 이름 바꿈 표에: `nanalog/` → `records/`, `nanalog/nanalog-space.css` → `records/records-space.css`, `nanalog/lib/ui/undoDelete.ts` → `records/delete-queue.ts`)

## U41(2026-12-08) — 작업실 2: 세션 화면 조립(목록·세션 보기·입력·시트)

- 옮긴 것 · 모모 cc-screen 의 screen·session-view·session-header·composer·transcript·live·live-band·use-live·use-session·cc-list·cc-home-model·approvals-pane·model-sheet·mode-sheet·effort-sheet·session-sheets·session-strip·broadcast·ended·update·side-resizer·open-timing·use-commands·slash·slash-list·toolbar·cc-start·terminal-tab·cc-screen.css, 웹 cc.ts·new-session.tsx 와 시험(screen·composer·chat-room·ask-card·pending-reply·redo·situation·workspace·slash·effort-sheet·model-sheet·mode-sheet·live·cc-home-model·open-timing·update·cc) · turn·turns·list-model·project-icon·ask-sheet·term-keys·terminal-screen 은 U40 이 이미 옮겨 다시 복사하지 않음. cc-screen 시험 파일 30개(모모 28개).
- 옮기지 않은 것 · 웹 session-detail.tsx·session-manage.tsx · 모모에서도 「한눈에」에서 연 세션만 쓰던 옛 상세 화면이고 OTTO 는 모든 세션을 작업실 세션 화면(CcScreen)으로 연다. 이름 바꾸기·종료는 session-sheets 가 맡는다. 시험도 없었다.
- (닫음, F1-6) 세션 주소 · #/workshop/session/<호스트>/<세션>(/docs/<경로>) 가 정식 주소(nav.ts sessionHash·docsHash·SESSION_HASH_PREFIX). 모모 꼴 #/sessions/… 는 parseHash 가 같은 자리로 옮겨 적는다(canonical) · 작업실 탭 안 주소로 맞추고, core push(apps/core/src/push/service.ts sessionUrl)·옛 북마크가 아직 #/sessions/ 를 내도 열리게. core push 주소는 바꾸지 않았다(옮겨 적기로 충분 — 바꾸려면 push 시험과 같이).
- 작업실 칸 주소 · #/workshop/sessions = 모모 #/cc(넓은 화면은 가장 오래 밀린 일의 세션을 바로 연다 — cc-start, 폰은 세션 목록 화면 전체), #/workshop/approvals 승인함(?card=<id>), #/workshop/usage, #/workshop/drafts(/<id>), #/workshop/aside(…) 맡긴 일. 모모 #/cc → #/workshop/sessions, #/cc/approvals → #/workshop/approvals 로 옮겨 적음(U17 은 둘 다 프로젝트 목록으로 보냈음).
- 작업실 첫 화면 #/workshop/projects · U42b(프로젝트 목록)가 오기 전까지 세션 목록(cc-list)을 화면 전체로 보인다 · 작업실 탭을 다시 누르면 오는 자리라 cc-start 처럼 세션으로 바로 넘기지 않게(넘기면 「한 번 더 누르면 목록」 규칙이 깨짐). U42b 가 이 칸을 프로젝트 목록으로 바꾼다(workshop.tsx WorkshopScreen 의 projects 갈래).
- 조립 자리 · 작업실 화면은 workshop.tsx(workshopPane·WorkshopScreen·WorkshopList·workshopSideList·workshopBare), App 은 자료(세션·호스트·터미널·기다리는 승인)·새 세션 창·터미널 창(ShellDock)·이벤트만 든다. Frame 에 bare(앱 머리줄 빼기)를 더했다 — 세션 화면은 늘, 넓은 화면 코드 칸은 세션 머리가 맨 위(모모 12-01).
- 옆 칸 탭 · 정보·터미널·문서·메모·아티팩트·사용량·opencode(panel-tabs.ts). 「파일」 탭 이름을 「문서」로(주소 …/docs 그대로), 「사용량」(session-usage-tab.tsx — 컨텍스트·이 세션·이 프로젝트·전체 이번 주기 토큰, GET /api/cc/tokens?range=cycle, 사용량 화면 링크)과 「opencode」(oc-tab.tsx — 상태·모델·쓴 돈·옮긴 것·켜기/끄기, 세션 화면이 읽어 둔 useOpencode 상태를 받음)를 새로 더함 · U41 받아들임 「옆 칸에 문서·메모·아티팩트·사용량·opencode 탭」. 모모에는 사용량·opencode 탭이 없었다(opencode 는 ⋯ 메뉴 줄과 대화 탭 띠). 폰은 위 탭 줄이 8칸이라 가로로 밀린다(Tabs 가로 스크롤) — 좁다고 느끼면 사용량·opencode 를 정보 탭 카드로 내리는 것이 다음 후보.
- 왼쪽 목록 · cc-list 그대로(맨 위 「진행 중」 강조 묶음 + 프로젝트별 묶음, 모모 NOTES 23행), 아래 작은 링크에 「맡긴 일」(#/workshop/aside)을 더함. 맡긴 일 화면에서는 옆 목록이 TaskList(U34 가 남긴 연결).
- 승인 한 줄 · 모모 glance.ts 의 actParts·approvalCardHash·trustRow 를 cc-screen/approval-parts.ts 로 뗌(cc-home-model 이 import) · glance 는 U35a 가 다시 짠다. U35a 는 이 파일을 import 할 것(다시 두지 않게).
- composer · sendBlock·sentPreview 는 send-rules.ts 에서 import 해 다시 내보낸다(U40 약속).
- CSS · cc-screen.css 에서 chat-parts.css 와 글자 그대로 같은 규칙 59개를 뺐다(U18 약속, 말풍선은 chat-parts.css 한 곳). 같은 선택자인데 값이 다른 .ccs-ask(옛 파란 왼쪽 띠 판)는 원래 뒤 규칙(chat-parts 판)이 모두 덮던 것이라 지웠다 — 두 파일의 읽는 차례가 바뀌어도 모양이 같게. 세션 목록 점(.hr__dot·--warn·--spin·--bad)은 모모 home.css 것을 cc-screen.css 에 한 번 더(오늘 화면 U35a 와 따로).
- 화면 안 토스트 · App 이벤트 cc.session_updated·approval.created 에 live-toasts 를 붙였다(U18 이 U41 로 넘긴 것). 주소는 작업실(세션 #/workshop/session/…, 신뢰 질문·호스트 모르는 cc 카드 #/workshop/approvals, 대화 카드 없는 OTTO 승인은 #/today).
- 이벤트 · cc.notes_updated·cc.opencode_updated(보는 세션만)·cc.shells_changed·drafts.updated·tasks.updated·tasks.script_updated·tasks.master 를 App 이 받아 작업실 화면을 다시 읽게 함.
- 시험 자료 · 모모 시험의 사업장·제품 이름처럼 보이는 워크스페이스(학원·봇 이름 등)를 atelier·math-room·app-w·app-w-bot 으로, 홈 폴더 /Users/<실제 이름> 을 /Users/name 으로 바꿈(정렬 순서가 같게 앞 글자를 맞춤). 코드 주석의 사용자 이름은 날짜·말만 남기고 뺌.
- 되살린 시험 · U40 이 미룬 docs.test 「넓은 화면 파일 탭」·opencode.test 「켜기 전」·panel.test 「여러 세션에 같은 지시」·「승인함 자동 판단」·「폰 펼친 질문 카드」, U17 이 미룬 path-links ReplyBlock·ToolRow 마크업, U18 이 미룬 trust-card 토스트·actParts·trustRow·focusCardOf, U17 이 미룬 side-nav 「코드 목록」(workshop.test.tsx 로). leaves.test 목록에서 docs.test·opencode.test 를 뺌(U41 부품을 import 하는 조각이 돌아와서).

## U42a(2026-12-08) — 「프로젝트에 시키기」 core 라우터·OTTO 한 줄

- 자리 · 새 모듈 modules/dispatch.ts(맨 뒤 — projects·cc·aside 서비스를 잇기만), 순수 부분은 projects/dispatch-rules.ts(낱말·'#이름' 가르기·비슷한 이름)·projects/dispatch.ts(DispatchService, 포트 주입)·projects/oneline.ts(OneLineService) · 모델·relay·Aside 를 시험에서 가짜로 바꿀 수 있게.
- API · POST /api/projects/:id/dispatch {text, dryRun?, choice?, account?}(id 는 id·이름·저장소 폴더 이름·워크스페이스 이름 — 하나로 정해질 때만), 입력칸 글 그대로 받는 POST /api/dispatch {text:"#이름 …"}, GET /api/projects/:id/oneline {summary|oneLine, from doc|otto|null} · U42b 화면이 이름 → id 를 따로 찾지 않아도 되게 /api/dispatch 를 더 둠.
- 결과 꼴 · {project, text('#이름' 뗀 글), confident, score 0~1, via rule|model|fallback, reason, options[](확신이면 하나, 아니면 둘), route(cc/route.ts 결과 — 세션 후보 더 보이기용), dryRun, sent} · 화면(U42b)이 「확신이면 5초 셈 뒤 options[0]」, 아니면 options 를 단추로.
- 확신 기준 · score ≥ 0.75. 규칙: 코드 낱말만(저장소·세션 있음) 0.8 + 낱말 하나마다 0.05(상한 0.95), 웹 낱말만 같은 셈, 둘 다면 0.5~0.7(확신 없음), 코드 낱말인데 저장소·세션이 없으면 0.5. 낱말이 하나도 없을 때만 light 모델(DispatchModel — cc 상황 줄과 같은 CcSummarizer.askRoute("dispatch"), 10초 상한), 모델이 없거나 실패하면 fallback(확신 없음·후보 둘) · open-items 「O-19 문장을 그대로 규칙으로」, 흔한 글은 모델 없이.
- 낱말 목록 · dispatch-rules.ts CODE_WORDS·WEB_WORDS(줄기만 — 「고쳐·고치·고친」) · 가설: 「시험」은 학교 시험(웹 접수)과 겹칠 수 있다 — 쓰며 고친다. 영어 낱말(test·git·api)은 다른 낱말 안에 들어 있어도 잡힌다(latest·digital) — 한국어 입력이 주라 그대로 둠.
- 세션 쪽 자리 · 세션을 고를 만하면(저장소나 세션이 있음) 기존 ProjectRouter(모모 「프로젝트에 시키기」 haiku 세션 고르기)를 그대로 부른다. 라우터가 확신으로 고르면 그 세션, 보낼 세션이 없으면 새 세션(라우터 newSession — 없으면 붙은 첫 저장소 폴더)을 확신으로, 라우터가 애매하면 후보 둘 = 첫 후보 세션·새 세션 · 「세션(새로 또는 그 프로젝트 세션)」.
- 보내기 · 사용자가 입력칸에서 직접(API — actor me): 확신이면 choice 없이 보내고, 확신이 없으면 409 needs_choice + plan(choice {target:"aside"}·{target:"session", newSession:true}·{target:"session", host, sessionId} 로 다시). 세션은 cc.sendPrompt·startSession(actor me — cc 감사 로그 cc.prompt.sent·cc.session.started) + project.dispatch 감사 로그, 끝남·막힘 보고를 위해 cc.managed(why direct — send-to-session 과 같음). Aside 는 aside.start(text, account, {projectId}). 고른 세션은 그 프로젝트의 세션 안에서만(bad_choice).
- 비서가 시킬 때 · 서비스에 actor agent(+threadId)를 두어 세션 보내기·새 세션은 승인 카드(cc.proposePrompt·proposeStartSession)로만, Aside 는 하지 않음(agent_aside 409) · 이번 단위는 비서 도구를 등록하지 않았다(도구 설명이 바뀌면 시스템 글이 바뀜 — U34 마스터와 같은 판단). 붙일 때는 이 서비스를 actor agent 로.
- dryRun · 고르기만(라우터·모델은 부름 — 고르는 데 필요), cc 보내기·새 세션·카드·aside.start 는 안 부름, 감사 로그 project.dispatch.plan(글 길이·점수·후보 키만).
- 없는 이름 · 404 {error:"not_found", similar:[{id,name,archived}]} 3개까지 — 같음·앞붙음·들어 있음·편집 거리(길이/3, 적어도 1), 이름과 저장소 폴더 이름·워크스페이스 이름을 같이 보고, 보관 안 한 것 먼저(보관한 것도 나옴 — ⌘K 찾기와 맞춤).
- OTTO 한 줄 · 요약(CURRENT.md 「## 요약」 — projects.room 이 읽음)이 있으면 그것(from doc), 없을 때만 light 모델(CcSummarizer.askRoute("oneline"))에 이름·저장소·최근 지시 5개·맡긴 일 제목 5개를 주고 80자 한 줄. 캐시 kv `projects.oneline.<id>` {line, fp, at}: 재료 지문(fp)이 같으면 하루까지, 재료가 바뀌어도 1시간 안은 지난 줄, 동시 요청 한 번, 실패는 캐시 안 함 · 방을 열 때마다 모델을 부르지 않게(완료 기준 「두 번째 요청은 모델 안 부름」). 마이그레이션 없음.
- 모델 셈 · askRoute 는 kind "route" 로 하루 수를 센다(dispatch·oneline 도 같이 셈) · 새 kind 를 더하려면 cc/summary.ts 를 고쳐야 해 이번엔 그대로.

## U45(2026-12-08) — MCP 서버(모모 mcp/ 복사 + 읽기 도구)
- MCP 도구 · 모모 도구 6개(live_status·live_transcript·live_wait·live_notes·conversations_list·conversation_get) 그대로 + todo_list·records_read 읽기 도구 둘, 쓰기 도구 없음 · open-items 「MCP 도구」 기본값대로.
- 새 토큰 앞머리 otto_mcp_ (모모 토큰 momo_mcp_ 는 앞머리를 검사하지 않고 해시만 비교 — 이어받은 토큰 그대로 유효). serverInfo.name otto-live, 안내 주소는 cfg.publicMachineUrl + /mcp.
- records_read 는 레지스트리에 있는 앱만(비밀 보관함 vault 는 레지스트리 앱이 아니라 제외), 한 번에 최대 200줄. todo_list 는 오늘·열린 것·끝낸 것.
- 감사 mcp.call 에는 도구·토큰 이름·개수만(할 일·기록 내용 없음 — 시험으로 확인).

## U48(2026-12-08) — Google 할 일·나날로그 할 일 가져오기
- 위치 · `scripts/cutover/import-tasks.mjs`(CLI·main(argv, deps)) + `tasks/`(run·source·fake). 기본 --dry-run(U47 openTarget — VACUUM INTO 사본), --apply, --include-done, --only google,nanalog, --db.
- 중복 · TodoStore.create 의 (source, source_ref) — 이미 있는 줄은 새로 만들지도 고치지도 않는다(OTTO 에서 고친 제목·완료를 다시 돌려도 덮지 않음). source_ref 는 Google `<목록id>:<할일id>`, 나날로그는 시트 행 ID. 기본으로 한 번 돌린 뒤 --include-done 으로 다시 돌리면 끝난 것만 더해진다.
- 옮기는 칸 · 제목, 마감(Google due 의 날짜 부분 → due_date, 나날로그 마감일), 시각(나날로그만 → due_time), 메모. 목록 이름은 메모 앞머리 「[목록] 메모」, 나날로그 중요 표시는 「[목록 ★]」(전용 칸이 없어서). 반복·알림 시각은 두 출처에 없어 비움.
- 끝난 것 · 기본은 안 가져옴(나날로그 done 줄은 건너뜀 보고, Google 은 showCompleted=false). --include-done 이면 status done, done_at = Google completed / 나날로그 완료일 낮 12시(한국). 만든 줄에만 쓴다.
- 열쇠 · Google 할 일은 OTTO 본 연결(otto-google-oauth-*), 나날로그 시트는 나날로그 전용(otto-nanalog-oauth-*, U47 realDeps 재사용). 나날로그 할 일 파일이 안 보이면 실패가 아니라 주의로 알림(할 일 파일이 원래 없을 수 있어서 — U47 은 파일 0개면 실패).
- 못 읽는 줄 · ID 없는 나날로그 줄(다시 구별 불가)·제목 빈 줄은 건너뜀 + 까닭 보고. 날짜·시각을 못 읽으면 그 칸만 비우고 주의.
- 나날로그 할 일 시트 모양 · 모모 nanalog/lib/todo/spec.ts 를 nanalog-read/todo/spec.ts 로 복사(import 끝 .ts 만 바꿈, 손으로 고치지 않음).
- 에이전트는 --apply 를 실제 Google 로 돌리지 않았다(시험은 가짜 fetch 만, 실제 호출 0). 실제 실행은 사용자 — docs/cutover.md 에 이 스크립트를 넣을 것(그 문서는 다른 단위 몫).
- Google tasks 쓰기 행동을 뺄지(U21 넘김) · 가져온 뒤 사용자가 정한다. 이번엔 그대로.

## U31(2026-12-08) — 리듬 1: 아침 브리핑·저녁 정리

- 자리 · 코드는 `apps/core/src/rhythm/briefing.ts`(재료·규칙 글·코치 프롬프트·답 가르기·저장·제안 누르기)·`rhythm/coach-writer.ts`(코치 턴)·`modules/briefings.ts`(rhythm 뒤에 등록)·`api/briefings.ts` · 모모 momo/briefing.ts 의 시각·하루 한 번·밤 판단은 U30 스케줄러가 이미 맡아서 재료와 글만 다시 짰다.
- 표 · v35 `briefings`(kind morning·evening, date, body_md, suggestions_json, material_json, by model·rules, final, created_at, updated_at), (kind, date) 한 줄 · 계획 표(§3)의 칸에 material_json·by·final·updated_at 을 더함 — 띠 화면(U35a)이 닿은/안 닿은 일·후보·빈 곳을 재료에서 그대로 읽고, 미리 보기와 확정본을 가르려고. 병렬 단위가 v35 를 쓰면 합칠 때 번호를 다시 줄 세운다(NOTES 함정).
- 확정·미리 보기 · 정한 시각(스케줄러 fire)은 `compose` — 코치 턴으로 쓰고 final=1. 띠(/api/today/strip·GET /api/briefings/today)는 `draft`/`preview` — 확정본이 있으면 그것, 없으면 규칙 글(모델 없음)을 final=0 으로 저장하고 2분(PREVIEW_TTL_MS)마다 다시 만든다 · 띠를 열 때마다 모델·캘린더를 부르지 않게, 그리고 미리 보기 제안도 번호(id)가 있어야 누를 수 있어서.
- 미리 보기는 확정본을 덮지 않는다 · save 는 final=0 인데 있던 줄이 final=1 이면 쓰지 않고 그 줄을 돌려주고, UPSERT 에도 `WHERE briefings.final = 0 OR excluded.final = 1`. 같은 (kind, date) 가 확정 중(composing)이면 preview 는 있던 줄을 그대로 돌려준다(재료를 모으고 나서도 한 번 더 봄) · 캘린더를 기다리는 사이 compose 가 확정하면 늦은 미리 보기가 코치 글을 규칙 글로 덮던 것(advisor 재현).
- 「바로 한 번」 뒤 정한 시각 · 그날 코치 글 확정본(final=1, by=model)이 이미 있으면 스케줄러 compose 는 다시 쓰지 않고 그것으로 알림만 낸다 · 대화에 브리핑 보고가 둘 생기지 않게. 규칙 글 확정본(모델 실패)이면 정한 시각에 다시 써 본다. 「바로 한 번」 자체(request)는 언제나 다시 쓴다.
- DraftProvider 에 `compose?` 를 더함(U30 notify/drafts.ts·scheduler.ts 한 줄) · 스케줄러만 모델을 부르고 띠는 draft 만 부르게.
- 글쓴이 · agent 서비스와 열쇠(CLAUDE_CODE_OAUTH_TOKEN)가 있으면 소식 줄 대화에 코치 턴(kind briefing — 턴 머리 <coach>)을 연다. 저녁 정리도 코치 자리 「브리핑」으로 연다(COACH_SEATS 에 정리 자리가 없음 — 새 자리를 만들면 시스템 지시·교대 해시가 바뀐다). 답은 대화에 보고로 남는다(meta.briefing·coach).
- 두 번 울림 막기 · 코치 턴의 otto.report 는 push:false(runtime SendOptions.push 새 칸) — 엔진이 그 보고로 알림을 만들지 않고, 푸시는 리듬 스케줄러의 rhythm:<종류>:<날짜> 한 번만. 「바로 한 번」(POST /api/otto/briefing)은 앱 안에서 누른 것이라 푸시 없음.
- 모델 실패 · 코치 턴이 실패하면(401 등 — runtime 이 저장·보고 안 하고 감사 로그 otto.briefing.failed) 규칙 글로 확정하고 리듬 알림 하나는 낸다 · 모모는 그날 아무것도 안 냈다. OTTO 는 오늘 띠·저녁 정리가 할 일 화면의 바탕이라 비우지 않는다. 그날 다시 안 부르는 것(rhythm.fired kv)은 같다.
- 사용자가 말하는 중 · 코치 턴은 소식 줄이 바쁘면 2분까지 기다리고, 넘으면 규칙 글 · 모모는 다음 차례로 미뤘지만 OTTO 스케줄러는 fired 를 먼저 적으므로 기다리는 편이 맞다.
- 제안 형식 · 모델 답 끝 `## 제안` 아래 `- 할 일 [g1]`(g1 = 재료의 주 목표 표). 3개까지 자르고 같은 제목은 하나. 제안 칸이 없으면 제안 0개. 규칙 제안: 덜 찬 주 목표마다 「<목표> — 오늘 한 번」(셀 수 있는 이상 목표)·「<목표>」(체크), 오늘 그 목표에 묶인 열린 할 일이 있으면 뺌.
- 제안 열쇠 · 제안마다 key = 「s + 제목 sha1 앞 8자」(suggestions_json 에 저장, 열쇠 없이 저장된 줄은 읽을 때 제목에서 채움) · 다시 쓰면 누른 제안이 앞으로 옮겨져 번호가 밀린다 — 번호로 source_ref 를 쓰면 다른 제안이 (source, source_ref) 중복 막기에 걸려 영영 안 들어갔다(advisor 재현). 제목 해시라 같은 제목은 다시 써도 같은 열쇠(save·parse 가 같은 제목을 하나로 둠).
- 제안 누르기 · POST /api/briefings/:id/suggestions/:key/accept(열쇠만 — 번호는 404) → 할 일(source briefing, source_ref briefing:<id>:<key>, 마감 = 그 브리핑 날짜, 목표 묶음 그대로 — 목표가 지워졌으면 안 묶고). 두 번 눌러도 하나(TodoStore (source, source_ref)). 다시 써도 누른 제안은 앞에 남는다 · 화면(U35a)은 제안의 key 로 누른다.
- 바로 한 번 차례 · BriefingPort.request() 는 정리 시각 전이면 아침, 뒤면 저녁을 다시 쓴다.
- 저녁 정리 나눔 · 「오늘 한 일」 = 그날(한국 날짜) done 이 된 할 일. 목표에 묶였으면 reached, 아니면 notReached(O-09). 버린 할 일은 넣지 않음 · 버림은 한 일이 아니라서.
- 돌아보기 자리 · 일요일이면 review.week, 말일이면 review.month, 둘 중 하나면 slot. draft 칸은 null(U32 가 채움). 규칙 글에 「이번 주(달) 돌아보기 자리가 열려요.」 한 줄, 일요일이면서 말일이면 「이번 주·이번 달 …」.
- 빈 기록 규칙 글 · 「아직 빈 기록: 일기·가계부.」 — 조사(이/가)를 붙이지 않는 꼴 · 라벨 받침에 따라 「일기이」처럼 틀려서.
- 후보 일괄 · POST /api/candidates/bulk {ids(1~100), action accept|drop} — 하나씩(한 트랜잭션으로 묶지 않음: 기록 후보 sink 가 BEGIN), 실패한 줄만 ok:false(conflict 등), 나머지는 함. 결과 {results, pending}.
- 일정 재료 · Google 기본 캘린더 그날 0~24시(한국) 20개까지. 연결이 없거나 실패하면 events null + 「일정을 못 읽었어요.」 · 일정 전 준비(pre_event)는 U32.
- 내 차례 · projects.myTurnByProject()(문서 안 읽음 — 빠르게) + cc 세션 이름. 진행 한 줄(doing)은 넣지 않았다 · 문서 읽기가 relay 를 부르므로. 써 보고 필요하면.
- 시계 · todos·plan·candidates 모듈에 ctx.now 를 넘긴다(전에는 Date.now) · 시험이 core 시계를 고정해도 「오늘 끝낸 일」·주 목표 기간이 같은 날을 보게. 운영은 같은 Date.now.
- 보내는 곳 · BRIEFING_CHANNELS = push·strip. 안경(g2)·목소리 길 없음(시험이 브리핑 코드에서 g2 import 0 을 본다).
- 옮긴 시험 · 모모 failed-turn.test 「자동 브리핑 401」 → otto/failed-turn.test.ts 「Briefing 과 함께」(위 실패 규칙에 맞게 바꿈). 모모 momo-tab.test 에는 briefing 의존분이 없었다(grep briefing 0) — /api/otto/briefing 켜짐은 modules/agent.test(가짜 포트)와 modules/briefings.test(실제 모듈)가 본다. 모모 briefing.test(parseBriefingAt·briefingDue·gatherBriefing)는 옮기지 않음 — 시각 판단은 U30 스케줄러 시험, 재료는 modules/briefings.test 가 대신.
- 해요체 · 규칙 글은 해요체. 모델 글은 시스템 지시 HAEYO_RULE 을 따른다.

## U29(2026-12-08) — 「오토야」 명령 바로 실행·되돌리기
- 마이그레이션 · v36 command_runs(합칠 때 U31 briefings 가 v35 라 v36 으로 다시 줄 세움)(migration.md §5 칸 + wake·kind(read·write)·summary·notice·decided_by·approval_id·thread_id) + notifications.actions_json(푸시 동작 단추) · 병렬 단위가 같은 번호를 쓰면 합칠 때 다시 줄 세움(NOTES 함정 줄).
- 결정자 wake 를 적는 곳 · approvals 표의 decided_by CHECK 는 바꾸지 않았다(표를 다시 만들어야 함). 「오토야」 바로 실행은 승인 줄을 만들지 않고 command_runs.decided_by='wake' + 감사 로그 actor wake·detail.decided_by='wake'(command.executed) · 승인 카드가 아닌 일을 승인 표에 섞지 않으려고. 카드로 간 것은 approvals 표 그대로(decided_by me/policy).
- 행동 선언 · reversible·undo·notice 칸을 승인 서비스 register(approvals/service.ts Registered)와 Google 커넥터 WriteAction 에 더함. reversible 이 없으면 되돌릴 수 없는 행동으로 본다(gmail_send 는 reversible:false 로 적어 둠) · 새 쓰기 행동이 실수로 「오토야」 바로 실행되지 않게 기본을 안전 쪽으로.
- 되돌릴 수 있는 행동(이번 단위) · google.calendar_create_event(→ 일정 지우기, 결과 ref = 일정 ID), google.tasks_create_task(→ Google 할 일 지우기), todos.add(→ OTTO 할 일 지우기), records.line(→ U28 한 줄 되돌리기), projects.create(→ 보관 — 지우지 않음: 그 사이 세션·할 일이 붙을 수 있어서). 그 밖 쓰기(일정 바꾸기·지우기, Drive, cc 보내기 등)는 되돌리기 함수를 아직 안 만들어 「오토야」여도 확인 카드 · 범위의 다섯 가지만.
- (넓힘, G1-5) 되돌릴 수 있는 행동 · 다섯 → 열셋: 앞 다섯(calendar_create_event 참석자 없을 때·tasks_create_task·todos.add·records.line·projects.create)에 더해
  - todos.done → 다시 열기(끝내기 전이 버림이면 다시 버림). 이번 완료로 새로 생긴 반복 다음 것은 아직 열려 있으면 지운다(TodoStore.complete 가 madeNext 를 돌려줌). 이미 끝낸 할 일을 또 끝낸 것은 되돌릴 것이 없어 그대로(되돌리기 성공 글만).
  - todos.link → 바꾼 칸(goalId·projectId)의 앞 값으로 다시 묶음(앞이 없었으면 뗌). 앞 값은 실행 결과 ref(JSON)에.
  - candidates.accept → 만든 할 일 지우기(이미 없으면 그대로) 또는 넣은 기록 줄 되돌리기(U28 LineService.undo — 이미 손으로 되돌린 줄이면 그대로), 후보는 pending(todo_id·record_line_id·decided_at 비움). 넣을 때 정한 project_id 는 그대로 둠(다시 넣으면 같은 프로젝트). 기록 후보는 record-lines 모듈이 줄 되돌리기를 달았을 때만 되돌릴 수 있음(setRecordSink 둘째 인자 — 없으면 카드).
  - candidates.drop → pending.
  - google.calendar_update_event → 바꾼 칸의 앞 값으로 다시 PATCH(sendUpdates none). 앞 값은 prepare 가 이미 읽은 일정에서 payload.before 로(없던 글 칸은 "" — 지움, 시간은 종일·시각 중 안 쓰는 쪽 null). 참석자 있으면(notify) false 유지 — 변경 알림 메일. before 없는 옛 payload 도 false.
  - google.tasks_update_task → 앞 제목·메모·마감(없던 마감 null)으로 PATCH. google.tasks_complete_task → needsAction·completed null(완료 전이 needsAction 일 때만 — payload.wasStatus). 범위 글의 「적어도」 목록 밖이지만 Google 할 일 만들기와 같은 무게이고 함수가 쉬워서 함께.
  - claude_code.rename_session → 앞 이름으로 다시 /rename(payload.prevName = 세션의 /rename 이름). 앞 이름이 없던(제목만 있던) 세션은 이름을 비울 수 없어 false → 카드.
- (넓힘, G1-5) 묻는 것으로 남긴 것과 까닭
  - gmail_send·gmail_send_draft: 보낸 메일은 거둘 수 없다.
  - gmail_create_draft: 지우기 API 를 안 만들었고 바깥에 나가지 않아 급하지 않음 — 다음에 넣을 후보(drafts.delete).
  - calendar_create_event·calendar_update_event 참석자 있음: 초대·변경 메일이 나간다.
  - calendar_delete_event·tasks_delete_task: 지운 것을 같은 ID 로 되살릴 수 없다(새로 만들면 ID·반복·참석자 답이 달라짐).
  - drive_share_file·drive_unshare: 공유 알림 메일·상대가 이미 본 것은 거둘 수 없다. 공유 빼기는 다시 넣으면 알림이 또 감.
  - drive_create_file·drive_update_file·docs_create·docs_add_tab·docs_write_tab·docs_rename_tab·docs_delete_tab·sheets_update_range·sheets_append_rows: Drive·Docs·Sheets 는 alwaysAsk(사용자의 모든 파일에 닿음 — 앞 결정 그대로). 덮어쓰기는 앞 내용을 다 보관해야 하고(크기) Sheets 붙이기는 그 사이 다른 줄이 붙을 수 있다.
  - claude_code.send_prompt·start_session: 세션이 받은 글로 이미 일을 시작한다.
  - otto.account_switch: 떠 있는 세션이 다음 질문부터 따라가 「앞 계정으로」가 같은 상태가 아니다(alwaysAsk).
  - 숨은 행동(claude_code.permission·trust·decide·cc.opencode_permission)은 「오토야」 길에 오지 않는다(propose 거절).
- (넓힘, G1-5) 되돌리기 actor · 할 일·후보 저장소 쪽 되돌리기 감사 로그는 actor wake(todos.reopened·candidates.reopened — 앞 todos.add 되돌리기와 같게). 말 명령 쪽 감사 command.undone 은 부른 쪽(말 「취소」 wake, 알림 단추·API me) 그대로.
- records.line·projects.create 승인 행동 · 둘 다 원래 direct 도구(record_line·project_create — 카드 없음)였다. 말 명령이 같은 판단(바로 실행·카드·되돌리기)을 쓰도록 commands 모듈이 승인 서비스에 write 행동으로 등록함(설정 화면 목록에도 보임) · wake 없는 감지 「쓰기」는 카드(모모 그대로)라 카드로 실행할 실행 함수가 필요.
- 말 → 할 일 · 규칙 파서(command/parse.ts) 먼저, 못 읽으면 OTTO 대화 「오토야」 턴(에이전트 — 그 턴의 쓰기 도구는 ToolCtx.wake → CommandService.wakeWrite 로 바로 실행·되돌릴 수 없으면 카드) · 흔한 말(일정·할 일·기록·프로젝트·취소)은 모델 없이 빠르고, 나머지도 같은 판단을 받게.
- 규칙 기본값 · 오전·오후 없는 1~7시는 오후(「3시 치과」=15:00), 날짜 없이 시각만이면 오늘, 지난 달·날은 내년, 요일은 다가오는 그날(오늘 포함), 「다음 주」는 월요일 시작 주. 시각이 있거나 「일정·약속·예약·미팅·회의」 낱말이면 일정, 「할 일」 낱말이면 할 일(OTTO 할 일 — Google Tasks 아님, O-07), 시각 없는 「넣어」는 할 일, 숫자 꼴(parseLineByRules 가 읽음)은 기록 · 써 보며 고친다.
- 결과 알림 글 · 일정 「내일 15:00 치과 넣었어요」, 할 일 「내일 할 일 「장보기」 넣었어요」, 기록 = U28 notice(「…에 넣었어요」), 프로젝트 「프로젝트 「이사 준비」 만들었어요」, 에이전트 길은 「<카드 제목> — 했어요」. 되돌리면 「되돌렸어요 — …」 알림(kind command, 되돌리기 단추 없음).
- 알림 동작 단추 · 푸시 payload actions [{action:"undo", title:"되돌리기", post:"/api/commands/<id>/undo"}] — notifications.actions_json 에도 남김. 서비스 워커 notificationclick 처리는 U44 · 받는 쪽 한 단위에 모음(open-items 「O-14 받는 쪽」).
- 안경 HUD 한 줄 · 알림 엔진에 안경 입구(setGlass)를 두고 NotifyInput.glass 가 있으면 「바로 나간」 알림만 안경 서비스 notice(붙은 안경·폰마다 오토 힌트, key = command:<id>)로. commands 모듈이 g2 서비스가 있으면 잇는다 · 푸시와 같은 글 한 줄, 엔진 경유 하나로.
- 들은 것 연결 · g2 모듈: 「오토야」로 시작한 말 → 말 명령 서비스(done·undone 은 엔진이 HUD, 카드·읽기·실패·「되돌릴 것 없음」은 그 자리 힌트) → 못 읽으면 안경 대화 「오토야」 턴. 맨 「오토,」·뒤에 부른 말은 보통 안경 대화(쓰기 카드). 부름 없는 부탁은 가르기 뒤 말 명령 → 쓰기면 카드 한 줄 힌트, 읽기·못 읽음은 원래 답 찾기(answerer — 답이 더 다듬어짐) · 「읽기는 바로」는 그대로 지켜짐.
- via · 폰 마이크(WEB_MIC_ID) → phone, 그 밖 기기 → glass, 입력칸 → input. 기록 한 줄의 via 는 command(open-items U28 「줄 via」).
- 입력칸 · 대화 보내기(api/chat.ts)에서 글이 「오토야」로 시작하면 그 턴을 wake 로(규칙 파서를 거치지 않고 에이전트가 판단). POST /api/commands 는 규칙 먼저(못 읽으면 unknown — 화면이 대화로 보냄). 어느 쪽을 입력칸이 쓸지는 U44 · 화면 결과 줄이 U44 몫.
- 정책 auto_approve · 되돌릴 수 없는 행동의 확인 카드도 승인 서비스 propose 그대로(사용자가 policy.yaml 에 적은 auto_approve 는 존중 — 그때 command_runs status done·decided_by policy) · 사용자가 스스로 연 것을 말 명령이 다시 막지 않음.
- 읽기 기록 · 바로 읽은 것도 command_runs(kind read, reversible 0)와 감사 로그(command.read)에 남김. 「오토야 취소」 대상은 done·reversible=1 인 것 중 가장 최근 하나뿐.
- 되돌리기 겹침 · 먼저 status done → undone 으로 잡고(UPDATE … WHERE status='done') 되돌리기 함수를 부름, 실패하면 done 으로 되돌림 · 알림 단추와 말 「취소」가 동시에 와도 한 번만.
- 가설(확인 필요) · 에이전트 「오토야」 턴에서 direct 도구(record_line·project_create)를 부르면 말 명령 서비스를 거치지 않아 command_runs 에 안 남고 「오토야 취소」 대상이 아니다(U28 record_line_undo 는 있음). 규칙 파서가 대부분을 먼저 받으므로 당장 문제는 작다고 봄 — 써 보며 direct 도구도 wake 길로 옮길지 정함.
- 할 일 출처 · 말 명령으로 만든 할 일은 source command·actor wake(payload.via="command" 를 실행 함수가 떼어 냄 — 저장 칸 아님).
- (고침, advisor) payload 로 정하는 되돌리기 · Registered·WriteAction 의 reversible 을 boolean | (payload) => boolean 으로. 판단은 approvals/service.ts reversibleFor 한 곳(함수가 던지면 되돌릴 수 없음). google.calendar_create_event 는 body.attendees 가 있으면 false — 참석자가 있으면 insertEvent 가 sendUpdates=all 로 초대 메일을 보내 「바깥 메시지 보내기」(23행)와 같음 → 「오토야」여도 확인 카드, command_runs asked·reversible 0. 카드로 실행된 참석자 일정을 나중에 지울 때는 취소 알림이 가게(deleteEvent notify=참석자 있음) · O-14 「되돌릴 수 없는 일만 실행 전에 묻는다」.
- (고침, advisor) 규칙 파서의 반대말 · 「…지워·삭제·취소(해)·바꿔·변경·고쳐·수정·미뤄·당겨·옮겨·빼·없애·제거」로 끝나면 null(에이전트로) — 숫자 꼴이 있어도 기록이 아님(「어제 5km 뛴 거 지워」가 새 기록으로 들어가던 것). 맨 「취소」·「되돌려」(UNDO)는 먼저 걸러지므로 그대로. 이름 없는 「프로젝트 만들어」도 null(할 일 「프로젝트」로 읽지 않음 — 이름은 에이전트가 물음).
- (고침, advisor) 부름 없는 감지 부탁 · g2 heardCommand 가 CommandService.heard 를 부름: 규칙으로 읽은 쓰기(일정·할 일·기록·프로젝트)만 handle, 읽기·못 읽음은 handle 을 부르지 않고 null(답 찾기만 Google 을 한 번 읽음 — command_runs·감사 로그에 화면에 안 쓰인 읽기 줄이 안 남음). 정책 auto_approve 로 실행된 것(done)은 그 결과 한 줄을 돌려줘 답 찾기가 또 돌지 않음.
- (고침, advisor) 안경 실패 한 줄 · CommandOutcome.told — 엔진이 결과 알림(안경 한 줄 포함)을 이미 보낸 것(바로 실행 done·failed, 되돌리기 undone). g2 toOtto 는 told 가 아닐 때만 그 자리 힌트 → 바로 실행 실패가 안경에 두 번 뜨지 않음. 확인 카드 만들기 실패(ApprovalError)·읽기 실패는 엔진을 안 거치므로 그대로 힌트.
- (닫음, F1-5) 카드로 간 명령의 결과 되비치기 · 확인 카드로 간 명령(asked)은 카드를 승인·거절해도 command_runs 가 asked 로 남는다 — 승인해서 실행된 되돌릴 수 있는 쓰기(wake 없는 「내일 15:00 치과 넣어」 등)는 「오토야 취소」·되돌리기 대상이 아님. 정한 것(추천): U44 화면(명령 결과 줄) 전에 commands 모듈이 버스 approval 결정 이벤트(approval_id 로 찾음)를 받아 승인·실행 성공 → done(decided_by me, result = execResult, reversible 은 그대로), 실행 실패 → failed, 거절·만료 → 새 상태 denied 를 두지 않고 failed + notice 「거절했어요」로 옮긴다. 그때 되돌리기 대상이 되는 것은 reversible 1 인 것뿐(참석자 일정은 0 이라 대상 아님). 이번 고침에서는 하지 않음 — 범위 밖 상태 전이를 시험 없이 넣지 않으려고.
- (닫음, F1-5) 「오토야 취소」 시간 한도 · undoLast 는 시간 한도가 없어 며칠 전 명령도 한마디로 되돌린다. 지금은 「무엇을 되돌렸는지」 알림(「되돌렸어요 — 내일 15:00 치과」, 푸시 + 안경 한 줄)으로 충분하다고 봄 — 1인용이고 되돌리기 자체도 되돌릴 수 있는 일만이며, 결과가 늘 보인다. 추천 다음 값: 말 「취소」(undoLast)만 최근 30분 안의 done 으로 한정하고 그보다 오래된 것은 「되돌릴 명령이 없어요 — 들은 것 화면에서 골라 주세요」, 알림 단추·API(id 지정)는 한도 없음. 써 보며 잘못 되돌린 일이 생기면 넣는다.

## U37b(2026-12-08) — 기록 탭 2: 가계부·일기·캘린더·메모 화면

- 자리 · `apps/web/src/records/{ledger,diary,calendar,memo}/`(화면 + 셈 `*-model.ts` + css) · 공용 `app-flow.ts`(loadRows·saveForm·useAppRows·useAppDelete)·`preview.ts` · space.tsx APP_SCREENS 에 네 줄(React.lazy) · 시험 `records/screens.test.tsx`(test-fake-api 레지스트리에 앱 칸을 실제 core 모양으로 더함).
- 읽기·저장 · 앱 기록 전부를 GET /api/records/:app?limit=5000 한 번에 읽고 달·찾기·고르기는 화면에서 거름(1인용 기록 양에 충분 — 가설, 느려지면 from/to 로 달만). 저장은 saveForm 한 곳: 꼭 채울 칸 검사 → 새 기록 POST(빈 칸 뺌), 있던 기록은 바뀐 칸만 PATCH(바뀐 게 없으면 안 보냄). 일기·메모 본문은 DocEntry(doc-save.ts)가 마크다운 `bodyMd` 로.
- 가계부 단순화 · 모모는 복식 시트(거래·계정·잔액 수식·자산/부채 화면·계정 닫기)였다. OTTO 가계부는 한 줄 = 지출·수입·이체(U22)라 계정·잔액·자산 화면·그래프(assets-view·line-chart)는 옮기지 않음. 화면은 달 넘기기 · 지출/수입/차이 · 범주별 지출 막대 · 날짜별 거래 목록. 이체는 합에 넣지 않는다. 처음 열 달은 이번 달에 거래가 있으면 이번 달, 없으면 마지막 거래 달. 자산·잔액이 필요해지면 U22 에 계정 표를 먼저 더해야 한다(추천: 쓰다가 필요하면). → 자산·잔액·그래프는 G1-3 이 되살림(거래에서 계정 잔액을 셈 — 아래 G1-3).
- 일기 단순화 · 달력(사이드)·기간 칩(오늘·이번 주 …)·직접 기간·드라이브 전문 검색·무한 스크롤을 뺌. 대신 찾기(제목·장소·사람·태그·날짜·본문 — 낱말 모두 맞아야, `#태그` 는 태그 칸만)·달 칩(편수, 최근 12달)·자주 쓴 태그·「더 보기」 20편씩. 본문 찾기는 목록 응답의 마크다운을 바로 봄(원본이 DB). 카드에 본문 사진 자리는 없음(미리보기는 글 문단 4줄).
- 캘린더 · 일정 기록(rec_calendar) + 날짜 있는 다른 기록(일기·운동·식사·여행·완독·직접 만든 앱) + Google 캘린더 기본 캘린더 일정(읽기만)을 한 달력에, 종류 켜고 끄기(이 기기에만)는 G1-2 가 되살림(모모와 같음 — O-02). 반복(매주·매달·매년)은 시작일 뒤로 펼침(저장은 한 줄 — 예외·종료일 없음), 기간 일정(종료일)은 시작~종료 모든 날, 반복 기간 일정은 번마다 같은 길이. 새 일정 시작일 처음 값은 고른 날. 할 일 마감은 얹지 않음(아래 G1-2).
- 메모 · 색은 레지스트리 영어 코드(yellow·green·blue·purple·red·gray, 기본 = 빈 값) → `--memo-<코드>`, 모르는 색은 표면색. 라벨 = tags 칸. 찾기는 제목·라벨·본문. 고정 먼저·최신순(날짜 → 번호).
- 주소 · 일기·메모 `#/records/<앱>` 피드 · `/new` · `/e/<번호>`. 새로 저장하면 목록을 다시 읽고 그 번호 주소로 다시 열며 「저장했어요」. 없는 번호는 「찾을 수 없어요」 띠. 가계부·캘린더는 보기 판(시트)로 고침 — 주소 조각 없음.
- 작업 사본 · 일기·메모 저장 안 한 글은 localStorage `otto-record-<앱>-draft:<번호|new>`(DocEntry — 모모 `momo-nanalog-…` 와 다름, 옮기지 않음).
- CSS · 새로 씀(모모 ledger.css 381줄·diary.css 449줄·calendar.css 359줄을 가져오지 않음 — 줄어든 화면과 맞지 않고 tokens.test 직접 글자 크기 허용 수를 늘리지 않으려고). 토큰만(직접 색·글자 크기 없음). 메모 카드(nlmm-)·공통 부품(nlk-·nlr-)은 U37a records-space.css 그대로. tokens.test 허용 목록의 `records/ledger/ledger.css` 는 이제 직접 글자 크기 0곳(허용 수는 상한이라 그대로 둠).
- 옮긴 시험 · 모모 ledger-flow·diary-flow·calendar-flow·memo-flow(가짜 구글 대리)는 구글 시트 흐름이라 OTTO 흐름으로 다시 씀: 가계부 줄 고치기 = 바뀐 칸만 PATCH · 일기 저장 = 마크다운 본문 POST/PATCH · 캘린더·메모 목록·만들기. 화면 시험은 DOM 이 없어 몸 컴포넌트(LedgerBody·DiaryFeed·CalendarBody·MemoBoard)를 정적 그림으로 보고, 단추 일은 app-flow 함수를 바로 부름.
- 되돌아볼 것 · 화면 단추(저장·지우기)의 실제 누름은 시험 못 함(DOM 없음) — 써 보며 확인.

## U42b(2026-12-08) — 작업실 4: 프로젝트 목록·방·마지막 화면·시키기 화면

- 자리 · 웹 apps/web/src/projects/(projects-api.ts 데이터 층 · room-model.ts 띠·태그·목록 계산 · dispatch-model.ts 시키기 흐름 · projects-view.tsx 목록·방·만들기 · dispatch-sheet.tsx 시키기 시트 · projects.css) · api.ts(모모 계약 Project·projectRoute)는 그대로 두고 새 API 는 projects-api.ts 한 곳에서만(records-api.ts 와 같은 판단 — 병렬 단위와 api.ts 겹침도 줄임).
- 주소 · #/workshop/projects 목록(작업실 첫 화면, 깊이 0), #/workshop/projects/<id> 방(깊이 1, 머리 이름 「프로젝트」) · workshop.tsx workshopPane 에 {kind:"project", id}.
- 넓은 화면 왼쪽 목록 · 프로젝트 목록·방·모르는 주소 칸에서는 옆 목록이 프로젝트 목록(compact), 세션·승인함·사용량·아티팩트 칸은 세션 목록(cc-list) 그대로, 맡긴 일은 TaskList 그대로 · 「넓은 화면은 왼쪽에 프로젝트 목록이 늘」(frame 회의 2)을 프로젝트 칸에 적용하되, 세션 화면에서 세션 사이를 오가는 길(cc-list 프로젝트별 묶음)을 잃지 않으려고. #/workshop/projects 자체는 side-nav 규칙(첫 화면은 옆 목록 없음 — 화면이 목록)대로 목록이 화면 전체. 세션 화면에도 프로젝트 목록을 두자는 말이 나오면 cc-list 를 프로젝트 목록 안 펼침으로 합치는 것이 다음 후보.
- 목록 · 보관 안 한 것(core 순서 그대로 — 내 차례 먼저 → 최근), 30일 넘게 조용한 것은 아래 접힌 칸(details), 보관한 것은 없음(⌘K). 줄 흐린 글 「내 차례, 하는 일 한 줄(없으면 요약 첫 줄), N일 조용」. 내 차례 줄은 왼쪽 주 색 막대(개수 배지 없음 — 모모 NOTES 23행).
- 보고판 자료 · App 이 GET /api/projects?archived=1 을 한 번 읽어(useProjectBoard) 목록·⌘K·시키기 이름 맞추기가 같이 씀. 다시 읽기: 이벤트 projects.updated·talk.project 는 바로, cc.session_updated 는 3초에 한 번으로 묶어서, 다시 붙을 때. 읽기 실패는 조용히(로그인 만료만 알림).
- 방 머리 · 이름 + 보관/되살리기, 요약(room.summary — CURRENT.md 「## 요약」) 없으면 GET /oneline 의 OTTO 한 줄(「OTTO 한 줄 · 」 앞머리), 목표 태그 줄, 시키기 입력칸(보관한 방에는 없음).
- 띠 다섯 · 순서 고정 세션 · 맡긴 일 · 회의록 · 문서 · 할 일, 띠 머리는 이름만(개수 없음), 띠마다 따로 읽어 하나가 실패해도 나머지는 보임(「읽지 못했어요」). 띠별 내 차례: 세션 = core myTurn, 맡긴 일 = status failed, 회의록 = 그 묶음에서 나온 기다리는 후보 있음, 문서 = 없음, 할 일 = 기한 지남·오늘 · 가설: 맡긴 일 「끝남(안 읽음)」도 내 차례로 봐야 할 수 있다 — 안 읽음 표시가 없어 이번엔 실패만.
- 회의록 띠 자료 · core 에 GET /api/heard/projects/:id/notes 를 더함(heard/meeting.ts MeetingWatcher.projectNotes — listen_talk_summaries.project_id 정리 줄 + listen_meetings.project_id 회의 줄을 묶음 번호로 합침, 정리 첫 줄을 제목 80자, 후보 수는 candidates talk_ref) · U27 이 프로젝트 칸만 채우고 프로젝트별로 읽는 길이 없었다. 줄을 누르면 #/heard/talks/<묶음 번호>.
- 문서 띠 · 방 세션 중 끝나지 않은 첫 세션(내 차례 먼저 순)의 GET /api/cc/sessions/:h/:s/docs, 최근 고친 12개, 누르면 그 세션 문서 탭. 세션이 없으면 「세션이 없어 문서를 못 읽어요」 · 문서 목록 API 가 세션(relay 호스트·폴더) 단위라서. 아티팩트(drafts)는 프로젝트에 묶이지 않아 넣지 않음.
- 할 일 띠 · GET /api/todos?view=open&project=<id>&limit=50.
- 목표 태그 · 권함(suggested)은 점선 테두리 「OTTO 권함 · 」 + 확인(POST /api/plan/tags/confirm)·버리기(dismiss — 다시 권하지 않음), 확인한 태그는 떼기(DELETE /api/projects/:id/goals/:goalId), 붙이기는 진행 중(active) 목표 고르기 → PATCH goalTags. 목표 글은 GET /api/plan/goals?status=all(층 「올해·이달·이번 주 · 글」), 모르는 id 는 「지난 목표」.
- 직접 만들기 · 목록 머리 「새 프로젝트」 → 시트(이름 + 저장소 폴더 없어도 됨, 호스트는 붙은 것 둘 이상일 때만 고름) → POST /api/projects → 방으로. 저장소 붙이기·떼기는 방 아래 「저장소」 칸.
- 보관 · 방 머리 「보관」(확인 창 없이 바로 — 되살리기가 쉬움) → 토스트 「⌘K 로 찾을 수 있어요」 → 목록으로. 보관한 방 주소는 그대로 열리고 「되살리기」.
- ⌘K · palette.ts 에 묶음 「프로젝트」(지난 대화 다음), 보관 안 한 것 먼저, 보관한 것은 흐린 글 「보관함」. 찾는 글: 이름 + 저장소 폴더 + 워크스페이스 + 「프로젝트·보관」. 최근에 간 곳 id p:<id>.
- 시키기 화면 · 입력칸 글이 「#이름 + 빈칸 + 시킬 글」이면(isDispatchText — 「#이름」만이면 대화) ask-bar sendAsk 가 대화 시트 대신 window 이벤트 otto:dispatch {dispatch:true, text, context}. App 의 DispatchHost 가 받아 이름을 보고판 이름과 길게 맞춰(core matchHashName 과 같은 규칙) id 를 찾고 POST /api/projects/<id>/dispatch {dryRun:true} → 확신이면 5초 셈(1초마다, 취소·지금 보내기), 끝나면 options[0] 를 choice 로 다시(dryRun 없이), 확신이 없으면 후보 단추(첫 것 주 색), 없는 이름(404)이면 비슷한 이름 단추. 시트를 닫으면 셈이 멈추고 보내지 않는다. 보낸 뒤 토스트(누르면 그 세션·맡긴 일). 이름을 웹에서 못 찾으면 이름 그대로 key 로(core 가 저장소 폴더·워크스페이스 이름으로 다시 찾음) · 완료 기준이 /api/projects/:id/dispatch 를 부르라 해서 /api/dispatch(글 그대로) 대신 이것.
- 확신이어도 choice 를 함께 보냄 · 화면에 보인 후보와 실제로 보낸 곳이 같게(dryRun 과 보내기 사이에 라우터가 다른 세션을 고르지 않게).
- 방 머리 입력칸 · 같은 이벤트에 projectId·name 을 실어 이름 맞추기 없이 그 프로젝트로.
- 호출 · dispatchTo 는 fetch 를 바로 읽는다(api.ts call 은 409·400 을 ConflictError 로 바꾸고 404 의 similar 를 버림).
- 셈 취소 감사 로그 · 남기지 않음(dryRun 이 project.dispatch.plan 을 이미 남김) · 필요하면 /projects/:key/route/log cancelled 를 부르면 된다.
- 시험 · apps/web/src/projects/projects.test.tsx(띠 순서·내 차례 맨 위·띠 머리 개수 없음·권함 태그 모양과 확인 API·5초 셈 취소·낮은 확신 후보 둘·없는 이름·보관 목록 빠짐과 ⌘K·오늘 탭 「#otto 테스트 고쳐줘」 → dispatch 이벤트 + POST /api/projects/p-otto/dispatch dryRun·「#」 없는 글은 대화 시트), workshop.test.tsx(작업실 첫 화면 = 프로젝트 목록으로 바꿈, 방 칸·옆 목록), core heard/meeting.test.ts(projectNotes).

## U46(2026-12-08) — 모모 DB·data/ 이어받기 스크립트
- 자리 · CLI `scripts/cutover/inherit-momo.mjs`(인자만), 본체 TS `scripts/cutover/inherit/run.ts`(typecheck 안), 시험 `scripts/cutover/inherit-momo.test.ts` · U47·U48 과 같은 꼴(.mjs 는 짧게, 논리는 검사되는 TS).
- 인자 · `--momo-db`·`--otto-data` 필수, `--momo-data` 기본은 모모 DB 가 든 폴더, 기본 `--dry-run`, `--apply`, `--force` · 모모·OTTO 경로를 기본값으로 짐작하지 않는다(모모 운영 폴더를 잘못 열지 않게). OTTO data 폴더가 모모 폴더와 같으면 멈춤.
- 원본 읽기 · `file:<경로>?immutable=1` + readOnly 로 열고 node:sqlite `backup()`(= sqlite .backup)으로 복사 · 모모 NOTES 35행. immutable=1 은 -wal 을 읽지 않으므로 모모 DB 옆 -wal 이 비어 있지 않으면 dry-run·apply 모두 멈춘다(모모 core 를 끄면 체크포인트로 비워짐, 아니면 사용자가 sqlite3 .backup 사본을 넣음). runbook(U49)에 「모모 core 끈 뒤」로 적을 것.
- 쓰기 순서 · OTTO data 폴더에 `otto.db.inherit-tmp` 로 만들어 마이그레이션·채우기까지 끝낸 뒤 `otto.db` 로 이름 바꿈, 실패하면 임시 파일 지움 · 중간에 실패해도 반쯤 된 otto.db 가 남지 않게.
- --force 없이 멈추는 것 · 대상 otto.db 가 있거나 대상의 옮길 data 폴더(memory 등)가 비어 있지 않을 때 · dry-run 은 「주의」 한 줄만 찍고 계속 센다. --force 면 otto.db(-wal·-shm)·그 폴더들을 지우고 새로 씀.
- dry-run · os 임시 폴더에 사본을 만들어 마이그레이션·projects·push·candidates 까지 실제로 돌려 센 뒤 지운다. data/ 는 파일 수·크기만 · U47 openTarget(VACUUM INTO 사본)과 같은 생각. 대상 폴더는 만들지도 않는다.
- 마이그레이션 · 원본 user_version 다음부터 끝까지(`migrate`) · 작업 지시는 「26~」(합성 DB v25 기준), 실제 모모 DB 는 v26 이라 27~ 만 돈다. 둘 다 같은 함수.
- projects 채우기 · cc_sessions.data(CcSession JSON)의 cwd·(있으면) workspace 로 U20 ProjectsService.observe 를 그대로 부른다(규칙 복사 없음). 모모 DB 에는 workspace 가 없다(모모 core 메모리에만) — 그래서 이어받은 프로젝트는 대부분 kind=repo, 바꿔치기 뒤 herdr 세션이 다시 보이면 U20 규칙대로 workspace 로 묶인다. 세션은 맨 위 폴더부터(저장소 깊이 오름차순, 같으면 시작 순) 본다 · U20 「아래 폴더 세션이 먼저 보이면 갈림」 한계를 이어받기에서는 피하려고.
- 대기 제안 정의 · `scene='commitment' AND kind IN ('task','event') AND accepted_at IS NULL AND (score IS NULL OR score <> 'bad')` · 약속 장면만 할 일 후보다(keypoint 등은 요점). 안경에서 담은 것(accepted)은 이미 처리됨, 「틀림」 점수는 버림. kind task → todo, event → promise, due(YYYY-MM-DD)·due_time 그대로, talk_ref `suggestion:<id>`(U27 「talk:」 와 안 겹침, 다시 돌려도 부분 UNIQUE 로 한 줄), project_id 는 비움, created_at 은 제안 시각. listen_suggestions 줄은 지우지 않는다(힌트 점수 기록).
- data/ 폴더 · memory·g2·videos·drafts·agent-workdir 에 더해 momo-uploads(대화 첨부 — messages meta 가 가리키고 OTTO attachments.ts 가 같은 이름을 씀)·models(Silero onnx — 다시 받지 않게)도 옮김 · threads·messages 를 이어받으면 첨부가 깨지지 않아야 해서. claude-config(Claude Code 설정·자격 증명 자리)와 그 밖 폴더는 옮기지 않는다.
- account 빼기 · 이름이 `account` 로 시작하는 파일·폴더는 어느 깊이에서든 뺀다(모모 data/account 는 가짜 계정 상태 파일 — 계정 상태는 relay 쪽 ~/.otto-relay). 링크는 링크 그대로(verbatimSymlinks).
- Keychain 짝 표 · 이름만 출력(값을 읽지 않음). 모모 이름은 모모 코드에서 읽은 것, 계정별 토큰은 `<계정 id>` 자리표시자로(실제 계정 id 를 저장소에 넣지 않음). momo-aside-openrouter 는 값 꼴이 달라 그대로 복사 금지 표시, otto-vault-key 는 새로. 실제 옮기기는 사용자(docs/cutover.md, U49).
- 출력 · 표 이름·줄 수·경로·파일 수·크기·Keychain 이름만. 표 값(구독 열쇠·대화 글)은 찍지 않는다(시험이 가짜 구독 열쇠·대화 글이 출력에 없음을 확인).
- 에이전트는 모모 실제 DB·data 로 돌리지 않았다(시험은 migrateTo(25) 합성 DB 와 임시 폴더만). 실제 실행은 사용자 — runbook(U49)에 넣을 줄: 모모 core 끔 → `node scripts/cutover/inherit-momo.mjs --momo-db <모모 data>/momo.db --otto-data <OTTO data>` 로 미리 보기 → `--apply` → 그 뒤 import-google-records·import-tasks.

## U32(2026-12-08) — 리듬 2: 주 중반 점검·일정 전 준비·주/월 돌아보기·알게 된 것

- 자리 · `rhythm/midweek.ts`(MidweekCheck)·`rhythm/pre-event.ts`(PreEventWatcher)·`rhythm/review.ts`(ReviewService)·`modules/reviews.ts`(briefings 뒤)·`api/reviews.ts` · 브리핑(U31) 파일을 덜 건드리려고 새 모듈 하나로.
- 마이그레이션 · v37 plan_reviews(migration.md §4 칸 + period_end·updated_at) + goals.source(NULL·carried·shrunk)·goals.from_goal_id · 「carried 출처」를 status 만으로는 새 목표에 적을 수 없어서(status 는 옛 목표의 끝남). 병렬 단위가 v37 을 쓰면 합칠 때 다시 줄 세움(NOTES 함정).
- 주 중반 점검 판단 · 지난 비율 = (월 0시 KST ~ 지금)/7일, 늦음 = 셀 수 있는 이상(atLeast) active 주 목표의 「목표 × 비율 − 지금 ≥ 1」. 수요일 12:00 이면 4번 목표는 0 일 때만 늦음(1·2 는 아님). 이하(atMost)는 이미 넘었을 때만, 체크 목표는 보지 않음 · 「조금 모자람」까지 알리면 동기부여가 잔소리가 된다.
- 주 중반 한 번 · 그 주 notifications 에 midweek 줄이 있으면(미뤄진 것 포함) null — 스케줄러 rhythm.fired 와 ref 외에 한 번 더. 글은 규칙 글(모델 없음, 늦은 목표 3개까지), 주소는 오늘 탭 그대로.
- 주 중반 제공자 · rhythm 스케줄러 초안 제공자를 감싸 midweek 만 맡고 나머지는 앞 제공자(U31 BriefingService)로 · briefing.ts 를 고치지 않으려고.
- 일정 전 준비 시각 · 스케줄러 한 차례 일(RhythmScheduler.addTask — 새 입구)로, 시작까지 30분 안의 일정을 10분 전 예약(NotifyInput.at — 엔진에 새 칸, deliver_at 에 그 시각, flush 가 보냄). 캘린더는 5분에 한 번만 읽고 실패해도 5분 쉼. 종일·취소 일정은 뺌. ref `event:<id>:<시작 ISO>` — 시작이 바뀌면 다시 예약(옛 예약은 지우지 않음 — 드묾, 가설).
- 지난 회의록 찾기 · 지난 90일 일정 중 같은 제목(공백·대소문자 무시) 또는 참석자(나 빼고, 대소문자 무시) 겹침 → 그 일정 시간 ±15분과 겹치는 listen_talk_summaries 첫 줄(최근 10개 일정까지). 없으면 정리 글에 제목이 든 가장 최근 정리 · 회의록에 일정 id 를 적는 칸이 없어 시간 겹침으로 잇는다.
- 프로젝트 상황 한 줄 · 찾은 회의록의 프로젝트 → 없으면 제목 낱말 겹침(todos/suggest) 프로젝트 · 글은 projects.summary 첫 줄 → kv projects.oneline 캐시 → 「최근 활동 M/D」. 모델은 부르지 않음(알림마다 비용 없이).
- 돌아보기 초안 · 규칙 글(모델 없음) · 코치 턴 글은 써 보고 필요하면(U31 CoachWriter 를 쓸 수 있게 draft 를 JSON 으로 둠). 초안은 status draft 인 동안 열 때마다 다시 만들고, 고른 것·저장한 알게 된 것은 decisions_json 에 남음.
- 권하는 선택 · 체크·이하 목표: 이어가기(줄이기 없음). 이상 목표: 비율 ≥ 0.75 이어가기, 그 아래 줄이기, 0.25 아래이면서 이어 온(source 있음) 목표는 내려놓기, 목표 1 이면 줄이기 없음. 줄이기 기본값 = max(1, min(목표−1, max(지금, ceil(목표×0.75)))) → 4→3, 10→8.
- 줄인 목표 문장 · 문장에 목표 숫자가 한 번만 나오면 바꿈(「운동 4번」→「운동 3번」), 아니면 문장 그대로 세는 법만 줄임(「운동 네 번」).
- 고르기 · 한 번 고르면 바꿀 수 없음(다른 것을 고르면 409) · 이미 만든 다음 기간 목표를 지키려고. 다음 목표는 위 목표 묶음을 그대로, 기간이 안 겹치면 묶지 않고 만든다.
- 끝내기 · 이룬 목표(active)를 done 으로, 고르지 않은 못 이룬 목표는 active 그대로(저절로 고르지 않음). 끝낸 돌아보기는 다시 열어도 초안을 바꾸지 않음.
- 안 닿은 주/달 짚기 · 위 목표 = 주 → 그 기간과 겹치는 이번 달·올해, 달 → 올해(내려놓은 것 뺌). 닿음 = 할 일 goal_id 가 위 목표이거나 위 묶음 사슬로 닿음, 또는 위 목표(·위에 닿는 같은 층 목표)의 세는 법 source 가 그 기록·할 일과 같음. 끝낸 할 일+기록이 있고 닿은 것이 0 이면 한 줄. 위 목표가 아예 없으면 「위 목표가 없어 …」 꼴.
- 알게 된 것 · 규칙 1~2개: 가장 많이 끝낸 요일(할 일 3개 이상, 하나만 가장 많을 때), 못 이룬 이상 목표의 실제 속도, 그 기간 목표 이룬 수. 열쇠 = l + 글 sha1 앞 8자. 저장은 kind other, subject 「이번 주(달) 돌아보기」, source_type plan_review, source_id <리뷰 id>:<열쇠>, actor me(기억 멈춤 중에도 사용자가 누른 것은 씀 — FactMemory 규칙).
- 보관 권함 · 월만. 보관 안 한 프로젝트 중 COALESCE(last_active_at, created_at) 가 30일보다 오래된 것. 보관 자체는 하지 않고 권하기만(보관은 기존 프로젝트 API).
- 저녁 정리 돌아보기 자리 · U31 review.draft 에 {week?, month?} 요약(id·못 이룬 수·짚기 줄·보관 권함 수·주소 /#/plan/review/<level>/<시작일> — 화면은 U36b). 따로 review 알림은 내지 않음(저녁 정리 한 줄로 충분).
- API · GET /api/plan/reviews?level&date, GET /:id, POST /:id/goals/:goalId {choice, target?}, POST /:id/learnings/:key/save, POST /:id/finish {note?}.

## U35a(2026-12-08) — 오늘 탭 1: /api/today + 오늘 화면 틀(띠·사다리·보고판·일정)

정해 둔 기본값(사용자에게 묻지 않고 정함 — advisor 검토에서 판단받는다):

- 자리 · core `today/slot.ts`(Slot — 모모 today.ts 그대로)·`today/service.ts`(TodayService)·`api/today.ts`·`modules/today.ts`(이름 today, 자리 commands 뒤·mcp 앞). 웹 `apps/web/src/today/{today-api.ts, today-model.ts, today-view.tsx, home.css}`, App.tsx TabScreen 의 today 탭 한 줄 · 모모 today.ts·glance.ts 는 옮기지 않고 다시 짬(모모 홈의 날씨·작업 기억·Google 할 일·답할 것 줄은 OTTO 오늘 화면에 없음 — frame.md 「오늘 — 정함」 넷만).
- /api/today 모양 · `{now, date, weekday, strip, ladder, board, events, g2, errors}` · 칸마다 따로 실패(null + errors 까닭, 늘 200). g2 는 들은 것 탭 「지금 듣는 중」 링크(api.ts 모모 Today.g2 계약)가 읽어서 모모 g2Brief 를 그대로 둠.
- Slot(받아 둔 값 먼저) 칸 · 띠 30초(STRIP_TTL_MS — 미리 보기 자체는 U31 이 2분), 보고판 10초(BOARD_TTL_MS — 상태 문서 읽기 4초 제한이 있어서), 일정 5분·실패 1분(모모와 같음), 처음 기다림 3초(timeoutMs). 사다리(DB 만)는 캐시 없이 늘 새로.
- 띠 차례 · 그날 정리 시각(rhythm kv) 전이면 아침 브리핑, 뒤면 저녁 정리(U30 /api/today/strip 의 phase 와 같은 기준). 저녁 정리의 남은 후보·기록 빈 곳은 받아 둔 브리핑 재료 대신 부를 때마다 후보함·RecordStore.gaps 에서 새로 읽음 · 일괄 넣기 뒤 2분 미리 보기가 옛 후보를 보이지 않게.
- 아침 제안의 누른 표시 · 띠 Slot(30초)은 브리핑을 받아 두지만 제안 목록(suggestions·todoId)은 부를 때마다 BriefingService.get(id)(DB 한 줄)로 새로 읽어 덮는다 · 누른 직후 웹 reload 가 받아 둔 옛 띠(todoId null)로 단추를 「더하기」로 되돌리던 것(advisor 고칠 점 1, 모듈 시험으로 재현·고정). 정한 시각에 확정본(final)이 나온 직후 최대 30초 + 한 번 옛 미리 보기 본문이 보이는 것은 받아들임.
- 웹 TodayView 의 g2 · core 와 형을 맞춰 둠(api.ts Today["g2"] 를 씀). 오늘 화면은 그리지 않고 들은 것 탭이 api.ts 계약으로 읽는다.
- 아침 제안 누르기 · 「todos 만들기 API」는 POST /api/briefings/:id/suggestions/:key/accept(U31 — 안에서 todos.create source=briefing·source_ref briefing:<id>:<key>) · POST /api/todos 를 바로 부르면 브리핑의 todoId 가 안 채워지고 두 번 눌렀을 때 막는 열쇠가 다름.
- 후보 일괄 · 띠의 「모두 넣기」·「모두 버리기」는 띠에 보인 후보(최대 20, STRIP_CANDIDATES_MAX) 번호로 POST /api/candidates/bulk. 처리된 것만 띠에서 빼고 남은 수(pending)를 띠·사다리에 바로 반영, 그다음 다시 받기. 후보가 20개를 넘으면 목록 끝에 「외 N개(보인 것만 처리)」 줄(data-more)을 보여 「모두」가 띠에 보인 것만임을 숨기지 않는다 · 전부를 한 번에 다루는 것은 U35b 후보함 펼침에서.
- 사다리 한 줄 · 「올해 · 목표 2, 1 닿음」(목표 없으면 「목표 없음」). 닿음 = 상태 done 또는 셀 수 있으면 achieved, 체크면 done. 펼치면 목표마다 진척 글(「1/4」·「끝냄」·「체크 전」).
- 후보 줄 · 오늘 할 일 목록 바로 아래 「후보 N」(0 이면 없음). 이번 단위는 누를 수 없는 줄 — 후보함 펼침은 U35b.
- 보고판 · core ProjectsService.list() 의 차례(내 차례 많은 순 → 최근 활동)를 쓰고 웹이 내 차례 있는 것을 한 번 더 맨 위로. 30일 넘게 조용한 프로젝트(quietOver30d)는 오늘 보고판에 안 보임. 접힘(folded, 24시간 조용)은 머리 한 줄, 누르면 펼침(펼친 것을 누르면 접음). 프로젝트 줄 오른쪽 작은 화살표는 프로젝트 방(#/workshop/projects/<id>).
- 회의록 표시 · 프로젝트 줄 메타 「회의록 N」(MeetingWatcher.projectNotes 수 — 회의로 알아챈 것과 정리 묶음 모두), 회의 중이면 「회의록 N, 회의 중」. 하는 중 맡긴 일은 「맡긴 일 N」.
- 「그 밖」 · 프로젝트 없는 맡긴 일(24시간 안에 바뀐 것 + 하는 중, othersLine) + 보고판 세션 줄로 안 보이는 기다리는 확인 카드(source 가 cc 가 아니거나 payload 에 host·sessionId 가 없는 것 — OTTO 쓰기 카드·신뢰 질문, 그리고 세션 카드라도 그 세션이 어느 프로젝트 세션 줄에도 없는 것 — 프로젝트 없는 폴더의 세션). 보고판 세션 줄에 있는 세션 권한·질문 카드는 그 줄이 「내 차례」라 뺌 · 프로젝트 없는 세션의 내 차례가 오늘 어디에도 안 보이는 일이 없게(advisor 고칠 점 3). 누르면 확인 카드가 있으면 승인함, 없으면 맡긴 일.
- 돌아보기 주소 · `#/plan/review/<week|month>/<기간 시작일>`(U32 저녁 정리 review.draft 주소와 같은 꼴, 시작일은 사다리 기간). 사다리를 못 읽었으면 시작일 없이. 화면은 U36b.
- 기록 빈 곳 줄 · `#/records/<앱>` 「일기 기록이 비었어요」.
- 오늘 일정 · 그날(한국) 0시~다음 날 0시에 걸친 일정 모두(지난 것은 흐리게, 하는 중은 시각 강조), 거르기는 calendar-pick(취소·내가 거절 뺌), 시작 순.
- 웹 받아 둔 값 · 모듈 변수 lastToday(탭을 다시 열면 그것을 먼저 그리고 뒤에서 받기), 1분마다 다시 받기.
- 당길 파일 · 모모 home-board·today-model 이 import 하던 cc-screen/list-model·cc-home-model·activity, 웹 talks.ts 는 U41·U43 에서 이미 시험과 함께 옮겨져 있음. 새 오늘 화면은 core 보고판 자료만 써서 이 파일들을 import 하지 않음. heard/day-view.ts(U13)도 오늘 화면에는 쓰지 않음(모모 glance 의 대화 칸은 들은 것 탭으로 갔음).

## U38(2026-12-08) — 기록 탭 3: 운동·식사·독서·여행·영상 글

- 자리 · 웹 `apps/web/src/records/{workout,meal,reading,travel,videos}/` — 각 `*-app.tsx`(화면, default export)·`*-model.ts`(순수 셈)·`*.css`. `space.tsx` APP_SCREENS 에 다섯 줄(workout·meal·reading·travel·videos) · U37a 약속대로 표 있는 앱도 제 화면이 있으면 그 화면, 없으면 GenericApp.
- 운동 · 주소 `#/records/workout`(웨이트, 첫 탭)·`/run`·`/body`·`/other` 탭 넷(웨이트·러닝·몸·그 밖), 탭마다 개수. 글은 `/api/records/workout` 한 줄 목록 + 세트는 `/api/workouts`(U23): 새 웨이트는 `POST /api/workouts {fields, sets}`(세트 배열 그대로, seq 는 서버), 있던 웨이트는 바뀐 칸만 PATCH 하고 세트가 바뀌었을 때만 `PUT /api/workouts/:id/sets`. 목록의 세트 요약은 웨이트 줄 최근 30개의 `GET /api/workouts/:id` 를 병렬로 읽어 만든다(목록 API 가 세트를 안 주므로 — 줄이 많아지면 목록에 세트 요약을 더하는 쪽이 낫다, 가설).
- 웨이트 입력 · 세트 줄마다 종목·무게(kg)·횟수. 「세트 추가」는 앞 세트의 종목·무게·횟수를 이어 받음(같은 종목 세트를 빨리 늘리려고 — 기본값). 제목을 비우면 종목 이름들을 「·」로 이어 저장(한 줄 입력 line-parse 와 같은 꼴). 종목이 빈 줄은 보내지 않고, 보낼 세트가 0 개면 저장을 막음(웨이트는 세트가 본체). 종목 도움말(datalist)은 지금 불러온 세트의 종목들.
- 러닝 입력 · 거리 km(칸은 m 로 저장 — 거리×1000 반올림), 시간 글(`분:초`·`시:분:초`·분만 — core parseDuration 과 같은 뜻), 입력하는 동안 페이스(`6'05"/km`)를 바로 보임. 목록 페이스는 적힌 글 > 서버 `paceLabel`(derive) > 화면 셈 순. 장소(실내·외)·심박·케이던스·메모. 보폭·수직 비율·지면 접촉 같은 건강 앱 칸은 입력 판에 두지 않음(건강 입구가 채움).
- 몸·그 밖 · 공통 ColForm(레지스트리 칸에서 만듦, 몸: 체중·골격근·체지방량·체지방률·내장지방·측정 기계·메모 / 그 밖: 제목·시간·거리·칼로리·메모). 종류(kind)는 탭이 정해 숨김 칸으로 보냄. 몸 목록은 한 줄 요약 + 지난번 체중 대비.
- 이번 주 횟수 · 머리 부제 「이번 주 N번」은 화면이 읽은 줄로 셈(몸 뺌, 월~일 — core weekCount 와 같은 규칙, 이 단위는 `/api/workouts/week` 를 부르지 않음 · 목록을 이미 가졌고 하루 한 번 보는 숫자라 서버 왕복을 더하지 않으려고).
- 옮기지 않은 것(모모 workout) · 구글 시트 찾기·만들기, 그래프(chart.tsx — 다음에 쓰다 필요하면), 몸 가져오기 흐름(body-flow — Apple 건강·Garmin 은 core `/ingest/health` 가 받는다). 모모 시험 중 이 셋의 시험도 뺌. → 그래프는 G1-4 가 되살림(아래 G1-4).
- 식사 · 달 넘기기 + KPI(끼니·하루 평균 kcal·단백질, 적은 날로만 나눔 — 모모 규칙 그대로) + 날짜 묶음 카드. 끼니는 영어 코드(breakfast·lunch·dinner·snack), 새 끼니는 지금 시각으로 짐작(5~11시 아침·11~16 점심·17~22 저녁·그 밖 간식 — 16~17시는 간식으로 둠, 모모 규칙 그대로). 사진 칸 없음(U39 사진 화면).
- 독서 · 상태 칩(개수) + 찾기 + 카드. 상태는 영어 코드(reading·want·done·paused·dropped). 정렬은 읽는 중 먼저 → 완독일 최근 → 시작일 최근 → 제목(모모 그대로). 상태를 완독으로 바꿀 때 완독일을 오늘로 채우는 `pickStatus` 는 셈 함수만 옮겼고 ColForm 에는 아직 걸지 않음(공통 양식에는 칸끼리 이어 주는 훅이 없음 — 쓰다 필요하면).
- 여행 · 목록(연도 묶음·찾기·태그 칩) + 한 여행 화면(DocEntry — 메모·일기와 같은 틀, `#/records/travel/new`·`/e/<번호>`), 본문은 DB 마크다운 bodyMd. 칸은 레지스트리(startDate·endDate·place·tags·note·bodyMd). 목록 줄은 `<a href>` 라 URL 로 바로 열림.
- 영상 글 · `records/videos/`(videos-view.tsx·videos-model.ts·videos.css·videos.test.tsx)를 모모 videos-view·videos.ts·videos.css·videos.test.tsx 에서 옮김. 모모 주소 `#/youtube(/posts·/channels·/v/<id>·/p/<채널>/<파일>)` 는 기록 탭 안 `#/records/videos(/posts·/channels·/v/<id>·/p/<채널>/<파일>)` — `videosRouteOf(path)` 가 조각을 읽음. 데이터는 U25 `/api/videos…`(api.ts 에 이미 있음) 그대로, 레지스트리 앱 videos 는 표가 없어 `/api/records/videos` 는 안 씀. 폴링(만드는 중 4초)·재생 틀(youtube-nocookie)·채널 설정 화면 그대로. 영상 보기·글 읽기는 공간 머리에 뒤로(‹) 단추.
- nav · 모모 `#/youtube`·`#/videos` 옛 주소는 이미 today 로 보냄(nav.ts) — 영상 글로 보내는 줄은 이번에 더하지 않음(옛 주소를 쓰는 사람이 없음, 가설). 필요하면 nav.ts 한 줄.
- CSS · 새로 씀(식사·독서·여행·운동은 모모 css 를 안 가져옴 — 모모 것은 줄어든 화면과 맞지 않고 tokens.test 직접 값 수를 늘리지 않으려고). 영상 글은 모모 videos.css 를 그대로 옮겼고(직접 글자 크기 이미 허용 목록에 있던 것) tokens.test 허용 목록의 `videos.css` 를 `records/videos/videos.css` 로 바꿨다(허용 수는 그대로).
- 시험 · `records/screens-u38.test.tsx`(운동·식사·독서·여행·자리) + `records/videos/videos.test.tsx`. 가짜 API(test-fake-api.ts)에 운동 세트(`/api/workouts`)·영상 글(`/api/videos`·`/posts`) 길과 meal·reading·travel·workout 칸을 레지스트리 실제 칸대로 넓힘. space.test·screens.test 의 「영상 글은 준비 중」·APP_SCREENS 목록 기대를 바꿈.
- 화면 확인 · 실제 브라우저로 띄워 보지 않음(웹 시험은 DOM 없는 정적 그림 — 단추 일은 흐름 함수로 시험). 합친 뒤 실제 화면 한 번 볼 것(특히 세트 입력 줄 폭 — 폰 560px 밑 두 줄로 접는 CSS).

## U39(2026-12-08) — 기록 탭 4: 비밀 보관함·사진·직접 만드는 앱

- 폴더·파일 · `records/vault/`(vault-app·vault-flow·vault.css) · `records/photos/`(photos-app·photos-flow·photos.css) · `records/custom/`(custom-app·custom-flow·icons·custom.css) · `records/media.tsx` · 데이터 층은 `records/extra-api.ts` 한 파일(records-api.ts 를 안 건드려 다른 화면 단위와 덜 겹침). 모두 core API 만(no-google.test 통과).
- 화면 주소 · #/records/vault · #/records/photos(레지스트리 밖 앱 둘 — apps.ts VAULT_APP·PHOTOS_APP, 보관함 뒤에 사진) · #/records/u-<번호>(직접 만드는 앱) · #/records/custom-new(새 앱 만들기, 첫 화면 앱 격자 끝 「새 앱 만들기」 칸). 이 세 화면은 레지스트리 정보(info)가 없어 APP_SCREENS 가 아니라 space.tsx 가 키로 바로 연다(VaultScreenProps).
- 보관함 값 읽기 · 목록은 값 없이(GET /api/vault), 「보기」를 누를 때만 POST /api/vault/:id/reveal(읽을 때마다 감사 vault.read). 받은 값은 컴포넌트 상태에만 20초(REVEAL_MS) 두고, 다른 탭으로 가거나(visibilitychange)·pagehide·화면을 떠나면 지움. 「복사」·「고치기」도 값을 읽어야 해서 reveal 을 부른다(고치기 판을 열 때 읽기 감사 한 줄). 찾기는 이름·태그만.
- 열쇠 없음 · 목록·읽기 어디서든 503 vault_unavailable 이면 목록 대신 안내(까닭 = 서버 message, 할 일 = reason 별 vault-key.mjs 명령 글) 한 곳. call() 이 503 을 「서버에 안 닿음」으로 뭉개서 보관함은 fetch 를 직접 읽음(extra-api.ts vaultCall).
- 보관함 고치기 · 바뀐 칸만 PATCH(changedFields), 바뀐 게 없으면 서버에 안 감. 지우기는 두 번 눌러야(되돌릴 수 없어 6초 되돌리기는 안 씀 — 암호문까지 지움).
- 사진 · 여러 장 올리기(차례로, 실패는 장마다 알림), 썸네일은 원본 그대로 `<img loading=lazy>`(서버 썸네일 없음 — U24 「HEIC 변환·썸네일은 U39 에서 필요하면」 → 필요해지면 단위로. HEIC 는 브라우저가 못 그려 형식 이름 칸만). 붙이기는 보기 판에서 앱(표 있는 레지스트리 앱) → 최근 100개 기록 고르기 → PATCH recordKind·recordId, 떼기는 null 둘.
- 사진 붙이기 · 직접 만드는 앱 줄(record_kind=custom)은 core photos 가 unknown_app 으로 거절(open-items U24) — 이 단위에서 core 를 안 건드려 화면 목록에서 뺐다. 필요하면 core 에 custom lookup 을 더하는 단위로. 기록 화면(가계부 등)에서 바로 사진 붙이기·기록 지울 때 사진 떼기도 이 단위 밖(사진 화면에서만 붙임).
- 직접 만드는 앱 · 칸 정의 편집 판(이름·칸 추가·이름·고르기 값·숫자 단위·꼭 채우기·숨기기) · 있던 칸은 종류·key 못 바꿈, 뺄 수 없고 숨기기만(저장 때 화면 목록에서 빠진 있던 칸은 hidden 으로 남김) · 새 칸 key 는 c1·c2…(영어 key 는 사용자가 안 만지게, 안 겹치는 번호) · 줄 입력은 col-form(ColForm·ViewFirst)에 정의 칸을 model Col 로 바꿔 넣음(doc 칸은 입력 판에서 긴 글) · 줄 제목은 spec.record.title 의 `{칸}`(단위 붙여), 없으면 보이는 앞 세 칸 · 보관(archive)·지우기(앱과 줄 모두, 두 번 눌러야) 포함.
- 직접 만드는 앱에서 뺀 것 · 보기(views — 모모 chart.tsx 도넛·막대)·AI 힌트(ai)·날짜 칸(spec.date)·줄 제목 모양(record) 편집 화면 · 정의의 그 밖 열쇠(icon·hue·desc·views·ai·date·record)는 편집해도 그대로 둔다(저장 때 spread). open-items U23 「보기·힌트 검사는 U39」 중 검사는 core 정의 검사(checkCustomSpec)에 맡기고 화면은 views·ai 를 다루지 않는다 — 필요해지면 단위로. → 보기(막대·선·도넛 그리기)는 G1-4 가 되살림, 나머지 보기(목록·통계·잔디·체크리스트·칸반·카드)는 G2-2(편집 화면은 여전히 없음 — 아래 G1-4).
- 아이콘 · 모모 custom/icons.ts 를 그대로(정의서 icon 이름 → 웹 아이콘, 모르면 grid) 옮겨 apps.ts customApps 가 씀(U37a 「아이콘은 지금은 격자 하나」 해소). 아이콘 고르기 화면은 없음(가져온 정의서의 icon 만 보임).
- 첨부 동영상·녹음 · 모모 media.tsx 를 옮김(records/media.tsx) — 눌러야 재생, 첫 장면은 poster.ts 캐시(otto-record-posters-v1). 드라이브 길이·크기 줄·「드라이브에서 보기」는 뺌(새 창에서 열기). viewer.tsx 가 이 카드를 씀. 모모 photo.tsx(드라이브 사진 지연 받기)는 같은 출처 `<img>` 로 이미 viewer 에 있어 옮기지 않음.
- 모모에서 안 옮긴 것 · vault 의 시트 만들기(FileGate)·시트 열기·「확인 필요」 줄, custom 의 시트 탭 고르기·remove-app 의 시트 지우기 · app-file.tsx(구글 파일 찾기 훅 — 앱 화면 흐름은 U37b 의 app-flow.ts 가 대신).
- 옮긴 시험 · vault.test 의 가림·찾기에 값 없음·고치기는 바뀐 칸만·console 에 값 없음(값은 목록에 오지 않으므로 목록 응답에 값이 없다는 것으로 대체), custom-app.test 의 칸 정의 검사·줄 저장·정의 보존, media.test(첫 장면 기억 전에 동영상을 안 받음). 구글 가짜 대리·차트·시트 시험은 뺌. 새로 씀: 값 API 는 「보기」를 눌러야 불림·503 안내·사진 업로드·붙이기·직접 만드는 앱 두 칸 정의 + 줄 입력(extra-screens.test.tsx).

## U35b(2026-12-08) — 오늘 탭 2: 할 일 화면
- PATCH 칸 이름 · 편집 시트는 core TodoFields 칸 이름 그대로 `repeat`(RRULE)·`remindAt`(+09:00 ISO)를 보낸다 — 계획표 완료 기준의 repeat_rule·remind_at 은 표 칸 이름이고 core PATCH 는 strict 라 snake_case 를 받지 않는다 · core·도구·가져오기가 이미 이 이름을 쓴다. 시험은 PATCH 몸이 `{repeat:"FREQ=WEEKLY;BYDAY=MO,WE", remindAt:"…T09:00:00+09:00"}` 인지 본다.
- 바뀐 칸만 보냄 · 편집 시트 저장은 처음 값과 다른 칸만 PATCH(같은 순간이면 시간대가 달라도 안 바뀐 것), 바뀐 것이 없으면 부르지 않고 닫음 · 다른 곳(말 명령·도구)이 그새 고친 칸을 덮지 않으려고.
- 알림 시각 칸 · 날짜·시각 두 칸, 시각이 비면 알림 없음, 날짜가 비면 마감일 → 오늘 · 알림은 대개 그날 몇 시라 날짜를 비워도 되게.
- 시각만 있고 날짜 없음 · 날짜를 비우면 시각 칸을 막고 시각도 비움 · core 는 받지만 오늘 목록 차례가 흐려진다.
- 권함 줄 · 한 줄 입력으로 넣은 직후와 편집 시트를 열 때 GET /api/todos/:id/suggest 를 부르고 목표 하나·프로젝트 하나(점수 높은 것)만 보인다. 「묶기」는 POST /api/todos/:id/link, 「아니요」는 화면에서만 접음(저장 안 함) · 오늘 목록을 열 때마다 줄마다 권함을 부르면 요청이 할 일 수만큼 늘고 줄이 시끄럽다. 모델 권하기로 바꾸면 같은 길.
- 시트 안 「묶기」 · 바로 link 하고 시트 초안의 목표·프로젝트도 그 값으로 · 저장이 묶은 것을 되돌리지 않게.
- 목표 고르기 목록 · GET /api/plan/goals?date=<오늘>(live = 진행 중, 오늘이 든 연·월·주 기간), 프로젝트는 GET /api/projects(30일 넘게 조용한 것 포함, 보관 뺌). 지금 묶인 것이 목록에 없으면 「지금 묶인 목표/프로젝트」 한 줄로 남김.
- 넣는 한 줄 · 날짜 없이 넣음(= 오늘 목록) · 날짜·시각은 편집 시트에서. 한 줄 갈라 넣기(날짜 말 알아듣기)는 붙이지 않음 — 대화 시트·「오토야」 명령이 그 길.
- 후보함·지난 할 일 · 펼칠 때마다 새로 받음(후보는 GET /api/candidates?status=pending, 지난 할 일은 view=done 30개), 펼침 상태는 화면 안에서만 · 닫혀 있는 동안 바뀐 것을 보이게.
- 후보함 공용 부품 · apps/web/src/candidates/candidate-box.tsx(CandidateBox·candidateActions)·candidates-api.ts. 대기 줄에만 넣기·버리기, 넣은·버린 줄은 「넣음」·「버림」 표시만, showSource=false 로 출처 줄을 끌 수 있음 · U44 대화 상세가 GET /api/talks/:id/candidates(모든 상태)로 같은 부품을 쓴다.
- 지난 할 일 되살리기 · 지난 할 일 줄에 되살리기 단추(POST /api/todos/:id/reopen) · 잘못 누른 체크를 되돌릴 길.

## U36(2026-12-08) — 계획 탭 1: 덩어리·목표 추가·진척·인터뷰 화면

정해 둔 기본값(사용자에게 묻지 않고 정함 — advisor 검토에서 판단받는다):

- 자리 · 웹 `apps/web/src/plan/{plan-api.ts, plan-model.ts, plan-view.tsx, interview-view.tsx, plan.css, plan.test.tsx}`, App.tsx TabScreen 의 plan 탭 한 줄(PlanSpace) + screenTitle(「계획 인터뷰」·「돌아보기」). core 는 건드리지 않음(U26·U32·U33 API 그대로).
- 주소 · `#/plan` 계획, `#/plan/interview` 인터뷰, `#/plan/review/<week|month>/<시작일>` 돌아보기 자리(지금은 「곧 놓입니다」 한 줄 — 화면은 U36b 가 PlanSpace 의 review 갈래를 바꿈).
- 덩어리 · 차례 주 → 달 → 해 → 인생, 처음 펼침은 주만(누르면 펼침·접음, 기억하지 않음). 머리에는 이름 + 기간 글(12/7~12/13 · 12월 · 2026년)만, 개수 없음(띠 머리 개수 없음 규칙).
- 돌아보기 단추 · 주·달 머리에만 · U32 돌아보기 API 가 week·month 만 있어 해 머리에 두면 열리지 않는 화면이 된다. 인생 머리에는 「인터뷰로 (다시) 세우기」.
- 목표 줄 진척 · 셀 수 있으면 core progress.text(「3/4」), 체크 목표는 체크 상자(누르면 PATCH status done ↔ active). 셀 수 있는 목표는 저절로 done 으로 바꾸지 않음(U26 — 돌아보기가 정함). 닿은 목표는 글을 흐리게. 세는 법 한 줄은 목표 글 title 로만.
- 목표 더하기 · 문장 → POST /plan/measure/draft(그 덩어리 층) → 확인 줄 「OTTO 이렇게 셀게요: …」 → 「맞아요」 때만 POST /plan/goals {text, level, measure, parentId?}. 「다시 쓰기」는 글 칸으로. 층은 더하기를 누른 덩어리(문장의 층 말보다 앞).
- 세는 법 고치기 · 목표 숫자 칸(셀 수 있을 때)과 「셀 수 없음(체크로)」↔「다시 세기로」 · source·거르기를 바꾸는 칸은 두지 않음(바꾸려면 문장을 다시 씀). 숫자를 고치면 한 줄 설명의 숫자만 화면에서 바꿈(plan-model explainWithTarget — core explain 꼴 「…, N단위(이면| 이하면) 달성」, 만원 단위 유지). 저장 뒤 설명은 core 가 다시 만든다.
- 위 목표 묶기 권함 · 바로 위 층의 진행 중 목표(주 → 달, 달 → 해)를 칩으로 보이고, 두 글자 조각이 가장 많이 겹치는 것 하나를 「권함」으로 미리 골라 둠(누르면 풂). 겹침이 없으면 아무것도 고르지 않음. 올해 목표는 위 묶음 없음.
- 상한 한 마디 · 확인 줄에서 「지금 수 + 1 > 상한」이면 미리 「OTTO 이번 주 목표가 6개예요. 하나 내려놓을까요?」, 저장 뒤에는 덩어리 overCap 이면 같은 한 마디가 덩어리 안에 계속 보임. 막지 않음(U26). 어느 것을 내려놓을지는 고르게 하지 않음(돌아보기·U36b).
- 묶인 프로젝트 한 줄 · GET /api/projects?archived=1(작업실 보고판)의 goalTags 중 확인한 것(suggested=false)만, 보관한 것 뺌. 글 「이름, 요즘 상황」 — 상황 = 요약 첫 줄 → doing → 「최근 활동 M/D」(한국 날짜). 누르면 프로젝트 방. 모델·oneline API 는 부르지 않음(목표마다 부르면 비쌈). 보고판을 못 읽어도 계획은 보임.
- 인생 덩어리 · 방향 문장 + 영역(이름·모습). 숫자 칸 없음. 비었으면(방향·영역 없음) 「아직 세운 방향이 없어요 …」. 손으로 고치는 칸은 두지 않음 — 인터뷰로만(O-03 「사용자는 고치기만」은 인터뷰 초안에서).
- 인터뷰 화면 · 들어오면 GET /plan/interview(확정 안 한 마지막 것)를 이어 감, 없으면 시작 단추 셋(처음부터 all · 인생만 life · 올해 목표만 year). 질문 칸: 영역은 보기 칩(여러 개) + 직접 적기(쉼표·、·/·줄바꿈), 세는 법은 「맞아요」(answer true) 또는 「바꿔 주세요」(글), 나머지는 글. 빈 답은 보내지 않음. 답에 questionId 를 같이 보냄(core 409 conflict 막기). 진행 표시는 「N번째 질문」(전체 수는 영역을 고른 뒤 늘어나서 n/m 을 쓰지 않음).
- 인터뷰 초안 · 방향(textarea)·영역(이름·모습, 빼기)·올해 목표(글, 빼기)·상한 넘음 표시. 더하기 칸은 두지 않음(다시 하려면 새 인터뷰). 「확정」 = 고친 칸만 PATCH draft(범위 밖 칸은 안 보냄 — core 400) → POST confirm. 글을 바꾼 목표는 measure 를 빼서 보내 core 가 다시 초안(화면에 「확정할 때 세는 법을 다시 잡아요」) — 확정 전에 다시 확인받지 않음(가설: 바뀐 세는 법은 계획 탭 목표 title·돌아보기에서 보임).
- 확정 뒤 · 「확정했어요」 + 「계획 보기」(#/plan). 인생 덩어리는 다음 GET /api/plan 에서 채워짐.
- 대화 시트·비서 도구로 인터뷰 열기 · 이번엔 없음(U33 이 미룬 것 그대로).

## U41b(2026-12-08) — 설정 안 소식·대화 통찰 화면

- 소식 자리 · 설정 안 새 묶음 「소식」(#/settings/news, 첫 화면 「모든 설정」에서 기억 다음) · 모모 #/news 화면이 OTTO 에는 탭이 아니라 설정 안(NOTES 모모 23행 「소식·기억은 설정 안」). 묶음이 제 자료를 읽는다(settings-news.tsx NewsPanel: GET /api/otto·/api/approvals?status=pending·/api/cc/sessions·/api/status).
- 옮긴 것 · news-feed(.ts/.tsx)·news-waiting·news-feed.test(소식 카드 계산·첫 그리기·가로 카드). glance 의 actionItems·untilShort 는 U35a 가 glance 를 다시 짜서 news-feed.ts 로 옮김(ActItem 포함), actParts·trustRow·approvalCardHash 는 cc-screen/approval-parts.ts, 대화 줄기·답은 otto-chat.tsx.
- 이미 있던 것 · insights-view·insights.ts·insights.test 는 U13·U43 에서 이미 #/heard 아래(talks-view)로 옮겨져 있어 다시 옮기지 않고 #/heard/talks 가 열리는 시험만 더함.
- 안 옮긴 것 · 모모 news-feed.test 의 「대화 오른쪽 이 대화 칸(ConvSide·madeIn)」 시험 — OTTO 에는 대화 주소·오른쪽 칸이 없고 대화 시트(U18)가 맡는다.
- 갈 곳 없는 승인 · 모모는 다른 대화의 승인이면 #/c/<id> 로 갔지만 OTTO 에는 대화 주소가 없어 가로 카드가 갈 곳 없음(누르면 아래 목록을 편다). 줄의 기본 갈 곳은 #/settings/news.
- 「이걸로 대화」 · continueReport 로 새 대화를 만들고 대화 시트 열기 이벤트(openChatSheet {threadId})를 낸다.
- (닫음, F1-6) 알림 주소 · core push 가 아직 내는 #/news 는 nav.ts 가 #/today 로 옮겨 적는다(바꾸지 않음). 소식 알림이 설정 안 소식으로 가야 하면 core 알림 주소와 nav 옮김을 함께 바꿀 것.

## U44(2026-12-08) — 들은 것 탭 2: 첫 화면 개편·명령 결과 되돌리기·회의록 권함·후보함

- 첫 화면 자리 · `#/heard`(날짜 없음)만 새 첫 화면(apps/web/src/heard/heard-home.tsx HeardHome). `#/heard/talks/day/<날짜>`는 U43 TalkDayView 그대로 · frame 「들은 것 탭 첫 화면」만 다시 짜는 범위라서. U43 의 「days 404 → 모든 대화로 물러남」은 첫 화면에서 쓰지 않는다(오늘 대화는 있는 API 로 읽음).
- (닫음, F1-4) 오늘 대화 목록 API · 새 core 목록 API 를 만들지 않고 GET /api/insights/talks?from=<오늘>&to=<오늘>(U14 — 대화 묶음 정리 목록)을 쓴다. 줄은 talk-lines.ts talkWhen·talkLine, 누르면 #/heard/talks/<묶음 번호> · 대화 상세·후보함·회의록이 모두 같은 묶음 번호를 쓴다. /api/talks/days·cards(모모 talk-cards)는 계속 없음(U43 열림 줄 — 날짜 화면은 여전히 물러남 동작).
- 듣는 중 판단 · ① 이 기기 폰 마이크 on·busy·starting ② /api/g2/live 기기의 micOn≠false 이고 마지막 소리가 30초 안 ③ /api/today g2.state=listening 가운데 하나 · core today.ts g2Brief·g2-live.ts micText 와 같은 30초 기준. 첫 화면은 /api/g2/live SSE 를 늘 붙인다(core 는 보는 사람이 있을 때만 내보냄 — 열려 있는 동안만).
- 듣는 중 화면 · 「지금 듣는 중 — 실시간 전체 보기」 줄 · 폰 마이크 단추(켜져 있을 때 — 멈추기·대체) · 자막 끝 6줄(CAPTIONS_SHOWN)+말하는 중 · 요점(recap·지금 상황) · 힌트 끝 2개. 자막 전체·회의록 스위치·영어 답 표현은 #/heard/live(모모 그대로) · 첫 화면은 한눈에, 깊이는 실시간 보기에.
- 켜기 단추 · 기기 고르기(안경·폰·바깥 마이크, 마지막 고른 것 localStorage otto.heard.mic, 처음은 안경) + 「켜기」. 폰은 이 기기 마이크를 바로 켜고(phoneMic.start), 안경·바깥 마이크는 웹에서 켤 길이 없어 기기 칸(#/heard/device — 연결·연결 번호 허용)으로 간다 · 안경 마이크는 플러그인이, 바깥 도구는 그 도구가 켠다(모모 docs/external-mic.md). 웹에서 기기에 「켜」를 보내는 규약은 없음 — 만들면 같은 단추가 그 API 를 부르게.
- 명령 결과 띠 · 오늘(한국 날짜) 명령만, 듣는 중이든 아니든 보인다(GET /api/commands?limit=30 + 버스 command.run) · core 결과 알림 주소가 /#/heard 라 알림을 눌러 들어오면 듣기가 꺼져 있어도 되돌리기가 보여야 한다. 되돌리기는 done·reversible 만, 누르는 중 같은 번호 두 번 부르지 않음(core 도 한 번만 받음).
- 회의록 권함 · 「회의 같은 대화가 N분째예요, M명」 + 단추 「회의록 쓸까요?」(누르면 POST /api/heard/meetings/:groupId/accept 한 번 — 화면도 같은 묶음 일을 두 번 안 부름) · 「괜찮아요」(dismiss). 처음 열 때 GET /api/heard/meetings 로 진행 중 권함을 채운다.
- 끝나면 프로젝트 권함 확인 · 버스 meeting.ended {projects} 가 오면 「회의가 끝났어요. 어느 프로젝트에 붙일까요?」 + 권한 프로젝트 단추 · 「안 붙임」. 고르면 POST /api/talks/:groupId/project, 안 붙임은 API 없이 화면에서만 닫음(core 에 「안 붙임」 상태가 없음 — 프로젝트 없는 대화는 들은 것에만). 다시 열면 12시간(ENDED_SHOWN_MS) 안에 끝난, 회의록을 켠, 프로젝트를 아직 안 고른 회의만 다시 보인다 · 하루 지난 것까지 매번 묻지 않게. 권함이 없으면(projects 빈) 묻지 않는다.
- 대화 상세 후보함 · #/heard/talks/<번호> 상세 아래에 TalkCandidates(GET /api/talks/:id/candidates — 모든 상태, U35b CandidateBox). 출처 줄은 켜 둔다(U35b 주석의 「상세에서는 끔」 대신) · 완료 기준 「후보 줄마다 출처 대화 한 줄」, 묶음 안 대화가 여럿일 수 있어 몇 시 대화인지가 쓸모 있다. 버스 candidates.changed 가 오면 다시 읽는다.
- core 이벤트 받기 · App 의 /api/events 연결에 heard/core-events.ts coreHandlers(command.run·meeting.suggest·meeting.accepted·meeting.ended·talk.project·candidates.changed)를 펼쳐 넣고 window "otto:core" 로 알린다(heardEvent 와 따로) · 자료(data)를 그대로 넘겨야 해서. talk.project 는 기존 bumpProjects 와 함께 부른다.
- core 바꿈(작게) · 버스 command.run 자료에 threadId·createdAt 을 더함 · 대화 시트가 「자기 대화에서 나온 명령」만 고르고, 첫 화면이 오늘 것만 보이게. 새 칸만 더해 받는 쪽 옛 코드는 영향 없음.
- 입력칸·대화 시트의 「오토야 …」(U29 「어느 쪽을 입력칸이 쓸지는 U44」) · 시트가 열릴 때 글이 「오토야」로 시작하면(isWakeText — core WAKE_HEAD 의 한글 꼴: 오토야·오토 야·오토아·오토님, 앞 「어」 허용) 먼저 POST /api/commands {text, via:"input", wake:true}. 읽었으면(done·undone·asked·failed·read·nothing) 대화를 만들지 않고 결과 몸(보낸 글 · 결과 줄과 「되돌리기」 · 읽기 답 · 「대화로 이어 가기」 = 빈 새 대화). unknown·agent·API 실패면 그 글을 대화로(core api/chat.ts 가 wake 턴 — 쓰기 바로 실행) · 흔한 말은 모델 없이 빠르고, 나머지도 같은 판단. 대화 안 입력창에서 「오토야 …」를 보낸 것은 규칙을 거치지 않고 그대로 대화 턴(wake) — 그 턴에서 바로 실행된 명령은 command.run(threadId = 이 대화)으로 대화 위 결과 줄(최근 5개)에 붙는다.
- 서비스 워커 · public/push-sw.js 가 payload actions(최대 2개)를 알림 단추로 달고 data.actions 에 post 를 남긴다. notificationclick 의 event.action 이 그 동작이면 post 를 POST(credentials same-origin)로 부르고, 성공하면 창을 열지 않음 · 실패(로그인 만료·서버 안 닿음)면 알림 주소(/#/heard)를 연다 — 거기 결과 줄에서 다시 누를 수 있다. 같은 출처 /api/ 아래 주소만 부른다. 되돌림 알림(「되돌렸어요 — …」)은 core 가 따로 보낸다(U29).
- (가설) iOS 홈 화면 앱 · iOS Safari 웹 푸시는 알림 동작 단추를 그리지 않는 것으로 안다(확인 안 함) — 그때는 본문을 누르면 들은 것 첫 화면의 명령 결과 줄로 가서 되돌린다. 실기기에서 확인할 것.
- (닫음, F1-4) 「할 일로 올리기」(/api/insights/talks/:id/todos/:n — Google 할 일 승인 카드) · U27 은 「U44 가 후보함으로 바꾸면 지운다」고 했으나 대화 상세는 아직 insights-view TalkInsightDetail(모모 그대로)이 그 단추를 그린다. 이번 단위는 상세 아래에 후보함을 더하는 데까지 — 단추와 경로를 지우는 것은 대화 상세를 다시 짤 때(후보함만 남기고 지움, U14 시험 함께 고침).
- (닫음, F1-4) talks-view 의 「나날로그가 열릴 때 「모모에서 온 후보」」 문구 · 모모 talk-cards 카드 상세(TalkOpenCard)에서만 쓰이고 OTTO core 에는 cards API 가 없어 그려지지 않는다 — 카드 상세를 지울 때 함께.

## U36b(2026-12-08) — 계획 탭 2: 돌아보기 화면

정해 둔 기본값(사용자에게 묻지 않고 정함 — advisor 검토에서 판단받는다):

- 자리 · 웹 `apps/web/src/plan/{review-api.ts, review-view.tsx, review.css, review.test.tsx}`, PlanSpace 의 review 갈래가 ReviewScreen 을 연다(주소 `#/plan/review/<week|month>/<시작일>`, 시작일 없거나 모르는 층이면 week). core 는 건드리지 않음(U32 API 그대로).
- 차례 · 한 것 → 못 한 것 → 다음 주(달) 목표 제안 → 안 닿은 짚기(OTTO 줄) → (월만) 보관 권함 → 알게 된 것 → 한두 마디 + 끝내기.
- 못 이룬 목표 단추 · core 가 준 choices 만 보임(셀 수 없거나 이하 목표는 줄이기 없음), 권하는 것은 primary 단추 + 「권함」 글. 이어가기·내려놓기는 누르면 바로 API. 줄이기는 칸이 열리고(기본값 = 초안 shrinkTo) 「이 값으로 줄이기」를 눌러야 API(1 이상 정수, 목표보다 작아야 단추가 켜짐).
- 고른 뒤 · 단추 대신 「고른 것: …」 글(한 번 고르면 못 바꿈 — core 409 규칙). 응답의 review 로 화면을 통째로 바꿈.
- 알게 된 것 · 저장 단추 → save API, 저장했으면(factId 또는 decisions.learnings) 「저장했어요」.
- 끝내기 · 한두 마디(비면 보내지 않음, trim)와 함께 finish API. 끝난 돌아보기는 단추가 막히고 「계획 보기」 링크.
- 보관 권함 · 줄만 보임(보관은 하지 않음 — 보관은 프로젝트 방 API). 누르는 단추 없음.
- 오늘 띠·덩어리 머리의 「돌아보기」 링크는 U35a·U36 에서 이미 같은 주소로 달려 있어 이 단위는 화면만 채움.

## U49(2026-12-08) — 바꿔치기 runbook·dry-run·전체 점검

- runbook 순서 · docs/cutover.md 는 migration.md §5.2 순서에서 둘을 옮김: Keychain 을 이어받기 앞으로(기록·보관함 가져오기가 otto-nanalog-oauth-*·otto-vault-key 를 읽음), 할 일 가져오기를 Google OAuth 뒤로(Google 할 일은 OTTO 본 연결 grant 로 읽는데 그 grant 는 OTTO 설정에서 새로 연결해야 생김) · 그대로면 가져오기가 열쇠 없이 실패한다.
- DNS · runbook 은 대시보드에서 CNAME(`<터널 ID>.cfargotunnel.com`, Proxied)을 만들라고 적고 `cloudflared tunnel route dns` 는 쓰지 말라고 적음 · 모모 D-04: 이 맥 cert.pem 이 다른 존에 묶여 엉뚱한 레코드를 만든 적이 있다.
- otto-api Access · Access 앱을 두지 않는다(경로별 Bearer·일회용 state). 모모의 /relay 서비스 토큰 Access 앱도 OTTO 에는 필요 없음 · OTTO relay 는 127.0.0.1:8802 직접(모모 D-13 과 같음).
- Keychain 꼴 · 짝 표에 「글」(값 그대로 — run-core.sh·opencode-serve.sh·accounts.ts 가 security -w 로 읽음)과 「b64」(core KeychainSecrets) 칸을 둠. 옮기기는 Keychain 글자를 풀지 않고 그대로 `printf … | security -i`(copy_kc) — 모모도 같은 꼴(계정만 momo). otto-aside-openrouter 만 꼴이 달라 node 한 줄(KeychainSecrets.set). 처음 계획 §5.4 의 otto-opencode 는 코드 이름 otto-opencode-server 로 바로잡음.
- 안경 · 「기기 토큰 그대로」는 kv g2.devices 해시를 이어받는다는 뜻. 새 패키지(app.akadia.otto)가 저장소를 따로 쓰면 첫 연결에 4자리 번호가 한 번 뜰 수 있다고 runbook 에 적음(가설 — 실제 Even Hub 저장소 동작은 바꿔치기 날 확인).
- opencode·herdr · 모모 LaunchAgent(app.momo.opencode·com.akadia.herdr·herdr-attach)를 그대로 두고 OTTO 는 같은 opencode 주소(127.0.0.1:4096)에 붙음. com.akadia.otto-opencode 템플릿은 나중에 모모를 걷을 때. (2026-12-10 opencode 기능을 지워 끝난 항목 — decisions O-21.)
- dry-run Google · 언제나 가짜(합성 나날로그·할 일) — 사용자 사본 모드에서도. 실제 Google 미리 보기는 각 가져오기 스크립트의 기본 --dry-run · 「바깥 네트워크 0」 조건과 맞추고, 사본 모드가 Keychain 을 읽지 않게.
- dry-run 네 스크립트 · 임시 OTTO data 에 `--apply`(각 스크립트 자체 --dry-run 이 아니라) · 그 DB 로 서버를 띄워 가져온 줄이 API 에 보이는지까지 보려고. 임시 폴더는 끝나면 지움(--keep 이면 남김 — core.log·otto.db 확인용).
- dry-run 사용자 사본 · `--momo-db` 는 ~/Projects/momo/data/ 안 파일이면 거절(사본만). `--momo-data` 를 안 주면 빈 폴더(사본 DB 옆 폴더를 통째로 세지 않게).
- dry-run 서버 환경 · 부모 process.env 를 물려주지 않음(PATH 만) — CLAUDE_CODE_OAUTH_TOKEN 등이 새지 않게. HOME·TMPDIR·OTTO_VIDEO_BLOG_DIR·OTTO_CLAUDE_PROJECTS 를 임시 폴더로, OTTO_ASIDE_BIN=off·OTTO_OPENCODE_URL=off·OTTO_G2_SOUND=off(실제 로컬 서비스·홈 폴더에 닿지 않게). Access 는 OTTO_TEST_MODE=1 + OTTO_ACCESS=off.
- 바깥 막기 · dry-run/no-network.mjs: fetch·net.connect·net.createConnection·tls.connect·http.Agent.prototype.createConnection(http 는 모듈을 읽을 때 net.createConnection 을 잡아 둠). 허용은 127.0.0.1·localhost·::1 의 띄운 세 포트뿐(다른 로컬 포트도 막음). 유닉스 소켓은 지나가게 두고 kind ipc 로 적음(통과 조건에서 뺌).
- 끄기 · 세 포트를 lsof 로 찾은 PID 가 띄운 자식 PID 와 같을 때만 SIGTERM(8초 뒤 그 PID 에 SIGKILL), 다른 PID 면 끄지 않고 오류. 확인 API 에 /api/records/apps·/api/todos 를 더함.
- momo-coverage 규칙 · 차례 = 경로(이름 바꿈 표 RENAMES + momo→otto) → §2.1 → 같은 꾸러미 같은 파일 이름 → 빠짐. §2.1 을 이름 일치보다 먼저 봐서 다시 짠 파일(home-view 등)을 「옮김」으로 세지 않는다. 소스 목록은 파일 시스템을 걷는다(git 아님 — 모모 저장소에 git 명령을 쓰지 않으려고), 점 폴더·node_modules·dist·dist-remote·coverage·build 제외.
- §2.1 다시 씀 · 패턴을 모모 저장소 기준 전체 경로로(옛 `today-model.ts`·`glance.ts`(웹)·`g2/talk-cards.ts` 는 실제 자리와 달랐다), 시험 파일도 맞게 `*` 로. 더한 줄: api/talks·api/glance·mock/·session-detail/manage·하루 정리 초안(nanalog-view 등)·Google 데이터 층 화면 부품·그래프·Google 흐름 시험·herdr-attach-once.py — 모두 앞 단위 open-items 에 「옮기지 않음」으로 이미 적힌 것. 이름 바꿈 표: records-space.css·delete-queue(U37a 적어 둔 것), diary feed → diary-model, videos.ts → videos-model, custom-app·vault·media 시험 → extra-screens.test, api/tasks → api/aside, projects.ts → projects/service.ts, nanalog/lib → scripts/cutover/nanalog-read, nanalog/ → records/.
- 결과 칸 · migration.md §2·§6 표에 「결과(U49 확인)」 칸. §2 는 줄마다 대표 파일이 OTTO 에 있는지 보고(스크래치 스크립트) 옮김/다시 짬/안 옮김과 자리를 적음, §6 은 결정마다 시험·모듈 근거.
- grep 시험 자리 · scripts/cutover/cutover-doc.test.ts(launchctl bootstrap/load·cloudflared tunnel route — .md 제외, 규칙 시험 두 파일 제외). 명령 이름은 시험 안에서 조각을 이어 만든다 · apps/core/src/repo-rules.test.ts 가 scripts/ 도 훑어 시험 글자에 걸리기 때문.
- (닫음 — F1-8) apps/g2/src/main.ts 의 `VITE_MOMO_G2_URL`·`__momoServer` 이름이 모모 그대로 · 기본 주소는 otto-api 라 바꿔치기에는 문제 없음. 이름 바꾸기는 안경 단위가 할 때.

## F1-1(2026-12-08) — 계획 탭: 목표 고치기·지우기·내려놓기, 인생 손 고침, 다가오는 해 목표

정해 둔 기본값(사용자에게 묻지 않고 정함 — advisor 검토에서 판단받는다).

- 바로잡음 · U36 「인생 덩어리 … 손으로 고치는 칸은 두지 않음 — 인터뷰로만」은 vision 「사용자가 고친다」·frame 「틀리면 고친다」·O-17 과 어긋나 이 단위에서 뒤집었다. 인생 덩어리에 「손으로 고치기」(비었으면 「직접 쓰기」)를 두고 PUT /api/plan/life 로 통째 저장. 인터뷰 단추는 그대로 둔다.
- 목표 고치기 자리 · 목표 줄 오른쪽 연필 단추(아이콘만, title 「<목표> 고치기」) → 줄 아래 고치기 칸. 한 번에 한 목표만 연다(화면 상태 edit 하나).
- 고치기 칸 · 글(한 줄) · 세는 법 한 줄(지금 설명) · 목표 숫자(셀 수 있을 때) · 「셀 수 없음(체크로)」↔「다시 세기로」 · 위 목표 칩(바로 위 층의 진행 중 목표 + 지금 묶인 것, 누르면 묶기·다시 누르면 풀기) · 「저장」「그만」「내려놓기」「지우기」. source·거르기를 바꾸는 칸은 두지 않음(U36 더하기와 같은 규칙 — 글을 다시 쓰면 초안이 다시 잡는다).
- 글을 고치면 · 「저장」 대신 「세는 법 보기」 → POST /plan/measure/draft(그 목표 층) → 확인 줄 「OTTO 글이 바뀌어 다시 잡았어요. 이렇게 셀게요: …」(숫자 고치기·체크로) → 「맞아요」 때만 PATCH {text, measure(바뀌었으면), parentId(바뀌었으면)}. 글이 바뀌면 옛 세는 법이 그 글과 안 맞을 수 있어 확인 없이 저장하지 않는다(완료 기준 「글이 바뀌면 세는 법 다시 확인」). 앞뒤 빈칸만 바뀐 것은 바뀐 것으로 보지 않음(core 도 trim).
- 보내는 몸 · 바뀐 칸만(plan-model editPatch). 아무것도 안 바뀌었으면 API 를 부르지 않고 칸을 닫는다.
- 내려놓기 · 확인 없이 바로 PATCH {status:"dropped"} — 지우는 것이 아니라 기록이 남고(돌아보기·목록 status=dropped), 한눈(active·done)에서만 빠진다. 되살리는 단추는 이번엔 없음(GET /plan/goals?status=dropped 로는 보임 — 써 보며 필요하면 더함).
- 지우기 · 두 번 누름: 처음 누르면 「지우면 되돌릴 수 없어요. 묶인 할 일은 떼어져요. 한 번 더 누르면 지워요.」 + 단추 글 「정말 지우기」, 다시 누르면 DELETE. 글을 고치면 물음은 풀린다. 브라우저 confirm 창은 쓰지 않음(DOM 없는 시험·폰 앱 모양).
- 실패 · 고치기·내려놓기·지우기 API 가 실패하면 칸을 그대로 두고(바쁨 풀기) 앱 오류 알림(onError).
- 인생 손 고침 칸 · 방향(textarea) + 영역(이름·모습 입력, 빼기, 「영역 더하기」 — 12개까지, core 상한). 숫자 칸 없음(core LifeSchema strict 그대로). 저장 몸은 글을 다듬고 이름·모습이 모두 빈 줄은 뺀다. 모습만 있고 이름이 빈 줄이 있으면 「영역 이름을 적어 주세요」를 보이고 저장 단추를 막는다(core 400 을 미리).
- 다가오는 해(core) · GET /api/plan 에 upcoming: { year?: {period, goals, cap, count, overCap} }. year 는 그 날(기본 오늘 KST)이 12월이거나, 다음 해 year 목표(active·done)가 이미 있을 때만 준다 · 연말 인터뷰(U33 — 12월이면 다음 해)가 만드는 목표가 「올해」에 안 보이던 빈 곳(O-08 「2027 계획」). 12월에는 비어 있어도 주어 화면이 다음 해 목표를 손으로 더할 자리가 된다. 다음 해 월·주 목표는 넣지 않음(인터뷰가 만들지 않고, 12월에 1월 목표를 미리 세우는 흐름은 아직 없음).
- 다가오는 해(화면) · 덩어리 차례 이번 주 → 이번 달 → 올해 → 「2027년」(core 가 줄 때만) → 인생. 머리 글 「2027년」 + 작은 글 「다가오는 해」, 개수 없음, 돌아보기 단추 없음(돌아보기 API 가 주·달만). 처음 펼침은 주 + (다가오는 해에 목표가 있으면) 다가오는 해 — 인터뷰 확정 뒤 「계획 보기」로 오면 바로 보이게. 더하기는 층 year + date 그 해 1/1. 목표 고치기·내려놓기·지우기는 다른 덩어리와 같다.
- 건드리지 않은 것 · plan/measure.ts·modules/plan.ts·plan/interview.ts(F1-2·F1-3 몫), 오늘 탭 사다리(levels 만 읽음 — upcoming 은 안 봄).

## F1-2(2026-12-08) — 세는 법 규칙: 「쓰기」는 지출 아님·N편 글·일기 매일

- 지출 source 는 금액·「원」·지출 낱말(지출·소비·식비·아끼·절약·용돈·생활비·돈, 「교통비」 같은 「범주+비」 꼴)이 있을 때만. 「쓰기」만으로는 지출이 아니다. 범주 낱말(건강·생활·교통 등)만으로는 지출이 아니고, 지출로 정해진 뒤 filter(category)로만 쓴다 — 「건강을 위해 운동 4번」은 운동.
- 「N편」+글·영상·블로그 낱말 → videos count. 일기·책 낱말이 먼저 이긴다.
- 「일기 매일 쓰기」는 숫자가 없으면 층의 날수: 주 7 · 달 30 · 해 365 (달·해는 근사 기본값).
- 러닝 거리 합(「20km」)은 workout source 가 count 만 받쳐(sum 없음) 규칙이 못 읽고 check 로 떨어진다. 거리 sum 은 workout source 에 field 를 더하는 별도 단위에서. (F2-2 에서 닫음 — workout source 에 sum·field, F2-2 칸)

## F1-3(2026-12-08) — 비서 도구: 목표·돌아보기·후보함·기록 읽기

근거 코드: apps/core/src/plan/tools.ts, 시험: apps/core/src/modules/plan-tools.test.ts.

- 묶음 자리: 목표는 새 묶음 `plan`(modules/plan.ts registerTools), 돌아보기 읽기 `review_read` 는 modules/reviews.ts 가 `plan` 묶음에 addTools, 후보함은 새 묶음 `candidates`(modules/candidates.ts), 기록 읽기 `records_read` 는 modules/record-lines.ts 가 `records` 묶음에 addTools. 모두 setup 에서 등록만(agent.core() 안 부름), runtime.ts 는 아무것도 새로 import 하지 않음.
- 목표 쓰기(goal_add·goal_update·goal_drop) = **direct**(승인 카드 없음). 까닭: OTTO 자신의 DB(O-15)이고 records 묶음 record_line 과 같은 판단, 결과 글 + 되살리기가 안전장치. 감사 로그는 PlanStore 가 actor `agent` 로(plan.goal.create·plan.goal.update). 「사용자가 하자고 했을 때만 부름」은 안내 글로.
- goal_drop 은 지우기가 아니라 status `dropped`(목록·상한에서 빠짐). goal_update status=active 로 되살린다. 지우기(remove) 도구는 두지 않음 — 지우기는 화면에서.
- goal_update 가 바꾸는 칸: text·target(셀 수 있는 목표의 목표 수 — 세는 법 나머지는 그대로)·status(active·done 만)·parent_id(""= 떼기). 세는 법 통째 바꾸기·carried/shrunk 는 화면·돌아보기 몫.
- goal_add 는 세는 법을 받지 않고 PlanStore 초안(규칙 → 모델 → check)을 그대로 쓴다. 결과에 세는 법 한 줄·상한 넘음을 알린다.
- 돌아보기는 읽기만(review_read): 끝낸 돌아보기면 저장된 초안·남긴 말, 아니면 build(저장 안 함 — open 을 부르지 않아 plan_reviews 줄이 생기지 않음). 고르기·끝내기 도구는 두지 않음(화면 #/plan/review/<level>/<시작일>).
- 후보함 넣기·버리기 = **write → 승인 카드**(행동 candidates.accept·candidates.drop, 정책 기본 ask). 까닭: 넣기는 할 일을 만든다(todos 묶음 todo_add 가 카드) / 버리기는 되돌리는 길이 없다. reversible 은 선언하지 않음 → 「오토야」로 불러도 확인 카드.
- records_read(비서판)는 MCP records_read(mcp/otto-tools.ts)를 그대로 감싸 JSON 글로 돌려준다. 가계부를 from·to 로 읽으면 `spend`(통화별 지출 합계·범주별, kind=expense 만, 최대 5,000줄 — 넘으면 capped)를 붙인다(「이번 달 식비 얼마야?」).
- 보관함: 레지스트리 앱이 아니라 records_read 로 읽히지 않는다(값은 vault_read 만 — 감사 vault.read 유지). 시험이 app=vault 오류·vault.read 0줄을 본다.
- 계획 인터뷰는 도구 없이 안내 글에 주소 `#/plan/interview` 만.

## F1-4(2026-12-08) — 들은 것 대화 화면 정리: 하루 대화 목록 API·「할 일로 올리기」 걷기·모모 카드 잔재 걷기

U43 줄 452(대화 목록 API 없음 → 404 물러남)·U44 줄 922(days·cards 계속 없음)·935(대화 상세 「할 일로 올리기」)·936(talks-view 「모모에서 온 후보」 문구)을 닫는다.

정해 둔 기본값(사용자에게 묻지 않고 정함 — advisor 검토에서 판단받는다):
- 새 경로 이름 · `GET /api/insights/days?limit=N`(대화가 있는 날, 새 날부터, 기본 30·많아야 60 — `{now, minDate, days:[{date,count}]}`) · `GET /api/insights/days/:date`(그날 시작한 묶음 전부, 새 것부터 — `{date, talks: InsightTalk[], prev, next}`, 날짜 꼴이 아니면 400, 보관 기한 밖·빈 날은 빈 목록) · 대화 정리 묶음(InsightsService) 위라서 `/api/insights/` 아래. 모모 `/api/talks/days·day·cards` 이름과 talk-cards 표는 만들지 않았다(`/api/talks/:id/candidates·project` 는 후보함 모듈 그대로).
- 하루 묶음의 「날」 · 묶음이 **시작한** 한국 날짜(목록 /insights/talks 의 from~to 와 같은 기준). 자정을 넘긴 대화는 시작한 날에만 보인다.
- days 는 요약을 부르지 않고(수만 셈), day 는 그날 묶음만 요약을 부른다(list 와 같이 「받은 쪽만」). 모모 카드의 종류(회의·전화·업무…)·제목은 대화 정리에 없어 웹 줄에서 뺐다 — 줄은 시각·길이·한 줄 요약(없으면 상태 글, 흐리게)·힌트 수. 첫 문장도 「오늘 대화 N개를 들었습니다.」까지(종류별 수 없음).
- `#/heard/talks`(nav.ts TALKS_HASH 「모든 대화」) · 날짜별 모든 대화(talks-day.tsx TalkDayView date null — 오늘 또는 가장 최근 날 + 앞 날, 「앞 날 더 보기」·「날짜 고르기」) · 들은 것 첫 화면의 「지난 대화 모두」가 여기로 와서 frame 「하루 대화 기록」으로 읽힌다. 기간·찾기 목록(insights-view TalksList)은 같은 화면의 「찾기」 단추로 그 자리에 연다(nav.ts 를 안 건드리려고 새 주소 없이 — 「‹ 날짜별로 보기」로 돌아옴). TalksList 의 날짜 머리는 그날 화면 링크.
- 날짜 화면의 「최근으로」 · `#/heard`(첫 화면) 대신 `#/heard/talks`(날짜별 모든 대화)로 · 날짜를 오가는 흐름 안에 머물게.
- 대화 상세 `#/heard/talks/<번호>` · talks-view.tsx TalkPage = TalkInsightDetail(대화 정리 상세) + TalkCandidates(후보함)만. 상세의 할 일·약속은 보기만(근거 줄 포함) + 「할 일로 넣을지는 아래 후보함에서 고릅니다(넣기·버리기).」 한 줄. core `POST /api/insights/talks/:id/todos/:n`·InsightsService.proposeTodo·TalksService 의 proposeTask 연결·google connector proposeTask(부르는 곳이 이것뿐)를 지웠다. 상세 응답 todos 의 `approval` 칸도 뺐다(웹 todoAction 과 함께).
- 옛 정리의 `approvalId`(talk-insights TodoItem) · 읽어 보존만 하고 새로 쓰지 않는다(옛 모모 요약을 이어받은 DB 호환 — insights.test 「v1 정리 이어받기」가 보존을 본다).
- 걷은 것(웹) · talks-view 의 카드 상세·카드 목록(TalkOpenCard·TalkFolded·TalkRecord·TalkCardPage, 「나날로그가 열릴 때 「모모에서 온 후보」」·「Google 문서, 「모모 회의록」 폴더」 글) · talks-day 의 카드 편(TalkDayCard·TalkDayDetail·힌트 펴기·종류 딱지·점) · talks.ts 의 카드 계산(보내기·고르기·종류·옛 core 404 문 TalkApiGate/dayGate/talkGate) · talk-refs.tsx 의 RefBubbles·refTurns(카드 근거 말풍선 — SpeakerFace 는 실시간 자막이 써서 남김) · api.ts 의 TalkCard·CardItem·SendTarget·ItemEdit·NanalogHint·TalkKind·TalkHint·TalkDiary·TalkSendResult·talkCards·talkCard·talkSend·talkDismiss·talkUndismiss·proposeTodo, Today 의 talksOpen·talksToday(카드 시절 칸, 쓰는 곳 없음). 파일은 지우지 않아 momo-coverage 빠짐 0 그대로(§2.1·RENAMES 안 바꿈).
- 글자 검사 · talks-view.test 가 apps/web/src·apps/core/src 의 시험 아닌 .ts·.tsx 에 「할 일로 올리기」·`/insights/talks/:id/todos`·`/todos/${n}`·`talks/cards`·「모모에서 온 후보」·「모모 회의록」이 없는지 본다.
- 시험 서버(받은 칸 28830~28833, OTTO_BACKGROUND=off, OTTO_SECRETS=memory, 합성 DB — 가짜 대화 셋)에서 `/api/insights/days` 200(날 둘), `/api/insights/days/<오늘>`·`<어제>` 200(prev/next 맞음), `POST /api/insights/talks/1/todos/0`·`/api/talks/cards` 404, `/api/talks/1/candidates` 200 을 봤다. 끈 것은 lsof 로 찾은 PID 만.

열림(다른 단위 몫 — 이 단위 파일 목록 밖이라 안 고침):
- (닫음, F2-3 — talk.card_updated 줄 지움, candidates.changed 에 heardEvent("talk")) App.tsx 의 core 이벤트 `talk.card_updated` → heardEvent("talk") · OTTO core 는 이 이벤트를 내지 않는다(talk-cards 없음). 대화 정리가 저장될 때의 `g2.talk_summarized` 나 `candidates.changed` 에 heardEvent("talk") 를 붙이면 하루 대화 기록·상세가 저절로 다시 읽힌다 — App.tsx 를 맡는 단위가.
- (닫음, F2-3 — press·TalkPress·시험 지움) google connector `press`(「들은 대화」 카드 보내기 — TalkPress)와 그 시험 · 모모 talk-cards 보내기용으로 OTTO 에서 부르는 곳이 없다. google 커넥터를 정리하는 단위가 지울 것.
- (닫음, F1-1 묶음 합침) modules/index.ts 의 talks 줄 주석 「할 일 올리기는 google 서비스를 쓰므로 둘 뒤」 · 이제 google 을 쓰지 않는다(순서는 agent 뒤면 된다). 모듈 목록은 여러 단위가 한 줄씩 더하는 파일이라 겹침을 피해 안 고침 — 합칠 때 주석만 고칠 것.
- (닫음, F2-3 — 죽은 규칙 걷음, build.test 가 보는 .tk-item__guess·.tks-all 만 남김) talks.css·talks-day.css 의 카드 규칙(.tk-acts·.tk-grp·.tkd-day__dots·.kdot 등) · 그리는 곳이 없어졌다. build.test 가 보는 규칙(.tkl-glass·.tkl-more__btn·.tks-all 등)과 섞여 있어 이번엔 css 를 안 걷음.

## F1-5(2026-12-08) — 확인 카드로 간 명령의 결과 되비치기·「오토야 취소」 30분

- 닫음(open-items 742) · commands 모듈이 버스 approval.updated 를 받아 CommandService.reflectApproval(approvalId)을 부른다. asked 인 run 만 한 번 바꾼다(UPDATE … WHERE status='asked').
  승인 + 실행 성공 → done(decided_by me, result = execResult, reversible 그대로 → 되돌리기·「오토야 취소」 대상), 실행 실패 → failed, 거절·만료·철회 → failed + notice 「거절했어요」(새 상태 없음). 버스 command.run 을 다시 낸다. 감사 로그 actor me(command.executed / command.failed).
  실행 결과가 나온 경우(done·실패)는 알림 엔진으로 결과 알림(done 이고 reversible 이면 「되돌리기」 단추)도 보낸다. 거절·만료는 알림 없음.
- 닫음(open-items 743) · 말 「취소」(undoLast)만 명령 기록 시각(created_at) 기준 최근 30분 안의 done 으로 한정. 그보다 오래된 것만 있으면 「되돌릴 명령이 없어요 — 들은 것 화면에서 골라 주세요」. 알림 단추·API(id 지정)는 한도 없음.
- 기본값 · 30분은 카드 만든 시각부터 센다(카드를 한참 뒤 승인하면 말 「취소」 한도가 이미 지났을 수 있음 — 그땐 알림 단추·들은 것 화면으로).

## F1-6(2026-12-08) — core 알림 주소를 OTTO 꼴로·승인 푸시는 대화 시트로

- 세션 알림 `/#/workshop/session/<호스트>/<세션>`, cc 승인·신뢰 질문 `/#/workshop/approvals`, 구독 한도 `/#/workshop/usage`, 글라스 끊김 `/#/heard/device`.
- 모델 한도 푸시는 `/#/settings/usage`(설정 사용량 묶음) — 기본값, advisor 검토 대상.
- 대화에서 난 OTTO 승인 푸시: `/#/today?thread=<id>`(nav.ts chatThreadHash). 웹 App 이 시작·hashchange 때 읽어 otto:chat-sheet 로 그 대화를 열고 주소를 `#/today` 로 바꿔 적는다(새로고침 때 다시 열리지 않게). 대화 없는 승인은 `/#/workshop/approvals`.
- nav.ts LEGACY(#/approvals·#/t/<id>·#/news → #/today)는 옛 알림·북마크용으로 그대로.
- open-items 286·443·646·917 의 「뒤 단위 몫」은 이 단위로 닫힘.

## F1-7(2026-12-08) — 설정 연결: 운동 자동 가져오기(건강 입구) 줄

- 칸 위치: 새 설정 묶음을 만들지 않고 설정 → 연결의 「연결된 서비스」 띠(Google·MCP 줄 옆)에 줄 하나(`settings-health.tsx`). 묶음 요약(settings-groups)은 그대로.
- api 호출은 `health-ingest-api.ts` 한 곳(api.ts 안 건드림). 단추 일은 순수 함수(`makeHealthToken`·`closeHealthIngest`)로 빼 시험.
- 보낼 주소: core 가 path 만 주므로 화면은 `https://otto-api.akadia.app`(core config 기본값 OTTO_PUBLIC_MACHINE_URL 과 같음) + path. 주소를 바꿔 운영하면 화면 상수(`HEALTH_INGEST_ORIGIN`)도 바꾼다(나중에 core 상태 답에 url 을 넣으면 해소).
- 다시 만들기는 토큰이 이미 있을 때 경고 + 「그래도 다시 만들기」 한 번 더. 닫기도 「정말 닫기」 확인.

## F1-8(2026-12-08) — 남은 모모 이름 걷기

- **줄 970 (닫음)**: apps/g2/src/main.ts 의 `VITE_MOMO_G2_URL`·`__momoServer` → `VITE_OTTO_G2_URL`·`__ottoServer` 로 바꾸고 옛 이름도 받는다(새 이름이 먼저). shell.ts 의 `VITE_MOMO_G2_HTTP` 도 `VITE_OTTO_G2_HTTP` 먼저, 옛 이름 받음. 시험: apps/g2/src/otto-config.test.ts. 옛 이름 읽기는 안경 플러그인을 다시 빌드하지 않은 환경 변수 파일을 위한 것 — 정리되면 지워도 된다.
- **Drive 회의록 폴더 기본값(정함)**: 새로 만드는 폴더는 「OTTO 회의록」(`MINUTES_FOLDER`). 내 드라이브 맨 위에 이미 「모모 회의록」(`LEGACY_MINUTES_FOLDER`)이 있으면 그것을 계속 쓴다(`findOrCreateMinutesFolder`, connectors/google/src/drive.ts — drive_create_file 의 folderName 이 MINUTES_FOLDER 일 때). 다른 이름은 그대로 찾거나 만든다. 지금 core 에서 minutes 카드를 보내는 호출은 아직 없다(TalkPress 형식만) — 붙일 때 folderName 에 MINUTES_FOLDER 를 넘긴다.
- **모델 지시의 이름**: hint-recall.ts·hint-info.ts 의 지시문은 `recallSystem(owner)`·`findSystem(owner)` 함수가 되었고, 안경 주인 이름은 `cfg.ownerName`(OTTO_OWNER_NAME, 기본 「사용자」)을 modules/g2.ts 가 넘긴다. 「모모 기억」→「OTTO 기억」.
- **PERSON_HEAD**: 안경 머리글로 그대로 보이는 글자(플러그인 아이콘 열쇠가 아님 — apps/g2 hint.ts 가 head 를 글로 씀)라 `OTTO` 로 바꿈.
- **탭 배지 라벨**: 「모모 승인 대기 N건」→「승인 대기 N건」(badges.ts).
- **규칙 시험**: apps/core/src/momo-name.test.ts — apps/web/src·apps/core/src·connectors 의 시험 아닌 파일, 문자열 리터럴 안 「모모」는 허용 목록(LEGACY_MINUTES_FOLDER·momo.*·momo_*·momo-*·.momo·MOMO_BAND·LEGACY_AGENT_HOSTS·x-momo·memory/facts.ts 불용어) 밖에 없다.
- **(닫음 — F2-1) 사용자 실제 이름이 아직 박힌 곳**: 이 단위는 hint-recall·hint-info·hint-person 의 지시문(과 그 파일 주석)만 설정 이름으로 바꿨다(advisor 고칠 점 반영 — hint-person `personPrompt(…, owner)`, PersonDeps.ownerName 을 modules/g2.ts 가 cfg.ownerName 으로 넘김). 같은 이름이 apps·connectors·packages 의 50여 파일에 남아 있다 — 모델 지시로는 g2/talk-insights.ts·recap.ts·live-notes.ts·reply-phrases.ts·hint-command.ts 등. **후속 단위(F1-8b 「실제 이름 걷기」)를 계획에 잡는다**: 같은 방식(지시문을 owner 받는 함수로, 조사는 g2/josa.ts withSubject)으로 걷고, momo-name.test.ts 같은 grep 시험(시험 아닌 파일 문자열 리터럴에 실제 이름 없음 — 이름 글자는 시험에 박지 말고 설정/환경에서 읽거나 해시로 비교)을 함께 넣는다. 주석의 날짜 인용(「<이름> 2026-10-28」)은 이력이라 그 단위에서 판단.
- **조사**: 지시문에 이름을 채울 때 「${owner}이」 고정이면 기본값 「사용자」에서 「사용자이」가 된다 → g2/josa.ts `withSubject`(끝 글자 받침으로 이/가, 한글 아니면 「이」)를 findSystem·personPrompt 가 쓴다. recallSystem 은 조사 없는 꼴(「(이름)의」·「(이름) 본인이」)이라 그대로.
- **규칙 시험 허용 좁힘**: momo-name.test.ts 허용을 「파일 + 식별자」 셋(cc/tokens.ts LEGACY_AGENT_HOSTS·google drive.ts LEGACY_MINUTES_FOLDER·memory/facts.ts STOP 목록 줄)으로 좁혔다(줄 어디든 stop·momo- 가 있으면 통과하던 것 걷음). 줄 단위 검사라 여러 줄 템플릿 리터럴 안은 못 잡는다 — 2026-12-08 grep 으로 없음 확인.
- **(닫음, F2-3 — minutes 카드 길을 지움) 회의록 승인 카드 글**: apps/core/src/google/connector.ts 의 minutes 카드 상세는 「폴더: OTTO 회의록(없으면 만듦)」인데 실행은 옛 「모모 회의록」 폴더에 넣을 수 있다(승인 글 ≠ 실제 행동). minutes 카드를 실제로 보내는 호출을 붙이는 단위에서 카드 글을 「OTTO 회의록(옛 모모 회의록 폴더가 있으면 그곳)」처럼 맞춘다.
- **mock.html**: apps/g2/mock.html 도 `__ottoServer` 로 바꿈(옛 이름 읽기는 main.ts 에 남음).

## F2-1(2026-12-08) — 모델 지시문·시험 자료의 실제 사용자 이름·신상 걷기(F1-8 열림 줄 「F1-8b」)


정해 둔 기본값(사용자에게 묻지 않고 정함 — advisor 검토에서 판단받는다).

- **지시문 → owner 받는 함수**(F1-8 과 같은 방식, 기본 「사용자」, 조사는 g2/josa.ts `withSubject`):
  `summarySystem(owner, profile)`(talk-insights.ts) · `recapSystem`(recap.ts) · `notesSystem`(live-notes.ts) · `phrasesSystem`·`phrasesPrompt(…, owner)`(reply-phrases.ts) ·
  `questionSystem`·`questionPrompt(…, owner)`(hint-question.ts) · `keypointSystem`·`keypointPrompt(…, owner)`(hint-keypoint.ts) · `gateSystem`·`answerSystem`(hint-command.ts) ·
  `curiousSystem(owner, profile)`(suggestions.ts).
  옛 상수 `RECAP_SYSTEM`·`NOTES_SYSTEM`·`PHRASES_SYSTEM`·`QUESTION_SYSTEM`·`KEYPOINT_SYSTEM`·`GATE_SYSTEM`·`ANSWER_SYSTEM`·`CURIOUS_SYSTEM` 은 지웠다(운영 호출이 기본값 상수를 잘못 쓰지 않게).
  `SUMMARY_SYSTEM` 만 `summarySystem()`(기본 이름·신상 없음)으로 남겼다 — 주석 인용용, 운영 호출(heard/day-view.ts TalkSummarizer)은 `summarySystem(ownerName, ownerProfile)`.
- **넘기는 길**: modules/g2.ts 가 `cfg.ownerName` 을 makeAnswerer·keypointSource·questionSource·commandSource 에, `cfg.ownerName`·`cfg.ownerProfile` 을 G2Service 에 넘기고,
  G2Service 가 RecapTeller·LiveNotesTeller·ReplyPhraseTeller·SuggestionJudge 에 넘긴다. modules/talks.ts·insights-regen-cli.ts 가 TalkSummarizer 에 `ownerName`·`ownerProfile`.
  modules/cc.ts 가 CcService 에 `ownerName`(결정 칸 머리).
- **신상 문장 → OTTO_OWNER_PROFILE**(`cfg.ownerProfile`, 기본 빈 글, 앞뒤 공백 뺌): 대화 정리 지시의 「회사에 다니고 가족과 산다」, 궁금증 답 지시와 「찾아봄」 찾기 지시(hint-info.ts `findSystem(owner, profile)` — advisor 고칠 점 1)의 「IT 개발자이고 AI·주식에 밝은 어른」 세 문장을 코드에서 뺐다.
  값이 있으면 한 줄 「안경 주인(이름)에 대해: <값>」(정리) / 「안경을 쓴 사람(이름)에 대해: <값> 이 사람이 이미 밝은 분야의 기본 용어 뜻풀이도 … none」(궁금증) / 「- 안경을 쓴 사람(이름)에 대해: <값> 이 사람이 이미 밝은 분야의 기본 용어 뜻풀이도 띄우지 않는다.」(찾아봄)로 넣고, 비면 그 줄이 없다.
  찾아봄은 makeFinder 옵션 `ownerProfile` 을 modules/g2.ts 가 `cfg.ownerProfile` 로 넘긴다.
  신상이 아닌 일반 규칙(「병원·정비소·가게에서는 대개 손님 쪽」·「어른이면 다 아는 일상어 뜻풀이는 none」·찾아봄 「일상어 뜻풀이, 방금 말한 것 되풀이는 띄우지 않는다」)은 남겼다.
  hint-info.ts 의 찾을 거리 빼기 낱말 목록(IT 기본 약어)은 지시문이 아닌 코드 규칙이라 그대로 두었다. 값은 사용자가 .env 에 넣는다(.env.example 에 빈 칸·설명만).
  **운영 영향**: 값을 넣기 전에는 궁금증 답이 IT·AI·주식 기본 용어도 풀 수 있다(전보다 힌트가 조금 늘 수 있음) — 바꿔치기 전에 .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 을 채운다.
- **cc 결정 칸 머리**: `decisionHead(owner)` 가 「사용자」 + 설정 이름(정규식 글자 가림)으로 정규식을 만든다. `findDecisions(message, owner)`. 이름을 안 주면 「사용자」 칸만.
- **cc-docs 칸 이름**(packages/shared): `SECTION_NAMES.userDecision`·`current.ask` 에서 실제 이름 칸을 빼고 `ownerSectionNames(owner)` 로 이름 칸을 더한다(「사용자에게 물을 것」은 새로 받음).
  지금 이 두 목록을 쓰는 운영 코드는 없다(시험만) — 쓰게 되면 설정 이름을 넘긴다.
- **apps/g2/scripts/hub.mjs**: 로그인 안내 글의 이름 → 「사용자가」.
- **apps/g2/app.json**(advisor 고칠 점 2): 안경 앱 허브 권한 설명(desc) 두 곳의 이름 → 「사용자의 OTTO 서버」.
- **시험 자료**: 실제 이름이 든 자료 글·제목은 가짜 이름(「가짜민준」·「가짜하나」)이나 「사용자」로. retention.test.ts 의 메모 자료 「…은 부산에 산다」 → 「가짜민준은 가짜시에 산다」.
  g2/service.test.ts 의 실제 계정 꼴 값 두 개(한도 알림 계정) → `fake-acct-a`·`fake-acct-b`.
- **규칙 시험**: apps/core/src/owner-name.test.ts —
  (a) apps·connectors·packages 의 시험 아닌 .ts·.tsx·.mts·.mjs·.js 에서 주석을 걷은 나머지(문자열·여러 줄 템플릿·`${}` 안·정규식 리터럴)에 실제 이름 0건,
  (b) apps·connectors·packages·scripts 의 모든 *.test.ts(x) 전체(주석 포함)에 0건,
  (c) apps·connectors·packages·scripts 의 .json·.html·.plist·.template·.sh 전체(주석 포함 — 화면·설정에 그대로 나가는 글)에 0건. 이름 글자는 시험에 없다 — 한글 글자 줄을 이름 길이로 잘라 소금 친 sha256 을 견준다.
  해시는 가림일 뿐(두 글자 이름은 다 대 보면 풀린다). 주석 걷기는 작은 스캐너(문자열·템플릿·정규식/나눗셈 가르기)로 하고 그 자체 시험이 있다. 범위 밖 폴더도 (a)에서 함께 보지만 지금 0건이라 허용 목록이 없다.
- **주석의 이력 인용**: 이 단위가 고치는 파일(apps/core/src/g2/**, talk-insights.ts, insights*.ts, talk-auto*.ts, cc/decisions.ts, 위 시험 파일들)의 주석만 「사용자」로 바꿨다(조사 맞춤).
  **남긴 곳(닫음, F3-3 — 「사용자」로 바꾸고 시험을 주석까지 넓힘)**: 다른 단위 몫 파일의 주석 — 2026-12-08 기준 시험 아닌 40개 파일(packages/shared/src 15·apps/g2/src 10·apps/g2 README 등 2·apps/g2/scripts 1·apps/core/src 의 agent·api·db·heard·mcp·videos 9·connectors/claude-code 2·apps/web 1).
  모두 .ts·.mjs 등의 주석이나 .md 문서라 (a)·(c) 시험에 걸리지 않는다(화면에 나가는 .json·.html 등에는 남긴 곳 없음). 걷을지는 그 파일을 고치는 단위가 판단.
- **남긴 로마자 값**: facts.ts `OWNER`·db said_by 기본값·시험의 saidBy 값(로마자 이름)은 모모 자료에서 이어받는 저장 열쇠라 바꾸지 않았다(NOTES 2026-12-08 「said_by 사용자 값은 이어받기 때문에 이름을 바꾸지 않는다」). 이름 시험은 한글 이름만 본다.
  apps/g2/README.md 의 테스터 메일 주소도 문서라 이 단위에서 건드리지 않았다(닫음, F3-3 — `<테스터 메일>` 로 가림).

## F2-2(2026-12-08) — 목표 세는 법: 운동 거리·시간 합, 진척 글 숫자 꼴

- workout source 에 agg sum + field(distance·duration). sum 에는 field 가 꼭 있어야 하고, count 에는 field 가 없다(checkMeasure 가 거름). filter kind 는 기존 그대로(run·weight·other, 안 주면 센 종류 전체).
- 단위 기본값 · 거리는 km(저장은 m, 셀 때 ÷1000), 시간은 시간(저장은 초, ÷3600). target 도 같은 단위(50km·4시간). 센 값은 소수 셋째 자리까지 반올림.
- 표시 기본값 · km·시간은 소수 한 자리, **버림**(49.96km 가 「50.0」으로 보여 달성처럼 읽히지 않게). 원은 천 단위 쉼표 + 「원」(「12,000/300,000원」). 횟수·권·편 등은 예전처럼 「3/4」(단위 안 붙임 — 브리핑·중간 점검 글이 뒤에 「번」을 따로 붙이기 때문).
- 규칙 초안 · 횟수 말(N번·회·권…)이 없고 운동 낱말이 있을 때만: 거리(km·킬로·키로)가 있으면 거리 합, 없고 시간(N시간·N분)이 있으면 시간 합(분은 시간으로, 90분 = 1.5). 거리와 시간이 같이 있으면 거리. 「러닝 주 3번 5km씩」처럼 횟수 말이 있으면 횟수가 이긴다.
- 설명 한 줄 · 「러닝 거리 합, 1일~말일, 50km이면 달성」·「운동 시간 합, 월~일, 4시간이면 달성」.
- 웹 plan-model 의 explainWithTarget 은 정규식이 이미 임의 단위를 받아 고치지 않았다(시험만 더함).
- 한 번 분량·페이스(advisor 고침) · 거리·시간 숫자 옆에 한 번 분량 말(씩·매일·날마다·하루·마다·「N일」 — 단 「1일~」「N일부터·까지」 꼴은 날짜라 뺌)이 있거나, 이내·안에 와 거리·시간이 함께 있으면(페이스) 합으로 잡지 않고 예전 길(countOf → 없으면 null → 모델·check)로 보낸다. 「매일 30분 운동」·「러닝 10km 1시간 이내」·「10km 50분 안에 뛰기」 → 규칙 null, 「운동 30분씩 주 5일」 → count 5 · O-04(억지 숫자를 붙이지 않는다). 시험 store.test 「F2-2 규칙 초안」.
- 남은 것 · 걷기·자전거(other)의 거리는 종류를 안 주면 합에 들어간다 — 「운동 거리」 문장이 그렇다는 판단. 러닝만 원하면 문장에 러닝 낱말.
- 남은 것(rhythm 다음 단위가 줍는다) · apps/core/src/rhythm/briefing.ts 293행 근처 주 목표 글이 「${g.remaining}번 남았어요」로 고정이라, 거리·시간 합 목표면 「12.4/20km — 7.6번 남았어요」가 나온다(remaining 이 뺄셈이라 7.600000000000001 같은 꼬리도 가능). 327행 근처 「남은 N」(모델에 주는 이번 주 목표 줄)도 단위·반올림이 없고, 311행 근처 제안 「— 오늘 한 번」도 합 목표에는 안 맞는다. 위 「횟수에 단위를 안 붙이는 이유(브리핑이 번을 붙임)」는 횟수 목표에만 맞는 말 — 합 목표는 plan 단위(km·시간·원)와 소수 한 자리 버림으로 남은 양을 써야 한다. (F3-1 에서 닫음)

## F2-3(2026-12-08) — 들은 것 잔재 걷기: 정해 둔 기본값

- **candidates.changed**: App.tsx 에서 core 가 내지 않는 `talk.card_updated` 줄을 지우고 `candidates.changed` → `heardEvent("talk")` 를 붙인다. 후보를 넣거나 버리면 하루 대화 기록·상세가 다시 읽힌다. advisor 고침: 이 줄이 맨 위 `...core`(HEARD_CORE_TYPES 의 candidates.changed)를 덮어 대화 상세 후보함이 버스로 안 다시 읽혔다 → talk.project 줄처럼 `heardEvent("talk")` 와 `core["candidates.changed"]!(ev, info)` 를 둘 다 부른다.
- **minutes 를 Drive 로 보내는 길: 지운다(추천 기본값)**. 부르는 곳이 없는 모모 talk-cards 보내기 잔재였다. `GoogleConnector.press`·`TalkPress`·그 시험, `MINUTES_FOLDER`·`LEGACY_MINUTES_FOLDER`·`findOrCreateMinutesFolder`, drive_create_file 의 `folderName`(core 만 붙이던 값)과 momo-name.test 허용 줄을 함께 걷었다. 회의록을 Drive 에 남기고 싶으면 모델이 `drive_create_file`(folder_id)로 제안하고 사용자가 승인한다 — 승인 카드 글의 「폴더: …」는 prepare 가 고른 폴더 이름 그대로라 글과 실제 행동이 같다. 옛 「모모 회의록」 폴더 자동 이어받기는 없어진다(필요하면 folder_id 로 고름).
- **css**: talks.css·talks-day.css 에서 tsx 어디에도 없는 클래스가 든 선택자를 걷었다. advisor 고침: 남아 있던 `.tk { … }`(className "tk" 없음)도 걷고 talks.css 머리 주석을 하루 대화 기록 화면 기준으로 고쳤다. 예외는 build.test 가 보는 `.tk-item__guess`·`.tks-all`(닫음, F3-3 — 시험을 살아 있는 클래스로 바꾸고 두 선택자를 걷음).
- **시험**: apps/core/src/heard-leftovers.test.ts — 소스에 `talk.card_updated`·`TalkPress`·`MINUTES_FOLDER` 없음, App.tsx 의 candidates.changed 연결. 글자 고정 대신 처리기 글을 떼어 본다: App.tsx 에서 HEARD_CORE_TYPES 이름을 다시 쓰는 처리기는 모두 `core[type]!(ev, info)` 를 부른다(옛 꼴로 되돌리면 실패함을 확인). 가짜 SSE 동작 시험은 App 이 DOM 없는 시험에서 그려지지 않아 두지 않았다.

## F2-4(2026-12-08) — 프로젝트 저절로 만들기: git 맨 위 폴더(repoRoot)로 묶고 갈린 프로젝트 합치기


- 규약 칸 · HerdrPane·HookEvent 에 선택 칸 `repoRoot`(절대 경로, 1000자), relay hello caps `cc.repoRoot`(CAP_REPO_ROOT, RELAY_CAPS 18개 — 옛 core hello caps 상한 20 안). relay 는 branch 처럼 늘 싣고(옛 core 는 zod 가 칸을 버림 — 예전 그대로), core hub 는 caps 를 알리지 않은 relay 의 repoRoot 를 떼고 받는다(event·herdr·snapshot) · 칸을 「caps 로 알린 때만」 쓰는 규약(NOTES relay 줄, 모모 NOTES 17행)을 받는 쪽 거름으로 지킨다. core welcome caps 는 더하지 않았다(옛 core 에 칸이 가도 버려질 뿐 — 메시지는 그대로 받음, relay.test 「repoRoot(F2-4)」).
- relay 읽기 · apps/relay/src/git-branch.ts readRepoRoot — 브랜치 읽기와 같은 자리(git 명령 없음, BranchCache 10초 기억 재사용). cwd 에서 위로 .git 을 찾아 폴더면 그 폴더, 파일이면 gitdir 의 commondir 가 「<본 저장소>/.git」 을 가리킬 때(worktree) 본 저장소 폴더, commondir 가 없으면(submodule) .git 파일이 있는 폴더, gitdir 줄 없는 .git 파일·저장소 아님은 없음 · 고른 까닭: 저장소 밖에 둔 worktree(…/wt/foo-feature)도 같은 프로젝트로(projectRoot 는 /.claude/worktrees/·/.momo-worktrees/ 꼬리만 뗀다). bare 저장소의 worktree 는 commondir 이름이 .git 이 아니라 그 폴더 그대로. 심볼릭 링크는 풀지 않는다(herdr cwd 와 같은 글자로 비교).
- 세션 상태 · CcSession.repoRoot(connectors/claude-code session-state). 소식에 있으면 그 값, 없는데 cwd 가 바뀌면 지움, 같은 폴더의 칸 없는 소식(relay 의 이름만 다시 보내기 등)엔 그대로 · cc.session_updated 는 repoRoot 가 바뀌어도 낸다. cc_sessions.data JSON 에 실려 이어진다(마이그레이션 없음).
- 쓰는 폴더 · rules.repoTop: projectRoot(repoRoot) 이되 얕은 폴더(isShallowDir — 홈 자체가 저장소인 dotfiles 등)면 안 씀. 워크스페이스 세션의 얕은 폴더(홈 pane)도 안 씀 · 얕은 폴더 규칙(U20 고침)을 그대로 두려고.
- 잇기 · 세션 폴더를 품은 가장 깊은 줄 먼저(직접 붙인 아래 폴더 줄을 살림), 없으면 맨 위 폴더를 품은 줄(저장소 밖 worktree), 그래도 없으면 새 프로젝트를 맨 위 폴더로(이름 = 맨 위 폴더 이름). 워크스페이스로 이은 세션의 새 저장소 줄도 맨 위 폴더로.
- 합치기(joinSplit, observe 때 repoTop 이 있으면) · 같은 호스트에서 맨 위 폴더 아래 줄을 가진 「저절로 만든」(created_by auto) 프로젝트를 맨 위 프로젝트로. 받는 쪽: (host, 맨 위) 줄의 프로젝트 — 저절로 만든 것일 때만(직접 만든 프로젝트면 아무것도 안 함). 맨 위 줄이 아직 없으면 아래 폴더 프로젝트 하나(보관 안 한 것 → 맨 위에 가까운 줄 → 먼저 만든 것)에 맨 위 줄을 붙여 받는 쪽으로, 그 이름이 아래 폴더 이름 그대로인 저장소 프로젝트면 맨 위 폴더 이름으로.
  아래 폴더 줄은 지우지 않고 받는 쪽으로 옮긴다(옛 relay 의 아래 폴더 세션도 같은 프로젝트로). 줄이 다 빠진 쪽만 딸린 줄을 옮기고 보관(지우지 않음 — project_id 참조 유지), 다른 저장소 줄이 남은 쪽은 딸린 줄 그대로·보관 안 함. 감사 project.merge(target = 빈 쪽, detail into·옮긴 줄 수)·project.repo.top. SAVEPOINT 한 덩이(이어받기 run.ts 의 BEGIN 안에서 불려도 됨).
- 손으로 붙인 줄 · project_repos 에 누가 붙였는지 칸이 없어 감사 project.repo.add(target 프로젝트·detail host·path, actor me·agent)가 있는 줄을 「손으로 붙인 줄」로 보고 옮기지 않는다 · 마이그레이션을 더하지 않으려고. 대가: 감사 로그를 지우면(보관 일수) 그 줄은 저절로 붙은 줄로 보인다 — 저절로 만든 프로젝트 안의 줄일 때만 영향.
- 딸린 줄 · project_goal_tags(겹치면 확인한 쪽 suggested=0), plan_tag_seen(겹치면 받는 쪽), 그리고 PROJECT_REF_TABLES = todos·aside_chats·aside_scripts·listen_talk_summaries·listen_meetings·candidates 의 project_id. service.test 가 DB 의 project_id 칸 있는 표 전부와 대조한다(새 표가 생기면 시험이 실패 — 목록에 한 줄). kv projects.oneline.<id> 캐시는 옮기지 않음(하루 안에 다시 만듦).
- 직접 만든 프로젝트를 받는 쪽으로 삼지 않은 것 · 작업 지시 「직접 만든 프로젝트·손으로 붙인 저장소 줄은 건드리지 않는다」대로. 사용자가 맨 위 폴더를 직접 만든 프로젝트에 붙였고 아래 폴더 저절로 만든 프로젝트가 따로 남아 있으면 그대로 갈린 채 — 방에서 그 저장소를 붙여 옮길 수 있다(placeRepo 가 비게 된 쪽을 보관).
- U20 「(알려진 한계) 보이는 순서」 줄은 「(풀림 F2-4)」로 바꿨다.
- (advisor 고침) 워크스페이스 줄 옮기기 · 다른 저장소 줄이 남는 프로젝트에서 옮기는 아래 폴더 줄은 workspace 칸을 비운다(NULL) · 같은 워크스페이스 이름이 두 프로젝트에 걸치면 match() 가 옮긴 줄을 먼저 골라 그 워크스페이스의 다른 저장소 세션까지 받는 쪽으로 갔다(service.test 「옮긴 줄은 워크스페이스를 비운다」). 줄이 다 빠지는 쪽(보관되는 쪽)은 워크스페이스째 합치므로 그대로 둔다.
- (advisor 고침) 안쪽 독립 저장소 · 맨 위 폴더 안쪽에 따로 clone 한 저장소·submodule 은 지금 보이는 세션(sessions())이 그 폴더를 자기 맨 위 폴더로 알려 주면 그 아래 줄을 합치지 않는다(service.test 「안쪽의 독립 저장소」).
  (알려진 한계) 그 저장소 세션이 안 보일 때(끝나 목록에서 빠짐·옛 relay) 바깥 저장소 세션이 오면 저절로 만든 안쪽 프로젝트는 갈린 것으로 보여 합쳐지고, 그 뒤 안쪽 세션도 바깥 프로젝트로 간다 — 줄에 repoRoot 를 저장하지 않아 구분이 안 됨. 되돌리려면 직접 프로젝트를 만들어 그 저장소를 붙인다(손으로 붙인 줄은 합치지 않음).

## F2-5(2026-12-08) — 오늘 띠: 저녁 정리를 정한 시각 전에도 미리 보기

정해 둔 기본값(advisor 검토에서 판단받는다):

- 띠 머리 오른쪽에 작은 바꾸기 단추 하나. 아침 띠에서는 「저녁 정리 미리 보기」, 미리 본 저녁 띠에서는 「아침 브리핑」. 띠 머리 글자는 이름만(개수 없음) 그대로.
- 저절로 바뀌는 기준(정리 시각, 기본 21:30)은 그대로. 바꾸기는 서버에 기억시키지 않고 요청마다(`GET /api/today?strip=evening|morning`) 받는다. 웹은 화면 안 ref 에만 들고, 주기 받기도 그것을 따른다. 탭을 다시 열면 저절로 고른 띠로 돌아간다.
- `TodayStrip.auto`(저절로 고른 종류)를 새로 싣는다. kind 가 auto 와 다르면 미리 보기.
- 미리 보기는 U31 `BriefingService.preview` 그대로 — 모델을 안 부르고, 확정본(final=1)은 덮지 않으며 확정도 안 한다(draft 줄은 briefings 에 생길 수 있음, 시각 전 아침 띠와 같음).
- 아침 제안 단추는 아침 띠에서만. 띠 칸 캐시는 종류·날짜마다 하나(오가도 받아 둔 값 유지).
- 정리 시각 뒤 저절로 저녁일 때도 「아침 브리핑」 단추가 보인다(아침을 다시 보기).
- 단추가 고르는 띠(advisor 고칠 점 반영): 목표 = 보이는 종류의 반대, 그것이 저절로 고른 띠(auto)와 같으면 null(고른 것 지움 → `?strip` 없이 받음). 네 경우 — 아침/아침 → evening, 저녁/아침 → null, 저녁/저녁 → morning, 아침/저녁 → null. 되돌릴 때 값을 남기지 않아야 탭을 열어 둔 채 정리 시각을 넘겨도 저절로 바뀐다(`stripSwapTarget`·`todayLoader`, today.test.tsx).

## F3-1(2026-12-08) — 브리핑·돌아보기 글: 합 목표 남은 양·단위

- **F2-2 「남은 것(rhythm 다음 단위가 줍는다)」 줄은 이 단위로 닫았다** — 그 줄 끝에 「(F3-1 에서 닫음)」 표시.
- 단위·합 여부는 `rhythm/amount.ts` 의 `amountKind(goal.measure)` 가 plan/measure.ts 의 `SOURCES[].unit` 을 다시 써서 정한다(규칙 복사 없음). 횟수 목표(agg=count)는 unit 을 비워 예전 글 그대로.
- 합 목표 숫자는 소수 한 자리 반올림(0.1+0.2 꼴 꼬리 제거), 원은 정수·천 단위 쉼표. 진척 글(`progressText`)은 내림이지만 남은 양·돌아보기 숫자는 반올림(기본값 — 남은 양이 달성 직전에 0 으로 보이지 않게 소수 한 자리 반올림이면 충분).
- 아침 규칙 글: 합 목표 「주 목표 「…」 7.6/20km — 12.4km 남았어요.」, 횟수 목표 「…1/4 — 3번 남았어요.」(그대로). `GoalLine` 에 `unit`·`sum` 추가, `remaining` 은 합 목표면 반올림 값.
- 제안 단추(기본값): 합 목표는 「— 오늘 한 번」 없이 **목표 문장만**(「이번 주 러닝 20km」). 「오늘 조금」 같은 글은 안 만든다(단위에 안 묶이지만 만들어 낸 말이 늘어서). 횟수 목표는 「— 오늘 한 번」 그대로.
- 모델에 주는 이번 주 목표 줄: 합 목표 「남은 12.4km」, 횟수 「남은 3」(그대로).
- 돌아보기: `MissedGoal.unit` 추가. 「알게 된 것」 「7.6km에 그쳤어요 — 지금 속도는 7.6km 안팎이에요.」, 권함 글 「20km는 버거웠어요. 15km로 줄여 이어가요.」(조사: km 는 는·로, 시간·원은 은·으로). 횟수 목표 글은 그대로. 시간 합 목표의 단위는 SOURCES 그대로 「시간」(분 단위 목표는 없음).
- 건드리지 않은 것: 줄인 목표 문장(`shrinkText`)·`shrinkTo` 계산(정수 올림 — 합 목표 소수 목표값은 기존 한계), 웹·css.

## F3-2(2026-12-08) — --accent-text 를 글자색으로 잘못 쓴 곳 (web css)

정해 둔 기본값:
- `--accent-text` 는 「꽉 찬 강조 바탕(--accent·--accent-hover) 위 글자」 전용. 바탕 없이 글자색으로 쓰는 17곳을 모두 `--accent-ink` 로 바꿨다(home·todos·candidates·plan·projects·ledger css). 바탕이 정말 --accent 인 규칙은 없었다(`.today-turn`·`.todo-day.is-on` 바탕은 accent-soft 라 ink 가 맞다).
- `.nlg-in`·`.nlg-line--income .nlg-num` 의 `var(--accent-text, var(--accent))` 폴백은 없앴다(--accent-ink 는 모든 테마에 정의돼 있음).
- color-themes.css 의 별색 테마 모두 밝음·어두움(시스템·수동) 세트에 `--accent-ink` 가 이미 정의돼 있어 값을 더하지 않았다(--accent-text 와 개수 일치를 tokens.test.ts 가 지킨다). 대비 4.5:1 수치 검증은 하지 않았다 — 별도 점검 거리.
- 규칙 시험: tokens.test.ts 가 모든 css 에서 `color: var(--accent-text…)` 규칙에 강조 바탕이 있는지 본다.

확인 방법(화면):
1. 웹을 임시 폴더로 빌드: `cd apps/web && npx vite build --outDir <임시폴더> --emptyOutDir` (apps/web/dist 는 건드리지 않는다).
2. 시험 포트(칸 28810~28819)에서 합성 DB 서버에 붙여 오늘 탭 「후보 N」 줄·「내 차례」 딱지, 계획 탭 OTTO 한 마디, 가계부 수입 금액을 headless Chrome 으로 420px·1280px 에서 본다. 운영 포트 8800/8801 은 띄우지 않는다.
3. 이번에 한 것: 합성 DB 서버 대신 빌드한 css 에 해당 클래스 마크업만 넣은 정적 페이지를 headless Chrome(420px, 밝은 테마)으로 찍어, 「후보 1」·「내 차례」·OTTO 머리·수입 금액이 모두 진분홍(#c40062)으로 보임을 확인했다. 서버를 붙인 전체 화면·어두운 테마는 합칠 때 한 번 더 보면 좋다.

## F3-3(2026-12-08) — 남은 정리: 테스터 메일 가리기·주석의 실제 이름 걷기·죽은 css 두 클래스

글·주석·죽은 css 만 고쳤다(동작 변화 없음). 정해 둔 기본값(사용자에게 묻지 않고 정함 — advisor 검토에서 판단받는다).

- **테스터 메일**: apps/g2/README.md 의 실제 메일을 `<테스터 메일>` 자리표시자로. 시험 자료(connectors/google/src/actions.test.ts)에 있던 실제 꼴 메일 둘(회사 메일·gmail 꼴)도 `guest@x.co`·`owner@x.co` 로. git grep 으로 example·invalid·noreply·x.co·x.com·a@b.com 꼴·패키지 버전(`react@19`)이 아닌 메일 0건 확인(잠금 파일 제외).
- **주석의 실제 이름 이력 인용**: 시험 아닌 39개 파일(.ts·.mjs·.md·.css 의 주석·문서)의 이름을 「사용자」로(조사 맞춤: 이→가, 은→는, 을→를, 과→와). 문자열·식별자·저장 열쇠(facts.ts OWNER·said_by 로마자 값)는 그대로. 날짜 이력(「2026-10-28 사용자 「…」」)은 지우지 않고 이름만 바꿨다.
- **규칙 시험 넓힘**(apps/core/src/owner-name.test.ts): (a) 시험 아닌 소스를 주석까지 파일 전체로, (c) 글 파일에 .css·.md 추가, (d) 저장소 맨 위 .md(README·NOTES·CURRENT)를 새로 본다. 기본값: **docs/ 는 범위 밖**(결정·회의 기록은 이력이라 그대로). docs/ 에 남은 이름은 걷고 싶으면 별도 단위.
- **죽은 css**: build.test.ts 가 보던 `.tk-item__guess`·`.tks-all` 을 지금 하루 대화 화면이 그리는 `.tkd-day`·`.tkd-sheet`(talks-day.tsx)로 바꾸고, talks.css 에서 두 규칙과 「build.test 가 보는 규칙」 주석을 걷었다.
- **닫은 줄**: F2-1 「주석 이력 인용 남긴 곳」·「README 테스터 메일」, F2-3 「build.test 가 붙든 두 클래스 예외」(docs/open-items.md 의 해당 줄에 닫음 표시).

## G1-2(2026-12-08) — 기록 캘린더에 Google 일정·다른 기록 얹기 되살림, 오늘 탭 일정에 기록 일정


### 정한 기본값
- 반복·기간 셈 한 곳 · `packages/shared/src/calendar-repeat.ts`(occurrences·spansIn·spanOn) — 웹 기록 캘린더와 core 오늘 탭이 같은 셈을 쓴다(달력에 보이는데 오늘 탭에 없는 일 막기). 모모 occurrences 처럼 반복 기간 일정은 번마다 같은 길이(전 OTTO 는 반복이면 시작 요일 하루만 — 넓힘, 기존 시험 그대로 통과).
- Google 일정 읽기 길 · `GET /api/calendar/events?from&to`(api/google.ts, google 모듈 web 경로). 기본 캘린더(primary) 하나 — 오늘 탭·안경·브리핑과 같은 곳. 모모처럼 캘린더마다 켜고 끄기는 없음(OTTO 커넥터가 primary 만 읽음 — 여러 캘린더가 필요해지면 calendarList 를 더한다). 승인 없음(읽기).
- 응답 · 늘 200 `{connected, events, truncated, error?}`. 미연결이면 Google 을 부르지 않고 `connected:false`(화면은 기록만 + 「설정 열기」 한 줄 — 오류 아님), Google 오류는 `error` 글(화면은 기록만 + 까닭 한 줄). 범위는 YYYY-MM-DD 양 끝 포함, 62일까지(달력 6주 + 여유), 잘못이면 400. 옛 core·Google 모듈 없음(404)도 화면은 미연결로 본다.
- 날짜 자르기 · core 가 한국 시각(KST)으로 날짜·HH:MM 을 자른다(모모는 기기 시간대). 오늘 탭·브리핑이 모두 한국 날짜라 맞춤. 종일 end.date 는 하루 당김, 자정에 끝나는 일정은 다음 날로 안 넘김, 취소·내가 거절한 일정은 뺌(calendar-pick dropped). 링크는 https 만.
- 받기 개수 · 2500(Google maxResults 상한) — 모모 NOTES 46행(시작 순이라 개수가 작으면 종일 일정이 칸을 채움). 꽉 차면 truncated → 화면 「이 달 뒤쪽 일부가 빠졌을 수 있어요」. 넘는 일이 생기면 pageToken 을 더한다(가설: 1인 기본 캘린더 6주에 2500 은 넉넉).
- 얹는 기록 앱 · 일기(제목, #/records/diary/e/<번호>)·운동(러닝 거리 km·체중 kg·웨이트·그 밖 제목, #/records/workout)·식사(하루 하나로 「식사 N번 · kcal」)·여행(시작~종료, #/records/travel/e/<번호>)·독서(완독일 — 「완독 · 제목」)·직접 만든 앱(정의서 date 칸이 있는 앱만, 날마다 「이름」/「이름 N개」, 앱 색). 가계부·메모·영상 글은 얹지 않음(모모와 같음). 독서는 레지스트리 날짜 칸이 시작일이라 범위 없이 읽고 완독일로 고른다.
- 할 일 마감 · 얹지 않음. 모모는 나날로그 할 일 시트·Google Tasks 를 얹었지만 OTTO 할 일은 기록 앱이 아니라 오늘 탭(O-15). 필요하면 /api/todos 를 같은 길로 더한다(추천: 써 보며).
- 종류 켜고 끄기 · 이 기기 localStorage `otto-cal-hidden`(모모 nanalog-cal-hidden 자리), 일정 기록은 늘 보임. Google 단추는 연결돼 읽었을 때만.
- 고치기 · 일정 기록만 보기 판(고치기·밀어 지우기). 다른 기록은 그 앱 화면으로, Google 일정은 새 창 Google 캘린더로. 새 일정은 기록 캘린더에만(Google 에 넣기는 「오토야 … 넣어」 승인 카드 — 화면에서 Google 로 바로 쓰는 길은 만들지 않음, 모모 saveEvent target 고르기는 옮기지 않음).
- 오늘 탭 「오늘 일정」 · Google 오늘 일정 + rec_calendar 오늘 번(반복·기간 펼침)을 한데 시작 순. 줄마다 `source: "google" | "record"`, 기록이면 `recordId`. 기록 일정은 받아 두지 않고 부를 때마다 DB 에서(시작일 ≤ 오늘 최근 5000줄). Google 을 못 읽어도 기록 일정이 있으면 목록 + errors.events 까닭, 둘 다 없으면 전처럼 null. 웹은 기록 일정에 「기록」 표시(누르면 #/records/calendar)와 까닭 한 줄.
- 시각: 기록 일정 시각은 +09:00 로 만든다(종료 시각이 시작보다 이르면 끝 없음, 종일은 다음 날 0시 끝 — Google 종일과 같은 꼴).

### 남은 것(이 단위 밖)
- 아침 브리핑·일정 전 준비(rhythm/briefing·pre-event)·안경 HUD 는 아직 Google 만 읽는다. 기록 캘린더 일정도 넣으려면 같은 recordCalItems(today/service.ts)를 그 입구에 더한다(추천: 다음 단위 — 브리핑 재료 모양이 달라 범위가 큼). → 브리핑·일정 전 준비는 G2-1 에서 닫음, 안경 HUD 는 G2-1 남은 것
- 화면에서 Google 일정 고치기·지우기 · 없음(읽기만). 모모도 화면에서는 만들기만 했다.


## G1-3(2026-12-08) — 가계부 자산·잔액 화면과 추이 그래프(모모 기능 되살림, O-02)

- 자리 · 웹 `apps/web/src/records/ledger/` — 셈은 `ledger-model.ts`(balanceEffects·accountBalances·nonAccountNames·splitBySign·monthlyBalances·netSeries·changeOver·deltaText·shortWon·monthlyFlows·niceTicks·monthTick), 화면 `assets-view.tsx`(자산 탭 AssetsBody), 그래프 `line-chart.tsx`(여러 선 SVG), css 는 `ledger.css` 에 더함(토큰만). 시험 `ledger-assets.test.tsx` + `scripts/cutover/google-records/convert.test.ts` 대조 한 줄. core 표·API 는 그대로.
- 계정 = 이름 · 계정 표가 없어 거래에서 센다 — 수입은 결제 수단에 +, 지출은 결제 수단에서 −, 이체는 범주(받는 쪽) +·결제 수단(보내는 쪽) −. 가져오기 convert.ts ledgerOf 가 복식 거래를 이 모양으로 넣으므로 나날로그 자산·부채 계정 잔액이 그대로 나온다(convert.test 대조: 자산은 같고, 부채는 부호만 반대 — 갚을 돈이 −).
- 계정이 아닌 이름 빼기(추천 기본값) · ① 지출·수입의 범주로 쓰인 이름(비용 환불 이체 「현금 ← 식비」의 식비) ② 자본 이름 `/기초\s*잔액|자본|이월|개시/`(나날로그 기본 계정 「기초 잔액」은 자본 — 넣으면 처음 잔액만큼 부채처럼 보이고 순자산이 0 으로 깎인다). 이름 규칙이라 다른 이름의 자본 계정(예: 「처음 돈」)은 부채처럼 보인다 — 한계. 화면 아래 알림 글에 뺀 자본 이름을 보인다.
- 자산·부채 구분(한계) · 데이터에 계정 유형이 없어 **잔액 부호로** 나눈다(+ = 자산, − = 부채, 0 = 「0원 계정」 접힘). 그래서 잔액이 +가 된 카드(초과 결제)는 자산으로, 마이너스 통장은 부채로 보인다. 순자산 = 모든 계정 잔액 합(부호로 나누므로 자산 − 부채와 같음). 제대로 나누려면 U22 에 계정 표(이름·유형)를 더해야 한다 — 추천: 쓰다가 헷갈리면.
- 처음 잔액 · OTTO 에서 처음 쓰는 계정은 처음 잔액 거래가 없으면 실제 잔액과 다르다(화면 알림 글). 가져온 나날로그 자료는 「기초 잔액 → 계정」 이체가 있어 맞는다.
- 5,000줄 한도(advisor 고친 점) · core list 는 한 번에 최대 5,000줄(날짜 내림차순 최신부터)이다. 잔액·순자산은 처음부터 쌓는 셈이라 한 번만 읽으면 가장 오래된 줄(가져온 「기초 잔액 → 계정」 이체 포함)이 빠져 알림 없이 틀린다 → 웹 app-flow.ts loadRows 가 쪽이 꽉 차면 offset 으로 끝까지 이어 읽는다(모든 기록 앱 공통, core 표·API 변경 없음). 시험 ledger-assets.test 「한도(5000줄)를 넘는 가계부 읽기」. 한계: 아주 큰 가계부(수만 줄)는 열 때마다 전부 읽는다 — 느려지면 core 에 잔액 셈 API 를 더한다(추천: 쓰다가 느리면).
- 빠지는 줄 · 결제 수단이 빈 지출·수입은 어느 계정에도 안 들어간다(합 지출·수입에는 들어감). 통화 칸은 보지 않는다(다른 가계부 셈과 같이 모두 원). 지금 잔액은 날짜와 상관없이 모든 줄, 달 끝 잔액 그래프는 날짜 있는 줄만(모모와 같음).
- 탭 · 가계부 머리 아래 「거래 · 자산」 고르기(kit Segmented). 거래 탭에만 달 넘기기. 탭은 주소에 남지 않는다(기본 거래) — 가설: 자산 탭을 자주 열면 #/records/ledger/assets 로.
- 추이 그래프 · 거래 탭 KPI 아래 「달별 지출·수입」: 보고 있는 달까지 최근 12달(첫 거래 달 앞은 자름), 이체는 빠짐(totals 규칙 유지), 범위 안 거래가 없으면 안 그림. 자산 탭은 순자산 추이(최근 36달 — 모모 기본 기간 「3년」, 기간 고르기(1년·3년·전체)는 뺌), 계정 줄을 누르면 그 계정 달 끝 잔액으로(다시 누르거나 「순자산 보기」로 돌아감). KPI 순자산 아래 「3년 동안 / 처음부터 +n」.
- 그래프 모양 · 모모 LineChart(한 선·마우스 따라 값)를 여러 선·점마다 `<title>`(대면 그 달 값)·범례로 바꿈. x 는 달 차례(같은 간격). 폭은 부모를 재고(ResizeObserver) 높이 고정. 선 색: 지출 --text-2 · 수입 --accent-ink · 순자산/계정 --nl-hue.
- 모모에서 안 옮긴 것 · 계정 관리 창(닫기·다시 열기 — 계정 표가 없음), 닫은 계정 잔액 알림, 시트 잔액과 쌓은 잔액 차이 알림(원본이 거래 하나), 기간 고르기.
- 되돌아볼 것 · 그래프 대기·계정 누르기 실제 동작은 DOM 이 없어 시험 못 함(정적 그림만) — 써 보며 확인.
- migration.md §2.1 의 assets-view·line-chart 안 옮김 줄을 지우고 표 줄에 G1-3 를 적음(momo-coverage 시험 — 쓰이지 않는 패턴 0).


## G1-4(2026-12-08) — 운동 그래프·직접 만드는 앱 보기(도넛·막대) 되살림

O-02 와 어긋나던 빠짐(U38 「옮기지 않은 것 — 그래프」, U39 「직접 만드는 앱에서 뺀 것 — 보기」)을 메움. 사용자에게 묻지 않고 정한 기본값:

- 자리 · 웹만 고침. `apps/web/src/records/workout/chart.tsx`(모모 workout/chart.tsx 의 LineChart·niceTicks), `apps/web/src/records/custom/views.ts`(모모 lib custom/aggregate.ts 의 bucketOf·lastBuckets·bucketLabel·measure·series·splitRows + 보기 읽기), `apps/web/src/records/custom/chart.tsx`(모모 custom/chart.tsx 의 막대·선 + 도넛), 시험 `apps/web/src/records/charts.test.tsx`. core·가계부·캘린더는 안 건드림. migration.md 「옮기지 않는 것」 줄에서 두 chart.tsx 를 뺌(합칠 때 확인).
- 운동 러닝 탭 · 목록 위에 거리(km)·페이스 추이 두 그래프. 페이스는 거리·시간(distanceM·durationS)으로 셈 — 적힌 pace 글은 그래프에 안 씀(글이라 숫자로 못 읽음). 페이스는 빠를수록 위(invert), 값 글은 5'05". 눈금은 niceTicks 그대로라 25초 걸음도 나온다(가설: 보기에 어색하면 페이스 전용 눈금으로).
- 운동 몸 탭 · 체중·골격근·체지방률 셋을 따로(한 눈금에 두면 납작). 체중은 늘 두고, 골격근·체지방률은 값이 하나라도 있을 때만. 모모의 「내장지방」 KPI·기간 고르기(3달·1년·전체)·월별 거리 막대(BarChart)·달 넘기기는 옮기지 않음 — OTTO 운동 화면은 달 넘기기가 없고 모든 줄을 그린다. 필요해지면 단위로.
- 빈 안내 · 그 탭 줄이 1개면 그래프 대신 「두 번 이상 적으면 추이를 그려요」 한 줄, 0개면 아무것도 안 그림(목록의 빈 안내가 있음). 한 계열만 점이 1개 이하면 그 칸 안에 같은 안내.
- 같은 날 여러 줄 · 점을 둘 다 그림(만든 순서). x 는 날짜 시각 비례, 모든 점이 같은 날이면 고르게 폄.
- 직접 만드는 앱 보기 읽기 · 정의 검사는 core checkCustomSpec 그대로(views 는 모르는 열쇠로 보존). 화면은 views 를 너그럽게 읽어 그릴 수 있는 것만 앞에서 6개(모모 LIMITS.views)까지 — 모르는 종류·없는 칸·숫자가 아닌 칸의 합·날짜 칸 없는 막대·tab 이 0 이 아닌 보기는 조용히 뺌(문제 띠 없음). views 가 없거나 그릴 것이 없으면 화면은 전과 같다.
- 막대·선 · 모모 모양 그대로 `{type:"chart", chart?:"bar"|"line", per:"day"|"week"|"month", value:{col?,op,where?}, goal?, by?, title?}`(기본 막대, 기간 수 day 14·week 12·month 12, 나눠 보기 by 면 값마다 선 + 범례). 시간(duration, 초) 칸은 분으로 그림.
- 도넛(OTTO 가 더한 모양) · 모모 정의서에는 도넛 보기가 없었다(모모 VIEW_TYPES 에 없음). `{type:"chart", chart:"donut", by:<칸>, value?, title?}` 와 `{type:"donut", by, value?, title?}` 를 같은 뜻으로 읽음. value 기본은 줄 수(count), sum·avg·min·max 도 됨(last 는 뺌). by 칸은 select·check·list·rating·text — 여러 값(list) 칸은 값마다 한 번씩 셈, 빈 값은 「(비어 있음)」, 0 인 묶음은 뺌. 날짜 칸이 없어도 그림(전체 줄로). 범례에 이름·값·%(값마다 반올림 — 합이 100 이 아닐 수 있음).
- 자리·색 · 목록(찾기·지우기) 위에 카드 격자로, 목록 찾기 글과 상관없이 지운 줄만 뺀 모든 줄로 셈. 색은 CSS 갈래 nlcu-c0~7(첫째 앱 색 --nl-hue, 나머지 --hue-c-orange·teal·purple·amber·pink·green·slate — 모모 SERIES 순서) — style 속성 대신 갈래라 tokens.test 직접 색 0.
- 그리지 않는 보기 · 목록·통계·잔디·체크리스트·칸반·카드는 G2-2 가 되살림(아래 G2-2). views 편집 화면은 여전히 범위 밖.


## G1-5(2026-12-08) — 「오토야」 되돌릴 수 있는 쓰기 넓힘(O-14)

- 정해 둔 기본값은 위 「「오토야」 되돌릴 수 없는 행동 목록」 줄(바꿈)과 U29 칸의 「(넓힘, G1-5)」 줄들에 옮겼다.


## G1-6(2026-12-08) — 돌아보기 횟수 목표 글의 세는 말·조사

- 할 일 목표의 세는 말은 plan/measure.ts SOURCES 의 기존 「개」를 그대로 쓴다(과제 글의 「번」 아님 — 한 곳 원칙, explain 글과 같게). 운동·번, 글·일기·영상·편, 책·권, 가계부 건수·건.
- 합 목표가 아닌 횟수 목표도 amountKind().word 로 세는 말을 얻는다. unit(합 목표만)은 브리핑 호환 위해 그대로.
- 목표 문장 뒤 은/는은 g2/schedule.ts topicMark 로 고른다.


## G1-7(2026-12-08) — 뒤 작업을 켠 채 실제 모듈 전체를 띄우는 길

### 한 일

- 시험 `apps/core/src/core-background.test.ts`: 실제 `MODULES` 전부(29개)를 임시 데이터 폴더·memory 비밀·시험 포트 칸(28800~28803)으로 `OTTO_BACKGROUND=on` 에서 startCore → 리듬 스케줄러 tick 한 번 → stop. `/api/status` 가 `background: true` 와 모듈 이름 전체(등록 순서)를 주는지, stop 뒤 리스너가 닫혔고 `setInterval`·`setTimeout`(unref 포함)·소켓·서버 핸들이 하나도 안 남았는지, 하위 프로세스·바깥 fetch 가 0건인지 본다.
- 찾은 것 하나 고침: `AccountService.start()` 의 첫 읽기 타이머(20초 뒤 `cswap list`)를 `stop()` 이 치우지 않았다 → stop 뒤 20초 안에 cswap 을 한 번 더 부를 수 있었다. 타이머를 담아 두고 stop 에서 치움(`accounts.ts`).

### 바깥을 끈 방법(env·주입만, 모듈에 끄는 스위치를 더하지 않음)

| 바깥 | 끈 방법 |
|---|---|
| Aside CLI | `OTTO_ASIDE_BIN=off` |
| opencode(4096) | `OTTO_OPENCODE_URL` 을 아무도 안 듣는 시험 포트(28803)로. 켠 세션이 없으면 폴링은 아무것도 안 부름. fetch 기록으로 4096 호출 0건 확인 |
| 계정 사용량 읽기(claude-swap) | `OTTO_SECRETS=memory` 면 `accountPaths` 가 데이터 폴더 안의 없는 경로(`fake-cswap`)와 가짜 Keychain 을 씀 |
| whisper/qwen | `OTTO_WHISPER_BIN`·`OTTO_QWEN_PYTHON` 을 없는 경로로(모델 파일도 임시 폴더라 없음) |
| 소리 분류(swiftc) | `OTTO_G2_SOUND=off` |
| yt-dlp·영상 | `OTTO_VIDEO_BLOG_DIR` 임시 폴더. 채널 0개라 yt-dlp 안 부름 |
| ffmpeg(미리보기) | `OTTO_FFMPEG`·`OTTO_FFPROBE` 없는 경로(시안 폴더가 비어 있어 안 부름) |
| 모델 호출 | 토큰 없음(`CLAUDE_CODE_OAUTH_TOKEN` 빈 값) |
| 푸시·Google | 구독 없음·연결 없음 |

모듈 몇 개(videos·drafts·g2·retention)는 core 가 env 를 안 넘기고 `process.env` 를 읽으므로 시험은 `vi.stubEnv` 로 같이 건다.

### env 만으로 끌 수 없는 바깥(시험에서는 시간 안에 안 닿아 뺌 — 모듈은 안 고침)

시험은 한 번에 1초 안쪽이라 아래 타이머 중 늦은 것은 닿지 않는다. 운영 첫 기동에서는 닿으므로 runbook 0절에 「처음 켤 때 볼 로그 줄」로 적었다.

- **g2 HUD 날씨(Open-Meteo)**: `G2Service.start()` 가 30초마다 `pushHud()` 로 `api.open-meteo.com` 을 부른다. 기기 연결 여부와 상관없이 돈다. 끄는 env 없음(`OTTO_WEATHER_*` 는 위치만 바꿈). 시험은 30초 전에 stop 하므로 안 닿는다. 가짜 fetch 주입은 `createG2Module({ fetch })` 로만 된다(MODULES 의 기본 인스턴스는 전역 fetch).
- **g2 머문 곳 이름(Kakao)·음악 찾기(AudD)**: 키가 없으면 안 켜짐(`OTTO_KAKAO_REST_KEY`·`OTTO_AUDD_API_TOKEN` 빈 값) — 끌 수 있음. 운영은 키가 있으면 켜진다.
- **계정 사용량 읽기**: 운영(`OTTO_SECRETS=keychain`)은 실제 `~/.local/bin/cswap list --json` 을 첫 20초 뒤 부른다. 시험은 memory 모드의 가짜 경로로만 본다(운영 경로의 실행은 시험하지 않음).
- **opencode**: 운영 기본 `127.0.0.1:4096`(모모와 같이 씀). 켠 세션이 있을 때만 폴링. 시험은 다른 포트로 돌렸다.
- **리듬 소식·브리핑 모델 호출**: 토큰이 있으면 정해진 시각에 모델을 부른다(토큰 없음으로만 끔).

시험에서 뺀 모듈: 없음(29개 전부 올림).

### 정한 기본값

- 핸들 검사는 `process.getActiveResourcesInfo()`(소켓·서버·자식 프로세스) + 전역 타이머 함수를 감싸 센 목록(unref 한 타이머도 셈) 둘로 한다. `getActiveResourcesInfo` 는 unref 타이머를 안 세기 때문.
- 하위 프로세스는 `vi.mock("node:child_process")` 로 부름을 기록만 하고 실제 구현에 넘긴다(없는 경로라 ENOENT). 기록에 시험 폴더 밖 경로가 하나라도 있으면 실패.

## G2-1(2026-12-08) — 아침 브리핑·일정 전 준비가 기록 캘린더 일정도 읽게


### 정한 기본값
- 펼침 한 곳 · `apps/core/src/records/calendar-items.ts` — recordCalItems(그날 번, 오늘 탭 G1-2 그대로)·recordCalItemsBetween(여러 날 창, spansIn)·recordEventRows(기록 서비스에서 시작일 ≤ 그날 최근 5000줄)·recordItemsIn(ms 창 → 한국 날짜로 펼침)·byStart. 오늘 탭(today/service.ts 는 다시 내보냄)·브리핑(modules/briefings.ts dayEventLines)·일정 전 준비(modules/reviews.ts preEventSource)가 이것만 쓴다. 반복·기간 규칙은 @otto/shared/calendar-repeat 그대로(복사 없음).
- 아침 브리핑 일정 · Google 그날 일정 + 기록 그날 번을 시작 순(종일은 그날 0시 — 앞에, 같은 시각이면 Google 먼저). Google 이 없거나 못 읽어도 기록 일정이 있으면 그 목록. 둘 다 없을 때만 Google 오류(→ 「일정을 못 읽었어요.」), Google 을 읽었는데 둘 다 비면 빈 목록(→ 「오늘 일정이 없어요.」).
- Google 을 못 읽었는데 기록 일정만 있을 때 · 재료에 eventsError 를 남기지 않는다(재료 모양 MorningMaterial 그대로 — events 가 null 일 때만 까닭). 그날 브리핑은 Google 일정이 빠진 줄 모르고 기록 일정만 말한다(추천: 써 보며 — 필요하면 재료에 `eventsPartial` 한 칸을 더해 코치 글에 「Google 일정은 못 읽었어요」 한 줄).
- 일정 전 준비 · 시각 있는 기록 일정(종일 제외)도 10분 전 pre_event 예약. 알림 ref `event:<id>:<시작 ISO>` 의 id 가 기록이면 `record-<기록 번호>-<번 시작일>` — 출처·id·시작이 열쇠라 같은 번은 한 번만(여러 날 시각 일정을 날마다 펼쳐도 같은 id·시작이라 한 번), 반복의 다른 번은 다른 열쇠. Google id 는 base32hex(「-」 없음)라 겹치지 않는다. 알림 정책(조용 시간·하루 상한)·5분마다 한 번 읽기·LOOKAHEAD 는 엔진·PreEventWatcher 그대로.
- 일정 전 준비 출처 실패 · Google 이 없으면 기록만, Google 이 실패하면 기록이 있을 땐 기록만(로그 한 줄), 없을 땐 오류를 그대로(전처럼 PreEventWatcher 가 「일정을 못 읽었어요」 로그). 지난 회의록 찾기(지난 90일)에도 기록 일정이 든다(반복의 지난 번은 다른 id 라 「같은 제목」으로 잡힘, 참석자는 없음).
- 브리핑 「바로 한 번」·띠 미리 보기 · 같은 BriefingService 재료라 함께 바뀜. 오늘 탭 「오늘 일정」 결과는 그대로(기존 시험 통과 — 펼침 함수만 옮김).

### 남은 것(이 단위 밖)
- (닫음 — H1-2, docs/open-items.md H1-2) 안경 HUD 다음 일정(g2/hud.ts HudService events, modules/g2.ts) · 아직 Google 만. 한 줄로 바꿀 수 없어 그대로 둠: HUD 는 g2 모듈 setup 에서 google 이 있을 때만 events 입구를 만들고(records 모듈보다 먼저 등록됨 — 부를 때 찾기로 바꿔야 함), 8일 창(calendarEventsUntil)이라 recordItemsIn 으로 펼치고, Google 실패 때 기록만 남기는 규칙을 preEventSource 처럼 다시 짜야 한다. 추천 기본값: 다음 단위에서 HudService events 를 「Google(실패 시 기록만) + recordItemsIn(services, a, b)」 로(안경 화면 배치는 그대로, 고르기는 calendar-pick pickNextEvent 그대로).
- (닫음 — H1-2) 안경 「오토야」 답의 일정 줄(modules/g2.ts eventLines — HUD 받아 둔 일정을 씀)도 HUD 를 바꾸면 함께 따라온다.

## G2-2(2026-12-08) — 직접 만드는 앱의 나머지 보기(통계·잔디·체크리스트·칸반·카드·목록) 되살림

O-02 「모모가 하는 일 전부」와 어긋나던 빠짐(G1-4 「그리지 않는 보기」)을 메움. 가져오기(scripts/cutover/google-records)가 옮겨 온 정의서 views 를 이제 모모 일곱 종류 모두 그린다. 사용자에게 묻지 않고 정한 기본값:

- 자리 · 웹만 고침. 셈은 `apps/web/src/records/custom/views.ts`(모모 lib custom/aggregate.ts 의 measure(글 last)·measureText·groupRows·groupLabel·habit, custom-app.tsx 의 checklistOrder·boardLanes·cardsOrder, spec.ts 의 보기 모양), 요약 카드 `custom/summary.tsx`(StatsView·SplitStats·HabitView), 몸 보기 `custom/bodies.tsx`(ListView·ChecklistView·BoardView·CardsView), 칸 하나 고치기 `custom-flow.ts` toggleCheck·moveToLane, 줄 덧글 rowSub(record.sub). 시험 `apps/web/src/records/custom-views.test.tsx`. core 표·API 는 안 바꿈(기존 PATCH /api/custom-apps/:id/rows/:row 만).
- 보기 읽기 · customViewsOf 가 일곱 종류를 너그럽게 읽고 모든 종류를 합쳐 앞에서 6개(모모 LIMITS.views)까지. chartViewsOf 는 그 가운데 그림(막대·선·도넛)만. 모르는 종류·없는 칸·맞지 않는 칸 종류(체크리스트 check 는 check 칸, 칸반 by 는 select 칸, 잔디 where 는 select·check 칸)·tab 이 0 이 아닌 보기는 조용히 뺌(문제 띠 없음).
  - 통계 · date 칸이 있어야. items 는 앞 6개, 하나라도 못 읽으면(없는 칸·label 없음) 보기째 뺌. by 는 그림 보기와 같은 나눌 칸(select·check·list·rating·text — 모모는 select·check 만, 너그럽게 넓힘).
  - 잔디 · date 칸이 있어야. weeks 는 숫자면 4~26 으로 잘라 씀(모모는 범위 밖이면 정의 오류), 아니면 12.
  - 목록 · group 기본은 날짜 칸이 있으면 day, 없으면 none. 날짜 칸이 없는데 group 을 적었으면 묶지 않음(모모는 정의 오류). total 이 없는 칸을 가리키면 보기째 뺌.
  - 카드 · photo 는 읽어 두기만 하고 그리지 않음 — OTTO 직접 만드는 앱에는 사진(files) 칸이 없다(U39). 사진 칸이 생기면 첫 장을 위에.
  - 통계의 `last` 는 숫자가 아닌 칸도 글로(모모 그대로: 고르기 값·여러 값은 쉼표·체크는 예/아니요). 그림 보기의 last 는 지금처럼 숫자만.
- 화면 자리 · 목록 위 카드 격자(G1-4)에 그림·통계·잔디를 정의서 차례로. 통계는 격자 전체 폭(이번 기간 KPI 줄 + 지난 기간 덧글, 전체 KPI 줄, 나눠 보기면 표 둘). 잔디는 요일 격자(월~일 세로, 오래된 주부터 가로) + 「이어 한 날 n일, 이번 달 n일」, 오늘 칸은 테두리.
- 목록 자리 · 몸 보기(목록·체크리스트·칸반·카드)가 하나라도 있으면 목록 자리 위에 보기 고르기(정의서 차례, 이름은 title 또는 목록·체크리스트·칸반·카드) + 마지막 「찾기」(지금 찾기 목록 — 찾기 글·밀어 지우기 그대로). 처음은 첫 몸 보기. 고른 것은 기억하지 않음(화면을 다시 열면 첫 보기). 몸 보기가 없거나 줄이 0개면 지금 찾기 목록만(빈 안내 그대로). 모모처럼 보기 하나만 그리는 탭 대신 요약 카드는 늘 위에 — OTTO G1-4 의 카드 격자를 그대로 이어감.
- 체크·옮기기 · 체크리스트 동그라미는 그 줄 check 칸을 뒤집어 PATCH {data:{칸: true|false}}(빈 값은 안 한 것으로 보고 true). 칸반은 카드 아래 고르기로 다른 열 → PATCH {data:{칸: 값}}, 「(비어 있음)」은 null(core 가 칸을 지움), 같은 열이면 안 부름. 답으로 온 줄로 바꿔 끼우고 다시 읽지 않음. 고치는 동안 그 줄 단추만 잠금. 실패는 알림(「저장하지 못했어요」). 끌어 놓기(drag)는 없음 — 모모도 고르기였음.
- 차례 · 시트 줄 번호 대신 줄 id(넣은 차례)를 씀: 같은 날 목록·카드는 나중에 넣은 것 먼저, 체크리스트 같은 날은 넣은 차례.
- 색·크기 · custom.css 에 토큰만(--nl-hue·--surface-2·--border-strong·--text-*). 체크 동그라미·칸반 고르기 높이는 --h-ctl-sm(폰 44px). 잔디 자리는 grid 흐름만(모모의 style 속성 없앰).
- 범위 밖으로 둔 것(기본값) · 보기 편집 화면(views 만들기·고치기·순서)과 아이콘 고르기(icon·hue)는 이번에도 없음 — 칸 정의 판은 views·icon·hue 를 저장할 때 그대로 둔다. 필요하면 비서(정의서 JSON 을 고쳐 PATCH /api/custom-apps/:id)로 고치는 길이 먼저이고, 화면이 필요해지면 단위로. 모모의 탭 여러 개(tab ≥ 1)·AI 힌트 빈 안내·문서(doc) 칸 기록 화면도 그대로 밖.
- 되돌아볼 것 · 보기 고르기·체크·칸반 고르기의 실제 누름은 DOM 이 없어 시험 못 함(흐름 함수 + 정적 그림만) — 합성 DB 시험 서버(28810)에서 headless Chrome 420px 로 잔디(84칸)·통계·목록 묶음·체크리스트(5줄, 남은 것 3·끝냄 2)·칸반(고르기 누른 뒤 열 넷)을 봤고 core PATCH {done:true}·{state:null} 이 그 칸만 바꾸는 것을 curl 로 봤다. 폰에서 KPI 덧글(지난주 값)은 ui-kpi 규칙대로 안 보인다(넓은 화면만).

## G2-3(2026-12-08) — docs/report.md 를 지금 상태로 바로잡기

- 구현 단위 수는 56 + G1-2~G1-7 = 62 로 셌다(G1-1 은 보고서 숫자 고침이라 단위 수에 더하지 않음).
- §6 「오토야」 줄은 되돌릴 수 없는 4가지 문장을 G1-5 의 「되돌릴 수 있는 쓰기 열셋은 바로, 나머지는 묻는다」로 바꿨다.
- docs/migration.md O-02 대조 줄의 「옮김 749 · 안 옮김 133」은 합칠 때 momo-coverage 로 다시 세어 「옮김 756(경로 749·이름 7) · 안 옮김 126」으로 고침.


## G3-1(2026-12-08) — 돌아보기: 기간이 끝나기 전 끝내기·고르기 막기, 놓친 지난 기간 돌아보기 길, 보관 단추

확인한 문제: 화요일(2026-12-08)에 「돌아보기」를 열면 끝난 주처럼 줄이기 권함·「이뤘어요」 알게 된 것을 내고, 고르기·끝내기가 200 이라
이번 주 목표가 주 중에 shrunk 로 빠지고 돌아보기가 done 으로 굳었다(되돌릴 길 없음). 일요일·말일을 놓치면 지난 기간 돌아보기로 가는 화면 길이 없었다.

### 정한 기본값
- 「끝났다」의 기준은 기간 마지막 날(한국 날짜)이다 — 주는 일요일, 달은 말일. 마지막 날 0시부터 고르기·끝내기가 된다(저녁 정리 시각을 기다리지 않음 — 일요일 낮에 미리 끝내도 됨).
- 마지막 날 전은 「중간 보기」: review 응답 맨 위 `early`·`daysLeft`(지금 날짜로 매번 셈 — 저장된 초안 칸이 낡아도 막기는 맞음)와 초안 `draft.early`·`draft.daysLeft`.
  - 못 한 것은 `why` = 「<진척> — 아직 N일 남았어요.」, `choices: []`, `shrinkTo: null`, `recommend` 는 자리 채움으로 carry(화면·도구는 early 면 안 씀).
  - 다음 목표 제안(next)·알게 된 것(learnings)은 비운다(알게 된 것 저장도 막혀 단추를 그릴 자리가 없음 — 요일 알게 된 것도 같이 뺌).
  - 한 것·안 닿은 주/달 짚기·보관 권함(월)은 그대로 낸다. 규칙 글 첫 줄 「중간 보기: 이번 주는 아직 N일 남았어요.」, 못 한 것 줄은 「아직 못 이룬 것: …」(→ 선택 없음).
  - 고르기(goals/:goalId)·알게 된 것 저장(이미 저장한 것 다시 누르기는 그대로 200)·끝내기는 409 conflict, 까닭 「이번 주는 아직 N일 남았어요 — 끝나는 날(일요일) 저녁부터 끝낼 수 있어요」.
  - 비서 도구 review_read 는 early 면 권함 없이 남은 날만 쓴다.
- 놓친 지난 기간: GET /api/plan/reviews 응답에 `pending: [{level, periodStart, periodEnd, url}]` — 주·월 각각 지금 기간 바로 앞 하나(level 쿼리와 상관없이 둘 다),
  그 기간 돌아보기가 done 이 아니고 (돌아보기 줄이 있거나 그 기간 그 층 목표가 하나라도 있었을 때)만. 지금 연 기간은 뺀다. 그 앞 기간(두 주 전)은 알리지 않는다.
  일요일 저녁 정리가 만든 줄도 「줄이 있음」이라 목표가 없던 주도 알린다.
- 지난 기간 돌아보기는 이미 `?date=<시작일>` 로 열렸고(early 아님) 고르기·끝내기가 된다 — 고른 다음 목표는 지금처럼 다음 기간(= 이미 시작한 이번 주·달)에 생긴다.
- 웹(review-view.tsx): 중간 보기면 고르기·줄이기·알게 된 것·한두 마디·끝내기를 그리지 않고 OTTO 한 줄 「이번 주는 N일 남았어요 — 끝나는 날(일요일) 저녁에 마무리해요.」, 못 한 것 제목 「아직 못 이룬 것」.
  reviewActions 도 early 면 API 를 부르지 않는다. pending 마다 「지난 주(달) 돌아보기 마무리하기」 링크(#/plan/review/<level>/<시작일>)를 머리 아래에.
- 보관 권함 줄마다 「보관」 단추 → POST /api/projects/:id/archive 한 번, 누른 뒤 그 화면에서 「보관했어요」(화면 상태 — 다시 열면 초안에서 빠짐). 보관은 돌아보기 상태(중간 보기·끝냄)와 상관없이 된다.

### 남은 것(이 단위 밖)
- 계획 탭 덩어리 머리의 「돌아보기」 단추·오늘 탭에서 pending 을 보여 주는 것은 G3-2 몫(plan-view.tsx·today). 이 단위는 돌아보기 화면 안 링크와 API 칸만.
- 이미 주 중에 done 으로 굳은 돌아보기(이 고침 전 자료)를 되살리는 길은 없다.

## G3-2(2026-12-08) — 열린 화면이 core 변경 이벤트에 다시 읽기

정해 둔 기본값(사용자에게 묻지 않음 — 검토·변경 대상):
- 길: App 의 /api/events 연결이 todos.changed·plan.changed·records.changed·records.line·command.run·candidates.changed 를 window "otto:data" {type, data} 로 알린다(apps/web/src/live-data.ts). otto:core(들은 것 U44)는 그대로 두고 새 이름을 따로 썼다 — 들은 것 화면 받는 목록(HEARD_CORE_TYPES)과 섞지 않으려고. 처음 연결의 지난 이벤트(replay)는 알리지 않는다(화면은 열 때 어차피 새로 읽음). 끊겼다 이어 붙을 때(since=) 다시 오는 것은 놓친 것이라 알린다.
- 묶는 시간: REFRESH_WAIT = 400ms. 첫 이벤트에서 400ms 타이머 하나를 걸고 그 안에 온 것은 같은 읽기로 묶는다(이벤트마다 늦추지 않음 — 이벤트가 계속 와도 400ms 마다 한 번은 읽는다). 읽는 중에 온 이벤트는 끝난 뒤 400ms 묶음 하나 더.
- 바쁠 때 미루기: 오늘 탭은 넣기·체크(pane.busy)·후보 넣기/버리기(pane.candBusy) 누르는 중이면, 기록 앱은 고치는 입력 창(dialog.nlk-form·[data-nl-editing] — 양식 시트·doc-entry 편집)이 열려 있으면 400ms 마다 다시 보며 미룬다. 계획 탭은 미루지 않는다(더하기 칸·고치기 칸·인생 칸·펼침이 따로 든 상태라 /api/plan 다시 읽기가 덮지 않음).
- 다시 읽는 화면과 받는 이벤트:
  - 오늘 탭(today-view.tsx TodayScreen → todayLive): todos.changed·plan.changed·records.changed·candidates.changed·command.run → /api/today(오늘 할 일 목록이 든 한 장) + 펼쳐 있으면 후보함(/api/candidates)·지난 할 일(/api/todos?view=done). records.line 은 안 받음(그 기록의 records.changed 가 따로 옴).
  - 계획 탭 첫 화면(plan-view.tsx PlanScreen → planLive): plan.changed·records.changed·todos.changed → /api/plan(+ 프로젝트 한 줄 /api/projects). 돌아보기·인터뷰 화면은 안 건드림(G3-1 몫).
  - 기록 앱(app-flow.ts useAppRows·GenericApp·직접 만드는 앱 CustomApp → recordsLive): records.changed 는 data.app 이 보는 앱일 때만(직접 만드는 앱은 custom:<id>), records.line 은 made 에 그 앱이 있거나 status undone 일 때. 가계부·일기·캘린더·메모·독서·식사·여행·운동이 useAppRows 로 같이 받는다. 보관함·사진·영상 글은 안 받음(한 줄 기록이 넣지 않는 앱 — 「…」 새로고침·돌아오기 그대로).
  - 기록 첫 화면(space.tsx Home): records.changed·records.line → 「오늘 … 비어 있어요」(/api/records/gaps), records.changed op app.* → 앱 목록(loadSpace(true)).
- 돌아오기: 오늘·계획은 숨겨졌다 보이게 되면(visibilitychange hidden → visible) 한 번 묶음 읽기. 기록 앱은 원래 있던 useReloadOnReturn(1분에 한 번)을 그대로 쓴다. 오늘 탭 60초 주기는 그대로 둔다.
- 다시 읽기 실패: 오늘·계획은 원래 주기 읽기와 같이 onError 로(토스트), 기록은 원래 reload 처럼 화면 띠에.
- 확인 포트: 공통 규칙의 이 단위 시험 포트 칸(28810~28819)을 지켜 시험 서버 28810~28812·Chrome 디버그 28815 로 돌렸다(과제 글의 28861~28863·28865 는 다른 단위와 겹칠 수 있어 안 씀).

## G3-3(2026-12-08) — 시각이 있는 할 일은 알림 시각을 기본으로 잡는다

- 기본값 · 만들 때 마감 날짜·시각이 있고 remindAt 을 안 주면(undefined) remindAt = 그 한국 시각 **정각**. 까닭: 「3시에 치과」 할 일의 알림은 그 시각에 오는 것이 가장 단순하고 예측된다. 미리 알리는 값(10분 전 등)은 사람마다 달라 설정이 필요하므로 지금은 만들지 않았다(필요하면 정책 값으로 단위를 새로 만든다).
- remindAt 을 명시 null 로 주면 「알림 없음」. 이미 지난 시각(생성 시각 이하)이면 잡지 않는다.
- 고칠 때 · remindAt 을 안 주고 dueDate·dueTime 을 바꾸면, 옛 remindAt 이 옛 마감 시각과 같았을 때만 새 마감 시각으로 옮긴다(새 칸 없음). 새 시각이 지났거나 시각을 없애면 null. 사용자가 따로 정한 알림은 그대로.
- 알려진 한계 · 사용자가 일부러 알림을 마감 시각과 똑같이 정한 경우도 「기본값」으로 보고 같이 옮긴다(구분할 칸이 없다).
- 가져오기(cutover import-tasks)는 remindAt 을 명시 null 로 넘겨 옛 할 일에 알림이 몰리지 않게 한다. 반복 다음 것 만들기 규칙은 그대로.
- 웹 편집 시트가 저장 때 remindAt 을 항상 보내면 이 기본 따라가기가 막힌다 — G3-2 몫으로 알림.

## G4-1(2026-12-08) — 앞날 할 일 보기(마감이 내일 이후인 열린 할 일)

- 빈 곳: 웹이 할 일을 오늘 목록(날짜 없음·오늘·지난 마감)과 「지난 할 일」로만 보여, 마감이 내일 이후인 열린 할 일이 그날까지 어디에도 안 보였다(O-07·O-02).
- 정한 기본값:
  - 「오늘 할 일」 칸의 「지난 할 일」 줄 바로 위에 접힌 한 줄 「다가오는 할 일」. 개수 배지 없음(NOTES 화면 규칙). 항상 보이는 줄이고, 펼쳤을 때 없으면 「다가오는 할 일이 없어요」.
  - 펼칠 때마다 GET /api/todos?view=open&limit=500 을 받아 웹에서 dueDate > 오늘 인 것만 날짜 → 시각(없으면 먼저) → 번호 순으로 정렬. core 는 바꾸지 않았다.
  - 줄: 체크(같은 done)·제목(같은 편집 시트)·메모 「12월 9일 14:00, 프로젝트」. 편집 시트 저장·체크·되살리기·묶기 뒤 펼친 목록을 바로 맞춘다(날짜를 오늘로 당기면 오늘 목록으로, 내일로 미루면 다가오는 쪽으로). 펼치기 전(null)에는 목록을 만들지 않는다.
  - 펼침 열쇠 todo:upcoming(UPCOMING_KEY). 닫으면 목록을 비우고 다시 펼 때 새로 받는다. G3-2 liveRefresh 가 펼쳐 있으면 todos 변경 이벤트에 이것도 다시 읽는다.
  - 마감이 지난 열린 할 일은 기존대로 오늘 목록(빨간 줄)에 있고 여기엔 안 든다. 한 번에 500개까지(core 상한).
- 시험: todo.test.tsx 「다가오는 할 일(G4-1)」 6개, today.test.tsx 변경 이벤트 시험에 다가오는 목록 포함. 직접 띄우기(포트 28800~28802, Chrome 28805, 420px)로 POST /api/todos dueDate 내일·dueTime 14:00 뒤 오늘 탭에서 「다가오는 할 일」 안에 그 줄이 보이고 눌러 편집 시트(제목·날짜 2026-12-09)가 열리는 것 확인, 끈 뒤 LISTEN 없음.

## H1-1(2026-12-08) — 워치 자동 가져오기와 손·말로 적은 같은 운동을 한 줄로

- 빈 곳: 「오토야 5km 32분 뛰었어」로 적은 러닝(ext_id 없음) 뒤 같은 러닝이 POST /ingest/health 로 오면 created 1 로 줄이 하나 더 생겨, 주 목표 「운동 N번」·「러닝 Nkm」(O-04 기록에서 저절로 셈)이 한 번 뛴 것을 두 번으로 셌다. frame.md 「운동」은 말 한 줄과 워치 자동 가져오기를 둘 다 정했으므로(O-16) 늘 생기는 일.
- 정한 기본값(records/workout.ts findWorkoutTwin):
  - 같은 날짜(한국 날짜)·같은 종류(kind)만 본다. 몸(body — 체성분 측정)은 합치지 않는다.
  - 러닝·운동 한 번(run·other): 거리가 둘 다 있으면 큰 쪽 기준 10% 안, 시간이 둘 다 있으면 20% 안. 한쪽이 비면 그 조건은 통과(둘 다 비어도 맞음).
  - 웨이트: 그날 상대편 웨이트 줄이 정확히 하나일 때만.
  - 후보가 둘 이상이면 시작 시각이 가장 가까운 것. 시작 시각이 없는 후보가 있거나 가까운 정도가 같으면 합치지 않고 새 줄.
  - 운동 한 번(other)은 제목(수영·자전거 …)을 견주지 않는다 — 워치 이름(「Swimming」)과 말(「수영」)이 글자로 맞지 않아서. 같은 날 거리·시간이 비슷한 다른 운동 한 번 둘이 합쳐질 수 있다(알려진 한계).
- 건강 입구 쪽(손으로 적은 줄이 먼저): 처음 보는 ext_id 이면 ext_id 없는 줄 중 맞는 것에 ext_id 를 붙이고 비어 있던 칸(시작 시각·장소·칼로리·심박·제목 …)만 채운다. 사용자가 적은 거리·시간·출처(manual)는 덮지 않는다. 답 JSON 에 merged, 감사 로그 health.ingest 에도 merged 수만.
  - 합친 줄은 source 가 manual 로 남고, 같은 ext_id 를 다시 받으면(updated) 빈 칸만 채운다 — 사용자 값을 워치 값으로 덮지 않기 위한 표시로 source 를 쓴다. 워치만 보낸 줄(source health·garmin)은 예전처럼 보낸 칸을 고친다.
- 한 줄 쪽(워치 줄이 먼저): records.line 운동 항목은 같은 규칙으로 ext_id 있고 source health·garmin 인 줄 중 아직 손으로 적은 것과 맞춰지지 않은 줄(손 줄과 합쳐진 source manual 줄·이미 applied 한 줄의 parsed_json.matched 에 든 줄은 뺌)에 맞춘다.
  - 워치가 잰 값은 덮지 않고 빈 칸만 채우며, 세트가 없던 줄이면 한 줄의 세트를 붙인다. 그 줄에 source_line_id 를 붙이지 않는다.
  - parsed_json.matched = [{app, id, filled, sets}]. 되돌리면 워치 줄은 지우지 않고 filled 칸을 비우고 붙인 세트만 뗀다. 알림 「운동(…)은 이미 있는 운동 기록에 맞췄어요」, 되돌림 알림에 「맞춘 운동 기록 N개는 남겨 두었어요」.
  - 응답 made 에는 맞춘 줄도 { matched: true } 로 들어간다(웹이 운동 앱을 다시 읽게). parsed_json.made 에는 새로 만든 것만.
- 운영 점검: docs/cutover.md 14절에 「설정 > 연결 > 운동 자동 가져오기 토큰을 만들고 단축어로 한 번 보내 본다」 한 줄(runbook 에 건강 단축어 연결 단계가 없었다).
- 시험: records/workout-twin.test.ts 9개((a) 합치기·빈 칸만 채움·감사 로그, (b) 다시 보내면 updated, (c) 5km vs 10km·다른 날·다른 종류·몸은 새 줄, 시간 20%, 후보 둘 시작 시각, 웨이트 하나만, (d) 워치 먼저·되돌려도 남음·세트 채움과 되돌림·두 번째 한 줄은 새 줄, (e) plan 셈 「운동 4번」 1·「러닝 20km」 5). 직접 띄우기(포트 28800~28803)로 「오토야 5km 32분 뛰었어」 → /ingest/health 같은 날 5km → {created 0, merged 1}, 다시 보내면 updated 1, 줄 하나(ext_id health:FAKE-0001, 거리·시간 그대로, 시작 20:00·실외 채움) 확인, lsof PID 로 끔.

## H1-2(2026-12-08) — 안경 HUD 다음 일정·「오토야」 답의 일정 줄이 기록 캘린더 일정도 읽게

정한 기본값(사용자에게 묻지 않음):
- 입구 · `apps/core/src/g2/hud-events.ts` hudEventsSource(services). HudService events 를 google 유무와 상관없이 늘 만들고, 부를 때마다 google·records 서비스를 찾는다(g2 모듈이 먼저 등록됨).
- 합치기 · Google(실패·미연결이면 빈 목록) + records/calendar-items.ts recordItemsIn(받는 창 = calendarEventsUntil, 오늘~61일)을 byStart 로 시작 순, (id, 시작) 한 번만. 반복·기간 펼침은 calendar-items.ts 한 곳. 안경 화면 배치·pickNextEvent 는 그대로. 바깥 호출을 더하지 않음(DB 읽기만).
- 실패 · Google 이 실패했고 기록도 없으면, 또는 Google 도 기록 캘린더도 없으면 오류를 던져 「받기 실패」로 둔다 → HudService.calendar() 가 null(일정 확인 힌트가 「비어 있음」을 잘못 말하지 않음, 전과 같음). 기록 캘린더가 있고 Google 이 없는데 일정이 0개면 빈 목록(받기 성공).
- 「오토야」 답의 일정 줄(modules/g2.ts eventLines, export 추가) · HUD 받아 둔 값을 그대로 쓰므로 함께 따라옴. 받아 둔 값은 5분 주기라 방금 넣은 기록 일정은 최대 5분 뒤 반영.
- 시험 · modules/record-calendar-hud.test.ts.

## H2-1(2026-12-08) — 「오토야」 말 명령: 「~까지」 마감 읽기, 기록 말이 할 일로 새는 것 막기

정한 기본값:
- 날짜 말(오늘·내일·낼·모레·글피 / N월 N일 / 요일) 바로 뒤 「까지·까지는·까지만·안에·안으로·전에」는 조사로 함께 떼어 마감으로 읽는다. 「내일모레」처럼 한글이 더 붙는 낱말은 계속 막는다.
- 끝 폴백: 할 일 말(할 일·투두)이 없고 (a) 끝맺음이 기록 말(적어·기록해·메모해·저장해)이면서 기록 앱 말(일기·메모·가계부·식사·독서·여행·운동 기록)이 있거나, (b) 기록 앱 말에 넣는 곳 조사가 붙었으면(「일기에」「가계부에다」「메모에다가」 — 식사·독서·여행은 「식사 기록에」처럼 「기록」이 붙을 때만) todo_add 를 만들지 않는다. 「추가해·넣어·등록해·잡아」 + 조사 없는 「식사·여행·독서」(「식사 준비 추가해」「여행 가방 싸기 추가해」「오늘 식사 전에 약 먹기 추가해」)는 예전대로 할 일(advisor 고칠 점 1). 기본값은 **kind "record"**(기록 한 줄 길 — records.line 승인 흐름에서 규칙이 못 읽으면 light 모델이 가른다). null(에이전트)로 보내지 않은 이유: 에이전트는 비싸고, 기록 길이 이미 frame 「적는 길」의 갈라 넣기이기 때문. 본문은 날짜 말을 뗀 제목이 아니라 부른 말 그대로(끝맺음만 뺌)를 넘긴다.
- 끝맺음 「메모해」 자체도 기록 말로 본다(한 줄 전체로 검사). 끝맺음이 없는 「메모해줘 …」 줄은 예전처럼 규칙이 못 읽어 null.
- 알려진 한계: 「여행 사진 정리했다고 적어줘」처럼 기록 끝맺음 + 기록 앱 이름이면 할 일 의도여도 기록 길로 간다(「할 일」을 붙이면 할 일). 반대로 「가계부 커피 추가해」처럼 조사 없이 「추가해」로 끝나는 기록 말은 할 일로 간다 — 「가계부에」라고 말하면 기록.

## H2-2(2026-12-08) — 목표 세는 법: 돈 목표 방향 고침 + 세는 법 light 모델 붙이기

- 빈 곳: 「저축 500만원」·「비상금 300만원 모으기」·「부수입 50만원 벌기」가 sourceOf 의 금액·「돈」 낱말만으로 지출 합(「많이 쓰면 달성」)이 됐고, 「이번 주 지출 20만원」처럼 「이하」 말이 없는 지출 금액 목표는 atLeast 라 아침 브리핑이 「…원 남았어요」로 더 쓰라고 했다. 계획 단계 19행·U26 「규칙 먼저, 모르면 light 모델」은 MeasureModel 구현이 없어(U26 「이번에 붙인 모델 없음」) 규칙이 못 읽는 목표는 모두 check 였다.

정한 기본값(사용자에게 묻지 않음):
- 저축 꼴 돈 목표 → check(by rule) · 저축·적금·비상금·잔액·잔고·예금·저금·투자·자산·목돈·종잣돈·빚·대출·갚기는 그 말만으로, 모으·모아·모이·모을·모음·쌓은 금액이나 「돈」과 함께일 때만(「책 10권 모으기」는 독서). 가계부 한 줄 합(지출·수입)으로 잔액을 셀 수 없어서. 이 꼴은 모델에도 넘기지 않는다(plan/measure.ts savingLike).
- 수입 → 새 source income · 가계부 kind=income 합(원)·건수, 통화 기본 KRW, 거르기 category·method·currency(expense 와 같은 규칙). 말: 수입·부수입·벌기·벌이·번 돈·월급·급여·매출·수익·부업·용돈 받. 월급·기타 수입 범주 낱말이 있으면 filter.category. 방향은 atLeast. 지출 낱말보다 먼저 본다.
- 지출 금액 방향 · 지출 합(source expense, agg sum)은 방향 말이 없으면 atMost(예산) — 설명 「…이하면 달성」. 「이하·아래·안 넘·넘지·미만·이내·까지만·줄이」(예전 말) 또는 지출에서 「않·말기·말자」면 atMost, 「이상·넘게·넘기기·넘도록·넘겨·채우·최소·적어도」면 atLeast. 지출 건수(count)는 방향 말이 없으면 atLeast(기록 횟수 목표). 운동·일기 같은 다른 source 는 예전처럼 「이하」 꼴 말만 본다.
- 이미 DB 에 든 목표 · 건드리지 않는다(새 초안에만 — 마이그레이션 없음).
- 지출만 금액(moneyOf) 있는 문장 · 저축·수입 말이 아니면 예전처럼 지출(이제 기본 atMost) — 「커피 5만원」은 예산으로 읽음.
- 여행·식사 source 를 레지스트리에 더함 · travel(여행 기록 수 — 시작일 startDate 가 기간 안, 경계에 걸친 여행은 시작한 기간에 한 번), meal(식사 기록 줄 수, 거르기 slot breakfast·lunch·dinner·snack). 규칙 말은 「여행」, 「식사·끼니」(「점심 식사」 꼴이면 slot). 「외식」은 식사 기록에 외식·집밥을 가를 칸이 없어 규칙이 읽지 않는다(모델 → 모델도 slot 만 쓸 수 있음, 없으면 check). review.ts RECORD_SOURCES(돌아보기 「한 것」 기록 묶음)에는 더하지 않음.
- SOURCE_IDS 순서 · workout·expense·income·diary·reading·videos·todos·meal·travel(GET /api/plan/sources 도 이 순서). 웹 plan-api.ts SourceId 도 같이.
- 레지스트리 칸 더함 · SourceDef.sumFields(sum 의 field 값 — checkMeasure 가 이것으로 봄, 예전 source 별 if 를 대신함)·sumFieldRequired(운동)·about(모델에 주는 한 줄).
- 세는 법 모델 · plan/measure-model.ts sdkMeasureModel — records/line-model.ts sdkLineModel 과 같은 꼴(Agent SDK outputFormat json_schema, 도구 없음, effort low, maxTurns 3, 20초 뒤 close). 모델: modelFor(cfg, "classify")(light 등급). source 목록은 SOURCES 레지스트리에서 만든다(modelSourceSpecs — id·about·aggs·units·filters·sumFields). 답은 toMeasure 가 아는 칸만 골라 period=층으로 만들고, draftMeasure 가 checkMeasure 로 다시 본다 — 틀린 모양·없는 source·없는 거르기 값·0 이하·예외·시간 초과(기본 20초, draftMeasure timeoutMs)는 check(by none). 모델이 check 를 주면 by model.
- 붙이는 때 · modules/plan.ts measureModelFor(cfg): 구독 열쇠(cfg.claudeOauthToken)가 있고 시험 모드(OTTO_TEST_MODE)가 아닐 때만. setup 에서는 만들기만, 부르는 것은 초안을 청할 때(POST /api/plan/measure/draft, measure 없이 만드는 목표, 비서 goal_add) 규칙이 못 읽었을 때뿐. 열쇠 없음·시험 모드면 예전처럼 규칙 → check. PlanStore.modelName() 으로 붙었는지 본다.
- 브리핑 · atMost 지출 목표의 아침 글은 기존 atMost 글 그대로(「주 목표 「…」 50,000/200,000원.」 — 「남았어요」·제안 없음). 코치 재료 글도 「남은」 없이.
- 시험: plan/measure.test.ts(새 — 저축·비상금·대출 check, 책 모으기는 독서, 부수입·월급 income, 지출 20만원 atMost·설명, F1-2 지출·쓰기 그대로, 10건 이상·50만원 이상 채우기 atLeast, 여행·점심 식사, 외식은 규칙 null, 가짜 모델 by model·규칙이 읽으면 안 부름·틀린 모양 6가지 check·check 답, 가짜 queryFn 으로 sdkMeasureModel 프롬프트·스키마·JSON 꺼내기), modules/plan.test.ts(HTTP 초안 4가지·외식 by none·모델 안 붙음, income·travel 셈, measureModelFor 열쇠·시험 모드), modules/briefings.test.ts(「이번 주 지출 20만원」 아침 글). 시험 서버(포트 28810~28813, 열쇠 없음·시험 모드)에서 POST /api/plan/measure/draft 로 저축·비상금 → check(rule), 부수입 → income, 지출 20만원 → atMost 「이하면 달성」, 올해 여행 3번 → travel, 외식 5번 이하 → check(none) 확인 후 lsof PID 로 끔.

합칠 때 닫은 것(반영함):
- U26 칸(404행 「규칙 초안」)의 「MeasureModel 인터페이스 — 이번에 붙인 모델 없음」 → 「H2-2 에서 붙임(plan/measure-model.ts, 열쇠 있고 시험 모드 아닐 때만)」으로 닫음 표시.
- U26 칸 「source 레지스트리」 줄에 income·meal·travel 더함(H2-2).
- 계획 단계 19행 「세는 법 제안 길 · 규칙 먼저, 모르면 light 모델」은 이제 구현과 맞음.

남은 것(이 단위 밖):
- 저축·잔액을 셀 source(자산 계정 잔액)는 가계부가 계정 잔액을 갖게 되면 더한다. 그때까지 check.
- 식사 기록에 외식·집밥 칸이 없어 「외식 N번」은 셀 수 없다.
- 실제 모델 답의 질(실측)은 운영에서 열쇠로 한 번 봐야 한다 — 시험은 가짜 모델만.

advisor 고침(2026-12-08, 정한 기본값 — 사용자에게 묻지 않음):
- 운동 먼저 · sourceOf 에서 운동 말(WORKOUT_WORDS)을 여행·식사보다 먼저 본다 — 「식사 후 운동 4번」·「저녁 식사 전 러닝 3번」·「여행 가서 러닝 3번」·「여행 전 운동 10번」은 운동 횟수(이 단위가 순서를 바꿔 낸 회귀).
- 「번 돈」 · 버는 동사(EARN_WORDS: 벌기·벌고·벌어·벌자·벌이·번 돈)와 수입 낱말(INCOME_WORDS)을 나눔. 「번 돈」은 앞이 숫자·수사(한·두·세·네·몇·열·…섯·곱·덟·홉)·「이」가 아닐 때만(「내가 번 돈」) — 「운동 3번 돈 아끼기」·「이번 돈 관리 지출 5건」은 수입이 아니다.
- 「최소화」 · AT_LEAST 의 「최소」는 「최소화」를 빼고(최소(?!화)), 「최소화」는 atMost 말. 「이번 달 지출 최소화 50만원」 → 지출 합 atMost.
- 「N원 이상 아끼기」 꼴 · 지출 source 로 읽힌 문장에 줄이는 동사(아끼·아껴·절약·줄이·줄여·최소화)와 「이상」 꼴 말이 함께면 규칙이 check(by rule, 모델에도 넘기지 않음 — moneyCheckLike, 저축 꼴과 같은 길). 아낀 양은 가계부 지출 합으로 셀 수 없다.
- 수입·지출 낱말이 함께 · 버는 동사가 있으면 수입, 없고 「지출·소비」가 함께 있으면 지출(「수입보다 지출 적게 지출 100만원 이하」 → 지출 합 atMost). 앞 기본값 「수입 말은 지출 낱말보다 먼저」를 이렇게 좁힘.
- 모델 길 방향 · MEASURE_SYSTEM 의 방향 줄을 「지출 합은 방향 말이 없으면 atMost, 「N원 이상 아끼기」는 check」로 맞춤(3행과 어긋나던 것). 모델 답이 expense+sum 인데 direction 이 없으면 draftMeasure 가 atMost 를 넣는다(모델이 atLeast 를 분명히 주면 그대로).
- 「원」 없는 금액 · moneyOf 가 「30만」·「5천」(원 없음)도 읽되, 지출·수입 낱말로 source 가 이미 정해진 뒤에만(draftByRules 의 expense·income 칸). 뒤에 숫자·보·걸음·번·회·권·편·개·건·명·km·킬로가 오면 돈이 아니다(「1만보」·「1만 건」). 「이번 달 식비 30만」 → 지출 합(식비) atMost. 금액·「돈」만으로 지출로 정하는 sourceOf 쪽은 예전처럼 「원」이 있어야 한다.
- 시험: plan/measure.test.ts 「H2-2 고침(advisor)」(운동 먼저 4문장, 번 돈 4문장, 최소화·이상 아끼기 check, 수입+지출 함께, 원 없는 금액, 가짜 모델 direction 없음 → atMost·atLeast 그대로·건수는 방향 없음, MEASURE_SYSTEM 줄). 시험 서버는 띄우지 않음(HTTP 초안 길은 modules/plan.test.ts 가 이미 지킴, 바뀐 것은 규칙 함수뿐).

## H3-1(2026-12-08) — 「오토야」 할 일 말 명령: 반복 말을 반복 규칙으로 읽기

정한 기본값:
- 읽는 반복: 「매일·날마다」→FREQ=DAILY, 「평일(마다)·주중 매일」→평일 5요일, 「매주 X요일(월수금·월요일 수요일 포함)·X요일마다·매 X요일」→FREQ=WEEKLY;BYDAY=…, 「주말마다·매 주말」→SA,SU, 「매달·매월 N일(마다)」→FREQ=MONTHLY;BYMONTHDAY=N. 반복 말은 제목에서 뗀다.
- 마감일: 따로 말한 날짜가 없으면 규칙에 맞는 첫날(오늘 포함, todos/repeat.ts nextDate 재사용). 시각 말은 dueTime. 날짜를 말했으면 그 날짜 그대로.
- repeat.ts 가 못 담는 반복(격주·격월·N주·N달마다·N일마다·매년·요일 없는 「매주」)은 null(에이전트로) — 한 번짜리 할 일로 만들지 않는다.
- (advisor 고침 뒤) 날짜를 못 읽은 「매달·매월·달마다」(「매달 월세」·「매월 말일」·「매월말」·「매달 25일까지」)도 null. 날짜가 여럿인 「매달 1일, 15일」·「1일 15일」·「1일과/하고 15일」·「매월 1, 15일」도 null(BYMONTHDAY 하나로 못 담음 — 틀린 할 일을 바로 만들지 않는다). 「일주일마다·하루마다·일주일에 한 번·하루(에) N번·매주 한 번·매달 N번·매일 두 번」 같은 횟수 말도 null.
- 「분기」는 「매 분기·분기마다·분기별」만 반복(null). 「3분기 실적 정리」「분기 보고서 작성」은 반복 아닌 한 번짜리 할 일.
- 「<날짜>부터」(오늘·내일·모레·글피·N월 N일·(다음 주) X요일 + 부터)는 시작 날짜: 첫 마감 = 그날 포함 이후 규칙에 맞는 첫날(nextDate(rule, 그 전날)), 제목에서 떼고 알림 글에 「내일부터 매일 반복 할 일 …」. 날짜로 못 읽는 「~부터」(「다음 달부터」)나 시작 날짜와 다른 날짜가 함께 있으면 null. 시각 「9시부터」는 시작 날짜가 아니라 dueTime.
- advisor 고침 확인: 시험 서버(포트 28880~28882, 시험 모드, lsof PID 로 끔)에서 POST /api/commands — 「매달 월세 보내기」·「매달 1일, 15일 정산」 unknown, 「내일부터 매일 영양제 먹기」 dueDate 2026-12-09·FREQ=DAILY·알림 「내일부터 매일 반복 할 일 「영양제 먹기」 넣었어요」, 「매주 월요일 분리수거 내일부터」 2026-12-14·BYDAY=MO, 「3분기 실적 정리」 반복 없는 할 일.
- 알림 글에 반복을 넣는다(「매주 월요일 반복 할 일 「분리수거」 넣었어요」). 확인 카드 detail 에는 todo_add 도구의 「반복 매주 월」이 보인다.
- 일정 길(일정·약속·회의 낱말)·기록 길(기록해·적어 끝맺음)·plan 은 그대로. 「매일유업」처럼 뒤에 한글이 바로 붙으면 반복이 아니다. intent 의 repeat 칸은 반복이 있을 때만 있다.
- (advisor 2차 고침 뒤) 둘째 날짜에 조사가 붙은 꼴(「매달 1일, 15일에」·「매월 10일, 25일은」·「1일 및 15일에」·「1일과 15일마다」·「1일이랑 15일날」)도 null. 「매달 5일 10일치 식단 짜기」·「매달 1일 15일분 정산」처럼 「N일치·N일분」(분량)은 날짜가 아니라 제목에 남긴다(BYMONTHDAY 는 앞 날짜).
- (advisor 2차 고침 뒤) 반복 말 + 날짜에 마감 조사(까지·안에·전에)가 붙은 꼴(「12월 20일까지 매일 운동」·「매일 운동 금요일까지」·「내일까지 매일 운동」)은 끝 날짜 뜻이라 null(에이전트로) — repeat.ts 가 끝 날짜를 못 담고, 첫 마감으로 읽으면 말한 뜻의 반대가 된다. 반복 없는 「금요일까지 보고서 내기 할 일 추가」는 그대로 마감(H2-1). 반복 + 조사 없는 날짜(「12월 20일 매일 운동」)는 그 날짜가 첫 마감.
- advisor 2차 고침 확인: 시험 서버(포트 28880~28882, 시험 모드, lsof PID 로 끔)에서 POST /api/commands — 「매달 1일, 15일에 정산」·「매월 10일, 25일은 급여 확인」·「12월 20일까지 매일 운동」 unknown, 「매달 5일 10일치 식단 짜기」 done(FREQ=MONTHLY;BYMONTHDAY=5·제목 「10일치 식단 짜기」), 「금요일까지 보고서 내기」 done(dueDate 2026-12-11·반복 없음).
- 알려진 한계: 「매일 9시 영양제 추가해」(할 일 낱말·일정 낱말 없이 시각)는 반복 말이 있으면 일정이 아니라 할 일로 본다(일정은 반복을 못 가짐).
- 알려진 한계: 「매주」·「마다」 없는 「월수금 운동 할 일 추가」는 반복 없는 한 번짜리 할 일 「월수금 운동」으로 읽힌다(시험은 「매주 월수금」만 본다). 「주 3회 운동」도 한 번짜리 할 일. 「매일 9시부터 10시까지 공부」는 time 09:00·제목 「10시까지 공부」(시각 범위를 못 읽음 — 반복 없는 길도 같다).

## H3-2(2026-12-08) — 말 명령 일정 읽기가 기록 캘린더도 읽게 (정해 둔 기본값)

1. 그날(intent.date) 일정 = Google(도구 결과 글) + `records/calendar-items.ts recordItemsIn`(반복·기간 펼침은 그 한 곳)을 시작 순 한 답으로 합친다. 기록 일정 줄은 Google 도구 글 첫 줄과 같은 꼴(`12월 8일 (화) 21:00 ~ 22:00  제목`), 시각·제목만(장소 안 붙임).
2. 실패 규칙은 g2/hud-events.ts 와 같다: Google 실패·미연결 + 기록 일정 있음 → 기록만으로 read(Google 이 연결 문제가 아닌 오류면 끝에 「(Google 일정은 못 읽었어요)」); Google 미연결·재연결 필요 + 기록 캘린더 있음 + 0개 → 「오늘 일정 없어요」 read; Google 실패(연결 문제 아님)·기록 0개, 또는 기록 캘린더 자체가 없고 Google 도 실패 → 전처럼 failed. 「미연결」 판별은 도구 오류 글이 「Google 다시 연결 필요」로 시작하는지로 한다.
3. run.action 은 `google.calendar_list_events` 그대로(감사 로그 command.read 유지). Google 도구가 없어도 기록 캘린더가 있으면 읽는다. 바깥 호출은 더하지 않았다(DB 읽기만).
4. 일정 만들기(calendar_add → Google)·parse.ts·writeOf·todo_read·안경 heard() 는 그대로.
5. 에이전트(비서) 길: F1-3 `records_read`(mcp/otto-tools.ts, plan/tools.ts 가 감쌈)가 calendar 앱을 읽을 수 있다 — 다만 줄 그대로(newest first)라 매주 반복·기간 일정을 날마다 펼치지 않는다. 에이전트가 「오늘 일정」을 물을 때 반복 일정이 빠질 수 있음 → 에이전트용 펼친 일정 읽기 도구(recordItemsIn 사용)는 후속 후보. 이번 단위 범위 밖. **[닫음 — H4-3: records 묶음 schedule_read, docs/open-items.md H4-3]**

## H3-3(2026-12-08) — docs/report.md·CURRENT.md 를 H2 묶음 반영 상태로 바로잡기

정한 기본값(사용자에게 묻지 않음):
- 숫자는 631caa1 에서 직접 다시 돌린 값: 총 4,162(core 1,900(184 파일)·web 1,191·relay 293·cutover 220·g2 191·shared 157·google 138·claude-code 72), typecheck 종료 0, check-secrets·momo-coverage(756/126/0) 통과.
- 단위 수는 71 → 73(H2-1·H2-2 더함). H3 단위는 합쳐진 뒤에 센다.
- H3-1·H3-2 는 이 단위를 쓴 시점에 master 에 안 합쳐져 「찾음·고침 대기」로 적었다. 합칠 때 report 머리·§7·CURRENT 요약을 「고침(커밋)」으로 바꾼다.
- open-items.md 줄 수 표기는 1,487줄(합칠 때 줄이 늘면 다시 센다).

## H4-1(2026-12-08) — 「오토야」 말 명령: 목표 말이 할 일·운동 기록으로 새는 것 막기, 날짜 있는 읽기

정한 기본값:
- 목표 말: 「목표」 낱말(「목표물」 아님)이 있고 「할 일」 낱말이 없으면 할 일·기록 길로 보내지 않는다. 넣기 끝맺음(추가·넣어·등록 …, 목표에만 「세워·정해·설정해」) 또는 「목표로·목표는」이 있고 층 말이 하나 있으면 규칙 intent goal_add(level·date·when·text). 층 말: 이번 주·금주·주간 → week(오늘), 다음 주·담주 → week(다음 주 월요일), 이번 달·이달·금월·월간 → month(오늘), 다음 달·담달 → month(다음 달 1일), 올해·금년·연간 → year(오늘), 내년 → year(내년 1월 1일).
- 목표 말인데 층 말이 없거나 둘 이상이거나, 끝맺음이 없거나(「이번 달 목표 러닝 60km」), 묻는 말(?·어떻게·뭐·몇·됐 …)이거나, 「기록해·적어」 끝맺음(「이번 주 목표 달성 기록해」 — 목표인지 기록인지 모름)이면 null(에이전트 — goal_add 도구가 있다). 어느 쪽이든 할 일·기록 한 줄은 만들지 않는다.
- 목표 말이라도 예전 길로 두는 것: 「할 일」 낱말이 함께(「목표 달성 축하 메일 쓰기 할 일 추가」 → 할 일), 날짜·시각 말이 있음(「내일 3시 목표 점검 회의 넣어」 → 일정), 기간 마감(「이번 주 안에 목표 정리 추가」 → 할 일, 마감 그 주 일요일), 기록 앱 넣는 곳 조사(「일기에 … 목표 이뤘다고 적어줘」 → 기록).
- 목표 제목: 층 말과 「목표(로·는·를·에 …)」·「새」를 떼고 cleanTitle. 세는 법은 PlanStore.create 의 초안 규칙 그대로(규칙 → 모델 → check, 층은 말한 층 — measure.period = level).
- 실행: 승인 행동 plan.goal_add(modules/commands.ts — plan 서비스가 있을 때만 등록), reversible:true, ref = 만든 목표 ID, undo = PlanStore.remove(그 목표 지우기; 이미 없으면 「이미 지운 목표예요」). 감사 로그는 말 명령 기존 꼴(command.executed actor wake·decided_by wake) + 계획 저장소 plan.goal.create(actor command). 부름 없는 감지 말은 확인 카드(heard 의 WRITE_KINDS 에 goal_add).
- 결과 알림(O-17 「한 줄로 확인」): 「<층 말> 목표 「<제목>」 넣었어요 — <세는 법 한 줄>」(예: 「이번 주 목표 「운동 3번」 넣었어요 — 운동 기록 횟수, 월~일, 3번이면 달성」) + 되돌리기. 권장 상한을 넘으면 「(권장 N개를 넘었어요 — 지금 M개)」를 붙인다. 되돌림 알림은 「되돌렸어요 — 이번 달 목표 「러닝 60km」」(넣었어요 뒤 「 — …」 설명은 뗀다).
- 할 일 읽기 날짜: 날짜 말(내일·모레·글피·요일·N월 N일)이 오늘이 아니면 그날 마감인 열린 할 일만 읽고 머리 글 「내일(2026-12-09) 할 일 N개」. 기간 말(이번 주·다음 주·주말·이번 주말·다음 주말·이번 달·다음 달)이면 그 기간 마감인 열린 할 일(「이번 주(2026-12-07~2026-12-13) 할 일 N개」). 날짜 말이 없거나 「오늘」이면 예전 그대로(todo_list which=today — 날짜 없음·밀린 것 포함). 할 일 저장소를 못 찾으면 unknown.
- 날짜 있는 할 일 읽기는 CommandService 의 주입 todosDue(start, end)(modules/commands.ts — TodoStore.listOpen limit 500 을 마감으로 거름, 마감 순). 반복 할 일은 저장된 다음 마감 하나로만 잡힌다(「내일 할 일」에 매일 반복의 내일 차례를 펼치지 않음).
- 기간 범위: 이번 주·다음 주 = 그 주 월~일(plan/period.ts periodOf — 계획 층과 같은 주), 주말·이번 주말 = 그 주 토~일, 이번 달·다음 달 = 1일~말일. 「오늘 이후만」으로 자르지 않는다(그 주 앞날의 열린 할 일 = 밀린 것도 보임).
- 일정 읽기 기간: calendar_list_events 를 start~end 로 한 번, 기록 캘린더 일정은 날마다 recordsOn(day) 으로 펼쳐 합치고(여러 날 일정의 같은 줄은 한 번) 시작 때(날짜+시각) 순으로. 기간은 62일까지. 「이번 주 금요일」처럼 뒤에 요일이 오면 기간이 아니라 날짜 말.
- 못 읽는 날짜 말(어제·그제·지난주·저번 주·지난달·다다음·올해·내년·작년·연말·월말·연초·분기·상·하반기·「N월」(일 없음)·「N일」)이 읽기에 있으면 「오늘」로 줄여 답하지 않고 null(에이전트).
- 기간 마감: 「이번 주 안에·까지·안으로·내에·이내」·「금주까지」 → 그 주 일요일, 「다음 주까지」·「담주 안에」 → 다음 주 일요일, 「이번 주말까지」 → 그 주 일요일, 「이번 달 안에·까지·말까지·말일까지」·「이달 안에」 → 그 달 말일, 「다음 달까지」 → 다음 달 말일. 제목에서 떼고 알림은 「이번 주까지 할 일 「보고서 내기」 넣었어요」. 반복 말과 함께면 H3-1 규칙대로 끝 날짜 뜻이라 null.
- 확인: 시험 서버(포트 28800~28803, 시험 모드, 빈 시험 데이터 폴더, lsof PID 로 끔)에서 POST /api/commands 「오토야 이번 달 목표 러닝 60km 추가해줘」 → done·plan.goal_add·알림 「이번 달 목표 「러닝 60km」 넣었어요 — 러닝 거리 합, 1일~말일, 60km이면 달성」, GET /api/records/workout {"records":[]}, GET /api/plan month 에 「러닝 60km」(workout run distance sum 60, 2026-12-01~12-31). 「내일 할 일 뭐야」 → 「내일(2026-12-09) 할 일 0개」, 「이번 주 일정 알려줘」 → 「이번 주 일정 없어요」(Google 미연결), 「이번 주 안에 보고서 내기 할 일 추가」 → 「이번 주까지 할 일 「보고서 내기」」.

남은 것:
- 「목표」 없이 목표를 말하는 꼴(「이번 달 러닝 60km 달리기로 했어」)은 그대로 기록·할 일 길 — 규칙으로 가르기 어렵다. 다음에 본다면 「~하기로(했어)」 꼴.
- 반복 할 일의 날짜 읽기 펼침(매일 반복이 「내일 할 일」에 나오기)은 하지 않았다.

## H4-2(2026-12-08) — 기록 한 줄: 말한 넣는 곳 지키기, 이체·적금이 지출 합에 섞이는 것 막기

- 빈 곳: 「오토야 오늘 일기에 산책했다고 적어줘」(H2-1 이 기록 길로 넘김)·「일기에 오늘 산책했다고」를 규칙이 「산책」만 보고 운동(걷기)에 넣어 주 「운동 N번」 목표가 한 번 늘었다(O-15 — 말한 곳이 먼저). 「적금 50만원 이체」·「카드값 …」이 지출로 들어가 달 지출 합·범주 없음 합·지출 예산 목표(H2-2 atMost)가 부풀었다(레지스트리 kind transfer 가 있는데 규칙·모델 지시가 만들지 않음). 「이번 달 목표 러닝 60km」도 러닝 기록이 됐다.

정한 기본값(사용자에게 묻지 않음):
- 넣는 곳 말 · records/line-parse.ts placeOf. 「일기에·일기장에·메모에·메모장에·가계부에(가계부 기록에)·식사 기록에·독서 기록에·여행 기록에·운동 기록에」(조사 에·에다·에다가, 앞은 낱말 경계) 또는 머리 「일기:」「메모 :」. H2-1 command/parse.ts RECORD_PLACE 와 같은 낱말(식사·독서·여행·운동은 「기록」이 붙을 때만).
- 일기·메모 · 넣는 곳 말을 뗀 나머지 글을 bodyMd 한 줄로. 적으라는 끝맺음(적어·써·기록해·남겨·메모해·저장해·넣어·추가해·올려 + 줘·둬 …)·인용 꼬리(「~다고」 → 「~다」, 「~(이)라고」 뗌)·감싼 따옴표를 뗀다. 머리 날짜 말(오늘·어제·그제·그저께)은 date — 일기는 없으면 오늘, 메모는 말했을 때만 date. 제목(title)은 비움(알림 글은 본문 앞 20자).
  - 적으라는 끝맺음이 없고 묻는 말(?·뭐·언제·얼마·몇·보여·알려·읽어·찾아·있어 끝 …)이면 null — 「오늘 일기에 뭐 썼어?」가 일기 줄이 되지 않게. 본문이 비면 null.
- 다른 앱(가계부·식사·운동·독서·여행) · 넣는 곳 말을 뗀 글을 예전 규칙으로 읽고 그 앱 항목만 남긴다(「가계부에 점심 김치찌개 12,000원」 → 가계부만, 식사는 안 만듦). 남는 것이 없으면 null.
- 규칙 null + 넣는 곳 있음 · line.ts 가 모델에 그 앱 하나만 주고(LineModelInput.place, 프롬프트 「넣는 곳: …」) 답의 다른 앱 항목은 버린다(droppedApps). 모델이 없으면 failed(다른 앱에 넣지 않음). parsed_json.place 에 앱 이름.
- 이체(kind transfer — 범주 = 어디로, 결제 수단 = 어디서, registry 주석 꼴) · 금액이 있고
  - 카드값·카드 대금 → 범주 「신용카드」(부채 계정, 동사 상관없음),
  - 적금·예금·비상금·저축·저금·투자/증권/주식 계좌 → 그 이름(동사 상관없음 — 「적금 50만원」만으로도 이체),
  - 「…통장으로/통장에」 + 옮김 동사(이체·옮김·넣음·입금·보냄·송금) → 앞 낱말이 없거나 내 통장 말(내·제·다른·생활비·비상금·저축·파킹·월급·용돈·모임·CMA)일 때만 이체(「생활비 통장」, 내·다른 → 「은행 통장」).
  - 결제 수단 = 「X 통장에서」면 「X 통장」, 없으면 「은행 통장」(현금 말만 있으면 「현금」).
  - 들어왔·받았·이자·환급·만기·해지·깼 이 있으면 이체로 보지 않는다(예전 수입·지출 규칙).
  - 사람·가게에게 보낸 이체·송금(「엄마한테 10만원 이체」·「엄마 통장으로 10만원 이체」)은 예전대로 지출. 메모는 받는 곳 말·옮김 동사를 뺀 나머지(없으면 비움). 이체 줄에는 식사를 만들지 않는다.
- 수입 말 더함 · INCOME_RE 에 「들어왔·들어옴」(「적금 이자 2만원 들어왔어」가 지출로 들어가던 것 → 기타 수입).
- 목표 문장 · 넣는 곳 말을 뗀 글에 「목표」가 있으면 규칙은 null(모델로, 모델 없으면 failed). 일기·메모에 넣는 곳 말이 있으면 「목표」가 있어도 본문으로 넣는다.
- 모델 지시(LINE_SYSTEM) · 가계부 kind 목록 expense·income·transfer 와 이체 뜻, 넣는 곳이 주어지면 그 앱에만·일기 메모는 bodyMd, 목표·계획 문장은 빈 목록.
- 그대로 둔 것 · 이미 든 줄(마이그레이션 없음), 되돌리기, H1-1 운동 짝 맞추기, 달 합계·지출/수입 source 셈(이미 kind=expense/income 만 셈 — store.ledgerMonth·plan/measure.ts). command/parse.ts 는 건드리지 않음(H4-1 몫) — 「오토야 이번 달 목표 러닝 60km」가 말 명령에서 어디로 가는지는 parse.ts 가 정한다(parseLineByRules 가 null 을 주므로 기록 첫 갈래로는 가지 않음).
- 알려진 한계: 「메모에 …」 꼴이면 말 명령 parse.ts 가 parseLineByRules 로 먼저 기록 길에 보낸다(질문 꼴은 null 이라 안 감). 「적금 깼어 300만원」처럼 저축에서 나온 돈은 이체(어디서 = 적금)로 읽지 않고 예전 규칙(지출·수입).
- 시험: records/line-parse.test.ts(넣는 곳 일기·메모·묻는 말 null, 다른 앱 그 앱만·못 읽으면 null, 이체 8꼴, 목표 null), records/line.test.ts(일기 한 줄·운동 0, 메모·가계부, 넣는 곳 + 모델 없음 failed, 모델에 그 앱만·다른 앱 버림, 이체 2줄 + 엄마 이체 + 커피 → ledgerMonth 지출 104,500·expense source sum 104,500, 목표 문장 failed). 시험 서버(포트 28810~28813, 시험 모드·뒤 작업 끔·합성 데이터 폴더)에서 POST /api/commands 「오토야 오늘 일기에 산책했다고 적어줘」 → 「일기(산책했다)에 넣었어요」, GET /api/records/diary 줄 1, GET /api/workouts/week 횟수 그대로·운동 줄 늘지 않음, POST /api/records/line 적금·카드값 이체 뒤 ledger/summary 지출이 엄마 이체 100,000 만 늘어남, 목표 문장 unparsed 확인 후 lsof PID 로 끔.

## H4-3(2026-12-08) — 비서 일정 읽기가 기록 캘린더의 반복·기간 일정을 펼쳐 읽게 (정해 둔 기본값)

H3-2 5번 「후속 후보」를 닫는다.

1. 도구 `schedule_read {from, to?}`(records 묶음, kind read — 승인 카드 없음). 한국 날짜 YYYY-MM-DD, to 없으면 from 하루, 한 번에 최대 31일(넘으면 오류 글). 잘못된 날·거꾸로도 오류 글.
2. 펼침은 `records/calendar-items.ts recordItemsIn` 재사용(규칙 복사 없음). 날마다 한 번씩 불러(그날 정오 ms) 날짜 순 → 그날 안 시작 순(byStart)으로 줄을 낸다. 여러 날 일정은 걸친 날마다 한 줄 + 「(시작일 ~ 종료일)」 꼬리표.
3. 줄 꼴: `2026-12-14 (월) 19:00 ~ 20:00  제목` / 종일 `… 종일  제목`. 장소·메모는 안 붙인다(필요하면 records_read).
4. 기록 캘린더가 없거나 비면 `(해당 기간에 기록 일정 없음)` 성공(오류 아님). 보관함은 레지스트리 앱이 아니라 읽히지 않는다(DB 읽기만, 바깥 호출 없음).
5. records 묶음 안내(guide)에 「일정 질문은 Google 일정 도구와 schedule_read 를 함께 본다」 한 줄. MCP(바깥) 도구 목록은 그대로(읽기 둘 — todo_list·records_read). command/parse.ts·records/line*.ts 는 건드리지 않았다.
6. 코드: apps/core/src/records/schedule-tool.ts, modules/record-lines.ts(addTools). 시험: modules/plan-tools.test.ts, record-lines.test.ts(묶음 목록).

## H4-4(2026-12-08) — report·CURRENT 시험 숫자·open-items 줄 수를 master 11ae897 로 바로잡기

정한 기본값(사용자에게 묻지 않음):
- report 숫자 기준 · master 에서 pnpm -r --workspace-concurrency=1 test 를 실제로 돌린 값(4,183)을 머리·§3 표·CURRENT 요약에 같이 쓴다 · 표 합과 어긋난 채 남지 않게.
- H4-1~H4-3 표기 · 합쳐지기 전엔 「찾음·고침 대기」, 합칠 때 실제 시험 수로 다시 맞춘다 · 안 합친 것을 고쳤다고 쓰지 않으려고.
- open-items.md 줄 수 · report §6 은 wc -l 값(1,521)을 쓴다(합칠 때 다시 잰다).

## 디자인 개편

### D1-F1 — 디자인 토큰·글꼴·공통 부품에서 정한 기본값 (2026-12-09)

추천값으로 정했다. 바꾸려면 여기와 `docs/design.md` 를 함께 고친다.

#### 정한 것
- **부품 자리**: `apps/web/src/design/` — `tokens.css`·`motion.css`·`base.css`·`type.css`·`parts.css` 를 `design.css` 하나가 이 순서로 묶고 `main.tsx` 가 불러온다. 부품은 `design/index.ts` 에서 내보낸다(`page.tsx`·`row.tsx`·`words.tsx`·`field.tsx`·`marks.tsx`·`rails.tsx`·`sheet.tsx`·`otto-dot.tsx`·`icon.tsx`). 클래스 접두는 `d-`, 글자 단계는 `t-`.
- **어두운 판(Stage)**: `.d-dark` 클래스가 어두운 토큰을 강제한다. `tokens.css` 의 손으로 고른 다크 블록과 같은 선택자 목록이다.
- **시트 뒤 물러남**: 시트가 뜨면 `<html data-sheet="open">`. 뒤 덩어리에 `.d-behind` 를 단 틀만 0.97 로 물러난다(데스크·틀 단위가 단다).
- **움직임 변수**: `--m-이름` 은 「지속 곡선」 한 덩어리, `--m-이름-d`·`-e` 는 따로 쓸 때. JS 값은 `spring.ts` 의 `MOTION`(시험이 CSS 와 같은지 본다).
- **줄 긋기**: 여러 줄에서도 그어지게 `background-size` 로 240ms 에 긋는다(transform 만 움직인다는 규칙의 예외 하나). 방금 넣은 줄의 인주 물(`--seal-wash`)도 바탕색 움직임이다.
- **숫자 굴림**: 바뀐 자리만 Web Animations 로 굴린다. 처음 그릴 때와 움직임 줄이기에서는 굴리지 않는다.
- **견본 지면 `#/design`**: 이 컴퓨터 주소(127.0.0.1·localhost)로 열 때만 연다. 시험 모드는 늘 127.0.0.1 에 묶이므로(core: `OTTO_ACCESS=off` 는 127.0.0.1 + 시험 모드에서만) 웹이 시험 모드를 따로 묻지 않는다. 따로 떼어 받는 조각이라 운영 첫 화면 묶음에 들어가지 않는다.
- **PWA 아이콘**: 종이 바탕 + 인주 원(지름 512 의 36%). 주소 꼬리 `?v=20261209`.
- **테마**: 밝은·어두운·시스템. 옛 색 테마 저장값(`otto.colorTheme`)은 읽지 않고 남겨 둔다(지우는 코드를 따로 두지 않음).
- **설정 화면 낱말**: 「밝게·어둡게」를 「밝은·어두운」으로.

#### 임시 다리(갈아타는 동안만 — 마지막 단위가 지운다)
- `design/legacy-vars.css`: 낡은 변수 이름(`--bg`·`--surface`·`--accent`·`--plum`·`--fs-*`·`--r-*`·`--shadow*` …) → 새 토큰. 회색 바탕 + 흰 카드는 종이 한 장으로, 자홍은 인주로, 그림자는 없음으로, 모서리는 4 로.
- `design/legacy/legacy.css`: 지운 `styles.css`·`frame.css`·`otto-screens.css`·`otto.css`·`ui/ui.css` 의 규칙에서 변수 정의(`:root`·테마 블록)와 전역 바탕 규칙을 뺀 나머지. 아직 안 바꾼 화면(앱 틀·대화 시트·세션 화면 등)이 깨지지 않게 둔다. `html`·`body` 규칙은 `:has(.app)` 로 낡은 틀이 있을 때만 건다. 700 이상 굵기는 600 으로 바꿨다.
- `design/legacy/legacy-cover.css`: 낡은 카드·배지·탭·KPI 를 「상자 없음」으로 덮는다(카드 → 위 괘선, 배지 → 눈썹 글, 탭 → 낱말 줄).
- `design/legacy/legacy-ui.tsx`: 옛 `ui/card.tsx`·`badge.tsx`·`tabs.tsx` 를 한 파일로 옮겼다. `ui/index.ts` 가 다시 내보내 낡은 화면의 이름이 그대로 산다. 새 화면은 쓰지 않는다.
- 화면 단위는 제 화면에서 낡은 변수·클래스를 다 없애고, `legacy.css` 에서 제 화면 규칙을 지운다. 마지막에 `grep` 으로 참조 0 을 보고 legacy 넷을 지운다.

#### 남은 것
- 앱 틀(위 머리 막대·아이콘 탭·레일)은 아직 낡은 모양이다. 데스크·목차 단 단위가 바꾼다.
- `records/records-space.css` 의 기록 색 정의(hex 87줄)는 기록장 단위가 `--grain-*` 로 바꾼다. 시험은 그 수가 늘지 않게만 본다.
- iOS PWA 에서 세 글꼴·`opsz` 축 표시는 기기에서 보지 못했다(가설로 둔다).

### D1-F2 — 앱 뼈대에서 정한 기본값 (2026-12-09)


D1-F2(docs/design.md §4 전부, §5.6 시트 틀, §5.3 렌즈 약속)를 하며 묻지 않고 정한 것. 뒤 단위가 바꿀 수 있다.

#### 틀
- 문서는 고정 높이(`html:has(.shell)` overflow hidden)이고 본문 단(`.shell-main`)이 스크롤한다. 세션 화면이 꽉 찬 높이를 써야 해서다. 스크롤 접힘(`useScrollFold`)도 본문 단의 스크롤을 본다.
- 중간 폭(700~1099)에는 OTTO 여백 단이 없다. 목차 단과 본문 단을 두고, 대화는 아래 시트로 연다(§4.3 의 오른쪽 시트 대신). 오른쪽 시트는 넓은 화면에서 여백 단을 접었을 때 쓸지 뒤에 정한다.
- 넓은 화면에서 ⌘\ 로 여백 단을 접고 편다. localStorage `otto.marginClosed` 에 남긴다. 접으면 떠 있는 데스크가 본문 단 가운데 아래에 OTTO 줄만으로 나온다.
- 세션 화면(`#/workshop/session/…`)에는 데스크와 여백 단이 없다. 세션은 제 입력창이 있다.
- 폰 상태 점은 본문 단 오른쪽 위에 둔다. 지면과 함께 올라간다. 넓은 화면에서는 목차 단 아래 「나와 OTTO」 옆에 둔다.
- 자리 바꿈 전환은 View Transitions(본문 단만 8px 교차 페이드)이고, 지원하지 않거나 움직임 줄이기면 바로 바꾼다.

#### 데스크 · 줄 하나로 모든 길
- 차례: `#이름` → 시키기(DispatchFlow) → `/api/commands`(via input) → 칩이 적기면 `/api/records/line` · 할 일이면 `/api/todos` → 그 밖은 대화(`routed:true`, 대화 쪽이 명령을 다시 묻지 않음).
- 「할 일」 칩은 명령 API 가 못 읽었을 때 `POST /api/todos {title}` 로 넣는다. 되돌리기는 `DELETE /api/todos/:id`.
- 명령 API 가 인증 오류가 아닌 실패를 내면 다음 길로 넘어간다(줄을 잃지 않게).
- 대화 안의 옛 입력창(composer)은 셸 안에서 CSS 로 숨긴다. OTTO 줄이 입력 하나를 맡는다. 그래서 답 생성 중 「멈춤」·첨부 단추가 지금은 없다 — 대화 단위(D2 계열)가 OTTO 줄 쪽으로 옮겨야 한다.
- 「+ 사진·파일」 칩: D1-F2 다듬기에서 **사진만** 넣었다(POST /api/photos → 영수증 「사진에 넣었어요 — 되돌리기」 = DELETE /api/photos/:id). PDF 등 파일, 대화에 첨부해 묻기는 아직 — 대화 단위가 OTTO 줄로 첨부 길을 옮길 때 같이.
- 기록 자리 갈래 미리보기는 정규식 미리 읽기(돈·먹은 것·몸·말)다. 실제 갈라 넣기는 core `/api/records/line` 이 한다. 둘이 다를 수 있다(가설: 흔한 한 줄은 맞는다).
- 마이크: 짧게 누르면 이어 받아쓰기, 350ms 넘게 누르고 놓으면 보내기, 왼쪽으로 64px 밀면 취소.

#### 목차 단 · 요약
- 기록 요약은 `/api/today` 의 strip.gaps(오늘 빈 기록)로 쓴다. 빈 곳이 없으면 「오늘 다 적었어요」.
- 작업실 요약은 승인·내 차례 배지(home.warn)가 있으면 그 수를, 없으면 보고판의 내 차례 수를 쓴다.
- 프로젝트 목록은 내 차례 → 움직이는 것 → 조용한 것 차례로 9개까지, 넘으면 「모든 프로젝트 N」.

#### 지운 것 · 임시로 남긴 것
- 지움: tabbar·rail·side-nav·phone-more·ask-bar·ring-mark·conn-dot·nav-resizer·nav-width 와 시험. 이벤트 API 는 `shell/line-events.ts` 로 옮겼다. docs/migration.md §2.1 안 옮김 목록에 한 줄 더했다.
- 임시: `workshop-list.css` — 옛 side-nav.css 의 줄 모양만 남겨 작업실 세션 목록·맡긴 일 목록이 쓴다. 작업실 화면 단위가 지운다.
- 각 자리 화면 안(오늘·기록 등)은 아직 옛 모양이다. 화면 단위들이 새로 짠다. `design/legacy/` 의 옛 틀 규칙은 아직 걷어내지 않았다(셸 클래스와 겹치지 않음).
- ⌘K 찾기 시트 모양은 바꾸지 않았다.

### D1-F2 다듬기 — 남긴 것 (2026-12-09)
- 영수증 글은 화면이 짓는다: `/api/records/line` 은 `made[].app` 으로, `/api/commands` 의 기록 한 줄(action records.line)은 notice 의 앱 이름을 갈래 이름(돈·몸·먹은 것·글·읽은 것·다닌 곳…)으로 바꾼다. core 의 명령 결과(ExecOutcome)가 made 의 app 목록을 직접 주면 notice 를 읽지 않아도 된다 — core 쪽 단위가 바꾼다. core 의 notice 글 자체(「가계부(…)에 넣었어요」)는 들은 것·명령 기록에 아직 그대로 보인다.
- 대화 시트·여백 단 머리는 한 줄(눈썹 글 + 「지난 대화 · 새 대화」 + ⋯ 이름·지우기). 시트의 「닫기」는 화면 읽기용으로만 남겼다(아래로 끌기·바깥 누르기·Esc). 여백 단에는 「닫기」가 없다(새 대화가 빈 상태로 돌린다).
- 대화 본문은 아직 낡은 chat-parts 모양이다: 날짜 가름 「— 오늘 —」, 시각 붙은 내 말 칩. OTTO 점만 10px 로 줄이고 첫 줄 가운데에 맞췄다(말풍선 걷음). 대화 단위가 §5.6 대로 다시 짠다.
- 시험 모드(OTTO_TEST_MODE=1)에서도 `/api/otto` 가 실제 claude 를 불러 「Not logged in · Please run /login」이 OTTO 답으로 뜬다. 미리 보기에서 대화 장면을 볼 수 없다. 추천: 시험 모드는 가짜 답을 주고, 실제 오류는 caption 한 줄 「지금 답을 못 받았어요 · 다시」로 — 대화 단위 몫.
- 폰 상태 점 자리: 틀이 폰 `.shell-screen` 첫 자식 오른쪽에 44px 를 비운다. 화면 단위가 Masthead 로 점을 품게 되면 이 규칙을 걷는다.
- 뜻 칩 줄: 데스크 안 폭 360 아래(320 폰·여백 단)에서는 `# @ +` 뒤 낱말(프로젝트·날짜·사진)을 접고 기호만 둔다(이름은 aria-label·title).
- 넓은 화면 여백 단의 OTTO 줄·시키기 알림·영수증은 상자 없이 위 1px 괘선 + 줄이다. 대화 시트 발에서는 발이 괘선을 가지므로 줄의 괘선을 뺀다.

### D2-8 OTTO 대화 경험 — 정한 기본값과 남은 것 (2026-12-09)

새로 짠 곳: `apps/web/src/otto/`(conversation.tsx·conversation-model.ts·turn.tsx·receipt-line.tsx·suggestions.tsx·find.tsx·otto.css).
지운 곳: `chat-sheet.tsx`·`chat-sheet.test.tsx`·`side-conversation.tsx`·`command-palette.tsx`.

#### 정한 기본값
- **영수증이 붙는 자리.** OTTO 가 한 일은 명령 기록(`command_runs`, 그 대화의 `thread_id`)에서 읽는다. 명령이 생긴 시각(2초 앞당겨 봄) 바로 뒤의 OTTO 말 아래에 붙인다. 붙을 OTTO 말이 없으면 대화 끝에 따로 남는다.
- **확인 줄.** 그 대화의 기다리는 승인(`approvals`, pending)은 같은 꼴 「일정 넣을까요 · … 넣기 · 그만」, `--seal-wash` 바탕(내 차례). 넣기 = `POST /api/approvals/:id/approve`, 그만 = `…/deny`.
- **되돌리기.** `POST /api/commands/:id/undo`. 되돌린 줄은 글 위로 줄이 그어지고 「되돌림」.
- **영수증 글.** 명령 `summary` 「할 일: 러닝 (내일 07:00)」 → 「할 일 넣음 · 러닝 · 내일 07:00」. summary 가 없으면 `action` 으로 낱말(할 일·일정·기록·메모·기억·메일 초안), `notice` 끝의 「넣었어요」는 뗀다.
- **peek 에 보이는 것.** 답 하나. 답이 오기 전엔 내 말 칩 + 생각 중 줄, 답 글이 오기 시작하면 내 말도 접는다. 처음이 보이게 맞춘다. half·full 은 대화 전체 + 날 머리(「어제」「12월 7일 월」).
- **멈춤 자리.** OTTO 줄에서 보낸 첫 글 = peek. 찾기·알림에서 지난 대화를 열면 half. 열린 대화에 이어 말하면 지금 높이 그대로.
- **맥락 떼기.** 머리 label 「오늘을 보며」를 누르면 「맥락 없이」(빈 고리)로 바뀌고, 그동안 보내는 글에 화면 맥락을 붙이지 않는다. 다시 누르면 붙는다. 대화를 새로 열면 그대로 둔다.
- **생각 중.** OTTO 점 `thinking` + 한 줄 글(도는 도구가 있으면 「일정 살펴보는 중」). 옆 낱말 「그만」 = `POST /api/threads/:id/interrupt`(옛 입력창의 멈춤 단추를 옮김).
- **문장 페이드.** 흘러오는 동안은 문장마다(굵게만 살림), 끝나 저장된 답으로 바뀔 때는 문단마다 140ms 차로 페이드.
- **쓴 도구.** 답 아래 caption 한 줄 「일정 살펴봄 · 기억 찾아봄」(모르는 도구 이름은 빼고, 같은 것은 한 번). 도구 칩·펼침은 없앴다.
- **만든 것(결과물).** 영수증 꼴 「문서 만듦 · 회의록 — 열기」(https 만 열기).
- **OTTO 가 아직 말하는 중**(409): 토스트 대신 대화 아래 caption 한 줄 + 글을 OTTO 줄에 돌려준다.
- **찾기 묶음.** 지난 대화 · 프로젝트 · 기록 · 세션 · 화면 · 하기 순. 기록은 찾기를 열 때 레지스트리 앱(돈·몸·먹은 것·글·메모·읽은 것·다닌 곳·일정)에서 지난 180일, 앱마다 300줄을 모아 화면에서 거른다. 보관함은 레지스트리에 없고 목록 `RECORD_LENS` 에도 없어 나오지 않는다. 빈 글이면 최근에 간 곳 + 지난 대화 다섯. 못 찾으면 「OTTO 에게 묻기」(그 글을 OTTO 줄에 채움).
- **넓은 화면 여백 단 빈 상태.** 오늘 OTTO 가 먼저 한 말(메인 대화의 오늘 답, 새 것 셋)을 가는 세로 괘선으로 이은 점 줄로 쌓고, 그 아래 「이렇게 물어보세요」 제안 셋. 제안 문장은 `shell/margin-column.tsx` 의 `SUGGEST` 한 벌을 그대로 쓴다.
- **미리 보기 가짜 데이터.** `scripts/preview/build.ts` 에 대화에 묶인 명령 하나(어제 21:51 「할 일: 들은 것 화면 와이어 그리기 (내일 10:00)」)를 더했다. 영수증 줄이 가짜 데이터에서 보이게 하려는 것.

#### 남은 것(뒤 단위)
- `otto-chat.tsx`(옛 대화 부품·입력창 Composer)는 `tasks-view.tsx`·`news-feed.tsx`·`otto-attach.test.tsx`·`tasks.test.tsx`·`cc-screen/chat-room.test.tsx` 가 아직 쓴다. 그 화면 단위가 걷어 내면 지운다. 같은 까닭으로 `chat-parts.*`(세션 대화)·`code-block.tsx`·`link-text.tsx`·`mo-parts.tsx`·`talk-refs.tsx`·`news-feed.tsx`·`news-waiting.tsx` 는 이 단위에서 건드리지 않았다(작업실·들은 것·설정 단위 몫).
- `shell/shell.css` 의 `.chat-margin`·`.chatsheet*`·`.shell-margin-empty`·`.shell-said`·`.shell-suggest` 규칙과 `shell/margin-column.tsx` 의 `MarginEmpty` 는 이제 쓰이지 않는다. shell 은 고치지 않는 약속이라 남겼다 — 뼈대 단위가 지운다.
- 대화 이름 바꾸기·지우기(옛 ⋯ 메뉴, `threads.tsx ConvMenu`)는 머리에서 뺐다(머리는 「지난 대화 · 새 대화」 둘만). 찾기 결과 줄이나 「나와 OTTO」 에 다시 둘 자리를 정해야 한다.
- 대화 안 `@ 세션 보내기`·첨부는 옛 입력창에 있었다. 지금 입력은 OTTO 줄 하나라 대화 안에서는 되지 않는다(OTTO 줄의 `# 프로젝트`·`+ 사진` 이 대신한다). `@` 를 OTTO 줄에 둘지 정해야 한다.
- 「제안은 WordLink, 누르면 제자리로 land」(§5.6): 답에 구조화된 제안이 아직 없다(서버 계약 없음). 지금은 빈 대화의 제안 셋만.
- 승인 중 Claude Code 질문(answers)이 필요한 것은 대화에서 「넣기」로는 답할 수 없다 — 작업실 세션 화면에서 답한다. OTTO 대화에 그런 승인이 오는지 재 보지 않았다(가설: 오지 않는다).
- 확인 못 한 것: iOS PWA 에서 시트 peek 높이(30dvh)에 답 첫 두세 줄이 보이는지, 어두운 테마의 영수증 `--seal-wash` 인상.

#### D2-8 다듬기(advisor 고칠 점) — 정한 것 (2026-12-09)
- **peek 에서 기다리는 동안.** 내 말은 칩 대신 오른쪽 caption 한 줄(`MeBrief`), 그 아래 「● — 생각하는 중 · 그만」. 「그만」은 보이는 높이를 글 한 줄로 줄이고 누르는 자리(44)는 `::after` 로 넓혔다. 기다리는 동안은 본문을 아래(생각 중 줄)로, 답이 오면 위로 맞춘다. 폰 390×844 에서 본문 64px 안에 둘 다 들어간다(스크린샷으로 확인).
- **보내는 중 칩.** 저장된 칩과 같은 틀(`.otto-me` 폭 100% · 시각 칸 자리)에 흐림 0.6 만 다르다. 서버가 내 말을 저장하면(`Draft.savedId`) 보내는 중 칩은 접히고 저장된 칩이 같은 자리에 선다. 올라오는 움직임은 보내는 중 칩에만.
- **영수증 단추 실패.** 상자 토스트를 쓰지 않는다. 그 줄 아래 인주 label 「확인 필요」 + caption(「이 일은 되돌릴 수 없어요」·「이미 되돌린 일이에요」·「지금은 넣지 못했어요…」). 로그인이 풀린 것만 앱 쪽 onError 로 올린다.
- **되돌리기를 그리는 때.** core 명령 기록 보기(`CommandRun.reversible`)가 「기록이 reversible 이고 지금 등록된 행동에 되돌리기 함수가 있다」일 때만 true. 그래서 옛 이름(`todo.create`·`record.line`)으로 남은 기록에는 「되돌리기」가 그려지지 않는다(들은 것 화면도 같음).
- **미리 보기 가짜 명령.** 대화 영수증 명령은 실제 행동 `todos.add` + 만든 할 일 번호(result.ref) — 미리 보기에서 「되돌리기」를 누르면 그 할 일이 정말 지워진다.
- **가운뎃점.** 영수증·확인 줄에서 「· 내일 10:00」처럼 점과 뒤 조각(12자까지, 첫 조각·긴 조각은 첫 낱말)을 nowrap 한 덩이로(`DotJoined`).
- **확인 줄 바탕.** 영수증 줄과 같은 왼쪽 선(OTTO 글 시작선)에서 오른쪽 지면 여백 선까지, 위아래 괘선도 같은 꼴. 안쪽 여백 12.
- **찾기 입력.** 전역 초점 고리를 끄고(`.otto-find .otto-find__input:focus(-visible)`) 초점 표시는 바의 인주 밑줄 하나. 묶음 label 위 24 · 아래 8.

#### 옛 대화 부품을 걷는 단위와 지울 파일(못 박음)
- 이 단위 범위의 옛 파일 가운데 아무도 import 하지 않는 것은 없었다(`talk-refs.tsx` 는 이미 없음). `palette.ts` 는 화면이 아니라 찾기 계산이라 남긴다(찾기 `find.tsx` 가 쓴다).
- **D2-6b 작업실 맡긴 일 입력창**(`tasks-view.tsx` 의 Composer 를 OTTO 줄·새 입력으로): 지울 것 `otto-chat.tsx`(Composer·Conversation·OttoMessage·UserMessage), `code-block.tsx`(tasks-view 몫), `otto-attach.test.tsx`·`tasks.test.tsx` 의 Composer 부분, `cc-screen/chat-room.test.tsx`(옛 Conversation 시험). `otto-chat.ts`(Draft·도구 이름 계산)는 새 대화가 쓰므로 `otto/` 로 옮겨 남긴다.
- **D2-9b 설정 — 소식·MCP·기억 화면**(`settings-news.tsx`·`settings.tsx`·`settings-mcp.tsx`·`memory-view.tsx` 를 새 지면으로): 지울 것 `news-feed.tsx`·`news-feed.test.tsx`(화면 부분)·`news-waiting.tsx`·`mo-parts.tsx`. `news-feed.ts`(계산)는 쓰는 곳이 남으면 남긴다.
- **D2-6c 세션 대화 얼굴**(`cc-screen/turn.tsx`·`turns.ts`·`opencode.tsx`): 지울 것 `chat-parts.tsx`·`chat-parts.css`, `link-text.tsx`·`link-text.test.tsx`(승인 `approvals.tsx` 도 함께 새로 쓴 뒤).
- 이 단위와 상관없이 지금 master 에서 아무도 import 하지 않는 들은 것 옛 화면: `insights-view.tsx`·`insights.ts`·`talks.ts`·`heard-home.css`(+ 그 시험). 들은 것 단위(D2-7) 뒷정리 몫 — 다른 단위가 같은 때 고치고 있을 수 있어 여기서는 지우지 않았다.

### D2-1 오늘 「오늘호」 — 정한 기본값과 남은 것 (2026-12-09)

#### 정한 것
- 넓은 화면 두 단은 비율로 짠다: `480fr / 400fr`, 사이 48. 1440 폭에서 OTTO 여백 단(360)이 열려 있으면 본문 단이 848px 라 480+400 이 그대로 들어가지 않는다(약 323/270px 로 줄어든다). 여백 단을 접으면 480/400 에 가깝게 넓어진다. 두 단은 `.today` 컨테이너 폭 760px 이상에서 켜진다(컨테이너 쿼리).
- 하루 줄 시각 칸은 44px 대신 50px. 「07:10」 다섯 글자가 제목에 붙어 보였다.
- 「언제든」 묶음은 처음 5줄까지 보이고, 나머지는 「N개 더 + 제목 미리 보기」 한 줄로 접는다. 다가오는 일정이 아래로 너무 밀리지 않게 하려는 것이다. 지금 선 아래 다가오는 일정 앞에는 label 「이따가」를 둔다.
- 할 일 줄을 누르면 바로 끝난다(줄 긋기). 영수증에 「되돌리기」가 붙는다. 펼침은 오른쪽 ⋯ 로 연다. 펼친 줄에는 `끝냄 · 내일로 · 날짜 · 어디에 닿나` 가 있다.
- 끝낸 줄은 받은 목록에서 빠져도 이 화면이 열려 있는 동안 그어진 채 제자리에 남는다.
- 닿음(§6-3): 묶인 할 일을 끝내면 인주 점이 고리에서 그 목표 층 낱말로 날아간다(600ms land). 그 뒤 목표 셈을 화면에서 하나 올린다(`withReached`). 다 차면 층의 닿은 수도 하나 오른다. 사다리 줄 아래 「닿음 ↑ 목표 3/4」 한 줄이 인주 물로 6초 머물고, 숫자가 굴러 바뀐다. 셀 수 없는(체크) 목표는 숫자 없이 층 이름만 보인다. 다음 `/api/today` 받기가 core 셈으로 덮는다.
- 가설: core 가 셈하는 목표(예: 운동 기록 수)에서는 할 일을 끝내도 core 셈이 오르지 않을 수 있다. 그러면 다음 받기에서 숫자가 원래대로 돌아간다. 할 일 수를 세는 목표와 그 밖의 목표를 가르려면 core 가 목표의 `measure.source` 를 `/api/today` 에 실어 줘야 한다.
- 리드는 띠 글 첫 문단(목록이 아닌 글)의 세 문장까지만 쓴다. 판 이름 옆 시각은 리듬 설정(`/api/settings/rhythm`)의 평일·주말 브리핑·정리 시각이다.
- 저녁판 turn: 테마가 「시스템 따름」이면 오늘 지면만 `.d-dark` 로 먹지가 된다. 데스크·목차 단은 그대로다. 화면을 연 채로 판이 바뀌면 700ms turn 으로 다시 들어온다.
- 빈 DB(계획·할 일·일정·프로젝트·후보가 모두 없음)에서는 제호와 리드 한 문장, 「인터뷰 시작」(#/plan/interview)만 보인다. 계획만 없으면 리드 자리가 인터뷰 권함이 되고 하루 줄은 그대로 보인다.
- App.tsx 의 옛 `.tabscreen` 폭 제한(640)·안쪽 여백은 `.tabscreen.tabscreen--today` 로 걷었다. 옛 legacy.css 를 지울 때 함께 없애도 된다.

#### 남은 것
- 「← 어제」(제호를 당겨 어제 호 읽기 전용) — 어제 한 장을 주는 API 가 없어 하지 않았다.
- 일정의 장소·「10분 전 준비」 줄 — `/api/today` 일정에 장소가 없다. 지금은 걸리는 시간과 「38분 뒤」만 보인다.
- 「어디에 닿나」의 줄기는 그 할 일이 묶인 목표 한 마디까지만 그린다. 위 목표(달 → 해 → 인생) 사슬은 `/api/today` 에 부모 번호가 없어 그리지 않았다. 계획 화면(D2-2)의 줄기와 함께 잇는다.
- 길게 누름(줄기 켜기)은 아직 없다. 같은 일은 펼친 줄의 「어디에 닿나」로 한다.
- 하루 접기(§6-4)는 이 단위 밖이다.

### D2-4 기록 렌즈 A — 돈·몸·먹은 것: 정한 기본값과 남은 것 (2026-12-09)

docs/design.md §5.3 렌즈 셋을 `apps/web/src/records/lenses/money·body·food/` 에 새로 짰다. 낡은 가계부·운동·식사 화면(`records/ledger·workout·meal/`)은 지웠고 셈은 각 렌즈 폴더 `model.ts` 로 옮겼다.

#### 기록장 틀(D2-3)과의 약속 — 추천값

- `Line` 은 Row 의 글 자리(children)에 들어가는 **본문 + 오른쪽 숫자**를 함께 그린다(`kit/line.tsx` LensLine, 모두 span). 틀은 Row 의 `trail` 을 쓰지 않고, 왼쪽 칸에 시각과 삶의 결 점만 그린다. 까닭: 숫자 꼴이 렌즈마다 다르다(지출 ink · 수입 pine · 이체 ink-3).
- `Editor` 는 Row 의 `detail`(펼친 자리)에 들어간다. `onDone` 은 저장·지우기·날짜 옮기기·「접기」 모두에서 부른다. 틀은 onDone 에서 줄을 접고 다시 읽는다.
- `Head` 는 받은 `entries` 가 바뀌면 제 자료를 다시 읽는다(돈 = 가계부 전부, 몸 = 최근 120일 + 주 목표 + 최근 웨이트 넷의 세트, 먹은 것 = 그 달과 그 주). 달 넘기기·자산·주 목표는 기록장 구간 밖을 보기 때문이다.
- `Entry.pairId` = `line:<sourceLineId>`. 한 줄 입력에서 갈라진 기록끼리 같다(점 둘 잇기).
- `Entry.time`: 돈·먹은 것은 넣은 시각(createdAt), 몸은 시작 시각(startTime). 워치에서 가져온 운동은 넣은 시각이 뜻이 없어 비운다.
- 견본 지면 `#/design/lens/<id>`(시험 모드만, `records/lenses/preview.tsx` + root.tsx 두 줄)는 틀이 서기 전 확인용이다. 기록장 틀이 서면 함께 지운다. `/open/<낱말>` 은 그 줄을 펼쳐 열고, `/day/<날짜>` 는 그날을 끝으로 본다.
- 낡은 기록 공간(`space.tsx`)의 앱 화면 표에서 가계부·운동·식사를 뺐다. 낡은 공간에서는 공통 목록 화면으로 열린다. 기록장 틀이 공간을 바꾸면 사라질 임시 상태다.

#### 모양 — 추천값

- 날짜별 막대: 다른 날의 네 배를 넘는 날(월세)은 위를 잘라 끊김 표시를 하고 아래 caption 「잘린 막대 · 1일 710,550」으로 값을 적는다. 오늘 칸 아래 인주 「오늘」.
- 「들어온 돈 +3,200,000 · 이체 N건은 셈에서 뺐어요」를 caption 한 줄로 둔다(상자 셋 대신).
- 자산: 큰 숫자 = 순자산, 달 끝 순자산 선, 「가진 것 · 갚을 것」 괘선 표. 잔액은 거래에서 센 값이라 시작 잔액이 거래로 들어오지 않은 계정은 실제와 다르다(가짜 데이터의 `preview.ledger.opening` kv 는 셈에 넣지 않았다).
- 몸 큰 숫자: 이번 주 목표 가운데 운동을 세는 count 목표 첫째(`/api/plan` week). 없으면 이번 주 운동 횟수 「N번」. 점 줄은 몸 재기를 뺀 모든 운동이라 러닝만 세는 목표와 칸 수가 다를 수 있다.
- 웨이트 표: 최근 웨이트 넷의 세트에서 종목마다 가장 무거운 세트 + 앞 번 대비.
- 먹은 것: 세 끼 칸의 메뉴는 명조 title(400). 빈 끼니 SlotLine 은 누르면 OTTO 줄에 「저녁: 」. 이번 주 7일 × 세 끼 점 격자를 더했다(먹은 것 결 색).
- 고치기의 종류(지출·수입·이체)·끼니는 세그먼트 탭 대신 낱말 + 인주 밑점(`kit/editor.tsx` WordPick).
- 지우기: 4초 동안 줄 자리에 「지웠어요 · … — 되돌리기」, 지나면 DELETE. 4초 안에 펼친 줄이 닫히면 바로 지운다.

#### 남은 것

- 분류·결제 수단 고치기 칸에 고르기 도움(제안 낱말)이 없다. 레지스트리 suggestions 를 낱말 줄로 보일지 기록장 틀과 함께 본다.
- 사진 칸(design §5.3 「금액·분류·메모·사진」)은 넣지 않았다. 사진 렌즈 단위와 같이 정한다.
- 왼쪽 밀기 = 지우기 손동작은 기록장 틀(SwipeRow)의 몫이다. 렌즈 쪽 보이는 길은 펼친 줄의 「지우기」.
- 운동 「그 밖」·몸 재기의 다른 칸(심박·케이던스·내장지방 등)은 펼친 칸에 없다. 값은 그대로 남는다.
- 달별 지출·수입 추이 그래프(G1-3)는 대표 자리에서 뺐다(셈 `monthlyFlows` 는 남김). 달·해 줌이 서면 그쪽에서 본다.
- 가설: 돈 대표 자리가 가계부 전부를 읽는 것은 줄이 수만 개면 느릴 수 있다. 재지 않았다.

#### D2-4 다듬기에서 정한 것 (2026-12-09)
- **펼친 줄 고치기는 말없이 버리지 않는다**: 고친 칸이 있으면 오른쪽 낱말이 「그만 · 저장」이 된다(저장 = 저장하고 접기, 그만 = 버리고 접기). Enter·다른 줄 누름도 저장하고 접는다. 다른 줄을 눌러 닫힐 때 저장이 실패하면(금액이 빈 칸 등) 말없이 저장하지 않는다 — 가설: 드물다. 펼친 채 까닭을 보이려면 기록장이 닫기 전에 물어야 한다(남은 것).
- **LensDef.editorOwnsActs**: LineEditor 를 쓰는 돈·몸·먹은 것은 펼침 틀(row-expand)이 「지우기 · 접기」를 또 붙이지 않는다. 글·읽은 것 등 D2-5 렌즈는 그대로.
- **돈 큰 숫자는 읽는 폭에 맞춘다**: 자릿수 단계 대신 `min(72px, (폭 − 24px) ÷ 숫자 폭)`(container query, 숫자 폭은 lens.tsx `figureEm`). 390px 폰 읽는 폭은 282px 라 일곱 자리 1,767,150 도 72px 로는 「원」이 넘쳤다(잰 값: 317px).
- **몸 점 줄**: 주 목표가 한 종류만 세면(filter kind run) 그 종류 날만 채운 점, 다른 운동 날은 고리 안 작은 점(DotRow `soft`) + caption 「움직인 날 2 · 러닝 1번」.
- **미리 보기 씨앗의 가계부**: 처음 잔액을 「기초 잔액」 이체 줄로 적고(kv 만으로는 자산 보기가 못 셈), 카드값은 지난달 카드 쓴 돈 그대로 갚는다. 그래서 신용카드는 「갚을 것」에 나온다. 모델(부호 셈)은 맞았다 — 카드가 + 였던 까닭은 씨앗이 카드값을 쓴 돈보다 많이 갚아서였다.

### D2-6 작업실 — 목록·프로젝트 방·세션 얼굴: 정한 기본값과 남은 것 (2026-12-09)

docs/design.md §5.4 를 따라 작업실 목록·프로젝트 방·세션 얼굴을 다시 그리면서 고른 기본값이다. 바꾸려면 아래 자리만 고치면 된다.

#### 목록(projects/workshop-list.tsx)
- 묶음은 셋이다: 「내 차례 N」(인주색) · 움직이는 것(24시간 안에 움직였거나 일하는 세션이 있는 것) · 조용한 것(이름만).
- 30일 넘게 조용한 것은 core 가 준 `quietOver30d` 를 「더 오래된 것 N」 낱말 하나로 접는다.
- 보관한 프로젝트는 목록 맨 아래 낱말 줄의 「보관함 N」 에서 편다. 따로 칸을 두지 않는다.
- 줄의 옅은 글에 「맡긴 일 N」 개수는 넣지 않았다. `ProjectView` 에 그 값이 없어서다. core 가 주면 `projectMeta` 에 한 조각을 보태면 된다.
- 빈 DB 의 예시 문장 「오토야, 이사 준비 프로젝트 만들어」 는 누르면 OTTO 줄(fillLine)에 채운다. 바로 보내지는 않는다.

#### 프로젝트 방(projects/room.tsx)
- 상태 낱말 대응: 내 차례(needs_attention) · 도는 중(working) · 끝남(done) · 닫힘(ended) · 쉬는 중(idle) · 기다림(waiting) · 확인 필요(error).
- 방 머리의 옛 입력칸은 뺐다. 방에서 시키는 말은 데스크 한 곳으로만 간다(F2). 데스크의 `#이름 에 시키기` 자리 글과 `#이름` 토큰은 shell 의 공개 경로(`roomOf`, `withRoomToken`)가 그대로 맡는다.
- 빈 띠(세션·맡긴 일 등이 하나도 없는 장)는 제목 한 줄로 접는다.
- 방 손질(목표 잇기 · 저장소 N · 보관 / 되살리기)은 방 맨 아래 「방 손질」 낱말 줄에 둔다.

#### 보내기 카운트다운(projects/dispatch-countdown.tsx, dispatch-model.ts)
- 문장은 `sendSentence` 가 만든다: 「<세션 이름> 세션으로 보냅니다」, 「새 세션(<폴더>)으로 보냅니다」, 「Aside 로 보냅니다」.
- 같은 문장을 데스크의 알림(shell/desk.tsx DispatchNotice)도 쓴다. 두 곳의 말이 갈리지 않게 하려는 것이다.
- 시간은 5초이고 OTTO 점 둘레 고리(`OttoDot state="countdown"`)가 줄어든다.

#### 세션 얼굴(cc-screen/)
- 세션 화면은 밝은 테마에서도 어두운 판(Stage)에 놓는다(workshop.tsx 의 `ws-stage`).
- 머리는 한 줄이다: ← · 세션 이름 · 상태 낱말 · ‹ › · 정보 · 중단 · ⋯. git·모델 설정은 그 아래 mono caption 한 줄로 둔다(넘치면 옆으로 민다).
- 폰 머리 이름에는 세션 이름만 보인다. 프로젝트 이름은 정보 탭과 ‹ › 에 있다.
- 폰의 「중단」은 낱말 대신 ‖ 표시(aria-label 「중단」)로 보인다. 머리 자리가 모자라서다.
- 옛 「다른 세션 칩 줄」은 뺐다. 대신 머리의 ‹ › 와 대화 칸 좌우 쓸기(72px 넘게)로 옆 세션에 간다. 순서는 내 차례가 먼저다(`stepOrder`).
- 승인 요청은 입력 줄 바로 위로 올라오는 지면(`ApprovalRise`)에 하나씩 보인다. 권한 요청은 「허락」 주 단추 + 「거절」·「자세히」 낱말이다. 「자세히」는 예전 카드(ApprovalCard)를 편다. 나머지 종류는 예전 카드를 그대로 쓴다. 더 있으면 「다음 N」.
- 입력 줄 안의 「중지」 단추는 판에서 숨긴다. 머리의 「중단」과 같은 일이어서다(Esc 는 그대로).
- 입력 줄 아래에 「세션에게 ⇄ OTTO 에게」 를 둔다. 「OTTO 에게」 는 이 세션을 맥락으로 OTTO 대화를 연다.
- Claude 얼굴(반짝이 동그라미)은 판에서 숨기고 말풍선 없이 맨 글로 둔다. 도구 묶음은 알약 대신 왼쪽 가는 선 + mono caption 이다.
- cc-screen 의 CSS 는 옛 변수 이름을 새 토큰(--paper·--ink·--rule·--seal…)으로 바꿨다. 굵기 700 이상은 600 으로 맞췄다.

#### 남은 것
- session-sheets · ask-sheet · toolbar · sessions.tsx · new-session.tsx · shell-view · shell-dock 은 토큰만 새 것으로 바뀌었다. 구조(알약·아이콘 단추)는 아직 옛 모양이 남아 있다. 다음 단위에서 낱말 단추로 옮긴다.

### D2-3 기록장 구조 — 정한 기본값과 남은 것 (2026-12-09)

docs/design.md §5.3·§6-1 을 `apps/web/src/records/book/` 로 새로 짰다. 아래는 문서에 없어 추천값으로 정한 것과 확인하지 못한 것이다.

#### 정한 기본값
- 주소: `#/records(/<렌즈>(/day|month|year(/<날|달|해>)))`. 렌즈는 `all` 또는 렌즈 id. 기록장은 한 권이라 렌즈·줌 주소도 깊이 0(`nav.ts isDeep` — 「← 기록」 줄 없음).
- 줄 id 꼴: `「<core 기록 앱>:<번호>」`(base-lenses.ts `entryId`). 갈라 넣기 결과(core `records.line` 이벤트 `made {app,id}`)와 맞대어 방금 넣은 줄을 찾는다. 렌즈 폴더(D2-4·D2-5)가 다른 id 를 써도 `raw.record.id` + 렌즈가 맞으면 찾는다. 렌즈 폴더도 이 꼴을 쓰기를 권한다.
- 기본 렌즈(base-lenses.ts): 렌즈 폴더가 아직 없는 종류도 줄이 서도록 장부가 최소 렌즈 9개(돈·몸·먹은 것·글·읽은 것·사진·다닌 곳·영상 글·보관함)와 내가 만든 렌즈(`custom-<id>`, GET /api/custom-apps)를 든다. 같은 id 의 렌즈 폴더가 생기면 그쪽이 이긴다. 렌즈 폴더에 `custom` 또는 `custom-*` 가 있으면 내가 만든 렌즈 기본꼴은 더하지 않는다.
- 기본 줄 조판 `LineBody`(line.tsx)를 렌즈가 가져다 쓸 수 있다: 눈썹 낱말 · 내용 · caption · 오른쪽 숫자(명조, 수입은 솔). 장부가 시각(44)·결 점(14) 칸을 그리고 렌즈 Line 은 내용·숫자만 짠다.
- 날 머리 요약: 돈 = 「지출 N」(수입·이체 뺌), 먹은 것 = 「세 끼」, 그 밖 = 줄의 `raw.word`(달리기·일기) 또는 렌즈 낱말.
- 오늘 빈 자리: core gaps(일기·지출) + 때가 지난 끼니(아침 9시·점심 13시·저녁 19시 넘어 없으면). 리드 한 문장은 지출을 빼고 「저녁과 일기가 아직이에요.」.
- 렌즈 줄 `+` 는 OTTO 줄에 「새로 기록하고 싶은 것: 」을 채운다(렌즈 만들기 흐름은 D2-5 몫).
- 기본 대표 자리(렌즈가 Head 를 안 줄 때): 이번 달 값(돈 = 지출 합, 그 밖 = 줄 수) 큰 숫자 + 「지난달 이맘때보다 …」 + 최근 14일 막대.
- 달 눈금: 지난 12달, 칸 높이 36px(12칸 × 44px 는 폰에서 너무 길어 원칙 7 의 44px 보다 낮췄다 — 달 줌·화살표 키가 같은 일을 한다). 폰에서는 눈금 숫자를 숨기고 문지를 때 「2026 · 9월」 큰 글자로 보인다.
- 해 줌 줄 높이 32px(한 해가 폰 한 화면에 들게). 줄 전체가 누름 칸이고 달 줌이 같은 길이다.
- 줄 펼침 기본 칸: 레지스트리 칸 중 글·숫자·시각·고르기 앞 6개. 고르기(6개 이하)는 낱말 고르기. 바뀐 칸만 PATCH. `지우기 · 날짜 옮기기 · 접기`.
- 지우기는 4초 숨김 뒤 지움(delete-queue.ts), 데스크 위 영수증 「돈 한 줄을 지웠어요 — 되돌리기」.
- 갈래 미리보기는 데스크가 `records/book/split-preview.tsx` 를 그린다(shell/desk.tsx `BranchPreview` = `SplitPreview`). shell.css 의 낡은 `.shell-branch*` 규칙은 지금 쓰이지 않는다 — 셸 단위가 정리.
- 낡은 기록 화면 지움: space·kit·record-list·app-flow·apps·line-input·records-space.css·space-store, 캘린더 화면(calendar-app·css·시험), 종류별 `*-app.tsx`·css·videos-view, col-form·doc-entry·record-delete, custom/bodies·custom-app. 논리는 남김(`record-save.ts` 로 col-form 의 저장 규칙, model.ts 로 errText·fullDay·cellText 를 옮김). 화면 시험은 book.test.tsx 로 바꿨고 남은 논리 시험은 그대로.
- custom-flow.ts `rowText`·`rowSub`: 틀이 단위를 이미 적었으면(「{amount}ml」) 단위를 또 붙이지 않는다(「250mlml」 고침).

#### 잰 것(시험 모드·가짜 데이터, 2026-12-09, 화면이 `data-load-ms`·`data-zoom-ms` 로 남긴 값)
- 렌즈 load 합치기(기본 렌즈 9 + 내가 만든 렌즈 2): 첫 14일 처음 494ms(글꼴·연결 처음), 다시 11~55ms. 한 해(해 줌) 처음 222ms, 다시 24ms. 한 달 12~81ms.
- 해석: 화면에서 합치는 길로 충분하다. `GET /api/records/stream` 은 더하지 않았다. 가설: 기록이 몇 년치로 늘면 해 줌이 느려질 수 있다 — 그때 다시 잰다.

#### 확인 못 한 것·남은 것
- 갈래 미리보기는 화면 규칙(route-line.ts previewBranches)이라 서버가 실제로 가르는 것과 다를 수 있다(가설). 「낱말을 누르면 갈래를 바꾼다」는 서버에 갈래를 정해 보내는 API 가 없어 아직 — core 에 `POST /api/records/line {text, split}` 같은 것이 필요하다.
- 일기·메모 전체 화면 글쓰기 지면, 사진 띠의 실제 모습(가짜 데이터에 사진이 없다), 보관함 잠금 지면은 렌즈 폴더(D2-4·D2-5) 몫.
- 넓은 화면에서 줄을 왼쪽으로 미는 손동작은 마우스로 안 된다(펼친 줄의 「지우기」가 같은 일).
- 명령 길(`/api/commands`)로 들어간 기록 줄은 core 가 `records.line` 을 내면 똑같이 seal-wash 로 앉는다. 내지 않으면 `records.changed` 로 다시 읽기만 한다(가설 — 확인 못 함).
- 하루 접기(§6-4) 받는 쪽: 접힌 장은 흐름 맨 위가 오늘이라 따로 할 일이 없다. 접기 움직임 자체는 §6-4 단위 몫.

### D2-7 들은 것 — 추천값으로 정한 것과 남은 것 (2026-12-09)

정한 것(docs/design.md §5.5 를 따르되 문서가 정하지 않은 자리):
- 듣는 중 판 위 줄: 왼쪽 「접기」 · 가운데 숨쉬는 인주 점 + 경과(m:ss) + 「안경으로 듣는 중 · 배터리」 · 오른쪽 「그만 듣기」. 판은 body 로 portal(데스크·목차 단 위를 덮음). Esc·아래로 당기기(140px 또는 700px/s)도 접기.
- 자막: 가장 새 문장 명조 28/40(넓은 화면 40/54), 앞 문장 20/30 으로 ink-2 → ink-3 → 흐려짐(위쪽 mask). 말하는 중 문장 끝에 인주 커서. 판에 남는 줄 6.
- 곁 지면(폰): 판 아래 30dvh(누르거나 끌면 62dvh), 갈래 낱말은 LensRail. 「후보」 갈래는 안경에 띄운 약속·기한(넣기·버리기는 대화가 끝난 뒤 — O-07).
- 안경 「그만 듣기」: 웹에서 안경 마이크를 끌 API 가 없어 판에 「안경의 마이크는 안경에서 멈춰요…」 한 줄만. 폰 마이크는 바로 멈추고 접는다.
- 기기 낱말: 안경 = /api/today g2.state 가 off 가 아님, 폰 = 이 브라우저의 마이크 지원, 바깥 마이크 = 상태 API 가 없어 늘 「연결 안 됨」(가설: 붙은 기기 목록에서 가를 수 있으면 바꾼다).
- 「방금 대화」: 끝난 회의의 프로젝트 권함(meeting.ended)이 있거나 오늘 대화가 끝난 지 20분 안이면 오늘 줄 위에 한 장. 「닫기」로 접는다(화면을 연 동안만 기억).
- 오늘 대화 줄 label: 프로젝트(회의 기록 projectId → 이름, 없으면 후보의 projectName) · 「후보 N」(인주) · 「회의록」(회의록 켬 또는 kind meeting).
- 대화 지면 「회의록」은 정리 v2 record 칸(회의가 아니면 「정리」). core /api/insights/talks 목록·상세에 title·kind, 상세에 record·scene 을 더했다.
- 「듣기 설정」 시트: 기기 · 힌트(최근 20, 점수 낱말) · 소리·장소(오늘) · 목소리 · 받아쓴 원문(오늘). 예전 #/heard/device·hints·sounds·voices·talks/raw 주소는 이 시트를 그 갈래에 연다.
- 미리 보기: #/heard/live?demo(지어낸 자막이 4초마다 한 문장), #/heard?demo=ended(오늘 가장 최근 대화를 끝난 회의로). 서버에 쓰지 않는다.

남은 것:
- 데스크 OTTO 점의 listening 상태(판을 접었을 때)는 shell 몫 — 아직 안 이음.
- 힌트 점수 표·점수별 예시·여러 개 골라 매기기, 받아쓴 원문의 남길/버릴 표시, 소리 날짜 넘기기는 옛 화면에만 있었다(디버그용. 필요하면 시트에 더한다).
- heard-home.css 는 records/space.tsx 가 아직 불러서 남겼다. 기록 단위(D2-3)가 space.tsx 를 지우면 함께 지운다. insights-view.tsx·talks.ts 는 이제 들은 것에서 안 쓴다.
- 미리 보기 DB 를 아침에 만들면 오늘 대화가 하나뿐이다(seed 가 지난 시각만 오늘에 둔다). 스크린샷은 시험 폴더 DB 에서 어제 대화 셋을 +20시간 옮겨 찍었다.

다듬기(advisor 고칠 점 11개, 2026-12-09) — 추천값으로 정한 것:
- 판 위 줄은 왼쪽 한 덩어리(숨쉬는 점 · 경과 시간 명조 같은 줄 · 그 아래 출처 caption), 오른쪽 「접기」「그만 듣기」. 위 「접기 · 가운데 시각」 배치를 바꿨다.
- 기기 낱말 셋은 모두 아래 상태 낱말을 둔다(안경·바깥 마이크 「연결 안 됨」/「이어짐」, 폰 「이 폰」/「마이크 없음」). 고른 것의 인주 점은 낱말 왼쪽.
- 방금 대화 권함: 첫 줄 인주 「○○에 붙이기」, 둘째 줄 「다른 곳 · 붙이지 않기」(한 덩어리, 누름 칸 44 유지).
- 대화 지면 프로젝트 고르기: 한 줄에 하나 + 맨 아래 「붙이지 않기 · 그만」. 지금 붙은 것(회의 기록 projectId)은 머리에 「○○에 붙어 있어요 · 바꾸기」.
- 정리 중 대화 줄: core 목록에 `first`(요약·제목이 없을 때 받아쓴 첫 문장)를 더했다. 줄 제목 자리는 「첫 문장」(ink-2), label 줄에 「정리 중 · 곧 요점을 붙일게요」.
- 미리 보기 흐름: 「그만 듣기」 → 자막이 접히는 전환(0.52초) → #/heard?demo=ended. 「접기」는 #/heard?demo 로 남아 단추 「듣는 중 — 펴기」와 자리 줄 「듣는 중」(가짜 — shell/summaries 의 DEMO_LISTEN_EVENT)이 보인다.
- seed: 아직 안 온 오늘 슬롯 중 앞 셋(리뷰·통화·점심)은 지금보다 1시간 40분 전부터 50분 간격으로 당긴다. 리뷰 회의의 후보 둘은 늘 기다림.
- heard-home.css·insights-view.tsx 는 참조 0 을 확인하고 지웠다. dictate.css 는 이미 design 토큰만 쓴다(확인만).

### D2-2 계획 「고도」 — 추천값으로 정한 것과 남은 것 (2026-12-09)

docs/design.md §5.2·§6-3 을 구현하면서 문서가 정하지 않은 것을 아래 기본값으로 정했다. 바꾸려면 이 파일과 코드를 같이 고친다.

#### 정한 것
- **진척의 결 API를 core 에 더했다.** `GET /api/plan/beats?date=` — 셀 수 있는 목표마다 눈금 칸 값(주 = 요일 7칸, 달 = 월~일로 자른 주 칸, 해 = 열두 달, 안 온 칸 null). 요일 점 줄·달 진척 선의 주 눈금·열두 달 띠가 이것을 쓴다. 까닭: overview 는 기간 합계만 있어 「어느 요일에 닿았나」를 그릴 수 없다. overview 모양은 그대로 두었다(다른 화면·시험 영향 없음). 되돌리기: `apps/core/src/plan/beats.ts`·`store.beats`·`/plan/beats` 경로를 지우면 화면은 점 줄 없이 숫자만 그린다.
- **닫힌 층(접기)은 두지 않았다.** 한 장 지면 전체가 늘 펼쳐져 있고, 층 사이 이동은 고도 눈금으로 한다. 완료 기준의 「접이식 카드 0」과 맞추었다.
- **줄기 lane**: 뿌리(가장 위 목표)마다 가로 자리 하나(5px 부터 4px 간격, 다섯 개를 넘으면 되돌아 씀). 올해·다가오는 해 목표는 인생 방향 문장이 있으면 인생으로 잇는다. 묶이지도 묶인 것도 없는 목표는 빈 고리 마디만(선 없음).
- **켠 줄기**: 그 목표 + 위로 인생까지 + 아래로 묶인 목표 전부. 나머지 목표는 투명도 .38, 선은 괘선 색. 켠 선은 인주 1.5px 로 주 → 달 → 해 단마다 150ms 차로 그려진다.
- **닿아 있는 것**: 주 목표는 「이번 주 월 · 수에 기록이 닿았어요」(beats) + 그 목표에 묶인 할 일(열린 것 + 그 기간에 끝낸 것, 최대 6줄). 기록 줄 자체를 늘어놓는 것은 기록 렌즈(D2-3)가 생긴 뒤에 잇는다.
- **묶이지 않은 목표를 켜면** 낱말 겹침으로 고른 위 목표를 OTTO 가 「‘…’에 묶을까요?」로 묻는다(`묶기 · 그만`). 길게 눌러 끌어 묶기는 아직 없다 — 펼친 줄의 「위 목표 고르기」가 보이는 길.
- **돈 목표 숫자**는 만 단위로 줄여 보인다(92,000/350,000원 → 9.2만/35만원). 상한 목표가 넘치면 숫자·진척 선이 인주.
- **열두 달 띠 농담**: 한 달 몫(목표/12)에 견준 비율 0 · <35% · <70% · <100% · 100%↑ 다섯 단(먹을 종이에 섞은 색, color-mix). 셀 수 없는 해 목표는 띠 없이 끝냄 고리.
- **상한 한 마디**는 고유어 개수(「여섯이에요」), 열을 넘으면 「11개예요」.
- **돌아보기**: 네 걸음을 한 화면씩 넘긴다(위 4칸 눈금을 눌러도 됨). 편지 머리는 「12월 둘째 주에게」(그 달 1일이 든 주가 첫째 주), 편지 글은 core 초안(body). 「고치기」로 고친 글은 끝낼 때 한두 마디(note)로 저장된다. 중간 보기에는 세 낱말을 흐리게 놓고(권함 점선은 보임) 고를 수 없게 했다.
- **인터뷰 답 줄**: 전체 화면이라 데스크가 가려지므로 인터뷰 지면 맨 아래에 OTTO 줄과 같은 꼴(점 · 명조 입력 · 인주 ↑)의 답 줄을 따로 둔다. 데스크의 OTTO 줄로 답을 보내는 길은 shell 쪽 약속이 필요해 미뤘다.
- **전체 화면 지면은 document.body 로 portal** 한다. 본문 단(.shell-main)에 view-transition-name 이 있어 쌓임 맥락이 갈려 데스크 아래에 깔렸기 때문(측정: 고치기 전 스크린샷에서 데스크가 지면 위에 그려짐).
- **plan.css 선택자 앞에 `:is(.plan, .plan-full)`** 을 붙였다. 화면 CSS 가 design.css 보다 먼저 실려 `.t-*{margin:0}` 이 화면 여백을 덮었기 때문.
- 옛 `.tabscreen` 의 폭 제한·안쪽 여백은 계획 자리에서만 걷었다(고도 눈금이 오른쪽 가장자리에 붙게). 옛 tabscreen 이 사라지면 이 규칙도 지운다.

#### 남은 것(가설·확인 못 함)
- 고도 눈금을 손가락으로 문지를 때의 느낌(iOS PWA)은 확인하지 못했다.
- 목표가 많을 때(lane 다섯 넘음) 줄기가 겹쳐 보일 수 있다.
- 다가오는 해 층은 core 가 줄 때(12월이거나 다음 해 목표가 있을 때)만 놓인다. design.md 의 「60일 안」과는 core 규칙이 다르다.

### D2-5 기록 렌즈 B — 추천값으로 정한 것 (2026-12-09)

- **읽은 쪽**: core 에 쪽 칸이 없어 한 줄 평 끝 「읽은/전체쪽」(예 `164/320쪽`)으로 둔다. 추천: core rec_reading 에 `page`·`pages` 칸을 만들고 옮긴다.
- **내가 만든 렌즈 초안**: 웹에서 규칙으로 만든다(`lenses/custom/draft.ts` — 커피→잔, 물→ml, 명상→분, 기분→다섯 점, 그 밖→번). 추천: 나중에 OTTO(모델) 초안으로 바꾸고, 규칙은 끊겼을 때 대신 쓴다.
- **동적 렌즈 약속**: `LensModule.more?()` 가 렌즈를 더 돌려준다(`moreLenses(mods)`). 기록장(D2-3)도 이것을 부른다.
- **보관함**: `hidden` + `load` 는 늘 빈 목록이라 흐름·전부·찾기에 오지 않는다. 연 뒤에도 값은 가리고 누르는 동안만 보인다. 5분 손대지 않거나 화면이 가려지면 다시 잠근다.
- **임시 기록장**: `records/writing/interim-book.tsx` 는 D2-3 의 `records/book` 이 들어오면 지운다. 합칠 때 space.tsx 충돌은 D2-3 쪽으로 푼다.
- **col-form.tsx** 는 다른 단위(D2-3·D2-4)가 아직 써서 남겼다. 순수 함수는 `records/fields.ts` 로 옮겼다.
- **photos-flow.ts** 는 지웠다(기록 목록 의존). 사진 렌즈가 HEIC 미리 보기 판단을 직접 한다.
- 렌즈 줄(Entry)은 `amount` 를 쓰지 않는다.
- 기록장이 들을 사건: `otto:lens-open`(렌즈 열기) · `otto:lens-changed`(다시 읽기).
- 대표 자리(Head)가 있는 렌즈는 줄이 0개여도 빈 화면 문장을 띄우지 않는다(기록장 쪽 약속 — D2-3 에 전한다).
- 미리 보기 씨앗(`scripts/preview`)에 가짜 사진 25장(색 띠 PNG)과 읽는 책 쪽수를 넣었다.

#### 합칠 때 정한 것
- 임시 기록장(`records/writing/interim-book.tsx`)은 지우고 렌즈 B 를 D2-3 기록장(`records/book`)에 꽂았다. 옛 주소 별칭(diary→words 등)은 `parseBookPath` 로 옮겼다.
- `records/fields.ts` 는 D2-3 의 `records/record-save.ts` 와 같은 내용이라 지우고 record-save 를 쓴다.
- 기록장이 `more()`(내가 만든 렌즈)를 부르고 `otto:lens-changed`(렌즈 목록·흐름 다시 읽기)·`otto:lens-open`(렌즈로 옮기기)을 듣는다. 렌즈 줄 「+」는 만들기 지면(렌즈 id `new`)을 연다.
- 대표 자리가 있는 숨은 렌즈(보관함·「+」)는 날 줌에서 흐름을 그리지 않는다.
- 내가 만든 렌즈 줄(raw `{ appId, row }`)은 기록장에서 밀어 지울 수 있다. 읽은 것·다닌 곳 줄은 여기서 지우지 않는다(책·여행 하나를 통째로 지우게 되므로).


### D2-6 작업실 다듬기 — 추천 기본값으로 정한 것(2026-12-09)
- **미리 보기 가짜 relay**: 가짜 데이터 폴더에 `demo-relay.json` 이 있으면 core 가 소켓 없이 `demo-studio` 호스트를 붙인다(`RelayHub.attachLocal`). 대화 기록·문서·상태 문서·승인 하나를 답하고, 보낸 말은 기록 끝에 붙으며 「미리 보기라 세션이 실제로 돌지는 않아요」로 답한다. 운영 데이터에는 이 파일이 없다.
- **가짜 세션 ID 는 UUID**: 세션 API 가 UUID 만 받는다(SESSION_ID_RE). `demo-sess-*` 꼴은 400.
- **모든 세션 지면**: display 「세션」 + 장 넷(내 차례 · 도는 중 · 쉬는 중 · 끝남). 내 차례·도는 중 장에서는 줄 끝 상태 낱말을 뺀다(장 이름이 이미 말함).
- **승인함·사용량 칸 고르기**: 아이콘 탭 막대 대신 낱말 줄 「세션 · 승인함 N · 사용량 · 아티팩트」. 승인 한 장은 세션 화면과 같은 지면(ApprovalRise) 글.
- **폰 세션 화면**: 위 탭 막대를 없애고 대화가 기본. 다른 보기는 ⋯ 시트 맨 위 「보기」 목차. ‹ › 는 폰에서 숨기고, 「‖ 중단」은 도는 중에만.
- **방의 #이름 토큰**: 방에서는 줄 맨 앞에 `#이름` 토큰을 그린다(누르거나 맨 앞에서 Backspace 로 지움 → 평소 「OTTO 에게」). 방을 옮기면 다시 생긴다.
- **세션 이름 규칙**: 시킨 글에 세션 이름(워크스페이스 앞머리 뗀 것, 두 글자 이상, 영문은 낱말 경계)이 하나만 들면 모델 없이 그 세션으로 확신(5초 셈). 규칙이 웹·앱 일로 확신하면 Aside 가 이긴다.
- **5초 셈 고리**: 줄의 OTTO 점 하나에만. 알림 줄은 「… 세션으로 보냅니다 · 취소」 문장만(「지금」 단추 뺌).
- **업데이트 알림 줄**: 오른쪽에 상태 점 칸(44px)만큼 비워 「업데이트」와 겹치지 않게.


### D2-9 나와 OTTO · 남은 화면 · 마지막 정리 — 정한 기본값과 남은 일(2026-12-09)
#### 정한 기본값(사용자에게 묻지 않고 정함)

- **소식(news) 묶음은 설정에서 뺐다.** 옛 `#/settings/news` 는 「리듬 → 아침 브리핑」 줄을 펼쳐 연다. 브리핑에 넣을 소식 고르기는 그 줄 안에 두지 않았다(가설: 거의 안 바꾸는 값). `news-feed.tsx`·`news-waiting.tsx` 는 이제 화면에서 쓰는 곳이 없다(시험 trust-card·news-feed 만 씀) — 지울지 다시 붙일지는 다음 단위.
- **옛 설정 주소는 그 줄을 펼친 채 연다**(`#/settings/connect` → Google 캘린더, `account` → Claude 계정, `usage` → 사용량, `memory` → 기억, `otto` → 허락 받기, `push` → 푸시, `app` → 버전, `log` → OTTO 가 한 일). `?fact=<id>` 는 기억 줄의 그 사실을 펼친다. 설정은 깊이 1 이 아니다(뒤로 줄 없음).
- **테마는 낱말 셋(시스템 따름 · 밝은 · 어두운)만**, 색 견본 그림은 두지 않았다. 글자 크기는 보통·크게 두 단(`otto.textSize`, `:root[data-text-size="large"]` = 18px). 기기마다 저장.
- **시각 조작**: 큰 숫자(serif) 시·분 두 칸, 위아래로 끌기(28px 한 칸)·위아래 흐린 이웃 숫자 누르기·↑↓ 키. 분은 5분 칸(어긋난 값은 먼저 칸에 맞춤). 저장은 마지막 손댄 뒤 0.8초에 한 번.
- **토스트 자리**: 폰은 데스크 위, 넓은 화면은 목차 단(232px)을 뺀 본문 가운데 아래 32px. 실패 토스트는 인주 「확인 필요」 눈썹 글.
- **로그인 끝남**은 배너가 아니라 화면을 덮는 문(워드마크 + 「로그인이 끝났어요.」 + 「다시 로그인」 하나).
- **Google 클라이언트 보안 비밀번호** 칸은 `type="password"`(design/field.tsx 에 password 를 더함).
- **하루 접기(§6-4)**: 저녁판 리드 끝 「오늘 닫기」(인주 낱말) → 하루 줄이 가운데로 접히고(turn 700ms) 날 머리 + 요약 한 줄 장이 지금 보이는 「기록」 낱말(폰 자리 줄·넓은 화면 목차 단)로 줄어들며 들어가고 인주 점이 톡. 닫은 날은 이 기기 `otto.dayClosed` 에 적고, 오늘 화면은 접힌 장(「기록에서 보기 · 다시 펼치기」)으로 보인다. 요약 줄은 리드와 겹치지 않게 숫자만(「일정 6 · 끝낸 일 0 · 내일로 13.」). 움직임 줄이기면 바로 접힌 장.

#### 남은 일 — D2-9 다듬기(advisor 고칠 점 12개) 뒤 다시 셈(2026-12-09, master)

- **옛 다리 넷을 지웠다**: `design/legacy-vars.css`·`design/legacy/legacy.css`(7,714줄)·`legacy-cover.css`·`legacy-ui.tsx`(+시험). 지우기 전 셈 = legacy-vars 에 정의된 106개 변수의 `var(--x)` 출현이 design/legacy 밖 261곳·9개 파일(tasks.css 125, workshop-list.css 65, chat-parts.css 54, candidates.css 11, calendar-data.ts 2, today.css 1, shell.css 1, memo-model.ts 1, calendar-model.ts 1 — heard-home.css 는 이미 없었다). 모두 새 토큰 값으로 바꿔 지금 **0곳**.
- **legacy.css 에서 아직 쓰는 규칙**(화면 글에 나오는 클래스만 남긴 것, 약 1,040줄)은 새 토큰으로 바꿔 쓰는 화면 옆으로 옮겼다 — 머리 주석 「옛 앱에서 옮겨 온 규칙」: `tasks.css`(맡긴 일 입력창·말풍선), `shell-view.css`(터미널·터미널 독, 새 파일), `chat-parts.css`(코드 블록·마크다운·도구 줄), `sessions.css`(세션 이름 줄, 새 파일), `approvals.css`(승인함 지면). 이 화면들을 새로 짤 때 걷는다(남은 일).
- **옛 공용 부품**(단추·시트·배지·탭·카드·KPI)은 `ui/kit.css`(새로 씀)·`ui/marks.tsx`(옛 legacy-ui 의 이름 그대로, 새 꼴): 알약 배지 → 눈썹 글 낱말(.ui-word), 도는 돌·글자 로딩 → OTTO 점 thinking, 단추는 주 단추만 인주 면·나머지 밑줄 낱말.
- **지운 죽은 화면**: news-feed.tsx·news-feed.ts·news-waiting.tsx·news-feed.test.tsx·threads.tsx·fold.tsx, otto-chat.tsx 의 옛 대화(Conversation·OttoMessage·답 초안 등 — 입력창 Composer·UserMessage 만 남김), sessions.tsx 의 옛 세션 줄·사용량 막대. insights-view.tsx 는 D2-7 에서 이미 지워졌다.
- **tokens.css 밖 hex 색 — 예외 둘만 남김**: `ui/theme.ts` THEME_COLOR(주소창 meta 색 — vitest 에서 css `?raw` 가 빈 글이라 토큰에서 읽지 못함, tokens.test 가 같은 값인지 본다), `shell-view.tsx` xterm 기본값(xterm 은 CSS 변수를 못 받아 --stage·--on-stage 를 읽고, 못 읽을 때의 값만 hex). CSS 는 0.
- **font-weight 600 넘는 값 0**(650·680·720 도 600 으로). **자홍 값 0**.
- **허락 받기는 아직 화면에서 못 고친다** — 정책 바꾸기 API 가 없다(config/policy.yaml 을 손으로). 묶음별 「모두 물음」으로 읽기만 쉽게 했다. 추천: 묶음 줄을 누르면 「바로 하기」 낱말 — core 에 정책 쓰기 API(승인 필요)를 더한 뒤.
- **미리 보기 가짜 계정 사용량**: 가짜 데이터 폴더의 `demo-accounts.json`(scripts/preview/build.ts 가 씀)을 core `demo-accounts.ts` 가 읽어 claude-swap 대신 답한다. 운영 데이터 폴더에는 이 파일이 없어 아무 일도 안 한다.
- **하루 접기 끝**: 닫을 때 요약 줄을 `otto.dayClosedNote`({date, line, at})에 함께 적고, 기록 흐름(전부)의 그 날 머리 아래 「닫은 하루 · 일정 6 · 끝낸 일 1 · 내일로 13」 한 줄. 닫고 2분 안에 기록을 열면 인주 씻김 4초.
- **한마디(토스트)**: 둥근 카드 → 괘선 사이 한 줄(데스크 위에 붙어 6초). 데스크가 접혀 낮아진 폰 화면에서는 한 줄과 데스크 사이가 약 40px 빈다(데스크 높이 변수 --desk-h 가 접힘을 모름) — 다음 다듬기.
- 전체 `pnpm test` 를 돌릴 때 core `modules/drafts.test.ts`·`modules/photos.test.ts`(실제 리스너) 가 한 번 실패했고 따로 돌리면 15/15 통과했다 — 부하 때 흔들리는 시험(가설).

### D2-5 다듬기 — advisor 고칠 점 13개 뒤 남은 것 (2026-12-09)
- **글쓰기 지면에서 기분·날씨·장소 고치기**: 아직 길이 없다(읽기 지면 메타 caption 만). 추천: 조작 한 줄에 「기분 · 날씨 · 곳」 낱말을 두고 누르면 그 자리 아래 고르기 줄이 펴지게 — 다음 다듬기 몫.
- **`.t-*` 바탕 여백**: type.css 의 바탕 규칙(margin 0 등)을 `:where()` 로 무게 0 으로 바꿨다 — 화면 CSS 가 먼저 묶여 주던 margin 이 모두 0 이 되던 뿌리. 다른 화면(오늘·계획·들은 것)도 그 화면이 적어 둔 여백이 이제 먹는다(스크린샷 비교 결과 들은 것 머리 선 아래 약 4px 늘어남 외 눈에 띄는 차이 없음).
- **미리 보기 보관함 열쇠**: 시험 모드이거나 데이터 폴더 이름이 preview* 일 때만 그 폴더의 `preview-vault.key`(지어낸 열쇠)를 쓴다(apps/core/src/vault/preview-key.ts). 운영 data/ 에는 이 파일이 없다.
- **영상 작업 목록**: VideoBlog 가 jobs.json 을 처음부터 읽는다(뒤 작업이 꺼진 미리 보기에서 「만드는 중」이 보이게). 끊긴 일 정리는 그대로 init() 이.
- **글 렌즈 열린 글쓰기 지면**: 모듈 store(wordsSurface)에 둔다 — 지면을 연 채 다른 탭에 갔다 돌아오면 그 지면이 다시 열린다(이어 쓰기로 봄).

### J1-5 — OTTO 줄: 할 일 미리 읽기·날짜 읽기·자리 줄 점 (2026-12-09)

정한 기본값(추천값, 사용자에게 묻지 않고 정함):

- 뜻 칩 미리 읽기(`apps/web/src/shell/route-line.ts` readIntent)에 「날짜·시각 낱말 + 명사형/「-기」 끝 + 물음 아님 + 과거(-었·-았·했) 없음 → 할 일」을 더했다.
  - 날짜·시각 낱말: 오늘·내일·낼·모레·글피·이번 주·다음 주·담주·X요일·N시·HH:MM·N일·N월 N일.
  - 명사형 끝은 「마지막 낱말이 동사·형용사 말끝(다·요·어·아·해·지·네·까·대·줘 …)으로 끝나지 않음」으로 본다. 그런 소리로 끝나는 명사(「편지」 등)는 할 일로 안 읽힐 수 있다 — 칩을 눌러 바꾸면 된다.
  - 앞날 낱말(내일·모레·글피·다음 주·요일·N월 N일)이 있으면 끼니·운동 낱말보다 할 일이 먼저다(「내일 점심 약속」= 할 일). 「오늘 점심 김치찌개」처럼 오늘은 그대로 적기.
- 할 일로 보낼 때 날짜·시각을 떼어 `dueDate`·`dueTime` 으로 넣고 제목에서 뺀다(splitTodoWhen). 읽기는 core `command/parse.ts` takeDate·takeTime 과 같다(오전·오후 없는 1~7시는 오후, 시각만 있으면 오늘).
  - core 를 고치지 않고 화면에서 읽은 까닭: `/api/commands` 는 「넣어 줘」 끝맺음이 없으면 쓰기를 하지 않고(들은 말을 쓰기로 오해하지 않게), 칩이 「할 일」이라는 뜻은 화면만 안다.
- 할 일 영수증은 「제목 · 언제 — 되돌리기」(날짜가 없으면 「제목 · 할 일」). 제목만 말줄임하고 언제·되돌리기는 늘 다 보인다.
- 켜진 자리에는 알림 점을 그리지 않는다 — 자리 줄(폰)과 목차 단(넓은 화면) 모두. 숫자 알림(작업실 내 차례)은 점이 아니라 남긴다. 알림 뜻은 낭독 글(aria-label·d-sr)에 남는다.

남은 것:
- 「다음 주」「이번 주말」처럼 요일 없는 기간 말은 아직 마감 날로 읽지 않아 제목에 남는다(core RE_RANGE_DUE 와 맞추기).
- 반복 말(「매주 월요일 분리수거」)은 칩 「할 일」 길에서 반복 규칙 없이 한 번짜리로 들어간다. 반복은 「…할 일로 넣어 줘」(말 명령 규칙)로 넣는다.

#### J1-5 다듬기 — advisor 고칠 점 다섯 (2026-12-09)

정한 기본값(추천값):
- 미리 읽기 과잉을 줄였다. 물음표 없는 짧은 조회·혼잣말은 자리 기본 칩 그대로 둔다(묻기 자리면 묻기).
  - 조회 명사 끝(날씨·일정·계획·할 일·한 일·매출·지출·식비·기분·뉴스·요약·기록·요일 등, route-line.ts LOOKUP_END)은 할 일이 아니다.
  - 「오늘」·「이번 주」만 있으면 시각(N시·HH:MM)이나 「-기」 끝이 있을 때만 할 일이다. 앞날 낱말·요일·N일·시각이 있을 때만 명사형 끝을 할 일로 읽는다.
  - 부사·형용사 어간 끝(별로·피곤·너무 …, MOOD_END)은 명사형으로 치지 않는다.
  - 「-기」로 끝나는 이름씨(일기·얘기·분위기·경기)는 「-기」 끝으로 치지 않는다.
- 「N일」 뒤에 동안·간·째·치·차·전(「전에」 빼고)이 오면 날짜로 읽지 않는다. 「N일 뒤·후」는 오늘부터 N일 뒤로 읽고 영수증에 「N일 뒤」로 보인다.
- 날짜 낱말 없이 시각만 있고 그 시각이 지금(한국 시각)보다 앞이면 내일로 넘긴다(「10시 세탁소」를 13:10 에 치면 「내일 10:00」). 오전·오후 없는 1~7시를 오후로 읽는 규칙은 그대로라 「3시 회의」는 13:10 에 오늘 15:00 이다. 「오늘 10시」처럼 날을 말하면 지났어도 오늘이다.
- 「오늘 + 시각 + 과거 말끝 없음」이면 끼니·운동 낱말보다 할 일을 먼저 본다(「오늘 저녁 7시 하람이랑 저녁」 = 할 일). 시각 없는 「오늘 점심 김치찌개」는 그대로 적기.
- 할 일 영수증의 언제 낱말에서 「다음 주·이번 주 X요일」은 요일을 한 글자로 줄인다(「다음 주 월 15:30」, shortWhen). 요일만이면 그대로.
- 영수증 제목 칸은 이미 `flex: 0 1 auto; min-width: 0`(J1-5)이다. 390 에서 말줄임표와 「·」 사이에 남는 틈은 앞 칸(「 · 」의 앞 빈칸)과 글자 경계에서 남는 몇 px 이다(잰 값: 제목 칸 오른 끝 177.9px = 언제 칸 왼 끝 177.9px, 긴 제목 「이사 업체 세 곳 견적 비…」 11자가 보임). 글자 경계 틈까지 없애려면 JS 로 재야 해서 두었다.

남은 것:
- 조회 명사 목록은 손으로 고른 것이다. 여기 없는 조회(「오늘 환자 수」 등)는 「오늘」만이면 할 일로 안 읽히지만, 「내일 회의실」처럼 앞날 낱말 + 명사 끝은 여전히 할 일로 읽힌다.

### J1-7 오늘·들은 것 잔손질 (2026-12-09)

#### 정한 것
- 펼친 할 일 줄에서 시각이 「1:00」으로 잘리던 것: 가설은 밀기 줄(`.d-swipe`, `overflow: hidden` = 스크롤 상자) 밖으로 ⋯ 누름 칸이 12px 삐져 있어서 초점이 갈 때 브라우저가 줄 안을 옆으로 굴린 것이다.
  - 잰 것: 고치기 전 시험 모드 390px 에서 할 일 밀기 줄의 `scrollWidth - clientWidth` 가 12 였다. 고친 뒤 0. headless Chrome 의 눌러 펼치기로는 굴러감을 다시 만들지 못했다(iOS Safari 는 확인 못 함 — 가설).
  - 고침: `today.css` 에서 할 일 줄의 `.d-swipe` 만 `overflow: clip`(스크롤 상자가 아님), ⋯ 누름 칸의 오른쪽 음수 여백을 없애고 점 셋만 오른 끝에 붙였다. 펼치기 전후 제목 x 는 둘 다 98px, 시각 x 는 둘 다 24px(390px, 시각 「11:00」).
  - 디자인 부품 `design/row.tsx` 의 SwipeRow 자체는 고치지 않았다(범위 밖). 다른 화면도 같은 꼴이면 부품에서 `overflow: clip` 으로 바꾸는 것을 권한다.
- 오늘 맨 아래 「내일부터 · 밀린 것」 위 괘선은 지웠다. 위 덩어리(작업실 「조용한 프로젝트」 줄)의 괘선이 닫아 준다.
- 저녁판 리드: core 가 규칙으로 쓴 글(`by: "rules"`)이면 화면이 `eveningLetter` 로 세 문장 안의 편지를 쓴다. 모델이 쓴 글(`by: "model"`)은 그대로 쓴다.
  - 0 은 말하지 않는다. 남은 후보·빈 기록은 리드 아래 줄이 따로 말하므로 리드에 넣지 않는다.
  - 수는 1~99 를 고유어(한·두·…·열두·스무)로, 그 위는 숫자로 쓴다.
  - 남은 할 일 수는 규칙 글의 「남은 할 일 N개」를 읽고, 없으면 사다리 할 일 수를 쓴다.
- 미리 보기의 「듣기」 단추: core `/api/status` 의 `background` 가 `false`(OTTO_BACKGROUND=off — 미리 보기 otto.akadia.app 와 시험 모드)이면 곧장 `#/heard/live?demo`(지어낸 대화)로 간다. 운영 core 는 뒤 작업이 늘 켜져 있다.
  - 권하는 다음 단계: core 가 `/api/status` 에 `preview: true`(데이터 폴더에 demo-relay.json 이 있을 때)를 따로 알리게 하고 웹은 그 값을 본다. 지금은 웹 범위만 고쳤다.
- 그만 듣기 뒤 「방금 대화」는 방금 흐른 지어낸 회의 한 장(제목·요점·프로젝트 권함·후보 셋)이다. 서버에 없는 대화라 넣기·버리기·붙이기는 그 화면 안에서만 바뀌고, 제목 링크(대화 지면)는 열지 않는다. 열리면 그 장을 첫 화면 위로 굴려 온다(`scroll-margin-top` 32).

#### today/heard 밖이라 남긴 것
- 넓은 화면에서 프로젝트 방으로 옮길 때 가운데가 비던 것: `projects/room.tsx` 는 방 자료(`/api/projects/<id>`)를 받기 전까지 빈 `<div className="ws-room" aria-busy>` 만 그린다. 표제·괘선이 먼저 그려지지 않는다.
  - 잰 것: 시험 모드(가짜 데이터)에서 그 API 는 세 번 각각 2.9ms·1.9ms·1.8ms 걸렸다. 1440px 에서 작업실 → 방으로 옮기면 154ms 째에 방 내용이 그려졌다.
  - 가설: 미리 보기(Cloudflare 너머)에서 응답이 늦으면 그동안 가운데가 통째로 빈다. 고칠 곳은 room.tsx — 목록에서 아는 이름으로 표제와 괘선을 먼저 그리고 줄은 rise 로 들어오게(design.md §2.4 「로딩은 글자를 쓰지 않는다」).

### J1-1 맡긴 일(#/workshop/aside) 새 얼굴 — 추천값으로 정한 것 (2026-12-09)

정한 것(바꾸려면 tasks-view.tsx 와 이 글을 함께 고친다):
- 넓은 화면의 `#/workshop/aside` 첫 자리도 목록 지면이다(옛 꼴은 넓은 화면에서 곧바로 「새로 맡기기」였다). 까닭: 목록이 어디서나 같은 자리여야 길을 잃지 않는다. 새로 맡기기는 목록 머리의 인주 낱말 「새로 맡기기」 → `#/workshop/aside/new`.
- 새로 맡기기는 떠 있는 + 단추 대신 지면 안 낱말 링크다. 새로 맡기기 지면은 display 질문 「무엇을 맡길까요?」 + 명조 밑줄 입력 + 「누구에게」·「어느 프로젝트」 낱말 고르기 + 주 단추 하나 「(이름) 에게 맡기기」.
- 프로젝트 고르기는 select 상자 대신 낱말 줄(OTTO 권함 · 그 밖 · 프로젝트들). 권함이 나오면 OTTO 문장(Lead)으로 한 번 묻는다(`권한 프로젝트 · 그 밖으로 · 그만`).
- 상태 낱말: 대화 running → 「도는 중」(숨쉬는 먹 점), done → 「끝남」(ink-3), failed → 「확인 필요」(인주), stopped → 「멈춤」(ink-3). 대본 실행은 성공·실패·도는 중.
- 목록 머리 OTTO 한 문장: 「지금 도는 일이 하나 있어요. 확인할 일도 하나 있어요.」(1~10 은 낱말 수).
- 대화·마스터 입력은 지면 끝 밑줄 한 줄(TaskLine). 데스크의 OTTO 줄과 겹치지 않게 떠 있지 않다. PC 는 Enter 로 보내되 안내 줄은 그리지 않는다. 처음 열 때는 머리부터 보이고, 말이 늘 때만 끝으로 스크롤한다.
- 답 속 코드 블록(공용 CodeBlock)은 이 화면 안에서만 테두리를 걷고 paper-sunk 바닥으로 덮어 쓴다(tasks.css `.tasks-md .cb`).
- 새 세션 시트(new-session.tsx)는 design `Sheet`(full) + `Field` + 폴더 줄(고른 것만 ink 600 + 인주 점) + 주 단추 「세션 띄우기」·낱말 「그만」. 첫 지시 칸의 받아쓰기 마이크는 남겼다.
- 「맥서버」 말 대신 「Aside 에 닿지 않아요」·「맥의 Aside」.

확인 못 한 것(가설):
- 실제 Aside 가 있는 맥에서 도는 중 화면(끼어들기·멈추기)과 대본 실행 흐름을 눈으로 보지 못했다. 시험 모드(OTTO_ASIDE_BIN=off)라 「닿지 않아요」 상태로만 찍었다.
- 받아쓰기 단추(DictateButton)는 아직 옛 ui 단추 꼴(ghost 아이콘)이다. 공용 부품이라 이 단위에서 바꾸지 않았다.

### J1-6 — OTTO 대화: 날 오류 숨기기·미리 보기 답·peek 에서 화면 안 가리기 (2026-12-09)

추천값으로 정한 것:

- **답하지 못한 말**: 답 글 전체가 영어 날 실패 글(한글 없음·300자 이하·인증/한도/API 오류 낱말)이면 명조 OTTO 말로 그리지 않는다. 그 자리에 인주 label 「확인 필요 · 쉬운 말 한 줄 · 다시」(`otto/turn.tsx` FailLine, `conversation-model.ts` failureOf). 종류 넷: 구독 연결(login)·한도(limit)·Google(google → 「다시 연결」)·끊김(cut). meta.error 의 내부 글은 어떤 경우에도 보이지 않는다. 「다시」는 그 답 앞의 내 말을 같은 대화에 다시 보낸다.
- **peek 의 내 말**: 답 위에 내 말 칩 한 줄(paper-sunk, sans 14, 넘치면 말줄임). 기다리는 동안·흘러오는 동안에도 같은 칩이 위에 남는다.
- **peek 덮개**: peek 에서는 덮개 투명 + 손 통과(시트 판만 손을 받음), 뒤 화면 scale 없음(`<html data-sheet="peek">`), aria-modal 없음. half·full 에서만 덮개·scale·aria-modal.
- **대화 시트 peek 높이 0.46**(설계 문서 §2.3 의 30% 와 다름): 대화 시트는 아래에 OTTO 줄(뜻 칩 줄 포함 약 120px)이 붙어 30%(폰 844 에서 253px)로는 내 말 칩과 답 한 줄만 보였다. Sheet 에 `peekAt` 을 두어 대화 시트만 0.46(최대 half − 0.05). 다른 시트는 그대로 0.3.
- **미리 보기 답**(core `agent/preview-answers.ts`): 시험 모드이거나 데이터 폴더 이름이 preview 로 시작하고 Claude 열쇠가 없을 때만 켜진다. 제안 문장 일곱(기록 셋·오늘 셋·계획 하나)에 지어낸 답을 문장 단위로 흘리고, 숫자는 가짜 DB 에서 센다. 「이번 달 식비 얼마야?」·「밀린 것 정리해 줘」는 말 명령 서비스(runWrite, wake)로 내일 할 일 하나를 진짜 넣어 영수증 줄 「할 일 넣음 · … — 되돌리기」가 붙는다. 그 밖의 말은 열쇠 없는 SDK 와 같은 실패(「Not logged in · Please run /login」, is_error)로 끝나 화면의 「확인 필요」 길을 보인다.
- **명령 영수증 글**(`heard/commands.tsx` receiptText): core 알림 글을 렌즈 낱말로 바꾼다 — 가계부 → 돈, 식사 → 먹은 것, 운동 → 몸, 일기·메모 → 글, 독서 → 읽은 것, 여행·사진 → 다닌 곳. 「김치찌개 12,000 · 돈·먹은 것 — 되돌리기」. 기록 꼴이 아니면 「X를 Y에 넣었어요」 → 「X · Y」, 「Y에 「X」」 → 「X · Y」. 「입력칸」 낱말은 「OTTO 줄」로.

확인 못 한 것(가설):
- 진짜 모델이 한국어 답 중간에 영어 실패 글을 섞어 끝내는 경우(글에 한글이 있으면 날 글로 보지 않아 그대로 보인다 — 아래 「확인 필요」 줄은 붙는다).
- ~~넓은 화면 영수증 줄에서 「· 내일 08:00」이 둘째 줄로 내려가는 것~~ → J1-6 다듬기에서 고침(아래).

#### J1-6 다듬기 (2026-12-09) — 정한 기본값
- **peek 조판**: 영수증은 답 글과 떼어 시트 본문 아래 끝(OTTO 줄 바로 위)에 sticky 로 늘 보인다(`PeekFoot`). 답 글만 그 위에서 잘린다. 답 글 아래 끝이 가려질 때만 28px paper-raised 페이드 + caption 「더 보기」(누르면 half).
- **위쪽 페이드**: 시트에서 위로 넘긴 글은 머리 줄 아래 28px 페이드로 사라진다(넘긴 만큼만 — scroll-driven animation, 못 쓰는 브라우저는 페이드 없음).
- **peek 높이 0.46 → 0.5**(Sheet 상한 half − 0.05). 폰 844 에서 내 말 칩 + 명조 네 줄 + 영수증 한 줄이 다 보인다. peek 본문 아래 여백 24 → 8.
- **미리 보기 답 「이번 달 식비 얼마야?」**: 세 문장 한 문단(합·건수 / 가장 큰 한 건 / 할 일 넣음). 목표 남은 금액 문단은 뺐다.
- **영수증 한 줄**: 「넣은 것」만 말줄임으로 줄고, 낱말(「할 일 넣음」)과 시각은 줄지 않는 덩어리. 영수증 폭이 310px 이하(넓은 화면 여백 단)면 시각을 그 아래 caption 줄로 가운뎃점 없이. 되돌리기 앞 아이콘은 뺐다(§3 꼴 「— 되돌리기」, 폭 확보).
- **방금 온 답의 영수증**: 괘선은 다시 읽은 답과 같은 폭(OTTO 말 왼쪽 끝 ~ 여백 끝). 인주 물빛만 ::before 로 좌우 8px 번진다.

### J1-4 사용량·승인함·세션 목록 머리 줄 (2026-12-09)

#### 정한 기본값
- 코드 칸 낱말 줄(`cc-screen/toolbar.tsx` CcNav)은 LensRail 꼴로 새로 그렸다: 켜진 낱말은 지금 화면 하나(ink 600 + 아래 인주 점). 승인함의 기다리는 수는 낱말 오른쪽 위 인주 숫자(데스크 자리 줄 알림과 같은 꼴)이고 낱말을 칠하지 않는다.
- 낱말 줄에 「맡긴 일」을 더해 다섯 낱말로 했다. 세션 목록(#/workshop/sessions)도 같은 줄을 맨 위에 두고, 옛 맨 아래 링크 줄(승인함 · 사용량 · 아티팩트 · 맡긴 일)은 없앴다.
- 세 화면 머리는 같은 꼴: 낱말 줄 → 48 → 눈썹 글 「Claude Code」 → display 표제 → 한 줄(계정 / 장마다 수 / 설명).
- 사용량 진척 선의 눈금은 0–100 하나만 쓴다. 「어디에 썼나」 줄의 가는 선도 같은 0–100 눈금이다(가장 큰 줄 기준으로 늘리지 않음 — 큰 숫자와 길이가 같은 뜻이 되게). 토큰만 보일 때(30일·표본 없음)는 가장 큰 줄 기준.
- 「오늘」 보기의 진척 선: 어제까지 쓴 몫은 ink-3, 오늘 몫만 먹.
- 날마다 막대: 먹색, 오늘만 인주(최댓값은 칠하지 않음 — 인주 하나). 값이 하나도 없거나 이틀이 안 되면 막대 대신 한 문장.
- 기간 LensRail 은 아래 괘선 없이(위 코드 칸 낱말 줄과 두 줄 괘선이 겹쳐 보이지 않게).
- 승인 카드 주 단추 낱말은 「허용」 → 「허락」(design.md §5.4 세션 화면과 같게). OTTO 대화 승인은 「허락하고 실행」.
- 위험 까닭은 정규식 그대로 보이지 않고 사람 말(`plainDanger`, approval-rise 에서 approvals.tsx 로 옮김).
- 신뢰 질문 「살펴본 것」 줄의 아이콘(✓·!)은 낱말 「봄」·「주의」(인주)로 바꿨다.
- 세션 이름의 저장소 알약(`.sname__ws` 인주 바탕)을 ink-3 낱말 + 「/」로 바꿨다.
- 미리 보기 가짜 데이터(`scripts/preview/build.ts` seedUsage): cc_tokens 30일치(지어낸 저장소 otto-ui·run-crew·blog-notes·moving-plan + OTTO 앱)와 acct-a 7일 사용률 표본(마지막 71%, 지난 두 창 63·86%, 그제 새벽 토큰 없는 2% = 「기록 없는 사용」).

#### 잰 것
- usage.css·approvals.css 와 모모 같은 파일의 같은 줄 비율(빈 줄 뺀 줄 수 기준, 2026-12-09 python 으로 셈):
  - 줄 그대로: usage.css 201/394(51.0%), approvals.css 314/589(53.3%).
  - `}` 줄을 뺀 줄: usage.css 115/296(38.9%), approvals.css 205/465(44.1%).
  - 규칙(선택자 + 본문)이 통째로 같은 것: usage.css 0/85, approvals.css 3/108.
  - 해석: 남은 겹침은 `}`·`margin: 0;`·`display: flex;` 같은 흔한 선언과, 시험·cc-screen.css 가 이름으로 묶은 `apc-*` 선택자 줄이다. 줄 그대로 기준 40% 아래는 못 맞췄다.

#### 남은 것
- `apc-*` 클래스 이름은 시험(panel·redo·trust-card·workspace)과 cc-screen.css(폰 세션 화면 펼친 카드 규칙)가 이름으로 묶고 있어 그대로 두었다. 이름까지 새로 하려면 cc-screen.css 와 함께 고친다.
- 「OTTO 가 대신 정한 것」은 가짜 데이터에 감사 로그(cc.permission.auto_allowed)가 없어 빈 문장으로만 확인했다(build.ts 는 사용량 칸만 고치기로 한 범위).
- `projects/workshop.css` 의 `.ccs-wnav`·`.ws-inbox*` 규칙은 이제 쓰지 않는다. 그 파일을 맡은 단위가 지운다.

### J1-2 세션 화면(대화·입력·옆 판) — 추천값으로 정한 것 (2026-12-09)

docs/design.md §5.4 「세션 화면」을 따라 `cc-screen.css` 를 처음부터 다시 쓰고 turn·composer·side-panel·live-band 마크업을 새로 짰다.

#### 정한 것
- **내 말 칩 바탕은 `--paper-raised`.** §5.6 은 `--paper-sunk` 이지만 세션 화면은 늘 어두운 판(Stage)이라 sunk(#0E0D0B)가 바탕(#151411)보다 더 어두워 칩이 안 보인다. 판 위에서는 한 단 밝은 면을 쓴다.
- **도구 줄.** 하나면 그 줄 그대로 「Bash  pnpm test」(caption mono), 둘 이상 이어지면 한 줄 「도구 4  Read · Edit · Bash」. 줄을 누르면 그 자리에서 펼친다(details, 화살표·아이콘 상자 없음). 도는 중은 줄 끝 「도는 중」 + 숨쉬는 인주 점, 실패는 인주 「실패」. 끝난 줄은 아무 표시 없이 ink-3.
- **Claude 의 말은 sans body 16/26 맨 글.** 명조(lead)는 OTTO 의 말 몫이라 세션(Claude)의 긴 기술 답에는 쓰지 않는다. 답 안 제목(h1·h2)만 명조.
- **입력 줄 아래 설명문 없앰.** 「Enter 보내기, Shift+Enter 줄바꿈」「파일은 끌어다 놓거나…」를 지웠다(§7 「입력칸 안 설명문」). 키·끌어다 놓기·붙여넣기는 그대로 된다. 첨부가 있을 때만 「첨부 2 · 사진 4장, 파일 3개까지」.
- **자리표시 한 줄.** 쉬면 「이 세션에 지시하기」, 일하는 중이면 「다음 지시 쌓아 두기」, opencode 는 「opencode 에 지시하기」 / 「opencode 가 일하는 중」.
- **멈추기.** 진행 줄 끝 낱말 「멈추기」, 머리 「중단」. 줄 옆 멈춤 아이콘은 판에서 그리지 않는다(CSS). 「Esc」 글자는 어디에도 없다(키는 그대로).
- **승인 지면 자리.** (2026-12-11 바뀜: 대화에서는 기록 맨 끝 한 항목 — design.md §5.4 「묻는 카드 자리」, decisions O-27. 다른 보기는 맨 아래 한 줄만.) 옛 줄: 대화에서는 입력 줄 바로 위(그대로). 폰의 다른 보기(정보·문서·아티팩트·사용량·opencode)에서는 화면 맨 아래에 같은 지면 + 세션에게 말하는 줄을 둔다(`.ccs-dockline`). 메모·터미널은 제 입력이 있어 줄 없이 지면만 맨 아래. 머리 위 칸(`.ccs-top`)은 없앴다.
- **긴 질문 지면.** (2026-12-11 바뀜: 기록 안 카드라 높이 상한 없음, 발은 기록 칸 아래에 붙음.) 옛 줄: 지면 높이 상한 `min(62dvh, 560px)`, 안에서 굴리고 발(답 보내기·허용)은 지면 아래에 붙는다.
- **옆 판 낱말 줄(LensRail).** 정보·터미널·문서·메모·아티팩트·사용량. opencode 는 쓸 수 있거나 켜져 있을 때만 선다. 판이 좁으면 낱말 줄을 바꿔 끝 낱말이 잘리지 않는다.
- **옆 판 「정보」는 작은 장(Chapter small) 한 흐름:** 지금 → 도는 쉘 → 서브 에이전트 → 지금까지의 흐름 → 현재 상태 → 세션. 「ⓘ 세션 정보 ⌄」 접힌 카드 대신 「세션」 장이 늘 펼쳐져 있다. 머리와 겹치던 방 정보 머리(RoomHead)와 쓰이지 않던 기다리는 카드 띠(WaitBand)는 지웠다.
- **도는 고리 → 숨쉬는 점.** `Spin` 은 인주 점 하나(움직임 줄이기면 멈춤).
- **폰 머리.** 상태 낱말을 프로젝트 눈썹 줄 끝으로 올려 세션 이름이 한 줄을 다 쓴다.

#### 잰 것
- `cc-screen.css` 와 모모 `cc-screen.css` 의 같은 줄 비율: 529/2313 = 22.9%(전 2492/3960 = 62.9%). 분모는 OTTO 파일 줄 수, 같은 줄 = 줄 수 − `git diff --no-index --numstat` 의 더한 줄(1784). `}` 같은 짧은 줄도 같은 줄로 센다.
- 시험 모드(가짜 데이터) 세션 셋 × 390·1440, 문서 보기(`…/docs/CURRENT.md`) × 390·1440 에서 DOM 으로 센 값: ⌄·⌃ 0, ⓘ·접힌 정보 카드 0, 잘린 낱말 0, 자리표시 줄 1, 「Esc·Enter·Shift」 글 0. 승인 지면 아래 끝 = 입력 줄 위 끝(803px, 두 폭 모두).

#### 남은 것
- opencode 대화(opencode.tsx)는 공통 말풍선 부품(chat-parts)을 그대로 쓴다. 판 위에서 얼굴·말풍선 상자·화살표만 CSS 로 걷었다. 마크업을 세션 대화와 같은 꼴(ccs-me·ccs-cc·ccs-tl)로 옮기는 것은 다음 단위. (2026-12-10 opencode 기능을 지워 끝난 항목 — decisions O-21.)
- 터미널 보기(terminal-tab.tsx)의 빈 상태는 아직 옛 `Empty`(아이콘 + 단추) 꼴이다.
- 문서·메모·아티팩트·사용량 보기 안쪽은 J1-3·J1-4 몫.

### J1-2 다듬기 — 정한 기본값 (2026-12-09)

- 옆 판 「터미널」 빈 상태: 옛 `Empty`(아이콘 + 상자 단추)를 지우고 작은 장 하나(Chapter small 「터미널」)로. 정보 렌즈와 같은 안 여백 24, 위에서 시작. 단추는 design `Button` 낱말만(「터미널 열기」), 글은 해요체.
- 「정보」 렌즈 세션 이름 줄: `SessionLabel`(빗금을 CSS 가짜 요소로 그림) 대신 글 한 줄 `infoName` — 「otto-ui / 기록 화면 시안」, 빗금 하나.
- 폰 「⋯」 시트 「보기」 낱말: 구분점과 인주 점을 지우고 간격 16 만으로 나눈다. 고른 낱말은 밑줄 하나(aria-pressed).
- 옆 판 낱말 줄: 늘 한 줄, 간격 16. 판이 좁아 다 못 들면(낱말 여섯은 약 340px 아래, opencode 가 서면 약 420px 아래) 가로로 밀고 오른쪽 끝 32px 가 흐려진다(container query).
- 승인 지면 「자세히」: J1-4 다듬기(2af8394)에서 이미 같은 --paper-raised 지면 안에 caption 줄을 덧붙이는 꼴로 바뀌어 있었다. 1440·390 에서 펼친 뒤에도 지면 배경 --paper-raised·안 여백 24/24/16, 지면 아래 끝 = 입력 줄 위 끝(DOM 으로 잼). 옛 「항상 묻는 행동 · … · 8시간 남음」 위 줄은 지금 없다. 인주는 Lead 점과 경고 한 줄.

#### 잰 것
- `cc-screen.css` 와 모모 `cc-screen.css` 의 같은 줄 비율(J1-2 와 같은 방법: 분모 OTTO 파일 줄 수, 같은 줄 = 줄 수 − `git diff --no-index --numstat` 의 더한 줄): 515/2295 = 22.4%. advisor 가 적은 65% 는 다시 내지 못했다. 더 느슨한 셈(빈 줄·`}` 뺀 OTTO 줄 가운데 모모 파일 어디엔가 같은 글이 있는 줄)으로는 853/1866 = 45.7% — 같은 줄 대부분은 `display: flex;`·`min-width: 0;` 같은 흔한 선언이다.
- 시험 모드 가짜 데이터, 세션 화면과 `…/docs/CURRENT.md` × 390·1440 에서 DOM 으로 센 값: ⌄·⌃ 0, ⓘ 0, 「Esc·Enter·Shift」 글 0, 자리표시 한 줄(높이 44). 승인 지면 아래 끝 = 입력 줄 위 끝(390: 747px, 1440: 803px), 지면 위 끝(451·524px)은 머리 아래 끝(115·111px)보다 아래. 옆 판 낱말 여섯은 1100·1440 에서 한 줄(top 이 모두 같음).

### J1-3 세션 문서·메모·아티팩트 지면 — 정한 기본값 (2026-12-09)

묻지 않고 추천값으로 정한 것. 바꾸려면 이 문서와 해당 파일을 고친다.

- 문서 목차 묶음 이름: 기준 문서 · 작업 일지 · 조사 · 그 밖 · 모든 파일(찾는 중엔 「찾은 문서」). 옛 「상태·노트·규칙」「worklog」 대신 우리말.
- 잘 아는 파일은 우리말 이름으로 보인다: CURRENT.md → 「지금 상태」, NOTES.md → 「노트」. 그 밖은 문서 제목(「 — 」 뒤 덧말은 뗌), 없으면 파일 이름. 줄 밑 caption 에 mono 경로가 늘 있다.
- 작업 일지 줄: 경로 대신 「날짜 · 한 줄 답」. 경로는 title 풍선에.
- 목차 맨 위 「지금」: CURRENT 의 `## 요약` 을 인용문(명조 lead)으로, 아래 caption 「답할 것 N · CURRENT 읽기」. 프로젝트 방과 같은 꼴.
- CURRENT 보기: 인용 요약 → 갱신·오래됨·답할 것 caption → 칸마다 label 머리. 「사용자가 답해야 하는 것」은 「내 차례 · 답할 것」(인주색). 빈 칸은 그리지 않는다.
- 「고치기」는 문서 위 한 줄 낱말(이전 · 다음 · 고치기 · 받기)로 올렸다. 편집 중 위 줄은 「그만 · 저장」.
- 메모: 메모 이름은 LensRail(밑줄 탭) + 「새 메모」, 쓰기 칸은 명조 lead(원고지 느낌). 서식은 아이콘 없이 낱말 여덟(제목·굵게·기울임·목록·할 일·인용·코드·링크), 좁으면 옆으로 밀고 끝이 흐려진다.
- 아티팩트 목록: 프로젝트마다 2px 괘선 장 + 덮개 격자(2→3→4칸, 칸 폭 기준 container query). 견본 페이지(html)는 같은 sandbox iframe 을 1/4 로 줄여 덮개로 쓴다(초점·누르기 받지 않음). 덮개 없는 것은 종류 낱말(그림·영상·페이지…).
- 세션 「아티팩트」 칸: 56px 덮개 + 제목 + caption 줄. 빈 상태는 한 문장 + 「모든 아티팩트 보기」.
- 미리 보기 가짜 자료: scripts/preview 에 CURRENT·NOTES·worklog·research·README·메모 셋·폴더 목록·시안 넷(지어낸 이름만)을 더했다. demo-relay 는 메모 list/read/write/rename/trash 를 메모리에서 흉내 낸다.

#### 남은 것(가설)
- 견본 페이지 덮개 iframe 이 시안 수만큼 뜬다. 시안이 수십 개가 되면 무거울 수 있다 — loading="lazy" 로 막아 두었고 재 보지는 않았다.
- docs.css 의 모모와 같은 줄 비율은 39.8%(분모: docs.css 의 빈 줄 아닌 줄 912, 같은 줄 대부분이 `}`·`display: flex;` 같은 흔한 선언).

### J1-4 다듬기 — 승인함·사용량·세션 목록(2026-12-09)
정한 것(추천값):
- 승인 한 건 = design `Row`(늘 펼침, 왼쪽 칸 때 + 세션 이름) 아래 `Lead` 질문 · 명령 · 인주 경고 · 주 단추 「허락」 + 낱말 「거절 · 나중에 · 자세히」. 「자세히」는 같은 얼굴 아래에 caption 줄(물은 때 · 왜 묻나 · 남은 때 · 폴더)만 덧붙이고 「접기」로 돌아간다. 세션 화면 위 지면도 같은 부품(옛 PermissionRise 없앰).
- 답하면 그 자리에 `Receipt` 한 줄(「거절함 · otto-ui / 기록 화면 시안」). 위험 표시가 붙은 것을 허락했으면 「· 되돌릴 수 없음」.
- 승인함에서 위험 표시(rm -rf 등)는 「허락」을 두 번 눌러야 한다(한 번 누르면 「한 번 더 눌러 허락」, 4초). 세션 화면 위 지면은 앞뒤 맥락이 보이는 자리라 한 번.
- 승인함에 장 「내가 정한 것」(감사 로그 approval.approved·denied 최근 12개)을 더했다.
- 사용량: core 의 에이전트 프로젝트 이름 「OTTO 앱」은 화면에서 「OTTO 대화」(core 값은 그대로 — 기록 열쇠라서). 안내는 caption 두 문장 + 「어떻게 셈하나」.
- 세션 줄 둘째 줄: 한글이 들면 ui 글꼴 caption, 아니면 mono(경로·명령). 내 차례 줄은 「Bash 허락을 기다려요 · 방금」.
남은 것(가설):
- 모모와 같은 줄 비율(분모: 빈 줄·`}` 뺀 줄): approvals.css 59/277(21%), usage.css 115/324(36%). approvals.tsx 는 355/582 — 같은 줄은 api·상태 논리(맥락 거르기·추천 표시·답 남겨 두기)이고, JSX 줄에서 같은 것은 닫는 태그뿐(className 46개 중 모모와 같은 이름 0).

J2-2 「여러 세션에 보내기」 시트:
- 「내 차례」 = 상태가 needs_attention 인 세션(세션 머리 상태 낱말 「내 차례」와 같은 뜻). 그런 세션이 없으면 「내 차례만」 낱말은 막힌다.
- 시트를 열면 아무것도 고르지 않은 채로 시작한다(실수로 여러 곳에 보내지 않게). 주 단추는 「보낼 세션을 고르세요」로 막혀 있다.
- 시트는 full(92%)로 연다. 세션 목록이 길어도 지시 입력과 주 단추는 아래 붙는 자리(foot)에 늘 보인다.
- 묶음 차례: 내 차례가 있는 프로젝트 먼저, 그다음 이름 차례. 묶음 안은 내 차례 먼저. 워크스페이스 이름이 없는 세션은 「그 밖」 묶음.
- 줄 둘째 줄: 상태 낱말(내 차례는 인주) · 호스트(맥이 여럿일 때) · 마지막 지시. 마지막 지시만 두 줄에서 자른다(프로젝트·세션 이름은 자르지 않는다).
- 보낸 결과는 각 줄 둘째 줄에 「보냄」(솔) / 「확인 필요 · 까닭」(인주). 모두 보내면 알림 한 줄을 띄우고 1.1초 뒤 시트를 닫는다. 하나라도 실패하면 시트를 그대로 둔다.
- 넓은 화면(≥700px)에서 주 단추는 오른쪽 끝에 글 폭만큼(최소 240px), 폰에서는 폭 전체.
- 받아쓰기(마이크) 단추는 지금 공용 `Dictate` 를 그대로 쓴다. 그 아이콘의 새 디자인은 받아쓰기 단위에서.
- 남은 것: cc-screen.css 의 옛 `.ccs-target*`·`.ccs-results` 규칙은 J2-4 가 지운다.

J2-4 폰 세션 화면 — 승인 지면 접기:
정한 기본값(추천값):
- 접는 때: 대화에서 위로 굴려 바닥에서 120px 넘게 떨어지면 접고, 아래로 와서 바닥 48px 안이면 편다(바닥 근처 흔들림에 깜박이지 않게 틈을 둠). 대화가 아닌 보기(문서·정보·메모·터미널·아티팩트·사용량·opencode)는 접힌 채 시작하고, 펼쳐 둔 뒤에도 그 보기 글을 굴리면 다시 접는다.
- 펼친 지면의 「나중에」는 폰에서 지면을 한 줄로 접는다(넓은 화면은 예전처럼 카드가 스스로 접힘).
- 접힌 줄 「허락」: 보통 권한은 한 번에 허락한다. 위험 표시(danger: 지우기 등)가 붙은 명령은 줄에서 명령 전체가 보이지 않으므로 「한 번 더」로 두 번 누른다(펼친 지면은 한 번).
- 질문(고를 것)·폴더 신뢰는 줄에서 답하지 않고 「답하기」로 펼친다.
- 넓은 화면(layout wide)은 접지 않는다. 900~1099px(옆 판 없음)는 폰과 같이 접는다.
- 접힌 줄의 인주 점은 숨쉰다(기다림). prefers-reduced-motion 에서는 멈추고, 접힘·펼침은 120ms 페이드만 한다.

남은 것:
- (합칠 때 처리함) cc-screen.css 의 broadcast 옛 규칙 .ccs-input·.ccs-targets·.ccs-target*·.ccs-results 는 J2-2 뒤 참조 0 을 grep 으로 보고 지웠다. .ccs-field 는 모델·노력·모드 시트와 update 가 아직 써서 남겼다.
- 접힘·펼침 때 대화 칸 높이는 바로 바뀐다(transform·opacity 만 움직이는 규칙 때문). 튀어 보이면 View Transitions 로 바꿀지 본다.

### J2-5 데스크 영수증 틈과 찾기 결과 — 정한 기본값

- 영수증과 데스크는 한 장(`.shell-desk__sheet`)이다. 면·모서리 24·`--lift-desk` 는 장 하나에만 두고, 위 영수증·시키기 한 줄과 OTTO 줄은 괘선 1px 로만 나눈다. 둘 사이 틈은 0 이다.
- 영수증이 뜰 때는 장 윗칸이 아래에서 펼쳐진다(`shell-unfold`, `--m-rise`). 데스크에서 영수증이 올라 나오는 꼴이다. 움직임 줄이기에서는 `d-fade`.
- 폰 데스크 뒤에는 `--paper` 페이드(데스크 위 `--s-5` 에서 시작해 화면 아래 끝까지, safe-area 포함)를 깐다. 누름은 지나간다. 중간·넓은 화면의 떠 있는 데스크에는 깔지 않는다(본문 단 가운데라 좌우가 비어 어색함).
- 넓은 화면 여백 단(dock)의 영수증은 그대로(위 괘선 한 줄)다.
- 찾기 「지난 대화」: 이름이 비었거나 「OTTO」·「새 대화」이면 그 대화의 첫 내 말 24자(넘치면 「…」), 내 말이 없으면 OTTO 첫 문장 24자를 이름으로 쓴다. 찾기를 열 때 이름 없는 대화 8개까지 `GET /api/threads/:id` 로 모은다. 원래 이름은 숨은 낱말로 남겨 「OTTO」로도 찾힌다.
  - 남은 것: 기본 대화는 오래 쌓여 첫 내 말이 몇 주 전 말일 수 있다. 오른쪽 시각은 마지막 말 시각이라 둘이 어긋난다. `/api/threads/:id` 의 thread 에 `main` 이 없어 웹에서 가려 쓸 수 없었다. core 가 목록에 미리 보기 한 줄을 주면 바꾼다.
- 찾기 「최근」 줄 오른쪽 caption: 자리(다섯 자리·프로젝트 목록) · 렌즈(`#/records/<렌즈>`) · 프로젝트 · 세션 · 작업실(사용량·아티팩트) · 나와 OTTO(설정) · 하기. 원래 끝 글(내 차례·시각)이 있으면 그 뒤에 「 · 」로 붙인다.

### J2-1 터미널 화면 — 정한 기본값

- 검은 판의 까닭: 1440px 에서 「터미널 열기」 뒤 본문 전체가 검게 덮인 것은 `.term__overlay`·`.term__fill`(position:absolute)의 기준 조상이 없어 세션 화면 전체를 덮었기 때문이다. CDP 로 잰 값: overlay 232,0,1208×900. 옆 판은 1066,168,374×732 였다. 새 판(`.shv`)과 화면 칸(`.shv__screen`)에 `position: relative` 를 두어 판 안에 가뒀다.
- 머리 줄: 「← 프로젝트 / 세션 / 터미널」 전체가 한 단추다. 세션 옆 판에서는 대화로, 떠 있는 창에서는 내려 두기로 간다. 세션 이름은 `SessionsContext` 에서 읽는다. 세션 없이 연 셸은 「← 터미널」.
- 상태 낱말: 잇는 중 · 이어짐 · 끊김(인주 빈 고리) · 끝남.
- 끊긴 판: core 의 까닭 글(「… relay 가 연결되어 있지 않습니다」)은 보이지 않는다. `shellNotice()` 가 해요체 한 문장 + 덧말로 옮긴다. 낱말은 「다시 잇기 · 대화로」, 끝난 셸은 「새 셸 열기 · …」, 떠 있는 창은 「… · 내려 두기」. 잇는 중은 글자 없이 OTTO 점(thinking)만.
- 도구 줄: 맥 이름(mono caption) + 「작게 · 크게 · 끝내기」 + 창 낱말(떠 있는 창: 「창 크게 · 닫기」).
- 열쇠 줄은 터치 기기에서만 그린다. 넓은 화면은 실제 자판이 있다(예전엔 PC 에도 그렸다). 키는 상자 없이 이름 + 1px 세로 괘선. ⌨ → 「자판」, ⏎ → 「실행」(인주).
- 나눔고딕코딩은 400 한 벌만 받는다. xterm 굵은 글은 600.
- 남은 것: 세션 옆 판의 「떠 있는 창으로 띄우기」 단추는 `cc-screen/terminal-tab.tsx` 의 옛 ui Button 아이콘이다. 범위 밖이라 그대로 두었다. 낱말 「창으로」로 바꾸는 일은 cc-screen 단위에서 한다.
- 남은 것: 폰 세션 화면에서는 세션 머리, 「터미널 · 대화로 · 다른 보기」 줄, 터미널 머리 줄이 겹쳐 세 층이 된다. cc-screen 쪽에서 터미널 보기일 때 보기 줄을 숨기면 한 층 줄어든다(가설, 아직 안 봄).

### J2-3 opencode 보기 지면 — 정한 기본값 (2026-12-10 opencode 기능 삭제로 지난 항목 — decisions O-21)

- opencode 보기(`.ccs-oc`)는 정보·문서 보기와 같은 지면이다: 좌우 `--gutter`(폰 24), 위 24, 폭 최대 `--measure`.
  390·1440 스크린샷에서 글 왼쪽 선이 「문서」 보기와 같은 x 였다(폰 24px, 넓은 화면 옆 판 안 24px).
- 빈·못 씀 상태는 `EmptyLine`(명조 한 문장 + 까닭 body + 낱말 「대화로」). 「대화로」는 폰에서만 둔다 — 넓은 화면은 대화가 늘 옆에 있다.
  폰은 보기 줄에도 「대화로」가 있어 두 번 보인다. 설계 지시대로 두었고, 겹쳐 보이면 EmptyLine 쪽을 빼는 것을 추천한다.
- 쓸 수 있을 때: 눈썹 글 「opencode · DeepSeek」 → 명조 한 문장(지금 누가 이 세션을 맡았나) → 괘선 줄(상태·모델·쓴 돈·옮긴 것) → 설명 caption
  → 꺼져 있으면 주 단추 「opencode 로 이어 하기」, 켜져 있으면 낱말 「Claude Code 로 돌아가기」.
- 대화 보기 위 띠는 상자 없이 두 줄(인주 눈썹 글 + caption 사실) + 낱말 「멈추기 · Claude Code 기록」. 오류는 인주 「확인 필요」 caption 한 줄.
- 대화 조판은 세션 대화(turn.tsx)와 같다: 내 말은 `RequestBubble` 그대로, 답은 `.ccs-cc` 맨 글(고딕 본문), 도구는 `.ccs-tl` 한 줄·묶음, 옮긴 것은 「옮긴 것」 도구 줄처럼 접힘.
  opencode 도구는 결과 원문이 없어 펼치지 않는다. 시각은 세션 대화와 같은 「오후 2:15」 꼴.
- 상태 낱말 「권한 기다림」은 화면에서 「허락 기다림」으로 쓴다(승인 지면의 「허락」과 같은 말). opencode-model.ts 의 글은 범위 밖이라 그대로 두었다.
- core·opencode 가 주는 까닭 글(「이 맥의 세션이 아닙니다」 등)은 웹에서 `haeyo()` 로 해요체로 바꿔 보인다. core 글을 고치면 이 변환은 없어도 된다. (2026-12-10 opencode 기능을 지워 끝난 항목 — decisions O-21.)
- 남은 것: cc-screen.css 의 `.ccs-octab`·`.ws-stage .ccs-avatar` 규칙은 이제 쓰지 않는다. 다른 단위와 겹치지 않게 이 단위에서는 지우지 않았다.

### J2-6 기록 렌즈 대표 자리의 세로 리듬
- 대표 자리 위 여백: 렌즈 줄 아랫선 → 대표 자리 첫 글 줄 틈은 `book.css` 의 `.book-top { padding-top: var(--s-5) }` 한 곳에서만 정한다. 대표 자리 뿌리(첫 자식)의 위 margin·padding 은 0 으로 지운다(`kit.css` 의 `.lens-head` 위 안쪽 여백 32 도 여기서 0 이 된다).
- 대표 자리 머리 줄(`lens-head__top`: 눈썹 글 + 오른쪽 낱말 전환·요약)의 높이는 눈썹 글 한 줄(label 14)로 고정. 오른쪽 낱말의 누름 칸(44)은 위아래로 넘쳐 나간다. 눈썹 글 → 큰 숫자 틈은 14(글·읽은 것 등 `.lens-eyebrow` 와 같음).
- 「전부」 표제(display)는 글자 상자 위 빈 몫이 커서 -4px 올려 눈썹 글과 첫 글 줄 y 를 맞췄다.
- 붙은 날 머리 아래 종이 자락: 늘 먹 괘선 아래 14px 종이(16 까지 걷힘). `scroll-state` 컨테이너 쿼리를 아는 브라우저(Chrome 133+)에서는 붙었을 때만 34px(종이 22 + 걷힘 12)로 늘린다. 가설: iOS Safari 가 아직 `scroll-state` 를 모르면 14px 자락만 쓰인다 — 그래도 보고된 11px 틈의 두 줄 겹침은 가려진다.
- 잰 값(390px, 가짜 데이터, CDP `Range.getBoundingClientRect`): 렌즈 줄 아랫선 y=125, 전부·돈·몸·먹은 것·글·읽은 것·사진·다닌 곳·영상 글·물 마시기·컨디션 11개 렌즈 모두 첫 글 줄 y=149. 1440px 에서는 전부 150, 나머지 149.

### J3-2 — 오늘의 영수증을 데스크 한 자리로 (정한 기본값)
- 오늘 화면의 영수증(끝냄·내일로·날짜 바꿈·제안 넣기·후보·묶기)은 모두 `showDeskReceipt`(shell/line-events.ts)로 데스크 윗단에 띄운다. OTTO 줄 영수증과 같은 자리·같은 `Receipt` 줄이고 한 번에 하나(새 것이 옛 것을 바꾼다). 머무는 시간은 §5.1 대로 4초.
- 데스크가 받지 않을 때(시험 등)만 화면 흐름 끝에 괘선 사이 한 줄로 그린다. 떠 있는 알약(sticky·그림자·둥근 모서리)은 없앴다.
- 날짜 바꿈 영수증에도 되돌리기를 달았다(옮기기 전 날짜로). 「내일로」는 날짜 바꿈과 같은 길을 쓴다.
- 「어디」 글을 짧게 했다: `끝냄` · `끝냄 ↑ 목표` · `내일로` · `12월 15일로`.
- **남은 것(추천)**: 데스크 영수증 이벤트(`DeskReceiptOpen`)가 글 하나(`what`)만 받아서 「무엇 · 어디」를 한 글로 이어 넘긴다. 그래서 OTTO 줄 영수증과 달리 「어디」가 caption(ink-2)이 아니라 본문 글 색이다. 데스크는 끝만 자르므로 `receiptLine` 이 미리 나눠 줄인다(모두 22자, 「어디」 14자까지, 제목은 적어도 6자). shell 쪽에 `where?` 를 더하면 모양까지 완전히 같아진다 — shell 을 맡은 단위에서 `DeskReceiptOpen.where` 를 더하고 use-line.ts 가 넘기게 하기를 추천.

### J3-3 폰 세션 화면 머리 위 여백 (정한 기본값)
- 폰 세션 머리 위 여백은 `safe-area + 16px`(`--s-4`)로 정했다. 390px 에서 눈썹 글(프로젝트 · 상태 낱말)이 위 16px 에 선다. 다른 깊은 화면의 「← 뒤로」 줄은 위 8px 에서 44px 칸이 시작하고, 글은 약 20px 에 있다. 두 화면의 첫 글이 같은 높이 띠에 놓인다.
- 틀의 상태 점(폰 오른쪽 위 44px 칸)은 세션 화면에서만 머리 줄 가운데로 내린다. 식은 `safe-area + 16px + 29px − 22px` 이다. 29px 는 두 줄 제목(눈썹 18px + 이름 28px + 틈)의 반이다. 390px 측정에서 ← · ⋯ · 상태 점 세 칸이 모두 23~67px 에 있었다.
- 머리 괘선 아래에 24px 종이색(`--paper`, 세션 판에선 어두운 판) 페이드를 둔다. 넓은 화면에도 같이 둔다. 배치는 그대로이고, 대화가 괘선에 잘려 걸리지 않게만 한다. 누름은 아래로 통과한다(`pointer-events: none`).
- 넓은 화면(`.ccs-head--one`) 위 여백 16px 는 바꾸지 않았다.

### J3-1 기록 렌즈 줄 끝·방금 넣은 줄 물든 자리 (정한 기본값)
- 렌즈 줄 끝 처리: 넘친 낱말은 줄 양 끝 여백(`--gutter`, 24px) 안에서 종이로 걷힌다(mask 페이드). 아래 괘선 1px 은 마스크 밖이라 끝까지 또렷하다. 넘치지 않으면 여백에 글자가 없으니 늘 켜 두어도 보이는 차이가 없다.
- 기록 렌즈 줄의 scroll-snap 은 끈다. `scroll-snap-align: start` 가 켜진 낱말을 오른쪽 여백 안으로 데려온 스크롤을 왼쪽 맞춤 자리로 되돌려 「영상 ㄱ」처럼 잘랐다. 다른 화면의 LensRail(들은 것 곁 지면·작업실)은 이 단위 범위 밖이라 snap 을 그대로 두었다 — 같은 증상이 보이면 parts.css `.d-rail` 에서 snap 을 끄는 것을 추천.
- LensRail 은 scrollIntoView 대신 `railScrollTo`(여백 안에 온전히 들어오는 최소 이동)로 맞춘다. 처음·글꼴 도착·폭 바뀜은 바로, 누른 뒤는 부드럽게(움직임 줄이기면 바로).
- 본문 단이 560px 이상이면(넓은 화면 640 단) 렌즈 낱말 틈을 24 → 16 으로 좁혀 기본 렌즈 열둘(내가 만든 렌즈 둘 포함)이 한 줄에 다 선다. 렌즈가 더 늘면 끝 페이드로 넘어간다.
- 방금 넣은 줄이 날의 맨 위 줄이면 날 머리 아래 종이 자락(::after)을 걷는다. fresh 가 풀리는 6초 동안만이다(J3-1 다듬기 — 전에는 타이머가 바로 지워져 fresh 가 풀리지 않았다. 고친 뒤 390px 에서 보내고 약 6.5초에 잰 값: fresh 줄 0개, ::after display block, 줄 좌우 24~322). 방금 넣은 줄의 괘선은 본문 단 폭 그대로이고 물든 바탕만 box-shadow 로 좌우 12px 넓힌다. 그사이 scroll-state 를 모르는 브라우저에서 머리가 붙으면 괘선 겹침이 잠깐 보일 수 있다(가설: 보낸 직후에는 흐름 맨 위라 붙지 않는다).
- 끝 낱말(보관함)을 끝까지 민 자리에서는 오른쪽 끝이 여백 안쪽 선보다 0.2px 넘는다(390px 에서 잰 값, 줄 스크롤 폭 반올림 탓으로 봄 — 가설). 눈에 보이지 않아 두었다.

### J3-4 달 줌 일정 글 (정한 기본값)

- 일정 글은 `word-break: break-all` + 한 줄 높이(`overflow: hidden`)로 글자 단위에서 끊는다. 칸 폭에 드는 글자까지만 온전히 보이고, 글자 한가운데서 잘린 조각은 생기지 않는다.
- 페이드는 잘린 글에만 한다. 글 폭 어림값(`textEm`)이 칸 폭보다 크면 끝 `min(1.5em, 55%)` 를 흐린다. 어림값은 390px 시험 모드에서 잰 값이다(한글 0.85em · 대문자 0.68em · 숫자 0.58em · 소문자 0.52em · 빈칸 0.24em). 어림이 틀려도 조각은 생기지 않고 페이드 여부만 갈린다.
- 일정이 여럿인 날은 첫 일정 하나만 글로 보이고, 같은 줄 오른쪽 끝에 「+N」(ink-3 caption)을 둔다. 첫 일정은 종일 일정 먼저, 그다음 시각 순이다. 칸 오른쪽 위 자리는 두 자리 날짜 숫자와 겹쳐 쓰지 않았다. 화면 읽기 이름에는 일정 전부를 쉼표로 넣는다.
- 일정도 기록도 없는 주(빈 칸은 셈에서 뺌)는 폰(≤1099px)에서만 `--quiet` 이다. 최소 높이 0, 점 자리 숨김으로 줄이 약 49px 이 된다. 넓은 화면은 예전 높이(96px) 그대로다.
- 달 줌 규칙은 `apps/web/src/records/book/zoom-month.css` 로 떼어 냈다. book.css 에 달 줌 규칙이 없다는 것을 시험으로 지킨다.
- 열린 것: 「+N」 이 있는 날은 글 자리가 좁아 폰에서 두 글자 남짓만 보인다(예: 「디자 +3」). 날을 누르면 그날 줄이 다 보이므로 지금은 둔다.

### J3-5 앱이 열린 채 테마가 바뀔 때 얼룩 (정한 기본값)

**정한 것(추천 기본값)**
- `.shell` 의 바탕색 전이를 없앴다. design.md §2.4(transform·opacity 만 움직인다)와도 맞다. 저녁판 turn 은 `.today--turning` 의 페이드가 맡는다. 바탕은 한 번에 먹지로 바뀌고 지면이 그 위로 페이드로 들어온다.
- 테마가 바뀌는 프레임에는 `<html data-theme-flip>` 을 달아 모든 transition 을 끈다(`ui/theme.ts` `holdThemeFlip`, `design/base.css`). 대상은 손으로 고른 테마(`setTheme`)와 시스템 밝은·어두운 변경(`watchSystemTheme`, `main.tsx` 에서 한 번 건다)이다. 링크·글자 색의 120~260ms 전이가 테마 변경에 끼지 않게 하려는 것이다.
- 시스템 변경 쪽은 미디어 change 이벤트가 스타일 계산보다 늦게 오면 표지가 늦게 달린다. 그래도 바탕 얼룩은 `.shell` 전이를 없앤 것만으로 사라진다(고친 뒤 강제 스타일 계산을 끼운 시험에서 넷 다 같은 색).

**고친 뒤(픽셀 값)**
- 1440px·390px × 밝은→어두운·어두운→밝은 네 경우 모두, 바뀐 직후 본문·렌즈 줄·날 머리·기록 줄이 같은 `--paper`(`#151411` 또는 `#f5f2ea`)였다.

**남은 것**
- 저녁판 turn 중(700ms)에 sticky 머리가 있는 오늘 화면을 따로 찍어 보지는 않았다. 바탕 전이가 없어졌으니 같은 줄무늬는 생기지 않는다고 본다(가설).

### J4-5 달 줌(폰) 일정 글 (정한 기본값)

- 폰(<1100px) 날 칸: 일정 글 대신 ink-3 가로선 14px × 1.5px. 일정이 둘 이상이면 선 옆 caption 숫자(그날 일정 수 전체, 「4」). 「+3」 꼴은 넓은 화면에만 남겼다 — 폰에는 첫 제목이 없어 「+」 가 뜻을 잃는다.
- 「이 달 일정」 목록은 폰에서만 보인다. 넓은 화면은 칸 안 제목이 읽히므로(1440 스크린샷으로 확인) 목록을 두지 않았다. 넓은 화면에서 「+3」 뒤의 일정을 보는 길은 그날 줄로 가는 것뿐이다 — 필요하면 넓은 화면에도 목록을 두는 것을 다음에 본다.
- 목록은 그 달 일정이 하나도 없으면 그리지 않는다(빈 문장 없음).
- 목록 한 날 묶음 전체가 버튼 하나(높이 44px 이상)다. 일정 하나하나를 따로 누르는 길은 없다(날 줌에서 그날 일정을 본다).
- 확인: 시험 모드 가짜 데이터, 390×844 전부·돈 렌즈에서 보이는 칸 안 일정 글 0개, 목록 제목 14개 모두 넘침 없음(scrollWidth ≤ clientWidth). 1440×900 은 칸 안 제목 그대로.

### J4-4 아티팩트 지면 (정한 기본값)

- 좌우 여백: `.sart-list`·`.sart-page` 는 좌우 여백을 더하지 않고 감싼 작업실 지면(`.ws-page`, 24)만 쓴다. 폰 390 에서 세션·아티팩트 표제 왼선이 둘 다 x=24(CDP 로 잰 값). 위 여백은 사용량 머리와 같은 48.
- 덮개: 안쪽 1px 괘선(`::after` inset box-shadow)을 걷었다. 시안은 대개 종이색 화면이라 그대로면 바탕에 녹아 경계가 사라진다(스크린샷으로 확인). 그래서 테두리 대신 `paper-sunk` 바닥(모서리 4) 위에 지면을 얹듯 위·좌우를 띄우고(격자 16, 세션 칸 56px 줄 덮개 4) 아래는 잘라 둔다(`--mat`).
- 넓은 화면(≥1100px): 아티팩트 목록일 때만 `.ws-page:has(> .ccs > .ccs-page > .sart > .sart-list)` 로 읽는 폭(688) 묶음을 풀어 본문 단 폭(1440 에서 848)을 채운다 → 격자 3단. 시안 하나(읽기 지면)는 640 그대로.
  - 남은 것: 넓은 화면에서 아티팩트 칸만 낱말 줄(세션·승인함·사용량·아티팩트·맡긴 일)이 본문 단 왼쪽으로 56px 옮겨 간다(다른 칸은 688 폭 가운데). 다른 칸도 본문 단을 채울지, 낱말 줄만 고정할지는 작업실 공용(`projects/workshop.css`)에서 정할 일 — 이 단위 범위 밖.
- 타일 글: 제목(body-strong, 2줄) → 설명(caption ink-2, 2줄) → 올린 세션 · 판 · 때(caption ink-3). 「v1 · 33분 전」은 끊기지 않게 한 덩어리.

### J4-6 찾기 지면이 주소가 바뀌어도 닫히지 않던 것 (정한 기본값)

- 주소 바뀜의 기준은 `navKey`(앞 `#/`·끝 `/` 를 뗀 자리·조각·물음)이다. 열쇠가 달라진 hashchange·popstate 가 오면 찾기 지면과 「나와 OTTO」 시트를 닫는다. 같은 주소로 다시 쓴 것은 닫지 않는다. replaceState 는 사건이 없어서 닫지 않는다.
- 대화 시트(chat sheet)·새 세션 시트 같은 다른 덮개는 이번 범위에 넣지 않았다. 대화 시트는 「아래로 끌어 닫아도 대화는 남는다」(§5.6)라서 주소가 바뀌어도 그대로 둔다.
- 찾기 결과의 기록 줄은 기록장 그 날(`#/records/all/day/<날>`)로 간다. 오늘 기록이거나 날짜를 모르면 `#/records` 로 간다.
- 간 뒤 그 줄(`data-entry` 후보: `ledger:7` · `money:7` · `ledger-7`)이 그려지기를 5초까지 기다린다. 그 줄을 화면 가운데로 데려오고 인주 물을 3.2초 들인다. 바탕은 좌우 12px 넓히되 괘선은 그대로 둔다(J3-1 의 box-shadow 방식).
- 동작 줄이기 설정을 켰으면 물이 서서히 빠지지 않고 3.2초 머문 뒤 사라진다.

남은 일:

- 폰에서 찾기를 연 채 뒤로 가기를 하면 지금은 주소가 바뀌고 찾기도 닫힌다. 「뒤로 = 덮개만 닫기」로 하려면 찾기를 열 때 history 에 한 칸을 쌓아야 한다. 다른 시트와 함께 정할 일이라 이번에는 하지 않았다.
- 기록장 그 날로 가면 tab 메모리가 그 날 주소를 기억한다. 그래서 다음에 「기록」 낱말을 누르면 그 날에서 열린다(「오늘로」 낱말로 돌아간다).

### J4-2 돌아보기 편지·표 어긋남, 조사 줄바꿈, 기기 상태 (정한 기본값)

- 「이룬 목표」는 화면이 다시 가른다(`reachedGoal`): 진척 글 「a/b」를 읽어 a ≥ b 일 때만 편지 「이뤘어요」와 표 솔색. 손으로 끝냄을 눌렀지만 못 미친 목표는 「「러닝 3번」은 한 번 모자란 채로 끝냈어요.」로 쓰고 표 숫자는 먹 2단(ink-2).
- 못 읽는 진척(체크 목표 「끝냄」)과 단위 「원」 목표는 core 판단을 믿는다. 「원」은 쓰는 돈 상한(atMost)일 수 있어 a < b 가 이룸일 수 있다.
- 조사 줄바꿈: 낫표 안이 14자 이하면 「…」+조사 전체를, 더 길면 낫표 안 마지막 낱말 + 」 + 조사만 `white-space: nowrap` span 으로 묶는다. U+2060 WORD JOINER 는 Chrome keep-all 에서 」 뒤 끊김을 막지 못했다(390px 스크린샷으로 확인).
- 설정 「안경 · 마이크」: core `/api/g2` 의 `live` 는 배열이라 빈 배열도 참으로 읽혀 「듣는 중」이 나왔다. `glassesWord` 가 빈 배열을 이어진 연결 없음으로 본다. 가짜 데이터에는 안경 기기를 등록하지 않으므로 설정 「연결하기」 · 들은 것 「연결 안 됨」이 같은 상태를 말한다.
- seed: 지난주(월~일) 화·목·토 러닝은 빼지 않는다. 「러닝 3번」을 done 으로 두므로 센 값도 3 이상이어야 한다.

남은 일:

- core 가 `done.goals` 에 `current·target·direction` 을 실어 주면 화면이 진척 글을 읽지 않아도 된다(core 는 이 단위 범위 밖이라 이번엔 안 함).
- core 규칙(`achieved = status === "done" || …`)은 손으로 끝냄을 누른 2/3 을 그대로 done.goals 에 넣는다. 화면이 가르므로 편지·표는 맞지만, core 의 알게 된 것(「목표 N개 중 M개를 이뤘어요」) 숫자는 여전히 그것을 센다.

### J4-3 세션 화면 시트를 어두운 판으로, 홀로 선 낱말 「opencode」 (정한 기본값)

- `Sheet` 에 `dark` 를 더했다. 켜면 포털된 층(덮개·시트) 전체에 `.d-dark` 를 걸어 시스템·손으로 고른 테마와 무관하게 어두운 토큰(`--paper-raised` #25221D, `--ink` #ECE7DB)으로 그린다. 까닭: 시트는 `document.body` 로 포털되어 Stage 의 `.d-dark` 를 물려받지 못했다.
- `dark` 시트의 층은 Stage 상자 안에만 놓는다(연 단추가 든 `.d-stage`, 없으면 화면의 첫 `.d-stage`). 넓은 화면에서 목차 단을 덮지 않는다.
- 넓은 화면(≥700px)에서 판 안에 놓인 시트는 내용만큼만 높다(멈춤 자리 높이가 최대). 뒤 화면 물러남(scale .97)은 하지 않는다. 물러나면 판 가장자리에 밝은 종이 띠가 드러났다.
- 폰에서 어두운 시트가 뜨면 문서 바탕과 `.shell` 바탕도 `--stage` 로 바꾼다. 밝은 테마에서 물러난 화면 가장자리가 밝게 번쩍이지 않게.
- 세션 화면에서 여는 시트는 모두 `dark`: 더보기 · 이름 바꾸기 · 세션 종료 · 모델 · 권한 모드 · effort · 답해야 할 것.
- 모델·모드·effort 시트는 낡은 `ui/` 시트(Callout·SheetItem·아이콘)를 버리고 `design` 의 `Sheet` + 낱말 줄(`MenuLine`)로 새로 짰다. 머리는 눈썹 글 「이 세션의 모델」 + 명조 표제(지금 값). 지금 줄은 오른쪽 인주 낱말 「지금」(인주 = 지금), 바꾸는 줄은 「바꾸는 중」. 못 바꾸는 까닭은 인주 caption 「확인 필요」.
- 「opencode」는 더보기 시트의 보기 낱말 줄에 세우지 않는다. 대신 아래 동작 줄: 「opencode 로 이어 하기」/「Claude Code 로 돌아가기」, 이어 하는 중이면 「opencode 상태 보기」. 폰 보기 목록도 넓은 화면처럼 opencode 를 쓸 수 있거나 보는 중일 때만 담는다.
- 보기 낱말 일곱은 네 칸 격자로 4 + 3 두 줄에 가지런히 둔다.

남은 일:

- `UpdateSheet`(update.tsx)·`HideSheet`(ended.tsx)는 아직 낡은 `ui/` 시트다. 세션 화면에서 열면 여전히 밝은 판이다. 같은 꼴(`Sheet dark` + `ChoiceBody`)로 옮긴다. HideSheet 는 작업실 목록(밝은 종이)에서도 쓰므로 `dark` 를 부르는 쪽이 정한다.
- 시트 손잡이 끌기의 높이 계산은 여전히 창 높이(`innerHeight`) 기준이다. 넓은 화면의 판 안 시트는 판 높이가 창 높이와 같아 지금은 문제가 없다.

### J4-1 오늘: 끝낸 할 일 제자리 · 사다리 펼침 (정한 기본값)

정한 기본값(추천값):
- 막 끝낸 할 일은 끝낼 때 「바로 앞 할 일」을 기억해 두고, core 가 목록에서 빼도 그 뒤에 그어진 채 다시 끼워 넣는다(`today-model.ts` `keepDoneInPlace`). 화면을 떠나면(부품이 내려가면) 잊는다. 앞 할 일이 사라졌으면 맨 뒤.
- 되돌리기로 되살린 할 일도 맨 뒤로 가지 않고 그 자리에 선만 지워진 채 남는다.
- 「N개 더」의 수·캡션 제목, 「밀린 것 N」의 수·제목에서 끝낸 일을 뺀다. 줄 자리는 그대로 둔다(접힌 3줄 안에 끝낸 줄이 있으면 그 줄이 한 칸을 계속 차지한다 — 줄이 튀지 않는 것을 먼저).
- 막 끝낸 밀린 것은 「언제든」으로 옮기지 않고 펼친 「밀린 것」 묶음 안 제자리에 남긴다(전에는 「언제든」 맨 위로 옮겨 줄이 튀었다). 다 끝내면 묶음 머리는 「밀린 것 0」으로 남는다.
- 폰에서 사다리 한 층을 펼치면 펼친 덩어리 아랫선이 데스크 윗선 16px 위에 오도록 `.shell-main` 을 부드럽게 내린다(`revealDelta`). 사다리 줄이 보이는 칸 위로 넘어가지 않을 만큼만. 데스크가 사다리와 가로로 겹치지 않으면(넓은 화면 — 데스크가 OTTO 여백 단에 있음) 움직이지 않는다.

확인 못 한 것(가설):
- 스크롤하면 데스크 자리 줄이 접혀 데스크가 낮아지므로, 펼친 뒤 덩어리와 데스크 사이가 약 40px 더 남는다(390×844 가짜 데이터에서 목표 아랫선 728, 데스크 윗선 787). 접힌 높이로 미리 셈하지 않았다.
- iOS PWA 에서 `scrollBy({behavior:"smooth"})` 와 데스크 접힘이 겹칠 때의 느낌.
- 시험 메모: CDP `Page.navigate` 로 같은 `#/today` 주소를 다시 열면 해시 이동만 되어 화면 상태(펼친 층)가 남는다. 매번 새로 보려면 다른 주소를 거치거나 새로 고친다.

### J5-1 OTTO 줄 물음 → 대화 (정한 기본값)

#### 고친 것
- 화면(apps/web/src/shell/route-line.ts): 물음 꼴(`isQuestion` — 물음표·물음 말끝, 또는 물음 낱말 몇·얼마·언제·어디·뭐 … + 반말·존댓말 끝)이면 POST /api/commands 를 부르지 않는다. 묻기 칩이면 바로 대화 시트(넓은 화면은 여백 단)로 간다. 뜻 칩 미리 읽기(readIntent)도 같은 `isQuestion` 을 쓴다.
- core(apps/core/src/command/parse.ts): `isQuestion` 이면 읽기(일정·할 일 알려 줘) 말고는 아무것도 만들지 않는다(null → status unknown). 기록 한 줄·할 일·일정·목표·프로젝트 만들기·메일(agent)까지. 「오토야 …?」 말 명령 길도 같은 parseCommand 를 탄다.
- 미리 보기 답(apps/core/src/agent/preview-answers.ts): 「이번 주 러닝 몇 번 했어?」「오늘 몇 km 뛰었지?」를 가짜 DB 에서 세어 답한다(시험 모드에서 대화 시트에 답이 보이게).

#### 정한 기본값(추천값)
- 물음 꼴이면 화면은 명령 규칙을 아예 건너뛴다. 그래서 「오늘 일정 뭐야」 같은 물음 꼴 읽기도 줄 영수증 자리의 한 줄 답(answer) 대신 대화 시트가 답한다. 물음 꼴이 아닌 읽기(「내일 일정 확인해 줘」)는 예전대로 한 줄 답.
  - 까닭: 묻는 말이 쓰기로 새는 것을 화면·core 두 겹에서 막는다. 한 줄 답이 다시 필요하면 core 에 읽기 전용 명령 길(쓰기 안 함 표시)을 두고 화면이 물음 꼴에서 그 길만 부르게 하는 것을 추천.
- 사람이 적기·할 일 칩을 직접 골랐으면 물음 꼴이어도 그 칩을 따른다(명령 규칙만 건너뜀).
- 물음 낱말 + 말끝 규칙은 「얼마 전에 5km 뛰었어」 같은 드문 서술도 물음으로 읽는다(대화로 감 — 기록이 안 들어가는 쪽으로 틀림). 실제 쓰임에서 잘못 읽는 예가 나오면 낱말을 좁힌다.

#### 남은 것
- ~~POST /api/records/line 자체는 물음 꼴을 가리지 않는다.~~ J5-1 다듬기에서 닫음: 물음 꼴(@otto/shared/ask isQuestion)이면 force 없이는 422 question 으로 아무것도 만들지 않는다. 화면은 물음 꼴에 사람이 「적기」 칩을 직접 고른 때만 force:true 를 보낸다. 물음 꼴 판정은 core·web 이 shared 한 함수를 쓴다(화면은 「알려 줘·보여 줘·몇 개/번…」 끝을 덧붙임). 남은 것: 「했던가·였던가」 같은 말끝은 아직 물음으로 읽지 않는다(추천: 실제로 새는 문장이 보이면 ASK_TAIL 에 더함).

### J5-4 정한 기본값 — 세션 화면 넓은 머리 · OTTO 줄 겹 커서

#### 정한 것
- 넓은 화면(`ccs-head--one`) 세션 머리는 작업실 목록과 같은 자리에 선다: 위 여백 48(`--s-7`), 눈썹 글 48–62, 표제 74–128(1440×900 에서 잰 값, 작업실 목록 `ws-list__eyebrow` 48–62 · `ws-list__title` 74–128 과 같음).
- 눈썹 글 = 프로젝트 이름(label 11/14 sans 600 +0.08em) + 상태 낱말(같은 줄 끝). 폰 머리와 같은 차례다.
- 표제 = 세션 이름, 명조 `display`(34/42, ≥1100px 44/54). 한 줄 말줄임은 그대로.
- 옆 세션 ‹ › · ⋯ 는 표제 줄 가운데 높이에 둔다(44px 누름 칸 유지).
- 폰(<900px) 세션 머리는 바꾸지 않았다(390 에서 proj 16–34, 이름 46–74 그대로).
- OTTO 줄 점의 `typing`(인주 세로선)은 글자가 하나라도 있을 때만(`dotState(…, text)`). 빈 채 초점·보낸 뒤는 `idle`(숨쉬는 점).

#### 남은 것
- 넓은 머리가 약 180px 로 커졌다(전 111px). 대화 칸이 그만큼 줄어든다. 사용자가 답답하다 하면 대화를 아래로 굴릴 때 머리를 눈썹 + 작은 제목 한 줄로 접는 안을 추천한다(가설, 아직 안 함).

### J5-3 정한 기본값 — 기록장 폭 (달·해 줌 오른쪽 빈 띠 · 아주 넓은 화면 두 단)

#### 정한 것
- 폰(셸 layout phone): 셸이 화면 칸에 비우는 상태 점 자리 44px 를 기록장은 머리 줄(「기록장 · 날 · 달 · 해」)에만 준다. 본문·렌즈 줄·대표 자리·달·해 격자는 x 24~366. 날 줌 달 눈금은 오른쪽 여백 24 안(x 366~390, design §5.3 「폰은 여백 24 안에」). 날 줌 줄도 x 24~366 으로 넓어져 대표 자리와 오른쪽 끝이 맞는다.
- 두 단 기준: 본문 단 폭 > 1100. 셸 단 폭(목차 232, OTTO 여백 단 360)으로 화면 폭을 환산해 여백 단 있음 ≥1693px, 접음 ≥1333px. container query 는 쓰지 않았다(지면에 container-type 을 두면 고정 위치 문지름 글자·지우기 영수증의 기준 상자가 바뀔 수 있음).
- 두 단 비율 왼 대표 자리 : 오른 흐름 = 5 : 6, 단 사이 72, 지면 최대 1180 + 좌우 72(오른쪽 72 는 달 눈금 자리). 2000×1100(여백 단 있음)에서 본문 단 x 232~1640, 본문 x 346~1526 — 좌우 빈 띠 각 114px.
- 왼 단은 렌즈 줄 아래(top 45)에 붙고, 화면보다 길면 단 안에서만 스크롤.
- 달·해 줌은 두 단으로 가르지 않는다: 표제가 한 줄뿐이라 왼 단이 통째로 비었다. 두 단 화면에서는 표제와 달 한 장·해 격자가 1180 전폭을 쓴다.


#### 다듬기에서 정한 것(advisor 고칠 점 5개)
- 지난 날을 골라 들어온 날 줌: 「돈 · 12월 5일 토부터 ↑ 오늘로」 한 줄은 두 단 폭을 가로지르는 자리에 두고, 그 한 줄과 흐름을 가운데 한 단(640)에 둔다. 머리·렌즈 줄은 1180 그대로라 렌즈를 바꿔도 렌즈 줄이 움직이지 않는다. 그 달 대표 자리를 왼 단에 그리는 안(headRange 변경)은 쓰지 않았다.
- 흐름(.book-flow)이 없는 렌즈(보관함 잠김·열림)는 가르지 않는다: 대표 자리를 가운데 한 단(640)에 둔다. 2000×1100 에서 보관함 x 616~1256.
- 전부 렌즈 왼 단 아래에 이번 달 한눈(월요일 시작 7열 작은 달, 날마다 숫자와 점 — 짙기 = 줄 수, 오늘 인주, 앞날 고리)과 「12월 · 기록한 날 9일 · 117줄」 머리를 둔다. 머리를 누르면 달 줌, 지난 날을 누르면 그날부터 흐름. 두 단일 때만 보인다(자료도 ≥1333 화면에서만 읽는다).
- 여백 단을 접은 두 단(≥1333)은 데스크가 본문 단 아래에 떠 있다. 왼 단 최대 높이를 `100dvh - 45 - --desk-h - safe-area - 24` 로 줄였다. 여백 단이 있으면 `100dvh - 45` 그대로.
- 왼 단 아래 끝 24px 는 종이로 걷힌다(mask-image). 같은 24px 를 단 아래 안쪽 여백으로 두었다. 넘치지 않을 때는 빈 여백만 걷힌다.

#### 남은 것
- 여백 단을 접은 1440 에서 첫 화면(본문 단 안 스크롤 0)은 왼 단이 렌즈 줄 아래 y125 에서 시작한다. 그래서 왼 단 아래 40px 가량이 데스크 위쪽에 걸린다. 지면을 80px 내리면 왼 단이 top 45 에 붙어 다 보인다. 왼 단 안에서 끝까지 내려도 다 보인다.

### J5-5 정한 기본값 — 미리 보기 가짜 자료의 어색한 줄


#### 정한 것
- 날마다 뽑던 제목(일기·워치 운동·지난 일정·드문 건강 지출)은 `R.deck`(겹치지 않게 뽑는 패)으로 뽑는다. 패를 다 쓸 때까지 같은 제목이 다시 나오지 않는다.
- 패의 크기는 90일 동안 뽑는 수보다 크게 잡았다: 일기 50편, 지난 일정 44개(간격 2~5일), 평일 워치 운동 40개(코스 10 × 종류 4), 주말 장거리 13개. 2026-12-09 19시 기준으로 만든 DB 의 rec_diary 는 42줄이다(지난해 오늘 같은 따로 넣는 일기 포함).
- 실내 러닝은 `트레드밀 7.0km` 꼴로 거리를 붙인다. 「러닝머신」으로 하면 찾기 「러닝」의 맨 위 여섯 줄을 실내 러닝이 다 차지했다.
- 명령 줄의 알림 글(notice)은 core 가 실제로 남기는 꼴 가운데 `receiptText` 가 읽는 꼴로 넣는다: 기록은 `가계부(지출 5,500원 식비 라테)에 넣었어요`, 할 일은 `할 일에 「…」 넣었어요`.
- 오늘(지금보다 앞) 안경으로 시킨 일 둘(라테 기록, 이사 견적 비교표 할 일)을 넣는다. #/heard 에서 듣기를 누르면 명령 칸에 지어낸 회의 명령 둘과 같이 넷이 선다. 할 일은 정말 만들어 두고 결과에 번호를 남겨 「되돌리기」가 정말 된다. 라테 기록 줄은 기록과 이어 두지 않아서 되돌릴 수 없다(reversible 0).
- 미리 보기 답(apps/core/src/modules/agent.ts previewQuery)이 할 일을 넣을 때의 알림 글도 `넣었어요` 에서 `할 일에 「제목」 넣었어요` 로 바꿨다.

#### 남은 것
- core 가 실제로 남기는 할 일 알림 글 `내일 07:00 할 일 「분리수거」 넣었어요`(command/service.ts)는 `receiptText`(apps/web/src/heard/commands.tsx)가 못 읽는다. 지금은 `내일 07:00 할 일 「분리수거」 · 할 일` 로 보인다. 「…」 안을 제목으로 읽는 꼴 하나를 더하면 된다.
- 일정 넣기 알림 글(`목요일 15:00 시안 맞춰 보기 넣었어요`, 행동 `google.calendar_create_event`)은 `LENS_OF_ACTION` 의 `/^calendar\./` 에 걸리지 않아 종류 칸이 빈다.
- 식사·점심 가계부 줄(「김치찌개」 등)은 날마다 같은 메뉴가 되풀이된다. 실제 생활에서도 그렇다고 보아 이번에는 두었다. 찾기에 「김치찌개」를 치면 같은 제목이 여섯 줄 나온다.

### J5-2 자리 바꿈 교차 페이드의 네모 얼룩

#### 원인(측정)
- 본문 단(`.shell-main`, `view-transition-name: shell-main`)이 바탕을 칠하지 않아 스냅샷이 글만 든 투명 판이었다.
- 그 안에서 제 바탕(`--paper`)을 칠한 줄(계획 목표 줄 `.plan-goal`)만 불투명 네모로 찍혔다.
- 저녁판(먹지) → 계획(종이)에서는 뿌리 스냅샷이 어두운 색에서 밝은 색으로 넘어가는 중이라, 밝은 네모가 어두운 판 위에 떴다.

#### 정한 기본값
- 본문 단이 제 바탕 `--paper` 를 칠한다. 스냅샷은 늘 한 장의 지면이다. `plan.css` 의 `.plan-goal` 바탕은 그대로 둔다(본문 단과 같은 색이라 경계가 안 보인다).
- 두 장을 `mix-blend-mode: plus-lighter` 로 더한다. 겹친 곳은 정확히 섞이고, 8px 어긋난 띠는 같은 색 뿌리가 메운다.
- 뿌리·데스크도 본문 단과 같은 `--m-settle` 로 넘어간다(전에는 UA 기본 250ms).
- 판 색이 넘어가는지는 `placeTransition` 이 바뀌기 전·뒤 `.shell` 바탕색을 재서 정한다. 다르면 전환 동안만 `<html data-vt="turn">`.
- turn 이면 모두 `--m-turn`(700ms) 제자리 교차 페이드다. 8px 어긋남을 빼야 띠에 비치는 뿌리가 본문 단과 다른 색으로 보이지 않는다.
- 줄인 움직임에서도 View Transitions 를 쓴다(전에는 건너뛰어 바로 바뀌었다). 모든 스냅샷이 120ms 선형 페이드만 하고 그룹 이동은 끈다.

#### 남은 일(가설 포함)
- turn 곡선 `cubic-bezier(.65,0,.35,1)` 은 앞이 느려 누른 뒤 150ms 까지 화면이 거의 안 바뀐다(30·90·150ms 프레임 확인). 누름 반응이 굼떠 보이면 turn 일 때만 앞을 당긴 곡선을 쓸지 정해야 한다.
- 시험 모드에서 오늘 화면이 가끔 뼈대(빈 하루)에 머문 채 데이터가 늦게 들어왔다. 이 단위 범위 밖이라 원인은 보지 않았다.

#### 다듬기: 미리 보기 판을 자리를 다녀와도 잇기
- 측정: 저녁판 미리 보기 → 계획 → 오늘에서 먼저 그린 판(저녁판, 먹지)과 다시 받은 판(아침판, 종이)이 달랐다. 응답 지연 400ms 에서 화면이 어두워지다가 밝은 빈 종이로 튀었다.
- 정한 기본값: 고른 판(`todayPick`)을 `lastToday` 옆 모듈 칸에 남긴다. 다시 열어도 저녁판을 받으므로 먼저 그린 판과 받은 판의 색이 같고, 계획→오늘이 한 방향 turn 이 된다.
- 고른 판은 「아침판으로」를 누르거나 페이지를 새로 읽을 때 풀린다. 날이 바뀌어도 저절로 풀리지는 않는다(가설: 미리 보기를 켠 채 밤을 넘기는 일은 드물다). 문제가 보이면 받은 `date` 가 바뀔 때 풀기로 한다.

## 디자인 개편 끝 — advisor 짱짱맨 판정(2026-12-09, master 77302d0) 뒤 남은 다듬기(막는 것 아님)
- shell/frame.tsx placeTransition 의 vt.finished 에 catch 가 없다 — 가려진 탭에서 주소가 바뀌면 「Transition was aborted」 Promise 거부가 콘솔에 남는다.
- 자리 바꿈 교차 페이드 중간(110ms)에 글 많은 두 지면이 겹쳐 잠깐 탁하다 — 나가는 장을 더 빨리 뺀다.
- 기록 날 머리 sticky 아래로 앞 줄 꼬리가 흐리게 비친다. 영상 글 「● · 만드는 중」의 떠 있는 가운뎃점. 가짜 자료 고정 메모 시각이 늘 지금. 식비 물음 답에 엉뚱한 「할 일 넣음」 영수증.
- 손가락 끌기 물리는 헤드리스로 확인하지 못했다 — 실기기에서 본다.

## opencode 삭제(2026-12-10 사용자 — decisions O-21)
- 위에 남은 opencode 항목(U09·U10·U40·U41·J2-3·J4-3 등)은 지난 기록이다. 코드·화면·API·설정·시험에서 opencode 를 모두 지웠다.
- DB 표 `cc_opencode` · 지우지 않고 코드에서 안 씀 · 운영 데이터가 있고 표를 지우면 되돌리기 어렵다(마이그레이션 v21 도 그대로).
- 남은 opencode 권한 카드(`cc.opencode_permission`) · 따로 지우지 않음 · core 시작 때 cc 카드 정리(recover)에서 더는 빼지 않으므로 기다리는 것이 있으면 「withdrawn」으로 닫힌다.
- 웹 세션 화면에서 opencode 를 끌어내리며 입력창은 늘 Claude Code 길(첨부·슬래시 목록 있음), 「중단」·모델·모드·effort·업데이트 시트의 opencode 막음은 없앴다.

## 세션 바꾸기(2026-12-10 — decisions O-22)
- 찾기 범위 · 숨긴 세션도 찾는다(최근 목록에는 안 보임) · 사용자가 「찾기는 전체에서」라 했고 운영 2,224개 중 2,062개가 숨긴 것이라 빼면 찾을 것이 거의 없다.
- 세션 화면의 ⌘K · 세션 바꾸기가 먼저 받고 「무엇이든 찾기」는 안 열린다 · 세션 화면에서 가장 자주 하는 일이 세션 옮기기. 찾기는 상태 점으로.
- 목차 단 「최근 세션」 줄 · 넣지 않음 · 900px 높이에서 다섯 자리 + 프로젝트 9줄로 이미 찬다. 머리 이름 누르기·⌘K 로 한 번에 간다.
- 찾기 속도 · 운영 DB 사본에서 맞는 것이 없는 글자는 0.25~0.29초(전체 행 LIKE, 3번) · 250ms 쉬고 묻는다. 느려지면 이름·폴더 칸을 따로 두는 마이그레이션을 검토.

## O-23 터미널 ttyd 식 — 남은 것 (2026-12-10)
- 옛 셸 길(SSE `…/stream`, POST `…/input`·`…/resize`)과 웹 api.ts 의 shellStreamUrl·shellInput·shellResize 는 옛 PWA 판을 위해 남겼다. 한두 주 뒤 지운다.
- 실제 iPhone Safari 에서 「글 고르기」 판 손잡이·복사, Cloudflare 를 거친 실제 지연은 사용자 기기에서만 확인할 수 있다.

## 파일 탭(2026-12-10 — decisions O-24)
- 좌우 배치 기준 · 560px(명세 860px) · OTTO 파일 탭은 옆 판(상한 860px) 안이라 860 이면 늘 위아래.
- 열쇠 보기 경로 · machine 리스너 `/v/<열쇠>/<경로>`(otto-api, Access 없음 — 열쇠만이 자격) · 새 포트·Cloudflare 변경 없이 HTML 상대 주소를 풀고, sandbox 칸의 하위 요청이 Access 쿠키에 기대지 않는 길.
- 열쇠 받은 곳 묶기 · 세션만(사용자·IP 는 맞춰 보지 않음) · machine 은 Access 가 없고 폰 IP 는 자주 바뀐다(decisions O-24).
- 열쇠 수명 · 쉼 15분·끝 8시간·세션당 8개·전체 2000개, 메모리에만(core 를 다시 띄우면 다시 받음) · 명세 값을 따름.
- 비밀 이름 파일(.env 등) · 보기는 되고 감사 로그 `files.secret.read` 를 남김, 열쇠 보기·경로 링크는 막음 · 명세 그대로.
- 옛 relay 띠 · 「relay 를 업데이트해야 합니다」 글만, 장비 화면으로 가는 링크 없음 · OTTO 에 장비 업데이트 화면이 아직 없다.
- 확인 못 한 것 · 실제 iPhone Safari 의 편집 막음·새 창, 20MB 근처 큰 파일 내려받기.
- 지운 옛 기능(필요하면 다시 정함) · 문서 묶음·색인, CURRENT 요약 인용(프로젝트 방은 그대로), 마크다운 편집, worklog·NOTES 전용 보기, 폰 docLead.

## 마이크 출처 하나로(2026-12-10 — decisions O-25)
- 자동 기본값 · 소리를 보내는(30초 안, 마이크 꺼짐 아님) 마이크 가운데 가장 나중에 켠 것, 2분 안에 다시 붙은 기기는 차례 유지 · 「최근 연결된 것」을 따르되 안경의 잦은 재연결이 듣던 폰을 빼앗지 않게.
- 고른 마이크가 꺼져 있으면 · 아무것도 듣지 않는다(자동으로 넘어가지 않음) · 「하나를 고르면 그것만」. 화면 안내 한 줄과 「자동으로」 낱말로 풀게 함.
- 「듣기」 단추 · 이 브라우저 마이크를 켜고 고른다(고른 상태면 바꿈) · 웹에서 다른 기기의 마이크를 켜는 규약은 없다.
- 연결 요청 알림 · 기기마다 30분에 한 번, 「허용」은 그 기기의 지금 요청(번호를 맞춰 보지 않음) · 바깥 도구가 몇 분마다 다시 요청하며 번호가 바뀐다. 번호는 알림 글에 보인다.
- 브라우저 이름 · UA 로 「iPhone · Safari」, 처음 이름만 적고 사용자가 바꾼 이름이 이긴다.
- 옛 web-phone-mic 줄 · 그대로 둔다(꺼짐으로 보임 — 「끊기」로 지울 수 있음). 새 브라우저는 web-<임의> 로 따로 생긴다.
- 안 한 것 · 고른 마이크가 안경이 아닐 때 안경 HUD 에 자막·힌트 띄우기(지금은 기기마다), 대기 중 안경에 마이크 끄기 요청(안경 앱 규약 필요), 고르지 않은 마이크의 소리 비율·끊김 통계(버리는 소리는 세지 않음).
- 확인 못 한 것 · 실제 안경·iPhone 에서 고르기 전환, 푸시 「허용」 단추(iOS 홈 화면 앱).

## 계획 인터뷰 다시 만들기(2026-12-10 — decisions O-26)
- 칸 순서 · 영역 → 영역마다 모습 → 방향 → (gate) → 올해 목표 → 세는 법 → 장애물 · 조사 권고 8(1부·2부). 모델이 차례를 바꾸지 못한다.
- 되묻기 상한 2 · 질문/메타 상한 3 · 장애물은 앞 목표 3개 · 목표 「더?」는 다섯에서 멈춤 · 조사 「추정」값을 그대로 씀. 실제 쓰임을 보고 고친다.
- 글 가드는 짧은 말(문장 부호 뺀 25자, 메타는 45자 또는 물음표로 끝)에만 · 긴 답 속 「딱히」로 진짜 답을 버리지 않게.
- 방향 「지향」 검사 · 낱말 둘 이상 + 영역 이름 나열 아님 · 거친 휴리스틱(모델 문장도 거침). 더 엄격히 하려면 모델 판정이 필요.
- 모델 · heavy(opus) effort low, 45초 · 평가 스크립트 실측 턴당 4.8~11.5초(아래 NOTES). 느리면 effort 나 등급을 바꾼다.
- 첫 질문·2부 첫 질문은 대본 · 시작이 빨라야 해서. 대신 「지난번엔 …」은 대본에도 넣음.
- 빼기한 방향·모습 · 저장된 값을 지킴(이번에 정하지 않음으로 읽음). 지우려면 계획 탭 인생 고치기.
- 안 한 것 · 장애물 if-then 을 계획 탭·돌아보기에 보이기(지금은 kv 에만), 장면 되묻기 뒤 정리 문장을 사용자에게 「이렇게 적을까요?」로 확인하는 단계, 운영 배포(사용자 검토 뒤).
- 확인 못 한 것 · 실제 폰에서 시트·받아쓰기, 모델 답이 규칙을 얼마나 자주 어기는지(로그 「말 규칙 어김」 세기).
- (O-26 보강) 모델 없는 길은 글 답마다 「이렇게 적어 둘까요?」 한 번이 더 든다 · 사고를 막는 값으로 받아들임. 모델이 있는 평소 길에는 없다.
- (O-26 보강) 지향 표지·「~하게 산다」·미루기 낱말 목록은 거친 휴리스틱 · 진짜 답을 버리는 일이 보이면 목록을 줄인다.
- (O-26 보강) 세는 법을 글로 고치려 하면 모델 없이는 못 읽어 「확정 화면에서 고칠 수 있어요」로 돌려보낸다.

## 계획 인터뷰 O-28(2026-12-11 — decisions O-28)
- 자신감 척도(C9 의 「할 수 있다는 마음 몇 점」) · 넣지 않음(검토에서 「싸면」이라 했으나 턴 하나 늘어 이번에도 뺌) · 목표 후보가 이미 작게·보통·크게라 턴을 늘리지 않으려고. 확정 뒤 돌아보기에서 묻는 쪽이 낫다(추천).
- 데이터 쓰기 허락 · 묻지 않고 요약을 쓰되 출처를 보이고 「제가 본 게 맞나요?」로 고칠 길을 둠, 일기는 편수만 · EPE 를 가볍게 따른 값. 일기 내용을 쓰려면 묻는 차례가 필요.
- ~~세는 법 규칙 빈틈~~ → 고침(2026-12-11 검토 뒤): 체중은 몸 기록 마지막 값(agg last), 부수입은 수입 − 월급, 석 달마다·분기마다 ×4, 「10km 한 번 끝까지」는 거리 이상 횟수, 「5kg 빼기」처럼 기준이 필요한 말은 check.
- 세는 법 「고치기」 · 인터뷰 세는 법 화면에서는 「확정 화면에서 고치기」로 미룸(확정 화면에서 목표마다 고침) · 화면 안에서 바로 고치는 판은 따로.
- 연말 결과(WOOP Outcome) 답 · 저장하지 않고 장애물 질문 재료로만 · 돌아보기에 쓰려면 칸이 필요.
- 테니스 · 운동 기록(kind other, title 테니스)이라 취미 사실 줄로도 쓴다 · 운동 종류가 따로 생기면 바꾼다.
- model 비율 분모 · 앱 화면(fixed — recap·gate·세는 법 첫 말·영역 고르기)을 뺀 질문으로 셈 · 그 화면은 일부러 모델을 쓰지 않는다(빠르게·보기 고정). 모든 질문 분모 값도 같이 적는다.
- 대본 길 모습 초안 · 마지막 「내년 이맘때」 답을 문장 끝으로 고쳐 씀(「…있으면」→「…있는 모습」, asSentence) · 모든 어미를 덮지는 못한다.
- 플레이북 파일 · docs/ref/plan-interview-playbook.md·research-2.md 는 다른 작업이 만든 파일이고 사용자 이름이 들어 있어 커밋하지 않았다 · 이름을 지우고 커밋할지 사용자가 정한다.
- 확인 못 한 것 · 실제 사용자와의 인터뷰, 폰에서 초안 「고쳐 쓰기」 받아쓰기, 페르소나 평가 여러 번 돌린 흩어짐(한 번씩만 돌림).
## 매일 질문 O-29(2026-12-11 — decisions O-29)
- 위기 안내 문구 · 네 줄(멈춤 · 109·1577-0199 「24시간 전화를 받아요」 · 「지금 위급하면 119」 · 「질문 말고, OTTO 에게 그냥 말해도 돼요」 — rules.ts CRISIS_MESSAGE) · 사용자가 다시 본다. 과장 말(「죽고 싶을 만큼 배고파·졸려 …」)은 정해 둔 낱말 목록(HYPERBOLE_RE)만 뺀다 — 목록 밖 과장은 여전히 걸리고, 그때는 「그런 뜻이 아니었어요」로 되돌린다. 「OTTO 에게 그냥 말해도 돼요」는 대화 줄로 이어 주는 단추가 아직 없다(글만).
- 알림 묶기(정함, 2026-12-11) · 질문은 브리핑·저녁 정리 푸시 맨 앞에 실린다 · 그래서 질문 시각이 07:30·21:30(주말 아침 09:00)으로 당겨졌다(사용자가 처음 말한 8시·9시쯤). 다르게 하려면 설정 › 리듬에서 브리핑·정리 시각을 바꾼다. /api/daily/settings 로 시각을 따로 바꾸는 것은 막았다.
- 보기 · 글 질문에도 보기를 둔다(그날 기록·목표 종류에 맞춤 + 기본 보기) · 보기가 답을 이끌 수 있다(거리두기 질문은 보기를 뺐다 — decisions O-29). 직접 쓰기 칸은 늘 있다. 목표 종류별 작은 걸음 보기(select.ts TINY)는 지어낸 일반 예라 사람에 안 맞을 수 있다.
- E-26(오래된 할 일) 보기 · 「내일 한다·날짜를 옮긴다·지울까 한다」를 골라도 할 일을 바꾸지 않는다(답으로만 적음) · 할 일을 바로 고치려면 승인 길이 필요. 반영에 「할 일은 그대로 두고, 답으로만 적어 둘게요.」라고 말한다(4차).
- 답 고치기 · 고쳐도 follow-up 은 다시 묻지 않고 반영은 지운다 · 이미 손댄 초안은 다시 만들지 않는다(사용자 글을 덮지 않게) — 초안 화면에서 「다시 만들기」.
- 알게 된 것 쉼 · 정한 key 는 8주 쉰다(INSIGHT_REST_DAYS 56) · 「값이 바뀌면」은 key 에 값이 들어 있어서(energy-low-월, mood-workout-홀가분) 생긴다 — 같은 값이 계속이면 8주 뒤 다시 묻는다.
- 하루 한 기록 · topics 는 빈칸이 짚는 기록만 센다 — 보기에만 들어간 기록(예: E-16 보기 「테니스」)은 세지 않는다.
- 답 없는 날 · 그날 답이 하나도 없으면 초안을 만들지 않는다 · 기록·들은 대화만으로 쓰면 사용자 말이 없는 글이 되어 research §5 「사용자 말 그대로」에 어긋난다고 봄.
- E-35 · 「안경 대화를 일기에 넣을까요」 질문은 은행에서 뺌 · 사용자가 미리 허락했다. 질문에는 들은 대화를 꺼내지 않는다.
- 인용 막는 말 · 남의 건강·돈·연애·가족 문제·다툼 낱말 목록(diary.ts QUOTE_BLOCK_RE)으로 거른다 · 낱말에 없는 민감한 말은 지나간다(평가 1회째 토요일 아이들 다툼 말 「형이 먼저 그랬단 말이야」가 인용됨 → 「먼저 그랬·그만해·혼나 …」를 더함). 사용자는 편집 화면에서 인용 문장을 뺄 수 있다.
- 쉬는 기간 · research 기본값(감사 3일·진전 2일)보다 길게 모두 7일 이상 · 은행 39개라 저녁이 2개로 줄어드는 날이 생긴다(같은 사실이 2주 되풀이되는 가짜 자료에서 7일째부터 범주 상한에 걸림). 은행을 늘리면 풀린다.
- 기분 보기 · E-13 「들뜸」 대신 「그저 그럼」(평가 판정이 중립 보기가 없다고 짚음) · 여섯 개 상한.
- 확인 못 한 것 · 실제 푸시가 폰에 뜨는 것(시험은 가짜 푸시), 받아쓰기로 답하기, 실제 사람의 한 주. 평가는 고칠 때마다 두 번씩 돌렸다(마지막 4.33·4.20 — 목표 4.2 에 겨우 걸치는 회차가 있다). M-9 묶음은 마지막 평가 뒤에 더해 평가하지 않았다. 거리두기 보기를 뺀 뒤로는 평가를 다시 돌리지 않았다.

## 심부름 O-31(2026-12-11 — decisions O-31)
- 자리 순서 · 기록과 작업실 사이(맡기는 자리 둘을 나란히, 앞 세 자리는 그대로) · 끝(여섯째)이나 오늘 다음도 될 수 있다. 바꾸려면 nav.ts TABS 차례만.
- 확인 필요 판정 · 답 글의 물음 꼴(마지막 두 줄)·맺음 인사 목록 · Aside 가 물음 없이 기다리거나, 물음표 없는 요청(「골라 주세요」 밖 꼴)은 못 잡는다. Aside 가 「입력을 기다림」 상태를 CLI 로 내 주면 그것으로 바꾼다.
- 7일 넘은 확인 필요는 끝남 묶음으로 · 이어받은 옛 실패가 배지를 늘 채우지 않게 · 7일은 근거 없는 추천값.
- #프로젝트 없이 보내면 「그 밖」 · 옛 「새로 맡기기」의 OTTO 권함(보낼 때 프로젝트를 묻기)은 「자세히」(#/errands/new)에만 남김 · 심부름은 대개 생활 일이라 한 번 더 묻지 않음.
- 보낸 뒤 · 목록에 머문다(Pickle 식 — 일은 뒤에서 돌고 줄이 「하는 중」으로 뜸) · 옛 새로 맡기기는 대화로 바로 갔다.
- 알림 · 끝남도 알린다(조용 시간 따름) · 너무 많으면 끝남은 끄는 설정이 필요할 수 있다.
- 마스터가 맡긴 심부름 · 알리지 않음(마스터가 모음) · 마스터 대화 자체가 끝날 때 알림은 없다(전과 같음).
- 확인 못 한 것 · 실제 Aside 로 보내기·물음·결제 물음(시험은 가짜 CLI), 실제 폰 푸시, 실제 폰(360 이하 기기)의 자리 줄, 받아쓰기.

## 새 버전 쪽지 · 알림함 · 세션 머리 O-32 (2026-12-11)
- 쪽지 닫기 · 이번 실행 동안만(앱을 다시 열면 또) · 하루 숨김 같은 더 긴 숨김은 두지 않았다.
- 쪽지 자리 · 폰은 데스크 위, 세션 화면은 머리 아래 88px(넓은 화면 68px) · 머리 높이를 바꾸면 shell.css 숫자도 고칠 것.
- 알림함 안 본 수 · 한 번도 안 열었으면 하루 전부터 · 근거 없는 추천값.
- 알림함 한 쪽 30줄 · 근거 없는 추천값.
- 폰 상태 점 · 안 본 알림이 있으면 인주 · 푸시가 잦으면 늘 인주일 수 있다(실제로 보고 거슬리면 시트 줄 숫자만 남긴다).
- 확인 못 한 것 · 실기기(iPhone PWA) 쪽지 자리·safe-area, 운영 DB 알림 수로 첫 쪽 속도.

## 앱 아이콘 「여는 따옴」 O-35 (2026-12-11 — decisions O-35)
- 앱 안 워드마크 「● OTTO」→ 잠금 조합 ❛TT❛: 정함(O-36 — 22px 인라인 SVG, 인주 점 뺌). 남은 것: 실기기(넓은 화면 아이패드·작은 노트북)에서 가는 획이 보이는지.
- PNG 파비콘(16·32)은 밝은 색 하나라 어두운 탭 줄에서 먹 따옴이 안 보인다. SVG 파비콘을 읽는 브라우저는 SVG 를 쓰므로 그대로 둠(추천값).
- iOS 홈 화면 아이콘: 이미 추가한 PWA 는 아이콘이 바로 바뀌지 않을 수 있다(가설 — iOS 는 추가할 때 apple-touch-icon 을 저장). 실기기에서 안 바뀌면 홈 화면에서 지우고 다시 추가.

## 음성 조작 모드 O-37 (2026-12-11 — decisions O-37)
- (정함, 추천값) 켜는 단추 · OTTO 줄 왼쪽 OTTO 점. 세션 화면(OTTO 줄이 없음)은 세션 줄 왼쪽 네모 ■(V4).
- (정함, 추천값) 조용하면 끄기 · 3분. 짧으면 생각하는 사이 꺼지고, 길면 Soniox 요금이 는다.
- (정함) 받아쓰기는 한 번에 하나 · 입력칸 마이크를 누르면 음성 조작이 꺼진다. 「세션에 ~라고 쳐 줘」(V4)가 그 몫을 맡는다.
- (닫음, V2) 규칙 조작 · 탭 이동·스크롤·뒤로·누르기·끄기(decisions O-37 V2).
- (정함, 추천값) 화면 밖 단추 · 누르지 않는다. 아래에 있는 것은 「아래로」 뒤에 말한다.
- (정함, 추천값) 위험 단추 낱말 · 승인·허락·허용·보내·전송·발송·지우·삭제·버리·폐기·결제·구매·주문·송금·이체·로그아웃·초기화·해지·해제·거절·중지·중단·멈추·종료·끝내·덮어쓰·되돌리·잊기·휴지통·대체·강제·제출(+영어 approve·allow·send·delete·remove·pay·reject·submit). V4 부터 「누를까요?」에 「응」이면 누른다. 「허락」(세션 권한 카드의 주 단추)은 V4 에서야 넣었다 — V3 운영판에서는 말 한 마디로 눌린다.
- (정함) 「뒤로」 · 지면 「← 자리」 줄이 없으면 브라우저 뒤로(자리 첫 화면에서는 앞서 본 자리로 간다).
- (닫음, V3) 모델 풀기·번호(decisions O-37 V3).
- (정함, 추천값) 모델 · light 등급(기본 haiku), effort low, 열어 둔 세션(4번마다 새로), 4초 넘으면 모름. 측정 12/12·중앙값 1.2초·최대 2.1초(V3 askOnce 는 2.8초).
- (정함, 추천값) 번호 최대 60 · 모델 후보 최대 5.
- (정함) 할 일 「끝냄」 단추는 위험이 아니다(되돌릴 수 있음) — 「영양제 먹었어」를 모델이 끝냄 단추로 풀면 그대로 누른다.
- (닫음, V4) 위험 단추 말 확인·세션 치기·「오토야」 넘기기·빠른 모델(decisions O-37 V4).
- (정함, 추천값) 확인 기다림 10초 · 번호는 20초 뒤 저절로 지움(다른 세션 판 12초보다 길게 — 57개를 훑을 시간). 번호가 떠 있거나 확인을 기다릴 때 「그만」은 그것만 거둔다(한 번 더 말하면 끈다).
- (정함, 추천값) 「오토야」로 부른 말만 OTTO 에게 넘긴다. 부르지 않은 말은 모델이 모르면 「못 알아들었어요」로 끝 — 곁에서 하는 말·TV 소리가 OTTO 명령으로 가지 않게.
- (정함, 추천값) 「…라고 쳐 줘」는 입력칸에 잇기만 하고 보내지 않는다. 「보내」·「전송」이 보낸다(그 낱말이 확인이라 따로 묻지 않음).
- (정함) 비밀 가림 · core 가 모델에 보내기 전에 열쇠·토큰 꼴·카드·휴대폰 번호·9자리 넘는 숫자를 「[가림]」으로. 위험 단추 이름표는 모델에 보낸다 — 모델이 골라도 「응」 없이는 안 누르므로(다른 세션 판은 뺐다).
- (안 옮김) 다른 세션 판의 되묻기(ask)·9개 넘으면 길게 말하기 — 후보 배열 + 번호가 같은 몫을 한다. 위험 낱말 @otto/shared 한 곳 — core 는 위험 판정을 하지 않아 웹 한 곳으로 둔다.
- (남음) 세션 화면에서 「오토야 …」를 넘기면 OTTO 답 영수증은 데스크 위에 뜨는데 세션 화면엔 데스크가 없어 안 보인다(대화가 열리는 답만 보임). 쪽지에는 「OTTO 에게 보냄」까지.
- (남음) 세션 화면 쪽지 자리 · 입력칸 위 116px. 입력칸이 여러 줄로 자라면 겹칠 수 있다.
- (남음) 실기기(iPhone PWA·맥 브라우저)와 실제 Soniox 로 확인 전.

## O-44 「시간 따라」 빛 (2026-12-12)
- (정함, 추천값) 위치는 서울 고정 — 위치 권한을 묻지 않는다. 다른 곳에 있으면 해 시각이 어긋난다.
- (정함, 추천값) 빛의 색: 저녁 호박색 종이 · 붉은 갈색 먹지, 새벽 푸른 잿빛 종이 · 남색 먹지. 넘어감 1.2s(줄인 움직임이면 없음).
- (정함) 넘어가는 그 분에는 밝은 종이 ↔ 먹지가 한 번에 바뀐다(1.2s 교차) — 대비 AA 를 모든 단계에서 지키려고 가운데 회색을 지나지 않는다.
- (남음) 실기기(iPhone PWA 상태 막대·맥 브라우저)에서 theme-color 가 분마다 바뀌는지 확인 전. 터미널 탭 xterm 색 바뀜은 시험(termTheme)으로만 봤다.

## O-45 심부름 프로필별 · 루틴 · 이름 · 고정 (2026-12-14)
- (정함, 추천값) 「모두」는 저장하지 않는다 · 고정 장이 확인 필요보다 위 · 루틴 장은 하는 중 아래 끝남 위.
- (고침 2026-12-14) 맥에서 직접 한 대화의 말이 비게 들어오던 것 — state.db 의 session_turns 로 읽는다. 자세히 NOTES.md 「Aside 대화 기록 되살리기」.
- (남음) 루틴 켜고 끄기 — Aside CLI 에 명령이 생기면.

## O-50 세션 스크래치 파일 보기 (2026-12-14)
- (정함, 추천값) 스크래치 폴더 목록·찾기는 열지 않는다 — 답 글·도구 줄에 적힌 파일 하나만 연다.
- (정함, 추천값) 스크래치 HTML·SVG 는 원문 글로만(스크립트 칸·바로 보기 없음), 소리·영상은 내려받기만.
- (정함, 추천값) 감사 files.scratch.read 는 같은 세션·경로·길에 10분 한 줄.
- (정함, 추천값) 답 글 스크래치 그림을 누르면 레포 그림처럼 새 탭 원본. 경로 링크는 앱 안 파일 탭(트리 없는 한 파일 보기).
- (남음) 실기기(iPhone PWA)에서 스크래치 그림·마크다운이 열리는지 확인 전 — 운영 배포(core·relay·웹) 뒤.

## O-51 ① 두뇌 제공자 층 (2026-12-14)
- (정함, 추천값) 역할은 chat·light 둘. light 가 도구 없는 모든 한 번 묻기(heavy 등급 일 — 인터뷰어·일기 초안 포함)를 맡는다. 다른 제공자에서 일마다 모델을 나누고 싶으면 역할 heavy 를 더한다.
- (정함, 추천값) claude-sdk 는 감싸지 않고 「null 이면 원래 길」. 운영 호출 바이트를 지키는 쪽을 골랐다.
- (정함, 추천값) OpenAI 호환 대화는 스트리밍 없이 모델 한 번 답마다 통째로 보낸다(도구 고리가 단순해서). 글자 스트리밍은 필요해지면 SSE 로.
- (정함, 추천값) 번역·음성 조작은 다른 제공자에서 문장마다 한 번 묻기(앞 문장 문맥 없음).
- (정함, 추천값) 영상 「화면 보기」 글(askWithFrames — 프레임 그림을 Read 도구로 읽음)은 claude-sdk 로만. 다른 제공자는 그림 넣기(image_url)로 옮길 수 있지만 프레임 수·크기 상한을 정해야 해서 미룸.
- (정함, 추천값) 안경 힌트 「찾아봄」은 다른 제공자에서 웹 도구 없이 — 웹 출처 힌트는 claude-sdk 일 때만 나온다.
- (정함, 추천값) cli 대화의 도구는 OTTO MCP(/mcp, 읽기 도구 — 자막·대화·할 일·기록 읽기)만. 비서 레지스트리 도구(쓰기 포함)를 MCP 로 여는 것은 하지 않았다 — 승인 카드 길을 바깥 프로세스에 여는 일이라 따로 정한다.
- (정함, 추천값) OpenAI 호환 「직접 주소」는 https:// 이거나 이 맥 http://127.0.0.1·localhost 만(로컬 모델 서버용).
- (빠짐) codex·gemini CLI 프리셋 — 이 맥에 설치되어 있지 않아 --help 로 깃발을 확인하지 못했다. 설치한 뒤 `codex exec --help`·`gemini --help` 로 JSON 출력·모델·MCP 깃발을 확인해 presets.ts 에 더한다. 그 전에는 「직접 명령」으로 쓸 수 있다.
- (가설) opencode `run --format default` 의 표준출력이 답 글만인지 실측 안 함(모델 호출이 들어서). 꾸밈 글이 섞이면 `--format json` 이벤트를 읽게 바꾼다. opencode 는 메시지를 명령 인자로만 받는다(--help 에 표준입력 없음) — 묻는 글이 ps 에 보인다.
- (가설) xAI·OpenAI·OpenRouter 의 response_format json_schema · tools 는 각 회사 문서 기준이고 실제 호출로 확인하지 않았다(열쇠 없음). 프리셋의 모델 예시(grok-4·gpt-5·x-ai/grok-4)도 확인 안 한 예시다.
- (끝남, ②-1 — hasBrain) 열쇠가 claude 토큰뿐인 지금 가정: 작업 기억·쉴 때 정리·대화 정리 등 여러 곳이 `cfg.claudeOauthToken ? 묻기 : null` 로 켜지므로, Claude 토큰 없이 다른 제공자만 쓰는 설치에서는 그 일들이 꺼진다. ②(앱 안 설정·첫 실행 마법사)에서 「쓸 수 있는 두뇌가 있나」로 바꾼다.
- (②-1 에서 마법사·열쇠 넣기는 끝남, 「연결 시험」 단추는 남음) 첫 실행 마법사·열쇠 넣기 안내·「연결 시험」 단추 — 지금은 「나와 OTTO › 두뇌」 줄의 최소 화면만.
- (남음) 실제 xAI 열쇠로 한 번 묻기·대화·JSON 을 확인(사용자가 열쇠를 넣은 뒤).

## O-51 ②-1 앱 안 설정·첫 실행 마법사·자체 로그인 (2026-12-14)
- (정함, 추천값) 로그인 길 고르기: OTTO_AUTH → off → enforce 적음·CF_ACCESS_TEAM_DOMAIN 있음 → access → 그 밖 builtin. 운영은 고칠 것 없음.
- (정함, 추천값) 세션 30일·하루마다 새 값·옛 값 2분, 절대 상한 없음(쓰는 동안 이어짐). 절대 상한이 필요하면 created_at 사슬을 두고 90일.
- (정함, 추천값) 틀림 막기는 메모리(재시작하면 비움). 여러 core·오래 이어지는 공격을 막으려면 표로.
- (정함, 추천값) 첫 주인 만들기: localhost 는 코드 없이, 바깥 주소는 data/setup-code.txt 코드.
- (정함, 추천값) 비밀번호 10자 이상, 다른 규칙(대소문자·특수문자) 없음.
- (정함, 추천값) 두뇌를 처음 고르거나 열쇠를 넣은 뒤에는 core 다시 켜기 — 켤 때 한 번 읽는 기능 13곳을 부를 때마다 읽게 바꾸면 없앨 수 있다(각 서비스의 ask null 검사를 함수로).
- (남음) 시간대 — 아직 서울을 직접 쓰는 곳: 시험 아닌 파일 core 57·web 32·g2 1·connectors 1(grep `Asia/Seoul|+09:00|9 * 3600_000` — 주석 포함). 큰 것: g2/service.ts·hud.ts(안경 시각), web today/todo-model.ts·usage.ts·ui/daylight.ts(「시간 따라」 해 고도는 서울 위경도), cc 사용량 초기화 시각(agent/ask.ts limitResetAt — Claude CLI 가 쓰는 맥 시간대). 웹은 주인 시간대를 아직 setOwnerTimeZone 하지 않는다(브라우저 시간대·Asia/Seoul 고정이 섞임). ②-2 와 함께 옮긴다.
- (남음) OTTO_PUBLIC_WEB_URL 기본값이 운영 주소(otto.akadia.app) — 새 설치는 꼭 적어야 패스키·Google 리디렉션·CSRF 출처가 맞는다. ③ Docker 에서 필수 값으로.
- (남음) 비밀 저장소 기본이 macOS Keychain — 리눅스 서버는 ③(서버 암호 파일).
- (남음) relay 는 OTTO 서버와 같은 맥만(127.0.0.1 relay 리스너). 다른 기계의 relay 는 ③·④.
- (남음) GooglePanel 글 「맥북 키체인에만 저장돼요」 — 다른 서버에서는 맞지 않는다. ②-2 글 손질 때.
- (남음) Google 동의 뒤 돌아오는 곳이 #/settings/connect — 마법사 안에서 Google 을 이으면 설정 화면으로 돌아온다(마법사는 「나·처음 설정」에서 다시 연다).
- (가설) 패스키는 시험에서 옵션·거절 길만 봤다(실제 기기 서명은 headless 에서 못 만듦). 실기기 iPhone·Mac 에서 만들기·들어오기 확인 필요.

## O-51 ②-2a 영어판 바탕·시간대 (2026-12-14)
- (정함, 추천값) 글 묶음은 바깥 라이브러리 없이 자리마다 언어마다 한 파일 · 지시문은 한국어 그대로 + 답 언어 한 단락 · 첫 방문은 주인 설정을 기다리고 2.5초 뒤 브라우저 언어 · 해 자리는 시간대 대표 도시(주인 위치는 묻지 않음). 까닭은 decisions O-51 ②-2a.
- (정함, 추천값) en 낱말: Today·Plan·Records·Errands·Workshop·Heard·Me & OTTO·Brain·Library·Inbox·Tools·Voice. 바꾸려면 en/shell.ts 한 곳.
- (남음) 다음 물결 일 목록 — `pnpm i18n:hangul --md` 실제 출력(2026-12-14, 주석·정규식·시험·i18n-ignore 표지 뺌. 「화면 글 줄」 = 화면이나 API 로 나갈 수 있는 한글 줄, 「로그 줄」 = log·console·throw 안 개발자 글):

| 자리 | 앱 | 파일 | 화면 글 줄 | 로그 줄 | 무엇 |
|---|---|---|---|---|---|
| setup | web | 0 | 0 | 0 | 첫 실행 마법사·로그인·「나·처음 설정」 줄 |
| shell | web | 3 | 80 | 0 | 앱 틀 — 자리 줄·목차 단·여백 단·데스크·상태 점·뒤로 줄·단축키·⌘K·새 버전 쪽지 |
| common | web | 10 | 150 | 0 | 여러 화면이 함께 쓰는 낱말(닫기·다시·불러오는 중…)과 디자인 부품·api 오류 글 |
| today | web | 15 | 231 | 0 | 오늘 — 하루 줄·할 일·매일 질문·후보·리듬 |
| plan | web | 6 | 258 | 0 | 계획 — 목표·인터뷰·돌아보기·비움 |
| records | web | 47 | 605 | 0 | 기록 — 기록장·앱 화면(가계부·일기·캘린더…)·렌즈·보관함 |
| errands | web | 4 | 135 | 0 | 심부름(Aside) |
| workshop | web | 15 | 292 | 0 | 작업실 — 방·세션 목록·승인함·자료실·사용량 |
| session | web | 57 | 874 | 0 | 세션 화면 — 대화·작성기·파일·터미널·메모·모델 시트 |
| heard | web | 14 | 334 | 0 | 들은 것 — 대화·힌트·소리·목소리·기기 |
| otto | web | 11 | 193 | 0 | OTTO 대화 — 여백 단·대화 시트·찾기·영수증 |
| me | web | 12 | 332 | 0 | 나와 OTTO — 설정·두뇌·연결·계정·기억·알림함 |
| tools | web | 4 | 94 | 0 | 도구 — 유튜브 → 글 |
| voice | web | 7 | 71 | 0 | 말로 조작·받아쓰기 단추·폰 마이크 |
| webMisc | web | 0 | 0 | 0 | 위 어디에도 안 든 웹 파일(나오면 알맞은 자리로 옮긴다) |
| coreApi | core | 70 | 326 | 56 | API 오류 글·설정·두뇌 상태 글·공개 쪽 |
| coreNotify | core | 31 | 669 | 30 | 푸시 알림·브리핑·정리·할 일 알림·매일 질문·승인 카드 글 |
| coreAgent | core | 24 | 491 | 24 | 비서 — 도구 결과 글·영수증·말 명령 답(지시문은 정책대로 한국어) |
| coreG2 | core | 32 | 475 | 88 | 안경 HUD 에 core 가 내는 글·힌트·들은 것 |
| coreWork | core | 64 | 1697 | 48 | 작업실·계획·기록·영상·Google 쪽 core 글 |
| coreMisc | core | 1 | 1 | 0 | 위 어디에도 안 든 core 파일 |
| g2Hud | g2 | 9 | 123 | 5 | 안경 앱 화면 글 |
| connectors | connectors | 15 | 413 | 1 | Google·Claude Code 연결 글(도구 결과·오류) |
| relay | relay | 24 | 208 | 83 | relay(세션 다리) 글 |
| 합 | | 475 | 8052 | 335 | |

- (남음) 위 표 읽는 법: 자리 하나 = 담당 하나(ko/<자리>.ts·en/<자리>.ts·areas.ts 의 그 경로). shell 남은 80줄은 route-line.ts(한국어 날짜·뜻 가르기 낱말 — 영어 가르기를 따로 짜야 함)·palette.ts(⌘K 찾기 낱말)·summaries.ts 끼니 낱말(기록장 값과 이어짐). coreWork 1697줄이 가장 크다(작업실·계획·기록·영상·Google). 로그 줄은 영어로 옮기지 않아도 된다(주인에게 안 보임) — 옮길지는 따로 정한다.
- (남음) 영어 화면에서 지금 섞여 보이는 곳(캡처로 확인): 여백 단 머리 「Today을 보며」·「지난 대화 · 새 대화」·「이렇게 물어보세요」(otto 자리), 목차 단 「Usage 확인 안 됨」(workshop 자리 usage.ts·accounts.ts), 「확인 필요 3」(errands), 오늘 화면 전체(today), 「나와 OTTO」 시트 오른쪽 값 일부(me·tools). 다음 물결에서 그 자리가 옮긴다.
- (남음) 시간대: 웹의 브라우저 Date 셈(getHours·toLocaleDateString 등 기기 시간대 — 약 20 파일), 한국어 날짜 글 「한국 날짜」, videos/* 는 맥 시간대, 「다음 날」을 +86_400_000 으로 셈하는 곳(일광 절약 날 틀림 — 몇 곳 남음), demo-relay 의 9*3600_000 은 시간대가 아님. 남은 grep(`Asia/Seoul|+09:00|9 * 3600_000`, 시험 아님): core 18 파일 23줄·web/src 7·9·public 1·2·g2 2·2·connectors 1·5 — 모두 기본값·예시·주석.
- (남음) 「맥북 키체인에만 저장돼요」(me.clientSay) — 다른 서버에서는 맞지 않는다. 한국어 글은 바이트 그대로 두라는 ②-2a 제약 때문에 그대로 뒀다(영어는 「this Mac's Keychain」). ③ Docker 때 함께 고친다.
- (남음) core 지시문 답 언어는 시험으로 붙는 것만 봤다(가짜 모델). 실제 영어 주인으로 Claude·Grok 답이 영어로 오는지는 운영 영어 설치 때 확인(가설: 끝 단락 하나로 충분).

## O-51 ②-2b 영어판 물결 — heard·otto·voice·tools (2026-12-14)
- (끝남) 화면 글 줄 heard 334→0 · otto 193→0 · voice 71→0 · tools 94→0(`pnpm i18n:hangul --area …`).
- (남음) 말로 조작의 말 명령 규칙(voice/parse.ts)은 한국어 말만 읽는다(i18n-ignore-file). 영어 주인의 말은 규칙에 안 걸려 core 모델 묻기(/api/voice/interpret)로만 간다 — 영어 규칙(go to·scroll down·press …)은 따로 짠다.
- (정함, 추천값) 위험 단추 낱말(voice/act.ts DANGER)에 영어 단추 글을 더했다(sign out·reset·revoke·disconnect·cancel·stop·discard·restore·replace …). 영어 화면에서 확인 없이 눌리지 않게. 한국어 낱말은 그대로.
- (정함, 추천값) 한 일 글의 조사는 ko 일 때만 붙인다(「기록」을 · 계획으로). en 은 “name”.
- (남음) 영어 화면에 남은 한국어(캡처로 확인, 다른 자리): 힌트 점수 「잘했다·보통·못했다」·「안경에 띄움」·「제한 없음」(hints.ts — today 자리), 영수증 머리 낱말·영상 작업 단계 글(core coreAgent·coreWork), 목차 단 「Usage 확인 안 됨」·「확인 필요 3」(workshop·errands), 여백 단 제안 문장(shell/margin-column.tsx).
- (남음) heard 목소리 이름 기본 낱말은 en 에서 「Me·Unknown」 — 영어로 고르면 서버에 영어 이름이 저장된다. g2-live.ts 시각은 아직 기기 시간대(②-2a 「웹 브라우저 Date 셈」).
- (정함) 듣기 설정 시트 칸 줄이 폰(420)에서 넘쳐 en 「Raw transcript」를 「Transcript」로 줄였다(CSS 손대지 않음).

## O-51 ②-2b 영어판 물결 — coreAgent·coreG2·g2Hud (2026-12-14)
- (끝남) 화면 글 줄 coreAgent 491→0 · coreG2 475→0 · g2Hud 123→0(`pnpm i18n:hangul --area …`). 안경 앱은 core settings 메시지의 language 를 따르고 localStorage otto.lang 에 둔다.
- (남음) mcp/server.ts 의 MCP 도구 설명·안내 글(바깥 AI 에 주는 영어 글) 안 「들은 것」·「회의록 쓰기」·「실시간 보기 → 기록」은 한국어 화면 이름 그대로(i18n-ignore). en 주인이면 영어 화면 이름(heard·otto 자리 en 글)으로 바꿔야 맞다 — 주인 언어에 따라 고르게 할지 정한다.
- (남음) 말 명령(command/parse.ts)은 한국어 말만 읽는다(i18n-ignore-file). 알림 글 틀은 영어지만 그 안의 때 이름(「내일」·「이번 주」)과 반복 글(todos/repeat.ts describeRepeat — coreNotify 자리)은 한국어로 온다. 영어 말 명령 규칙은 voice 의 영어 규칙과 함께 짠다.
- (남음) 말 명령 일정 읽기 답은 Google 도구 글(connectors 자리, 「12월 8일 (화)」 꼴)과 기록 일정 줄을 합친다. 기록 줄은 en 에서 「Tue 12/8」이지만 Google 줄은 connectors 자리가 옮길 때까지 한국어. command/service.ts 가 Google 글 머리(「Google 다시 연결 필요」·「(해당 기간에 일정 없음)」)와 날짜 꼴(googleBlockStart 정규식)을 읽으니, connectors 가 그 글을 바꾸면 여기 표지도 함께 바꿔야 한다.
- (남음) 미리 보기 답의 물음(coreAgent.q*)은 shell 제안 문장(shell.suggest*) en 글과 같은 값을 따로 둔다 — shell en 글을 바꾸면 함께 바꾼다.
- (남음) g2/translate.ts 는 들은 말을 늘 한국어로 번역한다. en 주인의 번역 목표 언어는 다음 일. relevance.ts 버림 까닭(「판단 실패」 등)은 기록에 한국어로 남는다(모델 판단 자료).
- (정함, 추천값) 글라스 「내일」은 en 「Tmrw」(폰 화면 일정 머리는 「Tomorrow」) · 연결 토막 「○ Linking」 — 글라스 칸 폭(pretext)을 ko 폭 +24px 안으로(i18n-g2Hud.test). core 쪽 힌트 머리글 「Quick answer」·「Reply ideas」는 ko 보다 조금 넓지만 576px 한 줄 안(가설 — 측정 함수가 core 에 없음).

## O-51 ②-2b 영어판 물결 — today·plan·me·common·shell (2026-12-14)
- (정함, 추천값) 화면 글 줄 today 231→0 · plan 258→0 · me 332→0 · common 150→0 · shell 80→0(`pnpm i18n:hangul --area`). 일부러 한국어로 둔 줄은 `// i18n-ignore`: route-line.ts 한국어 날짜·낱말 읽기(영어 날짜 가르기는 따로 짜야 함 — 영어 줄은 지금 날짜를 떼지 않고 제목 그대로), palette.ts ⌘K 숨은 찾기 낱말(두 말로 다 걸리게), summaries.ts 끼니 낱말(records book todaySlots 가 한국어로 견줌), plan 고유어 셈·조사, core 표지를 읽는 정규식. design/gallery.tsx 는 시험 모드 견본이라 파일 통째 i18n-ignore-file.
- (정함, 추천값) me.clientSay 영어는 「stored only in this server's secret store」(한국어 「맥북 키체인에만」은 바이트 그대로 — ③ 때 함께).
- (남음) 영어 화면에 남은 한국어(캡처 en 420·1280, otto·heard 물결이 합쳐지기 전 빌드): 여백 단 머리·제안 묶음 이름(otto 자리 — 그 물결에서 옮겨졌을 수 있음), 목차 단 「확인 필요 3」(errands), 「Usage 5시간 46% · 초기화」(workshop usage), memory.ts KIND·whoLabel(otto), HEALTH_STEPS(records), core 가 주는 글(브리핑·후보·편지 본문 — core 자리). 시드 데이터 본문은 한국어(가짜 데이터).
- (남음) plan-model.ts projectStatus 「최근 활동 M/D」 는 서울 +9시간 고정 — 시간대 일.

## O-51 ②-2b 영어판 물결 — coreWork (2026-12-14)
- (끝남) 화면 글 줄 coreWork 1697→0(로그 줄 48→46, `pnpm i18n:hangul --area coreWork`).
- (정함, 추천값) coreWork 글 묶음은 갈래 파일 다섯(ko·en/coreWork/{cc,planChat,planData,records,work}.ts)을 ko/coreWork.ts 가 펼쳐 담는다 — 1,700줄을 나눠 옮기려고. 열쇠 앞머리가 갈래 이름이라 겹치지 않는다.
- (정함, 추천값) coreWork: 조작 낱말 보기(「2부 시작」「오늘은 여기까지」·영역 이름·결정 카드 「추천대로」 등)는 en 에서 label 만 영어, 보내는 value 는 한국어 그대로 — core 의 판정 낱말이 안 바뀌게. 저장 값(지출 범주·결제 수단·영역 이름·「장애물 없음」·ASIDE_GONE·기기 이름·단위 낱말)은 한국어 그대로(i18n-ignore).
- (남음) coreWork 범위 밖이라 안 고침: modules/cc.ts:84 `askLight(DECIDE_LLM_SYSTEM…)` 이 withAnswerLanguage 로 안 감싸짐(coreApi) · modules/aside.ts 「맥서버에 Aside CLI 가 없습니다」(coreApi) · 웹 approvals.tsx DECIDE_REC_LABEL「추천대로」 비교(en 에서 추천 강조 빠짐) · 웹 cc-screen/usage.tsx UNTRACKED·AGENT_PROJECT 표시 이름 · 웹 계획 인터뷰 payloadFor 「잘 모르겠어요」「나중에」 한국어로 보냄 · shared trustLines(spots)·권한 정책 d.reason·relay 오류 글 한국어.
- (남음) 영상 글: writer 지시문은 한국어 필수 칸(「## 요약」)을 정하는데 videos/claude.ts 의 withAnswerLanguage 가 영어 답을 요구한다 — en 주인이면 모델이 「## Summary」로 써서 parsePost 검사가 실패할 수 있다(가설, 시험 안 함). 필수 칸을 언어마다 받게 하거나 칸 머리만 한국어로 두라고 지시해야 한다.
- (남음) 계획 인터뷰의 칸 검사·한 메시지 규칙(KO_NUM·「왜」 금지·추상 질문)은 한국어 중심 — 영어 답은 덜 엄격히 통과한다. 몇몇 가드 정규식(모르겠어요·건너뛰기·끝·네·없음)에만 영어 꼴을 더했다.
- (남음) 이미 저장된 글(대화 오류·캐시된 규칙 브리프·영상 작업 단계·보관 이름 일부)은 쓸 때의 언어로 남는다. en 이면 영상 기본 채널 폴더 이름이 「YouTube」.
- (남음) en 에서 기록 줄 갈라 넣기 모델에 영어 칸·보기 이름이 간다(값·열쇠는 같음 — 해 없음 가설). 지출 범주·결제 수단 제안은 en 에서도 한국어.

## O-51 ②-2b 영어판 물결 — records·errands (2026-12-14)
- (끝남) 화면 글 줄 records 605→0 · errands 135→0(`pnpm i18n:hangul --area …`).
- (정함, 추천값 · records·errands) 한국어 날짜 글(「12월 8일 화」·「2026년 12월」)은 코드에 두고 `// i18n-ignore`, 영어는 Intl en-US(records/book/dates.ts·writing/lens-kit.ts·model.ts fullDay). 조사 josa() 는 영어에서 빈 글, koCount() 는 숫자. 돈은 기록 값이 원이라 영어도 ₩·KRW 로 보인다(주인마다 통화를 고르는 일은 하지 않음).
- (남음, records) 직접 만드는 렌즈 초안(lenses/custom/draft.ts)의 문장 읽기는 한국어 전용(단위 「번·회·시간」, 칸 이름) — 영어 주인이 영어로 적으면 한국어 단위·칸 이름의 약한 초안이 나온다. 영어 읽기를 따로 짜야 한다.
- (남음, records) 데이터와 맞대는 한국어는 그대로: 묶음 열쇠 「날짜 없음」(custom/views·diary-model·travel-model — 보이는 글은 지금 언어), 읽은 것 메모의 쪽 꼴 「…/320쪽」(PAGES 정규식이 다시 읽음).
- (남음, errands) web `ASIDE_GONE`(tasks-view.tsx)은 core tasks/service.ts 오류 글과 맞대는 열쇠라 한국어 그대로 — core 쪽(coreWork)이 이 글을 영어로 바꾸면 웹 isGoneChat 도 함께 고쳐야 한다(지금은 `session not found` 대체 길만 남음).
- (남음) 기록·심부름 영어 화면에 남은 다른 자리 글(캡처 en 420·1280으로 확인): 「56분 전」(ago — workshop 자리 sessions.tsx), 몸 렌즈 요일 점 「월 화 수…」(design/marks.tsx — common), EmptyLine 「예시」(common), 「찾기」 aria(shell). 씨앗 데이터(기록 제목·카테고리)는 한국어 그대로가 맞다.
- (남음, session·workshop) 두 자리 화면 글 줄 0(session 874→0, workshop 292→0). 영어 화면에 아직 한국어로 남는 곳(다른 자리 것): 대화 말풍선 시각 「오후 10:55」(chat-parts.tsx bubbleTime — otto 자리). 모드·effort 시트 낱말은 shared cc-mode·cc-effort 의 표(areas.ts 에 자리가 없음)를 고치지 않고 session 글 묶음에 같은 한국어로 두고 웹에서 바꿔 낸다(modeName·effortHint_*) — shared 표를 쓰는 곳(tools/youtube)은 그대로.
- (남음, session·workshop) core 가 보내는 한국어 글을 웹이 가르는 곳은 한국어 정규식 그대로 뒀다(i18n-ignore): 승인 요약 앞머리 `Claude Code (권한|질문)`(approval-parts.ts — 못 맞추면 요약 전체를 보임), 승인 detail 머리 `도구·세션·폴더`, 방 상태 낱말(room.tsx fromSub — 지금 언어 낱말도 함께 봄), 셸 끊김 까닭(shell-view.tsx), 사용량 기록 열쇠 「OTTO 앱」(usage.tsx AGENT_PROJECT). core 쪽(coreWork·coreNotify·relay)이 영어 글을 내면 이 가르기도 함께 고친다.
- (정함, 추천값) 세션 옆 판 탭(Info·Terminal·Files·Memo·Library·Usage)은 영어에서 약 400px 아래 폭이면 끝을 흐리게 하고 옆으로 민다(`:lang(en)`, 1280 화면의 옆 판 약 334px). 「승인 기다림」 은 영어 「Awaiting approval」 하나로, 「승인 대기」(목록 칩)는 「Needs approval」.

## O-51 ②-2b 영어판 물결 — connectors·relay (2026-12-14)
- (끝남) 화면 글 줄 connectors 413→0 · relay 208→0(로그 줄 83 은 한국어 그대로 — 이 맥의 relay 기록). `pnpm i18n:hangul --area connectors|relay`.
- (정함, 추천값) relay 는 주인 언어를 core 의 welcome 칸 `lang` 으로 받는다(packages/shared/src/relay.ts). 선택 칸이라 caps 를 늘리지 않는다(RELAY_CAPS 20개 상한 — NOTES). 옛 relay 는 칸을 버려 한국어 그대로, 옛 core 는 보내지 않아 relay 는 OTTO_LANGUAGE(없으면 ko). 모르는 언어 이름이 와도 welcome 을 거절하지 않게 enum 이 아니라 글로 받는다.
- (남음) 주인이 언어를 바꾸면 relay 는 다음 연결(relay·core 다시 켬, 끊김 뒤 다시 붙음)부터 따른다. 바로 따르게 하려면 core→relay 새 메시지가 필요한데, 옛 relay 는 모르는 t 를 통째 버리므로 caps 확인이 붙는다 — 쓰임이 생기면 그때.
- (정함, 추천값) Google 연결은 사람이 보는 글만 옮겼다: 승인 카드 summary·detail, 실행·되돌리기 결과 한 줄, 승인 뒤 실행이 멈춘 까닭, 연결(OAuth) 오류, 권한 이름. 모델이 읽는 글(도구·입력 설명, 읽기 도구 결과 — 메일·일정·할 일·첨부·zip, prepare 오류)은 지시문 정책대로 한국어 그대로 두고 `i18n-ignore 모델 글` 표지(파일 여섯은 i18n-ignore-file). 영어 주인에게는 모델이 옮겨 말한다(withAnswerLanguage).
- (정함) 카드의 날짜 글(formatDate·formatDateTime)은 en 에서 「Tue, Oct 20 15:00」·「Tue, Oct 20, 2026」. 범위 가름 「 ~ 」 은 두 언어 같음. 읽기 도구 결과 속 날짜도 같은 함수라 en 이면 영어 날짜가 모델에게 간다.
- (정함) Claude Code 권한 판단 까닭(승인 카드)·세션 「오류로 멈춤」은 옮겼다. 웹 approvals.tsx 가 「위험 패턴」 낱말로 까닭을 사람 말로 바꾸는데, 영어 까닭 「Risky pattern: \b…」 은 정규식 조각(\b)으로 같은 길에 걸린다(workshop 자리가 영어 낱말을 더할지 정함).
- (그대로 둠, 까닭) relay 의 「첨부 파일:」(Claude Code 에 보내는 글이고 웹이 이 낱말로 첨부 줄을 가름)·「OTTO 웹에서 거절함」(Claude Code 에게 가는 거절 까닭)·토큰 기록의 「(알 수 없음)」(저장 값, shared cc-tokens.ts 와 같아야 함)·.git/info/exclude 에 쓰는 줄·상태줄 셸 스크립트 주석.
- (남음) 설치 CLI(pnpm relay:install)는 core 에 붙기 전이라 주인 언어를 모른다 — OTTO_LANGUAGE=en 일 때만 영어.

## O-52 힉스필드 크레딧 (2026-12-14)
- (정함, 추천값) 적게 남았을 때 알림은 보내지 않는다 · 늘 보이는 사용량 줄에는 넣지 않는다.
- (남음) 다음 충전 뒤 예상 시각이 맞았는지, 월·연 구독 가리기가 맞는지(31일 달을 지난 충전 때) 확인.

## O-51 ②-2b 영어판 물결 (2026-12-14)
- (남음, coreNotify) 매일 질문은 한국어 그대로다. 대상은 daily/bank·rules·diary·select·model·context·insights 와 service 의 보기·반영·모델 재료다. 이 파일들에 i18n-ignore-file 표지를 달았다. 질문 은행(연구 근거 40문항)·조사 맞추기·감정 낱말·일기 초안 검사·위기 안내(109·1577-0199, 한국 번호)가 모두 한국어 말 처리라서 글 묶음으로 옮길 수 없다. 영어 질문 은행·영어 답 가르기·나라별 위기 번호를 따로 설계해야 한다. 그때까지 영어 주인에게도 매일 질문은 한국어로 나간다. API 오류·푸시 제목·초안 쪽지는 옮겼다.
- (남음, coreNotify) 돌아보기·브리핑의 단위 글(번·km·원)과 「주·월」 이름은 plan/measure.ts·plan/period.ts(coreWork 자리)에서 온다. 그 자리가 옮기기 전까지 영어 글 안에 한국어 단위가 섞인다. 한국어 조사(은/는·으로/로)는 영어에서 붙이지 않는다(rhythm/review.ts ko()).
- (남음, coreNotify) 모델에게 가는 글은 정책대로 한국어로 두었다. 대상은 소식 보고(notify/reporter.ts)·코치 브리핑 재료(rhythm/briefing.ts prompt)·할 일 도구 설명과 목록 줄(todos/tools.ts)이다.
- (남음, coreApi) 공개 홈·개인정보처리방침(public/pages.ts)은 Google OAuth 심사용 법적 글이라 한국어 그대로 두었다. 영어판은 따로 검토해서 만든다. 운영자 CLI(auth/reset-cli.ts)·SQL 스키마(db/db.ts)·내부 불변식 throw·모델 지시 조각도 i18n-ignore 로 두었다.
- O-51 ②-2b 덧붙임(2026-12-15) · 가계부 기초 잔액 이름 · web money/model.ts isEquityName 이 한국어 「기초 잔액」만 알아본다 — 영어로 적은 「Opening balance」는 자산 보기 순자산이 어긋난다(영어판 미리 보기에서 찾음). 추천: 이름 대신 계정 종류(equity) 표지로 가르기.

## O-53 제미나이 사용량 (2026-12-15)
- (끝) 사용량 화면의 「kit-<숫자> (자동)」·「call-… (자동)」을 「akadia-studio (자동)」 한 줄로 묶음(사용자 카드) — relay 이름 규칙 + DB v41.

## O-54 Remote Control 켜 두기 (2026-12-15)
- (가설) 망이 오래 끊겨 꺼질 때도 `bridgeSessionId` 가 null 이 된다고 본다 — 손으로 끊은 것만 확인했다. relay 기록의 「Remote Control 꺼짐」으로 실제 끊김을 확인한다.

## O-55 다른 회사 코딩 에이전트 (2026-12-15)
- agy `--remote-control`(O-54 의 Antigravity 판) — 지금은 Claude 만 켜 둔다.
- 다른 에이전트의 대화 보기·이어 가기(Codex·agy 기록 파일 읽기), 승인 카드 어댑터(묶인 창을 카드로) — 지금은 화면 보기로 답한다.
- 작업실 옆 목록(CcList — 넓은 화면 옆·폰 목록 시트)에는 다른 에이전트 칸을 아직 넣지 않았다. 세션 목록(#/workshop/sessions)의 「다른 에이전트」 장에서만 보인다.
- 로그인 확인이 없는 에이전트(gemini·opencode·grok·cursor): 읽기 전용 명령을 찾으면 표에 더한다. Cursor 의 설치·로그인 명령은 공식 문서에서 다시 확인.
- 실기기 확인: 실제 agy 를 OTTO 앱 → core → relay 전체 길로 띄워 보기(이번에는 relay 코드 길을 직접 불러 확인), 폰 390 폭에서 키 단추로 신뢰 창 답하기.
- (가설) herdr 가 신뢰 창이 떠 있어도 agy 를 idle 로 볼 때가 있다(실측 2번 중 1번). 화면 꼴로 보완했지만, 다른 에이전트의 다른 꼴 창은 놓칠 수 있다.

## O-56 Omi 마이크 · O-57 iPhone 알림 가져오기 (2026-12-15)
- 계획: docs/plan-omi-notify.md(N0 실기기 확인 → N1~N4 Omi → N5~N11 알림). 정할 것 네 개는 그 문서 §5 추천값으로 진행 중.
- (가설) Omi 웹훅은 Omi 서버가 보낸다 — 소리가 Omi 클라우드를 지남. N0 에서 확인.
- (가설) iOS 27 단축어 「알림」 자동화가 알림 본문을 넘긴다. 빠지는 알림이 있다는 보고(10개 중 7개)가 있어 맥 알림 DB 보강(N11)을 둔다.
- 나중: Omi 오프라인 녹음(기기에 쌓였다 동기화된 것)은 audio bytes 웹훅으로 오지 않는다 — memory created 웹훅의 글을 넣는 길.
## O-58 ACP 에이전트 (2026-12-15)
- OpenCode 의 ACP 모양은 실측하지 않았다(agy 만). 처음 띄울 때 모델·모드·권한 질문 모양을 확인.
- Gemini CLI 의 ACP(`gemini --experimental-acp`)는 표에 넣지 않았다 — 실측 뒤 `acp.args` 를 더하면 된다.
- O-55 길(herdr 로 띄운 다른 에이전트 칸)은 아직 프로젝트 세션 목록에 나오지 않는다(ACP 세션은 나옴).
- ACP 권한에 cc-policy 자동 허락(안전한 읽기 등)을 쓸지 — 지금은 모두 카드. 카드 7일 TTL 이 맞는지.
- 실기기 확인: OTTO 앱 → core → relay 전체 길로 실제 agy ACP 세션 띄우기·승인·relay 재시작 뒤 이어 가기(이번에는 relay 길을 가짜 에이전트 시험과 직접 부른 실측으로 확인).
- 읽어 둔 쪽 밖의 바뀐 칸(아주 긴 세션에서 위로 넘긴 옛 칸이 바뀌는 경우)은 뒤에 붙는다 — ACP 에이전트는 지난 칸을 거의 바꾸지 않아 두었다.
- 파일 붙이기(그림 말고)는 ACP 세션에서 거절. 에이전트가 embeddedContext 를 알리면 resource 로 보낼 수 있다.
- ACP 세션의 사용량(토큰·비용)은 usage_update 를 받으면 머리 ctx 에만 쓴다. 사용량 화면에는 없다.

## O-59 들은 것 재개편 (2026-12-15)
- 기본값: 묻기 칸은 들은 것 지면에만(데스크 OTTO 줄은 그대로). 바꾸려면 데스크 제안 줄에 「들은 것에서 찾기」를 더한다.
- 기본값: 「오늘 고를 것」 하루 3개(core heard/picks.ts LIMIT). 설정 칸은 아직 없음.
- 기본값: 방금 대화의 후보는 머리기사에 두지 않고 「오늘 고를 것」 한 곳에서만(데모 ?demo=ended 는 그대로 후보 셋).
- 남음: 정리 sections·facts 는 새 정리부터. 옛 30일 정리는 points 를 소제목 없는 구간으로 보여 준다(다시 만들려면 pnpm insights:regen).
- 남음: 묻기의 낱말 나누기는 규칙(조사 떼기)이라 어떤 한국어 끝말은 놓친다. 실제 모델 답은 가짜 두뇌로만 시험했다.
- 남음: 이레 막대의 찾은 곳 눈금은 그 대화로 가고 그 문장(?seg=)으로는 아직 못 간다(core week hits 에 segId 없음).
- 남음: core 문구 — plan/tools.ts kindWord 가 decision·fact·question·later 를 영어 낱말로 모델에 보인다(사람 화면 아님). coreNotify 에 later 전용 충돌 문구 없음(candChanged 재사용).
- 남음: 운영 배포 안 함(지시: push·배포 금지). 배포 때 DB v44 백업 먼저.

## O-65 iPhone 알림 쓰기 (2026-12-17)
- 운영 배포 안 함(지시). 배포 때 DB v48·v49 — 백업 먼저. 첫 켜짐에 따라잡기가 쌓인 알림(30일)을 규칙으로 읽고 모델 대상은 방마다 묶어 부른다(light 비용 가설: 알림 수백 건이면 묶음 수십 번).
- 실제 모델 답은 가짜 두뇌로만 시험했다. 실 데이터 복사본은 규칙만으로 셌다(pay 26 · chat 70 · notice 20 · ad 11 · request 5 · expiry 4 · security 4 · meeting 1 · other 1, 방 35곳 중 단톡 5).
- 함정: 시험에서 phone.recent(1) 은 받은 때 차례라 지난 시각 알림을 넣으면 앞 알림을 돌려준다 — 마지막에 넣은 것은 MAX(id) 로.
- 함정: 시험 core 를 띄울 때 relay(8802)·whisper 기본 포트가 운영과 겹친다 — OTTO_RELAY_PORT·OTTO_WHISPER_PORT 를 같이 바꾼다.
- 남음: 해외 결제 꼴, 맥 알림 DB 보강(N11). 끝나는 날이 지난 「곧 끝나는 것」 줄은 목록에서만 빠지고 open 으로 남는다(정리 없음).
- 남음: 약속 후보를 넣으면 할 일이 된다 — Google 일정 만들기 길은 없다.
- 남음: 다시 알림의 안경 한 줄은 상황 줄 자리를 잠깐 빌린다(다음 상황 줄이 덮음). 안경 전용 알림 칸은 플러그인 쪽 일.
- 남음: 방 중요도는 후보 넣기·버리기로만 배운다. 다시 알림을 열었는지·무시했는지는 아직 안 배운다.

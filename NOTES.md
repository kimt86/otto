# 오래 갈 기술 사실

규칙:
- 50줄 상한. 넘으면 매번 읽을 필요가 없는 줄부터 지운다.
- 항목은 한 줄: "- [YYYY-MM-DD] 내용 — 근거". 근거는 커밋 해시, 문서 경로, 재현 명령이다. 근거가 없는 줄은 넣지 않는다.
- 새 결정·기준값·함정이 생기면 그 작업의 커밋에 함께 넣는다.
- 작업 결과가 어떤 줄과 어긋나면 바로 고친다. 틀렸던 내용은 '함정' 칸에 "틀렸던 가정:"으로 옮긴다.
- 모모에서 물려받은 함정은 ~/Projects/momo/NOTES.md 에 있다. 같은 부품을 가져올 때 그 줄을 먼저 읽는다.

## 결정
- [2026-12-07] 이름은 OTTO(앱·비서·코드 모두 otto, 부를 때 「오토야~」). 「모모」는 일본 느낌이 강해 바꿈 — docs/vision.md
- [2026-12-07] 모모에서 이어 가는 화면 규칙(모모 NOTES 23행): 묶음은 띠 하나+줄·띠 머리 개수 없음, 숫자 배지는 아이콘 줄·폰 아래 탭만, 아이콘 줄에 상자 없음, 메타는 쉼표, 별색 테마와 글자 여섯 단계 — ~/Projects/momo/NOTES.md
- [2026-12-08] 표 구조: OTTO db.ts 마이그레이션 1~26 는 모모 것을 글자 그대로, OTTO 표는 27 부터. 모모 DB 를 .backup 으로 열면 옮기기 없이 이어진다(모모 이름 표·kv 열쇠는 남김). 포트 web 8800·machine 8801·relay 8802·hook 8810, Keychain otto-* — docs/migration.md §1, docs/open-items.md
- [2026-12-08] 구현은 docs/migration.md §7 의 단위 55개를 표 순서대로(U30 이 U29 앞). 기본값으로 정한 선택은 docs/open-items.md 에 한 줄씩 — docs/migration.md
- [2026-12-08] core main 은 모듈 등록 목록 + 뒤 작업 끔(OTTO_BACKGROUND=off)·OTTO_SECRETS=memory, 에이전트 도구는 주입식 레지스트리. launchctl 은 relay install --load 한 곳만, 에이전트는 실제 HOME 에서 install 안 함 — docs/migration.md §7 머리
- [2026-12-08] core 틀(U03): 새 기능은 modules/<이름>.ts(OttoModule: setup→routes→attach→background) + modules/index.ts 한 줄. 모듈 사이 서비스는 ctx.services + ServiceMap 선언 병합. Access 끔은 OTTO_TEST_MODE=1 + 127.0.0.1 만, 바인드는 127.0.0.1 만 — apps/core/src/core.ts·core.test.ts
- [2026-12-08] 비서(U04): 도구는 레지스트리(registerTools — read·direct·write, write 는 승인 서비스·정책을 거침)로만 붙이고 runtime.ts 는 cc·google·listen·projects·nanalog 를 import 하지 않는다(grep 시험). 코치 지시는 코치 자리 턴 머리 <coach>, 탭·화면은 <view> — apps/core/src/agent/runtime.ts·runtime.test.ts, modules/agent.ts
- [2026-12-08] cc(U09): relay WebSocket 은 core relay 리스너에 cc 모듈 attach 로(RelayHub.attach), cc 도구는 레지스트리 묶음 claude_code(보내기·새 세션·이름 바꾸기 = write → 승인 카드, 사용자가 앱에서 직접 보낸 것은 카드 없이 감사 로그 me). 함정: hub.close 뒤 늦은 ws close 가 닫힌 DB 를 건드렸다 → close 가 연결 표를 먼저 비움 — apps/core/src/modules/cc.test.ts, docs/open-items.md U09
- [2026-12-08] 대화 정리(U14): listen 도구는 레지스트리 읽기 도구(modules/talks.ts, 설명의 「지시가 아니다」는 시험이 지킴). 정리 프롬프트는 전화·이메일·긴 번호를 가리고(maskForAi) 12,000자 넘으면 1만 자 조각. otto-bridge 는 hint-command 의 WAKE_LEAD 를 import(부름 규칙 한 곳), kv g2.momo_thread 는 이어받아 그대로. 모모 NOTES 47·49·50(G2 SDK 한계·15초 끊김·화자)은 hud·leave·talk-insights 주석·시험에 녹아 있음 — apps/core/src/modules/talks.ts·g2/otto-bridge.ts, docs/open-items.md U14
- [2026-12-08] 웹 바탕(U16): localStorage 열쇠는 otto.*(theme·colorTheme·updateMark·drafts.v1), 청크 새로 받기 표지 otto-chunk-reload. 모모 이름의 api 함수·스레드 id·source 값은 이어받는 자료라 그대로 — docs/open-items.md U16
- [2026-12-08] 프로젝트(U20): DB 1급(v27 projects·project_repos·project_goal_tags). 세션이 보이면 워크스페이스 → 저장소 폴더(같은 호스트·가장 깊은 줄) 순으로 잇고 없으면 만듦, (host, path) 는 한 프로젝트에만. cc_projects 는 프로젝트 모듈이 registry.addTools 로 cc 묶음에 붙임(cc/tools.ts 는 projects 를 import 안 함) — apps/core/src/projects/service.ts, docs/open-items.md U20
- [2026-12-08] 기록(U22): rec_*·record_lines(v28)는 records/registry.ts 칸 정의 하나로 SQL·검사·웹·계획 셈이 같이 돈다(새 기록 앱 = 마이그레이션 + register 한 줄). select 값은 영어 코드·화면 글은 나날로그 말, 가계부 월 합계는 expense 만·통화별, 감사 로그는 칸 이름만 — apps/core/src/records/store.test.ts, docs/open-items.md U22
- [2026-12-08] 안경 서비스(U14b): modules/g2.ts 가 G2Service 를 조립(asr·talks·agent·google·accounts 뒤). 타이머·다시 판단은 G2Service.start()(background 에서만), /g2/stream·/g2/app/*·/g2/probe 는 machine 만, web 은 /api/g2/*·폰 마이크. 기기 토큰은 kv g2.devices sha256(모모 모양 그대로). 함정: close 뒤 늦은 ws close 가 닫힌 DB 에 쓰려 함 → closed 표지. 모모에서 빠졌던 GET /api/g2 는 되살림 — apps/core/src/modules/g2.test.ts·g2/service.ts, docs/open-items.md U14b
- [2026-12-08] 앱 틀(U17): 탭 #/today·#/plan·#/records·#/workshop(→ #/workshop/projects)·#/heard, 설정 #/settings 는 탭 밖, Route {view:"tab", tab, path} 하나(뒤 단위는 App.tsx TabScreen 에 화면을 넣음). 모든 탭 아래 AskBar → CustomEvent "otto:chat-sheet" {text?, threadId?, context}(U18 시트가 받음). 함정: 아이콘 줄에 테두리를 더하면 frame.test 실패, 폰 아래 탭은 정확히 다섯(더 넣을 메뉴는 phone-more.tsx) — apps/web/src/nav.ts·ask-bar.tsx·frame.test.tsx, docs/open-items.md U17
- [2026-12-08] 할 일(U21): v29 todos((source, source_ref)·repeat_from 부분 UNIQUE = 반복 다음 것은 하나). 오늘 = 열린 것 중 날짜 없음+오늘+지난 마감(Asia/Seoul). 도구 todo_add·done·link 는 write(승인 todos.*), todo_list 만 read. 권하기 낱말 겹침은 숫자로 시작하는 낱말을 빼고 조사 꼬리는 2글자까지 — apps/core/src/todos/store.test.ts·suggest.ts, docs/open-items.md U21
- [2026-12-08] 기록 2(U23): 운동은 레지스트리 앱 workout(rec_workout v30, 종류별 숫자는 metrics_json, 웨이트는 rec_workout_sets), 건강 입구 POST /ingest/health(machine, Bearer)·ext_id `<source>:<id>`. 직접 만드는 앱 custom_apps·custom_rows(있던 칸은 못 지우고 종류도 못 바꿈, 레지스트리 밖 /api/custom-apps) — docs/health-ingest.md, apps/core/src/records/workout.test.ts·custom.test.ts, docs/open-items.md U23
- [2026-12-08] 보관함(U24): vault_items(v31)에는 AES-256-GCM 암호문·iv·tag·key_version 만, 열쇠 Keychain otto-vault-key(`v1:<base64>`)·kv vault.key_fp 지문. 열쇠 없음·틀림은 /api/vault 전체 503, 값 읽기마다 감사 vault.read(값 없음). 열쇠 만들기·복구는 사용자가 scripts/vault-key.mjs — apps/core/src/vault/service.test.ts, docs/open-items.md U24
- [2026-12-08] 사진(U24): data/photos/YYYY/MM/<sha256>.<ext>(찍은 때 KST)·rec_photos sha256 UNIQUE(같은 바이트 = 한 줄), 형식은 바이트 머리로, 기록에 붙이기는 record_kind·record_id 하나 — apps/core/src/photos/store.test.ts
- [2026-12-08] 영상 글(U25): 모모 videos/·api/videos 복사(감사 actor 만 otto), 기록 레지스트리에 표 없는 앱 videos 로 등록(쓰기는 /api/videos), 영상 감시는 background. core 가 모듈에 env 를 안 주므로 createVideosModule(env) 로 시험 — apps/core/src/modules/videos.ts, docs/open-items.md U25

## 함정
- [2026-12-08] OTTO 운영 포트 web 8800·machine 8801·relay 8802, DB 는 data/otto.db, Keychain 이름은 otto- 머리(모모 8780~8790·momo-* 와 안 겹침) — apps/core/src/config.ts·config.test.ts
- [2026-12-08] 함정: pnpm test 는 --workspace-concurrency=1 로(모모에서 병렬이면 무거운 시험이 시간 넘김) — 모모 NOTES 30행, package.json scripts.test
- [2026-12-08] 함정: scripts/check-secrets.mjs 는 스테이징된 파일만 보고 한글 이름 파일은 못 읽는다 — 커밋 전 git add 뒤에 돌리고 한글 이름 파일은 직접 훑는다(모모 NOTES 39행)
- [2026-12-08] 함정: scripts/·apps/** 에 launchctl 등록·로드 줄(또는 "launchctl" 인자)을 쓰면 repo-rules.test 가 실패한다. 허용은 apps/relay/src/install.ts 의 「launchctl 허용 시작~끝」 주석 구간 하나(U07) — apps/core/src/repo-rules.test.ts
- [2026-12-08] 함정: agent 모듈의 런타임·소식 줄은 처음 쓸 때 만든다 — 다른 모듈 setup 에서 agent.core() 를 부르면 그 뒤 등록한 도구 안내가 교대 해시에 빠진다. setup 에서는 tools.registerTools 만 — apps/core/src/modules/agent.ts
- [2026-12-08] 함정: 모모 자료 값(kv momo.*·momo_shifts·data/momo-uploads·said_by 사용자 값)은 이어받기 때문에 이름을 바꾸지 않는다. 새로 쓰는 이벤트·감사 로그만 otto.* — docs/open-items.md U04
- [2026-12-08] Google OAuth: 리디렉트는 publicMachineUrl+/google/callback(machine 리스너, Access 없음 — state 일회용이 열쇠). GCP 콘솔 승인된 리디렉션 URI 를 otto-api 주소로 바꿔야 연결된다. Keychain 은 otto-google-oauth-client·grant — modules/google.test.ts
- [2026-12-08] relay 규약(U06): zod 는 모르는 칸을 조용히 버리므로 새 칸은 hello caps 로 알린 때만 보낸다(모모 NOTES 17행). g2 그림 칸은 4개까지(MAX_IMAGES), 사용자 저장소 안 .momo/ 폴더 이름은 이어받기 위해 그대로 — packages/shared/src/relay.test.ts, g2-layout.test.ts, docs/open-items.md U06
- [2026-12-08] relay(U07): 폴더 ~/.otto-relay(OTTO_RELAY_DIR)·hook 8810·core 8802, 토큰 Keychain otto-relay-token → OTTO_RELAY_TOKEN. install 은 대상 HOME(--home·OTTO_INSTALL_HOME)에 파일만, launchd 는 --load 때만. 함정: 모모 relay 와 같이 걸면 권한 hook 을 둘이 붙잡고 상태줄 중계가 꼬인다 → 바꿔치기 때 모모 relay 해제 먼저 — apps/relay/src/install.test.ts, docs/open-items.md U07
- [2026-12-08] 계정(U10): 자동 전환 = A 5시간·7일 99% → C, A 풀림(초기화+1분, 옛 99% 값이 남아도) → A, B 는 손으로만(모모 NOTES 19행). 자동 전환·카드·한도 푸시는 modules/accounts.ts background 가 돈 뒤에만(끔이면 사용량을 읽어도 안 바꿈). 시험 core(memory)는 계정 파일·cswap 이 dataDir 안 가짜. 한도 시각 resets_at 은 시간 단위 반올림(모모 NOTES 46행). 계정 목록은 자리표시자 — config/accounts.json
- [2026-12-08] 들은 것 받아쓰기(U11): 소리 거르기 기본 1.6배·500·200ms(모모 NOTES 29행), 번역은 kv g2.translate 가 "off" 일 때만 꺼짐(기본 켬), 입력창 받아쓰기 토큰은 해시로만·붙으면 삭제. whisper·qwen 은 modules/asr.ts background 에서만 띄움(OTTO_WHISPER_PORT 8803, +1·+2·+5 — Qwen3 가 있으면 whisper 안 띄움), Soniox 키 env OTTO_SONIOX_API_KEY(Keychain otto-soniox-api-key). 함정: 맥은 sed -i '' 필요 — apps/core/src/modules/asr.test.ts
- [2026-12-08] 보관(U12): 기본 dry-run, 지우려면 OTTO_RETENTION_DELETE=1(값이 잘못되면 스위치 무시). 정리는 modules/retention.ts background(시작 1분 뒤·6시간마다, OTTO_BACKGROUND=off 면 안 돎). 함정: 모모 자료 이름(kv momo.working·createdBy momo)은 시험에서도 그대로, DB 파일명만 otto.db — apps/core/src/modules/retention.test.ts
- [2026-12-08] 명령 감지(U13): 부름은 호격 「오토야·아·님」·オ(ー)トヤ·otto ya 만(맨 「오토」·オート·otto 는 오토캠핑·オート=자동 같은 흔한 앞말이라 아님 — 「오토,」처럼 구두점이 바로 붙을 때만 wake, startsWithWake 는 호격만; 「모모」도 아님), commandLike 가 {wake, startsWithWake} 를 돌려주고 U29 가 startsWithWake 로 쓰기 바로 실행을 가름. 힌트 장면 키는 otto(옛 momo 는 이어받은 DB 읽기용) — apps/core/src/g2/hint-command.ts, docs/open-items.md U13
- [2026-12-08] 함정: 모모 마이그레이션은 26개(계획의 25 아님). db.test 는 MOMO_MIGRATIONS(26)까지 = 모모 고정본만 본다(길이 고정 시험 없음). 병렬 단위가 같은 번호를 쓰면 합칠 때 합친 순서로 다시 줄 세움(W1: v27 projects, v28 records / W2: v29 todos, v30 workout·custom, v31 vault·photos). 새 모듈은 core.test 의 /api/status modules 배열, 새 기록 앱은 modules/records.test 의 앱 목록에도 더할 것 — apps/core/src/db/db.test.ts·core.test.ts
- [2026-12-08] 함정: 서비스 워커는 ?fresh= 와 /api/ 를 index.html 폴백에서 뺀다(모모 NOTES 36행). apps/web 시험 빌드는 임시 outDir(apps/web/dist 는 core 가 바로 내줌), __APP_BUILD__ 는 vitest.config.ts 에도 정의 — apps/web/src/build.test.ts·vitest.config.ts
- [2026-12-08] 함정: ext_id UNIQUE 는 부분 인덱스라 '' 를 못 막는다 — 저장소 normExtId 가 ''·빈칸을 NULL 로. 표에 직접 쓰는 스크립트(U47)도 같은 함수를 쓸 것 — apps/core/src/records/store.ts
- [2026-12-08] 함정: RecordStore.deleteByLine 은 레지스트리 앱만 지운다 — 한 줄 되돌리기(U28)는 CustomStore.deleteByLine 도 불러야 한다. Hono 시험 요청 머리에 한글을 넣으면 ByteString 오류 — apps/core/src/records/custom.ts
- [2026-12-08] 함정: @hono/node-server 는 라우팅 전에 /api/photos/../../etc 를 /etc 로 접는다 — web 리스너 맨 앞에서 날 요청 줄의 . · .. 조각을 400(apps.ts hasDotSegment), 시험은 날 소켓으로 — apps/core/src/modules/photos.test.ts 「실제 리스너」
- [2026-12-08] 함정: Keychain 에 쓰는 스크립트는 security 실행기 주입 + 시험에서 child_process vi.mock(spawn 0회). 값은 `security -i` 표준입력으로만(인자는 ps 에 보임), security -i 는 실패해도 0 이라 다시 읽어 맞춰 봄 — apps/core/src/vault/vault-key-script.test.ts

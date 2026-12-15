# 오래 갈 기술 사실

규칙:
- 50줄 상한. 넘으면 매번 읽을 필요가 없는 줄부터 지운다.
- 항목은 한 줄: "- [YYYY-MM-DD] 내용 — 근거". 근거는 커밋 해시, 문서 경로, 재현 명령이다. 근거가 없는 줄은 넣지 않는다.
- 새 결정·기준값·함정이 생기면 그 작업의 커밋에 함께 넣는다.
- 작업 결과가 어떤 줄과 어긋나면 바로 고친다. 틀렸던 내용은 '함정' 칸에 "틀렸던 가정:"으로 옮긴다.
- 모모에서 물려받은 함정은 ~/Projects/momo/NOTES.md 에 있다. 같은 부품을 가져올 때 그 줄을 먼저 읽는다.

## 결정
- [2026-12-07] 모모에서 이어 가는 화면 규칙(모모 NOTES 23행): 묶음은 띠 하나+줄·띠 머리 개수 없음, 숫자 배지는 아이콘 줄·폰 아래 탭만, 아이콘 줄에 상자 없음, 메타는 쉼표, 별색 테마와 글자 여섯 단계 — ~/Projects/momo/NOTES.md
- [2026-12-08] 표 구조: OTTO db.ts 마이그레이션 1~26 는 모모 것을 글자 그대로, OTTO 표는 27 부터. 모모 DB 를 .backup 으로 열면 옮기기 없이 이어진다(모모 이름 표·kv 열쇠는 남김). 포트 web 8800·machine 8801·relay 8802·hook 8810, Keychain otto-* — docs/migration.md §1, docs/open-items.md
- [2026-12-08] core main 은 모듈 등록 목록 + 뒤 작업 끔(OTTO_BACKGROUND=off)·OTTO_SECRETS=memory, 에이전트 도구는 주입식 레지스트리. launchctl 은 relay install --load 한 곳만, 에이전트는 실제 HOME 에서 install 안 함 — docs/migration.md §7 머리 / 뒤 작업 켠 실제 모듈 전체(MODULES) 기동·종료 시험은 core-background.test.ts(G1-7) — 새 모듈이 background 에서 네트워크·하위 프로세스를 부르면 잡힌다. env 로 끌 길을 먼저 찾고, 없으면 docs/open-items.md G1-7 「끌 수 없는 바깥」에 더함
- [2026-12-08] core 틀(U03): 새 기능은 modules/<이름>.ts(OttoModule: setup→routes→attach→background) + modules/index.ts 한 줄. 모듈 사이 서비스는 ctx.services + ServiceMap 선언 병합. Access 끔은 OTTO_TEST_MODE=1 + 127.0.0.1 만, 바인드는 127.0.0.1 만 — apps/core/src/core.ts·core.test.ts
- [2026-12-08] 비서(U04): 도구는 레지스트리(registerTools — read·direct·write, write 는 승인 서비스·정책을 거침)로만 붙이고 runtime.ts 는 cc·google·listen·projects·nanalog 를 import 하지 않는다(grep 시험). 코치 지시는 코치 자리 턴 머리 <coach>, 탭·화면은 <view> — apps/core/src/agent/runtime.ts·runtime.test.ts, modules/agent.ts / 계획 비서 도구(F1-3): plan/tools.ts 하나 — 묶음 plan(goal_list·goal_add/update/drop = direct, 감사 actor agent, review_read 는 reviews 모듈이 addTools)·candidates(accept·drop = write 카드)·records 묶음 records_read(MCP 몸 + 가계부 기간 지출 합계). 보관함은 records_read 로 안 읽힘. 함정: records 묶음에 도구를 더하면 record-lines.test 의 묶음 도구 목록(toEqual)도 고칠 것 — apps/core/src/modules/plan-tools.test.ts·record-lines.test.ts, docs/open-items.md F1-3 / H4-3: records 묶음 schedule_read(read) — 기록 캘린더 반복·기간 일정을 recordItemsIn 으로 날마다 펼쳐 시작 순(최대 31일), 안내에 「일정 질문은 Google 일정 도구와 함께」, MCP 도구 목록은 그대로. 함정: records 묶음에 도구를 더하면 record-lines.test·plan-tools.test 묶음 목록(toEqual) 둘 다 고칠 것 — apps/core/src/records/schedule-tool.ts, docs/open-items.md H4-3
- [2026-12-08] cc(U09): relay WebSocket 은 core relay 리스너에 cc 모듈 attach 로(RelayHub.attach), cc 도구는 레지스트리 묶음 claude_code(보내기·새 세션·이름 바꾸기 = write → 승인 카드, 사용자가 앱에서 직접 보낸 것은 카드 없이 감사 로그 me). 함정: hub.close 뒤 늦은 ws close 가 닫힌 DB 를 건드렸다 → close 가 연결 표를 먼저 비움 — apps/core/src/modules/cc.test.ts, docs/open-items.md U09
- [2026-12-08] 프로젝트(U20·F2-4): DB 1급(v27 projects·project_repos·project_goal_tags). 세션이 보이면 워크스페이스 → 저장소 폴더(같은 호스트·가장 깊은 줄) 순으로 잇고 없으면 만듦, (host, path) 는 한 프로젝트에만. 새 relay 는 세션 소식에 git 맨 위 폴더 repoRoot 를 싣고(hello caps cc.repoRoot — core 는 caps 없는 relay 의 칸을 뗌) 새 프로젝트는 그 폴더로, 갈린 저절로 만든 프로젝트는 합침(딸린 줄 옮기고 빈 쪽 보관, 직접 만든 것·손으로 붙인 줄은 그대로). 함정: 줄이 남는 프로젝트에서 옮긴 줄은 workspace 를 비움(한 워크스페이스가 두 프로젝트에 걸치면 match 가 엉뚱한 쪽을 고름), 안쪽 독립 저장소는 그 세션이 보일 때만 안 합침(안 보이면 합쳐짐 — 알려진 한계). 함정: 새 표에 project_id 칸을 더하면 projects/service.ts PROJECT_REF_TABLES 에도(service.test 가 DB 와 대조). cc_projects 는 프로젝트 모듈이 registry.addTools 로 cc 묶음에 붙임(cc/tools.ts 는 projects 를 import 안 함) — apps/core/src/projects/service.ts, docs/open-items.md U20·F2-4
- [2026-12-08] 기록(U22): rec_*·record_lines(v28)는 records/registry.ts 칸 정의 하나로 SQL·검사·웹·계획 셈이 같이 돈다(새 기록 앱 = 마이그레이션 + register 한 줄). select 값은 영어 코드·화면 글은 나날로그 말, 가계부 월 합계는 expense 만·통화별, 감사 로그는 칸 이름만 — apps/core/src/records/store.test.ts, docs/open-items.md U22 / H4-2 기록 한 줄: 넣는 곳 말(「일기에」「가계부에」「메모:」 — line-parse.ts placeOf)이 있으면 규칙·모델 모두 그 앱에만. 적금·예금·비상금·저축·투자 계좌·카드값·내 통장으로 옮김은 ledger kind transfer(지출·수입 합에서 빠짐), 사람에게 보낸 이체는 지출. 「목표」 든 줄은 규칙이 안 읽음. 함정: 규칙 파서는 낱말 하나(「산책」「적금」)로 앱·종류를 정한다 — 새 규칙 낱말을 더할 때 line-parse.test H4-2 칸(넣는 곳·목표 문장·이체)을 같이 돌린다. command/parse.ts 도 parseLineByRules 가 null 이 아니면 기록 길로 보낸다 — records/line-parse.test.ts, docs/open-items.md H4-2
- [2026-12-08] 앱 틀(U17): 탭 #/today·#/plan·#/records·#/workshop(→ #/workshop/projects)·#/heard, 설정 #/settings 는 탭 밖, Route {view:"tab", tab, path} 하나(뒤 단위는 App.tsx TabScreen 에 화면을 넣음). 모든 탭 아래 AskBar → CustomEvent "otto:chat-sheet" {text?, threadId?, context}(U18 시트가 받음). 함정: 아이콘 줄에 테두리를 더하면 frame.test 실패, 폰 아래 탭은 정확히 다섯(더 넣을 메뉴는 phone-more.tsx) — apps/web/src/nav.ts·ask-bar.tsx·frame.test.tsx, docs/open-items.md U17 / 알림 주소(F1-6): core 가 새 주소를 낼 땐 nav.ts 가 풀 수 있는 꼴인지 확인 — `#/today?thread=<id>` 는 App.tsx 가 대화 시트로 열고 주소를 `#/today` 로 정리. core 에 모모 꼴 주소 글자가 남지 않는지 push/service.test.ts grep 시험 — apps/web/src/nav.test.ts, docs/open-items.md F1-6
- [2026-12-08] 가져오기 스크립트(U47·U47b·U48): scripts/cutover/import-google-records → import-google-vault-photos → import-tasks 차례, 모두 기본 dry-run(VACUUM INTO 사본)·--apply, Google·나날로그는 주입식 Source(읽기만). ext_id `nanalog:<앱>[:<탭>]:<행 ID>`(convert.ts extIdOf)·사진 `drive:<파일 id>`, 할 일은 TodoStore (source, source_ref) 로 다시 돌려도 중복 없음(Google due 는 앞 10자만). 함정: 나날로그 표시(appProperties)는 나날로그 OAuth 클라이언트로만 보여 열쇠는 otto-nanalog-oauth-*(copy-nanalog-keys.mjs) — Google 할 일은 OTTO 본 열쇠. 사진 용량 > 디스크 여유+512MB·파일 0개면 쓰기 전 exit 1 — scripts/cutover/*.test.ts, docs/open-items.md U47·U47b·U48 / 이어받기(U46): scripts/cutover/inherit-momo.mjs(본체 inherit/run.ts), 기본 --dry-run(os 임시 사본에서 끝까지 돌려 셈, 대상 폴더 안 만듦)·--apply(otto.db.inherit-tmp → otto.db)·--force. 원본은 file:…?immutable=1 + node:sqlite backup. 함정: immutable=1 은 -wal 을 안 읽어 모모 core 가 돌던 DB 는 최근 쓰기가 빠진다 — -wal 이 비어 있지 않으면 멈춤(모모 core 끈 뒤 돌릴 것). 모모 cc_sessions 에는 workspace 가 없어(core 메모리) 이어받은 프로젝트는 repo 종류로 생기고 세션이 다시 보이면 workspace 로 묶인다. 대기 제안 → candidates talk_ref 「suggestion:<id>」 — scripts/cutover/inherit-momo.test.ts, docs/open-items.md U46 / 바꿔치기(U49): runbook docs/cutover.md(실행은 사용자 — Keychain → 이어받기 → 기록·보관함 → launchd → Cloudflare(DNS 는 대시보드) → OAuth → 할 일 → …→ 되돌리기). 미리 해 보기 `node scripts/cutover/dry-run.mjs`(합성 DB·가짜 Google, 서버는 OTTO_SECRETS=memory·OTTO_BACKGROUND=off 로 28800~28899, 바깥 연결은 dry-run/no-network.mjs 가 막고 셈, 운영 포트 인자 거절), O-02 대조 `node scripts/cutover/momo-coverage.mjs`(빠짐 0 이어야 함 — 안 옮긴 모모 파일은 migration.md §2.1, 이름만 바뀐 파일은 RENAMES). 함정: 모모 Keychain 값은 꼴이 둘(글·base64) — 옮길 때 풀지 말고 글자 그대로 — scripts/cutover/dry-run.test.ts·momo-coverage.test.ts·cutover-doc.test.ts, docs/cutover.md 3절 / dry-run.mjs --keep 은 임시 폴더(core.log·otto.db·otto-data)만 남기고 서버는 끈다 — 남긴 otto-data 를 OTTO_DATA_DIR 로 직접 띄우면 /api/today·웹 첫 화면 200. report.md 숫자(시험 수·옮김 수)는 고칠 때 pnpm -r --workspace-concurrency=1 test·momo-coverage 로 다시 센다 — docs/report.md, docs/open-items.md G2-3
- [2026-12-08] 알림(U30): 엔진은 core 바탕 ctx.notify(notify/engine.ts) — 모든 알림은 ctx.notify.notify({kind,…})만(push.notify 직접 부름은 engine.ts·api/push.ts 시험 알림뿐, engine.test grep). v34 notifications, 조용 시간 22:30~07:00 은 command·briefing·wrap·pre_event·live 빼고 모아 07:00 뒤 한 줄, suggest·midweek 하루 3개 넘치면 그날 저녁 정리로 묶음. 리듬 값 kv rhythm.*·notify.*, 스케줄러·소식·/api/today/strip·/api/settings/rhythm 은 modules/rhythm.ts(U31 은 setDraftProvider) — apps/core/src/notify/engine.test.ts, docs/open-items.md U30
- [2026-12-08] 기록 탭(U37a): 웹 apps/web/src/records/(모모 nanalog/ — 클래스 머리 nl* 는 그대로), 데이터는 records-api.ts 한 곳(/api/records/*·/api/custom-apps·/api/photos — 구글·나날로그 lib 없음, no-google.test 가 grep). 칸 모양은 model.ts(레지스트리 FieldDef → Col), 본문은 DB 마크다운 ↔ 블록(doc-blocks.ts), 고치기는 바뀐 칸만 PATCH. 앱 화면은 space.tsx APP_SCREENS 에 한 줄(없으면 GenericApp), 옆 목록은 App.tsx sideListOf(폰 시트는 작업실 sideList ?? sideListOf) — apps/web/src/records/space.test.tsx, docs/open-items.md U37a / 앱 화면(U37b): apps/web/src/records/{ledger,diary,calendar,memo}/ — 앱 한 장 = 화면(*-app.tsx, default export, space.tsx APP_SCREENS 에 lazy 한 줄) + 순수 셈(*-model.ts). 읽기·저장은 app-flow.ts 한 곳(loadRows 는 5000줄씩 offset 으로 끝까지 — 한 번만 읽으면 가계부 잔액이 조용히 틀린다(G1-3) → 거름은 화면에서, saveForm = 새 기록 POST / 있던 기록 바뀐 칸만 PATCH). 본문 앱(일기·메모)은 DocEntry 로 마크다운 bodyMd. 가계부·캘린더는 아래 G1-2·G1-3 줄. 시험 records/screens.test.tsx, docs/open-items.md U37b / 기록 탭 3(U38): 운동·식사·독서·여행·영상 글 화면. 웨이트 저장은 `POST /api/workouts {fields, sets}` 로 sets 배열을 그대로 보낸다(있던 운동은 바뀐 칸만 PATCH + 세트가 바뀔 때만 PUT …/sets). 영상 글은 기록 안 앱(`#/records/videos/…`, 모모 `#/youtube` 아님). 함정: `/api/records/workout` 목록은 세트를 안 줘서 웨이트 줄 요약은 줄마다 `GET /api/workouts/:id` 를 병렬로 읽는다(30개 상한). 시험 함정: 정적 그림 글에서 `'`·`"` 는 `&#x27;`·`&quot;` 로 나오므로 페이스 글(`6'00"/km`)을 비교하는 시험의 text() 는 풀어서 본다. tokens.test 허용 목록은 CSS 경로 기준이라 CSS 를 옮기면 경로도 바꾼다. — apps/web/src/records/{workout,meal,reading,travel,videos} / 캘린더(G1-2): 「오토야 … 넣어」는 Google 캘린더로, 기록 캘린더는 rec_calendar 라 서로 안 보였다 → 기록 캘린더가 Google 기본 캘린더(GET /api/calendar/events, maxResults 2500 + truncated — 모모 NOTES 46행, 날짜는 core 가 KST 로 자름)와 날짜 있는 다른 기록을 얹고, 오늘 탭 일정이 rec_calendar 오늘 번을 함께 낸다(source google·record). 반복·기간 셈은 @otto/shared/calendar-repeat 한 곳 — 웹·core 를 따로 고치면 달력과 오늘 탭이 어긋난다. 안경 HUD·「오토야」 답 일정 줄도 Google + 기록 캘린더(G2-1·H1-2, g2/hud-events.ts). 함정: records/ 아래 파일 이름·import 경로에 google 낱말을 쓰면 no-google.test 가 막는다(calendar-data.ts 로 피함) — docs/open-items.md G1-2 / 가계부 자산(G1-3): 계정 표 없이 거래에서 잔액을 센다(수입 → 결제 수단 +, 지출 → 결제 수단 −, 이체 → 범주 + · 결제 수단 −), 자산·부채는 잔액 부호로 — ledger-model.ts accountBalances. 함정: 나날로그 「기초 잔액」(자본)을 계정으로 세면 순자산이 0 이 된다 — nonAccountNames 로 뺌. 모모 기능을 옮기면 docs/migration.md §2.1 안 옮김 줄도 지워야 momo-coverage 시험이 통과한다 — ledger-assets.test.tsx, docs/open-items.md G1-3 / 그래프(G1-4): 운동 추이 records/workout/chart.tsx, 직접 만드는 앱 보기 records/custom/views.ts(chartViewsOf — views 를 너그럽게 읽어 막대·선·도넛만)+custom/chart.tsx, 색은 CSS 갈래 nlcu-c0~7(tokens.test 고정 색 0). 시험 함정: renderToStaticMarkup 은 `{값}{단위}` 사이에 `<!-- -->` 를 넣기도 안 넣기도 한다 — 정규식은 선택으로 — apps/web/src/records/charts.test.tsx, docs/open-items.md G1-4 / 직접 만드는 앱 보기(G2-2): 정의서 views 는 web custom/views.ts customViewsOf 한 곳에서 너그럽게 읽는다(모모 일곱 종류, 모두 합쳐 6개, 못 그리면 조용히 뺌). 그림·통계·잔디는 목록 위 카드 격자(chart.tsx CustomViews·summary.tsx), 목록·체크리스트·칸반·카드는 목록 자리(bodies.tsx CustomBody — 보기 고르기 + 「찾기」). 체크·칸반 옮기기는 custom-flow toggleCheck·moveToLane 으로 그 칸 하나만 PATCH(빈 열 = null). 함정: Segmented 단추도 role=radio aria-checked 를 써서 시험에서 aria-checked 를 셀 때는 role="checkbox" 를 붙여 셀 것 — apps/web/src/records/custom-views.test.tsx, docs/open-items.md G2-2
- [2026-12-08] 말 명령(U29): command/service.ts CommandService(서비스 "commands", modules/commands.ts — dispatch 뒤)·v36 command_runs. 「오토야」+승인 행동 선언 reversible(undo 있음, 함수면 payload 로 — reversibleFor; 참석자 있는 일정은 false) → 카드 없이 실행(decided_by wake·감사 로그 actor wake), 아니면 approvals.propose 카드. 규칙 파서 command/parse.ts 먼저, 못 읽으면 에이전트 「오토야」 턴(SendOptions.wake → ToolCtx.wake → InvokeDeps.wakeWrite). 결과 알림은 ctx.notify kind command + actions undo(post /api/commands/:id/undo) + glass(엔진 setGlass → G2Service.notice) — apps/core/src/modules/commands.test.ts, docs/open-items.md U29 / 카드 되비침(F1-5): 확인 카드로 간 명령의 command_runs 는 commands 모듈의 approval.updated 구독(reflectApproval)이 asked → done/failed. 승인 만료 판정은 repo 실제 시계라 시험의 만료는 approvals.close(…, "expired"). undoLast 30분 한도는 command_runs.created_at 기준 — apps/core/src/modules/commands.test.ts, docs/open-items.md F1-5 / 넓힘(G1-5): todos.done·todos.link·candidates.accept·drop·calendar_update_event(참석자 없음)·tasks_update_task·tasks_complete_task·claude_code.rename_session 도 reversible. 되돌리기 재료는 실행 결과 ref(JSON) 또는 propose 때 payload(앞 값). 함정: 앞 값을 payload 에 담는 행동은 옛 payload(앞 값 없음)를 reversible 에서 false 로. Google 일정 PATCH 는 start·end 안쪽 칸을 합치므로 종일 ↔ 시각 되돌리기는 안 쓰는 쪽을 null 로(calendarBefore). 반복 할 일 끝냄 되돌리기는 그 완료가 만든 다음 것만 지움(TodoStore.complete madeNext) — apps/core/src/modules/commands-reversible.test.ts, docs/open-items.md U29 「(넓힘, G1-5)」 / H2-1: parseCommand 끝 폴백은 기록 앱 말(일기·메모·가계부·식사·독서·여행·운동 기록)이 있고 할 일 말이 없으면 kind record(할 일로 새지 않음). 함정: takeDate 상대 날짜 규칙의 뒤 한글 lookahead (?![가-힣]) 가 「내일모레」를 막으므로 마감 조사(까지·안에·전에 등)는 그 lookahead 앞 선택 묶음 안에 둬야 「내일까지」가 읽힌다 — apps/core/src/command/parse.ts·parse.test.ts / H3-1: 반복 말 읽기는 parse.ts scanRepeat — 반복 말을 먼저 떼고 날짜·시각을 읽는다(「매주 월요일」이 마감 요일로 먼저 먹히지 않게), 매달 N일은 「N월 N일」 읽기보다 먼저 뗀다 — parse.test.ts, docs/open-items.md H3-1 / H3-2: 일정 읽기(service.ts read) = Google 도구 글 + 기록 캘린더(recordsOn 주입, 모듈에서 recordItemsIn) 합치기. Google 글은 덩이(첫 줄+들여쓴 줄)의 「M월 D일 (요) HH:MM」로 시작 순(못 읽으면 00:00 맨 앞) — describeEvent 첫 줄 모양을 바꾸면 googleBlockStart 도. 「Google 미연결」은 도구 오류 글 접두어 「Google 다시 연결 필요」 — connector.ts 오류 글을 바꾸면 mergeCalendarText 도 — modules/record-calendar-command.test.ts / H4-1: 목표 말 — 「목표」 낱말 + 넣기 끝맺음(또는 「목표로·목표는」) + 층 말 하나 → goal_add(승인 행동 plan.goal_add, reversible·undo = 목표 지우기, 알림에 세는 법 한 줄). 층 말 없음·끝맺음 없음·묻는 말·「기록해」면 null. 「할 일」 낱말·날짜·시각·기간 마감이 있으면 예전 길. 읽기의 날짜·기간 말(내일·이번 주·주말·이번 달)은 그대로 읽고 못 읽는 날짜 말(어제·지난주·N월)은 null — 「오늘」로 줄이지 않는다. 「이번 주 안에/까지」→ 그 주 일요일, 「이번 달 안에/말까지」→ 말일. 함정: 「목표」 꼴을 숫자 꼴 기록(parseLineByRules)·맨 끝 todo_add 보다 먼저 거르지 않으면 목표 말이 운동 기록이 되어 목표 진척을 부풀린다(O-04) — 새 기록·할 일 길은 goalOf 뒤에 — command/parse.ts goalOf·RE_RANGE_DUE·RE_READ_RANGE, parse.test.ts 「목표 말」, docs/open-items.md H4-1
- [2026-12-08] 브리핑·정리(U31): rhythm/briefing.ts BriefingService 가 rhythm 초안 제공자 — 띠는 draft(규칙 글, 모델 없음, final=0 은 2분마다 다시), 정한 시각은 compose(코치 턴 → briefings final=1). 코치 턴 otto.report 는 push:false(runtime SendOptions.push) — 푸시는 rhythm:<종류>:<날짜> 한 번만. 제안은 누를 때만 todos(source briefing, ref briefing:<id>:<번호>) — apps/core/src/modules/briefings.test.ts, docs/open-items.md U31 / 리듬 2(U32): modules/reviews.ts(briefings 뒤) — 주 중반은 스케줄러 초안 제공자를 감싸 midweek 만, 일정 전 준비는 RhythmScheduler.addTask + NotifyInput.at(예약 — deliver_at), 돌아보기는 v37 plan_reviews·goals.source(carried·shrunk)·from_goal_id, /api/plan/reviews. 고른 것은 바꿀 수 없음(409), 알게 된 것은 memory_facts(source_type plan_review) — apps/core/src/modules/reviews.test.ts, docs/open-items.md U32 / 계획 탭(U36): 웹 apps/web/src/plan/(데이터 plan-api.ts 한 곳, 셈 plan-model.ts, 몸 PlanBody·InterviewBody 는 상태 없는 부품, 단추 일 planActions·interviewActions). 탭 안 갈래는 plan-view.tsx PlanSpace(#/plan · #/plan/interview · #/plan/review/… — U36b 는 review 갈래만 바꿀 것). 목표 저장은 「맞아요」 때만 POST /plan/goals(measure 포함), 인터뷰 확정은 고친 칸 PATCH draft → confirm. 돌아보기 단추는 주·달 머리만(U32 API 가 week·month) — apps/web/src/plan/plan.test.tsx, docs/open-items.md U36 / 돌아보기 화면(U36b): plan/review-view.tsx 몸 ReviewBody 는 상태 없는 부품 + reviewActions(가짜 API 주입, 단추는 함수로 시험). 줄이기 입력 상태는 목표 id → 글 맵(키가 있으면 칸이 열림), 고른 것은 바꿀 수 없음(core 409) — apps/web/src/plan/review.test.tsx, docs/open-items.md U36b / 계획 고치기(F1-1): 고치기 칸은 plan-model EditState 하나(한 번에 한 목표), 보내는 몸 editPatch(바뀐 칸만). 글이 바뀌면 draft → 「맞아요」 뒤에만 PATCH, 지우기 두 번 누름, 인생 손 고침 PUT /api/plan/life(U36 「인터뷰로만」 뒤집음). GET /api/plan upcoming.year = 다음 해 목표(12월이거나 있을 때, 화면 Slot "nextYear"). 함정: 오늘 사다리(today/service.ts ladderLevels)는 levels 만 봐 다음 해 목표가 안 섞인다 — apps/web/src/plan/plan.test.tsx, apps/core/src/plan/store.test.ts, docs/open-items.md F1-1 / 함정: 세는 법 규칙에서 「쓰기」를 지출 낱말로 쓰면 「글 24편 쓰기」가 가계부로 잡힌다(규칙이 먼저 이겨 모델도 못 고침) — 지출은 금액·지출 낱말로만 — apps/core/src/plan/measure.ts, docs/open-items.md F1-2 / F3-1 함정: 브리핑·돌아보기 글에 목표 숫자를 넣을 땐 agg 를 본다 — 합 목표에 「번」「오늘 한 번」을 쓰면 「7.6번 남았어요」, 남은 양은 뺄셈 꼬리(7.600000000000001)가 붙으므로 rhythm/amount.ts amountKind·withUnit·fmtAmount(소수 한 자리 반올림)를 쓴다 — apps/core/src/rhythm/amount.ts, docs/open-items.md F3-1 / G1-6: 횟수 목표 글은 amountKind(m).word(SOURCES 세는 말), 받침 없는 단위(km·개)만 topicParticle/toParticle 이 는·로, 목표 문장 뒤 조사는 topicMark(g2/schedule.ts) — apps/core/src/rhythm/review.test.ts, docs/open-items.md G1-6 / 기록 캘린더 일정(G2-1): 펼침은 apps/core/src/records/calendar-items.ts 한 곳 — 오늘 탭·아침 브리핑·일정 전 준비가 같이 쓰고, 새 입구(안경 HUD 등)도 여기를 쓴다(calendar-repeat 규칙 다시 쓰지 말 것). Google 이 실패해도 기록 일정이 있으면 그것만(둘 다 없을 때만 오류). 함정: 일정 전 준비 기록 일정 id 는 `record-<번호>-<번 시작일>` — 번호만 쓰면 반복의 지난 번이 같은 id 라 지난 회의록 찾기에서 빠진다. 함정: 일정 전 준비 창(지금~35분)은 자정을 넘을 수 있어 한국 날짜 양 끝을 모두 펼치고(recordItemsIn), 여러 날 시각 일정은 (id, 시작)으로 한 번만 — apps/core/src/modules/record-calendar-rhythm.test.ts, docs/open-items.md G2-1
- [2026-12-08] 오늘 탭(U35a): core modules/today.ts(commands 뒤) TodayService 가 /api/today 한 장 {strip, ladder, board, events, g2, errors} — 느린 칸(띠·보고판·Google 일정)은 today/slot.ts Slot(받아 둔 값 먼저, 모모 NOTES 36행), 칸마다 따로 실패해도 200. 저녁 띠의 후보·기록 빈 곳은 부를 때마다 새로. 웹 apps/web/src/today/(데이터 today-api.ts 한 곳, 몸 TodayBody 는 상태 없는 부품, 단추 일 todayActions), 돌아보기 주소 #/plan/review/<level>/<시작일> — apps/core/src/modules/today.test.ts·apps/web/src/today/today.test.tsx, docs/open-items.md U35a / 오늘 할 일 줄 동작(U35b): 할 일 칸은 today/todo-view.tsx TodoBlock(상태 없음 — TodoPane·펼침 열쇠 todo:candidates·todo:done 을 prop), 단추 일은 todoActions(시험은 가짜 fetch 로 실제 todosApi·candidatesApi). 후보함 펼침은 공용 candidates/candidate-box.tsx(U44 가 다시 씀). 함정: 편집 시트 PATCH 칸은 core 이름 repeat·remindAt(표 칸 repeat_rule·remind_at 이 아님 — TodoFields 가 strict 라 snake_case 는 400). 시트 안 「묶기」는 초안에도 넣어야 저장이 묶은 것을 되돌리지 않는다 — apps/web/src/today/todo.test.tsx, docs/open-items.md U35b / F2-5: 띠 바꾸기 `/api/today?strip=` 은 요청마다 값(서버 기억 없음), 웹은 stripPick ref 로 들고 reload 가 읽음(onError 는 ref — TabScreen 함정, 의존에 넣지 않음). 띠 Slot 은 `kind:day` 마다 map(하나면 바꿀 때마다 받아 둔 값을 버림), 날이 바뀌면 지난 날 것 비움 — docs/open-items.md F2-5
- [2026-12-08] 결정(G3-1): 돌아보기는 기간 마지막 날(한국 날짜, 주 일요일·달 말일) 전이면 중간 보기 — review.early·daysLeft(지금 날짜로 매번 셈, 저장 초안 칸 아님), 권함·다음 목표 제안·알게 된 것 없음, 고르기·알게 된 것 저장·끝내기 409. GET /api/plan/reviews 의 pending 은 안 끝낸 바로 앞 주·달(줄이 있거나 목표가 있던 기간만, 지금 연 기간 뺌). 함정: 돌아보기 시험은 시계를 마지막 날(일요일·말일)에 두어야 고르기·끝내기가 된다 — apps/core/src/modules/reviews.test.ts 「G3-1」, docs/open-items.md G3-1
- [2026-12-08] 열린 화면 다시 읽기(G3-2): core 자료 변경(todos·plan·records·records.line·command.run·candidates)은 App 이 window "otto:data" 로 알리고(replay 뺌), 화면은 live-data.ts liveRefresh(400ms 묶음·읽는 중이면 뒤로·busy 면 미룸·visibilitychange)로 받는다. 새 화면은 TODAY_LIVE·PLAN_LIVE·RECORDS_LIVE 처럼 받는 목록 한 줄 + liveRefresh, 기록 앱은 useAppRows 가 자동(recordsEventFor 로 그 앱만) — apps/web/src/live-data.test.ts, docs/open-items.md G3-2
- [2026-12-08] 결정·함정(G3-3): 할 일 remindAt 기본: TodoStore.create 가 dueDate+dueTime 이 있고 remindAt 이 undefined 면 그 KST 정각으로 잡는다. null 명시 = 알림 없음. 새 입구(가져오기 등 옛 자료)를 만들 땐 remindAt:null 을 명시할 것(안 그러면 한꺼번에 알림). update 는 remindAt 이 옛 마감 시각과 같을 때만 따라 옮긴다. — apps/core/src/todos/store.ts·store.test.ts, docs/open-items.md G3-3
- [2026-12-08] 목표 세는 법 돈 방향(H2-2): 저축·비상금·잔액·투자 꼴은 규칙 check(지출 합 금지, 모델에도 안 넘김), 수입·벌기는 source income(가계부 kind=income), 지출 합은 방향 말 없으면 atMost(예산). 이미 저장된 목표는 그대로. 함정: 「모으기」만으로 저축으로 보면 「책 모으기」가 check — 모으·모아는 금액·「돈」과 함께일 때만 — apps/core/src/plan/measure.ts savingLike·sourceOf, plan/measure.test.ts / 세는 법 light 모델(H2-2): plan/measure-model.ts sdkMeasureModel(sdkLineModel 꼴), source 목록은 SOURCES 레지스트리 about·sumFields 에서(규칙 복사 금지), 붙임은 modules/plan.ts measureModelFor — 열쇠 있고 OTTO_TEST_MODE 아닐 때만. 새 source 는 SOURCES 한 칸(about·sumFields 포함)+SOURCE_IDS+웹 plan-api SourceId — docs/open-items.md H2-2

## 함정
- [2026-12-08] 함정: pnpm test 는 --workspace-concurrency=1 로(모모에서 병렬이면 무거운 시험이 시간 넘김) — 모모 NOTES 30행, package.json scripts.test
- [2026-12-14] 결정: 저장소 공개(Grok for Builders 신청) 전에 개인 정보를 기록에서 지웠다. 이름·계정 id·학원 이름을 git filter-repo --replace-text/--replace-message 로 바꿔(파일·메시지 모두) 새 kimt86/otto 에 올리고, 옛 저장소는 kimt86/otto-archive-private(비공개)로 이름만 바꿔 남겼다(force push 대신 — GitHub 는 force push 뒤에도 옛 커밋을 해시로 보여 줄 수 있다). 커밋 해시가 모두 바뀌어 문서·NOTES 의 옛 해시는 archive 저장소에서만 찾을 수 있다. 작성자 「서풍월」은 사용자가 익명이라 둠. 옛 기록 위의 로컬 브랜치·worktree(redesign/*·worktree-*)를 새 master 에 합치거나 올리면 지운 정보가 되살아난다.
- [2026-12-14] 결정: scripts/check-secrets.mjs 가 비밀값과 함께 개인 메일(가짜 me@·other@·user@ 등 빼고)·휴대폰 번호(가짜 010-1234-5678 빼고)·개인 낱말을 막는다. 개인 낱말 목록은 저장소 밖 ~/.config/otto/private-words.txt(목록 자체가 개인 정보). .githooks/pre-commit(스테이징 파일)·commit-msg(메시지)가 돌리고, 켜기는 git config core.hooksPath .githooks(clone 마다). 공개 전 전체 점검은 --tracked. 한글 이름 파일은 -z 로 이제 읽는다(옛 함정 해소). 걸리면 값은 내지 않고 종류·개수만 낸다.
- [2026-12-08] 함정: scripts/·apps/** 에 launchctl 등록·로드 줄(또는 "launchctl" 인자)을 쓰면 repo-rules.test 가 실패한다. 허용은 apps/relay/src/install.ts 의 「launchctl 허용 시작~끝」 주석 구간 하나(U07) 시험 자료 글자에 있어도 실패하니 검사용 글자는 조각을 이어 만들 것(U49) — apps/core/src/repo-rules.test.ts
- [2026-12-08] 함정: agent 모듈의 런타임·소식 줄은 처음 쓸 때 만든다 — 다른 모듈 setup 에서 agent.core() 를 부르면 그 뒤 등록한 도구 안내가 교대 해시에 빠진다. setup 에서는 tools.registerTools 만 — apps/core/src/modules/agent.ts
- [2026-12-08] 함정: 모모 자료 값(kv momo.*·momo_shifts·data/momo-uploads·said_by 사용자 값)은 이어받기 때문에 이름을 바꾸지 않는다. 새로 쓰는 이벤트·감사 로그만 otto.* — docs/open-items.md U04 / F1-8: 문자열 리터럴 안 「모모」는 apps/core/src/momo-name.test.ts 허용 목록 밖에 없어야 한다(새 글은 OTTO). 모델 지시문의 사용자 이름은 아래 F2-1 줄. Drive 회의록 폴더 이름 특례(OTTO↔옛 모모 회의록)와 minutes 보내기 길은 F2-3 에서 없앰 — drive_create_file 은 folder_id 로만 폴더를 정한다. 안경 환경 변수는 VITE_OTTO_G2_* 먼저, 옛 VITE_MOMO_* 도 받음 — apps/g2/src/otto-config.test.ts
- [2026-12-08] 결정·함정(F2-1): 모델 지시문의 주인 이름·신상은 코드에 박지 않는다 — 지시는 owner 를 받는 함수(recallSystem·findSystem·personPrompt·recapSystem·notesSystem·phrasesSystem·questionSystem·keypointSystem·gateSystem·answerSystem·curiousSystem·summarySystem, 기본 「사용자」, 조사는 g2/josa.ts withSubject), 이름 cfg.ownerName(OTTO_OWNER_NAME)·신상 cfg.ownerProfile(OTTO_OWNER_PROFILE, 비면 지시에서 빠짐), 넘기는 곳 modules/g2.ts(→ G2Service)·talks.ts·cc.ts. 지시 상수(KEYPOINT_SYSTEM 등)를 다시 만들지 말 것(운영이 기본값 상수를 쓰면 이름이 안 들어감 — SUMMARY_SYSTEM 만 기본값 꼴). 실제 이름은 문자열·템플릿·정규식 리터럴과 시험 파일 어디에도 두지 않는다(owner-name.test.ts 가 해시로 잡음 — 이름 글자를 시험에 넣지 말 것, 시험 자료는 「가짜민준」). 운영: 바꿔치기 전 .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 을 채운다 — apps/core/src/owner-name.test.ts, docs/open-items.md F2-1 / F3-3: 이름 규칙 시험은 시험 아닌 소스의 주석·.md·.css·저장소 맨 위 .md 까지 본다(docs/ 는 범위 밖) — 주석 이력에는 이름 대신 「사용자」
- [2026-12-08] relay 규약(U06): zod 는 모르는 칸을 조용히 버리므로 새 칸은 hello caps 로 알린 때만 보낸다(모모 NOTES 17행). g2 그림 칸은 4개까지(MAX_IMAGES), 사용자 저장소 안 .momo/ 폴더 이름은 이어받기 위해 그대로 — packages/shared/src/relay.test.ts, g2-layout.test.ts, docs/open-items.md U06 / 함정(H1-2): 안경 HUD 일정 — g2 모듈은 google·records 보다 먼저 등록돼 setup 에서 서비스를 못 잡는다 — g2/hud-events.ts hudEventsSource 가 부를 때마다 services.get. HUD 받는 창은 8일이 아니라 SCHEDULE_DAYS+1(61일)이라 반복 기록 일정이 그만큼 펼쳐진다. 시험은 modules/record-calendar-hud.test.ts(Google 만 가짜 Services 로 감쌈). docs/open-items.md H1-2
- [2026-12-08] 함정: 모모 마이그레이션은 26개(계획의 25 아님). db.test 는 MOMO_MIGRATIONS(26)까지 = 모모 고정본만 본다(길이 고정 시험 없음). 병렬 단위가 같은 번호를 쓰면 합칠 때 합친 순서로 다시 줄 세움(W1: v27 projects, v28 records / W2: v29 todos, v30 workout·custom, v31 vault·photos / W3: v32 plan goals, v33 candidates·listen_meetings / W5: v34 notifications / W6: v35 briefings, v36 command_runs / W7: v37 plan_reviews·goals.source). core.test 의 /api/status modules 는 MODULES 에서 뽑는다(U45), 새 기록 앱은 modules/records.test 의 앱 목록에도 더할 것 — apps/core/src/db/db.test.ts·core.test.ts
- [2026-12-08] 함정(G1-7): process.getActiveResourcesInfo() 는 unref 타이머를 안 센다 — 남은 타이머는 전역 setInterval·setTimeout 을 감싸 셈(trackTimers). stop 은 setTimeout 첫 실행 타이머도 치울 것(AccountService 첫 cswap 읽기 고침). videos·drafts·g2·retention 은 process.env 를 직접 읽어 vi.stubEnv 로 같이 건다. g2 HUD 날씨는 30초 뒤 기기 없이도 Open-Meteo 를 부름(끄는 env 없음) — apps/core/src/core-background.test.ts, accounts.ts
- [2026-12-08] 함정: RecordStore.deleteByLine 은 레지스트리 앱만 지운다 — 한 줄 되돌리기(U28)는 CustomStore.deleteByLine 도 불러야 한다. Hono 시험 요청 머리에 한글을 넣으면 ByteString 오류 — apps/core/src/records/custom.ts / 함정(H1-1): 운동은 말 한 줄과 워치(/ingest/health) 두 길로 같은 한 번이 들어온다 — 새 운동 줄을 만드는 길을 더할 때는 findWorkoutTwin(같은 날·kind, 거리 10%·시간 20%, 웨이트 그날 하나, body 안 함)을 거쳐 한 줄에 맞추고 빈 칸만 채운다(안 그러면 주 목표 「운동 N번」이 부푼다). 손 줄과 합친 줄은 source manual 로 남아 재전송 때도 빈 칸만 채우고, 한 줄이 워치 줄에 맞춘 것은 parsed_json.matched 로 되돌린다(워치 줄은 안 지움) — apps/core/src/records/workout.ts·health.ts·line.ts, workout-twin.test.ts, docs/open-items.md H1-1
- [2026-12-08] 함정: apps/web 시험에는 DOM 이 없다 — 훅 부품은 renderToStaticMarkup 첫 그리기만, 단추 일은 함수로 떼어 시험, SSE 는 fetch 를 ReadableStream 응답으로. 말풍선 모양은 chat-parts.css 하나(U41 이 cc-screen.css 옮길 때 겹치는 규칙 뺄 것) — apps/web/src/chat-sheet.test.tsx·chat-parts.css / U37b: 화면 시험은 DOM 이 없다 → 몸을 상태 없는 컴포넌트(LedgerBody·DiaryFeed·CalendarBody·MemoBoard, 처음 값을 prop 으로)로 빼 정적 그림으로 보고, 단추 일은 app-flow 함수를 부른다. test-fake-api REGISTRY 칸이 실제 core 보다 적으면 rowOf 가 그 칸 값을 버린다(메모 tags·color 가 안 보였음) — 화면이 쓰는 칸은 가짜 레지스트리에도 둘 것. / F1-7: 건강 입구 토큰 값은 POST 답에서 한 번만 — 화면은 컴포넌트 state 에만 두고 localStorage·console 에 안 쓴다(settings-health.test 가 막음). 다시 만들면 옛 토큰이 바로 끊기므로 확인을 한 번 거친다. / F3-2: --accent-text 는 꽉 찬 강조 바탕 위 글자 전용, 바탕 없는 글자색(링크·딱지·강조 줄)은 --accent-ink — apps/web/src/tokens.test.ts 가 지킴
- [2026-12-08] 함정: 시험에서 todos.goal_id·project_goal_tags 에 아무 id 를 넣으면 실패 — plan/fake-goal.ts insertFakeGoal 먼저. 독서 「권수」는 완독일(finished)로 셈(RecordStore.aggregate 는 started). findWhen 은 「오늘」만·같은 요일을 vague 로 뺌 — 후보 날짜는 vague 이면서 오늘인 것만 받음 — apps/core/src/plan/measure.ts·candidates/store.ts / F2-2: plan 진척 글(progress.text)은 plan/measure.ts progressText 한 곳 — today·briefing·review 가 그대로 쓰므로 단위는 여기서만(횟수는 단위 없는 「3/4」 유지). workout sum 은 RecordStore.aggregate 의 summable 칸(distanceM·durationS)을 kind 별로 불러 더함(몸 kind 는 빠짐) — apps/core/src/plan/measure.ts, docs/open-items.md F2-2
- [2026-12-08] 함정: /api 아래 모듈 Hono 는 붙인 순서대로 잡힌다 — records 의 /records/:app 이 뒤 모듈의 /records/line 을 앱 이름으로 받는다. /records/ 아래 새 경로는 records 모듈이 recordRoutes(…, first) 로 맨 앞에 붙이고 RESERVED 에 더할 것. 여러 기록을 한 트랜잭션으로 묶지 말 것(WorkoutStore.writeSets 가 BEGIN). web CSS 새 글자 크기·모서리는 토큰(--fs-*·--r-*)만 — tokens.test 가 직접 값을 셈 — apps/core/src/modules/records.ts, apps/web/src/tokens.test.ts
- [2026-12-08] 함정: PushService.attach 는 없앴다 — 바탕 이벤트 푸시는 엔진 inputFor 가 push.messageFor 로 받아 live my_turn 으로. otto.report 를 push.messageFor 에 다시 넣으면 두 번 울린다. buildCore 시험 시계는 CoreOptions.now — apps/core/src/core.ts, apps/core/src/modules/rhythm.test.ts / 함정: 새 리듬 제공자를 setDraftProvider 로 갈아 끼우면 앞 제공자(U31 브리핑)가 사라진다 — 감싸서 넘길 것(modules/reviews.ts). U31 briefings.test 의 review.draft null 기대는 U32 에서 요약으로 바뀜 — apps/core/src/modules/briefings.test.ts
- [2026-12-08] 함정: 한 줄 갈라 넣기 POST /api/records/line 의 422(못 알아들음)는 결과다 — api.ts call 로 부르면 「요청 실패 (422)」 오류가 된다. records-api.ts sendLine 이 fetch 를 바로 읽는다 — apps/web/src/records/line-input.test.tsx / 시키기 API 의 404 similar·409 needs_choice 도 결과라 projects-api.ts dispatchTo 가 fetch 를 바로 읽는다(U42b) / U39 기록 탭 4(보관함·사진·직접 만드는 앱): 보관함 값은 「보기」를 누를 때만 reveal API(읽을 때마다 감사 vault.read), 받은 값은 상태에 20초만. 고치기·복사도 reveal 을 부르니 읽기 감사가 남는다. 함정: 웹 `call()` 은 503 을 모두 「서버에 안 닿음」으로 바꿔서 보관함의 열쇠 없음(503 vault_unavailable)은 extra-api.ts vaultCall 이 fetch 를 직접 읽어야 안내 글을 띄운다 — 보관함 API 를 call() 로 부르면 안내가 사라진다. 직접 만드는 앱 정의 저장은 있던 칸을 뺄 수 없어(core) 화면에서 빠진 칸은 hidden 으로 되돌려 보낸다 · 정의의 모르는 열쇠(icon·hue·views·ai)는 spread 로 보존 — buildSpec 이 base 를 spread 하지 않으면 가져온 정의의 views 가 사라진다. 직접 만드는 앱 줄 사진 붙이기는 core photos 가 custom 을 unknown_app 으로 거절해서 화면에서 뺐다. — apps/web/src/records/extra-api.ts·extra-screens.test.tsx, docs/open-items.md U39
- [2026-12-08] 함정: 새 쓰기 행동을 「오토야」로 바로 실행하려면 approvals.register 에 reversible:true + undo 를 함께(없으면 되돌릴 수 없는 것으로 보아 카드). 되돌리기에 쓸 ID 는 execute 결과 ref 에 담을 것(일정·할 일 만들기는 ref = 만든 ID) — apps/core/src/approvals/service.ts, connectors/google/src/actions.ts
- [2026-12-08] 함정: todos·plan·candidates 저장소는 core 시계(ctx.now)를 받아야 한다 — 안 받으면 buildCore 시계를 고정한 시험에서 「오늘 끝낸 할 일」(done_at)·주 목표 기간이 실제 날짜로 찍혀 저녁 정리 재료가 빈다 — apps/core/src/modules/todos.ts·plan.ts·candidates.ts / 함정: MODULES 는 process.env 를 읽어 buildCore 의 env 가 모듈 기본값에 안 닿는다 — 영상 글 폴더 기본 ~/video-blog 의 실제 글이 돌아보기 기록 수에 섞였다(W9). core 시험은 src/test-setup.ts 가 OTTO_VIDEO_BLOG_DIR 를 임시 폴더로, 홈을 읽는 새 기본값도 거기에 — apps/core/vitest.config.ts
- [2026-12-08] 함정: 화면의 다시 읽기를 이벤트마다 바로 부르면 「오토야」 명령 하나(todos.changed·command.run·candidates.changed)에 세 번 읽고, 누르는 중인 낙관적 변경을 옛 응답이 덮을 수 있다 — 묶음·busy 미룸 + todayLoader seq 로 막는다. 시험은 DOM 이 없어 todayLive·planLive·recordsLive 를 가짜 EventTarget·손 타이머(test-timers.ts)로 부른다 — apps/web/src/today/today.test.tsx·plan/plan.test.tsx·records/live.test.tsx
- [2026-12-08] 함정(H3-3): docs/report.md 시험 총합은 표의 패키지 숫자 합과 같아야 한다 — 숫자를 고칠 때(advisor 고침이 시험을 더할 때도, H4-4) 머리 줄·표·재실행 줄·CURRENT 요약·open-items 줄 수(wc -l)를 같은 커밋에서 함께 고친다 — docs/report.md, pnpm -r --workspace-concurrency=1 test

## D2-9 다듬기 (2026-12-09)
- 함정: App.tsx 의 `.tabscreen` 은 옛 legacy.css 에서 padding 20px 16px · max-width 640 을 받았고, shell.css 의 `.shell-screen > :first-child{padding-right:44px}` 까지 겹쳐 「나와 OTTO」 본문 칸이 390px 폰에서 282px(왼 40·오른 68)였다. 새 지면(.d-page)이 좌우 24 를 맡으므로 화면마다 `.tabscreen.tabscreen--<탭>` 의 padding 을 0 !important 로 걷는다(today·settings). legacy.css 를 지운 뒤에는 옛 padding 은 없지만 shell.css 의 44px 는 남는다.
- legacy.css 를 지울 때: 화면 코드의 문자열에 나오는 클래스만 남기는 postcss 추림(약 1,040줄) → 옛 변수를 토큰 값으로 풀어 쓰는 화면 CSS 옆으로 옮김. 남긴 규칙 확인은 오늘·계획·기록·작업실(목록·맡긴 일·사용량·아티팩트·세션 넓은 화면)·들은 것·설정 스크린샷으로 했다.
- 하루 접기: 긴 하루 줄(1,100px)을 제 가운데로 접으면 그 점이 화면 밖이라 빈 화면만 보였다. 접는 선을 「보이는 부분의 위쪽」으로 잡고, 접히는 뒤 절반에 날 머리 장을 그 선에서 띄워야 빈 구간이 없다.
- 미리 보기 core 는 OTTO_SECRETS=keychain 이라 fake-cswap 경로를 안 쓴다 — 가짜 사용량은 데이터 폴더의 demo-accounts.json 으로(demo-relay.json 과 같은 꼴).

## 스크린샷 함정 — 서비스 워커(2026-12-09, J1-4 다듬기)
- CDP 로 찍을 때 같은 user-data-dir 를 다시 쓰면 서비스 워커가 옛 번들을 내준다(「새 버전이 있어요」 띠가 뜨고 고친 것이 안 보임). `Network.setBypassServiceWorker {bypass:true}` + `Network.setCacheDisabled` 를 켜고 찍는다.
- `captureBeyondViewport` 로 창보다 긴 자리를 찍으면 넓은 화면(1440)에서 같은 화면이 바둑판으로 겹쳐 찍힐 때가 있다(본문 단이 따로 굴러서 — 가설). 창 높이를 늘려 찍는다.

## J5-1 다듬기 — 물음 꼴 판정은 한 곳(2026-12-09)
- 함정: core parse.ts 와 web route-line.ts 가 물음 말끝을 따로 적어 어긋났다. web 에 「했나·었나·나요」가 없어 기록 자리(기본 칩 적기)에서 「오늘 운동 했나」가 POST /api/records/line 으로 흘러 운동 기록이 생겼다. 주석은 「같은 뜻」이라 적혀 있었다.
- 지금: packages/shared/src/ask.ts isQuestion 하나를 core(명령 규칙·POST /api/records/line)와 web 이 같이 쓴다. records/line 은 물음 꼴이면 force 없이 422 question(둘째 겹).

## C1-1 — 모모 data/voice 가 바꿔치기 때 빠졌다(2026-12-10)
- 함정: 이어받기 DATA_DIRS 는 migration.md §4.3 목록(+U46 기본값)만 보고 정해, OTTO 코드가 실제로 읽는 data/ 폴더(g2/voices.ts → <data>/voice)를 대조하지 않았다. 바꿔치기 뒤 목소리 샘플 138개·이름 87개가 「들은 것 → 목소리」에서 사라졌다.
- 고침: 백업 ~/otto-cutover/momo-data-20261210-0021/voice 를 data/voice 로 복사(파일 142개, cp -Rn, DB 안 건드림 — 그래도 otto-before-voice-0212.db 백업). DATA_DIRS 에 voice. VoiceSamples 는 요청마다 파일을 읽어 core 재시작 없이 바로 보인다.
- 모모 data 의 samples·model-eval·backups 는 OTTO 코드가 읽지 않는다(grep: "samples" 는 voice/samples 뿐, backups 는 OTTO 가 제 것을 새로 씀). 옮기지 않음.
- 새 data/ 폴더를 읽는 코드를 넣으면 DATA_DIRS 와 cutover.md 4절도 본다(cutover-doc 시험이 4절 목록 ⊇ DATA_DIRS 를 확인).

## C1-2 — 화면 첫 그림 2초: cc.sessions() 의 모델 집계가 세션 수만큼 돌았다(2026-12-10)
- 원인(CPU 프로파일): TokenStore.lastModels(cc_tokens 14일치 GROUP BY, 운영 4만 줄에 한 번 약 30ms)가 cc.sessions()/cc.session() 부를 때마다 돈다. ProjectsService.syncAll → 세션마다 observe → joinSplit 이 cc.sessions() 를 다시 불러 세션 21개면 한 요청에 20여 번. 브리핑 myTurn 은 세션마다 cc.session() 으로 같은 집계를 다시 돌려 2분(PREVIEW_TTL_MS)마다 /api/today 가 0.35~0.5초 튀었다.
- 고침: members/syncAll 이 세션 목록을 한 번 읽어 observe·joinSplit 에 넘긴다. CcService.models() 가 lastModels 를 3초(MODEL_CACHE_MS) 받아 둔다(앱에서 바꾼 모델은 switched 를 먼저 보니 바로 보인다). 인덱스는 안 더함(받아 두기로 충분).
- 측정(운영 DB 사본 시험 서버, 세션 21개): /api/projects 2.4초 → 8.5~9.3ms(첫 번째 뺀 5번). /api/today 8초 간격 17번(첫 번째 뺀) 2.8~64.8ms, 2분 넘게 튐 없음. #/today 작업실 카드가 navigation 뒤 205~224ms.
- 함정: 시험 commands.test.ts·record-calendar-command.test.ts 4개가 8ffbb86(Google 다시 부름 1·2·4·8초) 뒤로 5초 시간 초과로 실패한다 — 이 고침 전에도 같다(git stash 로 확인).

## C1-3 가져온 줄의 시각 00:53 · 지난 줄 있는 렌즈의 「아직 없어요」 (2026-12-10)
- 측정: 운영 rec_ledger 11,258줄의 created_at 이 모두 2026-12-09T15:53Z(가져오기 시각). 마지막 날짜 가계부 2026-10-26, 운동 2026-08-24.
- 고침(웹만): 렌즈 줄 시각은 kit/data.ts sameDayTime — 만든 날(이 기기 날짜)이 기록 날짜와 같을 때만(돈·몸·먹은 것). base-lenses timeOf·글·내가 만든 렌즈는 이미 같은 규칙이었다.
- 대표 자리 구간(지난달 1일~오늘)이 비면 book.tsx useLastDate 가 그 앞 마지막 날짜를 찾아 「요즘 N주에는 … 줄이 없어요 · 마지막 M월 D일」(예시 줄 뺌). LensDef.latest(돈·몸·먹은 것: /api/records/<앱>?to=…&limit=1 한 줄), 없으면 한 해를 읽는다.
- 함정(가설, 안 고침): 운영 DB 사본 시험 서버 1440px 몸 렌즈에서 /api/records/workout?from&to 한 번이 22.9초·7.6초 걸려 대표 자리가 15초 넘게 기다림으로 보였다. 같은 요청을 다음에 부르면 1~2ms. 넓은 화면에서 동시에 도는 다른 읽기가 core 를 붙잡은 것으로 보인다.

## C1-4 Google 다시 부르기가 사람 앞 길을 15초 붙잡음 (2026-12-10)
- 측정: 8ffbb86 뒤 `pnpm -r --workspace-concurrency=1 test` exit 1 — apps/core 1970개 중 4개 TestTimeoutError 5000ms(가짜 Google 500 을 흉내 내는 말 명령·카드 실행 시험).
- 까닭: GoogleApi 가 429·5xx 에 1·2·4·8초(합 15초) 기다려 다시 불렀다. 운영에서도 Google 5xx 때 말 명령·확인 카드 실행이 15초 뒤에야 failed.
- 고침: GoogleApi 넷째 인자 retryDelaysMs(기본 RETRY_DELAYS_MS 1·2·4·8초 — 일괄 가져오기용). core GoogleConnector 는 모두 INTERACTIVE_RETRY_DELAYS_MS(0.25·0.75초, 합 1초)를 쓴다. 시험은 5xx 때 3초 안에 failed 인지 본다.
- 함정(가설, 안 고침): 일정 만들기 같은 POST 도 5xx 에 다시 부른다. Google 이 실제로는 만들고 5xx 를 돌려준 경우 같은 일정이 두 번 생길 수 있다.

## C2-1 — 지난 대화의 에이전트 세션 기록(claude-config)이 바꿔치기 때 빠졌다(2026-12-10)
- 측정: 운영 threads 중 `sdk_session_started=1` 21개(03:26 기준), 그 `<sdk_session_id>.jsonl` 이 OTTO `data/claude-config/projects/-Users-akadia-Projects-otto-data-agent-workdir/` 에 0개, 백업 `~/otto-cutover/momo-data-20261210-0021/claude-config/projects/-Users-akadia-Projects-momo-data-agent-workdir/` 에 21개.
- 함정: Claude Code 는 세션 기록을 **cwd 이름의 프로젝트 폴더**(`/` 등 영숫자 밖 글자 → `-`)에서 찾는다. data 폴더가 momo → otto 로 바뀌면 같은 파일이어도 다른 폴더라 못 찾는다. 이어받기가 data/ 를 옮겨도 claude-config 는 DATA_DIRS 밖이라 빠졌다.
- 실패 모양(SDK 0.3.300, API 호출 전): stderr `No conversation found with session ID: <id>` → result `error_during_execution`(errors 에 같은 글) → query 가 `Claude Code returned an error result: …` 로 던짐. `claude --resume <id> -p` 는 exit 1.
- 고침: 21개를 `cp -n -p` 로 복사(cmp 21/21 같음, DB 는 안 고침). 사본 설정 폴더 + cwd=OTTO agent-workdir 에서 12/7 대화 1개를 `--resume` → 「No conversation found」 대신 「Not logged in」(토큰을 안 줘서 — 세션 찾기는 통과). 이어받기(run.ts 6b)는 threads 가 가리키는 파일만 옮긴다.
- 안전망: runtime 이 이 글로 끝난 턴(답 글 없음)을 만나면 thread 를 새 SDK 세션 id 로 바꾸고(감사 `agent.resume_missing`), DB 최근 원문(recentTail)을 씨앗으로 같은 턴을 한 번 다시 보낸다. 실패 이벤트는 저장하지 않는다.
- 함정 2: 옛 jsonl 을 OTTO 폴더에 넣으면 토큰 읽기(AgentTokenReader, 35일 안 수정 파일)가 모모 때 이미 「모모」 호스트로 센 응답을 「OTTO」로 또 센다 → `-p` 로 수정 시각을 지키고, 읽기 쪽에서 「모모」에 같은 msg_id 가 있으면 뺀다(TokenStore.withoutLegacy).
- 실제로 걸렸다: 파일을 먼저 복사하고 배포를 나중에 해서, 그 사이 옛 core 의 토큰 읽기가 cc_tokens 에 호스트 「OTTO」 133줄(2026-11-04~12-07, input+cache_write+output 1,365,365)을 겹쳐 넣었다. 행 지우기는 하지 않았다 — 지우려면(사용자 확인 뒤) `DELETE FROM cc_tokens WHERE host='OTTO' AND msg_id IN (SELECT msg_id FROM cc_tokens WHERE host='모모')`. 다음부터는 읽기 쪽 고침을 먼저 배포하고 파일을 옮긴다.

## C3-1 — 운영 계정 목록이 자리표시자였다(2026-12-10)
- 측정: 바꿔치기 뒤 `config/accounts.json` 은 acct-a·b·c@example.com 그대로였다(U10 「바꿔치기 날 사용자가 고친다」가 runbook 단계로 없었다). 시험 서버 계정 화면에 「acct-a@example.com」. Keychain 은 실제 id 로 만든 otto-* 항목 3개가 이미 있었다(이름만 확인).
- 고침: core 는 `config/accounts.local.json`(.gitignore, 실제 목록)이 있으면 그것을, 없으면 `config/accounts.json` 을 읽는다(resolveAccountsFile). `OTTO_ACCOUNTS_FILE` 이 있으면 그것이 먼저. 로컬 파일은 `scripts/cutover/make-accounts-local.mjs` 로 모모 설정에서 만든다.
- 확인한 가설: kv `account.*`·cc_limit_samples 는 처음부터 실제 id 를 썼다(자리표시자 0줄) → DB 고침 없음. `~/.otto-relay/account` 는 없어 첫 계정(= auto primary)이 지금 계정이다.
- 함정: 시험(vitest)과 미리 보기도 기본 경로를 읽으므로 로컬 파일이 생기면 실제 계정이 섞이고 acct-* 를 기대하는 시험이 깨진다(account-auto 4개가 실제로 깨졌다). core 시험은 test-setup 이 `process.env.OTTO_ACCOUNTS_FILE` 을 자리표시자로 가두고(시험 env 를 따로 넘겨도 모듈이 process.env 를 본다), 미리 보기 폴더(demo-accounts.json 있음)는 자리표시자를 읽는다.
- 되돌리기: `config/accounts.local.json` 을 치우고 kickstart 하면 예전처럼 자리표시자를 읽는다.


## 2026-12-10 모모 나날로그 초안 → 일기
- scripts/cutover/import-momo-drafts.mjs(본체 momo-drafts/run.ts, 기본 dry-run·--apply): kv `nanalog.draft:<날짜>` 중 '일기' 행이 있는 날은 쓰지 않고 rec_diary 와 본문만 대 본다. 없는 날은 회의록·액션 아이템·일정 후보·확인 필요 메모를 절로 묶어 일기 한 줄(ext_id `momo-draft:<날짜>`, 태그 「모모 초안」, created_at = 초안 createdAt). status 'removed' 는 뺀다.
- 함정: 초안 일기 행의 날짜 칸은 시트 일련번호(숫자)일 수 있고, 본문 칸·body.text 가 모두 빈 행이 있다(2026-10-29) — 그때는 제목만 대 본다.
- 2단계(같은 스크립트): status 'new' 인 사용자 앱 행(회의록·액션 아이템)은 이름이 「앱 · 탭」인 직접 만드는 앱에도 넣는다. 칸은 앱 정의 cols 를 시트 머리 이름으로 찾고, doc 칸은 body.text, 빈 칸은 뺀다 — nanalog 가져오기로 들어온 written 행과 같은 꼴. ext_id `momo-draft:<날짜>:<초안 앱 id>:<초안 행 id>`. select 값이 고를 수 있는 값 밖이면 비우고 알린다.
- 되돌리기: `DELETE FROM rec_diary WHERE ext_id LIKE 'momo-draft:%'`, `DELETE FROM custom_rows WHERE ext_id LIKE 'momo-draft:%'`.

## 2026-12-10 세션 화면이 밝은 테마에서 먹지로 뜸
- 원인: design.md §5.4 가 세션 화면을 `Stage`(늘 어두운 판, `.d-dark` 로 어두운 토큰 강제)로 정했고, workshop.tsx 가 세션 칸을 Stage 로 감쌌다. 터미널(shell-view·shell-dock)도 `.d-dark` + `--stage` 바탕을 박아 두었다. 시스템 다크를 따라 앱 전체가 어두워지는 것은 설계대로(테마 두 벌 + 시스템 따름)이고, 문제는 밝은 테마에서 세션 화면만 어두운 것.
- 고침: `Stage tone="paper"`(`.d-stage--paper`, `.d-dark` 없음) · Sheet `within`(판 자리 가두기만, 색은 테마) · 터미널 바탕 `--paper`, xterm 색은 `--paper/--ink/--seal` 을 읽고 테마가 바뀌면 다시 읽는다. ANSI 16색은 종이 위 한 벌(종이 #F5F2EA 대비 최소 4.80 — yellow)과 먹지 위 한 벌.
- 함정: Sheet 의 `dark` 는 「어두운 색」과 「판 자리에 가두기」 두 일을 함께 했다. 판을 종이로 바꿀 때 `dark` 만 빼면 넓은 화면에서 시트가 목차 단까지 덮는다 — `within` 으로 나눴다.
- 검증 길: 시험 core 는 dist 를 apps/web/dist 에서만 읽는다(env 없음). 배포 전에 보려면 `vite build --outDir <임시>` 를 작은 정적+프록시 서버(/api 는 시험 core 로)로 낸다. 대화 기록이 찬 세션은 scripts/preview/seed.ts 의 demo-studio 호스트로 본다.

## 2026-12-10 opencode 기능 삭제(사용자 요청 — decisions O-21)
- 남긴 DB 표: `cc_opencode`(마이그레이션 v21, db.ts). 코드는 읽지도 쓰지도 않는다. 운영 DB 에 1줄(enabled 0) — 지우지 않았다. 지우려면 새 마이그레이션 `DROP TABLE cc_opencode` 를 따로(되돌릴 수 없으니 먼저 묻기).
- 남긴 승인 기록: approvals 의 action `cc.opencode_permission` 줄(운영 DB 에 approved 79·withdrawn 11, 기다림 0 — 2026-12-10 잼). 지난 기록이라 그대로.
- db/fixtures/momo-schema-v26.sql 의 `cc_opencode` 는 모모 스키마 사본이라 그대로.
- 운영 바깥(건드리지 않음): Keychain `otto-opencode-server`, 모모 launchd `app.momo.opencode`(opencode serve 127.0.0.1:4096). OTTO 는 더 부르지 않는다. 끄고 지우는 것은 사용자.
- 지운 env: OTTO_OPENCODE_URL·OTTO_OPENCODE_PASSWORD·OTTO_OPENCODE_MODEL·OTTO_CLAUDE_PROJECTS(opencode 만 썼다). 운영 .env 에 남아 있어도 읽지 않으니 무해.

## 2026-12-10 세션 화면 내 말 칩 색 · 세션 바꾸기(decisions O-22)
- 내 말 칩 `--paper-note`(#E8DFCC/#332D23). 대비(node, design.md §2.1): ink 13.25/11.05, ink-2 5.86/5.38, 칩/종이 면 구분 1.18/1.35(옛 paper-raised 1.07). ink-3 은 칩 위 4.17 이라 칩 안 글은 ink-2 까지만.
- 세션 바꾸기: cc-screen/session-switch.tsx(+css), API `GET /api/cc/sessions/recent?q=&days=&limit=`(repo.findCcSessions — q 없으면 숨김 빼고 끝나지 않은 것+days, q 있으면 전체 LIKE + 워크스페이스 이름) · `GET /api/cc/sessions/:host/:id`(use-session 이 목록에 없으면 이것으로 — 오래된 세션 열기).
- 함정: 넓은 화면 머리의 `.ccs-head__names` 는 display: contents 라 getBoundingClientRect 가 0 — 팝오버 자리는 h1 안 단추로 잰다. 세션 판(Stage) 안의 position: fixed 는 판 기준으로 잡혀 엉뚱한 데 떴다 → body 로 portal.
- 함정: 앱 전체 ⌘K(otto/find.tsx, App window keydown)와 겹쳐 둘 다 열렸다 → 세션 화면 듣기는 window 잡기 단계 + stopImmediatePropagation, 찾기 dialog 가 떠 있으면 손대지 않음.
- 측정(운영 DB 사본, 시험 서버 28840): /recent 글자 없음 5~18ms(3번), 맞는 것 없는 글자 0.25~0.29초(3번).
- 함정(2026-12-11): ⌘K 뒤 키보드가 안 먹었다 — 팝오버는 자리를 재기 전 `visibility: hidden` 인데 SessionSwitch 의 useEffect 가 그때 찾기 칸에 focus() 를 불러 무시됨(headless Chrome: focus 호출 때 팝오버 visibility hidden, activeElement BODY 그대로). → SwitchPopover 가 자리를 잰 뒤 useLayoutEffect 로 초점 + 초점이 팝오버 밖이면 window 잡기 단계에서 ↑↓ Enter 는 목록으로, 글자는 찾기 칸으로 초점을 옮김(조합 중 isComposing·229 는 건드리지 않음). 숨긴 칸에 focus 하는 같은 꼴을 다른 팝오버에서도 조심.

## 2026-12-10 터미널 ttyd 식(decisions O-23)
- 측정 판: 운영 DB 사본 시험 core(28890~28892, OTTO_ACCESS=off·OTTO_BACKGROUND=off), 임시 HOME 시험 relay(hook 28893) + 가짜 herdr 소켓(세션 하나), headless Chrome 1440×900(CDP 28899), 임시 HOME 이라 zsh 는 기본 프롬프트. 「망 60ms」는 28894 지연 프록시(방향마다 30ms — Cloudflare 왕복 흉내, 실제 Cloudflare 는 못 잼). 키 되울림은 CDP 키 누름 → 화면 버퍼(옛 판 DOM 줄)에 그 글자가 보인 rAF 까지, 30번. 몰아 치기는 20자를 쉬지 않고 쳐서 마지막 글자가 보이기까지, 5번.
- 고치기 전(DOM 그리기·SSE+키마다 POST): 키 되울림 p50 40·42ms(로컬)·104·106ms(망 60ms), 몰아 친 20자 48~79ms(로컬)·165~167ms(망 60ms), `seq 1 200000` 끝까지 366~469ms(로컬 9번)·428~447ms(망 60ms 6번). 프로토콜만(브라우저 없이 node): 되울림 p50 12.3ms, seq 341~361ms.
- 고친 뒤(WebGL·WebSocket 이진): 키 되울림 p50 24·26ms(로컬)·74ms(망 60ms), 몰아 친 20자 32~52ms(로컬)·90~101ms(망 60ms), `seq 1 200000` 348~364ms(로컬 6번)·432~437ms(망 60ms 3번). 프로토콜만: 되울림 p50 1.4·1.9ms, seq 333~350ms. `seq 1 1000000`(7,889,166 바이트)은 1,649~1,698ms 에 하나도 빠지지 않고 다 옴(옛 SSE 는 2MB 넘게 밀리면 앞을 버렸다).
- 해석: 큰 출력 시간은 거의 그대로다 — 그 시간은 pty·zsh 쪽이 정하는 것으로 보인다(가설). 빨라진 곳은 키마다 붙던 HTTP 왕복(POST 하나씩 줄 세움)과 relay 8ms 모으기다. 망 60ms 에서 몰아 친 20자가 165 → 95ms 안팎.
- 함정: relay 출력을 늘 바로(setImmediate) 보내면 seq 1 200000 이 660ms 로 두 배 느려졌다(조각 수천 개). → 쉬다 온 첫 출력만 바로, 쏟아지면 8ms 모음(shell.ts flushMs).
- 함정: 셸은 붙을 때 크기로 열리는데 ready 때 「지금 화면 크기」를 보낸 것으로 적어 두면, 그 사이 글꼴이 늦게 받아져 칸 수가 바뀐 것을 셸에 안 알린다 → zsh 가 41칸, 화면은 47칸으로 어긋나 첫 글자를 칠 때 줄이 지워졌다(옛 판에도 같은 틈이 있었다). 연 크기를 적어 두고 ready 뒤 refit.
- 함정: 폰 길게 누르기 뒤 손을 떼면 따라오는 click 이 막 펼친 「글 고르기」 판의 고른 줄을 푼다 → 터치 끝에서 preventDefault.
- 함정(측정): zsh 는 줄 끝에서 스스로 줄을 바꿔 xterm 의 isWrapped 가 서지 않는다 — 화면 글 비교는 줄을 이어 붙여 본다. headless 에서 클립보드는 Emulation.setFocusEmulationEnabled + Browser.grantPermissions 가 있어야 읽고 쓴다. 셸은 4개까지라 측정 뒤 남은 셸을 지워야 다음 판이 열린다.
- 확인한 복사(headless 맥 흉내): 끌어 고르기 → 클립보드 「akadia@seopun」·「복사함」 표시, OSC 52 → 「osc52 한글」, 마우스 추적 켠 셸에서 그냥 끌기는 복사 안 됨·Option+끌기는 고름, 폰 흉내 길게 누르기 → 누른 줄 「첫 줄 hello」 골라짐 → 「복사」 → 클립보드 같은 글. 실제 iPhone Safari 손잡이 동작은 못 봄.
- 측정 손잡이: `.shv__fill` 요소의 `ottoTerm`(xterm 인스턴스, 열거 안 됨). 시험 core 는 OTTO_WEB_DIST_DIR 로 다른 빌드를 낼 수 있다. 측정 스크립트는 남기지 않았다(시험 판 꾸리는 법은 위 첫 줄).

## 2026-12-10 파일 탭(decisions O-24)
- 시험 판: 운영 DB 사본 core(웹 28830·machine 28831·relay 28832, OTTO_TEST_MODE=1·OTTO_ACCESS=off·OTTO_SECRETS=memory·OTTO_BACKGROUND=off·OTTO_WEB_DIST_DIR=시험 빌드), 사본 DB 의 relay_hosts 에 시험 호스트 files-bench(토큰 해시만), 임시 HOME·OTTO_RELAY_DIR 시험 relay(hook 28833) + 가짜 herdr 소켓(cwd ~/Projects/otto 인 세션 하나), headless Chrome CDP 28839(7초 기다림, setBypassServiceWorker·setCacheDisabled).
- 측정(~/Projects/otto 맨 위, 로컬, 각 3번): 폴더 목록 fresh 0.26~0.32초, 1분 캐시 0.003초, 이름 찾기 0.0035~0.0045초. HTML 글자 편집 저장 → relay 로그 「HTML 글자 편집 ok(바뀐 곳 1)」, 파일에 `&amp;` 로 들어감.
- Access 와 /v/: 운영 주소에서 쿠키 없이 /v/… 는 Access 가 302(로그인)로 돌린다 — 열쇠 보기도 Access 뒤에 있다. core 는 Cf-Access-Jwt-Assertion 헤더로 사용자를 알아 열쇠의 사용자와 맞춘다.
- 가설(확인 못 함): HTML 미리 보기 칸은 sandbox(allow-same-origin 없음)라 출처가 opaque 다. CF_Authorization 쿠키가 SameSite=Lax 면 칸 안 하위 요청(css·js·그림)에 쿠키가 안 실려 Access 가 막을 수 있다. → 같은 날 열쇠 보기를 machine 리스너(otto-api, Access 없음)로 옮겨 쿠키에 기대지 않게 했다(decisions O-24). 웹 리스너 /v/* 는 404.
- 파일 탭 열쇠 보기를 machine 으로(2026-12-10): view-token 응답 base 는 machine 절대 주소(운영 OTTO_PUBLIC_MACHINE_URL, 시험은 웹 Host 이름 + machine 포트). 앱 CSP 의 frame-src·connect-src 에 그 출처를 더했다(안 더하면 칸·Range 미리 확인이 막힘). machine 쪽 CORS: Origin null(칸 안) → null, 받은 화면 출처 → 그 출처(Range 사전 요청 OPTIONS 도), 틀린 열쇠 404 에도 화면 출처면 CORS(화면이 404 를 읽고 열쇠를 다시 받게). machine 에는 웹의 「. · .. 조각 400」 미들웨어가 없어 /v/ 가 스스로 본다(keyViewDotted). IP 묶기는 하지 않음(까닭은 decisions O-24).
- 시험 판 확인(machine 28831): 칸 src 가 http://127.0.0.1:28831/v/…/deck.html, 칸 안 css·js 가 먹고(제목에 「(js)」), 편집 저장이 파일에 들어감. 가짜 열쇠 404, 웹 /v/ 404, %2e%2e 400.
- 함정: relay 기능 목록(RELAY_CAPS)은 20개가 상한이라 파일 탭 기능을 하나(`files.tab`)로 묶었다.
- 함정: relay 가 중간에 멈춘(파일 수 상한) 폴더 걷기 결과를 캐시하면 그 아래 폴더가 늘 빈 채로 보였다 → 멈춘 폴더는 캐시하지 않고 열 때 바로 읽는다.
- 함정: 앞부분만 읽은 글의 종류(글/이진) 판정을 UTF-8 중간에서 자른 끝으로 하면 한글 파일이 이진으로 판정됐다 → 자른 끝을 글자 경계로 맞춘 뒤 판정.
- 함정: 명세의 좌우 배치 기준 860px 은 OTTO 옆 판(폭 상한 860px) 안에서 늘 위아래가 된다 → 560px.
- 함정: 코드 상자는 높이 제한 없이 펼쳐져 `?l=N` 굴림이 먹지 않았다(scrollTop 0) → 실제로 굴러가는 바깥 칸을 찾아 굴린다(다음 그림 틀에서 한 번 더).
- 함정(측정): CDP Page.navigate 로 지금과 같은 주소(해시까지)를 열면 다시 읽지 않는다 — 새 빌드를 볼 때는 Page.reload.
- 함정: web 의 공통 call() 은 400·409 를 같은 오류로 접어 파일 탭은 제 fcall(상태·코드·본문)을 쓴다.

## 2026-12-10 opencode 폐기
- 사용자 「오픈코드는 아예 폐기해도 돼」. 코드는 12f286a 에서 지움(O-21). 운영에서 launchd app.momo.opencode 를 bootout 하고 plist 를 지움(사본 ~/otto-cutover/app.momo.opencode.plist). Keychain otto-opencode-server·momo-opencode-server 를 지움.
- 남김: DB 표 cc_opencode(1줄)·approvals 의 cc.opencode_permission 기록 90줄 — 지난 기록, 코드는 읽지 않음.

## 2026-12-10 마이크 출처 하나로(O-25)
- 진단(측정): 운영 data/g2/log.jsonl — theo-… 기기가 01:33~02:06 연결 번호 14번 요청, 허용 0번. 허용 자리가 「듣기 설정 → 기기」 시트뿐이고 줄 이름이 「새 안경」이었다. 같은 날 web-phone-mic 43.7초 → 대화 350(받기 길은 정상). 다크는 live-stage 의 Stage 기본 tone dark.
- 결정: 고른 마이크 kv g2.mic.selected(없으면 자동), 고르지 않은 소리는 버림·연결 유지, busy/replaced 없앰, 브라우저마다 web-<임의> — decisions O-25, g2/service.ts syncHeard.
- 시험 판(운영 DB 사본, 28820): 가짜 웹 마이크 + 가짜 바깥 마이크 → 자동은 나중 것(바깥), select 로 웹 마이크 → mic_switch 기록·{t:mic} 양쪽, 소리 파일은 듣는 기기만 새로 열림. 가짜 마이크를 끄면 heard null.
- 함정: 고르지 않은 기기는 lastFrameAt 이 멈추므로 「녹음 끊김」(checkSilent)·자동 후보 판정은 signalAt(버린 소리 포함)으로 — lastFrameAt 으로 두면 대기 기기가 2분 뒤 거짓 알림.
- 함정: kind 를 적기 전에 짝 맺은 안경(g2-<16진>)은 micKind 가 바깥 마이크로 봤다 → ID 머리 g2-<16진> 이면 안경.
- 함정: 같은 ms 에 붙은 두 기기는 claimAt 이 같아 자동이 먼저 것을 골랐다 → 같으면 나중에 붙은 것(>=).

## 2026-12-10 계획 인터뷰 O-26
- 결정: 말 종류 가드가 모델보다 먼저, 칸은 서버 검사를 넘은 갱신만, 한 메시지 규칙 어기면 write 한 번 → 대본 — decisions O-26, apps/core/src/plan/interview.ts·interview-rules.ts.
- 측정(실제 opus, scripts/eval-plan-interview.ts 한 번, 8턴): 모델 턴 4.8~11.5초, 「글쎄, 잘 모르게」 → dont_know·reframe, 「…버근가?」 → question_or_meta·reask, 두 문장 모두 초안에 없음.
- 함정: kv 상태가 v2 — v1(옛 고정 설문) 상태는 읽지 않는다(운영엔 확정된 v1 하나뿐이라 영향 없음).
- 함정: 시험 파일끼리 import 하면 그 파일 시험이 두 번 돈다(실패 문장 상수를 두 시험 파일에 따로 둠).
- 함정: gate 에서 「버그야?」를 「네」로 읽어 2부로 넘겼다(평가에서 찾음) → 가드가 잡으면 같은 보기를 다시.
- 함정: if-then 나누기가 「~주에는 …」를 못 나눴다(미리 보기에서 찾음) → 「에는·엔·땐」 더함. 지난번 방향(3문장)을 칩으로 냈다가 검사에서 막혔다 → 검사를 넘을 때만 칩.
- 미리 보기: seed.ts 로 폴더를 만들고 `node scripts/preview/interview-demo.ts --data-dir <폴더> [--at direction|gate|goals|draft]` 뒤 시험 core(OTTO_TEST_MODE=1·ACCESS off·SECRETS memory·BACKGROUND off, 288xx, OTTO_WEB_DIST_DIR=빌드)로 #/plan/interview.
- (보강, 검토 Fable FAIL 뒤) 함정: 가드를 「짧은 말」에만 걸어 긴 「모르겠어요」·「생각해봐야…」가 대본 길에서 칸에 들어갔다 → 미루기·「모르겠/글쎄」로 시작은 길이 무관. 대본 길 글은 「이렇게 적어 둘까요?」 뒤에만 쓴다.
- 함정: YES_RE 가 「어」로 시작하는 말(「어려워」)을 예로 읽었다 → 낱말 뒤 경계를 본다. gate 처음 들어올 때 앞 칸 답을 gate 에 대한 말로 읽어 「다시 보임」 문구가 떴다(미리 보기에서 찾음) → gate 가 이어질 때만.
- 함정: 대본 세는 법 질문 「이대로 셀까요, 바꿀 것이 있나요?」가 새 「물음표 하나에 질문 둘」 검사에 걸렸다 → 「이대로 세어도 될까요?」.
- 평가(실제 opus, 보강 뒤): 모델이 gate 보기(「2부로 넘어가기 — next」)와 기계 낱말 보기(「이제 됐어요 — done」)를 지어냈다 → gate 는 늘 대본, 기계 낱말·칸 검사 실패 보기는 뺀다. 「하나 나가기」→「1번」 정리를 숫자 보탬으로 버렸다 → 우리말 수를 본다.
- 미리 보기 멈춤 자리: --at reframe|direction|gate|phase2|meta|goals|draft. core 를 켜 둔 채 demo 를 다시 돌리면 새 대화가 latest 가 된다(다시 켤 필요 없음).
- 측정(보강 뒤 실제 opus 평가 한 번, 사용자 말 16번): 모델 턴 4.8~13.1초, 검토 문장 7개(글쎄·버근·생각해봐야·점심·됐고·저장되는·추상적) 모두 초안에 없음, gate 는 대본 보기, 「하나 나가기」→「2027년에 하프 마라톤 대회 1번 나가기」, 「없어」→ 장애물 없음. 로그의 규칙 어김(write 답) 1번은 대본으로 바뀜.
- (재검토 Fable PASS 조건) 함정: choice intent 를 검사하지 않아 「그대로 적기」를 가족 모습에 보내면 그대로 적혔다 → 지금 차례 보기일 때만 choice, 칸 검사는 화면 낱말 거절. 세는 법 턴 10~16초는 대부분 차례가 어긋난 모델 답을 write 로 한 번 더 부른 것(가설 — 평가 로그 1건으로 봄) → 세는 법 첫 말은 대본, 글 가드가 잡은 말은 모델 없이.

## 방에서 새 세션 · 목록 머리 새 프로젝트 (2026-12-10)
- 결정: 방의 「+ 새 세션」은 세션 띠 머리 오른쪽 낱말(방 머리에 두지 않음 — 머리는 태그·이름·요약만). 시트는 연결된 맥에 있는 첫 저장소를 맥·폴더 미리 고름(room.tsx sessionStartOf). 미리 고른 폴더는 신뢰 목록에 없어도 맨 위 「이 프로젝트」 줄.
- 함정: 미리 고른 줄만 있고 폴더 목록이 비면 「맞는 폴더가 없어요」가 같이 떴다(390px 미리 보기 캡처에서 찾음) → 미리 고른 줄이 보일 때는 안 띄움.
- 미리 보기 한계: seed 의 demo-studio 호스트는 /api/cc/hosts/:h/folders 가 빈 목록이라 새 프로젝트 시트의 폴더 고르기 줄은 미리 보기에서 안 보인다(시험 folderChoices 로만 봄).

## 2026-12-11 세션이 묻는 카드를 대화 기록 맨 끝으로(decisions O-27)
- 결정: 승인·질문 카드는 입력 줄 위 고정 지면이 아니라 Transcript 의 `ask`(기록 맨 끝 한 항목). 칸 밖이면 `.ccs-jump` 알약 「질문 1 ↓」만. 바닥을 보던 중 새 카드 → 칸에 들면 바닥까지, 길면 카드 머리까지 굴리고 따라가기를 끈다(ResizeObserver 가 다시 바닥으로 끌지 않게). 위로 올려 둔 동안은 굴림 그대로.
- 지운 것: useRiseFold·foldAfterScroll·foldOnView(폰 접기 J2-4)·`.ccs-rise*` CSS·workshop.css 의 죽은 `.ccs-rise__card` 덮어쓰기. FoldLine·approveFromLine 은 폰 다른 보기의 맨 아래 한 줄(ApprovalDock)로 남김.
- 함정: 새 클래스로 `.ccs-ask` 를 먼저 썼다가 chat-parts.css 의 옛 `.ccs-ask`(기록 속 답한 질문 상자 — 테두리·안쪽 여백)와 부딪쳐 카드가 두 겹 테두리로 그려졌다(390px 캡처에서 찾음) → `.ccs-pend`.
- 미리 보기: core cc/demo-relay.ts 가 toolName AskUserQuestion 인 perms 에 questions 를 실어 보낸다(질문 카드를 미리 보기에서 보려고). seed 의 demo-relay.json perms 에 AskUserQuestion 줄을 넣으면 질문 카드가 뜬다. approvals 표에 cc 카드를 직접 넣으면 relay 동기화가 곧 withdrawn 으로 거둔다.
- 측정(시험 core 28890·크롬 28894, demo-studio otto1 질문 카드): 390×844 첫 화면 기록 칸 617px 안에 카드 머리 219·끝 728(칸 123~740), 700px 위로 굴리면 카드 머리 918(칸 밖) + 알약 「질문 1」, 누르면 다시 219. 1440×900 도 같은 흐름(카드 308~772, 칸 181~796).

## 2026-12-11 계획 인터뷰 O-28
- 결정: 구체 → 추상(최근 장면 → 좋았던·힘들었던 때 → 척도 → 내년 이맘때) → OTTO 초안, 답하기 쉬움 검사, 데이터 요약 — decisions O-28, apps/core/src/plan/interview.ts·interview-rules.ts·interview-brief.ts.
- 평가: `node scripts/eval-plan-persona.ts [--fresh] [--out 파일] [--max N] [--lazy N]` — 실제 opus 인터뷰어 · sonnet 가짜 페르소나(30대 후반 직장인, 아이 둘, 10kg·부수입·테니스·러닝, 짧고 귀찮게) · sonnet 판정(답하기 쉬움 1~5 + 반영 종류). 가짜 기록은 scripts/preview/persona-seed.ts. --lazy 4 = 4턴마다 「그대로야/잘 모르겠는데/귀찮아」를 강제(안 그러면 모델 페르소나가 보기만 골라 그 길을 안 지난다).
- 측정 기준값: 전(O-26 코드, 같은 평가) 평균 3.25 · 2점 이하 7 · model 75.0%(28개) / 후 평균 4.27 · 0 · model 100%(fixed 뺀 23개)·88.5%(26개) · 291초. 한 번씩 돌린 값.
- 함정: 숫자 가드가 사용자 말만 봐서 지난 계획의 「10kg」이 든 모델 정리를 버렸다(모델 답 1/3 이 대본으로) → 근거를 들은 답·지난 계획·데이터 요약까지.
- 함정: lead 를 세 문장으로 자르는 정규식이 소수점에서 끊었다(「주 1.5회꼴」→「5회꼴」) → 문장 끝 부호 뒤 빈칸에서만 나눈다.
- 함정: 「주 2회 운동」 해 목표가 「2번이면 달성」이 됐다 → 주·월 목표는 ×52·×12 로 해 목표.
- 함정: 방향 질문 「1년 뒤 누가 '요즘 어떻게 살아?' 하고 물으면…」이 물음표 둘로 「질문 둘」에 걸렸다 → 따옴표 안 물음표는 세지 않는다.
- 함정: 「ㅇㅇ」「건강」(영역 이름)·「다른 때」 보기가 들은 답이 되어 초안 재료가 됐다(시험에서 찾음) → 글 답은 모습 칸 검사를 넘어야 들은 답, 「다른 …」 보기는 뺀다. 지난 값 없는 「그대로야」도 들은 답이 아니다.
- 함정: 페르소나가 recap 에서 「전부 그대로」를 고르면 빈 취미 영역까지 그대로 남았다 → 모습이 빈 영역은 늘 다시 본다. 방향 후보 앞 「지난번이랑 같아」를 초안 받기로 읽어 첫 후보가 적혔다 → 방향에서는 지난 방향 그대로.
- 검토(Fable, FAIL 조건부) 뒤 고침: ① 목표 차례의 「귀찮아/모르겠어」가 목표를 끝내 돈·가족·취미 목표가 0개였다 → 남은 영역마다 추천 하나를 이대로/고치기/안 정하기로(C24-3), 「이 정도면 돼요」·건너뛰기만 끝낸다. ② 세는 법 오분류 4문장(체중 84kg·월급 밖 수입·석 달마다·10km 끝까지) → measure.ts, 못 세면 check. ③ 보기가 질문의 답이 아님(「뭐가 달랐어요?」에 날짜)·고르기+설명 한 번에·「마음에 남아요」 → 프롬프트 + checkAnswerable. 메모(블로그 광고·중고 판매)는 brief 에 넣어 묻지 않고 말한다. 모습 초안은 지난 모습 높이를 지키고 수단은 목표로. ④ 대본 바닥: 정수 기준선이 「주 6회꼴 → 주 6회」(ceil) → 한 칸 위, 주 7회는 안 냄; 「잘 쓴 돈이었어요?」 → 「아까웠던 것 하나」; 조각 초안 → 문장 끝.
- 덧붙임: 장애물 앞 연말 결과 한 턴(WOOP Outcome, 저장 안 함), 확정 화면 끝맺음 세 줄(규칙 34), 목표 전 걸음 수에 세는 법·장애물 자리, 「확정 화면에서 고치기」, recap 의 「그대로」에서 모습 빈 영역 뺌, 폰 아래 여백(답 줄 높이만큼).
- 함정: 장애물 then 칸에 빈 글·상황 글(「→ 지쳐서 눕고만 싶은 날이면」)이 들어갔다(Fable 판정 PASS 의 필수 고침) → 「→」 없는 보기는 통째로 if, 상황으로 끝나는 then 은 버림(isSituationText), 할 일 질문의 「대충 해줘」는 첫 후보를 이대로/빼기로, 비면 화살표 없이 보임.
- 테니스 같은 종목은 운동 기록 제목(title LIKE)으로 센다. 건강 목표 후보는 2개 이상(주 6회꼴이면 「여유 있게 주 5회」).
- 함정: 정수 기준선 base=ceil(r) 은 r 이 정수면 그대로라 「지금 주 6회 → 주 6회」가 됐다 → floor(r)+1.
- 미리 보기: `node scripts/preview/interview-demo.ts --data-dir <폴더> --at recap|explore|propose|direction|gate|phase2|obstacle|draft`(처음 한 번 persona-seed 기록·지난 계획을 넣음). 대본 길이라 출처 줄은 데이터로 짚은 첫 질문에만 보인다.
## 2026-12-11 매일 질문 O-29
- 결정: 은행 문장 + 빈칸, 모델은 고르기·반영만, 무시 줄이기, 일기 초안 근거 가드, 알게 된 것은 「맞아요」만 기억 — decisions O-29, apps/core/src/daily/*.
- 평가: `node scripts/eval-daily-week.ts [--model sonnet] [--write opus] [--persona sonnet] [--judge sonnet] [--out 파일]` — 실제 DailyService·모델 + sonnet 가짜 페르소나(scripts/preview/daily-seed.ts — 2026-12-14~20, 화·수·목 무시, 토요일 힘든 날) + sonnet 판정(답하기 쉬움, 같은 꼴, 일기 문장 충실도). 무시 줄이기·반복은 규칙으로도 센다.
- 측정 기준값(한 번씩): 1회째 평균 3.67·2점 이하 1·같은 꼴 3쌍 → 2회째 평균 3.88(질문 24개)·0·0쌍, 일기 문장 22개 근거 없는 문장 0, 무시 줄이기 기대대로, 223초. 목표 4.2 는 못 맞춤 — 3점은 모두 보기 없는 글 질문(m04·e19·m08·e29 follow-up·m03·e27·e38).
- 함정: 페르소나가 힘든 날(토)에도 힘든 낱말을 말하지 않아 평가에서 거리두기 길을 지나지 않았다 → 이야기(story)에 「앱에는 「진짜 힘들었다」처럼 쓴다」를 넣고 페르소나에 그 말을 글로 쓰라고 했다. 그러자 그 말이 follow-up 답에 나와 거리두기를 건너뛰었다(힘든 말은 kind=question 답만 봤음) → follow-up 답도 본다.
- 함정(고침): 모델 초안 문장이 동사 꼴(먹었다·뛰었고)로 「재료에 없는 말」에 걸려 날마다 한 문장씩 규칙 문장으로 바뀌었다 → diary.lemmas(끝 떼기·「썼·봤·했」 줄인 꼴 풀기) + 기록 종류 움직씨. 평가가 같은 모델 초안을 예전 가드(lemma:false)와 견준다: 마지막 두 회 4→0, 2→1.
- 2026-12-11 평가 뒤 고침(코디네이터 요청): 글 질문 보기(3.88 → 마지막 4.33·4.20), 알림 묶기(브리핑·정리 푸시에 질문을 실음 — 하루 푸시 둘), 반영 매끄러움 가드 + 한 번 다시 쓰기, 원형 맞추기, 토요일 힘든 말. 기록은 decisions O-29.
- 함정: 판정은 보기의 「결」을 본다 — 시간대(오전·오후)와 일(러닝·회의)을 섞은 보기, 「테니스·조금 했다」처럼 겹치는 보기는 4점 아래로 깎았다. 「끝나고 나니 어느 쪽에 가까워요?」처럼 E-21 꼴을 빌린 문장은 같은 꼴로 잡혔다.
- 함정: 평가를 두 개 같이 돌리면 node 가 시작 때 코드를 읽으므로, 돌리는 중에 고친 것은 그 회차에 안 들어간다(시작 시각을 맞춰 적을 것).
- 함정: 「~는데」「~지만」에서 끊어 핵심 말을 뽑으면 「기억 잘 안나」 같은 조각이 된다 → 문장부호·「근데」에서만 끊는다.
- 함정: 일정 이름이 운동(「테니스 동호회」)이면 M-1 「그 일정 때문에 운동이 밀리면」이 말이 안 된다 → 운동 일정은 빈칸에서 뺀다. 12:30 은 「오후 12시」가 아니라 「낮 12시」.
- 미리 보기: seed.ts 로 폴더를 만들고 `node scripts/preview/daily-demo.ts --data-dir <폴더> --at morning|evening|draft`(오늘 날짜, 모델 없이 규칙 길, 저녁 시각을 23:59/00:01 로 바꿔 둠) 뒤 시험 core(288xx)로 #/today · #/today/diary/<오늘>. 대본 답이라 일기 문장이 어색할 수 있다.
- 함정: 「서\b」로 까닭(…해둬서)을 찾았는데 JS \b 는 한글을 낱말 글자로 보지 않아 「보고서 넘김」의 「서 」에 걸렸다 → 어미 꼴(어서·아서·해서 …) 뒤 빈칸·끝에서만.
- 함정: 빈칸 뒤 조사 맞추기 정규식의 (?![가-힣]) 가 조사가 없을 때도 걸려 「{m6}점」이 안 채워졌다 → 조사가 있을 때만 그 뒤를 본다.
- 함정: 점수 답 「6」이 「두 글자 이상」 거름에 걸려 일기·알게 된 것 재료에서 빠졌다 → 숫자가 있으면 한 글자도 답.
- 함정: 일기 가드의 「재료에 없는 말」이 출처 이름(가계부:)·인용 이음말(라는 말을 들었다)을 잡았다 → 재료 글에 출처 이름을 넣고 이음말은 GLUE.
- 4차(Fable 조건부 FAIL 뒤): 평가에 하루 판정을 더했다 — 그날 기록 + 그날 질문을 주고 (a) 같은 사실을 두 질문이 짚은 쌍 (b) 기록이 아는 것을 묻는 질문을 센다(JUDGE_DAY).
- 함정: 잠금 화면 가림으로 알림 맨 앞이 「저녁 질문 N개」가 되자 평가의 carried() 가 질문 실은 알림을 못 알아봐 무시 줄이기가 「기대와 다름」으로 나왔다(8회째) → carried 가 그 꼴도 본다. 시험 helper questions() 도 같은 꼴이면 같은 손질이 필요하다.
- 함정: 아침 답을 일기 재료에서 빼자, 저녁 답이 「없었다」뿐인 날은 초안이 안 생긴다(9회째 토요일) — 「답 없는 날은 초안 없음」 규칙 그대로.
- 함정: 「힘들」만 보던 힘든 말 판정이 「별로 안 힘들었다」「아이가 울었다」를 힘든 날로 봤다 → 부정·지나간 일 정규식, 「울었/눈물」 뺌. 위기 「목숨」「자살」은 「목숨 걸고」「자살골」을 잡았다 → 「목숨을 끊·버리」, 「자살(?!골)」.
- 함정: 05:00 전 오늘 화면에 오늘 아침 자리가 보였다(미리 보기 시계 03:55) → view 가 05:00 전엔 아침 자리를 비운다. 그래서 새벽에 찍는 미리 보기엔 아침 질문이 안 나온다.
- 함정: 일기 초안 화면이 「← 오늘」을 스스로 그렸는데 틀(shell BackLine)도 깊이 1 화면에 그려 폰에 둘이었다 → 화면 것을 뺌.
- 함정: 미리 보기 스크린숏이 3.5초 기다림으로는 매일 질문 자리가 아직 없을 때가 있었다(오늘 지면이 먼저 그려진 뒤 따로 받아 옴) → 선택자가 생길 때까지 기다린다.

## 2026-12-11 「내 차례」 없앰(decisions O-30)
- 결정: 「내 차례」는 어디에도 없다. 상태는 사실 낱말(도는 중·승인 기다림·오류·쉬는 중·끝남), 차례는 최근 활동 순. 숫자 배지는 승인 카드를 기다리는 세션 수만 — apps/core/src/projects/service.ts approvals, apps/web/src/shell/place-row.tsx.
- 함정: 알림 kind 「my_turn」은 notifications 표 CHECK 에 박힌 이름이라 바꾸지 않았다(바꾸려면 마이그레이션). 화면 글에는 안 나온다.
- 결정: 프로젝트 방 「지금 상황」은 chat 등급 3~5 문장 + 가드 + 규칙 문장 대체(decisions O-30) — apps/core/src/projects/brief.ts. 실제 세 프로젝트 한 번씩: sonnet 4초, 세 번 다 가드 통과(분모 3).
- 함정: 숫자 가드를 숫자만으로 보면 「9편」이 재료의 「12월 9일」 속 9 로 통과한다 → 붙은 낱자까지 본다. 줄 머리표 지우기가 숫자로 시작하는 문장(「6편까지…」)의 숫자를 지웠다 → 「1.」「1)」 꼴만 뗀다.
- 함정: WordLink 에 current={false} 를 넘기면 aria-pressed="false" 로 꺼진 낱말처럼 흐리게 그려진다(미리 보기 캡처에서 찾음) → 켜졌을 때만 넘긴다.
- 미리 보기: seed 뒤 demo-relay.json statusDocs 에 <폴더>: CURRENT.md 글을 넣고 그 폴더를 저장소로 가진 프로젝트를 만들면 원문 접힘이 보인다. 모델 글은 kv projects.brief.<id> 에 {sentences,from:"otto",at,fp} 를 넣어 본다(시험 core 는 모델이 없어 규칙 문장).

## 2026-12-11 심부름 O-31
- 결정: 아래 자리 여섯째 「심부름」(#/errands). 맡긴 일 목록·시키기가 작업실 안(#/workshop/aside)에서 나왔다 — apps/web/src/errands.tsx, 사실 셈은 apps/core/src/tasks/errand.ts(state·why·ask·result·settled), 가벼운 읽기 GET /api/aside/errands(Aside 를 부르지 않음 — 자리 숫자·목차 단·찾기용), 「확인함」 POST /api/aside/chats/:id/seen.
- 함정: Aside 답 끝의 「더 필요하시면 알려 주세요」「다른 것도 도와드릴까요?」를 물음으로 세면 끝난 심부름이 모두 확인 필요가 된다 → COURTESY 목록으로 뺀다. 목록 밖 맺음 인사는 여전히 확인 필요로 뜰 수 있다(「확인함」으로 내림).
- 함정: 「결제할까요?」만 보이면 무엇을 결제하는지 모른다 → 물음이 24자 아래면 바로 앞 줄을 붙인다. 동의 낱말은 물음 자체에서만 찾는다(앞 줄의 「로그인 없이」를 승인으로 세지 않게).
- 함정: 결과 한 줄이 「## 요약」 머리표를 집었다 → 8자 아래 머리표는 건너뛴다.
- 함정: 미리 보기 seed 의 끝난 Aside 줄은 kind say 로 들어가 결과 한 줄이 없었다 → 끝난 것은 answer 로(scripts/preview/build.ts), 확인 필요 둘(물음·결제 물음)을 더함.
- 미리 보기: OTTO_ASIDE_BIN=off 라 core 가 available:false 를 낸다 → 스크린숏은 CDP addScriptToEvaluateOnNewDocument 로 /api/aside 응답의 available 만 true 로 바꿔 그렸다(보내기는 안 함). 같은 Chrome 프로필이면 입력 초안(useDraft)이 남아 다음 캡처 입력칸에 보인다 — 캡처 전 localStorage 를 비운다.
- 측정(시험 core 28871, headless Chrome 28879): 360×780 자리 줄 칸 56×44 여섯(낱말 좌우 끝 x: 오늘 28–52 … 들은 것 301–339, 작업실 숫자 끝과 들은 것 사이 약 11px). 390 에서도 잘림 없음.

## 2026-12-11 심부름 마스터 뺌(decisions O-33)
- 결정: Aside 마스터(여러 프로필에 나눠 맡기기)를 web·core 에서 뺐다. 표(aside_master_messages·aside_kv)와 aside_chats.source='master' 줄은 남긴다 — service.ts sourceOf 가 'master' 를 otto 로 읽는다(표 값은 그대로).
- 함정: 옛 맡길 곳 값 「master」가 localStorage otto.aside.profile 에 남아 있을 수 있다 → pickProfile 이 프로필에 없는 값으로 보고 기본 프로필로. #/errands/master 는 nav.ts parseHash 가 #/errands 로 옮겨 적는다.

## 2026-12-11 새 버전 쪽지 · 알림함 · 세션 머리 O-32
- 함정: 본문 단(.shell-main) 흐름 안에 무엇을 더하면 100% 높이 화면(세션)이 그만큼 밀려 입력칸 아래가 잘린다(옛 새 버전 줄 53px). 늘 뜨는 알림은 틀(.shell) 안 absolute 로. 측정은 `.ccs-composer` 바닥 ≤ innerHeight 와 `.shell-main` scrollHeight = clientHeight.
- 미리 보기에서 새 버전 쪽지를 띄우려면 빌드 폴더의 version.json 의 sha·builtAt 만 바꾼다(core 는 OTTO_WEB_DIST_DIR 의 version.json 을 낸다).
- 함정: 쪽지 자리 CSS — `.shell:not([data-layout=mid]):not([data-layout=wide]) .shell-slip`(폰)은 :not() 인자까지 세어 0,4,0 이라 `.shell[data-session] .shell-slip`(0,3,0)을 이긴다. 폰 세션 규칙에도 같은 :not() 둘을 붙였다.
- 함정: `.inbox-row__text` 에 white-space: nowrap 을 줘도 안쪽 span 이 normal 로 계산됐다(어디서 오는지 못 찾음 — 가설: 전역 글자 규칙). 안쪽 span 에 직접 nowrap.
- 알림함 안 본 수: 한 번도 안 열었으면 하루 전부터 센다(운영 DB 의 옛 알림이 숫자를 채우지 않게). 화면의 안 본 줄 표시도 같은 기준(API seenAt = inboxSeenFloor).
- 미리 보기 seed 알림 주소를 core 꼴(「/#/…」, tag errand-·cc-·todo-·event-)로 바꾸고 13일치 34줄로 늘렸다(알림함 「더 보기」가 보이게) — scripts/preview/build.ts §18.
- 세션 머리 측정(시험 core 28870, seed demo-studio 세션 a0001, headless Chrome 28875): 390×844 123 → 81px, 1440×900 181 → 61px.

## 2026-12-11 앱 아이콘 「여는 따옴」(decisions O-35)
- PNG 굽기: 이 맥에 rsvg-convert·ImageMagick 이 없다(sips 만). `python3 docs/brand/render.py` 가 headless Chrome 캔버스로 굽는다 — SVG 를 data: 주소로 그려야 캔버스가 오염되지 않는다(file:// 그림은 toDataURL 이 막힘).
- 함정: --dump-dom 결과에서 표지 글자를 찾을 때 script 원문에도 같은 글자가 있어 먼저 걸렸다 → `<pre id="o">OUT` 으로 찾는다.
- 캔버스 PNG 는 늘 RGBA 다. 종이 바탕 아이콘(180·192·512·마스크)은 render.py 가 알파를 빼 RGB 로 쓴다(모든 칸이 불투명인지 확인하고).
- 그림을 바꾸면 ?v= 를 vite.config.ts · index.html · public/push-sw.js 세 곳에서 같이 올린다(11-14 설치된 앱이 옛 아이콘을 쓴 일).
- 확인 방법: 원형 마스크 + 지름 80% 안전원을 겹쳐 그린 띠(scratchpad icon-check.png)로 봤다. 표식은 안전원 안.

## 2026-12-11 도구 · 유튜브 → 글 O-39
- 약속: 새 도구는 apps/web/src/tools/<id>/tool.ts 하나(registry.ts 가 glob 로 모음). 자세히 docs/design.md §5.10.
- 함정(미리 보기): 1440 headless Chrome 에서 /api/videos·/api/videos/posts·/api/plan 이 약 14초 늦게 끝났다(performance 자원 duration 14,277ms, 390 에서는 바로). 가설: 넓은 화면은 오래 열린 요청(SSE 등)이 더 많아 127.0.0.1 HTTP/1.1 연결 6개 한도에 줄을 선다. 운영(Cloudflare HTTP/2)에서는 확인 안 함. 스크린숏은 자료가 찬 선택자(`.yt-posts .yt-line`)를 30초까지 기다려 찍는다.
- 시험 core: 링크로 만들기·지금 확인·채널 「다시 받기」는 실제 yt-dlp·모델을 부른다 — 미리 보기에서 누르지 않는다. OTTO_VIDEO_BLOG_DIR=<seed 폴더>/blog, OTTO_BACKGROUND=off 로 띄운다(docs/report.md §4).
- 영상 글 줄은 기록 흐름에서 빠졌다. 계획 「영상 글 N편」 셈은 core videos.countPosts 라 그대로(미리 보기 27/60 = 올해 글 27편).
- 글 본문 API 는 머리말을 뺀 마크다운을 주지만 앞에 빈 줄이 있어 「# 제목」 지우기가 안 먹었다(옛 렌즈도 같은 버그 — 제목이 두 번 나옴) → model.ts postBody 가 trimStart 뒤 제목·「> 원본」 줄을 뺀다.

## 2026-12-11 단축키 O-38
- 구조: shell/keys.ts(순수 판단 + domKeyEnv) · shell/key-layer.tsx(KeyLayer·useRovingList·useKeyAction). 화면은 등록만 한다.
- 함정(미리 보기): puppeteer `keyboard.press("/")` 는 code NumpadDivide 를 보낸다 → 시험은 press("Slash"). 실제 키보드 / 는 Slash.
- 함정: 시험 core 의 demo 세션 a0001(needs_attention)은 지시 칸 Esc 가 중지(isStopKey — preventDefault)라 칸을 안 벗어난다. 쉬는 세션(a0003)에서 Esc → 벗어남 → G O 확인.
- 가설(확인 못 함): macOS 한글 입력기에서 글칸 밖 keydown 이 keyCode 229 로 올 수 있다. 그래서 229 는 따로 버리지 않고 isComposing 만 본다(글칸은 어차피 거른다). 미리 보기는 CDP 로 code KeyG·key 「ㅎ」·keyCode 229 를 보내 G→O 가 됨을 봤다.
- 함정: 목차 단 아래 도구·자료실·알림함 링크에 title 을 달면 shell.test·tools.test 의 마크업 견주기가 깨진다 — 달지 않았다.
- 미리 보기 판: 시험 core 웹 28870(OTTO_TEST_MODE=1·ACCESS off·SECRETS memory·BACKGROUND off·WEB_DIST_DIR=scratchpad 빌드), seed.ts 데이터, puppeteer-core(akadia-studio/web/node_modules) headless Chrome 1440×900. 38개 확인 모두 통과(G 아홉 · 한글 흉내 둘 · 1.4초 넘김 · J/K/Enter 오늘·작업실·방·심부름·알림함·자료실·도구·모든 세션 · N · 글칸 Esc · / · 지시 칸 Esc 뒤 G O · [ ] · ⌘K 「단축키」 · ? 표 밝은·어두운).

## 2026-12-11 음성 조작 모드 V1 O-37
- 결정: 듣기는 받아쓰기(dictate.ts) 재사용 + keep 옵션. core 는 말끝마다 { t: "utterance" }, 웹은 limit·끊김에서 새 토큰으로 다시 붙고 물러나는 연결의 남은 마디도 받는다. 쪽지는 voice/voice-slip.tsx 가 .shell 안에 제 React 뿌리로.
- 함정: 같은 작업 폴더를 다른 세션이 동시에 고치고 있었다(커밋 전 변경 30여 개). git worktree(../otto-voice, 가지 voice-mode)로 나눠 일했다. 결정 번호도 겹칠 뻔했다(O-37·O-38·O-39 를 세 세션이 나눠 씀) — 번호는 커밋 직전에 origin/master 의 decisions.md 로 다시 확인한다.
- 함정(미리 보기): 뜻 칩 줄 끝에 칩을 더하면 폰(390)은 칩 줄이 넘쳐 잘리고, 넓은 화면 dock 은 .shell-chip__word 를 숨겨 낱말만 있는 칩이 빈 칸이 된다.
- 함정(미리 보기): OttoDot 「listening」 꼴은 점 옆에 파형 줄이 붙어 OTTO 줄 점 칸(20px)을 넘어 자리표시 글과 겹친다 → 점은 그대로 두고 둘레 고리만.
- 함정(미리 보기): headless Chrome 에서 JS focus() 는 focus 사건을 안 낸다 → Emulation.setFocusEmulationEnabled. 같은 주소(해시만 다름)로 Page.navigate 하면 새로 읽지 않는다 → about:blank 를 사이에. 서비스 워커가 옛 index 를 내면 user-data-dir 을 새로.
- 미리 보기 판: 시험 core 웹 28890(28870 은 다른 세션이 씀), seed.ts 데이터, headless Chrome CDP 28899 + --use-fake-device-for-media-stream, /api/dictate 와 받아쓰기 WebSocket 은 페이지 안 가짜로 바꿔 ready·글·utterance 를 흘렸다.
- [2026-12-11] 늘 보이는 사용량(O-40): 웹 shell/usage-glance.tsx(UsageLine 목차 단 · DeskUsage 폰 데스크 윗변), 셈 usage.ts usageGlance. 함정: GET /api/usage 는 45초 넘게 묵었으면 cswap list 를 부른다 — 늘 보이는 표시처럼 자주 묻는 곳은 ?cached=1(읽어 둔 값만). 시험 core(OTTO_BACKGROUND=off)는 5분 표본이 없어 cached 가 비어 있으니 미리 보기에서는 /api/usage 를 한 번 불러 채운다. 목차 단은 1440×900 에서도 넘친다 — 위는 .shell-contents__scroll 안에서만 스크롤, 아래 묶음은 .shell-contents__dock(스크롤 밖). sticky 로 아래 일부만 붙이면 그 위 줄(도구·자료실·알림함)을 덮는다(효과 없던 시도).
- [2026-12-11] 유튜브 → 글 썸네일(O-40): /api/videos/thumb/:id 가 data/videos/thumbs 에 받아 둔다(CSP 때문에 바깥 주소 직접 X). 미리 보기 seed 는 지어낸 PNG 를 미리 둔다 — 안 두면 시험 core 가 가짜 ID 로 i.ytimg.com 을 부른다.

## 2026-12-11 음성 조작 모드 V2 O-37(규칙 조작)
- 결정: 판단(parseVoice·pickByName·isDanger·runIntent)은 순수, DOM 은 act.ts domEnv 하나. 자리 이름은 단축키 GO_KEYS 를 그대로 읽는다(자리가 늘면 같이 는다).
- 함정: 말은 빈칸을 뺀 꼴로 견주는데 그 꼴을 쪽지에 그대로 보이면 「전부보기」처럼 읽기 어렵다 → 누르기는 보여 줄 이름(say, 말한 그대로에서 말끝만 뗌)을 따로 든다.
- 미리 보기 확인(시험 core 28890 · CDP 28899 · 페이지 안 가짜 받아쓰기 연결로 말 흘리기): 폰 390·넓은 1440 에서 「기록 탭」→#/records, 「아래로」→본문 scrollTop 675(폰)·720(넓은), 「맨 위로」→0, 「오늘 탭으로 가 줘」→#/today, 「전부 보기 눌러」→넓은 화면 #/workshop/projects(폰은 화면 밖이라 못 찾음), 「뒤로」, 「메일 보내기 눌러」→못 찾음, 「그만」→쪽지 닫힘. 8마디 중 8마디가 뜻대로(분모: 화면 꼴마다 흘린 8마디).

- [2026-12-11] 계획 처음부터 다시(O-41): core plan/archive.ts PlanArchive(서비스 "plan.archive", api/plan-archive.ts), 웹 plan/reset-view.tsx(PlanUpkeep·ResetSheetBody·upkeepActions). 보관은 kv plan.archive.<id> 한 덩이(마이그레이션 없음 — 같은 날 다른 세션의 마이그레이션 번호와 안 겹치게). 함정: 목표를 지우면 트리거 goals_unlink 가 할 일 묶음을 풀고 프로젝트 태그를 지우며, 기간이 끝난 아래 목표의 parent_id 는 FK SET NULL — 되살리려면 셋 다 덩이에 적어 둬야 한다(childLinks·todos·tags). 함정: 매일 질문 goals() 는 올해 목표가 없으면 모든 live 목표(지난 주 것 포함)로 떨어졌다 → 기간이 끝난 것은 뺌. 함정: 화면의 planEmpty 는 목표·인생 층만 보고 마치지 않은 인터뷰는 모른다 — core 가 409 를 주면 웹은 오류 대신 그 줄에서 「바꾸기」를 묻는다 — apps/core/src/modules/plan-archive.test.ts·apps/web/src/plan/reset.test.tsx
- 미리 보기 판(O-41): seed.ts 데이터, 시험 core 웹 28874(OTTO_WEB_DIST_DIR=시험 빌드), headless Chrome CDP 28877 로 손질 줄 → 시트 → 비움 → 지난 계획 → 되살리기를 390·1440 두 번 돌림(되살린 뒤 목표 14개 그대로).

## 2026-12-11 음성 조작 모드 V3 O-37(모델·번호)
- 결정: 모델은 core 한 곳(/api/voice/interpret, modules/voice.ts) — 웹은 목록(번호·이름)만 보내고 답대로 한다. 감사 로그는 글 길이·목록 수·답 종류·ms 만.
- 기준값: scripts/eval-voice-interpret.ts(haiku · 실제 호출 12번) 11/12, 중앙값 2,830ms. 처음 지시문(여럿이면 모름) 9/12 — 「러닝 크루 거」가 목차 링크·카드 둘이라 모름으로 빠졌다 → 후보 배열로 바꿈.
- 함정: 위험 단추 정규식을 긴 카드 이름 전체에 대면 상태 글(「승인 기다림」)에 걸린다 → 긴 이름은 끝 8자만.
- 함정: 할 일 줄은 동그라미 단추(「… 끝냄」)와 줄 단추(「… — 누르면 끝냄」)가 둘이라 번호가 두 배로 붙었다 → 같은 줄·「누르면」만 다른 이름은 하나로(dedupeTargets).
- 함정(미리 보기): 오늘 화면은 처음 열 때 「지금」 줄로 내려가 있고, 자리 링크로 다시 오면 맨 위라 할 일 줄이 화면 밖이다 — 「끝냄 눌러」가 못 찾은 것은 정상(화면 밖은 안 누름).
- 함정: sips -c 의 --cropOffset 은 「세로 가로」 차례다.
- 미리 보기 확인: 넓은 1440 「번호 보여 줘」→ 57개, 「3번」→ #/plan, 「아래로」 뒤 「끝냄 눌러」→ 번호 5개, 「2번」→ 그 할 일 끝냄, 「번호 지워」·「그만」. 모델 길은 시험 core 에 열쇠가 없어 409 → 「못 알아들었어요」만 봤다(모델 답은 eval 로 잼).

## 2026-12-11 음성 조작 모드 V4 O-37(말 확인·치기·넘기기)
- 기준값: scripts/eval-voice-interpret.ts --open 4(haiku 열어 둔 세션) 12/12·중앙값 1,191ms·최대 2,109ms. --open 12 는 11/12·1,345ms — 앞 물음이 문맥으로 쌓여 흐려진다. V3 askOnce 2,830ms.
- 함정: 위험 낱말은 화면의 실제 단추 글로 맞춰야 한다 — 세션 권한 카드는 「승인」이 아니라 「허락」이었다(미리 보기에서 확인 없이 눌림). 낱말을 더할 때 tsx 의 단추 글·aria-label 을 훑을 것(단추 글이 변수인 것은 화면에서).
- 함정(미리 보기): 다시 빌드해도 같은 Chrome 프로필이면 서비스 워커가 옛 빌드를 낸다 — 빌드마다 --user-data-dir 를 새로. 옛 빌드로 「허락」이 실제로 눌려 가짜 세션 권한 카드가 사라졌다 → seed 를 새로 하고 core 를 다시 띄움.
- 함정: React 제어 입력칸은 value 만 바꾸면 상태가 안 바뀐다 — HTMLTextAreaElement.prototype value setter + input 이벤트(act.ts setField). 보내기는 form.requestSubmit().
- 함정: 「오토」 부름 판정은 뒤에 「야」·빈칸이 있어야 — 「오토바이」가 부름으로 잡혔다.
- 미리 보기 확인: 넓은 세션 화면 6마디(치기·잇기·비우기·치기·보내기 → 「보냈습니다」·「오토야」 넘기기) 모두 뜻대로. 폰 세션 화면 「허락 눌러」→ 물음, 「아니」→ 안 누름, 「허락 눌러」·「응」→ 누름(audit cc.permission.delivered allow). 폰 오늘 화면 「오토야 할 일 우유 사기」→ OTTO 줄로 가서 답(시험 core 는 모델 없어 「답하지 못해요」), 「…라고 써 줘」·「보내」.

- 함정: `pnpm check-secrets | tail -1 && git commit` 은 실패를 파이프가 삼켜 커밋까지 간다(bd9f833 — 시험의 가짜 열쇠 꼴로 걸림). check-secrets 는 파이프 없이 돌리거나 `set -o pipefail`. 가짜 열쇠 글은 조각을 이어 만든다.

## 2026-12-11 말로 조작 켜기 한 자리 O-43
- 결정: 켜기 단추는 voice/voice-toggle.tsx VoiceToggle 하나 — 목차 단 dock 「나와 OTTO」 줄(넓은·중간)과 App 의 Frame status(폰 상태 점 옆)에 놓는다. 세션 줄 네모·OTTO 점은 표식만. 단축키 V(keys.ts voice 명령, KeyEnv.voice).
- 함정(미리 보기): 폰 상태 점(.shell-main__status)은 지면과 함께 스크롤된다 — 오늘 화면은 「지금」 줄로 내려가 열려 그 옆 단추가 y=-1316. 세션 화면이 아니면 position fixed 알약으로 둔다. 세션 화면 폰 머리는 상태 점 + 단추 자리만큼 padding-right(.shell:has(.shell-main__status .voice-toggle) .ccs-head).
- 미리 보기 판: seed.ts, 시험 core 웹 28860(OTTO_WEB_DIST_DIR=시험 빌드), puppeteer-core(akadia-studio/web, 내보내기 경로 lib/puppeteer/puppeteer-core.js) headless CDP 28869, /api/dictate·/api/voice/warm·받아쓰기 WebSocket 은 페이지 안 가짜. 390·1440 오늘·계획·세션·켬 + 어두운 둘 — 12장 모두 단추가 보이고 세션 줄 네모 0개.

## 2026-12-12 「시간 따라」 빛 O-44
- 결정: 기본 테마 「시간 따라」 — ui/daylight.ts(NOAA 해 고도, 서울) → <html data-theme="time"> 의 --side·--dusk 를 분마다. tokens.css 가 낮/밤 값과 넘어가는 자리 값(--tw-*, daylight.ts TWILIGHT 에서 만든 hex)을 oklab color-mix. 첫 그리기는 public/theme.js 가 같은 식(시험이 같은 값인지 본다). 오늘 화면 저녁판 먹지(.shell.d-dark)는 걷음.
- 기준값: 고도 +8° → -10° smoothstep, 넘어가는 자리 -1°(해넘이 0~1분 뒤). 서울 넘어가기 앞 44~55분·뒤 43~54분(12·3·6월 계산 출력). 대비 최저 4.51(ink-3/paper-sunk, 낮 그대로 값) — 모든 단계 0.05 간격 4.5 이상.
- 함정: 종이와 먹을 그냥 한 값으로 섞으면 가운데(0.5)에서 글자와 종이가 같은 밝기가 된다. 밝은 쪽 ink-3 가 종이 위 4.94 라 종이를 조금만 낮춰도 AA 가 깨진다 → 낮 쪽·밤 쪽을 따로 물들이고(글자도 먹 쪽으로 같이) 넘어가는 분에 --side 만 1.2s 로 옮긴다.
- 함정: oklch 로 섞으면 따뜻한 종이(색상각 85°)와 푸른 새벽빛(255°) 사이 짧은 호가 초록을 지난다(#E2EAE2 민트 종이) → oklab.
- 함정: 면을 한 빛 색으로 섞으면 paper·raised·sunk·rule 이 한 색으로 모여 괘선이 사라진다 → 면은 종이가 옮긴 만큼(oklab 차) 같이 옮긴다.
- 함정(미리 보기): Chrome --headless --screenshot --virtual-time-budget 은 이 앱에서 끝나지 않았다(2분 넘게 멈춤) → puppeteer-core(akadia-studio/web/node_modules, lib/puppeteer/puppeteer-core.js).
- 미리 보기: ?light=17:08 · ?light=2026-06-21T19:40 · localStorage otto.lightAt. 시험 core 28860, 캡처 /private/tmp/claude-501/s/358505412580/scratchpad/daylight-{today,session}-{1440,390}-HHMM.png.

## 2026-12-14 심부름 프로필별 · 루틴 · 이름 · 고정 O-45
- 결정: 프로필 낱말 줄(LensRail) 하나가 시킬 곳과 거르기를 함께 정한다(errands.tsx). 루틴은 tasks/routines.ts 가 ~/.aside/u/<n>/state.db(표 routines·sessions)를 readOnly 로 읽고, 지난 실행 결과만 `session inspect` 로 받는다(세션 updated_at 이 그대로면 다시 안 부름).
- 실측(Aside CLI 2.26.1210.2014): 루틴 명령 없음 · 루틴 실행 세션은 `session list` 에 안 나옴 · `session inspect <id>` 는 답을 줌. 프로필은 sessions.browser_binding.profileId.
- 함정: Aside 가 2.26.1210 에서 세션 기록 파일 messages.jsonl 을 남기지 않는다(2026-12-14 u0 세션 폴더 81개 중 0개). 놓친 대화 가져오기가 조용히 빈 말로 들이고 있었다 — 고친 것은 아래 「Aside 대화 기록」.
- 함정: 루틴 표는 Aside 안쪽 꼴이라 새 판에서 바뀔 수 있다. 바뀌면 그 계정만 failed 로 빠지고 화면에는 루틴 장이 안 보인다.
- 미리 보기: 시험 core 28840 + puppeteer 가 /api/aside* 를 가짜로 가로챔(scratchpad/err45/run.mjs). 1440·390 에서 가로 넘침 0, ⋯ 44×44.

## 2026-12-14 Aside 대화 기록 되살리기(O-45 뒤)
- 측정(운영 DB): 맥에서 직접 해 들어온 대화 55개 모두 첫 질문이 없었다(13개는 말이 0개, 42개는 답부터 시작).
- 고침: tasks/transcript.ts 가 ~/.aside/u/<n>/state.db 표 session_turns(한 줄 = 한 차례, 칸은 JSON 배열 글, 때는 unix 초)를 readOnly 로 읽는다. core 가 켜진 뒤 대화마다 한 번은 때가 그대로여도 기록과 견줘 빠진 말을 되살린다.
- 함정: 통째로 바꿔 지으면 기록에 안 남은 OTTO 쪽 말이 사라진다(예행에서 3개) → mergeTranscript 가 합친다. 빠진 말은 차례 수가 아니라 글로 견준다.
- 함정: 못 읽은 것을 빈 목록으로 돌려주면 고장이 안 보인다 → 던지고, 프로필마다 한 번 로그 「대화 기록을 읽지 못했습니다」, synced_at 을 비워 다음 차례에 다시 본다.
- 예행(운영 DB 사본 + 실제 CLI): 56개 되살림(들어온 55 + 옛 마스터 1), 메시지 307 → 424, 사라진 말 0, 빈 대화 0, 1.2초.
- 확인 전: 도는 중인 차례가 session_turns 에 미리 들어오는지(끝난 줄만 봤다). 미리 들어와도 끝나기 전 글은 답으로 치지 않는다.

## 2026-12-14 모바일 편의성 W2(O-47 — 폰 밀도 · 방 세션 먼저 · 승인 2탭)
- 기준값(390×844, seed.ts, measure 스크립트는 .shell-main scrollHeight 와 첫 줄 getBoundingClientRect): 세션 목록 1302→926 · 첫 줄 433→261, 방 2331→1700 · 첫 세션 줄 702→323, 설정 2558→1874. 데스크 카드 윗변 y 744.
- 함정: 폰 토큰은 `.shell[data-layout="phone"]` 에 걸었다 — Sheet 는 createPortal 로 .shell 밖이라 넓은 값이 남는다(의도). 폰 전용 값은 tokens.css·각 화면 css 에 이 선택자로(shell.css 아님).
- 함정: 방을 폰에서 flex column + order 로 바꿀 때 `.ws-room__bands` 는 display:contents 여야 띠마다 order 가 먹는다. 「.ws-band + .ws-band」 형제 여백 규칙은 사이에 「지금 상황」이 끼면 안 맞아 띠마다 margin-top 으로 덮었다.
- 함정: 빈 띠 숨김은 「읽는 중」·「읽지 못했어요」를 빼야 한다(실패가 폰에서 조용히 사라짐). bandEmpty() 가 그 판단.
- 함정: 방 목차 낱말 사이 틈(gap 8)을 그대로 두고 낱말을 44 로 넓히면 줄이 벌어진다 → 틈 0 + 낱말 좌우 안쪽 8, 첫 낱말은 왼쪽 -8 로 줄 머리에 맞춤. 인주 점(::after right -8)은 right 0.
- 남은 것(가설): 「말로 조작」 알약(W1 몫)이 방 붙은 목차와 작업실 머리 오른쪽을 덮는다 — W1 이 알약을 옮기면 사라진다.

## 2026-12-14 모바일 편의성 W3 — 알림함 · 할 일 줄 · 계획 눈금 · 달 눈금 · 마이크 칸(O-48)
- 원인: 알림함·도구 괘선이 화면 끝 44pt 앞에서 끝난 것은 shell.css `.shell-screen > :first-child { padding-right: 44px }` 가 깊이 1 화면에서 지면 통째에 걸렸기 때문(뒤로 줄은 .shell-screen 밖 앞 형제라 첫 자식이 지면이 된다).
- 함정: 이 규칙의 선택자를 바꿀 때 무게를 올리면 안 된다. 계획(plan.css)·기록(book.css)·작업실(workshop.css)이 0,6,0 으로 덮는다. `.shell-screen:where(.shell-main > :first-child)` 로 무게 0,5,0 을 지켰다.
- 함정: 미리 보기 tour 의 js 는 hash 를 바꾼 바로 뒤에 돈다 — 새 화면 요소가 아직 없다. setTimeout 으로 미루거나 measure 의 pre 단계를 쓴다. 기준선 16-today-task-menu 가 안 찍힌 까닭은 ⋯ 단추에 글자가 없어서(svg 아이콘) 「⋯」 글자로 못 찾은 것 — `.today-todo__more` 로 찾아 scrollIntoView 뒤 누른다.
- 함정: Scale 을 CSS 로만 가로로 눕히면 문지르기가 여전히 y 로 칸을 센다(44px 줄 안에서 손가락이 떨리면 칸이 튄다). orientation="horizontal" 로 x 로 세게 했다.
- 기준값(390×844, 같은 시드): 알림함 줄 오른 끝 346 → 366 · 계획 지면 폭 342 → 382, 문장~값 간격 12px · 들은 것 마이크 칸 141 → 46(펼침 173) · 할 일 고리 32×44 → 44×44, 몸통 34 → 44 높이.
- 남김: WordLink(.d-word) 낱말 「끝냄」 26×44 · 「날짜」 26×44 · 「고치기」 39×44 와 기록 LensRail 낱말(13~43 폭)은 44 폭이 안 된다. WordLinks·LensRail 꼴은 다른 세션 몫이라 두었다.
- 측정 스크립트: scratchpad/w3/measure.mjs + common.js(가로 넘침 · 44 미만 누름 칸 · 상자).

## 2026-12-14 모바일 편의성 W1
- 결정: O-46 — 폰 말로 조작 켜기는 데스크 OTTO 줄 마이크 왼쪽(세션 화면은 작성기 아래 줄), 자리 줄은 스크롤로 안 접음, 데스크 OTTO 점 = 「나와 OTTO」 단추, `.shell` 높이 = var(--app-h, 100dvh).
- 함정: --app-h 는 App useViewportHeight 가 늘 달고 있었지만 D2-9(848e82f)에서 `.shell` 이 100dvh 로 바뀐 뒤 아무도 읽지 않았다. 자판 대응 코드가 "있어 보이는데" 죽어 있던 꼴 — 변수를 단 쪽과 읽는 쪽을 같이 grep 할 것.
- 함정(미리 보기): headless Chrome 에서 Runtime.evaluate 로 focus() 해도 페이지가 초점이 없으면 React onFocus 가 안 불려 데스크가 쓰는 중으로 안 바뀐다 → `Emulation.setFocusEmulationEnabled {enabled:true}` 를 먼저.
- 함정(미리 보기): 자판 흉내는 초점 뒤 `Emulation.setDeviceMetricsOverride` 390×508. 이 흉내에서는 innerHeight·100dvh 도 같이 줄어서 --app-h 를 안 써도 맞게 보인다 — iOS 의 「100dvh 는 자판에 안 줄어듦」은 흉내로 못 잡는다(실기기에서 볼 것).
- 함정: `background-clip` 을 쓰고 아래에 `background:` 줄임꼴을 쓰면 clip 이 초기화된다(보내기 원이 44 로 커짐). `background: var(--rule) content-box` 한 줄로, 켜짐은 background-color 로.
- 함정: 「글자 크게」(html 18px)에서 px 컨테이너 질의(@container max-width 359px)는 안 걸려 뜻 칩 줄 「+ 사진」이 잘렸다 → rem 으로(컨테이너 질의의 rem 은 뿌리 글자 크기를 따른다).
- 기준값(390×844 시드): 데스크 장 366×92, OTTO 점 단추 44×48 @x18, 말로 조작 44×44 @x286, 마이크 44×44 @x330. 세션 머리 93px, 이름 칸 226px. 보내기 누름 칸 44(원 36). 세션 작성기 상자 위변은 창 아래에서 104px — 말로 조작 쪽지(.shell[data-session] bottom 116px)와 안 겹친다.
- 함정: 누름 칸을 44 로 키우면 이웃 칸과 겹치기 쉽다 — 세션 머리 이름 단추(44)와 둘째 줄을 -8px 겹치자 모델 낱말과 4×8 겹침, ⋯ 와 상태 점은 원래 4px 겹쳐 있었다. getBoundingClientRect 쌍 겹침 검사로 0 을 확인할 것.
- 미리 보기: 웹 28910·CDP 28919, scratchpad w1/probe.mjs(누름 칸·뷰포트·초점 글자 크기 측정), w1/final/.

## 2026-12-14 모바일 편의성 조정(O-49)
- 일꾼 셋(W1 셸 O-46 · W2 밀도 O-47 · W3 화면 O-48)을 따로 재면 숫자가 어긋난다(W2 는 할 일 고리를 32 로, W3 는 44 로 잼 — 서로 다른 가지). 합친 master 한 벌로 다시 잴 것.
- 겹침 검사에서 떠 있는 데스크·붙는 머리·스크롤 안 본문은 층이 다르다 — 「가장 가까운 fixed/sticky/스크롤 조상」이 같은 쌍만 겹침으로 센다. 안 그러면 데스크 아래로 스크롤된 줄이 수십 개 겹침으로 잡힌다.
- 공통 부품에 누름 칸 음의 여백(.d-word margin-inline -9px)을 주면 이미 안쪽 여백으로 넓힌 곳(방 띠 목차 O-47)과 더해져 이웃끼리 14px 겹쳤다 → 그 자리에서 margin-inline 0.
- 렌즈 줄 규칙을 .d-word 블록 옆(파일 위쪽)에 두면 아래쪽 .d-rail__item { padding: 0 } 이 같은 무게로 덮는다 — 미디어 질의도 무게를 올리지 않는다. 원래 규칙 뒤에 둘 것.
- 기록장 폰 머리 줄 오른쪽 비움은 따로 정의된 규칙(.shell:not(mid):not(wide) .book-head__top, 파일 아래쪽)이 이긴다 — 같은 선택자를 새로 쓰지 말고 그 규칙을 고칠 것.
- 측정: /tmp/…/scratchpad/measure.mjs <cdp> <web> <w> <h> '<hash 배열 JSON>'.

## 2026-12-14 세션 답 글 그림이 깨져 보임
- 사용자 제보(폰 세션 화면): `![2화 새 그림 미리보기](/tmp/claude-501/s/…/scratchpad/deep7-v2.jpg)` 가 깨진 그림 아이콘. 답 글 마크다운(turn.tsx REPLY_MD)에 img 처리가 없어 맥의 로컬 경로를 브라우저가 그대로 받으려 했다.
- 고침: replyImageSrc — 세션 폴더(cwd) 안 그림은 파일 탭 원본 길(…/files/raw?path=), http(s) 는 그대로, 그 밖은 「그림 · 이름 — 세션 폴더 밖 파일이라 여기서 못 열어요」 한 줄. 받다 실패하면 「받지 못했어요」.
- 남은 것: 세션 폴더 밖(스크래치패드 /tmp/claude-<uid>/…) 그림은 여전히 못 본다. 파일 API 는 레포 안만 열게 돼 있다(보안 경계) — 넓히려면 사용자 결정.

## 2026-12-14 세션 스크래치 파일 보기(O-50)
- 정한 범위·까닭은 decisions O-50. 위 「세션 답 글 그림이 깨져 보임」의 남은 것을 사용자 결정(「넓혀」)으로 닫았다.
- 함정: RELAY_CAPS 가 `files.scratch` 로 20개 — 옛 core 의 hello caps 상한(z.array().max(20))에 닿았다. 다음 relay 기능은 caps 를 늘리지 말고 묶거나, core 상한을 먼저 올려 배포한 뒤에 늘린다(상한을 넘기면 옛 core 가 hello 를 통째로 거절한다).
- 함정: 옛 relay 는 FilesOp 스키마에 없는 op 가 든 files 명령을 통째로 버린다(답 없음 → core 가 DOCS_WAIT_MS 기다림). 그래서 hub.files 가 caps 를 먼저 본다 — 새 op 를 더할 때마다 caps 확인이 필요하다.
- 함정: /tmp/claude-501 에는 scratchpad 말고도 Claude Code 가 쓰는 폴더(`-private-tmp-…`·`-private-var-folders-…` 작업 출력)가 있다 — 범위는 사용자 결정대로 /tmp/claude-<uid>/ 전체. 비밀 이름 막기가 유일한 내용 거름이다.
- 함정: 스크래치 그림은 files/raw 로 받는다(바로 보기 files/view 는 스크래치를 안 받음). raw 는 svg 를 octet-stream 으로 주므로 답 글 그림에서 svg 는 뺐다(레포 svg 그림도 같은 까닭으로 원본 길에서는 안 그려질 것 — 가설, 확인 안 함).
- 파일 탭 주소의 절대 경로는 `…/files//tmp/claude-501/…`(빈 첫 조각)로 오가고 parseHash 가 그대로 되돌린다(files-tab.test). 이 꼴의 주소는 FilesTab 이 ScratchPane(트리 없음)으로 그린다.
- 측정: 이 맥 실제 /tmp/claude-501 에서 relay answerFiles 를 직접 불러 봤다 — `/tmp/…`·`/private/tmp/…` 꼴 모두 ok, 같은 폴더 `.env` denied, `/tmp/claude-502/…` denied, 없는 파일 missing(시험 파일은 지움). 운영 relay·core 는 건드리지 않았다.

## 2026-12-14 폰 자판 위 입력(보이는 창 따라가기)
- 사용자 제보: 폰에서 입력하려 하면 입력창이 자판 위로 안 올라온다 — 10번 중 8번.
- 원인(측정): iOS 는 자판이 올라와도 레이아웃 창(100dvh·position fixed 의 기준)을 줄이지 않고 보이는 창(visualViewport)만 줄이고 아래로 민다(offsetTop>0). 옛 길은 --app-h 만 줄이고 window.scrollTo(0,0) 로 되돌리려 했는데, iOS 가 그 뒤에 다시 밀면 앱이 보이는 창 위쪽에 붙은 채 남았다. 시트 판(.d-sheet-layer)은 inset 0 이라 시트 입력 줄은 늘 자판 뒤였다.
  - 흉내(Chrome, visualViewport 인스턴스의 height·offsetTop 을 덮어써 452·300 으로): 옛 빌드 데스크 y 352~444(보이는 창 300~752 의 위쪽) · 시트 아래변 844(자판 뒤). 새 빌드 데스크 652~744 · 시트 아래변 752(자판 바로 위).
- 고침: shell/viewport.ts followViewport — --app-top(offsetTop)·--app-h(height)를 달고 .shell 과 시트 판을 position fixed 로 그 자리에 붙인다. vv resize·scroll, focusin·focusout 뒤 1초 매 프레임 다시 잼(iOS 가 이벤트를 빠뜨림). 손으로 확대(scale>1)한 때는 따라가지 않음. 본문 단 초점 칸은 자판이 자리 잡은 뒤 scrollIntoView(nearest) + scroll-padding-bottom(데스크 높이)로 데스크 뒤에 숨지 않게. 시트 높이는 dvh 대신 --app-h 의 비율.
- 함정: Chrome 에서 visualViewport 를 흉내 내려면 Window.prototype 게터를 덮어써도 안 먹는다 — 인스턴스(window.visualViewport)에 height·offsetTop 게터를 defineProperty 하고 그 인스턴스에 resize·scroll 을 dispatch. addScriptToEvaluateOnNewDocument 는 Page.enable 뒤에.
- 함정: 이 맥 Xcode 에는 Simulator.app 이 없고(simctl 만), safaridriver 는 시뮬레이터 세션을 못 만든다 — 실제 iOS 자판 확인은 실기기로.
- 남은 것: 실기기 확인(사용자). 시트 끌기 계산(vh())은 아직 innerHeight 기준.

## 2026-12-14 두뇌 제공자 층(O-51 ①)
- 결정·자리는 decisions O-51 ①. 새 모델 부르는 곳을 만들면 `brainFor("light")`(도구 없음)를 먼저 보고, null 일 때만 Agent SDK 를 부른다 — 시험이 queryFn 을 넣은 길은 `o.queryFn ? null : brainFor(...)` 로 두뇌를 건너뛴다(시험 가짜 SDK 가 그대로 돈다).
- 함정: brain 모듈을 base 바로 뒤에 두면 agent.test 「agent 가 base 바로 뒤」가 깨진다 — agent 바로 뒤에 둔다. agent 는 런타임을 처음 쓸 때(모든 setup 뒤) services "brain" 을 찾으므로 순서가 뒤여도 된다.
- 함정: KeychainSecrets 는 값을 base64 로 넣고 읽는다(secrets/keychain.ts). run-core.sh 처럼 `security … -w` 로 날값을 넣으면 core 의 secrets.get 이 엉뚱한 글을 돌려준다 — 두뇌 열쇠는 화면(/api/brain/keys)으로 넣거나 base64 로 넣는다.
- 함정: 대화 어댑터(brain/chat.ts)가 내는 메시지는 ThreadSession.handle 이 `parent_tool_use_id !== null` 이면 버린다 — 꼭 null 을 넣는다. 모델 실패는 SDK 처럼 result success + is_error 로 내야 runtime turnFailure(보고·코치 턴은 저장 안 함)가 같은 길로 다룬다.
- 함정: 가짜 QueryFn 이 동기로 던지면 ThreadSession 생성자에서 던져 runtime.send 가 바로 던진다(턴 이벤트가 아님) — brain/chat.test.ts.
- 함정: OpenAI 함수 이름은 `^[a-zA-Z0-9_-]{1,64}$` — 묶음(32)+도구(64) 이름이 길면 `mcp__묶음__도구` 가 64자를 넘어 그 도구는 OpenAI 호환 대화에서 빠진다(registryToolDefs). 지금 도구는 모두 안에 든다.
- 측정: core vitest 바꾸기 전 200 파일 2147 시험 → 뒤 203 파일 2180 시험(바깥 서비스·진짜 CLI 부름 없음 — 가짜 fetch·spawn·findBin).

## 2026-12-14 힉스필드 크레딧 O-52
- 실측(CLI 1.2.2): `account status` 는 잔액·요금제뿐, 다음 초기화 때가 없다. `account transactions` 에 충전(grant 「Subscription Credits」)과 그 직전 남은 것 없애기(deduct 「Subscription Credits Reset」)가 남는다. 처음 읽기 5.2초(여러 쪽), 그 뒤 1.2초.
- 로그인이 풀리면 exit 2 + 「Run: higgsfield auth login」, 통신이 끊기면 exit 3 이고 그 안내가 없다 → 안내 글로 가린다.
- 함정: 30일짜리 달(11월)은 월·연 구독 셈이 같은 날이라 간격으로 못 가린다. 31일 달을 한 번 지나야 안다.
- 함정: vitest 는 생성자 parameter property 를 통과시키지만 core 는 Node 가 TS 를 바로 읽어 죽는다 → typecheck(erasableSyntaxOnly)를 꼭 본다.

## 2026-12-14 자체 로그인·첫 실행 마법사(O-51 ②-1)
- 결정·자리는 decisions O-51 ②-1. 운영은 OTTO_ACCESS_MODE=enforce·CF_ACCESS_TEAM_DOMAIN 이 있어 access 그대로 — .env 에서 둘을 지우면 builtin 이 되어 주인 만들기 화면이 뜬다(조심).
- 함정: accounts 모듈은 cfg.claudeOauthToken 을 게터로 바꾼다(setter 없음) — 그 뒤에 대입하면 strict 모드에서 던진다. 앱에서 넣은 Claude 토큰은 켤 때(모듈 전) cfg 에 넣고, 그 뒤 바꾼 것은 다시 켜야 들어간다.
- 함정: 시험에서 app.request 는 Host 머리를 넣지 않는다 — 자체 로그인 시험은 host 를 직접 넣는다(localhost 면 코드 없이·Secure 없이).
- 함정: 새 파일에 생성자 parameter property(private readonly x 를 생성자 인자에)를 쓰지 않는다 — Node 가 TS 를 바로 읽어 죽는다(O-52 함정과 같음).
- 함정: KeychainSecrets(base64)와 run-core.sh(날 값)가 같은 이름을 쓰면 엉킨다 → 앱에서 넣는 열쇠는 otto-app-* 이름.
- 시간대: 하루 경계·시각은 @otto/shared/tz(localDay·zonedMs·dayBounds·wallClock·isoOffset). 서울이면 옛 셈과 같은 값 — 새 코드에 `+09:00`·`9 * 3600_000` 을 쓰지 않는다.
- 미리 보기 판: seed.ts 폴더, 시험 core 웹 28840(OTTO_AUTH=builtin·OTTO_TEST_MODE=1·SECRETS memory·BACKGROUND off·OTTO_PUBLIC_WEB_URL=http://localhost:28840·WEB_DIST_DIR=scratchpad 빌드), puppeteer-core headless 420·1280. http://localhost 로 열어야 패스키 낱말이 보인다(127.0.0.1 은 rpID 가 못 됨).
- 측정: core vitest 새 시험 파일을 더하기 전 204 파일 2187 시험 → 더한 뒤 206 파일 2213, web 뒤 127 파일 1565(앞은 안 잼), shared 25 파일 211, google 7 파일 142.

## 2026-12-14 영어판 바탕·시간대(O-51 ②-2a)
- 결정·자리는 decisions O-51 ②-2a. 화면 글은 `t("자리.열쇠")`, React 는 `const t = useT()`(언어가 바뀌면 다시 그림), 모듈 머리 표는 getter(`get label() { return t(...) }`). 열쇠를 더하면 ko·en 둘 다 — 빠지면 typecheck 가 깨진다.
- 함정: 첫 방문 언어 타이머 — 상태가 en 을 정한 뒤 2.5초짜리 브라우저 언어 타이머가 ko 로 되돌렸다(headless Chrome 이 맥 언어 ko 를 줌). 상태가 정하면 타이머가 아무것도 안 하게 했다(root.tsx useLangBoot decided). 시험(jsdom)에서는 안 보이고 캡처에서만 보였다.
- 함정: 컴포넌트 안 지역 변수 `t`(toast 글·loop 변수 `for (const t of …)`)가 `t()` 를 가린다 — 옮길 때 지역 변수 이름을 x·w·task 로 바꾼다. 한 파일에 둘 다 필요하면 `import { t as tr }`.
- 함정: JSX 안 문자열 속성을 python 으로 바꾸다 `{t(\"…\")}` 처럼 따옴표가 이스케이프된 채 남으면 tsc 가 「Invalid character」. 바꾼 뒤 typecheck 를 곧바로 돌린다.
- 함정: 글 앞뒤 빈칸·쉼표가 붙어 있던 조각(「 미뤄 둔 권유 N개도 있어요.」·「 · 마감 …」)은 빈칸까지 열쇠 값에 넣어야 한국어가 바이트 같다. JSX `</span> 잇지 못했어요` 는 `</span> {t(…)}`(같은 줄 빈칸은 남음).
- 함정: 영어 낱말이 길어 폰 자리 줄(6칸·칸 약 66px)에서 「Errands」「Workshop」이 붙었고, 목차 단 맨 아래 「Voice control」이 「Me & OTTO」를 두 줄로 밀었다 → `:lang(en)` 에서만 자리 줄 글 13px, 말로 조작 낱말은 「Voice」. 한국어 CSS 는 그대로.
- 함정: puppeteer 로 해시만 다른 주소에 goto 하면 다시 읽지 않는다(상태를 다시 안 물음) — reload. 앱은 SSE 가 있어 networkidle0 을 기다리면 30초 시간 초과 → load.
- 함정(시간대): ESM 은 import 를 먼저 평가해 main.tsx 의 setOwnerTimeZone 보다 모듈 머리 날짜 셈이 먼저 돈다 → 모듈 머리에서 날짜를 셈하지 않는다(MCP TOOLS 설명은 getter). `+86_400_000` 「다음 날」은 일광 절약 날 틀린다 — 날짜 글은 localDay 로 셈. demo-relay 의 `9 * 3600_000` 은 시간대가 아니라 「9시간 전」 가짜 값.
- 함정: 새 worktree 는 `pnpm install --frozen-lockfile --offline` 부터(node_modules 없음).
- 미리 보기 판: 시험 core 둘 — ko(28841, 기본 서울) · en(28845, OTTO_LANGUAGE=en·OTTO_TIME_ZONE=America/New_York), 둘 다 OTTO_TEST_MODE=1·SECRETS memory·BACKGROUND off·AUTH builtin·seed.ts 새 폴더·http://localhost. 마법사는 /api/auth/setup POST 로 주인을 만든 뒤 reload, 걸음은 「다음」(en 「Next」) 낱말로 누른다. 끄기는 lsof PID.
- 측정: 이 단계 뒤 pnpm test — shared 28 파일 257, web 129 파일 1579, core 208 파일 2228, g2 14 파일 194, google 7 파일 143 (앞: shared 25·211, web 127·1565, core 206·2213).
- 함정(②-2b coreAgent): 지역 `const t`(mcp/tokens.ts 의 `const t: Stored`)가 같은 함수 뒤에 있으면 앞의 `t()` 가 TDZ 오류 — 그런 파일은 `import { t as tr }`. command/service.ts 되돌리기 알림은 저장된 알림 끝말(「넣었어요」 등)을 떼는데, en 알림은 머리(「Added …」)와 「 — done」을 뗀다(language() 가 en 일 때만).
- 함정(②-2b g2Hud): 안경 앱 폰 화면 틀(mountUi)은 한 번만 그린다 — 언어가 바뀌면 relabelUi 가 data-i18n·data-i18n-label 을 다시 쓰고 drawn 을 비운다. CSS 안 한국어(진단 「펼치기·접기」 ::after)는 diagCss() 로 따로 넣는다. 템플릿 글 안 CSS 주석은 한글 세기가 화면 글로 센다 — JS 주석으로 옮김.
- 미리 보기 판(②-2b g2Hud): apps/g2 에서 `npx vite --port <288xx> --strictPort` → mock.html(가짜 글라스, core 없음) · localStorage otto.lang 을 넣고 reload · puppeteer-core(akadia-studio/web/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js) 420·1280.

## 2026-12-14 영어판 물결 공통 함정(O-51 ②-2b)
- 모듈 머리의 zod 까닭 글은 `{ error: () => t(...) }` 꼴로 써야 언어를 따른다(글을 바로 넣으면 모듈을 읽을 때의 언어로 굳는다).
- 글 묶음 짝 검사는 자리표를 ko·en 똑같이 요구한다. 한국어 조사는 자리표로 두고 en 에서는 빈 값으로 넘긴다.
- 지역 변수 `t` 가 많은 파일은 `import { t as tr }` 로 가져온다.
- Write 도구가 줄 끝 빈칸을 지운다 — 값 끝 빈칸이 뜻이 있는 글(listJoin 등)은 저장 뒤 확인한다.
- 에이전트 여럿이 같은 scratchpad 와 시험 포트 28800~28899 를 함께 쓴다 — 하위 폴더를 따로 쓰고, 포트는 빈 것을 골라 쓴 뒤 PID 로 끈다. 동시에 전체 시험을 돌리면 load 130~150 에서 core 시험이 시간 초과로 하나씩 깨진다(따로 돌리면 통과) — 판정은 조용할 때 다시 돌려서 한다.

## 2026-12-14 영어판 connectors·relay(O-51 ②-2b)
- relay 언어: core welcome 의 `lang`(선택 칸, caps 안 늘림) → core-link setLanguage. 처음은 OTTO_LANGUAGE(없으면 ko). 할 일·까닭은 open-items O-51 ②-2b connectors·relay.
- 함정: 한 줄 끝에 `// i18n-ignore` 를 붙일 때 줄이 삼항식 중간이면(`cond ? {…} // … : {…}`) 뒤가 주석이 되어 tsc 가 깨진다 — 윗줄에 따로 단다. 템플릿 글 안(셸 스크립트 등)에는 표지를 못 다니 파일 표지를 쓴다.
- 함정: connectors 의 actions.ts·docs.ts·text.ts 는 지역 변수 `t`(탭·할 일)가 많다 — `import { t as tr }`. relay 도 `{ t, cmdId }`(메시지 종류)를 써서 전부 tr.
- 함정: core cc.test 의 welcome 는 toEqual 로 꼭 맞춰 본다 — welcome 에 칸을 더하면 그 시험(3곳)도 고친다.

## 2026-12-14 README 스크린숏 영어판(O-51 ②-2 뒤)
- 가짜 데이터 영어판: `node scripts/preview/seed.ts --data-dir <폴더> --lang en --tz America/New_York`. build.ts 는 한국어로 다 만든 뒤 en.ts 가 DB 모든 글 칸(JSON 안 글·열쇠까지)·demo-relay.json·voice·videos·memory·blog 를 en-dict.ts 사전으로 바꾼다(전체 글 → 없으면 EN_PARTS 조각). 데이터 셈(날짜·개수·목표 측정)은 한 벌.
- build.ts 에 글을 더하면 en-dict.ts 에도 더한다 — seed.ts 가 「사전에 없어 한글이 남은 글」을 찍고, seed.test 영어판 시험이 untranslated 0 을 본다. 기준 시각·씨앗을 여덟 가지로 돌려 모은 것까지 넣었다(뽑는 패 글).
- --tz: 날짜·시각을 그 시간대 벽시계로 만든다(기본 서울 — 옛 데이터와 바이트 같음). 시험 core 의 OTTO_TIME_ZONE 과 맞춰야 오늘 일정·들은 것 시각이 맞다. buildPreview 가 그동안 setOwnerTimeZone 을 바꿨다 되돌린다(core 저장소 함수의 주·달 기간 셈).
- 함정: headless Chrome 은 맥 시간대(서울)를 써서 기록장 줄 시각·세션 말풍선 시각이 서울로 나왔다 → puppeteer `page.emulateTimezone("America/New_York")`.
- 함정: 첫 실행 마법사를 「Skip」 낱말까지 누르게 하면 오늘 탭 아침 질문까지 건너뛴다 — Next/Finish 만.
- 함정: 매일 질문 은행은 한국어뿐이라 영어판 오늘 탭 아침 질문은 한국어로 보인다(의도된 남은 것). daily.mode paused 로 숨기려 했더니 월요일 「다시 시작할까요」 한국어 물음이 대신 떴다(효과 없음 — 되돌림).
- 함정(가설 아님, 코드로 봄): 영어판 가계부의 「기초 잔액」을 「Opening balance」로 바꾸면 web money/model.ts isEquityName(한국어 낱말 정규식)이 자본으로 못 알아봐 자산 보기 순자산이 어긋난다 — 영어 사용자도 같은 문제. 스크린숏 화면에는 안 나옴.
- 미리 보기 판: seed 새 폴더 + 시험 core(웹 28836·machine 28837·relay 28838, OTTO_TEST_MODE=1·SECRETS memory·BACKGROUND off·AUTH builtin·LANGUAGE en·TIME_ZONE America/New_York·WEB_DIST_DIR=scratchpad 빌드), puppeteer-core pipe 모드(포트 없음) 420×900·1280×800 deviceScaleFactor 2. 7장 135–322KB.

## 2026-12-15 제미나이 사용량 O-53 · 사용량 화면의 kit-<숫자>
- 실측(agy 1.5.30): `agy usage --json` → command.data.groups[](Gemini Models · Claude and GPT models)의 buckets[](window 5h·weekly, remaining_fraction, reset_time). 안 쓴 창은 reset_time 이 없다. HOME·PATH 만 있는 환경에서도 읽힌다.
- 알게 된 것: 작업실 사용량의 「kit-<숫자> (자동)」은 akadia-studio 의 제작 파이프라인(kit/akadiv/writer.py WORK_DIR = _run/kit-<프로세스 번호>)이 claude -p 로 부른 것이다. 프로세스마다 폴더가 달라 프로젝트가 잘게 나뉜다. projectFromPath 가 ~/Projects 밖이면 마지막 폴더 이름을 쓰기 때문이다.
- 묶기(DB v41 + projectFromPath 의 `<home>/<이름>-…/_run/` 규칙): 운영 DB 사본 연습에서 프로젝트 이름 398 → 51, 기록 186,251줄과 토큰 합은 그대로, 27ms. 같은 원인의 `call-<여덟 글자>`(_run/llm/call-…)도 함께 묶었다. 배포는 relay 먼저, 그다음 core(옛 relay 가 v41 뒤에 옛 이름을 또 보내지 않게).

## 2026-12-15 Remote Control 켜 두기 O-54
- 실측(Claude Code 2.1.346): `/remote-control` → sessions/<pid>.json 에 `bridgeSessionId` 가 생기고, 끊으면 null. 일하는 중에 쳐도 바로 켜지고 하던 일은 이어진다. 이미 켜진 세션에 치면 창이 뜬다(Disconnect this session · Show QR code · Continue) — 닫지 않으면 입력칸을 가린다.
- `remoteControlAtStartup`(~/.claude/settings.json)은 세션이 시작할 때만 본다 — 이미 떠 있던 세션은 설정을 켜도 안 켜진다.
- 공식 문서: 잠자기·망 끊김은 스스로 다시 잇는다. 약 30분 못 닿거나 403 이 3분 넘으면 꺼진 채 남고 `/remote-control` 을 다시 쳐야 한다.
- 처음 켤 때 Claude 가 이 컴퓨터를 계정의 신뢰 기기로 등록하고 메일을 보낸다.
- 함정: 11-12 에 띄운 2.1.322 세션 셋은 `/remote-control requires a claude.ai subscription. Run /login` 으로 거절했다(11-14 이후에 띄운 2.1.325+ 는 켜짐). 까닭은 옛 로그인 정보로 본다(가설). 감시는 거절을 보면 그 프로세스에는 더 치지 않는다.
- 확인: 세 세션을 2.1.347 로 다시 띄우니(/exit → claude --resume) 모두 켜졌다.

## 2026-12-15 다른 회사 에이전트(O-55)
- relay hello caps 는 20 에서 멈춘다(옛 core 가 21 이상이면 hello 를 거절). 새 기능은 core welcome caps(`agents`) + relay 가 보내는 첫 소식(`agents.report`)으로 표지를 붙인다. 새 core 는 40 까지 받는다.
- herdr `agent.start` 는 바로(launch_pending) 돌아온다. 0.46초 뒤 pane.get 의 agent 는 null, 3.6초 뒤 「agy」로 잡혔다 — 첫 요청 전에 `agent.get` 의 agent=kind·interactive_ready 를 기다린다.
- agy 신뢰 창이 떠 있어도 herdr agent_status 가 idle 일 때가 있었다(2번 중 1번, 다른 한 번은 blocked). 상태만 믿지 말고 화면 꼴(`agentAsks`)도 본다.
- agy 신뢰 창: 「> Yes, I trust this folder / No, exit」, down·enter 로 No → agy 가 끝나고 칸이 셸로 돌아온다. 새 워크스페이스로 열렸으면 그 워크스페이스만 닫는다.
- 함정: 화면 보기가 `shell-view.tsx` 의 termTheme 을 가져오자 xterm 이 첫 묶음에 들어가 2.53MB 가 되어 PWA 미리 받기(2MiB)에서 빠졌다(build.test 실패). 색판을 `term-palette.ts` 로 뗐다.
- 살피기 시험은 HOME 을 꼭 넘긴다 — PATH 만 넘기면 claude·agy 가 로그인 안 된 것으로 읽혔다(설정 파일을 못 찾음).

## 2026-12-15 Omi 다리(O-56)
- Omi 앱 Custom STT 규약은 문서보다 앱 소스(BasedHardware/omi app/lib/services/sockets/pure_streaming_stt.dart·composite_transcription_socket.dart, models/custom_stt_config.dart)가 정확하다. 사용자에게 보이는 「Custom」은 customLive(WebSocket). sample_rate 는 주소에 안 붙음, KeepAlive 안 보냄(deepgram 만), 답은 글 프레임만(바이너리 버림), type 이 있고 "Results" 가 아니면 버림, 맨 배열은 실패.
- 함정: 웹훅(Realtime audio bytes)은 Omi 서버가 보낸다 — 앱 설정 「x초」 기본 5(backend utils/webhooks.py get_audio_bytes_webhook_seconds). 지연이 커서 쓰지 않음.
- 다리는 G2Service.acceptVirtual 에 EventEmitter 가상 소켓을 넣는다 — service 는 on("message")·once("otto:ready")·send·close·readyState·OPEN 만 쓴다. service 가 이 꼴 밖의 ws 메서드를 쓰기 시작하면 omi.test 가 깨진다.
- 함정: 문서의 「Settings → Developer Settings → Transcription」은 옛 길. 지금 앱(main)은 설정 › 녹음 및 음성 변환 › 음성 변환 › 클라우드 제공자 › 제공업체 Custom › WebSocket URL(wss:// 만). 머리(headers) 칸은 화면에 없고 고급 › 요청 구성 JSON 에만 → 토큰을 경로에 넣는다(/omi/stt/<토큰>). 앱이 Uri.replace(queryParameters) 로 language 를 붙여 ?token= 이 지워질 수 있다(가설).
- 실기기 첫 연결(2026-12-15 11:19 KST, data/g2/log.jsonl omi-wearable): 연결·Soniox·대화(356)·요점(notes)·recap·situation 까지 돌았다. 확정 자막 13줄, lagMs(OTTO 가 소리를 받은 때 → 자막) 중앙값 851ms·최소 77·최대 1322. 기기 → 앱 → OTTO 구간은 이 값에 없다(앱이 녹음 시각을 보내지 않음 — 다리가 받은 시각으로 매김). 프레임은 20ms(61초에 3050개). 소리 끊김 4번(17.3·3.8·11.2·28.1초) — 가설: 앱이 조용할 때 안 보내거나 BLE 끊김. 「녹음 끊김」 알림은 없었다.
## 2026-12-15 ACP 에이전트(O-58)
- agy 1.5.30 `agy acp` 실측(빈 폴더, 요청 2번 + session/load 1번): initialize 에 load·resume·close·list, session/new 가 모델 20개·모드 넷(default·accept-edits·auto·plan)·configOptions 를 준다. 정리한 모양은 `apps/relay/src/fixtures/acp-agy.fixture.ts`.
- agy 는 살아 있는 차례에 `user_message_chunk` 를 돌려주지 않는다(load 때만). 내 요청 칸은 relay 가 보낼 때 직접 만든다.
- `session/request_permission` 의 id 가 문자열일 수 있다. 답은 `{outcome:{outcome:"selected",optionId}}` 또는 `{outcome:{outcome:"cancelled"}}`. reject_once 로 답하면 도구가 「user denied permission」으로 실패하고 파일은 안 생겼다.
- relay hello caps 는 여전히 20 상한(O-55) — ACP 도 core welcome `acp` + 첫 소식 `acp.sessions` 로 가상 표지를 붙인다.
- 기록 판: relay 의 rev 는 판(epoch) 안에서만 뜻이 있다. session/load 로 되살리면 칸 id 가 달라지므로 판을 새로 만들고 core 는 reset 으로 통째 바꾼다. epoch 가 다른 소식(reset 아님)은 버린다.
- 함정: 시험에서 user 칸에 `images: []` 를 빠뜨리면 relay 소식 스키마에서 떨어져 기록이 비어 보인다(core 시험이 한참 헤맸다).
- 함정: 미리 보기 영어판(seed.test)은 가짜 데이터의 한국어 글을 `scripts/preview/en-dict.ts` 사전에서 찾는다 — 가짜 세션 글을 더하면 사전에도 더한다.

## 2026-12-15 iPhone 알림 입구(O-57 N5)
- iOS 26 까지는 앱 알림을 방아쇠로 쓸 수 없었다(결제 문자 + 메시지 자동화만). iOS 27 단축어 「알림」 자동화(WWDC26 What's new in Shortcuts)가 생겼다. Apple 「묻지 않고 실행」 목록에는 Notification 이 없지만, 사용자 기기에서 미리 알림 알림으로 즉시 실행·본문 전달을 확인했다(12-15).
- 함정: 홈 화면 웹앱(OTTO PWA)은 자동화의 앱 고르기에 안 뜬다(설정 › 알림에는 있음). 시험은 미리 알림처럼 설치한 앱으로.
- 함정(사용자 보고 — gagyebu README): 집중 모드로 가려지거나 「예약된 요약」에 묶인 알림, 저전력 모드, 잠김 때 일부 실패. 빠진 알림은 원문 줄도 없다 — 하루 합을 카드사 명세와 맞춰 볼 것.
- 토큰 표지는 otto_n_(운동은 otto_h_). 몸 꼴·답은 docs/notify-ingest.md.
- 실기기 첫 저장(2026-12-15 14:51 KST): 단축어 하나에 앱 여럿 + app = 단축어 「앱」 변수 → app 값은 화면 이름 글(「미리 알림」), 번들 ID 아님. 미리 알림 알림은 title = 미리 알림 제목, body = 「오늘 14:51」(마감 시각), subtitle 빈 글.
- 함정: 사용자가 「URL 콘텐츠 가져오기」에 쓸데없는 키를 하나 더 넣자 서버에 닿지도 않고 400(core 기록 없음 — 앞단). 지금 core 는 401·400·받은 수·실패 까닭(칸 꼴)을 core.log 에 남긴다(본문·토큰 없음).
- 함정: 내가 나에게 보낸 Gmail 은 폰 알림이 안 떴다 — 시험은 미리 알림으로.
- 사용자 확인(12-15): 토스뱅크에서 내가 직접 한 송금·타행 출금은 알림 설정을 다 켜도 푸시가 오지 않는다. 알림으로는 카드 결제·입금만 잡힌다 — 내가 보낸 돈은 다른 길(한 줄 적기·거래내역 가져오기)이 필요하다.

## 들은 것 재개편(O-59, 2026-12-15)
- 지면 몸은 heard/paper.tsx(PaperBody·StatusLine·DayList·PicksSection), 스타일은 paper.css(hp-*). heard.tsx 는 상태·훅만.
- 대화 묶음 출처: omi-wearable → omi, web-* → phone, ext-*·theo-* → external, 나머지 → glasses(core insights.ts). 막대·꼬리표는 색이 아니라 잉크 무늬.
- 고를 것: due 된 later 후보는 picks.items 에 status "later" 그대로 온다(돌아온 것 구분). later 에서도 넣기·버리기 가능, 다시 later 면 later_until 만 다음 날로.
- 묻기: 범위 안 대화가 없거나 빈 질문이면 두뇌를 부르지 않는다. 찾기는 repo.findSegments(버린 대화 뺌) — searchSegments 는 대화마다 한 문장만 줘서 못 씀.
- 함정: 스크린샷용 크롬 프로필을 다시 쓰면 서비스 워커가 옛 빌드를 낸다(「새 버전이 있어요」) — 찍을 때마다 새 userDataDir.
- 함정: 시험 core 는 OTTO_DB_FILE 에 절대 경로를 주면 못 연다 — OTTO_DATA_DIR 만 주고 파일 이름은 기본값.
- 폰 첫 화면(390×844, 데스크 막대 아래 744px): 머리기사가 있으면 대화 줄 1개 온전히 + 둘째 일부. 그래서 폰은 제호·머리기사 글을 줄이고 요약을 두 줄에서 자른다.
- 시험: core heard/o59.test.ts(가짜 두뇌), web heard/o59.test.tsx · heard.test.tsx 「하루 지면(O-59)」.
- 「지금」 칸(2026-12-15): 판은 듣는 중이라는 것만으로 열지 않는다(heard.tsx stageOpenOf). 말하는 중 판정은 실시간 자료의 마지막 자막(말하는 중 문장 · 확정 문장 endAt) 60초 — 자막이 비면(대화가 닫힘) 오늘 마지막 대화 endedAt 으로 「마지막 말 n분 전」.
- 함정: 스크린샷에서 「조용함」·Omi 상태를 보려면 /api/g2/live 를 가로채 SSE 스냅숏 한 번(event: snapshot)을 주면 된다 — 연결이 끝나면 EventSource 가 다시 붙어 같은 스냅숏을 받는다. ?demo 는 늘 말이 흐르는 가짜라 조용한 상태를 못 보인다.
- 함정: 시험 core 를 OTTO_ACCESS=off 로 띄우려면 OTTO_TEST_MODE=1 도 줘야 한다(아니면 시작 때 던진다).

## 2026-12-15 폰 공유(O-60)
- 비서는 이미 WebSearch·WebFetch 를 쓴다(agent/tool-gate.ts WEB_TOOLS). 새로 붙인 것은 reach 묶음(reach_read = `agent-reach read <링크>`, ~/.local/bin/agent-reach 1.6.1). agent-reach 출력은 JSON 한 줄(ok·items[title,url,author,published_at,text]·error{code,hint}), 실패해도 표준 출력에 JSON 이 온다(끝 코드 ≠ 0).
- 함정: 도구 묶음을 더하면 OttoLine promptHash 가 바뀐다(소식 줄 교대가 한 번 날 수 있음).
- 보고 턴(kind report)을 공유 답에 썼다 — 저장·푸시 길이 이미 있다. SILENT 로 답하면 저장 안 되므로 지시문에 「SILENT 금지」.

## 2026-12-15 영상 → 글(O-61)
- 함정: video 모드가 부르는 vendor/claude-video/scripts/watch.py 는 저장소에 없다(커밋된 적 없음) — video 모드는 늘 VideoError → 자막으로 물러선다. 그래서 유튜브 밖 영상은 처음부터 자막·받아쓰기 길만 쓴다(service.ts make() other).
- 함정: yt-dlp 2026.08.19 로 vimeo.com/<id> 는 「The web client only works when logged-in」 오류(로그인 쿠키 필요). Dailymotion 은 받는다 — 시험 실행: uploader·extractor_key Dailymotion·thumbnail·subtitles en(vtt 528자)·소리 형식 없어 mp4(약 8.9MB, 87초) 받음.
- 소리 받기는 -x(ffmpeg 다시 담기)를 쓰지 않는다: launchd PATH 에 ffmpeg 가 없을 수 있고 Soniox 가 m4a·mp4·webm 을 그대로 받는다. 형식 고르기 `bestaudio[ext=m4a]/bestaudio/best[height<=480]/best`.
- Soniox 파일 받아쓰기는 끝난(completed·error) 받아쓰기만 지울 수 있다 — 30분 시간 초과로 멈추면 Soniox 에 파일·받아쓰기가 남는다(보관 기한 뒤 Soniox 가 지움 — 가설, 문서 확인 안 함).
- 키는 cfg.listen.sonioxApiKey 를 부를 때마다 읽는다(앱에서 넣은 키도 바로). HTTP 오류 글에서 키 값을 *** 로 가린다.
- 열쇠 u-<sha256 9자> 는 유튜브 ID 와 같은 꼴(11자) — 유튜브 ID 가 우연히 「u-」+16진 9자이면 링크 영상으로 오인(확률 무시). 판정은 isLinkKey 한 곳.

## 2026-12-15 영상 글 「영상」 쓰는 법이 늘 자막으로 넘어가던 까닭
- U25 때 apps/core/src/videos 만 옮기고 vendor/claude-video(watch.py — 장면 그림·타임스탬프 자막)를 빠뜨렸다. WATCH_PY 가 없는 파일을 가리켜 video 모드는 매번 VideoError → 자막 쓰기로 넘어감(감사 로그에 note 가 「영상 분석 실패」로 남는 꼴).
- 고침: 모모 vendor/claude-video 를 그대로 옮김(MIT, 표준 라이브러리만, 바깥 도구 yt-dlp·ffmpeg·ffprobe). 실측: 19초 영상 1개 watchVideo → 그림 19장·자막 265자, 3.8초.

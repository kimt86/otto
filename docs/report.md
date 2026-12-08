# OTTO 구현 보고서 (2026-12-08)

**advisor 완성 판정: 완성(true) — 2026-12-08 master 72c7e50. 1) 시험 4,207개 모두 통과(core 1,945·web 1,191·relay 293·cutover 220·g2 191·shared 157·google 138·claude-code 72), typecheck 종료 0, check-secrets 통과(스테이징 0개라 추적 파일을 git grep 으로 따로 훑음 — 실제 열쇠·이름·메일 없음), momo-coverage 빠짐 0. 2) 시험 모드(28861~28863, 합성 데이터)로 주요 API 24개 중 22개 200(보관함은 열쇠 없음 503 — 의도된 안내, /api/heard·/api/g2/status 는 짐작한 주소라 404), 420px 화면들과 1280px 오늘·계획·작업실이 넘침·콘솔 예외 없이 그려졌고, 「오토야」 바로 실행·되돌리기, 부름 없는 쓰기 확인 카드, 한 줄 갈라 넣기, machine 포트 가드가 O-14·O-15·O-17·O-19 대로 움직였다. 끌 때 PID 로만 껐고 모모·8800/8801·launchd 는 건드리지 않았다. 3) O-01~O-19·frame.md 기능이 코드와 시험에 있고, H4-1~H4-4 기본값(목표 말은 goal_add+되돌리기, 넣는 곳 지키기·이체는 지출 합 제외, schedule_read 읽기 전용 31일)은 결정과 어긋나지 않아 그대로 둔다. 막는 문제 없음 — 남은 것은 polish 와 바꿔치기 날 실기기 확인뿐이라 완성으로 판정한다. 남은 polish 는 「남은 다듬기」 절.**

**결론: 구현 단위 80개(U 계열·F1~F3 고침·G1-2~G1-7·G2-1·G2-2·G3-1~G3-3·G4-1·H1-1~H1-3·H2-1·H2-2·H3-1~H3-3·H4-1~H4-4 포함)가 모두 master 에 들어갔고, 전체 시험 4,207개와 typecheck 가 통과했다. 모모 소스 882개 중 옮김 756·안 옮김 126·빠짐 0, 합성 DB dry-run 통과. 실제 바꿔치기는 아직 하지 않았다 — 사용자가 docs/cutover.md 대로 실행한다.**

## 1. 만든 것(탭·기능별)
- 앱 틀: 5탭 `#/today · #/plan · #/records · #/workshop · #/heard`, 설정 `#/settings`, 모든 탭 아래 입력칸 → 대화 시트 — apps/web/src/nav.ts·ask-bar.tsx·chat-sheet.tsx.
- 오늘: 브리핑/정리 띠·사다리·프로젝트 보고판·일정·할 일 화면·후보 N — apps/web/src/today/, apps/core/src/today/·todos/·candidates/.
- 계획: 인생·연·월·주 목표, 세는 법(기록에서 저절로 셈), 인터뷰, 주·월 돌아보기, 목표 고치기·내려놓기 — apps/web/src/plan/, apps/core/src/plan/·rhythm/.
- 기록: 가계부·일기·캘린더·운동·식사·독서·여행·메모·비밀 보관함(AES-256-GCM)·사진·직접 만드는 앱·영상 글, 한 줄 입력 → 갈라 넣기 + 되돌리기, 건강 입구 `/ingest/health` — apps/web/src/records/, apps/core/src/records/·vault/·photos/·videos/.
  - G1 묶음(모모 기능 되살림): 기록 캘린더에 Google 일정·다른 기록 얹기, 오늘 탭 일정에 기록 일정(G1-2) · 가계부 자산 탭(계정별 잔액·순자산 추이)과 달별 지출·수입 추이 그래프(G1-3) · 운동 추이 그래프와 직접 만드는 앱 보기(막대·선·도넛)(G1-4).
- 작업실: 프로젝트 1급(저절로 만들기·합치기·목표 태그), 세션 화면, 「프로젝트에 시키기」(세션 또는 Aside) — apps/web/src/cc-screen/·workshop*, apps/core/src/projects/·cc/·tasks/.
- 들은 것: 안경(G2) 서비스·짝 맺기·/g2/stream, 대화 목록·회의록 권함·후보함, 「오토야」 명령 바로 실행·되돌리기 — apps/core/src/g2/·heard/·command/, apps/web/src/heard/, apps/g2/. G1-5 로 되돌릴 수 있는 쓰기를 다섯 → 열셋으로 넓힘(할 일 끝내기·묶기, 후보 받기·버리기, Google 일정·할 일 고치기, 세션 이름 바꾸기 포함).
- 리듬·알림: 아침 브리핑·저녁 정리·수요일 점검·일정 전 준비·알림 정책(조용 시간·하루 3개) — apps/core/src/rhythm/·notify/. 돌아보기 횟수 목표 글은 세는 말과 받침 맞는 조사로 씀(G1-6).
- 공통: 비서(도구 레지스트리)·기억·승인 카드·웹 푸시·MCP 서버·Google 연결·relay — apps/core/src/agent/·memory/·approvals/·push/·mcp/·google/, apps/relay/, connectors/.
- 바꿔치기 도구: 이어받기·기록/보관함/할 일 가져오기·dry-run·모모 대조 — scripts/cutover/, scripts/launchd/ (plist 파일만, 등록 안 함).
- 전체 기동 시험: 뒤 작업(스케줄러·감시 등)을 켠 채 실제 모듈 전체를 띄웠다 끄는 시험, 계정 첫 읽기 타이머 stop 정리 — G1-7.

## 1.1 이번 완성도 검토 반복에서 고친 것(G 단위 14개·H1 단위 3개·H2 단위 2개·H3 단위 3개·H4 단위 4개, 모두 done)
- G1-1~G1-7: 모모 기능 되살림(기록 캘린더 겹치기·가계부 자산/추이·운동 추이·직접 만드는 앱 보기), 되돌릴 수 있는 쓰기 열셋, 돌아보기 조사, 전체 기동 시험.
- G2-1~G2-3: 브리핑·일정 전 준비가 기록 일정도 읽음, 직접 만드는 앱 나머지 보기, report 숫자 바로잡기.
- G3-1~G3-3: 돌아보기 중간 보기·놓친 기간 pending·보관 단추, 열린 화면이 core 변경 이벤트에 다시 읽기, 시각 있는 할 일 알림 기본을 마감 정각으로.
- G4-1: 오늘 탭 「다가오는 할 일」(마감이 내일 이후) 보기.
- H1-1: 워치 자동 가져오기와 손·말로 적은 같은 운동을 한 줄로 맞추기(목표 셈 부풀림 막음).
- H1-2: 안경 HUD 다음 일정·「오토야」 답의 일정 줄이 기록 캘린더 일정도 읽음.
- H1-3: report·CURRENT 를 advisor 확인 결과로 갱신(기본값 판단·H1-1/H1-2 상태·시험 수).
- H2-1: 「오토야 금요일까지 보고서 내기 할 일 추가」처럼 날짜 말 뒤 「~까지·안에·전에」를 마감으로 읽음, 「일기에 …」「가계부에 …」 같은 기록 말이 할 일로 새지 않고 기록 길로 가게 막음(advisor 고침 eecf66b: 기록 끝맺음·넣는 곳 조사로 좁힘).
- H2-2: 돈 목표 방향 고침(저축 꼴은 check, 수입은 새 source income, 지출 금액은 방향 말 없으면 예산 atMost) + 세는 법 light 모델 붙임(규칙이 못 읽을 때만, 구독 열쇠 있고 시험 모드 아닐 때) + source income·meal·travel 더함(advisor 고침 631caa1: 운동 먼저·「번 돈」·「최소화」·「N원 이상 아끼기」 check·수입+지출·모델 지출 합 기본 atMost).
- H3-1: 「오토야 매주 월요일 분리수거 할 일 추가」처럼 반복 말(매일·평일·매주 요일·주말·매달 N일)을 반복 규칙으로 읽어 반복 할 일을 만듦(8827874).
- H3-2: 말 명령 일정 읽기가 Google 일정에 기록 캘린더 일정을 시작 순으로 합쳐 읽음 — Google 미연결이어도 기록 일정은 읽음(70ba243).
- H3-3: report·CURRENT 를 H2 묶음 반영 상태로 바로잡음.
- H4-1: 「오토야 이번 달 목표 러닝 60km 추가해줘」 같은 목표 말을 할 일·운동 기록이 아니라 목표 넣기(plan.goal_add, 되돌리기 있음)로, 「내일 할 일」「이번 주 일정」 같은 날짜·기간 읽기, 「이번 주 안에/이번 달까지」 기간 마감(1ae1cb6).
- H4-2: 한 줄 기록이 말한 넣는 곳(일기에·메모에·가계부에 …)에만 들어가고, 적금·카드값·내 통장 옮김은 이체(transfer)라 지출 합에서 빠짐, 목표 문장은 규칙이 안 읽음(1c9a8a7).
- H4-3: 비서 도구 schedule_read — 기록 캘린더 반복·기간 일정을 날마다 펼쳐 읽음(a2f2f83).
- H4-4: report·CURRENT 시험 숫자(4,177 → 4,183)·advisor 판단·open-items 줄 수를 master 11ae897 로 바로잡음(87942e5). H4 합친 뒤 숫자는 아래 §3.

## 2. 모모에서 복사 / 다시 짠 / 새로 만든 것
- 복사(이름만 바꿈): core 바탕(마이그레이션 1~26 글자 그대로)·서버·에이전트·승인·푸시·Google·relay·G2·cc 세션 화면 대부분 — docs/migration.md §2 표 약 28줄.
- 다시 짠(복사 후 모양·자리 변경): 소식·브리핑 → 리듬·알림 엔진, glance·today → /api/today, 들은 것 카드 → 후보함, 나날로그 화면 → 기록 탭 — §2 표 약 6줄.
- 안 옮김: 모모 소스 126개(나날로그 시트 대리·옛 세션 상세·mock 등), 까닭은 §2.1. 옮김 756개(경로 749·이름 바뀜 7) — `node scripts/cutover/momo-coverage.mjs` 가 「빠짐 0」.
- 새로 만든 것: 계획 층·목표·세는 법·인터뷰·돌아보기, OTTO 할 일(원본 OTTO DB), 프로젝트 1급, 후보함, 기록 DB 원본(나날로그 대체), 한 줄 갈라 넣기, 「오토야」 명령, 리듬·알림, 5탭 틀, 가져오기·이어받기 스크립트 — §3.

## 3. 시험 결과(2026-12-08 실행값, H4-1~H4-4 합친 뒤 master)
`pnpm -r --workspace-concurrency=1 test` — 실패 0, 총 4,207 통과(1,945+1,191+293+220+191+157+138+72):
| 패키지 | 시험 수 |
|---|---|
| apps/core | 1,945 (185 파일) |
| apps/web | 1,191 (115 파일) |
| apps/relay | 293 |
| scripts/cutover | 220 |
| apps/g2 | 191 |
| packages/shared | 157 |
| connectors/google | 138 |
| connectors/claude-code | 72 |
- `pnpm -r typecheck`: 종료 0(모든 패키지 통과).
- `node scripts/check-secrets.mjs`: 비밀값 의심 없음. `node scripts/cutover/momo-coverage.mjs`: 옮김 756(경로 749·이름 7)·안 옮김 126·빠짐 0.
- `node scripts/cutover/dry-run.mjs --ports 28850,28851,28852`: 통과(/api/today·plan·records/ledger·projects·records/apps·todos 모두 200, 바깥 네트워크 0건, 끈 뒤 LISTEN 없음).
- 열린 화면 다시 읽기(G3-2): §4 직접 띄우기 줄을 포트 28810~28812 로 돌리고 headless Chrome(420px, 디버그 포트 28815)으로 오늘 탭을 연 채 POST /api/commands 「오토야 우유 사기 할 일 추가」 → 0.6초, 계획 탭에서 POST /api/plan/goals → 0.5초, 가계부에서 POST /api/records/line 「간식 3,300원」 → 0.5초 안에 화면에 보였다(끈 뒤 LISTEN 없음).
- 최종 재실행(2026-12-08, 완성도 검토 반복 끝, master 8caf086): 위 표와 같은 값 — 총 4,207 통과·실패 0, `pnpm -r typecheck` 종료 0, check-secrets 통과, momo-coverage 756/126/빠짐 0, `dry-run.mjs --ports 28850,28851,28852` 통과(바깥 호출 0·끈 뒤 LISTEN 없음). advisor 완성 판단은 false(아직 완성 아님).
- H4 합친 뒤: 위 표(총 4,207, core 1,945 — H4-1~H4-3 이 core 시험 24개를 더함), `pnpm -r typecheck` 종료 0.
- H3 합친 뒤(f6f1e49): 그때 총 4,177(core 1,915), `pnpm -r typecheck` 종료 0. 그 뒤 H3-1 advisor 고침 둘(13c32fd·11ae897)이 시험 6개를 더해 4,183(core 1,921)이 됐다.
- advisor 확인 재실행(2026-12-08, master 11ae897): 그때 총 4,183(= 1,921+1,191+293+220+191+157+138+72), typecheck 종료 0, check-secrets 통과, momo-coverage 756(경로 749·이름 7)/126/빠짐 0. §4 직접 띄우기(포트 28861~28863)로 /·/api/status(29 모듈)·/api/today·/api/plan·/api/plan/reviews·/api/todos·/api/projects·/api/records/apps·/api/records/ledger·/api/today/strip·/api/settings/rhythm·/api/videos/posts·/api/plan/sources·/api/candidates·/api/memory·/api/commands 모두 200, headless Chrome(420px)에서 다섯 탭·설정·가계부·운동·캘린더·일기·계획 인터뷰·주 돌아보기, 1280px 오늘·계획이 가로 넘침·콘솔 예외 없이 그려졌고 끈 뒤 LISTEN 없음. 이때 찾은 문제 셋이 H4-1~H4-3(고쳐 합침).
- advisor 확인 재실행(2026-12-08, 631caa1 — H2 묶음·advisor 고침 합친 뒤, 그때 총 4,162(core 1,900·184 파일, 나머지 같음)): typecheck 종료 0, check-secrets 통과, momo-coverage 756(경로 749·이름 7)/126/빠짐 0, `dry-run.mjs --ports 28866,28867,28868` 통과(29 모듈·엔드포인트 6개 200·바깥 호출 0·끈 뒤 LISTEN 없음). §4 직접 띄우기 줄을 포트 28861~28863 으로 돌려 /·/api/status·/api/today·/api/plan·/api/plan/reviews·/api/todos·/api/projects·/api/records/apps·/api/records/ledger·/api/today/strip·/api/settings/rhythm·/api/videos/posts·/api/plan/sources·/api/candidates·/api/memory 모두 200, headless Chrome 으로 오늘·계획 첫 화면이 그려졌고 계획 인터뷰(영역→모습→방향→목표→세는 법→초안)가 진행됐다. 「오토야 금요일까지 보고서 내기 할 일 추가」(마감 금요일)·「수영 40분」→「오토야 취소」·「스쿼트 60kg 5회 3세트」·「저녁 삼겹살 28,000원 카드」(가계부+식사)·세는 법 초안(식비 40만원 이하 atMost 등)이 정상이었다. 이때 찾은 문제 둘이 H3-1(말 명령 반복 할 일)·H3-2(말 명령 일정 읽기의 기록 캘린더)이고 고쳐 합쳤다.
- 이전 재실행(2026-12-08, G1-1~G4-1 합친 뒤): 그때 표 숫자와 총 4,113(1,851+1,191+293+220+191+157+138+72) 일치, typecheck 종료 0, check-secrets·coverage(756/126/0)·dry-run(`--ports 28850,28851,28852`, 29 모듈·엔드포인트 6개 200·바깥 호출 0·끈 뒤 LISTEN 없음) 통과. 이전 표의 web 1,185 는 합계와 안 맞던 오기라 1,191 로 바로잡음.
- 앞날 할 일 보기(G4-1): §4 직접 띄우기 줄을 포트 28800~28802 로 돌리고 headless Chrome(420px, 디버그 포트 28805)으로, POST /api/todos 마감 내일 14:00 뒤 오늘 탭의 「다가오는 할 일」을 펼치면 그 줄이 보이고 눌러 편집 시트가 열렸다(끈 뒤 LISTEN 없음).
- 이전 advisor 확인 재실행(2026-12-08, af519bf — H1-1·H1-2 합치기 전, 그 시점 값): `pnpm -r --workspace-concurrency=1 test` 실패 0 — 총 4,113(core 1,851·web 1,191·relay 293·cutover 220·g2 191·shared 157·google 138·claude-code 72, 합 일치). `pnpm -r typecheck` 종료 0, check-secrets 통과, momo-coverage 756/126/빠짐 0, `dry-run.mjs --ports 28866,28867,28868` 통과(29 모듈, 바깥 호출 0, 끈 뒤 LISTEN 없음).
- 직접 띄우기 확인(같은 날, §4 직접 띄우기 줄을 포트 28861~28863 으로): /·/api/status·/api/today·/api/plan·/api/plan/reviews·/api/todos·/api/projects·/api/records/apps·/api/records/ledger·/api/today/strip·/api/settings/rhythm·/api/commands 모두 200. headless Chrome(디버그 포트 28865) 420px·1280px 에서 다섯 탭·설정·계획 인터뷰·돌아보기·가계부·운동·캘린더·프로젝트 방이 가로 넘침·콘솔 예외 없이 그려졌다. 「오토야 5km 32분 뛰었어」(운동 한 줄)·「오토야, 이사 준비 프로젝트 만들어」·「오토야 … 할 일 추가」→「오토야 취소」(되돌림)·부름 없는 쓰기(확인 카드)·「점심 김치찌개 12,000원」(가계부+식사)·입력칸 「#이사 준비 …」(시키기 시트)가 결정(O-14·O-15·O-19)대로 움직였다.
- 시험은 합성 자료만 썼고 모모 데이터는 쓰지 않았다. 실제 기기(iOS 푸시 단추, 안경)·실제 Google·실제 모모 DB 로는 아직 시험하지 않았다.

## 4. 로컬에서 띄워 보는 법(시험 포트 28850~28859)
가장 안전한 길은 dry-run(합성 DB, 서버를 띄우고 점검 뒤 PID 로 끔): `node scripts/cutover/dry-run.mjs --ports 28850,28851,28852 --keep`. `--keep` 은 서버가 아니라 임시 폴더(core.log·otto.db·otto-data)만 남긴다 — 서버는 점검 뒤 꺼진다. 남긴 폴더의 합성 데이터를 보려면 아래 직접 띄우기 줄의 `OTTO_DATA_DIR` 을 `<남긴 폴더>/otto-data` 로 바꿔 띄운다(포트는 dry-run 과 다른 칸으로, 다 보면 폴더를 지운다).
직접 띄우기(Keychain·바깥 연결 없이, 데이터는 빈 폴더):
```sh
lsof -ti tcp:28853 -sTCP:LISTEN   # 비었는지 먼저
pnpm --filter @otto/web build     # apps/web/dist 가 있으면 core 가 정적으로 냄
OTTO_TEST_MODE=1 OTTO_ACCESS=off OTTO_SECRETS=memory OTTO_BACKGROUND=off OTTO_DATA_DIR=/tmp/otto-try \
  OTTO_VIDEO_BLOG_DIR=/tmp/otto-try-blog OTTO_ASIDE_BIN=off \
  OTTO_WEB_PORT=28853 OTTO_MACHINE_PORT=28854 OTTO_RELAY_PORT=28855 node apps/core/src/main.ts
# 브라우저: http://127.0.0.1:28853/  — 끌 때는 위 lsof 로 찾은 PID 로만 kill
```
(웹 dev 서버 `vite` 는 /api 를 8800 으로 프록시하도록 고정돼 있어 시험 포트에는 위 build 방식을 쓴다. `OTTO_ACCESS=off` 가 없으면 core 가 Access 검증 환경변수 부족으로 바로 죽고, `OTTO_VIDEO_BLOG_DIR`·`OTTO_ASIDE_BIN=off` 가 없으면 영상 글 모듈이 사용자의 실제 ~/video-blog 를 읽는다. 이 직접 띄우기 줄은 포트만 28861~28863 으로 바꿔 실제로 돌려, /api/today 200·/api/videos/posts 빈 목록을 확인했다.)

## 5. 바꿔치기 전 사용자 할 일(docs/cutover.md 요약)
0. 며칠 전 미리 해 보기: 시험·typecheck·coverage·dry-run, 모모 DB `.backup` 사본으로 한 번 더. 먼저 .env 에 OTTO_OWNER_EMAIL·OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 채우기.
1. 모모 멈춤 전 확인 → 2. 모모 멈추기·백업(plist 는 지우지 않음) → 3. Keychain momo.* → otto-* 옮기기(값은 글자 그대로).
4. 이어받기(모모 core 끈 뒤 — WAL 이 비어야 함) → 5. 나날로그 기록·보관함 가져오기(사진 용량 사전 확인, 보관함 열쇠 복구 문구는 따로 보관).
6. launchd com.akadia.otto-core·otto-relay 등록 → 7. Cloudflare ingress·DNS·Access(otto / otto-api) → 8. Google OAuth 리디렉트 추가·새로 연결·할 일 가져오기.
9. 웹 푸시 다시 구독 → 10. 안경 플러그인 새 판 → 11. MCP 주소 → 12. 호스트마다 relay 설치·hook → 14. 점검 목록 → 문제 시 15. 모모로 되돌리기(몇 분).

## 6. 정해 둔 기본값(docs/open-items.md, 사용자에게 묻지 않고 정한 것 — 검토·변경 대상)
전체는 open-items.md(1,584줄, 단위별 칸). 주요한 것:
- 표·포트·이름: 모모 마이그레이션 1~26 그대로·OTTO 표 27~, 포트 web 8800·machine 8801·relay 8802·hook 8810·whisper 8803, Keychain otto-*, 폴더 ~/.otto-relay.
- 리듬: 브리핑·정리 평일 07:30·21:30·주말 09:00·21:30, 수요일 12:00 점검, 조용 22:30~07:00, 권유 하루 3개, 목표 상한 주 5·월 3·연 5.
- 규칙 먼저·모르면 light 모델(갈라 넣기·세는 법 — 세는 법 모델은 H2-2 에서 붙임, 구독 열쇠 있고 시험 모드 아닐 때만), 권하기는 낱말 겹침 규칙(모델은 인터페이스만), 회의 감지 10분·화자 2명 이상.
- 「오토야」는 되돌릴 수 없거나 바깥에 나가는 것(보낸 메일·초대·공유 알림·지운 일정·할 일·Drive/Docs/Sheets 쓰기·세션 명령·계정 바꾸기)만 묻고, 되돌릴 수 있는 쓰기 열셋은 바로 실행한다(G1-5, open-items U29 칸의 「넓힘」 줄). 목록의 이유는 거기에. MCP 는 읽기 도구만(todo_list·records_read).
- 건강 입구는 `/ingest/health` 하나(Apple 단축어, Garmin 은 Apple 건강 경유). 웹 푸시는 이어받을 때 비움. opencode·herdr LaunchAgent 는 모모 것 그대로.
- 세는 법(H2-2): source 는 workout·expense·income·diary·reading·videos·todos·meal·travel. 저축·잔액·빚 꼴은 가계부 합으로 셀 수 없어 check, 수입은 income(atLeast), 지출 금액은 방향 말이 없으면 atMost(예산)·「N원 이상 아끼기」는 check. 이미 든 목표는 건드리지 않음(새 초안만).
- 말 명령 마감(H2-1): 날짜 말 뒤 「까지·까지는·까지만·안에·안으로·전에」는 마감으로 읽는다. 기록 끝맺음(적어·기록해·메모해·저장해)+기록 앱 말, 또는 기록 앱 말+넣는 곳 조사(「일기에」)는 할 일이 아니라 기록 길로 보낸다(「추가해」+조사 없는 식사·여행·독서는 할 일).
- 말 명령 반복(H3-1): 매일·평일·매주 요일·주말·매달 N일만 반복 규칙으로 읽고(마감은 규칙의 첫날), 격주·N주·매년 등은 에이전트로. 일정 읽기(H3-2)는 Google + 기록 캘린더를 시작 순으로 합침, Google 미연결이어도 기록 일정은 읽는다.
- 말 명령 목표·날짜 읽기(H4-1): 「목표」 낱말+넣기 끝맺음+층 말 하나면 목표 넣기(되돌리기 있음), 모자라면 에이전트로 — 할 일·기록 한 줄은 만들지 않는다. 날짜·기간 읽기는 그 날·그 주(월~일)·그 달, 못 읽는 날짜 말은 「오늘」로 줄이지 않고 에이전트로. 한 줄 기록(H4-2): 넣는 곳 말이 있으면 그 앱에만, 적금·예금·저축·투자 계좌·카드값·내 통장 옮김은 이체(지출·수입 합에서 빠짐), 사람에게 보낸 돈은 지출. 비서 일정 읽기(H4-3): schedule_read 최대 31일.
- 안 옮김 결정: 나날로그 시트 설정·org_* 코드·옛 세션 상세.

## 7. 남은 문제
- 안경 첫 연결에 4자리 번호가 한 번 뜰 수 있음(가설, 바꿔치기 날 확인) — open-items U49·cutover §10.
- iOS 홈 화면 앱 웹 푸시가 알림 동작 단추(되돌리기)를 그리지 않을 수 있음(가설) — 실기기 확인, 안 되면 본문을 누르면 들은 것 명령 결과 줄로 간다(open-items U44).
- Garmin → Apple 건강 동기화가 운동 종류를 충분히 넘기는지 가설(open-items 계획 단계).
- 프로젝트 합치기 한계: 바깥 저장소 세션만 보이고 안쪽 독립 저장소 세션이 안 보일 때 안쪽 프로젝트가 합쳐질 수 있음. 되돌리려면 직접 프로젝트를 만들어 저장소를 붙인다(F2-4).
- 사진 총용량·실제 모모 DB 로는 미측정: 바꿔치기 전 사용자 dry-run 으로 잰다.
- 세는 법 모델 답의 질 실측(H2-2): 시험은 가짜 모델만 썼다. 실제 구독 열쇠로 규칙이 못 읽는 목표를 몇 개 넣어 초안이 알맞은지 바꿔치기 날 한 번 본다(열쇠가 없으면 규칙 → check 로 동작).
- 모모 시험 수 비교는 grep 셈이라 vitest 실행 수와 다르다(§2). 이 보고서의 OTTO 수는 vitest 실행값.
- advisor 기본값 판단(2026-12-08, 631caa1 확인 후 11ae897 에서 다시 확인 — F3-1~F3-3·H1~H3 모두 그대로 둠): F3-1(합 목표 남은 양은 소수 한 자리 반올림·단위)·F3-2(--accent-text 는 꽉 찬 강조 바탕 위 전용)·F3-3(docs/ 는 이름 규칙 범위 밖)·G1-2~G1-7·G2-1·G2-2·G3-1~G3-3·G4-1·H1-1~H1-3·H2-1·H2-2·H3-1~H3-3 기본값은 O-01~O-19·frame 과 어긋나지 않아 그대로 둔다. G1-5 묻는 것 목록(보낸 메일·초대·공유·지우기·덮어쓰기·세션 명령·계정 바꾸기만 묻고 되돌릴 수 있는 쓰기 열셋은 바로 실행)은 O-14 「되돌릴 수 없는 일만 묻는다」와 맞다.
- H1-1(고침): 워치 기록과 손으로 적은 기록이 겹치면 목표 셈이 부풀 수 있던 것 — 워치 자동 가져오기와 손·말로 적은 같은 운동을 한 줄로 맞춤. master 에 합침 0913caa(git log 확인, open-items H1-1).
- H1-2(고침): 안경 HUD 다음 일정·「오토야」 답의 일정 줄이 Google 만 읽던 것 — 기록 캘린더 일정도 읽음(open-items G2-1 의 남은 줄을 닫음). master 에 합침 0097f15(git log 확인, open-items H1-2).
- H3-1(고침): 「오토야 …」 말 명령으로 반복 할 일을 만들 때 반복이 빠지던 문제 — 반복 말을 반복 규칙으로 읽음. master 에 합침 8827874(open-items H3-1). 격주·N주·매년 같은 repeat.ts 가 못 담는 반복은 에이전트로 넘긴다.
- H3-2(고침): 말 명령(「오토야」 일정 읽기)이 Google 일정만 보고 기록 캘린더 일정을 안 보던 것 — 합쳐 읽음. master 에 합침 70ba243(open-items H3-2). 에이전트(비서) 길의 펼친 일정 읽기는 H4-3 에서 닫음.
- H4-1(고침): 말 명령(「오토야 …」)의 목표 말이 할 일·운동 기록으로 새고 날짜 있는 읽기가 「오늘」로 줄던 것 — master 에 합침 1ae1cb6(open-items H4-1). 남은 것: 「목표」 낱말 없이 목표를 말하는 꼴(「~하기로 했어」), 반복 할 일의 날짜 읽기 펼침.
- H4-2(고침): 한 줄 갈라 넣기 규칙이 말한 넣는 곳을 무시하고 적금·카드값을 지출로 넣던 것 — master 에 합침 1c9a8a7(open-items H4-2). 알려진 한계: 「적금 깼어」처럼 저축에서 나온 돈은 이체로 읽지 않음.
- H4-3(고침): 비서(에이전트) 길의 일정 읽기가 반복·기간 일정을 날마다 펼치지 않던 것 — schedule_read, master 에 합침 a2f2f83(open-items H4-3, H3-2 5번 후속 후보를 닫음).
- 실기기·실제 Google·실제 모모 DB 확인(안경 첫 연결 4자리 번호, iOS 푸시 되돌리기 단추, Garmin → Apple 건강 종류, 사진 용량)은 위 그대로 사용자 바꿔치기 날 몫으로 남긴다.

## 8. 남은 다듬기(막는 문제 아님)
- docs/report.md 머리 줄과 CURRENT.md 요약을 「완성 · H4-1~H4-4 기본값 그대로 둠」으로 고쳤다(숫자 4,207 그대로).
- connectors/google/src/drive.ts:215 주석의 예시 메일에 로마자 사용자 이름이 남아 있던 것(F3-3 이름 걷기에서 빠진 한 줄, 저장 열쇠 OWNER·said_by 와 달리 이어받을 까닭 없음) — 「user@example.com」 가짜로 바꿨다.
- scripts/check-secrets.mjs 는 스테이징된 파일만 본다(이번 실행은 0개 검사). 추적 파일 전체를 훑는 `--all` 선택지가 있으면 완성 판정 때 쓸모가 있다. 이번에는 git grep 으로 직접 훑어 시험용 가짜 값(ghp_abcdef…) 둘만 확인했다.
- apps/web/dist/version.json 의 sha 가 631caa1 이라 시험 서버 첫 화면에 「새 버전이 올라왔습니다. 업데이트」 띠가 뜬다(화면은 같음) — 바꿔치기 전 `pnpm --filter @otto/web build` 를 다시 돌린다(cutover 미리 해 보기 몫).
- 시험 모드에서 비밀 보관함은 열쇠가 없어 /api/vault 503(no_key 안내 화면)으로만 보인다 — 의도된 동작. §4 에서 「보관함은 열쇠 없음 안내가 정상」으로 읽는다.
- headless Chrome 한 탭에서 about:blank 를 사이에 두고 10번쯤 연달아 새로 열면 /api/events(SSE) 연결이 쌓여 HTTP/1.1 여섯 연결 한도에 걸려 「불러오는 중…」에 멈췄다(새 탭·보통 새로고침 9번은 재현 안 됨, 운영은 Cloudflare HTTP/2) — 실기기에서 로컬 주소로 오래 쓸 때 한 번 본다.
- H4-1 남은 것: 「목표」 낱말 없이 목표를 말하는 꼴(「이번 달 러닝 60km 달리기로 했어」)은 기록·할 일 길로 간다. 반복 할 일은 「내일 할 일」 읽기에 저장된 다음 마감 하나로만 잡힌다.
- H4-2 알려진 한계: 「적금 깼어 300만원」처럼 저축에서 나온 돈은 이체로 읽지 않는다. H4-2 이전에 지출로 들어간 적금·카드값 줄은 그대로 남는다(마이그레이션 없음 — 실제 자료에는 해당 없음).
- 실기기·실제 Google·실제 모모 DB 로만 볼 수 있는 것(안경 첫 연결 4자리 번호, iOS 푸시 되돌리기 단추, Garmin → Apple 건강 종류, 사진 용량, 세는 법 모델 답의 질)은 바꿔치기 날 몫.

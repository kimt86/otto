# OTTO 구현·옮기기 계획

> 근거: docs/vision.md, docs/decisions.md(O-01~O-19), docs/frame.md, NOTES.md, 모모 ~/Projects/momo(CLAUDE.md·NOTES.md·docs/ARCHITECTURE.md·코드).
> 이 문서는 계획이다. 정해지지 않은 선택에 넣은 기본값은 docs/open-items.md 에 한 줄씩 있다.
> 숫자(줄·시험 수)는 2026-12-08 모모 작업 트리에서 명령으로 잰 값이다(§2 머리의 잰 방법).

## 1. OTTO 아키텍처

### 1.1 스택 — 모모 그대로
- pnpm 모노레포(`apps/*`·`packages/*`·`connectors/*`), Node 25(`node:sqlite`, TS 그대로 실행), Hono, React + Vite PWA, vitest, TypeScript, zod.
- 패키지 이름 `@otto/core`·`@otto/web`·`@otto/relay`·`@otto/g2`·`@otto/shared`·`@otto/connector-google`·`@otto/connector-claude-code`.
- 시험은 `pnpm -r --workspace-concurrency=1 test`(모모 NOTES 30행: 병렬이면 cc PDF·g2 screen 시험이 가끔 시간 넘김), 타입은 `pnpm -r typecheck`.
- 커밋 전 `node scripts/check-secrets.mjs`. 한글 이름 파일은 직접 훑는다(모모 NOTES 39행).

### 1.2 구성
```
                    Cloudflare (akadia.app 존) — 바꿔치기 날 사용자가 붙임
       otto.akadia.app (+ Access)              otto-api.akadia.app (Access 없음, 경로별 Bearer)
                │                                         │
 맥 ┌───────────▼─────────────────────────────────────────▼──────────────────┐
    │ otto-core (Node 25, launchd com.akadia.otto-core)                       │
    │  web 127.0.0.1:8800   — 웹앱(PWA)·/api/*·/api/events(SSE)                │
    │  machine 127.0.0.1:8801 — /g2/stream·/ingest/*·/mcp·공개 페이지          │
    │  relay 127.0.0.1:8802 — /relay (WebSocket, 터널 아님)                    │
    │  SQLite data/otto.db · 기억 data/memory/*.md · 안경 data/g2/ ·          │
    │  영상 글 data/videos/ · 시안 data/drafts/ · 사진 data/photos/            │
    │  otto-relay(launchd com.akadia.otto-relay, hook 127.0.0.1:8810)          │
    └──────────────────────────────────────────────────────────────────────────┘
```
- 앱 이름 OTTO, 코드 이름 otto. 환경 변수 머리 `OTTO_`(예: `OTTO_WEB_PORT`). relay 폴더 `~/.otto-relay`.
- 운영 포트는 web 8800·machine 8801·relay 8802·relay hook 8810 으로 정한다. 이번 구현에서 운영으로 띄우지 않는다. 시험 서버는 28800~28899 중 빈 포트만 쓴다.
- Keychain 이름은 `otto-*`. 값은 사용자가 넣는다(§5.4 목록).
- launchd 는 plist 템플릿 파일만 만든다(`scripts/launchd/com.akadia.otto-core.plist.template`·`com.akadia.otto-relay.plist.template`). 등록·로드는 바꿔치기 날 사용자가 한다.

### 1.3 원칙(모모에서 이어받음 + OTTO 에서 바뀐 것)
- 1인용. 사용자 표·가입·공유 없음(모모 NOTES 11행).
- 두뇌·기억·도구는 core 에. 웹·안경·relay 는 입출력 단말.
- 바깥 쓰기는 「확인 후 실행」이 기본이고 모두 감사 로그에(모모 NOTES 13행). 예외: 「오토야」로 시작한 말은 쓰기도 바로 실행하고 결과 알림에 「되돌리기」(O-14). 되돌릴 수 없는 일만 먼저 묻는다.
- 원본은 OTTO DB. 할 일(O-07)·기록(O-15)·프로젝트(O-19)·계획(O-17)은 OTTO 가 원본이다. Google 은 캘린더·Gmail·Drive 읽기 같은 바깥 일에만 쓴다.
- 비밀 보관함 값은 DB 에 암호문으로만(O-16). 열쇠는 Keychain `otto-vault-key`.

### 1.4 표 구조 원칙 — 모모 표는 그대로, OTTO 표는 뒤에 붙인다
- OTTO `db.ts` 의 마이그레이션 1~25 는 모모 `apps/core/src/db/db.ts` 의 MIGRATIONS 를 글자 그대로 옮긴다. 26 부터 OTTO 표를 더한다.
- 까닭: 바꿔치기 날 모모 DB 를 `.backup` 으로 복사해 열면(O-06) `user_version` 25 에서 OTTO 마이그레이션만 이어서 돈다. 모모 표는 옮기기 스크립트 없이 이어진다.
- 대가: `momo_shifts` 같은 모모 이름의 표·kv 열쇠(`momo.thread` 등)가 남는다. 이름은 바꾸지 않는다(바꾸면 옮기기 스크립트가 커진다).
- 시험: 빈 DB 를 25 까지 올린 스키마가 모모 스키마 고정본(`apps/core/src/db/fixtures/momo-schema-v25.sql`)과 같아야 한다. 고정본은 모모 db.ts 를 읽기만 해서 만든다(`scripts/momo-schema-snapshot.mjs`).

## 2. 모모 모듈 표

잰 방법: 소스 줄 = 시험이 아닌 `.ts`·`.tsx` 파일의 `wc -l` 합. 시험 수 = 시험 파일에서 `grep -cE "^\s*(it|test)(\.each\([^)]*\))?\("` 합(모모 NOTES 30행의 vitest 실행 수와 조금 다르다 — grep 셈은 core 1185·web 1183·relay 265·g2 185·shared 152·google 95·claude-code 33). CSS 는 따로: web 전체 25,680줄(cc-screen 6,145·nanalog 4,263).

자리: 오늘·계획·기록·작업실·들은 것·공통. 방식: 복사(이름만 바꿈) / 다시 짜기(모양·자리를 새 틀에 맞춤) / 새로 / 안 옮김.

| 모모 모듈 | 새 자리 | 방식 | 크기(소스 줄·시험 수) | 관련 함정(모모 NOTES) | 단위 |
|---|---|---|---|---|---|
| core 바탕: db·repo·events·secrets·config | 공통 | 복사(마이그레이션 1~25 글자 그대로) | 2,553·0 | 35행 운영 DB 는 WAL — `.backup`, `immutable=1` 로 열기 | U02 |
| core 서버: apps.ts 리스너·main·auth·approvals·policy·push·public·api events/approvals/tokens | 공통 | 복사 | 2,295·44 | 13행 확인 후 실행·감사 로그, 37행 /api 는 Access JWT 필요, 36행 jose 열쇠 캐시 | U03 |
| 에이전트·대화·기억(agent/·memory/·momo/line·consolidate·attachments·failed-turn·api chat/threads/memory/momo) | 공통(대화 시트) | 복사 + 성격 다시 짜기 | 2,906·89 | 45행 Agent SDK `tools: []`·`settingSources: []`·401 을 success 로 줌, 18행 구독 토큰 | U04 |
| 소식·브리핑(momo/reporter·briefing) | 오늘 띠·알림 | 다시 짜기 | 438·23 | 28행 첫 토큰 기준값 | U30·U31 |
| Google(core google/connector·connectors/google·api/google·calendar-pick) | 공통 | 복사(나날로그 대리는 안 옮김) | 3,924·103 | 46행 Calendar 는 시작 순 — 받기 개수가 작으면 종일 일정이 칸을 채움 | U05 |
| 나날로그 core(momo/nanalog-*·google/nanalog*·api/nanalog*) | 기록 | 안 옮김 → 기록 원본 OTTO DB(U22~U24)·한 줄 갈라 넣기(U28)·가져오기(U47)로 대체 | 1,573·62 | 21행 시트 형식 코드는 nanalog-sync 로만 | U28·U47·U47b |
| 오늘·한눈에·프로젝트(today·glance·projects·api) | 오늘·작업실 | 다시 짜기 | 1,130·60 | 36행 /api/today 는 받아 둔 값 먼저(Slot) | U14(heard/day-view 로 뗀 함수)·U20·U35a |
| shared cc-*·relay 규약·redact·workspace | 공통 | 복사 | 3,106·135 | 38행 zod 는 모르는 칸을 조용히 버림 — 새 칸은 hello caps 로 | U06 |
| connectors/claude-code(권한 정책·세션 상태) | 작업실 | 복사 | 481·33 | 17행 자동 허용은 읽기·시험 명령만, 42행 hook 동작 | U06 |
| relay 전체 | 작업실 | 복사(이름·폴더 `~/.otto-relay`) | 6,172·265 | 14행 relay 는 localhost hook + 아웃바운드, 33행 HERDR_PANE_ID 물려받기, 40행 SSH 안 Keychain, 41·42·43·44행 herdr·hook·폴더 신뢰·/model | U07·U08 |
| core cc 1(hub·service — live·trust·redo·docs·memo·notes 는 service 안 —·route·reply·decisions·tools·shell·credits·summary·assist·opencode·opencode-handoff·api cc·cc-notes) | 작업실 | 복사 | 4,853·194 | 41·42행 Stop 만 믿기, 13행 세션 띄우기는 승인 카드 | U09 |
| core cc 2(tokens·sub-usage·accounts·account-auto·account-limit·cc-to-opencode·api cc-opencode·usage·tokens) | 작업실·설정 | 복사 | 2,151·86 | 19행 계정 자동 전환 규칙, 22행 opencode, 46행 resets_at 흔들림 | U10 |
| g2 소리·받아쓰기·번역(stream·sound·silero·vadshadow·soniox·sonioxline·captions(whisper 서버)·filter·languages·translate·translations·qwen·dictate) | 들은 것 | 복사 | 3,164·122 | 20행 Soniox·언어 힌트, 29행 소리 거르기 1.6배·500, 50행 Soniox 끊김·Silero 굳음 | U11 |
| g2 서비스·대화 묶음·보관(service·conversations·leave·retention·rolling·segmenter·live-feed·live-notes·recap) | 들은 것 | 복사 | 3,925·103 | 46행 pcm 이어 쓰기 시각 밀림, 24행 실시간 회의 모드는 안 내보냄 | U12(잎 모듈)·U14b(service — one/web/external-mic 포함·api g2·/g2/stream·짝 맺기) |
| g2 힌트·명령·제안(hint-*·suggestions·curious·relevance·reply-phrases·deadline) | 들은 것 | 복사 | 3,674·172 | 50행 화자 번호 모름 — 상대의 「내가 할게」가 할 일로 남음 | U13 |
| g2 HUD·일정·장소·노래·목소리·상황·momo-bridge·listen-tools | 들은 것·안경 | 복사 | 1,900·76 | 47·49행 G2 SDK 한계·15초 끊김 | U14 |
| 대화 정리·카드(talk-cards·talk-insights·talk-auto·insights·api talks/insights) | 들은 것 → 후보함 | 복사 후 다시 짜기(카드 → 후보함) | 2,001·70 | 50행 화자 문제 | U14(talk-insights·talk-auto·insights)·U27(talk-cards → 후보함) |
| G2 플러그인(apps/g2) + shared g2-draw/layout/edit·mulaw | 안경 | 복사(서버 주소만 otto-api) | 5,099·202 | 47·48·49행 플러그인 배포·그림 칸 4개·글 호출 하나 | U15 |
| apps/asr(qwen_server.py) | 들은 것 | 복사 | 파이썬 1파일(시험 없음) | 20행 효과 없던 시도 | U11 |
| 영상 글(videos/·api videos) | 기록 「영상 글」 | 복사 | 1,390·24 | — | U25·U38 |
| Aside 맡긴 일(tasks/) | 작업실(프로젝트에 묶음) | 복사 + 프로젝트 묶기 | 1,726·35 | 25행 aside exec·inspect 폴링·동시 4개 | U34 |
| MCP(mcp/·api mcp) | 공통(machine /mcp) | 복사 | 942·15 | — | U45 |
| 시안 게시판(drafts·draft-previews·scripts/draft.mjs) | 작업실(프로젝트 방 「문서」 띠) | 복사 | 513·19 | — | U41 |
| Google 할 일 api(api/tasks) | 오늘(할 일) | 안 옮김 → OTTO 할 일(U21), 한 번 가져오기(U48) | 240·0 | — | U21·U48 |
| 웹 바탕(main.tsx·ui·api·events·version·sounds·swipe·link-text·markdown·code-block·marks·badges·conn-dot·fold·ring-mark 등) | 공통 | 복사 | 4,248·106 | 36행 서비스 워커 옛 화면·?fresh=, 13행 link-text 규칙 | U16 |
| 웹 앱 틀(App·root·rail·tabbar·side-nav(+css)·phone-more(+css)·nav·palette·frame) | 공통(5탭) | 다시 짜기 | 2,909·83 | 23행 화면 규칙(아이콘 줄 상자 없음 등) | U17 |
| 웹 대화·승인(momo-chat·attach·mo-parts·chat-parts·threads·side-conversation·approvals·trust-card·dictate·momo-screens.css) | 공통(대화 시트) | 복사 + 시트로 다시 놓기 | 3,181·56 | 13행 승인 카드 글의 링크 규칙 | U18 |
| 웹 홈(home-*·today-model·glance) | 오늘 | 다시 짜기 | 1,889·42 | 23행 홈 = 첫 문장·답할 것 줄 | U35a·U35b |
| 웹 설정·기억·소식·계정·사용량·insights-view | 공통(설정) | 복사 | 4,426·85 | 19행 사용량 화면 | U19 |
| 웹 cc-screen + sessions·session-*·new-session·shell-*·prompt-*·hints | 작업실 | 복사 | 13,003·318 (+CSS 6,145) | 23행 세션 목록 규칙, 34행 운영 폴더에서 시험 빌드 금지 | U40·U41 |
| 웹 들은 것(g2-*·talk*·phone-mic·live-toasts) | 들은 것 | 복사 + 첫 화면 다시 짜기 | 4,163·81 | 50행 폰 마이크 FrameQueue 3분 | U43·U44 |
| 웹 나날로그 lib(시트·문서 형식) | 기록 | 안 옮김(앱 화면 쪽은 OTTO API). 가져오기 스크립트가 읽는 부분만 복사 | 6,101·203 | 21행 | U47·U47b |
| 웹 나날로그 앱 화면(가계부·운동·직접 만드는 앱·캘린더·일기·보관함·식사·독서·여행·할 일) | 기록 | 다시 짜기(데이터 층을 OTTO API 로, 할 일 앱은 뺌) | 6,467·118 | — | U37b·U38·U39 |
| 웹 나날로그 공간·공용(space·kit·editor·viewer·record-*·nanalog-view) | 기록 | 다시 짜기 | 4,548·52 | — | U37a |
| 웹 영상 글 | 기록 「영상 글」 | 복사 | 716·8 | — | U38 |
| 웹 Aside 맡긴 일 | 작업실 | 복사 + 프로젝트 묶기 | 1,223·18 | 25행 | U34 |
| 웹 시안 | 작업실 | 복사 | 146·13 | — | U41 |
| scripts(check-secrets·run-core·run-relay·claude-token·opencode-serve·cc-to-opencode·draft·launchd 템플릿) | 공통 | 복사(otto 이름) — nanalog-sync 는 안 옮김(O-16), launchd install*.sh(launchctl 직접 부름)도 안 옮김 | — | 39행 check-secrets 한글 이름 | U01·U03·U07·U10·U41 |
| config(policy.yaml·cc-policy.yaml·accounts.json) | 공통 | 복사 | — | 13행 auto_approve 비움 | U03·U10 |
| org_* 표(팀장 체계, 코드 없음) | — | 표만 남김(마이그레이션 9 그대로) | 0 | — | U02 |

## 3. 새로 만드는 것

### 3.1 계획(O-03·O-04·O-08·O-17)
- 층: 인생(방향 문장 + 영역별 「되고 싶은 모습」, 숫자 없음) → 연 → 월 → 주.
- 목표는 문장으로 쓴다. OTTO 가 「세는 법」(기록 종류·칸·기간·목표값)을 정해 한 줄로 확인받는다. 셀 수 없으면 체크.
- 셈은 기록에서 저절로(O-04): 세는 법은 `{source, filter, agg, period, target}` JSON 이고, source 마다 집계 함수가 있다(운동 횟수·지출 합·영상 글 편수·일기 편수·독서 권수·할 일 완료 수).
- 월·주 목표는 위 층 목표 하나에 선택으로 묶고 OTTO 가 권한다. 층마다 권장 상한(주 5·월 3·연 5 — open-items), 넘으면 OTTO 가 한 마디.
- 돌아보기(주·월): OTTO 초안(한 것·못 한 것·다음 목표 제안·「알게 된 것」 1~2개) + 사용자 한두 마디. 못 이룬 목표마다 이어가기·줄이기·내려놓기.
- 인생·연 계획은 앱 안 인터뷰로 세운다(O-03·O-08): OTTO 가 묻고 → 초안 → 사용자는 고치기만.

### 3.2 할 일(O-07·O-09·O-19)
- OTTO DB 원본. 칸: 제목·메모·날짜·시각·알림 시각·반복 규칙·목표(선택)·프로젝트(선택)·상태·출처.
- OTTO 가 어울리는 목표·프로젝트를 권한다. 회의에서 나온 후보는 그 회의의 프로젝트를 물려받는다.
- 저녁 정리에서 「목표에 닿은 일 / 안 닿은 일」로 나눠 보여 준다.

### 3.3 프로젝트(O-11·O-19) — 1급
- 저장소·herdr 워크스페이스가 처음 보이면 저절로 생긴다. 코드 없는 프로젝트는 직접 또는 「오토야, … 프로젝트 만들어」. 저장소 여러 개를 붙일 수 있다.
- 방 = 요약(CURRENT.md 「## 요약」, 없으면 OTTO 한 줄) + 목표 태그 + 띠(세션·맡긴 일·회의록·문서·할 일). 띠 안에서는 내 차례가 맨 위.
- 보고판은 24시간 조용하면 접고, 30일 넘게 조용하면 월 돌아보기에서 보관을 권한다. 보관하면 목록에서 빠지고 ⌘K 로 찾는다. 새 세션이 뜨면 다시 나온다.
- 「프로젝트에 시키기」: `#프로젝트 …` 또는 방 머리 입력칸. OTTO 가 코드 일이면 세션, 웹·앱 일이면 Aside 를 고른다. 확신이면 5초 셈 뒤 보내고, 아니면 후보를 보인다.

### 3.4 후보함(frame 들은 것 회의 1·2)
- 대화에서 나온 할 일·약속(+ 기록 후보)이 나오자마자 들어간다. 「오늘」의 오늘 할 일 바로 아래 「후보 N」 한 줄, 누르면 펼침. 후보마다 어느 대화에서 나왔는지 한 줄. 없으면 줄도 없다.
- 넣기·버리기. 넣기는 kind 마다: todo → 할 일, promise → 날짜 붙은 할 일(U27), record → 한 줄 갈라 넣기(U28, 되돌리기 포함). 저녁 정리에서 남은 후보를 한꺼번에 확인.
- 모모의 「들은 대화」 카드(talk-cards, 승인 카드로 보내기)를 대신한다.

### 3.5 기록 — OTTO DB 원본(O-15·O-16)
- 나날로그 시트 모양을 DB 표로: 가계부·일기·캘린더·운동(종목·세트)·식사·독서·여행·메모·비밀 보관함(암호화)·사진·직접 만드는 앱·영상 글.
- 할 일 앱은 기록에서 빼고 OTTO 할 일로(O-15).
- 운동: 러닝·웨이트·몸(체성분)·그 밖 「운동 한 번」. 웨이트는 종목·세트·무게·횟수 칸. 자동 가져오기 입구(Apple 건강·Garmin)는 `/ingest/health` 로 받는다(O-16, 길은 open-items).
- 비밀 보관함: AES-256-GCM, 열쇠는 Keychain `otto-vault-key`. DB·백업·시험 사본에는 암호문만. 비서는 값을 읽을 때 감사 로그에 남긴다.
- 사진: `data/photos/YYYY/MM/<sha256>.<ext>`, 표에는 메타(찍은 날·크기·해시·붙은 기록).
- 문서(일기 등): DB 에 마크다운 본문.

### 3.6 말·글 한 줄 → 기록 갈라 넣기(O-15)
- 「점심 김치찌개 12,000원」 → 가계부 + 식사 두 줄. 어디에 넣었는지 알리고 「되돌리기」.
- 길: 규칙(금액·거리·시간 같은 숫자 패턴)으로 먼저, 모르면 light 모델. 들어온 줄은 `record_lines` 에 남고 만든 기록마다 `source_line_id` 가 붙어 되돌리기가 그 줄 하나로 지운다.

### 3.7 「오토야」 명령(O-14)
- 들은 것(안경·폰)과 입력칸에서 「오토야」로 시작한 말은 쓰기도 확인 없이 실행하고 결과 알림(폰 푸시·안경)에 「되돌리기」. 되돌릴 수 없는 일(메일 보내기 등)만 먼저 묻는다. 「오토야 취소」·「오토야 되돌려」는 마지막 명령을 되돌린다.
- 그 밖에 감지된 명령은 읽기 바로, 쓰기는 확인 카드(모모 그대로).
- 행동마다 `reversible` 과 되돌리기 함수를 선언한다(커넥터 action 선언에 칸 추가). 실행은 모두 감사 로그 + `command_runs` 에.

### 3.8 리듬·알림(O-09·O-17·O-18)
- 아침 브리핑·저녁 정리: 평일·주말 따로 정한 시각(기본 평일 07:30·21:30, 주말 09:00·21:30). 시각 전에 앱을 열면 오늘 띠에 미리 보인다.
- 아침 브리핑: 오늘 일정·할 일·주 목표 남은 양 → 오늘 할 일 1~3개 제안(누르면 오늘 할 일, 저절로 넣지 않음).
- 저녁 정리: 한 일(목표에 닿은/안 닿은), 남은 후보, 기록 빈 곳. 일요일·말일 저녁 정리는 주·월 돌아보기 초안을 붙인다.
- 주 중반 점검: 수요일(기본 12:00)에 늦어지는 주 목표가 있으면 한 번.
- 일정 전 준비: 회의 10분 전에 지난 회의록·관련 프로젝트 상황 한 줄.
- 받는 곳: 푸시 한 줄 + 오늘 탭 띠. 안경·목소리로는 브리핑을 보내지 않는다.
- 상한: 밤 22:30~07:00 조용(모아 두기), 권유·동기부여는 브리핑·정리 밖에서 하루 3개, 넘치면 저녁 정리로. 내 차례·명령 결과는 상한에서 뺀다.
- 성격: 해요체, 평소 담백, 동기부여 자리(브리핑·돌아보기·주 중반 점검)에서만 솔직한 코치.
- 「알게 된 것」은 누르면 기억(memory_facts)에 저장.

### 3.9 5탭 앱 틀(O-12·O-13·frame)
- 탭: 오늘(#/today) · 계획(#/plan) · 기록(#/records) · 작업실(#/workshop) · 들은 것(#/heard). 설정은 #/settings(넓은 화면 아이콘 줄 아래, 폰은 더보기).
- 오늘: 브리핑/정리 띠 → 사다리(연·월·주 한 줄씩, 오늘 할 일 펼침, 그 아래 「후보 N」) → 프로젝트 보고판(내 차례 프로젝트 맨 위, 세션 줄 누르면 세션, 「그 밖」 한 줄) → 오늘 일정.
- 계획: 이번 주(펼침) → 이번 달 → 올해 → 인생. 덩어리 머리마다 「돌아보기」.
- 기록: 앱 목록(10개 + 직접 만드는 앱) + 위 한 줄 입력.
- 작업실: 마지막 화면을 열고, 한 번 더 누르면 프로젝트 목록. 넓은 화면은 왼쪽에 목록이 늘.
- 들은 것: 듣는 중이면 실시간(자막·요점·명령 결과와 되돌리기·회의록 권함), 아니면 켜기 단추(기기 고르기)와 오늘 대화 목록.
- 모든 탭 아래 입력칸 → 대화 시트(지금 탭·화면이 맥락). 지난 대화는 ⌘K.
- 화면 규칙(모모 NOTES 23행): 묶음은 띠 하나+줄, 띠 머리 개수 없음, 숫자 배지는 아이콘 줄·폰 아래 탭만, 아이콘 줄에 상자 없음, 메타는 쉼표, 별색 테마와 글자 여섯 단계.

## 4. DB 스키마 초안

### 4.1 모모와 같게 두는 표(마이그레이션 1~25, 이어받기만)
threads, messages, events, audit_log, approvals, relay_hosts, cc_sessions(+hidden_at·task_line·situation), push_subscriptions, kv, listen_conversations, listen_segments, momo_shifts, memory_facts, memory_digests, org_leads, org_tasks, org_task_sessions, org_log, listen_suggestions, listen_talk_summaries, listen_sounds, listen_locations, listen_place_names, listen_songs, cc_tokens, cc_timeline, cc_status_summaries, cc_notes, cc_opencode, cc_limit_samples, aside_chats, aside_messages, aside_scripts, aside_script_runs, aside_master_messages, aside_kv.

### 4.2 OTTO 가 더하는 표(마이그레이션 26~, 단위마다 하나씩)
| 표 | 주요 칸 | 단위 |
|---|---|---|
| projects | id, name, kind(repo·workspace·manual), summary, summary_at, created_by(auto·user·otto), created_at, last_active_at, archived_at | U20 |
| project_repos | project_id, host, path, workspace | U20 |
| project_goal_tags | project_id, goal_id, suggested(0/1) | U20·U26 |
| (ALTER) aside_chats·aside_scripts·listen_talk_summaries 에 project_id | | U20 |
| todos | id, title, notes, due_date, due_time, remind_at, repeat_rule(RRULE 부분집합), goal_id, project_id, status(open·done·dropped), done_at, source(manual·google·nanalog·candidate·briefing·command), source_ref, sort, created_at, updated_at — (source, source_ref) UNIQUE | U21 |
| (공통 칸) 모든 rec_*·custom_rows·vault_items·rec_photos | source_line_id(한 줄 갈라 넣기로 만들었을 때 — U28 되돌리기), ext_id UNIQUE(가져오기 원본 행·파일 id — U47·U47b 다시 돌리기 중복 막기, NULL 허용) | U22~U24 |
| rec_ledger | id, date, amount, currency, kind(지출·수입), category, method, memo, created_at, updated_at | U22 |
| rec_diary | id, date, title, body_md, mood, created_at, updated_at | U22 |
| rec_calendar | id, date, end_date, title, note | U22 |
| rec_meal | id, date, slot(아침·점심·저녁·간식), food, place, ledger_id | U22 |
| rec_reading | id, title, author, status, started, finished, rating, note | U22 |
| rec_travel | id, title, start_date, end_date, place, note | U22 |
| rec_memo | id, body_md, tags, pinned, created_at | U22 |
| record_lines | id, text, via(text·voice·command), received_at, parsed_json, status(applied·undone·failed) | U22·U28 |
| rec_workout | id, date, kind(run·weight·body·other), title, distance_m, duration_s, metrics_json, note, source(manual·health·garmin·import) | U23 |
| rec_workout_sets | workout_id, seq, exercise, weight_kg, reps | U23 |
| custom_apps / custom_rows | id, name, spec_json / id, app_id, date, data_json | U23 |
| vault_items | id, title, kind, ciphertext, iv, tag, key_version, created_at, updated_at | U24 |
| rec_photos | id, path, sha256 UNIQUE, taken_at, width, height, caption, record_kind, record_id | U24 |
| goals | id, level(year·month·week), period_start, period_end, text, parent_id, measure_json, status(active·done·carried·shrunk·dropped), done_at, sort, created_at | U26 |
| life_plan / life_areas | direction_md, updated_at / id, name, vision, sort | U26 |
| plan_reviews | id, level(week·month), period_start, draft_json, user_note, decisions_json, status(draft·done), created_at, done_at | U32 |
| candidates | id, kind(todo·promise·record), text, talk_ref, project_id, status(pending·accepted·dropped), todo_id, created_at, decided_at | U27 |
| command_runs | id, utterance, via(glass·phone·input), action, args_json, result_json, undo_json, reversible, status(done·undone·asked·failed), created_at, undone_at | U29 |
| notifications | id, kind(briefing·wrap·midweek·pre_event·review·my_turn·command·suggest), title, body, day, deliver_at, delivered_at, capped(0/1), deferred_to | U30 |
| briefings | id, kind(morning·evening), date, body_md, suggestions_json, created_at | U31 |

### 4.3 옮기기 스크립트가 필요한 것
- 표 구조는 모두 모모와 같으므로 표를 바꾸는 옮기기는 없다. 이어받기 스크립트(U46)가 하는 일은 다음뿐이다.
  - `momo.db` → `otto.db` 를 `.backup` 으로 복사하고 OTTO 마이그레이션 26~ 를 돌린다.
  - projects 채우기: cc_sessions 의 workspace·cwd 에서 프로젝트를 만든다(모모 projects.ts 규칙과 같은 결과).
  - push_subscriptions 비우기: 주소(origin)가 otto.akadia.app 로 바뀌면 옛 구독은 못 쓴다.
  - listen_suggestions 중 대기 중인 할 일 후보 → candidates.
  - data/ 복사: memory/, g2/, videos/, drafts/, agent-workdir/ (account 파일 제외 — 계정 상태는 relay 쪽).
- 기록·할 일은 모모 DB 에 없다(Google 에 있음) → 가져오기 스크립트 U47·U48 이 따로 한다.

## 5. 바꿔치기 준비물

### 5.1 스크립트(모두 `--dry-run` 기본, 쓰기는 `--apply`)
- `scripts/cutover/inherit-momo.mjs`(U46): 모모 DB·data/ 이어받기. 시험은 OTTO db.ts 로 25 까지 올린 합성 DB(가짜 이름·가짜 값)로만.
- `scripts/cutover/import-google-records.mjs`(U47 기록·U47b 보관함·사진): 나날로그 Google 시트·문서 → rec_*, Drive 사진 → data/photos/, 보관함 → vault_items(암호화). 먼저 사진 개수·용량을 세어 보이고 디스크 여유와 비교한다. 시험은 가짜 시트 JSON.
- `scripts/cutover/import-tasks.mjs`(U48): Google 할 일·나날로그 할 일 → todos. 같은 할 일 두 번 넣지 않음(source_ref).
- `scripts/cutover/dry-run.mjs`(U49): 에이전트는 합성 DB 로만 돌린다(사본 경로 인자는 사용자용). OTTO_SECRETS=memory·OTTO_BACKGROUND=off, 세 리스너 모두 28800~28899, 바깥 네트워크 호출 0. 위 스크립트들을 사본으로 돌려 표마다 줄 수·건너뛴 줄·오류를 보이고, 시험 포트(28800~)에 OTTO 를 사본 DB 로 띄워 /api/today·/api/plan·/api/records 가 200 인지 본 뒤 끈다(lsof → PID).

### 5.2 docs/cutover.md runbook(U49) — 실행은 사용자
순서: 모모 운영 멈춤 전 확인 → 백업 → 이어받기 → 가져오기 → Keychain → launchd → Cloudflare(주소 otto.akadia.app·otto-api.akadia.app, Access 앱) → OAuth 리디렉트 → 푸시 다시 구독 → 안경(플러그인 새 판, 기기 토큰은 kv 해시 그대로) → MCP(토큰 해시 그대로, 테오 쪽 주소만) → relay(호스트마다 otto-relay 설치·hook 다시 걸기) → 점검 → 되돌리는 법.

### 5.3 주소·리스너
| 무엇 | 모모 | OTTO |
|---|---|---|
| 웹 | momo.akadia.app → 8780 | otto.akadia.app → 8800 |
| 기계 | momo-api.akadia.app → 8781 | otto-api.akadia.app → 8801 |
| relay 리스너 | 8782 | 8802 |
| relay hook | 8790 | 8810 |
| 로컬 받아쓰기(whisper·qwen) | 8783(+1·+2·+5 = 8784·8785·8788) | 8803(+1·+2·+5 = 8804·8805·8808), 시험·OTTO_BACKGROUND=off 에서는 띄우지 않음 |
| DB | data/momo.db | data/otto.db |
| launchd | com.akadia.momo-core·momo-relay | com.akadia.otto-core·otto-relay |

### 5.4 Keychain(이름만 — 값은 사용자가 넣는다)
otto-claude-oauth-token, otto-soniox-api-key, otto-kakao-rest-key, otto-audd-api-token, otto-google-oauth-client, otto-google-oauth-grant, otto-webpush-vapid, otto-relay-token, otto-openrouter, otto-aside-openrouter, otto-opencode, otto-vault-key(새로). 모모 쪽 이름(momo.claude-oauth-token 등)과 짝 표는 cutover.md 에.

## 6. 결정 ↔ 단위

| 결정 | 단위 |
|---|---|
| O-01 이름·두 벌·앱 틀 | U01·U17 |
| O-02 v1 = 모모 전부 + 계획·리듬 | 전체(§2 표의 모든 줄이 단위를 가짐) |
| O-03 인생 계획 인터뷰 | U33·U36 |
| O-04 셀 수 있으면 기록에서 | U26·U36 |
| O-05 새 뼈대에 모듈 하나씩 | 전체 순서 |
| O-06 모모 DB 이어받기 | U02·U46·U49 |
| O-07 할 일 원본 OTTO DB | U21·U35b·U48 |
| O-08 인생·2027 은 앱 안 인터뷰 | U33·U36 |
| O-09 할 일↔목표 선택·제안 | U21·U31·U35a·U35b |
| O-10 새 틀에 다시 놓기 | U17·U34~U44 |
| O-11 프로젝트 단위·목표 태그 | U20·U26·U42b |
| O-12·O-13 5탭 | U17 |
| O-14 「오토야」 바로 실행 + 되돌리기 | U29·U44 |
| O-15 기록 원본 OTTO DB·한 줄 | U22·U28·U37a·U37b·U47 |
| O-16 보관함 암호화·사진 data/·건강·Garmin | U23·U24·U39·U47b |
| O-17 계획 탭 | U26·U32·U36·U36b |
| O-18 성격·알림 | U04·U30·U31·U32 |
| O-19 작업실·프로젝트 | U20·U34·U42a·U42b |

## 7. 작업 단위

순서대로 하나씩 한다. 앞 단위가 뒤 단위의 바탕이다(「바탕」 칸). 모든 단위는 끝날 때 `pnpm -r typecheck`·관련 패키지 시험(`pnpm -r --workspace-concurrency=1 test` 중)·`node scripts/check-secrets.mjs` 를 통과하고 커밋한다. 복사 단위는 그 모듈의 모모 시험을 같이 옮기고 모모 NOTES 의 관련 줄을 먼저 읽는다. 「모모」·momo 이름은 코드 식별자·화면 글에서 OTTO·otto 로 바꾼다(모모와 같게 두는 표 이름·kv 열쇠는 예외 — §1.4).

무게: heavy 30개·light 25개(모두 55개). heavy = 설계 판단·새 도메인·위험한 통합, light = 기계적 복사·이름 바꾸기·작은 화면.

표의 줄 순서가 할 순서다. 2026-12-08 advisor 검토로 고친 것: 의존이 끊기게 U12(잎 모듈)·U14b(안경 서비스 조립)로 나눔, U04 도구는 주입식 레지스트리(각 단위가 등록), U09 가 cc/opencode 를 가져옴, U30 을 U29 앞으로(번호는 그대로), U35·U37·U42 를 a/b 로, U36b(돌아보기 화면)·U47b(보관함·사진) 새로, main.ts 는 모듈 등록 목록(U03)과 뒤 작업 끔 스위치 OTTO_BACKGROUND=off·OTTO_SECRETS=memory.

공통 안전 규칙: 모든 뒤 작업(계정 자동 전환·영상 감시·스케줄러·whisper/qwen·소리 분류·opencode·Aside 폴링)은 U03 모듈 등록의 background 로만 돌고 OTTO_BACKGROUND=off 면 안 돈다. launchctl 을 부르는 코드는 apps/relay/src/install.ts 의 --load 분기 한 곳뿐이다(grep 시험).

| ID | 단위 | 무게 | 바탕 | 범위 | 받아들임(시험으로 확인) |
|---|---|---|---|---|---|
| U01 | 모노레포 뼈대 + 시험·typecheck·check-secrets | light | — | ~/Projects/otto 에 pnpm 모노레포를 만든다: package.json(name otto, engines node>=25, scripts typecheck/test/check-secrets), pnpm-workspace.yaml(apps/*·packages/*·connectors/*, 모모의 allowBuilds·minimumReleaseAgeExclude 참고), tsconfig.base.json, .gitignore(data/·.env·dist·node_modules), .env.example(OTTO_* 이름만). 빈 패키지 @otto/core·@otto/web·@otto/relay·@otto/g2·@otto/shared·@otto/connector-google·@otto/connector-claude-code(각 package.json·tsconfig·vitest 설정·시험 하나). apps/core/src/config.ts: 모모 config.ts 를 OTTO_ 환경 변수로 옮김(webPort 8800·machinePort 8801·relayPort 8802·dataDir data·dbFile otto.db·publicWebUrl https://otto.akadia.app·publicMachineUrl https://otto-api.akadia.app·Keychain 이름 머리 otto-). scripts/check-secrets.mjs 를 모모에서 복사. CLAUDE.md 「지금 단계」를 구현 단계로 고친다. 모모 NOTES 30·39행을 읽는다. | pnpm install 이 성공하고 pnpm -r typecheck 와 pnpm -r --workspace-concurrency=1 test 가 통과한다. config 시험이 빈 환경에서 webPort=8800·machinePort=8801·relayPort=8802·DB 경로가 data/otto.db 로 끝남·publicWebUrl=https://otto.akadia.app·Keychain 이름이 모두 otto- 로 시작함을 확인한다. node scripts/check-secrets.mjs 가 exit 0. 저장소 어디에도 모모 포트(8780·8781·8782·8783·8790)가 config 기본값으로 없다(grep 시험). |
| U02 | core 바탕: DB(모모 마이그레이션 1~25 그대로)·repo·이벤트 버스·비밀 저장소 | light | U01 | 모모 apps/core/src/db(db.ts·repo.ts), events/bus.ts, secrets(keychain·memory), memory-secrets.ts 를 복사한다. db.ts 의 MIGRATIONS 1~25 는 글자 그대로 두고 migrateTo(n) 를 더한다(합성 모모 DB 를 만들 때 씀). scripts/momo-schema-snapshot.mjs: 모모 db.ts 를 읽기만 해 메모리 DB 에서 25 까지 올린 sqlite_master 를 apps/core/src/db/fixtures/momo-schema-v25.sql 로 쓴다. Keychain 서비스 이름은 otto-*. 모모 NOTES 35·46행을 읽는다. | 시험: 빈 메모리 DB 를 migrate 하면 PRAGMA user_version=25 이고 정렬한 sqlite_master SQL 이 fixtures/momo-schema-v25.sql 과 같다. migrateTo(10) 뒤 migrate 하면 25 까지 이어 오른다. repo 의 기본 읽기·쓰기 시험(threads·messages·kv·audit_log)과 이벤트 버스 발행→events 기록→구독 전달 시험이 통과한다. memory 비밀 저장소 시험이 set/get/delete 를 확인하고 keychain 구현은 시험에서 부르지 않는다. typecheck 통과. |
| U03 | core 서버 틀: 리스너·Access·정책·승인·푸시·공개 페이지·SSE·모듈 등록 main·안전 스위치·launchd 템플릿 | heavy | U02 | 모모 apps.ts(web·machine·relay 리스너 분리), main.ts 의 바탕 부분, auth/access(jose 열쇠 캐시 포함), policy·approvals(감사 로그), push(VAPID otto-webpush-vapid), public/pages(OTTO 이름), api/approvals·events(SSE Last-Event-ID)·tokens 를 복사한다. main.ts 는 모모 1,040줄을 통째로 옮기지 않고 「모듈 등록 함수 목록」(modules: [{name, routes(web·machine), background?(ctx)}])으로 짠다 — 뒤 단위는 제 모듈 파일을 만들고 목록에 한 줄만 더한다(단위 사이 충돌을 줄임). 안전 스위치: OTTO_BACKGROUND=off 면 모든 모듈의 background(계정 자동 전환·영상 감시·브리핑/알림 스케줄러·whisper/qwen 띄우기·소리 분류·opencode·Aside 호출 등)를 부르지 않는다. OTTO_SECRETS=memory 면 Keychain 대신 memory 비밀 저장소. Access 끔(OTTO_ACCESS=off)은 바인드가 127.0.0.1 이고 시험 모드일 때만 받아들인다. config/policy.yaml·cc-policy.yaml(auto_approve 비움) 복사. scripts/run-core.sh(Keychain otto-* 를 env 로), scripts/launchd/com.akadia.otto-core.plist.template·com.akadia.otto-relay.plist.template(파일만, 등록하지 않음). 모모 scripts/launchd/install*.sh 는 복사하지 않는다. launchctl grep 시험을 여기서 만든다: 범위 scripts/ 전체 + apps/**, 허용 목록은 apps/relay/src/install.ts 의 --load 분기 한 곳(U07 이 채움). 모모 NOTES 13·15·36·37행을 읽는다. | 시험(시험 포트 28800~28899 중 빈 것 또는 포트 0): web·machine 리스너가 127.0.0.1 에만 바인드된다. machine 리스너에서 /api/today 같은 앱 경로는 404. Access 모드 enforce 에서 JWT 없는 /api/* 는 401. Access 끔은 127.0.0.1·시험 모드가 아니면 시작을 거절한다. 정책 decide 시험(읽기 통과·쓰기 ask·auto_approve 비어 있음). 승인 생성→승인→실행→감사 로그, 타임아웃→거절 시험. SSE 재접속 시 Last-Event-ID 뒤 이벤트를 다시 보낸다. 모듈 등록 시험: 가짜 모듈 둘을 목록에 넣으면 경로가 붙고, OTTO_BACKGROUND=off 면 가짜 background 가 한 번도 불리지 않으며 on 이면 불린다. OTTO_SECRETS=memory 면 keychain 구현이 불리지 않는다(가짜 실행기 기록). plist 템플릿 파일에 Label com.akadia.otto-core 와 run-core.sh 경로가 있다. scripts/launchd/install*.sh 가 없고, scripts/·apps/** 어디에도 launchctl bootstrap/bootout/load 호출이 없다(허용 목록 밖, grep 시험). |
| U04 | OTTO 비서: 에이전트·대화·기억·성격(해요체)·도구 레지스트리 | heavy | U03 | 모모 agent/*(runtime·session·ask·tool-gate·turn-tools·memory-tools·model-failure·system-prompt), memory/*(store·facts·recall-eval), momo/line(→ otto/line)·consolidate·attachments·failed-turn, api/chat·threads·memory·momo(→ otto) 를 옮긴다. runtime 의 도구 묶음은 주입식 레지스트리로 바꾼다(registerTools(name, tools)) — runtime 은 cc·google·listen·projects 를 직접 import 하지 않고, 각 도구는 제 단위(U05 google·U09 cc·U14 listen·U20 projects·U21 todo 등)에서 등록하고 등록 시험을 둔다. momo/nanalog-tools·nanalog-drafts 도구는 옮기지 않는다(O-15). 모델 등급 라우터(light·chat·heavy). system-prompt 를 다시 쓴다: 이름 OTTO, 해요체, 평소 담백한 비서(사실과 결과만 짧게), 동기부여 자리(브리핑·돌아보기·주 중반 점검)에서만 솔직한 코치(O-18). 대화 맥락에 「지금 보는 탭·화면」을 받는 칸을 더한다(frame 4차 — 입력칸 시트). 모모 NOTES 18·28·45행을 읽는다. | 옮긴 모모 시험(runtime·tool-gate·turn-tools·ask·failed-turn·line·consolidate·facts·store·recall-eval·chat-attachments·threads·memory·momo-tab 해당분)이 통과한다. 도구 0개로도 runtime 시험이 통과하고, 레지스트리에 등록한 가짜 쓰기 도구가 tool-gate(정책 ask)를 거친다. runtime.ts 에 cc·google·listen·projects·nanalog import 가 없다(grep 시험). system-prompt 시험: 'OTTO' 를 포함하고 '모모' 를 포함하지 않으며 해요체 규칙 문장과 「코치 자리」 목록(브리핑·돌아보기·주 중반 점검)이 있다. 코치 모드 플래그가 꺼진 일반 대화 프롬프트에는 코치 지시가 없다. 대화 요청에 context {tab, screen} 을 실으면 에이전트에 넘기는 첫 사용자 메시지 앞머리에 그 맥락이 들어간다(가짜 SDK 시험). Agent SDK 옵션이 settingSources: [] 와 지정 cwd 를 쓴다. |
| U05 | Google 커넥터(캘린더·Gmail·Drive·문서·시트·할 일 읽기) | light | U04 | 모모 connectors/google 전부(auth·http·calendar·gmail·tasks·drive·docs·sheets·xlsx·zip·text·attachment·actions)와 core google/connector·api/google·calendar-pick 을 복사한다. google 도구는 U04 레지스트리에 등록한다. Keychain otto-google-oauth-client·otto-google-oauth-grant. 나날로그 대리(google/nanalog*·api/nanalog*)는 옮기지 않는다(기록 원본은 OTTO DB — O-15). OAuth 리디렉트 주소는 publicMachineUrl 에서 만든다. 모모 NOTES 46행(캘린더 받기 개수)을 읽는다. | 옮긴 connectors/google 시험(actions·attachment·auth·docs·sheets·text)과 core google·calendar-pick 시험이 통과한다. 시험: OAuth 리디렉트 URL 이 https://otto-api.akadia.app 로 시작한다. 캘린더 쓰기 행동이 승인 서비스를 거친다(가짜 Google). google 도구가 레지스트리에 등록된다(등록 시험). 저장소에 nanalog 대리 경로(/api/nanalog-google)가 없다. |
| U06 | shared cc·relay 규약 + connector claude-code | light | U01 | 모모 packages/shared/src 의 cc-commands·cc-docs·cc-effort·cc-icon·cc-live·cc-memo·cc-mode·cc-model·cc-prompt·cc-tokens·cc-tokens-scan·cc-trust·cc-version·relay.ts·redact·workspace·report-summary·index 와 시험(cc-pending.test 포함 — 소스 파일 없이 시험만 있다), connectors/claude-code(permission-policy·session-state)를 복사한다. 패키지 이름 @otto/shared·@otto/connector-claude-code. 모모 NOTES 17·38·42행을 읽는다. | 옮긴 shared cc·relay 시험(cc-pending 포함)과 connector claude-code 시험(permission-policy·session-state)이 모두 통과한다. relay 규약 시험: hello 메시지의 모르는 칸은 버려지고 caps 로 알린 칸만 받는다. 권한 정책 시험: 읽기 전용 도구·시험 명령만 자동 허용, 복합 명령은 사람에게. |
| U07 | relay 1: core 연결·버퍼·hook·herdr·설치(파일만)·글 기록·live | light | U06·U03 | 모모 apps/relay/src 의 main·config(~/.otto-relay, 기본 coreUrl ws://127.0.0.1:8802/relay, hookPort 8810)·core-link·buffer·hooks·herdr·install·settings-hooks·claude-install·agent-meta·transcript·prompt·tokens·usage·statusline-tee·git-branch·status-doc·trust-scan·live 와 시험을 복사한다. install 은 고친다: 기본 동작은 plist·hook 설정을 파일로만 쓰고(대상 HOME 은 인자·환경 변수로), launchctl bootout/bootstrap 은 --load 를 명시했을 때만 부른다(U03 grep 시험의 허용 목록 한 곳). 에이전트는 실제 HOME 에서 install 을 실행하지 않는다(~/.claude/settings.json·~/Library/LaunchAgents 를 건드리므로) — 시험은 임시 HOME 만. Keychain otto-relay-token, env OTTO_RELAY_*. scripts/run-relay.sh. 모모 NOTES 14·33·40·41·42·43행을 읽는다. | 옮긴 relay 시험(relay·herdr·prompt·transcript·tokens·agent-meta·claude-install·statusline-tee·trust-scan·usage·live)이 통과한다. 시험: 기본 설정이 ~/.otto-relay(환경 변수로 임시 폴더로 바꿔 시험)와 hookPort 8810 을 쓴다. seq 버퍼가 ack 전까지 남고 다시 연결하면 다시 보낸다. 설치 시험이 임시 HOME 에서 돌고 --load 없이는 launchctl 을 부르지 않으며(가짜 실행기 기록 0건) 임시 HOME 밖에 파일을 쓰지 않는다. --load 를 주면 가짜 실행기에 bootstrap 이 기록된다. U03 launchctl grep 시험이 허용 목록 한 곳으로 통과한다. |
| U08 | relay 2: 문서·메모·새 세션·재시작·닫기·명령·모델/모드/effort 전환·셸 | light | U07 | 모모 relay 의 docs·memo·new-session·restart-session·close-session·commands·model-switch·mode-switch·effort-switch·exit-dialog·shell·shell-tasks·subagent-tools·tab-names 와 시험(s2a 포함)을 복사한다. node-pty spawn-helper 권한 맞추기 포함. 모모 NOTES 41·44행을 읽는다. | 옮긴 시험(docs·memo·new-session·restart-session·close-session·commands·model-switch·mode-switch·effort-switch·exit-dialog·shell·shell-tasks·subagent-tools·tab-names·s2a)이 통과하고 relay 패키지 시험 수가 모모 relay 의 it/test 수(grep 셈 265) 이상이다. 시험: 세션 닫기는 pane.close 가 아니라 /exit 를 보낸다. |
| U09 | core 코드 세션 1: hub·service·route·결정·요약·opencode·api cc | heavy | U04·U06 | 모모 core cc/ 의 실제 파일 hub·service(1,753줄 — live·trust·redo·docs·memo·notes 기능이 이 안에 있다)·route·reply·decisions·tools·shell·credits·summary·assist·opencode·opencode-handoff 와 시험, api/cc·cc-notes 를 복사해 모듈 등록 목록에 한 줄 더한다(api/cc 가 cc/opencode 를 import 하므로 opencode 둘을 여기로 옮김). cc 도구는 U04 레지스트리에 등록한다. 승인 카드 링크 규칙 유지. 모모 NOTES 13·17·22·41·42행을 읽는다. | 옮긴 core cc 시험(cc·commands·decide-card·decisions·docs·live·memo·notes·redo·reply·route·s2a·trust·opencode)이 통과한다. 시험: relay hello 의 토큰을 DB 해시와 비교해 틀리면 끊는다, 같은 (host, seq) 는 한 번만 처리하고 ack 한다, OTTO 비서가 세션을 띄우거나 보낼 때는 승인 카드가 생긴다, 사용자가 앱에서 직접 보내면 카드 없이 감사 로그만. cc 도구가 레지스트리에 등록된다(등록 시험). OTTO_BACKGROUND=off 에서 opencode serve 를 부르지 않는다. |
| U10 | core 코드 세션 2: 토큰·구독 사용량·Claude 계정 전환 | light | U09 | 모모 cc/tokens·sub-usage, accounts·account-auto·account-limit, api/cc-opencode·usage·tokens 와 시험, cc-to-opencode.test(scripts/cc-to-opencode.mjs 시험), config/accounts.json(비밀 없음 — Keychain 이름만 otto-*), scripts/claude-token.sh·opencode-serve.sh·cc-to-opencode.mjs 를 복사한다. 계정 자동 전환은 모듈 background 로(OTTO_BACKGROUND=off 면 안 돎). 계정 파일 경로는 ~/.otto-relay/account. 모모 NOTES 19·22·46행을 읽는다. | 옮긴 시험(tokens·sub-usage·cc-to-opencode·accounts·account-auto·account-limit·usage·tokens api)이 통과한다. 시험(시각 고정): A 의 5시간·7일 중 하나가 99% 면 C 로, A 가 풀리면 A 로 돌아오고 B 는 손으로만. 시험 core(OTTO_SECRETS=memory·OTTO_BACKGROUND=off)는 실제 Keychain·cswap 을 부르지 않는다(가짜 실행기 기록 0건). |
| U11 | 들은 것 core 1: 소리·받아쓰기·번역·asr·로컬 받아쓰기 서버 포트 | light | U03 | 모모 core g2 의 실제 파일 stream·sound·silero·vadshadow·soniox·sonioxline·captions(Whisper 서버 띄우기 포함)·filter·languages·translate·translations·qwen 과 시험, dictate.ts 와 시험, apps/asr(qwen_server.py·requirements·README)를 복사한다(one-mic·web-mic·external-mic 은 시험 이름일 뿐 소스가 g2/service 안 — U14b). whisper·qwen 로컬 서버 포트 기본값은 OTTO 값 OTTO_WHISPER_PORT=8803(모모처럼 +1 exact·+2 영어·+5 qwen = 8804·8805·8808)으로, 시험과 OTTO_BACKGROUND=off 에서는 띄우지 않는다. Keychain otto-soniox-api-key. 번역은 항상 켬이 기본(frame 들은 것 회의 2). 모모 NOTES 20·29·50행을 읽는다. | 옮긴 시험(soniox·sonioxline·sonioxline.replay·sound·silero·vadshadow·stream·captions·filter·languages·translations·dictate)이 통과한다. 시험: 소리 거르기 기준 1.6배·500 이 기본값이다, 번역 설정의 기본값이 켜짐이다, dictate 토큰은 해시로만 저장되고 붙으면 지워진다. config 시험: whisper 기본 포트 8803, 8783 이 아니다. OTTO_BACKGROUND=off 로 core 를 띄우면 whisper·qwen spawn 이 불리지 않는다(가짜 spawn 기록 0건). |
| U12 | 들은 것 core 2: 대화 묶음·나가기·보관·실시간 잎 모듈 | light | U11 | 모모 core g2 의 잎 모듈 conversations·leave·retention(+retention-cli)·rolling·segmenter·live-feed·live-notes·recap 과 시험을 복사한다. g2/service.ts·api/g2·/g2/stream 붙이기·짝 맺기는 여기서 하지 않는다(hud·suggestions 등 U13·U14 모듈을 import 하므로 U14b). 보관(retention) 정리는 모듈 background 로. 모모 NOTES 24·46행을 읽는다. | 옮긴 시험(conversations·leave·retention·rolling·segmenter·live-feed·live-notes·recap)이 통과하고 typecheck 가 통과한다(이 단위 파일에 g2/service·hud·suggestions import 없음). 시험: 보관 기한이 지난 자막 파일은 retention 이 지운다(임시 data 폴더). |
| U13 | 들은 것 core 3: 힌트·명령 감지·제안 | light | U12·U04 | 모모 core g2/hint-command·hint-info·hint-keypoint·hint-person·hint-question·hint-recall·suggestions·suggest-rules·curious-rules·relevance·relevance-rules·reply-phrases·deadline 과 시험을 복사한다. hint-command 의 부르는 말에 「오토야」를 넣는다(모모 이름 대신). 실행 경로는 그대로(감지된 쓰기는 확인 카드 — 「오토야」 예외는 U29). 모모 NOTES 50행을 읽는다. | 옮긴 시험(hint-*·suggestions·suggest-rules·curious-rules·relevance·relevance-rules·reply-phrases·deadline)이 통과한다. 시험: 「오토야, 내일 3시 치과 넣어」 가 명령으로 감지되고 wake 표시(startsWithWake=true)가 붙는다, 「오토야」 없는 같은 문장은 wake=false 로 감지된다, 「모모」 로 시작한 말은 wake 로 보지 않는다. |
| U14 | 들은 것 core 4: HUD·일정·장소·노래·목소리·상황·대화 정리 | light | U13·U05 | 모모 core g2/hud·schedule·places·song·audd·kakao·voices·situation·momo-bridge(→ otto-bridge), agent/listen-tools(U04 레지스트리에 등록), talk-insights·talk-auto(talk-scene 시험 포함 — talk-scene 은 talk-auto 안), insights(+insights-regen-cli), api/insights 를 복사한다. listen-tools·talk-auto·insights 가 쓰는 glance.ts·today.ts 함수는 그 함수만 떼어 core/src/heard/day-view.ts 로 옮긴다(glance 는 U35a 에서 다시 짜며 이 파일을 씀). talk-cards.ts 는 옮기지 않는다(U27 에서 후보함으로 바뀜) — api/talks 는 talk-cards 를 쓰지 않는 경로만 옮기고 카드 경로는 U27 에서 후보함 API 로. Keychain otto-kakao-rest-key·otto-audd-api-token. 모모 NOTES 47·49·50행을 읽는다. | 옮긴 시험(hud·schedule·places·song·audd·kakao·voices·situation·momo-bridge·listen-tools·talk-auto·talk-scene·insights)이 통과하고 이 단위 파일에 glance.ts·today.ts·talk-cards.ts import 가 없다. 시험: 대화 정리 프롬프트를 만들 때 전화번호·이메일·긴 번호를 가린다, 12,000자 넘는 대화는 조각으로 나눈다, HUD 응답이 시각·다음 일정·세션 요약·승인 대기 수를 담는다. listen 도구가 레지스트리에 등록된다(등록 시험). |
| U14b | 들은 것 core 5: 안경 서비스 조립·짝 맺기·/g2/stream | heavy | U12·U13·U14 | 모모 core g2/service.ts(2,023줄 — one-mic·web-mic·external-mic 기능 포함)와 시험(service·service-live·one-mic·web-mic·external-mic), api/g2(+g2-hints 시험)를 옮겨 모듈 등록 목록에 붙이고 machine 리스너 /g2/stream 에 연결한다. service 가 import 하는 hud·kakao·places·schedule·situation·voices·talk-insights·calendar-pick·suggestions·relevance·reply-phrases 는 앞 단위 것을 쓴다. 기기 토큰은 kv g2.devices 에 해시로(모모와 같은 열쇠 — 이어받기 뒤 안경이 다시 짝 맺지 않아도 되게). 소리 분류 등 뒤 작업은 background 로(OTTO_BACKGROUND=off 면 안 돎). 모모 NOTES 24·46·47·50행을 읽는다. | 옮긴 시험(service·service-live·one-mic·web-mic·external-mic·g2-hints)이 통과하고 typecheck 통과. 시험: 토큰 없는 hello 는 4자리 연결 번호를 받고 웹에서 허용하면 기기 토큰이 한 번 내려오며 kv g2.devices 에는 해시만 남는다. 모모 형식의 kv g2.devices 값(합성)을 넣으면 그 토큰으로 ready 를 받는다. 한 번에 한 기기만 마이크를 잡는다. /g2/stream 은 machine 리스너에만 있고 web 리스너에서는 404. |
| U15 | G2 플러그인 + shared g2 | light | U14b | 모모 apps/g2(src 전부·index.html·mock·preview·app.json·vite 설정·scripts)와 packages/shared g2-draw·g2-layout·g2-edit·mulaw 와 시험을 복사한다. 화면·배치는 모모 그대로(frame 들은 것 회의 2). 서버 주소만 otto-api.akadia.app, 앱 이름 OTTO. 패키지(.ehpk)는 만들기만 하고 올리지 않는다. 모모 NOTES 38·47·48·49행을 읽는다. | 옮긴 g2·shared g2 시험(main·screen·ui·link·loader·hint·hud·icon·fetch-remote·location·update·version-line·wake·g2-layout·mulaw)이 통과한다. 시험: 빌드 설정의 서버 주소가 wss://otto-api.akadia.app 로 시작한다, 한 화면 그림 칸이 4개를 넘지 않는다(layout 시험), 글 호출은 칸마다 마지막 글만 보낸다. vite build 가 임시 outDir 에서 성공한다. |
| U16 | 웹 바탕: Vite PWA·ui·테마·api·SSE·업데이트·표시 조각 | light | U03 | 모모 apps/web 의 vite.config(PWA manifest 이름 OTTO, navigateFallbackDenylist ?fresh=), index.html, main.tsx, public(아이콘은 OTTO 글자로 임시), src/ui/*, color-theme·color-themes.css·styles.css·ui.css, api.ts(이 단위에서 쓰는 부분만), events.ts(SSE), version·update, sounds, swipe, link-text, markdown-links, code-block, keep-scroll, woff2-only, crash, toast, marks·badges·conn-dot·fold·ring-mark 와 시험을 복사한다. core 가 apps/web/dist 를 내준다. 시험 빌드는 임시 outDir. 모모 NOTES 13·23·34·36행을 읽는다. | 옮긴 시험(ui·crash·color-theme·events·version·sounds·swipe·link-text·markdown-links·code-block·woff2-only·marks·badges)이 통과한다. 시험: 빌드된 manifest 의 name 과 short_name 이 OTTO, 테마가 별색 테마와 글자 여섯 단계 토큰을 낸다, SSE 클라이언트가 다시 붙을 때 Last-Event-ID 를 보낸다. vite build --outDir <임시> 성공. |
| U17 | 5탭 앱 틀 + 모든 탭 아래 입력칸 | heavy | U16 | 모모 App·root·rail·tabbar·side-nav(+side-nav.css)·phone-more(+phone-more.css)·nav·nav-width·nav-resizer·command-palette·palette·app-panel·frame.css 를 바탕으로 OTTO 틀을 다시 짠다: 탭 오늘(#/today)·계획(#/plan)·기록(#/records)·작업실(#/workshop)·들은 것(#/heard), 설정 #/settings. 넓은 화면은 왼쪽 아이콘 줄, 폰은 아래 탭 다섯. 화면 규칙(모모 NOTES 23행): 아이콘 줄 상자 없음, 숫자 배지는 아이콘 줄·아래 탭만. 모든 탭 아래 입력칸(보내면 대화 시트가 열린다 — 시트 내용은 U18), 지금 탭·화면 id 를 맥락으로 싣는다. ⌘K 지난 대화·찾기. 작업실 탭 규칙(마지막 화면, 한 번 더 누르면 목록)은 nav 상태로 둔다. 탭 화면 자리는 빈 틀(뒤 단위가 채움). | nav 시험: 탭 순서가 오늘·계획·기록·작업실·들은 것이고 경로가 #/today·#/plan·#/records·#/workshop·#/heard 이다, 알 수 없는 경로는 #/today 로 간다, 폰 너비에서 아래 탭이 정확히 5개다. 시험: 다섯 탭 화면 모두에 입력칸이 있고 보내면 시트 열림 이벤트와 맥락 {tab, screen} 이 실린다. 시험: 작업실 탭이 이미 선택된 상태에서 다시 누르면 #/workshop/projects 로, 처음 누르면 마지막 작업실 경로(localStorage)로 간다. 아이콘 줄 요소에 border 상자 클래스가 없다(frame 시험). 옮긴 side-nav·phone-more·tabbar 시험이 새 틀에 맞게 통과한다. ⌘K 가 팔레트를 연다. |
| U18 | 대화 시트·승인 카드·받아쓰기 단추 | light | U17·U04 | 모모 momo-chat(.ts/.tsx → otto-chat)·momo-attach·momo-views·mo-parts·chat-parts·threads·side-conversation·approvals.tsx·trust-card·ask-draft·dictate·dictate-button·approvals.css·momo.css(→ otto.css)·momo-screens.css(→ otto-screens.css) 와 시험을 옮겨, 입력칸에서 올라오는 대화 시트로 놓는다. 승인 카드 글의 http(s) 링크 규칙 유지. | 옮긴 시험(momo-chat→otto-chat·momo-attach·momo-views·trust-card·ask-draft·dictate·link-text 해당분)이 통과한다. 시험: 입력칸에서 보내면 시트가 열리고 OTTO 답이 스트리밍으로 붙는다(가짜 SSE), 승인 카드의 승인·거절 단추가 /api/approvals 를 부른다, 화면 글에 '모모' 가 없다. |
| U19 | 설정·기억·계정·사용량 화면 | light | U18·U10 | 모모 settings.tsx·settings-google·settings-mcp·settings-groups·memory-view·memory.ts·account-menu·accounts·usage·tokens·news-feed(소식 목록 — 설정 안)·news-waiting·insights-view 와 시험을 복사한다. settings-nanalog 는 옮기지 않는다(기록 원본 OTTO DB). 설정에 OTTO 리듬 칸 자리(브리핑·정리 시각 — 값 저장은 U30)를 둔다. | 옮긴 시험(settings-google·settings-mcp·settings-groups·memory·account-menu·accounts·usage·tokens·news-feed·insights)이 통과한다. 시험: 설정 화면에 Google·MCP·기억·계정·사용량 묶음이 있고 나날로그 묶음은 없다, 기억 화면에서 사실을 지우면 DELETE /api/memory/facts/:id 를 부른다. |
| U20 | 프로젝트 1급 core | heavy | U09 | 새로: 마이그레이션 26 projects·project_repos·project_goal_tags, aside_chats·aside_scripts·listen_talk_summaries 에 project_id 칸. 모모 projects.ts·glance 프로젝트 규칙을 바탕으로: 세션이 보이면 herdr 워크스페이스 또는 저장소 폴더로 프로젝트를 저절로 만들고(같은 저장소는 같은 프로젝트), 직접 만들기, 저장소 여러 개 붙이기, 목표 태그(goal_id 는 U26 전까지 느슨한 참조), 요약(CURRENT.md 「## 요약」 읽기, 없으면 비움 — OTTO 한 줄은 U42b), last_active_at, 보관·되살리기(새 세션이 뜨면 되살림), 24시간 조용하면 보고판 접힘 표시, 30일 조용 목록. API /api/projects(목록·방·만들기·고치기·보관). OTTO 도구 project_create·project_list 를 U04 레지스트리에 등록. 내 차례(세션 응답 필요)를 프로젝트별로 모은다. | 시험: 처음 보는 cwd 의 세션 이벤트가 오면 kind=repo 프로젝트가 하나 생기고 같은 저장소의 두 번째 세션은 새로 만들지 않는다. herdr 워크스페이스가 있으면 kind=workspace 로 묶인다. 직접 만든 프로젝트에 저장소 두 개를 붙일 수 있다. 보관한 프로젝트는 목록에서 빠지고 그 저장소에 새 세션이 뜨면 archived_at 이 비워진다. 마지막 활동 31일 전인 프로젝트만 quietOver30d 목록에 든다. 내 차례 세션이 있는 프로젝트가 보고판 순서 맨 위다. CURRENT.md 의 「## 요약」 칸을 읽어 summary 로 준다(임시 저장소). project 도구가 레지스트리에 등록된다(등록 시험). |
| U21 | 할 일 core | heavy | U20 | 새로: 마이그레이션 todos((source, source_ref) UNIQUE — source_ref 가 있을 때). 만들기·고치기·완료·되살리기·지우기, 반복 규칙(매일·평일·매주 요일·매월 날짜 — 완료하면 다음 것을 만든다), 알림 시각(알림 엔진은 U30 이 읽음), 목표 묶기(선택)·프로젝트 묶기(선택, 하나), 오늘 할 일 조회(날짜 없음 + 오늘 마감 + 지난 마감), 지난(끝난) 할 일 조회, 출처 칸. OTTO 도구 todo_add·todo_done·todo_list·todo_link 를 레지스트리에 등록(쓰기는 승인 정책을 거침 — 「오토야」 예외는 U29). 목표·프로젝트 권하기 함수(글 낱말이 목표 문장·프로젝트 이름과 겹치면 후보 — 모델 쓰는 권하기는 뒤에서 바꿀 수 있게 인터페이스로). API /api/todos(+ /api/todos/:id/link·/api/todos/:id/suggest). | 시험: 할 일을 만들고 완료하면 done_at 이 찍히고 오늘 목록에서 빠지고 지난 할 일 조회에 나온다. 매주 월·수 반복 할 일을 월요일에 완료하면 수요일 날짜로 다음 할 일이 하나 생긴다(시각 고정). 목표·프로젝트 없이도 만들 수 있다. project_id 는 하나만 들어간다. 오늘 목록에 지난 마감 할 일이 포함된다. 같은 (source, source_ref) 로 두 번 넣으면 한 줄이다. 권하기 함수가 '운동' 목표에 '헬스 가기' 를 권하지 않고 '운동 30분' 은 권한다(낱말 겹침 시험). 도구 todo_add 가 승인 없이 실행되지 않는다(정책 ask). |
| U22 | 기록 core 1: 가계부·일기·캘린더·식사·독서·여행·메모 | heavy | U03 | 새로: 마이그레이션 rec_ledger·rec_diary·rec_calendar·rec_meal·rec_reading·rec_travel·rec_memo·record_lines. 모든 rec_* 표에 source_line_id(한 줄 갈라 넣기로 만든 경우)와 ext_id(가져오기 원본 id, UNIQUE — 비어 있으면 제외)를 둔다(U28 되돌리기·U47 다시 돌리기 중복 막기). 나날로그 lib(apps/web/src/nanalog/lib 의 ledger·diary·calendar·meal·reading·travel·memo spec)을 읽어 칸과 분류(가계부 범주·결제 수단 등)를 같은 뜻으로 옮긴다. 앱마다 저장소 모듈(목록·날짜 범위·만들기·고치기·지우기·ext_id 로 넣거나 고치기)과 API /api/records/:app. 기록 앱 목록 레지스트리(이름·아이콘·칸 정의 — 웹이 쓰고 계획 셈이 쓴다). 날짜별 「기록 빈 곳」 계산(저녁 정리용: 오늘 일기·가계부가 없음 등). 감사 로그. | 시험: 앱마다 만들기→목록→고치기→지우기가 된다. 가계부 월 합계(지출만)가 맞는다. 식사에 ledger_id 를 붙일 수 있다. 레지스트리가 가계부·일기·캘린더·식사·독서·여행·메모 7개를 내고 할 일 앱은 없다. gaps(date) 가 일기·가계부가 없는 날에 두 앱을 돌려준다. record_lines 에 줄을 넣고 그 줄로 만든 기록을 source_line_id 로 찾을 수 있다(7개 앱 모두). 앱마다 같은 ext_id 로 두 번 넣으면 한 줄만 남는다. |
| U23 | 기록 core 2: 운동(종목·세트)·Apple 건강·Garmin 입구·직접 만드는 앱 | heavy | U22 | 새로: 마이그레이션 rec_workout·rec_workout_sets·custom_apps·custom_rows(rec_workout·custom_rows 에 source_line_id·ext_id UNIQUE — U22 와 같은 규칙). 운동 종류 러닝·웨이트·몸(체성분)·그 밖(「운동 한 번」). 웨이트는 종목·세트·무게·횟수 칸(본문 문서 대신 — frame 기록 회의 1). 나날로그 workout spec 의 러닝·체성분 칸을 같은 뜻으로. machine 리스너 POST /ingest/health(Bearer 토큰, 토큰 해시는 kv): Apple 건강 단축어와 Garmin 이 보낸 운동을 ext_id 로 중복 없이 넣는다(형식은 JSON 한 가지로 정하고 docs/health-ingest.md 에 적는다). 직접 만드는 앱: spec_json(칸 이름·종류)과 줄 저장(나날로그 custom lib 의 칸 종류를 따름). 주 운동 횟수 집계 함수. | 시험: 웨이트 운동 하나에 세트 3개(종목·무게·횟수)를 넣고 읽으면 순서대로 나온다. 러닝은 거리·시간에서 페이스를 계산한다. /ingest/health 에 같은 ext_id 를 두 번 보내면 한 줄만 남는다, 토큰 없거나 틀리면 401. 'other' 운동도 주 횟수에 센다(월~일, 시각 고정). 직접 만드는 앱을 칸 두 개로 만들고 줄을 넣으면 spec 에 없는 칸은 거절된다. custom_rows 도 같은 ext_id 두 번 = 한 줄. |
| U24 | 기록 core 3: 비밀 보관함 암호화·사진 저장 | heavy | U22 | 새로: 마이그레이션 vault_items·rec_photos(둘 다 source_line_id·ext_id UNIQUE — U22 와 같은 규칙; 사진은 sha256 UNIQUE 도). 보관함 값은 AES-256-GCM(node:crypto)으로 암호화해 ciphertext·iv·tag·key_version 만 저장, 열쇠는 Keychain otto-vault-key(없으면 만들기는 사용자가 하는 명령 scripts/vault-key.mjs 로 — 값 출력 없이 Keychain 에 바로), 시험은 memory 비밀 저장소. 열쇠 백업: 복구 문구를 한 번만 보여 주는 명령(scripts/vault-key.mjs --export-once, 파일로 쓰지 않음). 값 읽기는 감사 로그에 남기고 OTTO 비서 도구로 읽을 때도 남긴다. 사진: data/photos/YYYY/MM/<sha256>.<ext>, 같은 해시는 한 번만, 메타 표, 기록에 붙이기(record_kind·record_id), 읽기 API(경로 탈출 막기). | 시험: 보관함에 값을 넣으면 DB 파일 바이트에 평문이 없다(평문 문자열 검색). 다른 열쇠로 열면 실패한다. 열쇠가 없으면 보관함 API 가 503 과 까닭을 준다. 값 읽기마다 audit_log 에 vault.read 가 한 줄 생긴다(값 없음). 같은 사진을 두 번 올리면 파일·줄이 하나다. 사진을 가계부 줄에 붙이면 record_kind=ledger·record_id 로 찾힌다. vault_items 도 같은 ext_id 두 번 = 한 줄. /api/photos/../../etc 같은 경로는 400. |
| U25 | 영상 글 core(기록 앱) | light | U22 | 모모 core videos/(channels·claude·library·service·watch·writer·youtube)와 api/videos·시험을 복사하고 기록 레지스트리에 「영상 글」 앱으로 등록한다. 영상 감시는 모듈 background 로(OTTO_BACKGROUND=off 면 안 돎). 글 편수 집계 함수(기간 안 만든 글 수 — 계획 셈용). 데이터는 data/videos/ 그대로. | 옮긴 videos 시험과 api videos 시험이 통과한다. 시험: 기록 레지스트리에 '영상 글' 이 있다, 임시 data/videos 에 글 3편(날짜 다름)을 두면 그 주 편수 집계가 범위 안 것만 센다. |
| U26 | 계획 core: 목표·인생·세는 법·셈·상한·프로젝트 목표 태그 권함 | heavy | U21·U23·U25 | 새로: 마이그레이션 goals·life_plan·life_areas, project_goal_tags·todos.goal_id 를 goals 로 잇는다. 층 연·월·주(기간 계산 — 주는 월~일, KST), 위 층 목표 하나에 선택으로 묶기, 상태(active·done·carried·shrunk·dropped). 세는 법 measure_json {source, filter, agg(count·sum), period, target} 과 source 레지스트리(운동 횟수·지출 합·일기 편수·독서 권수·영상 글 편수·할 일 완료 수), 셀 수 없으면 check. 세는 법 제안: OTTO 가 목표 문장 → measure 초안 + 한 줄 설명(「운동 기록 횟수, 월~일, 4번이면 달성」) — 규칙 우선, 모르면 light 모델(인터페이스). 진척 계산(현재/목표). 층마다 권장 상한(주 5·월 3·연 5 — 설정 kv)과 넘음 판정. 인생 층은 방향 문장 + 영역별 모습(숫자 없음). 프로젝트 목표 태그 권하기(frame 2차·작업실 회의 1): 목표가 생기거나 프로젝트가 생기면 낱말 겹침으로 project_goal_tags(suggested=1) 후보를 만든다(사용자가 확인하면 suggested=0). 프로젝트 진척%는 계산하지 않는다(frame 2차). API /api/plan. | 시험: '이번 주 운동 4번' 목표의 measure 를 규칙이 {source:workout, agg:count, period:week, target:4} 로 만들고 설명 줄이 '운동 기록 횟수, 월~일, 4번이면 달성' 이다. 그 주 운동 3개를 넣으면 진척 3/4, 4개면 달성. '마음 편히 지내기' 는 check 로 된다. 지출 합 목표는 가계부 지출만 더한다. 주 목표 6번째를 만들면 overCap=true 가 오지만 만들기는 막지 않는다. 인생 층 저장에 숫자 칸이 없다. 월 목표를 연 목표 하나에만 묶을 수 있다(두 개면 거절). 목표 'otto 출시' 를 만들면 프로젝트 otto 에 suggested=1 태그가 생기고, 프로젝트 'otto' 가 나중에 생겨도 같은 후보가 생긴다, 겹치는 낱말이 없으면 안 생긴다. |
| U27 | 후보함 + 들은 것 개편 core(일상 기본·회의록 권함·프로젝트 붙임) | heavy | U14b·U21 | 새로: 마이그레이션 candidates. 대화 정리(talk-insights)에서 나온 할 일·약속·기록 후보를 나오자마자 candidates 로(모모 talk-cards 의 승인 카드 보내기를 대신 — api/talks 의 카드 경로도 후보함 API 로). 넣기: kind=todo → todos(회의의 프로젝트를 물려받음), kind=promise → 날짜 붙은 할 일(후보 글의 날짜, 없으면 오늘), kind=record → U28 한 줄 갈라 넣기(연결은 U28 에서). 버리기, 대기 목록 API. 들은 것 처리 기본을 「일상」(자막 저장·명령 감지·하루 대화 기록)으로, 회의 같은 대화가 이어지면 「회의록 쓸까요?」 권함 이벤트(한 번 누르면 켬), 회의가 끝나면 프로젝트 권하기(프로젝트 이름·저장소 낱말 겹침) → listen_talk_summaries.project_id. 번역은 늘 켬 그대로. 프로젝트 없는 대화는 들은 것에만. | 시험: 할 일 항목 둘이 든 대화 정리를 넣으면 candidates 에 pending 두 줄이 talk_ref 와 함께 생긴다. 프로젝트가 붙은 회의의 후보를 넣기 하면 todos 에 같은 project_id 로 들어가고 후보는 accepted 가 된다. promise 후보 '금요일에 자료 보내기' 를 넣기 하면 due_date 가 그 금요일인 할 일이 생긴다(시각 고정), 날짜 없는 약속은 오늘. 버리기는 dropped. 기본 설정에서 회의록 생성 함수가 불리지 않는다. 같은 화자들 대화가 회의 조건(시험 값: 10분·2명 이상)을 넘으면 meeting.suggest 이벤트가 한 번만 나간다. 회의록 켬 뒤 끝나면 프로젝트 후보가 붙는다. |
| U28 | 한 줄 → 기록 갈라 넣기 + 되돌리기 + 기록 후보 넣기 | heavy | U23·U24·U04·U27 | 새로: 말·글 한 줄을 받아 record_lines 에 남기고 알맞은 기록에 나눠 넣는다(「점심 김치찌개 12,000원」 → 가계부 지출 12,000 식비 + 식사 점심 김치찌개, ledger_id 연결; 「5km 32분 뛰었어」 → 러닝 5km 32분). 만든 기록마다 source_line_id. 규칙 파서(금액·거리·시간·무게×횟수·끼니 낱말) 먼저, 모르면 light 모델(구조화 출력, 레지스트리 칸 정의를 줌). 결과 알림(어디에 넣었나) + 되돌리기(그 줄로 만든 기록 모두 지움, record_lines.status=undone). API POST /api/records/line·POST /api/records/line/:id/undo, OTTO 도구 record_line(레지스트리 등록). 후보함 kind=record 넣기를 여기에 잇는다(후보 글 → 한 줄 갈라 넣기, 되돌리기 포함, 후보는 accepted). 전날 대화의 기록 후보는 U27 후보함으로(나날로그 하루 정리 대신). | 시험: '점심 김치찌개 12,000원' 이 rec_ledger(지출 12000, 식비)와 rec_meal(점심, 김치찌개) 두 줄을 만들고 서로 이어진다. '5km 32분 뛰었어' 가 rec_workout(run, 5000m, 1920s) 한 줄. '스쿼트 60kg 5회 3세트' 가 웨이트 세트 3개. 되돌리기 하면 그 줄로 만든 기록이 모두 지워지고 다른 기록은 그대로다. 규칙이 못 읽는 줄은 모델 인터페이스(가짜)로 가고 모델 답의 모르는 앱 이름은 버린다. kind=record 후보 '커피 4,500원' 을 넣기 하면 rec_ledger 한 줄이 생기고 후보는 accepted, 그 줄을 되돌리면 기록이 지워진다. 모든 쓰기가 감사 로그에 남는다. |
| U30 | 알림 정책·스케줄러(조용 시간·하루 3개·오늘 띠) | heavy | U03·U21 | 새로: 마이그레이션 notifications. 알림 종류 briefing·wrap·midweek·pre_event·review·my_turn·command·suggest. 정책: 밤 22:30~07:00 조용(모아 두었다 07:00 뒤 한꺼번에), 권유·동기부여(suggest·midweek)는 브리핑·정리 밖에서 하루 3개, 넘치면 그날 저녁 정리로 미룸, my_turn·command 는 상한에서 뺌. 모든 알림(뒤 단위의 command 포함)은 이 엔진만 거쳐 push 를 부른다. 받는 곳 = 푸시 한 줄 + 오늘 띠(API /api/today/strip — 띠 내용은 주입한 초안 제공자에게서, 브리핑 내용은 U31). 스케줄러(모듈 background, OTTO_BACKGROUND=off 면 안 돎): 브리핑·정리 시각(평일 07:30·21:30, 주말 09:00·21:30 기본, kv 설정 — 설정 화면 칸 연결), 할 일 알림 시각(U21 remind_at → pre_notify), 시험용 시계 주입. 모모 reporter(소식) 의 세션 끝남·응답 필요 알림을 이 엔진으로 옮긴다. 시각·개수 값은 kv 로 바꿀 수 있다. | 시험(시계 고정): 23:00 에 만든 suggest 알림은 푸시되지 않고 다음 날 07:00 에 나간다. 같은 날 suggest 4번째는 capped 되어 그날 저녁 정리로 미뤄진다. my_turn 은 10개를 보내도 막히지 않는다(조용 시간 밖). 토요일의 브리핑 예정 시각이 09:00, 월요일은 07:30. kv 로 평일 브리핑을 08:00 으로 바꾸면 다음 예정이 따라 바뀐다. remind_at 10:00 인 할 일이 있으면 10:00 에 그 할 일 알림이 하나 나간다. 오늘 띠 API 가 시각 전에도 주입한 가짜 초안 제공자의 초안을 돌려준다. |
| U29 | 「오토야」 명령 바로 실행·되돌리기 | heavy | U28·U13·U21·U30 | 새로: 마이그레이션 command_runs. 커넥터·도메인 행동 선언에 reversible 과 undo 함수를 더한다(일정 넣기→지우기, 할 일 넣기→지우기, 기록 한 줄→U28 되돌리기, 프로젝트 만들기→보관, 메일 보내기는 되돌릴 수 없음). 들은 것(U13 wake=true)·입력칸에서 「오토야」로 시작한 말은 정책 판단에서 ask 대신 바로 실행(O-14 예외), 되돌릴 수 없는 행동만 확인 카드. wake 없는 감지 명령은 읽기 바로·쓰기 확인 카드(모모 그대로). 결과 알림은 U30 엔진으로(kind=command — 폰 푸시·안경 HUD 한 줄) + 되돌리기 단추. 「오토야 취소」·「오토야 되돌려」 → 마지막 실행 되돌리기. 모두 감사 로그(결정자 wake). | 시험: wake=true '내일 15:00 치과 넣어' 가 승인 카드 없이 캘린더 쓰기(가짜 Google)를 실행하고 command_runs 에 done·reversible=1 로 남으며 감사 로그 decided_by=wake 이다. 결과 알림 글이 '내일 15:00 치과 넣었어요' 꼴(해요체)이고 되돌리기 동작이 있다. 결과 알림이 notifications 에 kind=command 로 남고, 조용 시간에도 상한(capped)에 안 걸린다(push 직접 호출 없음 — 엔진 경유). 되돌리기 하면 가짜 Google 에 지우기가 불리고 status=undone. wake=true '메일 보내' 는 실행 전 확인 카드가 생긴다. wake=false 쓰기 명령은 확인 카드, 읽기 명령은 바로. '오토야 취소' 는 가장 최근 done 하나만 되돌린다. |
| U31 | 리듬 1: 아침 브리핑·저녁 정리 | heavy | U30·U26·U27 | 모모 momo/briefing.ts 를 다시 짠다. 새로 briefings 표. 아침 브리핑 재료: 오늘 일정·오늘 할 일·주 목표 남은 양·프로젝트 내 차례 → OTTO(코치 자리) 글 + 오늘 할 일 제안 1~3개(누르면 todos, 저절로 넣지 않음). 저녁 정리 재료: 오늘 한 일을 목표에 닿은/안 닿은으로 나눔(O-09), 남은 후보(후보함 일괄 넣기·버리기 API), 기록 빈 곳(U22 gaps), 미뤄진 권유 알림. 일요일·말일 저녁 정리에는 돌아보기 초안 자리(U32 가 채움). U30 오늘 띠의 초안 제공자를 이 단위 것으로 바꾼다. 알림 엔진(U30)으로 보낸다. 안경·목소리로는 보내지 않는다. | 시험(가짜 모델·시계 고정): 브리핑 재료에 주 목표 '운동 4번' 진척 1/4 와 오늘 일정이 들어가고 제안이 3개를 넘지 않는다. 제안을 누르기 전에는 todos 가 늘지 않고, 누르면 source=briefing 으로 하나 는다. 저녁 정리 재료에서 목표 묶인 완료 할 일은 reached, 안 묶인 것은 notReached 로 나뉜다. 남은 후보 수와 빈 기록 앱 이름이 재료에 있다. 후보 일괄 넣기·버리기 API 가 고른 후보만 바꾼다. 브리핑 전달 채널에 g2 가 없다. 일요일 저녁 정리에 review 자리 플래그가 켜진다. 오늘 띠 API 가 시각 전에도 오늘 브리핑 초안을 돌려준다. |
| U32 | 리듬 2: 주 중반 점검·일정 전 준비·주/월 돌아보기·알게 된 것 | heavy | U31 | 새로: 마이그레이션 plan_reviews. 주 중반 점검: 수요일 12:00(kv) 기준 주 목표 기대 진척보다 늦은 것이 있으면 한 번(suggest 상한 적용). 일정 전 준비: 캘린더 일정 10분 전, 같은 제목·참석자의 지난 회의록과 관련 프로젝트 상황 한 줄(pre_event). 주·월 돌아보기: OTTO 초안(한 것·못 한 것·다음 목표 제안·「알게 된 것」 1~2개·어느 위 목표에도 안 닿은 주/달 짚기·30일 조용한 프로젝트 보관 권함 — 월만), 사용자 한두 마디, 못 이룬 목표마다 이어가기·줄이기·내려놓기(초안에 권하는 것 표시) → goals 상태·다음 기간 목표 생성. 「알게 된 것」 누르면 memory_facts 에 저장. | 시험(시계 고정): 수요일 12:00 에 주 목표 '운동 4번' 이 0/4 면 midweek 알림 하나, 2/4 면 없음, 같은 주 두 번째는 없음. 14:00 일정이면 13:50 에 pre_event 가 하나 예약되고 같은 제목 지난 회의록 요약 줄이 붙는다. 주 돌아보기 초안에 못 이룬 목표마다 권하는 선택이 있고 '이어가기' 를 고르면 다음 주에 같은 문장 목표가 carried 출처로 생긴다, '줄이기' 는 goals 상태 shrunk + 다음 주에 줄인 목표값(예 4→3)으로 생긴다, '내려놓기' 는 dropped. 그 주 완료 할 일·기록이 어느 위 목표에도 안 닿았으면 초안에 그 짚기 줄이 든다. '알게 된 것' 하나를 확인하면 memory_facts 에 한 줄. 월 돌아보기 초안에 31일 조용한 프로젝트가 보관 권함으로 든다. |
| U33 | 계획 인터뷰(인생·연 계획) core | heavy | U26·U04 | 새로: OTTO 가 묻고 사용자가 답하면 초안을 만드는 인터뷰(O-03·O-08). 단계: 인생 영역 고르기 → 영역마다 되고 싶은 모습 → 방향 문장 → 올해 목표(상한 5)와 세는 법 확인. 상태는 대화(thread) 메타에 저장해 이어 할 수 있다. 결과는 초안으로 보여 주고 사용자가 고친 뒤 확정(confirm API)하면 life_plan·life_areas·goals 에 쓴다. 다시 하기(올해 계획만 다시 등). 질문 묶음은 코드의 상수 목록 + 모델이 답에 따라 다음 질문을 다듬음(가짜 모델로 시험). API /api/plan/interview(시작·답·초안 고치기·확정). | 시험(가짜 모델): 인터뷰를 시작하면 첫 질문이 영역 고르기이고, 정해진 답들을 넣으면 마지막에 draft {direction, areas[], yearGoals[]} 가 나온다. 확정 전에는 life_plan 이 비어 있고 확정하면 써진다. 초안 고치기 API 로 바꾼 글이 확정 결과에 들어간다. 중간에 멈췄다 같은 thread 로 이어 가면 다음 질문부터 나온다. 올해 목표 6개 초안은 overCap 표시가 붙는다. 인생 층 초안에 숫자 목표가 없다. |
| U34 | Aside 맡긴 일 + 프로젝트 묶기 | heavy | U20·U17 | 모모 core tasks/(aside-cli·master·master-key·service·transcript)와 웹 tasks-view·tasks-model·tasks.css 와 시험을 옮긴다(API /api/aside/*). Aside 호출은 시험에서 가짜, OTTO_BACKGROUND=off 면 뒤 폴링 안 돎. Keychain otto-aside-openrouter. 새로: 맡길 때 프로젝트 고르기 또는 OTTO 권함(낱말 겹침), aside_chats.project_id 저장, 프로젝트 없는 잡일은 「그 밖」. 프로젝트 방 띠·보고판 「그 밖」 줄이 쓸 조회 함수. 모모 NOTES 25행을 읽는다. | 옮긴 tasks 시험이 통과한다(aside 실행은 가짜). 시험: 프로젝트를 골라 맡긴 일을 시작하면 aside_chats.project_id 가 저장된다. 프로젝트 없이 시작하면 others 목록에 든다. 권하기 함수가 'otto 저장소 정리' 에 otto 프로젝트를 권한다. 모든 exec·resume·stop 이 감사 로그에 남는다. |
| U35a | 오늘 탭 1: /api/today + 오늘 화면 틀(띠·사다리·보고판·일정) | heavy | U17·U31·U34 | 모모 today.ts·glance(일정·한눈에)·home-*·today-model 을 다시 짠다(U14 의 heard/day-view.ts 를 씀). core /api/today: 브리핑/정리 띠(U30·U31), 사다리(연·월·주 한 줄씩 목표 수·진척, 오늘 할 일 펼친 목록 + 프로젝트 이름 작게), 후보 N 줄(없으면 없음), 프로젝트 보고판(내 차례 프로젝트 맨 위·그 세션 줄에 「내 차례」, 24시간 조용하면 접힘, 프로젝트 줄에 회의록 표시, 세션 안 묶인 맡긴 일·확인 카드는 「그 밖」 한 줄), 오늘 일정. Slot 캐시(받아 둔 값 먼저). 웹 화면 + home.css 정리. 한 줄 누르면 그 층 펼침, 세션 줄 누르면 세션 화면. 띠 동작: 아침 제안 1~3개 단추(누르면 todos), 저녁 정리의 닿은/안 닿은 묶음·남은 후보 일괄 넣기/버리기·기록 빈 곳 줄(누르면 그 기록 앱), 일요일·말일의 돌아보기 열기(#/plan 돌아보기). 할 일 줄 자체의 편집·체크는 U35b. | 화면 시험(가짜 API): 위에서부터 띠→사다리→보고판→일정 순서다. 사다리의 연·월·주는 각 한 줄이고 누르면 펼쳐진다. 후보가 0이면 후보 줄이 없고 2면 '후보 2' 줄이 오늘 할 일 바로 아래에 있다. 내 차례 프로젝트가 보고판 맨 위이고 그 세션 줄을 누르면 #/workshop/session/:id 로 간다. 프로젝트에 회의록이 있으면 그 프로젝트 줄에 회의록이 보인다. 띠 머리에 개수가 없다. 아침 띠에 제안 단추가 1~3개 있고 누르면 todos 만들기 API 를 부른다. 저녁 띠에 닿은/안 닿은 두 묶음이 보이고 '모두 넣기'·'모두 버리기' 가 후보 일괄 API 를 부르며, 기록 빈 곳 줄을 누르면 #/records/:app 으로 간다. 일요일 저녁 띠의 '돌아보기' 가 #/plan 돌아보기를 연다. core 시험: Google 이 느려도 /api/today 는 받아 둔 값을 바로 준다. |
| U35b | 오늘 탭 2: 할 일 화면(추가·완료·편집 시트·권함 줄·지난 할 일·후보함 펼침) | heavy | U35a·U27 | 새로 웹: 오늘 할 일 목록의 줄 동작 — 넣기(한 줄 입력), 완료 체크, 편집 시트(제목·메모·날짜·시각·반복 규칙·알림 시각·목표·프로젝트), 권함 줄(OTTO 가 권한 목표·프로젝트 — '묶기' 누르면 todo_link API), 지난 할 일 보기(끝난 것), '후보 N' 줄을 누르면 후보함 펼침 — 후보함 펼침 공용 컴포넌트(넣기·버리기·어느 대화에서 나왔나 한 줄)를 여기서 만든다(U44 들은 것 대화 상세가 다시 씀). O-07·O-09. | 화면 시험(가짜 API): 체크하면 완료 API 를 부르고 줄이 지난 할 일로 간다. 편집 시트에서 반복(매주 월·수)·알림 시각을 바꿔 저장하면 PATCH 에 repeat_rule·remind_at 이 실린다. 권함 줄의 '묶기' 가 todo_link API 를 부른다. 한 줄 입력으로 넣으면 POST /api/todos 를 부른다. '후보 N' 을 누르면 후보함이 펼쳐지고 넣기·버리기가 후보 API 를 부른다. 지난 할 일 보기가 끝난 할 일을 보인다. |
| U36 | 계획 탭 1: 덩어리·목표 추가·진척·인터뷰 화면 | heavy | U17·U32·U33 | 새로 웹 화면: 이번 주(펼침) → 이번 달 → 올해 → 인생. 덩어리 머리마다 「돌아보기」 단추(U36b 화면 열기). 목표 추가: 문장 입력 → OTTO 세는 법 한 줄 확인·고치기(U26) → 위 목표 묶기 권함. 상한 넘으면 OTTO 한 마디(「하나 내려놓을까요?」). 목표마다 진척(셀 수 있으면 n/m, 아니면 체크), 묶인 프로젝트 요즘 상황 한 줄. 인생 층은 방향 문장 + 영역 모습, 「인터뷰로 다시 세우기」. 인터뷰 화면(U33): 질문·답 진행, 초안(영역·방향·올해 목표) 고치기, 확정(O-03 '사용자는 고치기만'). | 화면 시험(가짜 API): 덩어리 순서가 주·월·연·인생이고 주만 처음에 펼쳐져 있다. 목표 문장을 넣으면 세는 법 확인 줄이 뜨고 '맞아요' 를 눌러야 저장된다. 주 목표가 5개인데 하나 더 넣으면 OTTO 한 마디 줄이 보이지만 저장은 된다. 셀 수 없는 목표는 체크 상자, 셀 수 있는 목표는 '3/4' 글이 보인다. 인생 덩어리에 숫자가 없다. 인터뷰 화면에서 질문에 답하면 답 API 를 부르고 다음 질문이 보인다. 인터뷰 초안 화면에서 영역·목표 글을 고치고 확정을 누르면 confirm API 를 부른다. 확정 전에는 계획 화면 인생 덩어리가 비어 있다. |
| U36b | 계획 탭 2: 돌아보기 화면 | light | U36 | 새로 웹: 주·월 돌아보기 화면(U32 초안) — 초안(한 것·못 한 것·다음 목표 제안·안 닿은 주 짚기·보관 권함), 한두 마디 입력, 못 이룬 목표마다 이어가기/줄이기/내려놓기 단추(권하는 것 표시), 알게 된 것 저장 단추. 오늘 띠(U35a)·계획 덩어리 머리에서 연다. | 화면 시험(가짜 API): 초안의 못 이룬 목표마다 세 단추가 있고 권하는 것이 표시된다. '내려놓기' 를 누르면 해당 API 를 부른다, '줄이기' 는 줄인 값 입력 뒤 API 를 부른다. '알게 된 것' 저장을 누르면 memory 저장 API 를 부른다. 한두 마디를 넣고 끝내기를 누르면 리뷰 완료 API 를 부른다. 월 돌아보기에 보관 권함 프로젝트 줄이 보인다. |
| U37a | 기록 탭 1: 공간·kit·기록 홈·한 줄 입력 | heavy | U17·U28 | 모모 nanalog 공간(space·kit·editor·viewer·record-list·record-delete·col-form·doc-entry·apps·nanalog-view·nanalog-space.css)을 OTTO API(/api/records/*)로 데이터 층만 바꿔 옮긴다(나날로그 lib·Google 호출 없음). 기록 홈: 위 한 줄 입력(U28 — 넣은 곳 알림 + 되돌리기), 앱 목록(레지스트리), 할 일 앱 없음. 경로 #/records·#/records/:app. | 화면 시험(가짜 API): 기록 홈 앱 목록이 레지스트리 앱(가계부·일기·캘린더·메모 등)을 보이고 할 일이 없다. 한 줄 입력에 '점심 김치찌개 12,000원' 을 보내면 POST /api/records/line 을 부르고 '가계부·식사에 넣었어요' 꼴 알림과 되돌리기 단추가 보이며 누르면 undo API 를 부른다. #/records/:app 이 그 앱 화면 자리를 연다. 옮긴 공간·kit 시험이 통과한다. 화면 코드에 Google·nanalog lib import 가 없다(grep 시험). |
| U37b | 기록 탭 2: 가계부·일기·캘린더·메모 화면 | light | U37a | 모모 nanalog ledger·diary·calendar·memo-app 화면을 U37a 공간 위에 OTTO API 로 옮긴다. 일기는 DB 마크다운. | 화면 시험(가짜 API): 가계부 화면에서 줄을 고치면 바뀐 칸만 PATCH 로 보낸다. 일기 저장이 마크다운 본문을 보낸다. 캘린더·메모가 목록·만들기를 한다. 옮긴 해당 화면 시험이 통과한다. 화면 코드에 Google·nanalog lib import 가 없다(grep 시험). |
| U38 | 기록 탭 3: 운동·식사·독서·여행·영상 글 | light | U37a·U25 | 모모 nanalog workout·meal·reading·travel 화면을 OTTO API 로 옮기고 운동은 종목·세트 입력(세트 추가·무게·횟수)과 러닝·몸·그 밖 탭으로. 모모 videos-view·videos.ts·videos.css 를 기록 안 「영상 글」 앱으로 옮긴다. | 화면 시험: 운동 화면에서 웨이트 종목 하나에 세트 3개를 넣어 저장하면 sets 배열 3개를 보낸다. 러닝 거리·시간 입력에서 페이스가 보인다. 식사·독서·여행이 목록·만들기를 한다. 기록 홈에 '영상 글' 앱이 있고 열면 새 영상 목록과 만든 글 목록이 보인다(옮긴 videos 시험 통과). |
| U39 | 기록 탭 4: 비밀 보관함·사진·직접 만드는 앱 | light | U37a·U24 | 모모 nanalog vault·custom·app-file·media·photo 화면을 OTTO API 로 옮긴다. 보관함은 값 가림 기본·누를 때만 보기(읽기 감사), 열쇠 없음 상태 안내. 사진은 data/photos 업로드·보기·기록에 붙이기. 직접 만드는 앱은 칸 정의 편집 + 줄 입력. | 화면 시험: 보관함 목록에서 값이 기본으로 가려져 있고 '보기' 를 눌러야 값 API 를 부른다. 열쇠 없음(503) 이면 안내 글이 보인다. 사진을 고르면 업로드 API 를 부르고 썸네일이 보인다. 직접 만드는 앱에서 칸 두 개를 정의하고 줄을 넣을 수 있다. 옮긴 vault·custom 시험이 통과한다. |
| U40 | 작업실 1: 세션 화면 복사 | light | U17·U09 | 모모 cc-screen 의 screen·session-view·session-header·composer·turn·turns·transcript·live·use-live·use-session·cc-list·list-model·cc-home-model·approvals-pane·ask-sheet·model-sheet·mode-sheet·session-sheets·broadcast·ended·update·path-links·project-icon·side-resizer·open-timing·use-commands·terminal-tab, cc.ts·sessions·session-detail·session-manage·new-session·hints·prompt-file·prompt-image·term-keys·terminal-screen 와 cc-screen.css 및 시험을 #/workshop/session/:id 아래로 옮긴다. 모모 NOTES 23행(세션 목록 규칙)을 읽는다. | 옮긴 cc-screen 세션 쪽 시험과 sessions·prompt-file·hints·terminal-screen·cc 시험이 통과한다. 시험: #/workshop/session/:id 가 세션 화면을 연다, 왼쪽 목록 맨 위가 '진행 중' 강조 묶음(답을 기다림·일하는 중)이다, 대화 기록 글은 길어도 접지 않는다. |
| U41 | 작업실 2: 문서·메모·아티팩트·사용량·opencode·시안·셸 | light | U40·U10 | 모모 cc-screen 의 docs-tab·docs-model·docs-views·docs-edit·use-docs·docs.css·memo-tab·memo-model·artifacts-tab·usage·usage.css·opencode·opencode-model·drafts·side-panel 과 시험, drafts·draft-view(웹), core drafts·draft-previews·api/drafts·scripts/draft.mjs(data/drafts), shell-view·shell-dock 를 옮긴다. | 옮긴 시험(docs·memo·usage·opencode·drafts·draft-view·draft-previews 해당분)이 통과한다. 시험: 시안 게시판 API 가 data/drafts(임시) 아래만 읽고 경로 탈출은 400, 사용량 화면이 기간 이번 주기·오늘·30일을 낸다. |
| U42a | 작업실 3: 「프로젝트에 시키기」 core 라우터·OTTO 요약 한 줄 | heavy | U20·U34·U09 | 새로 core: 입력칸 글 '#이름 …'(또는 방 머리 입력칸)을 받는 라우터 — 프로젝트 이름 찾기, 코드 일이면 세션(새로 또는 그 프로젝트 세션), 웹·앱 일이면 Aside, 확신 점수(규칙 먼저 — open-items 낱말, 모르면 light 모델 인터페이스), 확신 낮으면 후보 둘. 보내기는 기존 cc·aside 서비스로(비서가 세션에 보내면 승인 카드 규칙 그대로 — 사용자가 입력칸에서 직접 시킨 것은 사용자 보냄으로 감사 로그만). 프로젝트 요약이 없으면 OTTO 한 줄(light 모델, 캐시). API POST /api/projects/:id/dispatch(dryRun 으로 고르기만). | core 시험: '#otto 테스트 고쳐줘' 는 session 으로, '#otto 쿠팡에서 영수증 받아줘' 는 aside 로 고르고, 애매한 글(가짜 모델 낮은 확신)은 후보 둘을 돌려준다. 없는 프로젝트 이름은 404 와 비슷한 이름 후보. dryRun 이면 cc·aside 서비스가 불리지 않는다. 요약 없는 프로젝트의 OTTO 한 줄은 두 번째 요청에서 모델을 다시 부르지 않는다(캐시). |
| U42b | 작업실 4: 프로젝트 목록·방·마지막 화면·시키기 화면 | heavy | U42a·U40 | 새로 웹: #/workshop/projects 목록(넓은 화면은 왼쪽에 늘), 프로젝트 방(요약 + 목표 태그 + 띠: 세션·맡긴 일·회의록·문서·할 일, 띠 안 내 차례 맨 위), 직접 만들기·저장소 붙이기·목표 태그 고치기(OTTO 권함 suggested=1 표시 — 확인·버리기)·보관. 「프로젝트에 시키기」 화면: 확신이면 5초 셈 뒤 보냄(취소 가능)·아니면 후보 보이기. 보관 프로젝트는 ⌘K 로 찾는다. | 화면 시험: 방에 띠가 세션·맡긴 일·회의록·문서·할 일 순으로 있고 각 띠 안 내 차례 줄이 맨 위다. 띠 머리에 개수가 없다. 권함 태그가 다른 모양으로 보이고 '확인' 을 누르면 태그 API 를 부른다. 확신이면 5초 셈이 보이고 취소를 누르면 보내지 않는다, 낮은 확신이면 후보 둘이 보인다. 보관한 프로젝트가 목록에 없고 ⌘K 찾기에 나온다. |
| U43 | 들은 것 탭 1: 화면 복사(실시간·대화·폰 마이크) | light | U17·U14b | 모모 웹 g2-live·g2-live-view·g2-live-notes·g2-live-link·g2-conversations·g2-device·g2-hints·g2-sounds·g2-voices·g2-view·talks·talks-view·talks-day·talk-refs·phone-mic·phone-mic-button·live-toasts 와 css·시험을 #/heard 아래로 옮긴다. 모모 NOTES 50행(폰 마이크 FrameQueue)을 읽는다. | 옮긴 시험(g2-live·g2-live-notes·g2-voices·talks·talks-view·talks-day·phone-mic·phone-mic-busy·live-toasts)이 통과한다. 시험: #/heard 경로가 들은 것 화면을 연다, 폰 마이크가 끊긴 동안 소리를 3분까지 모아 둔다. |
| U44 | 들은 것 탭 2: 첫 화면 개편·명령 결과 되돌리기·회의록 권함·후보함 | heavy | U43·U27·U29·U35b | 들은 것 첫 화면을 frame 대로 다시 짠다: 듣는 중이면 실시간(자막·요점·명령 결과와 되돌리기·회의록 권함 단추), 아니면 켜기 단추(기기 고르기: 안경·폰·바깥 마이크)와 오늘 대화 목록. 명령 결과 줄에 되돌리기(U29 API). 회의록 권함(U27 이벤트) → 한 번 누르면 켬, 끝나면 프로젝트 권함 확인. 대화 상세에 후보함 연결(이 대화에서 나온 후보 — U35b 의 공용 후보함 컴포넌트를 씀). | 화면 시험(가짜 SSE): 듣는 중 상태면 자막·요점이 보이고 켜기 단추가 없다, 아닌 상태면 켜기 단추와 기기 고르기·오늘 대화 목록이 보인다. command 결과 이벤트가 오면 '되돌리기' 줄이 생기고 누르면 undo API 를 부른다. meeting.suggest 이벤트가 오면 '회의록 쓸까요?' 단추가 생기고 누르면 켜기 API 를 한 번 부른다. 후보 줄마다 출처 대화 한 줄이 있고 넣기·버리기가 해당 API 를 부른다. |
| U45 | MCP 서버 | light | U14b·U21·U22 | 모모 core mcp/(server·tokens·live-buffer)와 api/mcp·시험을 복사해 machine 리스너 /mcp 에 붙인다(server 가 g2/service 를 import 하므로 U14b 뒤). 토큰은 kv mcp.tokens 해시(모모와 같은 열쇠 — 이어받기 뒤 그대로 유효). 도구 목록에 OTTO 할 일·기록 읽기 도구를 더할지는 open-items 기본값(읽기만 더함)대로. | 옮긴 mcp 시험이 통과한다. 시험: 토큰 없는 POST /mcp 는 401, GET 은 405, tools/list 가 모모 도구 이름들 + todo_list·records_read 를 낸다, 쓰기 도구는 노출하지 않는다. 모모 형식 kv mcp.tokens(합성)의 토큰으로 initialize 가 된다. |
| U46 | 모모 DB·data/ 이어받기 스크립트 | heavy | U20·U27 | 새로 scripts/cutover/inherit-momo.mjs: 입력 모모 DB 경로·모모 data 경로·OTTO data 경로. 기본 --dry-run(무엇을 할지와 표별 줄 수만), --apply 때만 쓴다. 하는 일: sqlite .backup 으로 otto.db 복사(원본은 file:…?immutable=1 로 읽기만), OTTO 마이그레이션 26~ 실행, projects 채우기(cc_sessions 의 workspace·cwd), push_subscriptions 비우기, 대기 listen_suggestions → candidates, data/ 의 memory·g2·videos·drafts·agent-workdir 복사(account 파일 제외), Keychain 짝 표 출력(이름만, 값 없음). 시험은 OTTO db.ts migrateTo(25) 로 만든 합성 모모 DB(가짜 이름·가짜 값)와 임시 폴더만. 모모 실제 DB·data 를 여는 시험은 없다. 모모 NOTES 35행을 읽는다. | 시험: 합성 모모 DB(user_version 25, cc_sessions 3줄·저장소 2개, push_subscriptions 2줄, 대기 listen_suggestions 1줄)로 --apply 하면 otto.db 가 최신 user_version 이고 projects 2줄·push_subscriptions 0줄·candidates 1줄이며 threads·messages 줄 수가 원본과 같다. --dry-run 은 출력만 하고 대상 폴더에 파일을 만들지 않는다. 원본 합성 DB 파일의 바이트가 실행 전후 같다. 대상에 otto.db 가 이미 있으면 --force 없이 멈춘다. 출력에 비밀값 패턴이 없다. |
| U47 | Google 시트·문서 → OTTO 기록 가져오기 | heavy | U23·U05 | 새로 scripts/cutover/import-google-records.mjs: Google 커넥터(U05)로 나날로그 시트·문서를 읽어 rec_*·custom_rows 로(가계부·일기·캘린더·운동·식사·독서·여행·메모·직접 만드는 앱), 일기 문서는 마크다운으로. 웨이트 본문 문서는 종목·세트로 바꾸고 못 읽는 본문은 note 로 남긴 뒤 건너뛴 수를 보고한다. 시트 형식 해석은 모모 web nanalog/lib 의 읽기 쪽(ledger·diary·calendar·workout·meal·reading·travel·memo·custom·doc)을 scripts/cutover/nanalog-read/ 로 복사해 쓰고 그 lib 시험도 같이 옮긴다. 보관함·사진은 U47b. 기본 --dry-run, 다시 돌려도 중복 없음(원본 행 id 를 ext_id 칸에 — U22·U23). 시험은 가짜 시트 JSON. | 시험(가짜 Google, 앱마다 가짜 시트 한 개): 가계부 5행·일기 문서 2개·캘린더 2·운동(러닝 2·웨이트 1)·식사 2·독서 1·여행 1·메모 2·직접 만드는 앱 2행을 넣으면 각 표 줄 수가 그만큼이다. 웨이트 본문 '스쿼트 60kg 5회 3세트' 는 rec_workout_sets 3줄, 못 읽는 본문은 note 에 남고 건너뛴 수가 출력된다. 두 번 돌려도 줄 수가 같다. --dry-run 은 DB 를 바꾸지 않는다. 할 일 시트는 이 스크립트가 건너뛴다. 옮긴 nanalog-read lib 시험이 통과한다. |
| U47b | Google 보관함·Drive 사진 → OTTO 가져오기 | heavy | U47·U24 | 새로 import-google-records.mjs 에 보관함·사진 단계를 더한다(또는 scripts/cutover/import-google-vault-photos.mjs): Drive 사진은 data/photos 로 내려받고 rec_photos 에(Drive 파일 id 를 ext_id 로), 사진이 붙은 기록과의 연결(record_kind·record_id — U47 기록의 ext_id 로 찾음), 비밀 보관함 시트는 vault_items 로 암호화해서(평문을 디스크·로그에 남기지 않음). 먼저 사진 개수·총용량을 세어 출력하고 data 디스크 여유와 비교(모자라면 멈춤). nanalog lib vault·media 읽기 쪽과 시험을 nanalog-read/ 로 복사. 기본 --dry-run. 시험은 가짜 시트·가짜 Drive. | 시험(가짜 Google): 사진 3장(그중 1장은 가계부 행에 붙음)·보관함 2행을 넣으면 rec_photos 3·vault_items 2 줄이 생기고 붙은 사진은 record_kind=ledger·해당 record_id 를 가진다. 두 번 돌려도 줄 수·파일 수가 같다. vault_items 와 로그 출력에 보관함 평문이 없다. 가짜 디스크 여유가 사진 총용량보다 작으면 쓰기 전에 멈춘다. --dry-run 은 DB·data 를 바꾸지 않는다. |
| U48 | Google 할 일·나날로그 할 일 가져오기 | light | U21·U05 | 새로 scripts/cutover/import-tasks.mjs: Google 할 일(모든 목록, 끝난 것은 선택 --include-done)과 나날로그 할 일 시트를 todos 로(source=google·nanalog, (source, source_ref) UNIQUE 로 중복 없음, 마감·메모 옮김, 목록 이름은 메모 앞머리). 기본 --dry-run. 시험은 가짜 Google Tasks 응답·가짜 시트. | 시험: 가짜 Google 할 일 목록 2개(할 일 3·2, 그중 끝난 것 1)와 나날로그 할 일 2행을 넣으면 기본 실행에서 todos 6줄(끝난 것 제외)이 source 별로 생기고, 두 번 돌려도 6줄이다. --include-done 이면 7줄. 마감 날짜가 due_date 로 옮겨진다. --dry-run 은 DB 를 바꾸지 않는다. |
| U49 | docs/cutover.md runbook + dry-run + 전체 점검 | heavy | 전부 | 새로 docs/cutover.md: 바꿔치기 순서와 되돌리는 법(사용자가 실행) — 모모 멈춤 전 확인, 백업(.backup), 이어받기·가져오기 스크립트, Keychain momo.* → otto-* 짝 표(값은 사용자가 넣음), launchd com.akadia.otto-core·otto-relay 등록, Cloudflare 터널 ingress·DNS·Access 앱(otto.akadia.app·otto-api.akadia.app), Google OAuth 리디렉트 추가, 웹 푸시 다시 구독, 안경 플러그인 새 판(기기 토큰 그대로), MCP 주소 바꾸기(토큰 그대로), 호스트마다 otto-relay 설치·hook 다시 걸기(8810), opencode·herdr LaunchAgent 는 그대로, 점검 목록, 모모로 되돌리기. scripts/cutover/dry-run.mjs: 합성 DB(에이전트가 돌릴 때) 또는 사용자가 준 사본 경로(사용자용 인자 — 에이전트는 쓰지 않음)로 네 가져오기·이어받기 스크립트를 임시 폴더에서 돌리고, OTTO_SECRETS=memory·OTTO_BACKGROUND=off 로 web·machine·relay 세 리스너를 28800~28899 중 빈 포트에 띄워 주요 API 200 을 확인한 뒤 lsof 로 찾은 PID 로 끈다. 바깥 네트워크 호출은 가짜 fetch 로 막고 기록한다. 전체 시험·typecheck·check-secrets, 모모 기능 표(§2)와 결정 표(§6)를 하나씩 확인해 docs/migration.md 에 결과 칸을 채운다. | pnpm -r --workspace-concurrency=1 test 와 pnpm -r typecheck 가 통과하고 check-secrets 가 exit 0. 시험: dry-run.mjs 를 합성 모모 DB 로 돌리면 임시 폴더 밖에 파일을 만들지 않고, 띄운 시험 서버가 OTTO_SECRETS=memory·OTTO_BACKGROUND=off 로 뜨며 web·machine·relay 세 리스너가 모두 28800~28899 이고, /api/today·/api/plan·/api/records/ledger·/api/projects 가 200 이며 끝난 뒤 그 포트들에 LISTEN 이 없다. 바깥 네트워크 호출이 0건이다(가짜 fetch 기록). dry-run.mjs 가 8800·8801·8802·8803·8810·8780·8781·8782·8783·8790 포트를 인자로 받으면 거절한다. docs/cutover.md 에 주소 두 개·launchd Label 두 개·Keychain 짝 표·되돌리는 법 절이 있다(문서 시험). 저장소 scripts/·apps/** 어디에도 launchctl bootstrap/load(relay install --load 허용 목록 한 곳 제외)·cloudflared tunnel route 실행이 없다(grep 시험, 문서 안 명령 예시는 제외). |

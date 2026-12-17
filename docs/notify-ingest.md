# iPhone 알림 입구 — `POST /ingest/notify`

> O-57 N5(docs/plan-omi-notify.md). iOS 27 단축어 「알림」 자동화가 고른 앱(토스·현대카드 …)의 알림을 OTTO 로 보낸다.
> 코드: `apps/core/src/phone-notify/store.ts`(저장·토큰·인증번호 거르기), `routes.ts`(경로), 표 `phone_notifications`(v43). 시험 `phone-notify/store.test.ts`.

## 길
- machine 리스너(운영 127.0.0.1:8801 → `https://otto-api.akadia.app`, Access 없음)의 `POST /ingest/notify` 한 곳.
- 어느 앱 알림을 보낼지는 단축어 자동화에서 앱을 골라 정한다(앱마다 자동화 하나). 서버에는 허용 목록이 없다.
- 2026-12-15 사용자 시험: 「미리 알림」 알림으로 자동화가 묻지 않고 바로 돌고 본문이 단축어 입력으로 넘어왔다.

## 토큰
- `Authorization: Bearer <토큰>`. 없거나 틀리면 401(까닭 같게). kv `phone_notify.token_sha256` 에 해시만.
- 만들기 `POST /api/phone-notify/token`(값은 한 번만) · 닫기 `DELETE` · 상태 `GET /api/phone-notify` → `{configured, path, recent}`(최근 20).
- 감사 로그: `phone_notify.token.issued`·`revoked`, 받을 때마다 `phone_notify.ingest`(앱 이름·수만 — 본문 없음).

## 몸
```json
{ "app": "토스", "title": "결제 완료", "subtitle": "", "body": "○○에서 12,300원 결제했어요" }
```
또는 `{ "items": [ … ] }`(50개까지, 몸 200KB 까지).

| 칸 | 뜻 |
|---|---|
| `app` | 앱 이름(단축어에 글로 적음). 없으면 `?` |
| `title`·`subtitle`·`body` | 단축어 입력의 제목·부제·본문. `body` 대신 `message` 도 받음. 셋 다 비면 실패 |
| `at` | 받은 시각 ISO(없으면 서버가 받은 때) |

- 같은 앱·제목·부제·본문·받은 분이면 한 줄(`duplicate`).
- 인증번호·OTP 꼴은 저장하지 않는다(`skipped`).
- 원문은 30일 뒤 지운다.

## 답
```json
{ "received": 1, "stored": 1, "duplicate": 0, "skipped": 0, "failed": [] }
```
- JSON 아님·`items` 가 목록 아님·몸이 객체 아님 → 400. 알림 하나가 틀리면 200 + `failed`.

## 단축어 만들기(사용자)
1. OTTO 설정 › 연결 › 「iPhone 알림」에서 토큰을 만들고 복사(Bearer 붙은 값).
2. 단축어 › 자동화 › + › 알림 › 앱(예: 토스) › 즉시 실행.
3. 동작 「URL 내용 가져오기」: 주소 `https://otto-api.akadia.app/ingest/notify`, 방법 POST, 머리 `Authorization` = 복사한 값.
4. 요청 본문 JSON: `app` = 「토스」(글), `title`·`subtitle`·`body` = 단축어 입력의 제목·부제·본문(칸을 고를 수 없으면 `body` = 단축어 입력 전체).
5. 현대카드 등 다른 앱도 자동화를 하나씩.

## 가계부 읽기(N6~N8, 12-17)
- 코드: `apps/core/src/records/notify-ledger.ts`(규칙·같은 결제 찾기), `notify-ledger-service.ts`(넣기·겹침·취소·되돌리기·따라잡기), `notify-ledger-model.ts`(light 모델), 모듈 `modules/notify-ledger.ts`. 시험 `records/notify-ledger.test.ts`·`modules/notify-ledger.test.ts`(지어낸 값).
- 버스 「phone_notify.received」 → 바로 처리. core 를 켜면 30초 뒤 `result` 가 빈 옛 알림을 따라잡는다(푸시 없음, 두 번 돌려도 같음).
- 판정(앱 이름과 상관없이 내용으로): 아는 꼴(카드사 앱 승인·토스 결제/결제 취소·은행 출금/입금 두 꼴·승인 문자 [Web발신]·결제 안내 메일) → 광고·혜택 거르기 → 공통 꼴(금액 + 승인·결제·출금·입금·이체·송금·취소 + 날짜 시각·잔액·누적·일시불·끝자리·카드·계좌 같은 결제 알림 표시). 표시가 없으면(일반 대화) 버리고 모델에도 안 보낸다.
- 확신 → 가계부 줄(ext_id `notify:<해시>`, 결제 수단 = 알림의 카드·통장 이름, 범주 = 가맹점 → 기존 분류 낱말, 모르면 빈 칸) + 푸시 「가계부에 … 넣었어요」·「되돌리기」(`POST /api/notify-ledger/:id/undo`).
- 결과 칸 `result`: `ledger:created:<줄>` · `ledger:merged:<줄>:<채운 칸>`(손으로 적은 줄) · `ledger:overlap:<줄>`(다른 원천이 이미 넣음) · `ledger:hint:<줄>`(금액 없는 메일 → 비고) · `ledger:cancel:<줄>`·`ledger:cancel-none` · `candidate:<후보>` · `ignored:<까닭>` · `undone:…` · `failed`.
- 입금은 후보함(남이 보낸 돈인지 내 통장끼리 옮긴 것인지 모름). 출금 받는 곳이 카드 대금·적금·예금·증권이면 이체(합에서 빠짐), 사람·가게로 간 출금은 지출(H4-2 와 같음).
- 저녁 정리 한 줄 「오늘 알림으로 넣은 지출 N건(합)」.

## 알림 읽기 바탕(O-65 P0, 12-17)
- 코드: `apps/core/src/phone-notify/read-rules.ts`(규칙·방 가르기), `read-model.ts`(light 모델 묶음), `reads.ts`(저장·묶음·따라잡기·방 학습), 모듈 `modules/notify-reads.ts`. 시험 `phone-notify/read-rules.test.ts`·`reads.test.ts`·`modules/notify-reads.test.ts`(지어낸 값).
- 표(DB v48): `notify_rooms`(대화 상대 — 앱 + 방, 받은 수·후보 넣음/버림·끔·같은 이름 목소리 제안), `notify_reads`(알림 하나 = 한 줄 — 종류·보낸 이·나에게 묻나·기한·금액·한 줄 요약·by rule/model/pending). 원문이 지워지면 읽은 것도 함께.
- 차례: 가계부 읽기가 result 를 적으면(버스 `notify_ledger.handled`) 읽는다. 결제(`ledger:*`·`candidate:*`·`undone:*`·`ignored:mail-no-amount`)는 그 결과를 그대로 pay 로 — 다시 가르지 않는다.
- 종류: pay · request(나에게 온 부탁) · meeting(약속 말) · chat · notice · ad · security · expiry(구독·만료) · other.
- 방: 카카오톡 = 부제(단톡방) 또는 제목(1:1·알림톡), Gmail 의 Google Chat = 제목 「보낸 이 • 공간 • 방」·「보낸 이 • 채팅」, 메일 = 보낸 이(제목이 비면 앱 하나), 문자 = 보낸 번호·이름, 카드·은행 앱 = 앱 하나.
- 규칙이 먼저: 보안·광고·개인정보 안내·회사 알림·짧은 맞장구·방 놀이 줄은 규칙으로 끝(모델 안 감). 사람이 보낸 대화·메일만 두뇌가 있으면 같은 방 5분 묶음(20건까지)으로 light 모델 한 번. 기다리는 동안 by = pending(규칙 값 미리), 모델 실패·두뇌 없음·꺼진 방 → 규칙 값 그대로.
- 끝나면 버스 `notify_read.done` {id, kind, roomId, quiet}. 켤 때 45초 뒤 따라잡기(결과가 있고 읽은 것이 없는 알림 + pending). 두 번 돌려도 같다.
- 방 중요도: 끔 → muted, 넣은 후보 ≥ 버린 후보×2(하나 이상) → high, 버린 후보 3 이상이고 넣은 것의 두 배 넘음 → low, 200건 넘게 왔는데 넣은 것 0 → low, 그 밖 normal.

## 할 일 후보(O-65 B, 12-17)
- 코드 `apps/core/src/phone-notify/notify-candidates.ts`, 시험 `notify-candidates.test.ts`·`modules/notify-reads.test.ts`.
- 읽기가 끝나면(`notify_read.done`) 나에게 온 부탁(request + 나에게 묻나)과 행동이 필요한 만료 안내(신청·연장·등록·제출·갱신·해지·변경)를 후보함 kind todo 로. 글 「요약 (방 · 보낸 이)」, 기한이 읽히면 due.
- 같은 방·같은 보낸 이가 1시간 안에 또 부탁하면 새 후보 대신 앞 후보에 잇는다(notify_reads.candidate_id 가 같음).
- 넣지 않는 것: 꺼진 방, 중요도 low 인 단톡방, 기한이 지난 것, 따라잡기 중 받은 지 48시간 넘은 것.
- 넣거나 버리면 그 방이 배운다(P0 roomLevel).

## 놓친 것 요약(O-65 D, 12-17)
- 아침 브리핑·저녁 정리 재료에 `missed`(phone-notify/reads.ts `missed`·`openQuestions`, rhythm/briefing.ts `missedRules`·`missedPrompt`). 아침 = 어제 정리 시각 뒤, 저녁 = 오늘 브리핑 시각 뒤부터 지금까지.
- 세는 종류: 대화·부탁·약속·공지·만료(결제·광고·보안·기타와 꺼진 방은 뺀다). 방 차례: 중요도 high → 나에게 물은 방 → 1:1 → 많이 온 방. 앞 셋 방은 셋까지 펼치고 나머지는 마지막 한 줄, 8곳 넘으면 「외 n곳」.
- 답하지 않은 물음: 3일 안, 나에게 묻고(asks_me), 후보로 옮기지 않았고, 닫지 않은 것 5개까지. 답했는지는 모른다 — 오늘 띠 「확인」(`POST /api/phone-notify/reads/:id/close`)으로만 닫힌다. 같은 방에 새 알림이 와도 닫지 않는다.
- 조용한 때(셀 것도 물음도 없음)는 단락이 없다. 오늘 띠(`TodayStrip.missed`)는 방 줄은 브리핑 재료 그대로, 물음은 부를 때마다 새로.

## 화면(O-65 N9, 12-17)
- 설정 › 연결 › iPhone 알림(web me/links.tsx `PhoneNotifyPanel`): 최근 받은 알림 줄 끝에 처리 결과(「→ 가계부 줄 12」·「→ 후보함」·종류), 「처리 결과(30일)」 종류별 수, 「대화 상대」 방 목록(처음 8곳 + 모두 보기)과 방마다 끄기·켜기.
- 방 줄: 이름 · 앱 · 단톡 · 받은 수 · 중요도(자주 챙김·조용히·꺼짐) · 이름이 같은 들은 것의 사람(「같은 사람일 수도」 — 제안만, 합치지 않음).
- API(phone-notify/read-routes.ts): `GET /api/phone-notify/reads` {counts, rooms, recent}, `PATCH /api/phone-notify/rooms/:id` {muted}, `POST /api/phone-notify/reads/:id/close`.
- 끈 방: 후보·놓친 것 요약·다시 알림·모델에서 빠진다. 원문 보관·가계부는 그대로.
- 오늘 띠: 규칙 글의 놓친 알림 줄은 띠의 「놓친 알림」 묶음이 따로 그리므로 띠 body 에서 뺀다(같은 말 두 번 없음).

## 약속 후보(O-65 C, 12-17)
- 같은 `notify-candidates.ts`. 약속 말(meeting)이 나에게 왔거나 1:1 이면 후보함 kind **promise**(계획의 「kind meeting」 — 후보함에 따로 없어 이미 있는 promise 를 쓴다. 넣으면 날짜·시각 붙은 할 일).
- 날짜·시각이 읽히면 함께(규칙이 어림한 것은 tentative). 그때 일정(Google + 기록 캘린더, 앞 1시간~끝)과 겹치면 글 끝에 「· 같은 때 일정: 제목」.
- 같은 방에서 하루 안에 같은 날 약속 말이 또 오면 한 후보. 꺼진 방·지난 날·오래된 따라잡기는 B 와 같게 뺀다.

## 곧 끝나는 것(O-65 F, 12-17, DB v49)
- `phone-notify/expiries.ts` + `modules/notify-remind.ts`. 읽기 결과 expiry(체험 종료·정기 결제 갱신·서비스 종료·만기 안내)를 표 `notify_expiries` 에 한 줄씩 — 원문(30일)보다 오래 남는다(FK 없음).
- key = 방 + 끝나는 날(날짜 모름은 방 + 요약). 같은 안내는 한 줄. 날짜 없이 온 줄은 같은 방의 뒤 안내가 날짜를 알려 주면 채운다.
- 가계부 맞춤: 방 이름·요약의 보낸 곳 낱말(앱 이름 낱말은 뺌)과 가맹점이 비슷한 지출이 400일 안 서로 다른 두 달 이상이면 가맹점·마지막 금액을 붙인다.
- 사흘 전 알림: 리듬 한 차례(30초, OTTO_BACKGROUND=off 면 안 돎)마다 끝나는 날이 오늘~사흘 뒤인 열린 줄 하나에 한 번(알림 엔진 kind my_turn — 조용 시간엔 모음). 해지·연장은 하지 않는다.
- 화면: 설정 › iPhone 알림 「곧 끝나는 것」(처리함·빼기). API `GET /api/phone-notify/expiries`, `POST /api/phone-notify/expiries/:id/done|dismiss`.
- 되돌리기: `DROP TABLE notify_expiries; PRAGMA user_version = 48;`

## 다시 알림(O-65 E, 12-17)
- `phone-notify/remind.ts`(modules/notify-remind.ts 가 notify_read.done 을 듣는다). 대상: 자주 챙기는 방(high)의 나에게 한 말·1:1 말(부탁·약속·대화), 또는 오늘까지인 나에게 온 부탁.
- 빼는 것: 꺼진 방·조용히 방, 결제·광고·보안·공지·기타, 따라잡기·받은 지 30분 넘은 것, 이미 알린 것, 같은 방 30분 안, 하루(주인 시간대) 5건 넘음.
- 보내기: notify_reads.reminded_at 을 먼저 적고 푸시(알림 엔진 kind my_turn, ref `notify-remind:<id>`) + 붙어 있는 안경에 한 줄(G2Service.notice — 상황 줄 자리 {t:"situation"}, 플러그인 그대로).

## 다음
- 해외 결제 꼴·다른 앱 꼴은 실제 알림이 오면 아는 꼴에 더한다.

## 공유 — `POST /ingest/share`(O-60)
- 같은 토큰. 몸 `{ "text": "<단축어 입력>" }` 또는 `{ "url": "…", "text": "…", "title": "…" }`. url 이 없으면 text 에서 첫 http(s) 주소를 찾는다. 둘 다 비면 400.
- 답 201 `{ threadId, started }` — 새 대화 「공유 · 도메인」에 공유한 글이 사용자 말로 남고, OTTO 가 열어 본 답을 뒤에서 쓴다(답이 끝나면 푸시 → 그 대화).
- 단축어: 새 단축어 「OTTO 에 보내기」 › ⓘ › 공유 시트에 표시(이미지·미디어·파일·폴더·PDF·텍스트·서식 있는 텍스트·URL) › URL 콘텐츠 가져오기(주소 `https://otto-api.akadia.app/ingest/share`, POST, 헤더 Authorization, 본문 양식: 텍스트 칸 text·파일 칸 file = 둘 다 단축어 입력).
- 사진·파일: 양식(multipart, 파일 칸 이름·개수 자유)이나 파일 바이트 그대로. 몸 100MB(Cloudflare 무료·Pro 상한도 100MB), 사진 10장·PDF 4개·글 10개·영상/소리 3개까지. HEIC·큰 사진은 JPEG 로 줄이고 doc·docx·rtf·odt·xlsx·pptx·hwpx 는 글로 푼다(share/files.ts).
- 링크가 있으면 파일 칸에 딸려 온 같은 글·HTML 은 버린다. 못 읽는 것(hwp 등)만 오면 415, 섞여 오면 201 의 `skipped` 와 OTTO 답에서 알린다.
- 폴더는 zip 으로 온다고 보고(가설) 안의 파일 40개까지 하나씩 읽는다(share/zip.ts — 디스크에 풀지 않음).
- 영상·소리: 바로 201, 뒤에서 Soniox 받아쓰기 + 영상 장면 8장(share/media.ts). 일은 `data/share-media/<대화>/` 에 두어 다시 켜도 이어서 하고, 끝나면 원본을 지운다.
- 파일은 대화 첨부와 같은 폴더에 두고 대화를 지우면 함께 지운다.

## 영상 → 글 — `POST /ingest/video`(O-61)
- 같은 토큰, 같은 몸(`{ "text": "<단축어 입력>" }` 또는 같은 칸의 양식). 글에서 첫 링크를 찾아 영상 → 글 차례에 넣는다. 답 202 `{ ok, title }` · 링크 없음 400 · 이미 글 있음/만드는 중 409 `{ error: has_post | busy }`.

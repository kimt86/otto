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

## 다음(N6~)
- 버스 「phone_notify.received」를 들어 앱별 규칙으로 금액·가맹점을 읽어 가계부에 넣는다(결과는 `result` 칸).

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

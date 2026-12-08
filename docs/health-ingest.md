# 운동 자동 가져오기 입구 — `POST /ingest/health`

> U23(docs/migration.md §7), O-16. Apple 건강(iOS 단축어)과 Garmin 이 보낸 운동을 OTTO 기록 「운동」(rec_workout)에 넣는다.
> 코드: `apps/core/src/records/health.ts`(형식·종류 읽기·토큰), `apps/core/src/api/workout.ts`(경로), 시험 `records/workout.test.ts`·`modules/workout.test.ts`.

## 길

- machine 리스너(운영 127.0.0.1:8801 → otto-api 공개 주소, Cloudflare Access 없음)의 `POST /ingest/health` 한 곳.
- Apple 건강: iOS 단축어 자동화(예: 운동이 끝나면, 또는 매일 밤)가 「건강 샘플 찾기 → 운동」 결과를 아래 JSON 으로 만들어 「URL 내용 가져오기」로 보낸다.
- Garmin: 기본은 Garmin Connect → Apple 건강 동기화를 켜 두고 위 단축어 한 길로 받는다(docs/open-items.md 「Apple 건강·Garmin 가져오기 길」). Garmin 이 직접 보낼 때(나중에 Garmin API 를 붙일 때)는 `source: "garmin"` 으로 같은 꼴을 보낸다.

## 토큰

- `Authorization: Bearer <토큰>` 하나. 없거나 틀리면 401(까닭은 같게 — 토큰이 있는지 알려 주지 않음). 토큰을 만든 적이 없으면 늘 401.
- 만들기: 앱(web 리스너, Access 뒤)에서 `POST /api/health/ingest/token` → 답의 `token` 을 단축어에 붙여 넣는다. 값은 이 답에서 한 번만 보이고, kv `health.ingest.token_sha256` 에는 sha256 해시만 남는다. 다시 만들면 옛 토큰은 바로 못 쓴다.
- 닫기: `DELETE /api/health/ingest/token`. 상태: `GET /api/health/ingest` → `{configured}`.
- 감사 로그: `health.token.issued`·`health.token.revoked`(값 없음), 받을 때마다 `health.ingest`(받은 수·만든 수·고친 수·맞춘 수·실패 수만).

## 몸(JSON 한 가지)

```json
{
  "source": "health",
  "workouts": [
    {
      "id": "A1B2C3D4-0000-0000-0000-000000000000",
      "type": "Outdoor Run",
      "start": "2026-12-08T07:00:00+09:00",
      "end": "2026-12-08T07:32:00+09:00",
      "durationS": 1920,
      "distanceKm": 5.0,
      "energyKcal": 350,
      "avgHr": 152,
      "cadence": 172
    }
  ]
}
```

| 칸 | 꼭 | 뜻 |
|---|---|---|
| `source` | | `health`(기본) 또는 `garmin` |
| `workouts` | ✓ | 운동 목록, 한 번에 500개까지. 몸 전체는 1MB 까지(넘으면 413) |
| `id` | ✓ | 보낸 쪽의 운동 id(Apple 건강 UUID, Garmin activityId). OTTO ext_id = `<source>:<id>` |
| `start` | ✓ | 시작 시각 ISO 8601(시간대 포함). 기록 날짜·시작 시각은 한국 시각으로 바꿔 넣는다 |
| `end` | | 끝 시각. `durationS` 가 없으면 end − start 로 시간을 채운다 |
| `type` | | 운동 이름(Apple HKWorkoutActivityType 이름·단축어 글, Garmin activityType). 종류를 여기서 읽는다 |
| `kind` | | `run`·`weight`·`body`·`other` — 주면 `type` 보다 먼저 |
| `title` | | 제목. 없으면 `type` 글 그대로 |
| `durationS` | | 시간(초) |
| `distanceM` / `distanceKm` | | 거리(둘 중 하나, m 가 먼저) |
| `energyKcal`·`avgHr`·`cadence` | | 칼로리·평균 심박·케이던스 |
| `weightKg`·`fatPct`·`fatKg`·`muscleKg` | | 몸(체성분) 측정을 보낼 때(`kind: "body"`) |
| `note` | | 메모 |

- 숫자 칸은 숫자 글자(`"5.02"`)도 받는다. 모르는 칸이 있으면 그 운동만 실패로 돌린다(단축어 실수를 조용히 버리지 않게).
- 종류 읽기: 이름에 run·러닝·달리기 → 러닝(`indoor`·`treadmill` 이면 장소 실내, `outdoor`·`trail`·`track` 이면 실외), strength·weight·웨이트·근력 → 웨이트, 그 밖은 「운동 한 번」(other). 주 운동 횟수는 러닝·웨이트·운동 한 번을 센다(몸은 뺌).

## 답

```json
{ "source": "health", "received": 3, "created": 1, "updated": 1, "merged": 1, "failed": [{ "id": "b", "problems": ["start 는 ISO 시각(…)"] }] }
```

- 같은 `source`+`id` 가 이미 있으면 보낸 칸만 고친다(한 줄 그대로 — 단축어가 같은 운동을 몇 번 보내도 된다).
- 몸 꼴이 틀리면(JSON 아님·`workouts` 가 목록 아님·모르는 맨 위 칸·모르는 source) 400, 운동 하나하나가 틀리면 200 + `failed`.
- 손·말로 적은 같은 운동과 맞추기(H1-1): 처음 보는 `source`+`id` 이면 새 줄을 만들기 전에 같은 날·같은 종류이고 ext_id 가 비어 있는(손·말로 적은) 줄을 찾는다. 러닝·운동 한 번은 거리가 둘 다 있으면 10% 안, 시간이 둘 다 있으면 20% 안(한쪽이 비면 그 조건은 통과), 웨이트는 그날 그런 웨이트 줄이 정확히 하나일 때, 몸(`body`)은 맞추지 않는다. 후보가 둘 이상이면 시작 시각이 가장 가까운 것, 못 고르면 새 줄. 맞으면 그 줄에 ext_id 를 붙이고 비어 있던 칸(시작 시각·장소·칼로리·심박 …)만 채운다 — 사용자가 적은 거리·시간은 덮지 않고 출처도 「직접」으로 남는다. 그렇게 합친 줄은 같은 운동을 다시 받아도 빈 칸만 채운다(`updated`). 답의 `merged` 가 맞춘 수다(감사 로그 `health.ingest` 에도 수만). 반대로 워치 줄이 먼저 있고 「5km 뛰었어」 한 줄이 오면 같은 규칙으로 그 워치 줄에 맞추고(알림 「…은 이미 있는 운동 기록에 맞췄어요」), 그 한 줄을 되돌려도 워치 줄은 남는다(한 줄이 채운 빈 칸·세트만 비움). 코드 `records/workout.ts` `findWorkoutTwin`, 시험 `records/workout-twin.test.ts`.
- Apple 건강과 Garmin 이 같은 운동을 둘 다 보내면 두 줄이 된다(출처가 달라 ext_id 가 다름). 기본 길(Garmin → Apple 건강 → 단축어)은 한 길이라 겹치지 않는다.

## 단축어 만들기(사용자가 할 일)

1. OTTO 앱 설정 → 연결 → 「운동 자동 가져오기」 칸에서 토큰을 만든다(값은 한 번만 보임·복사. 다시 만들면 옛 토큰이 끊겨 한 번 더 묻는다. 닫기도 같은 칸). 화면 없이는 `POST /api/health/ingest/token` 을 curl 로도 부를 수 있다.
2. 단축어: 「건강 샘플 찾기(운동, 시작 날짜가 지난 1일)」 → 「반복」 안에서 사전(id·type·start·end·durationS·distanceKm·energyKcal)을 만들어 목록에 더함 → 「URL 내용 가져오기」 POST, 머리 `Authorization: Bearer <토큰>`, 몸 JSON `{source, workouts}`.
3. 자동화: 매일 밤(예: 23:00) 또는 「운동 끝」에 실행. 같은 운동을 다시 보내도 한 줄이라 기간을 넉넉히(2일) 잡아도 된다.

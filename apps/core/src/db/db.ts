// i18n-ignore-file — SQL 스키마 주석·마이그레이션 오류뿐 — 화면 글 없음
// SQLite (node:sqlite) 열기 + 스키마 마이그레이션. 버전은 PRAGMA user_version 으로 관리한다.
import { DatabaseSync } from "node:sqlite";

export const MIGRATIONS: string[] = [
  // v1 — M1: 대화, 이벤트, 감사 로그
  `
  CREATE TABLE threads (
    id                  TEXT PRIMARY KEY,
    title               TEXT NOT NULL DEFAULT '',
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    sdk_session_id      TEXT NOT NULL,
    sdk_session_started INTEGER NOT NULL DEFAULT 0,
    archived            INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE messages (
    id         TEXT PRIMARY KEY,
    thread_id  TEXT NOT NULL REFERENCES threads(id),
    role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content    TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'complete' CHECK (status IN ('complete', 'error', 'interrupted')),
    model      TEXT,
    meta       TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX messages_thread ON messages(thread_id, created_at);
  CREATE TABLE events (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    ts   TEXT NOT NULL,
    type TEXT NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE audit_log (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    ts     TEXT NOT NULL,
    actor  TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    detail TEXT NOT NULL
  );
  `,
  // v2 — M2: 승인 요청 (ARCHITECTURE §4.2). 결정(status)과 실행(exec_status)을 따로 둔다:
  // 결정은 pending → approved/denied/expired 또는 처음부터 auto_approved,
  // 실행은 NULL → running → succeeded/failed. 조건부 UPDATE 로만 바꿔서 두 번 실행되지 않게 한다.
  `
  CREATE TABLE approvals (
    id          TEXT PRIMARY KEY,
    source      TEXT NOT NULL CHECK (source IN ('agent', 'cc', 'ingest')),
    thread_id   TEXT REFERENCES threads(id),
    action      TEXT NOT NULL,
    summary     TEXT NOT NULL,
    detail      TEXT NOT NULL,
    payload     TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'expired', 'auto_approved')),
    decided_by  TEXT CHECK (decided_by IN ('me', 'policy', 'timeout')),
    created_at  TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    decided_at  TEXT,
    exec_status TEXT CHECK (exec_status IN ('running', 'succeeded', 'failed')),
    exec_result TEXT,
    executed_at TEXT,
    notified    INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX approvals_status ON approvals(status, created_at);
  CREATE INDEX approvals_thread ON approvals(thread_id, created_at);
  `,
  // v3 — M3: Claude Code 세션 관리.
  // approvals 에 withdrawn(요청한 쪽이 사라짐: 터미널에서 먼저 결정·relay 끊김) 상태와 결정 주체 terminal/core 를 더한다.
  // SQLite 는 CHECK 를 바꿀 수 없어서 테이블을 다시 만든다.
  `
  CREATE TABLE approvals_v3 (
    id          TEXT PRIMARY KEY,
    source      TEXT NOT NULL CHECK (source IN ('agent', 'cc', 'ingest')),
    thread_id   TEXT REFERENCES threads(id),
    action      TEXT NOT NULL,
    summary     TEXT NOT NULL,
    detail      TEXT NOT NULL,
    payload     TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'expired', 'auto_approved', 'withdrawn')),
    decided_by  TEXT CHECK (decided_by IN ('me', 'policy', 'timeout', 'terminal', 'core')),
    created_at  TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    decided_at  TEXT,
    exec_status TEXT CHECK (exec_status IN ('running', 'succeeded', 'failed')),
    exec_result TEXT,
    executed_at TEXT,
    notified    INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO approvals_v3 SELECT * FROM approvals;
  DROP TABLE approvals;
  ALTER TABLE approvals_v3 RENAME TO approvals;
  CREATE INDEX approvals_status ON approvals(status, created_at);
  CREATE INDEX approvals_thread ON approvals(thread_id, created_at);

  -- relay 호스트. 토큰은 SHA-256 해시만. epoch·last_seq 로 재전송 이벤트의 중복을 버린다.
  CREATE TABLE relay_hosts (
    name              TEXT PRIMARY KEY,
    token_hash        TEXT NOT NULL,
    created_at        TEXT NOT NULL,
    revoked_at        TEXT,
    epoch             TEXT,
    last_seq          INTEGER NOT NULL DEFAULT 0,
    last_connected_at TEXT,
    last_seen_at      TEXT,
    version           TEXT
  );

  -- Claude Code 세션 (호스트, 세션 ID). 본문은 JSON(connector-claude-code 의 CcSession).
  CREATE TABLE cc_sessions (
    host       TEXT NOT NULL,
    session_id TEXT NOT NULL,
    pane       TEXT,
    state      TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    data       TEXT NOT NULL,
    PRIMARY KEY (host, session_id)
  );
  CREATE INDEX cc_sessions_updated ON cc_sessions(updated_at);
  CREATE INDEX cc_sessions_pane ON cc_sessions(host, pane);

  -- 웹 푸시 구독(기기별)
  CREATE TABLE push_subscriptions (
    endpoint   TEXT PRIMARY KEY,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    label      TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_ok_at TEXT,
    failures   INTEGER NOT NULL DEFAULT 0
  );

  -- 작은 설정 값(알림 선택 등)
  CREATE TABLE kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v4 — 상시 청취 ③: 대화(새 문장 없이 120초 지나면 닫힘)와 그 안의 확정 문장. 시각은 모두 녹음 시각(실제 시각).
  // status: open → closed. ④ 폐기 판단·⑤ 정리는 closed 를 집어 간다(그때 값이 늘어난다).
  `
  CREATE TABLE listen_conversations (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id  TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at   TEXT NOT NULL,
    status     TEXT NOT NULL,
    closed_at  TEXT,
    segments   INTEGER NOT NULL DEFAULT 0,
    chars      INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX listen_conversations_started ON listen_conversations(started_at);
  CREATE INDEX listen_conversations_status ON listen_conversations(status, device_id);

  CREATE TABLE listen_segments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES listen_conversations(id),
    start_at        TEXT NOT NULL,
    end_at          TEXT NOT NULL,
    text            TEXT NOT NULL,
    speaker         TEXT,
    stream          INTEGER,
    lang            TEXT
  );
  CREATE INDEX listen_segments_conv ON listen_segments(conversation_id, start_at);
  `,
  // v5 — 상시 청취 ④: 버릴지 판단(지우지 않고 표시만). decided_by: rule | llm | fail_open(모델 실패 → 남김).
  // label: 사용자가 직접 고른 keep/discard — 모델 판단과 비교해 "남길 걸 버린 수"를 0 으로 맞춘다.
  `
  ALTER TABLE listen_conversations ADD COLUMN decision TEXT;
  ALTER TABLE listen_conversations ADD COLUMN decided_by TEXT;
  ALTER TABLE listen_conversations ADD COLUMN decision_rule TEXT;
  ALTER TABLE listen_conversations ADD COLUMN decision_reason TEXT;
  ALTER TABLE listen_conversations ADD COLUMN decided_at TEXT;
  ALTER TABLE listen_conversations ADD COLUMN label TEXT;
  ALTER TABLE listen_conversations ADD COLUMN labeled_at TEXT;
  `,
  // v6 — 모모 대화 하나(docs/MEMORY-DESIGN.md §3): 화면엔 대화 하나, 뒤에서는 Claude 세션을 교대한다.
  // 교대마다 새 세션의 씨앗(작업 기억 + 최근 원문)을 고정해 둔다 — 이어 쓸 때 같은 씨앗을 써서 캐시가 살고 내용이 겹치지 않게.
  `
  CREATE TABLE momo_shifts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id      TEXT NOT NULL REFERENCES threads(id),
    sdk_session_id TEXT NOT NULL,
    started_at     TEXT NOT NULL,
    ended_at       TEXT,
    start_reason   TEXT NOT NULL,
    end_reason     TEXT,
    seed           TEXT NOT NULL,
    seed_chars     INTEGER NOT NULL,
    prompt_hash    TEXT NOT NULL,
    last_tokens    INTEGER,
    through_at     TEXT
  );
  CREATE INDEX momo_shifts_thread ON momo_shifts(thread_id, id);
  `,
  // v7 — 기억 L3 사실 기록(docs/MEMORY-DESIGN.md §4): 낱개 사실. 지우지 않고 닫는다(valid_to + superseded_by), 사용자가 잊으라면 그때만 지운다.
  // keywords: 저장할 때 뽑아 둔 찾기 낱말(조사 뗀 말·사람 이름) — 한국어 두 글자 낱말도 찾게(§6).
  `
  CREATE TABLE memory_facts (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    kind          TEXT NOT NULL,
    subject       TEXT NOT NULL DEFAULT '',
    text          TEXT NOT NULL,
    keywords      TEXT NOT NULL DEFAULT '',
    said_by       TEXT NOT NULL DEFAULT 'taekwang',
    source_type   TEXT,
    source_id     TEXT,
    created_by    TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    valid_from    TEXT NOT NULL,
    valid_to      TEXT,
    superseded_by INTEGER REFERENCES memory_facts(id)
  );
  CREATE INDEX memory_facts_open ON memory_facts(valid_to, kind);
  `,
  // v8 — 기억 L2 하루 요약(docs/MEMORY-DESIGN.md §5): 날짜(KST)마다 하나, 쉴 때 정리가 "지난 요약 + 그날 새 대화"로 다시 쓴다.
  `
  CREATE TABLE memory_digests (
    day        TEXT PRIMARY KEY,
    text       TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    through_at TEXT
  );
  `,
  // v9 — 팀장 체계(docs/ORG-PLAN.md §6): 팀장(프로젝트마다 하나), 작업(완료 기준·팀장 세션·멈춤 셈), 작업의 팀원 세션(worktree), 작업 기록.
  // 한도·멈춤 조건은 kv org.limits(설정 화면에서 바꾼다).
  `
  CREATE TABLE org_leads (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    host       TEXT NOT NULL,
    repo       TEXT NOT NULL,
    base       TEXT NOT NULL DEFAULT 'main',
    brief      TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'active',
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE org_tasks (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id        TEXT NOT NULL REFERENCES org_leads(id),
    title          TEXT NOT NULL,
    goal           TEXT NOT NULL,
    criteria       TEXT NOT NULL,
    notes          TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL,
    status_reason  TEXT,
    sdk_session_id TEXT NOT NULL,
    sdk_started    INTEGER NOT NULL DEFAULT 0,
    wakes          INTEGER NOT NULL DEFAULT 0,
    instructions   INTEGER NOT NULL DEFAULT 0,
    fail_streak    INTEGER NOT NULL DEFAULT 0,
    approval_id    TEXT,
    summary        TEXT,
    created_at     TEXT NOT NULL,
    started_at     TEXT,
    updated_at     TEXT NOT NULL,
    finished_at    TEXT
  );
  CREATE INDEX org_tasks_lead ON org_tasks(lead_id, status);
  CREATE TABLE org_task_sessions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id       INTEGER NOT NULL REFERENCES org_tasks(id),
    host          TEXT NOT NULL,
    name          TEXT NOT NULL,
    branch        TEXT NOT NULL,
    pane          TEXT NOT NULL,
    session_id    TEXT,
    workspace     TEXT,
    worktree_path TEXT,
    started_at    TEXT NOT NULL,
    closed_at     TEXT
  );
  CREATE INDEX org_task_sessions_task ON org_task_sessions(task_id);
  CREATE TABLE org_log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES org_tasks(id),
    lead_id TEXT,
    at      TEXT NOT NULL,
    actor   TEXT NOT NULL,
    kind    TEXT NOT NULL,
    text    TEXT NOT NULL
  );
  CREATE INDEX org_log_task ON org_log(task_id, id);
  `,
  // v10 — 실시간 비서 1단계 "판단만 기록"(docs/realtime-assistant-design.md §4.3): 자막에서 들은 약속·기한·할 일.
  // 저장은 종류·제목·날짜·확신도·인용 1문장·대화 번호·상태만 — 앞뒤 문맥은 담지 않는다(대화 번호로 원래 대화를 본다).
  // label: 사용자가 고른 맞음/틀림. accepted_at: "담기"(2단계) — 담지 않은 것은 7일 뒤 지운다.
  `
  CREATE TABLE listen_suggestions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id       TEXT NOT NULL,
    conversation_id INTEGER NOT NULL,
    segment_id      INTEGER NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('task', 'event')),
    title           TEXT NOT NULL,
    due             TEXT,
    due_time        TEXT,
    confidence      REAL NOT NULL,
    quote           TEXT NOT NULL,
    rule            TEXT NOT NULL,
    said_at         TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    lag_ms          INTEGER NOT NULL,
    label           TEXT CHECK (label IN ('right', 'wrong')),
    labeled_at      TEXT,
    accepted_at     TEXT
  );
  CREATE INDEX listen_suggestions_created ON listen_suggestions(created_at);
  `,
  // v11 — 실시간 비서 2단계 "힌트 기록"(docs/hint-tuning.md): 같은 표를 넓힌다. 안경에 바로 띄우고, 나중에 잘했다/보통/못했다로 점수.
  // scene: 장면 종류(commitment = 약속·기한 — 뒤에 대화 끝 정리·일정 전 귀띔 등이 같은 표에). kind 는 장면 안의 종류라 CHECK 를 뺐고,
  // 대화가 없는 장면(일정 귀띔)을 위해 대화·문장 번호·확신도·지연은 비어도 된다.
  // shown: 안경 표시 결과(glasses 띄움 / off 설정에서 끔·1단계 기록 / offline 안경 연결 없음 / late 늦어서 안 띄움), accepted_at: 안경에서 눌러 담음.
  // 맞음/틀림(label)은 점수로 옮긴다: 맞음 → 잘했다, 틀림 → 못했다.
  `
  CREATE TABLE listen_suggestions_v11 (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    scene           TEXT NOT NULL DEFAULT 'commitment',
    device_id       TEXT NOT NULL,
    conversation_id INTEGER,
    segment_id      INTEGER,
    kind            TEXT NOT NULL,
    title           TEXT NOT NULL,
    due             TEXT,
    due_time        TEXT,
    confidence      REAL,
    quote           TEXT NOT NULL DEFAULT '',
    rule            TEXT NOT NULL DEFAULT '',
    said_at         TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    lag_ms          INTEGER,
    shown           TEXT CHECK (shown IN ('glasses', 'off', 'offline', 'late')),
    shown_at        TEXT,
    accepted_at     TEXT,
    score           TEXT CHECK (score IN ('good', 'ok', 'bad')),
    scored_at       TEXT
  );
  INSERT INTO listen_suggestions_v11
    (id, scene, device_id, conversation_id, segment_id, kind, title, due, due_time, confidence, quote, rule, said_at, created_at, lag_ms, shown, accepted_at, score, scored_at)
    SELECT id, 'commitment', device_id, conversation_id, segment_id, kind, title, due, due_time, confidence, quote, rule, said_at, created_at, lag_ms, 'off', accepted_at,
      CASE label WHEN 'right' THEN 'good' WHEN 'wrong' THEN 'bad' END, labeled_at
    FROM listen_suggestions;
  DROP TABLE listen_suggestions;
  ALTER TABLE listen_suggestions_v11 RENAME TO listen_suggestions;
  CREATE INDEX listen_suggestions_created ON listen_suggestions(created_at);
  CREATE INDEX listen_suggestions_score ON listen_suggestions(score, created_at);
  `,
  // v12 — 한눈에 "최근 회의·대화"(docs/glance.md §5): G2 대화 묶음(10분 안에 이어진 대화들)의 한두 줄 요약 캐시.
  // 묶음 첫 대화 번호가 키 — 같은 묶음은 모델을 다시 부르지 않는다. 인용은 담지 않고 요약 120자·시각·대화 번호만.
  // 자막 보관 기한(기본 30일)이 지나면 지운다(glance.ts).
  `
  CREATE TABLE listen_talk_summaries (
    first_conversation_id INTEGER PRIMARY KEY,
    last_conversation_id  INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    ended_at   TEXT NOT NULL,
    summary    TEXT,
    model      TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX listen_talk_summaries_ended ON listen_talk_summaries(ended_at);
  `,
  // v13 — 대화 정리(docs/insights.md §7): 같은 요약 캐시에 항목(핵심·결정·할 일·질문과 답) JSON 을 더한다. 한 번 묻기에 요약과 함께 받는다.
  // 항목은 AI 가 쓴 짧은 글 + 근거 문장 번호(listen_segments.id)뿐 — 원문 인용은 담지 않는다. NULL = 아직(v12 때 요약만)·실패.
  `
  ALTER TABLE listen_talk_summaries ADD COLUMN insights TEXT;
  ALTER TABLE listen_talk_summaries ADD COLUMN insights_attempts INTEGER NOT NULL DEFAULT 0;
  `,
  // v14 — Claude Code 세션 목록에서 지우기(2026-10-21 S2a 계약 5): 끝난 세션을 목록에서만 숨긴다(행·기록 파일은 그대로).
  // 세션이 다시 살아나면(resume 등으로 끝나지 않은 상태가 저장되면) 숨김을 푼다(repo.putCcSession).
  // 되돌리기: ALTER TABLE cc_sessions DROP COLUMN hidden_at; PRAGMA user_version = 13; (옛 core 는 이 칸을 모른 채 그대로 돈다 — 숨긴 세션이 다시 보일 뿐)
  `
  ALTER TABLE cc_sessions ADD COLUMN hidden_at TEXT;
  `,
  // v15 — 소리 상황 1단계(2026-10-27, g2/sound.ts): 글라스 소리를 1분마다 분류한 요약. 글·소리는 담지 않는다(라벨 수만). 30일 뒤 지운다.
  // 같은 분 줄이 둘일 수 있다(분류 도구가 다시 뜸) — 읽을 때 합친다. groups·top 은 JSON.
  // 되돌리기: DROP TABLE listen_sounds; PRAGMA user_version = 14; (옛 core 는 이 표를 모른 채 그대로 돈다)
  `
  CREATE TABLE listen_sounds (
    id         INTEGER PRIMARY KEY,
    device_id  TEXT NOT NULL,
    minute_at  TEXT NOT NULL,
    windows    INTEGER NOT NULL,
    main       TEXT NOT NULL,
    groups     TEXT NOT NULL,
    top        TEXT NOT NULL
  );
  CREATE INDEX listen_sounds_minute ON listen_sounds(minute_at);
  `,
  // v16 — 소리 상황 2단계 앞부분(2026-10-27, g2/places.ts): 폰 위치 점(플러그인 location 권한, 0.2.4~). 30일 뒤 지운다. 밖으로 보내지 않는다.
  // 되돌리기: DROP TABLE listen_locations; DROP TABLE listen_place_names; PRAGMA user_version = 15; (옛 core 는 이 표를 모른 채 그대로 돈다 — 점 메시지는 버림)
  `
  CREATE TABLE listen_locations (
    id         INTEGER PRIMARY KEY,
    device_id  TEXT NOT NULL,
    at         TEXT NOT NULL,
    lat        REAL NOT NULL,
    lon        REAL NOT NULL,
    acc        REAL,
    speed      REAL
  );
  CREATE INDEX listen_locations_at ON listen_locations(at);
  -- 머문 곳 이름 캐시(Kakao, g2/kakao.ts): 약 50m 칸(places.ts placeKey)마다 하나. 30일 뒤 다시 묻는다(지움).
  CREATE TABLE listen_place_names (
    key        TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );
  `,
  // v17 — 음악 찾기(2026-10-29, g2/song.ts): 음악이 이어질 때 12초를 AudD 에 보내 두 번 연달아 같은 곡이면 남긴다. 30일 뒤 지운다(소리 기록과 같이).
  // 되돌리기: DROP TABLE listen_songs; PRAGMA user_version = 16; (옛 core 는 이 표를 모른 채 그대로 돈다)
  `
  CREATE TABLE listen_songs (
    id         INTEGER PRIMARY KEY,
    device_id  TEXT NOT NULL,
    at         TEXT NOT NULL,
    artist     TEXT NOT NULL,
    title      TEXT NOT NULL,
    album      TEXT,
    link       TEXT
  );
  CREATE INDEX listen_songs_at ON listen_songs(at);
  `,
  // v18 — Claude Code 토큰 사용량(2026-10-31, cc/tokens.ts): 세션 기록의 응답 한 개 = 한 줄. relay 가 보내고(호스트), 모모 에이전트는 core 가 직접 읽는다(호스트 「모모」).
  // 같은 응답은 (host, msg_id) 로 한 번만(스트리밍 여러 줄·다시 보내기). 90일 지나면 지운다.
  // 되돌리기: DROP TABLE cc_tokens; PRAGMA user_version = 17; (옛 core 는 이 표를 모른 채 그대로 돈다)
  `
  CREATE TABLE cc_tokens (
    host        TEXT NOT NULL,
    msg_id      TEXT NOT NULL,
    session_id  TEXT NOT NULL,
    project     TEXT NOT NULL,
    model       TEXT NOT NULL,
    at          TEXT NOT NULL,
    input       INTEGER NOT NULL,
    cache_write INTEGER NOT NULL,
    cache_read  INTEGER NOT NULL,
    output      INTEGER NOT NULL,
    sub         INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (host, msg_id)
  );
  CREATE INDEX cc_tokens_at ON cc_tokens(at);
  `,
  // v19 — Claude Code 화면 다시(2026-11-01, research/2026-11-01-cc-화면-다시/계획.md G4·G6·G8):
  //  - cc_sessions.task_line·task_line_at: 「지금 한 줄」(지시마다 haiku 로 「~하는 중」, 못 만들면 지시 앞 40자). 세션 JSON(data) 밖 칸이라
  //    hook·herdr 로 세션을 다시 쓸 때 덮이지 않는다(repo.putCcSession 은 이 칸을 건드리지 않음).
  //  - cc_timeline: 「지금까지의 흐름」 — Stop 마다 그 차례(지시~답)를 한 줄 {title, detail}. 세션당 최근 30개만 남긴다(넣을 때 지움).
  //  - cc_status_summaries: 상태 문서(CURRENT.md 등)에 「## 요약」 칸이 없을 때 haiku 가 쓴 3줄. (호스트, 문서 경로)마다 하나, 문서 mtime 이 바뀌면 새로.
  // 되돌리기: DROP TABLE cc_timeline; DROP TABLE cc_status_summaries; ALTER TABLE cc_sessions DROP COLUMN task_line; ALTER TABLE cc_sessions DROP COLUMN task_line_at;
  //          PRAGMA user_version = 18; (옛 core 는 새 칸·표를 모른 채 그대로 돈다)
  `
  ALTER TABLE cc_sessions ADD COLUMN task_line TEXT;
  ALTER TABLE cc_sessions ADD COLUMN task_line_at TEXT;
  CREATE TABLE cc_timeline (
    id         INTEGER PRIMARY KEY,
    host       TEXT NOT NULL,
    session_id TEXT NOT NULL,
    at         TEXT NOT NULL,
    title      TEXT NOT NULL,
    detail     TEXT
  );
  CREATE INDEX cc_timeline_session ON cc_timeline(host, session_id, id);
  CREATE TABLE cc_status_summaries (
    host       TEXT NOT NULL,
    path       TEXT NOT NULL,
    mtime      TEXT NOT NULL,
    lines      TEXT NOT NULL,
    at         TEXT NOT NULL,
    PRIMARY KEY (host, path)
  );
  `,
  // v20 — 세션 메모장(2026-11-02, research/2026-11-02-세션-메모/지시문-구현.md): 세션마다 「다음에 할 일·아이디어」 메모. 세션이 끝나도 남는다.
  // 메모는 세션 것(host + session_id)이고, 쓸 때의 작업 폴더(cwd)·워크스페이스 이름도 같이 둔다(같은 폴더 다른 세션에서 보이고 옮기기).
  // done_at: 「했음」(끝냄), sent_at: 마지막으로 세션에 보낸 때. 글은 2000자까지(API 가 막음). 1인용 — 사용자 칸 없음.
  // 되돌리기: DROP TABLE cc_notes; PRAGMA user_version = 19; (옛 core 는 이 표를 모른 채 그대로 돈다 — 메모만 안 보임)
  `
  CREATE TABLE cc_notes (
    id         INTEGER PRIMARY KEY,
    host       TEXT NOT NULL,
    session_id TEXT NOT NULL,
    cwd        TEXT,
    workspace  TEXT,
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    done_at    TEXT,
    sent_at    TEXT
  );
  CREATE INDEX cc_notes_session ON cc_notes(host, session_id);
  CREATE INDEX cc_notes_cwd ON cc_notes(host, cwd);
  `,
  // v21 — opencode 로 이어 하기(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md): Claude Code 세션마다 opencode 모드(enabled)와
  // 첫 명령 때 만든 opencode 세션(oc_session_id)·모델·옮긴 칸 수·글자 수. 끄면 enabled 0(행과 oc 세션은 남김 — 다시 켜면 이어 씀).
  // 되돌리기: DROP TABLE cc_opencode; PRAGMA user_version = 20; (옛 core 는 이 표를 모른 채 그대로 돈다 — opencode 모드만 안 보임)
  // 2026-12-10 opencode 기능 삭제(사용자): 코드는 이 표를 더 읽지도 쓰지도 않는다. 운영 데이터가 있어 표는 지우지 않고 마이그레이션도 그대로 둔다(NOTES.md).
  `
  CREATE TABLE cc_opencode (
    host           TEXT NOT NULL,
    session_id     TEXT NOT NULL,
    oc_session_id  TEXT,
    model          TEXT NOT NULL,
    enabled        INTEGER NOT NULL,
    handoff_turns  INTEGER,
    handoff_chars  INTEGER,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    PRIMARY KEY (host, session_id)
  );
  `,
  // v22 — 구독 사용률 표본(2026-11-18, cc/sub-usage.ts): 계정마다 7일 사용률이 바뀔 때 한 줄(같은 값이면 seen_at 만 올림). cur = 그때 지금 계정이었나.
  // 되돌리기: DROP TABLE cc_limit_samples; PRAGMA user_version = 21; (옛 core 는 이 표를 모른 채 그대로 돈다)
  `
  CREATE TABLE cc_limit_samples (
    account    TEXT NOT NULL,
    at         TEXT NOT NULL,
    percent    REAL NOT NULL,
    resets_at  TEXT NOT NULL,
    seen_at    TEXT NOT NULL,
    cur        INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (account, at)
  );
  `,
  // v23 — 세션 상황(2026-12-01, cc/assist.ts SITUATION_SYSTEM): 답을 마칠 때마다 haiku 가 쓴 네 줄 {asked, did, wait, next, from, at, doneAt} JSON.
  // task_line 처럼 세션 JSON(data) 밖 칸 — relay 가 세션을 다시 올려도 지워지지 않는다.
  // 되돌리기: ALTER TABLE cc_sessions DROP COLUMN situation; PRAGMA user_version = 22; (옛 core 는 이 칸을 모른 채 그대로 돈다)
  `
  ALTER TABLE cc_sessions ADD COLUMN situation TEXT;
  `,
  // v24 — 맡긴 일 공간 첫 판(2026-12-03, tasks/service.ts): Aside 대화(aside_chats — Aside 세션 하나)·그 말(aside_messages)·
  // 저장한 대본(aside_scripts — `aside repl --file` 로 도는 JavaScript)·대본 실행 기록(aside_script_runs).
  // 대화 status: running(하는 중) · done(끝남) · failed(실패) · stopped(멈춤). 1인용 — 사용자 칸 없음.
  // 되돌리기: DROP TABLE aside_script_runs; DROP TABLE aside_scripts; DROP TABLE aside_messages; DROP TABLE aside_chats; PRAGMA user_version = 23;
  // (옛 core 는 이 표들을 모른 채 그대로 돈다 — 맡긴 일 화면만 안 보임)
  `
  CREATE TABLE aside_chats (
    id          TEXT PRIMARY KEY,
    aside_id    TEXT,
    title       TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed', 'stopped')),
    error       TEXT,
    progress    TEXT,
    turn_at     TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX aside_chats_updated ON aside_chats(updated_at);
  CREATE TABLE aside_messages (
    id         INTEGER PRIMARY KEY,
    chat_id    TEXT NOT NULL REFERENCES aside_chats(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('me', 'aside')),
    kind       TEXT NOT NULL DEFAULT 'say' CHECK (kind IN ('say', 'steer', 'answer', 'error', 'stopped')),
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX aside_messages_chat ON aside_messages(chat_id, id);
  CREATE TABLE aside_scripts (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    code       TEXT NOT NULL,
    chat_id    TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE aside_script_runs (
    id         INTEGER PRIMARY KEY,
    script_id  INTEGER NOT NULL REFERENCES aside_scripts(id) ON DELETE CASCADE,
    status     TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
    output     TEXT NOT NULL DEFAULT '',
    error      TEXT,
    ms         INTEGER,
    started_at TEXT NOT NULL,
    ended_at   TEXT
  );
  CREATE INDEX aside_script_runs_script ON aside_script_runs(script_id, id);
  `,
  // v25 — Aside 프로필별 대화(2026-12-03 둘째 판, tasks/service.ts): 대화·대본이 쓰는 Aside 계정·프로필(`--account` 값 u<n>:<프로필 id>).
  // NULL 은 첫 판 줄(Aside 기본 계정) — core 가 프로필 목록을 처음 읽을 때 기본 프로필로 채운다.
  // 되돌리기: ALTER TABLE aside_scripts DROP COLUMN account; ALTER TABLE aside_chats DROP COLUMN account; PRAGMA user_version = 24;
  // (옛 core 는 이 칸을 모른 채 그대로 돈다 — 다른 프로필 대화는 기본 계정으로 이어 말하려다 세션을 못 찾는다)
  `
  ALTER TABLE aside_chats ADD COLUMN account TEXT;
  ALTER TABLE aside_scripts ADD COLUMN account TEXT;
  `,
  // v26 — Aside 셋째 판(2026-12-03, tasks/service.ts · tasks/master.ts):
  //   aside_chats.source: momo(모모에서 맡김) · aside(맥서버 Aside 에서 직접 한 대화를 가져옴) · master(마스터가 맡김). synced_at: 마지막으로 맞춘 Aside 세션 updatedAt.
  //   aside_master_messages: 마스터 대화 하나(role me · master · tool · event, data 는 OpenRouter 메시지 JSON 또는 도구 결과). aside_kv: 마스터 모델 등.
  // 되돌리기: DROP TABLE aside_kv; DROP TABLE aside_master_messages; DROP INDEX aside_chats_session;
  //          ALTER TABLE aside_chats DROP COLUMN synced_at; ALTER TABLE aside_chats DROP COLUMN source; PRAGMA user_version = 25;
  //          (가져온 대화를 지우려면 그 전에 DELETE FROM aside_chats WHERE source = 'aside';)
  `
  ALTER TABLE aside_chats ADD COLUMN source TEXT NOT NULL DEFAULT 'momo';
  ALTER TABLE aside_chats ADD COLUMN synced_at TEXT;
  CREATE INDEX aside_chats_session ON aside_chats(aside_id);
  CREATE TABLE aside_master_messages (
    id         INTEGER PRIMARY KEY,
    role       TEXT NOT NULL CHECK (role IN ('me', 'master', 'tool', 'event')),
    text       TEXT NOT NULL DEFAULT '',
    data       TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE aside_kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // ── 여기서부터 OTTO 표(27~). 위 1~26 은 모모 것을 글자 그대로 둔다(docs/migration.md §4, NOTES 「표 구조」). ──
  // v27 — 프로젝트 1급(U20, docs/decisions.md O-11·O-19, projects/service.ts):
  //   projects: 프로젝트 하나. kind repo(저장소 폴더로 저절로)·workspace(herdr 워크스페이스로 저절로)·manual(직접 만듦),
  //     created_by auto·user·otto, summary 는 상태 문서 「## 요약」 칸 줄(\n 으로 이음 — 없으면 NULL), archived_at 이 있으면 보관.
  //   project_repos: 프로젝트에 붙은 저장소 폴더(호스트·경로 하나는 한 프로젝트에만). workspace 는 그 폴더를 묶은 herdr 워크스페이스 이름.
  //   project_goal_tags: 목표 태그. goal_id 는 U26(goals) 전까지 느슨한 참조(외래 키 없음), suggested=1 은 OTTO 권함(확인 전).
  //   aside_chats·aside_scripts·listen_talk_summaries.project_id: 맡긴 일·대본·회의록을 프로젝트에 묶는 칸(U34·U27 이 채움, 느슨한 참조).
  // 되돌리기: ALTER TABLE listen_talk_summaries DROP COLUMN project_id; ALTER TABLE aside_scripts DROP COLUMN project_id;
  //          ALTER TABLE aside_chats DROP COLUMN project_id; DROP TABLE project_goal_tags; DROP TABLE project_repos; DROP TABLE projects;
  //          PRAGMA user_version = 26; (모모 core 는 이 표·칸을 모른 채 그대로 돈다)
  `
  CREATE TABLE projects (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    kind           TEXT NOT NULL CHECK (kind IN ('repo', 'workspace', 'manual')),
    summary        TEXT,
    summary_at     TEXT,
    created_by     TEXT NOT NULL CHECK (created_by IN ('auto', 'user', 'otto')),
    created_at     TEXT NOT NULL,
    last_active_at TEXT,
    archived_at    TEXT
  );
  CREATE INDEX projects_active ON projects(archived_at, last_active_at);
  CREATE TABLE project_repos (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    host       TEXT NOT NULL,
    path       TEXT NOT NULL,
    workspace  TEXT,
    added_at   TEXT NOT NULL,
    PRIMARY KEY (host, path)
  );
  CREATE INDEX project_repos_project ON project_repos(project_id);
  CREATE INDEX project_repos_workspace ON project_repos(workspace);
  CREATE TABLE project_goal_tags (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    goal_id    TEXT NOT NULL,
    suggested  INTEGER NOT NULL DEFAULT 0 CHECK (suggested IN (0, 1)),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, goal_id)
  );
  ALTER TABLE aside_chats ADD COLUMN project_id TEXT;
  ALTER TABLE aside_scripts ADD COLUMN project_id TEXT;
  ALTER TABLE listen_talk_summaries ADD COLUMN project_id TEXT;
  `,
  // v28 — OTTO 기록 core 1(U22, records/registry.ts·store.ts): 기록 원본은 OTTO DB(O-15). 가계부·일기·캘린더·식사·독서·여행·메모 + 들어온 한 줄(record_lines).
  //   모든 rec_* 표 공통 칸: source_line_id(한 줄 갈라 넣기로 만든 경우 — U28 되돌리기가 그 줄로 지운다),
  //   ext_id(가져오기 원본 id — U47 다시 돌리기 중복 막기. 비었으면 NULL 로 넣고 UNIQUE 에서 빠진다), created_at·updated_at(ISO UTC).
  //   날짜 칸(date·start_date …)은 한국 날짜 YYYY-MM-DD. 목록(list) 칸은 JSON 배열 글자.
  //   값 코드: ledger.kind expense·income·transfer, meal.slot breakfast·lunch·dinner·snack, reading.status reading·want·done·paused·dropped,
  //   calendar.repeat weekly·monthly·yearly — 화면 글은 레지스트리(records/registry.ts)가 나날로그 말 그대로 준다.
  // 되돌리기: DROP TABLE rec_meal; DROP TABLE rec_ledger; DROP TABLE rec_diary; DROP TABLE rec_calendar; DROP TABLE rec_reading;
  //          DROP TABLE rec_travel; DROP TABLE rec_memo; DROP TABLE record_lines; PRAGMA user_version = 27;
  //          (옛 core 는 이 표를 모른 채 그대로 돈다 — 기록만 안 보임. 지우기 전에 기록을 내보낼 것)
  `
  CREATE TABLE record_lines (
    id          INTEGER PRIMARY KEY,
    text        TEXT NOT NULL,
    via         TEXT NOT NULL CHECK (via IN ('text', 'voice', 'command')),
    received_at TEXT NOT NULL,
    parsed_json TEXT,
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'undone', 'failed'))
  );
  CREATE INDEX record_lines_received ON record_lines(received_at);

  CREATE TABLE rec_ledger (
    id             INTEGER PRIMARY KEY,
    date           TEXT NOT NULL,
    amount         REAL NOT NULL CHECK (amount > 0),
    currency       TEXT NOT NULL DEFAULT 'KRW',
    kind           TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'transfer')),
    category       TEXT NOT NULL DEFAULT '',
    method         TEXT NOT NULL DEFAULT '',
    memo           TEXT NOT NULL DEFAULT '',
    note           TEXT NOT NULL DEFAULT '',
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_ledger_date ON rec_ledger(date);
  CREATE INDEX rec_ledger_line ON rec_ledger(source_line_id);
  CREATE UNIQUE INDEX rec_ledger_ext ON rec_ledger(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_diary (
    id             INTEGER PRIMARY KEY,
    date           TEXT NOT NULL,
    title          TEXT NOT NULL DEFAULT '',
    body_md        TEXT NOT NULL DEFAULT '',
    mood           TEXT,
    weather        TEXT,
    place          TEXT NOT NULL DEFAULT '',
    people         TEXT NOT NULL DEFAULT '[]',
    tags           TEXT NOT NULL DEFAULT '[]',
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_diary_date ON rec_diary(date);
  CREATE INDEX rec_diary_line ON rec_diary(source_line_id);
  CREATE UNIQUE INDEX rec_diary_ext ON rec_diary(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_calendar (
    id             INTEGER PRIMARY KEY,
    date           TEXT NOT NULL,
    start_time     TEXT,
    end_date       TEXT,
    end_time       TEXT,
    title          TEXT NOT NULL,
    place          TEXT NOT NULL DEFAULT '',
    repeat         TEXT CHECK (repeat IN ('weekly', 'monthly', 'yearly')),
    note           TEXT NOT NULL DEFAULT '',
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_calendar_date ON rec_calendar(date);
  CREATE INDEX rec_calendar_line ON rec_calendar(source_line_id);
  CREATE UNIQUE INDEX rec_calendar_ext ON rec_calendar(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_meal (
    id             INTEGER PRIMARY KEY,
    date           TEXT NOT NULL,
    slot           TEXT CHECK (slot IN ('breakfast', 'lunch', 'dinner', 'snack')),
    food           TEXT NOT NULL DEFAULT '',
    place          TEXT NOT NULL DEFAULT '',
    kcal           REAL,
    protein_g      REAL,
    nutri          TEXT CHECK (nutri IN ('estimated', 'measured')),
    rating         INTEGER CHECK (rating BETWEEN 1 AND 5),
    note           TEXT NOT NULL DEFAULT '',
    ledger_id      INTEGER REFERENCES rec_ledger(id) ON DELETE SET NULL,
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_meal_date ON rec_meal(date);
  CREATE INDEX rec_meal_line ON rec_meal(source_line_id);
  CREATE INDEX rec_meal_ledger ON rec_meal(ledger_id);
  CREATE UNIQUE INDEX rec_meal_ext ON rec_meal(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_reading (
    id             INTEGER PRIMARY KEY,
    title          TEXT NOT NULL,
    author         TEXT NOT NULL DEFAULT '',
    status         TEXT CHECK (status IN ('reading', 'want', 'done', 'paused', 'dropped')),
    started        TEXT,
    finished       TEXT,
    rating         INTEGER CHECK (rating BETWEEN 1 AND 5),
    link           TEXT NOT NULL DEFAULT '',
    note           TEXT NOT NULL DEFAULT '',
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_reading_started ON rec_reading(started);
  CREATE INDEX rec_reading_line ON rec_reading(source_line_id);
  CREATE UNIQUE INDEX rec_reading_ext ON rec_reading(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_travel (
    id             INTEGER PRIMARY KEY,
    title          TEXT NOT NULL,
    start_date     TEXT NOT NULL,
    end_date       TEXT,
    place          TEXT NOT NULL DEFAULT '',
    tags           TEXT NOT NULL DEFAULT '[]',
    note           TEXT NOT NULL DEFAULT '',
    body_md        TEXT NOT NULL DEFAULT '',
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_travel_start ON rec_travel(start_date);
  CREATE INDEX rec_travel_line ON rec_travel(source_line_id);
  CREATE UNIQUE INDEX rec_travel_ext ON rec_travel(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_memo (
    id             INTEGER PRIMARY KEY,
    title          TEXT NOT NULL DEFAULT '',
    body_md        TEXT NOT NULL DEFAULT '',
    tags           TEXT NOT NULL DEFAULT '[]',
    color          TEXT,
    pinned         INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    date           TEXT,
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_memo_date ON rec_memo(date);
  CREATE INDEX rec_memo_line ON rec_memo(source_line_id);
  CREATE UNIQUE INDEX rec_memo_ext ON rec_memo(ext_id) WHERE ext_id IS NOT NULL;
  `,
  // v29 — 할 일 core(U21, docs/decisions.md O-07·O-09·O-19, todos/store.ts): 할 일 원본은 OTTO DB.
  //   due_date 는 한국 날짜 YYYY-MM-DD(없으면 「날짜 없음」), due_time 은 HH:MM(한국 시각), remind_at 은 ISO UTC(알림 엔진 U30 이 읽음).
  //   repeat_rule 은 RRULE 부분집합(FREQ=DAILY · FREQ=WEEKLY;BYDAY=MO,WE · FREQ=MONTHLY;BYMONTHDAY=15 — todos/repeat.ts),
  //   repeat_from 은 반복으로 이 줄을 만든 앞 할 일 id(완료를 두 번 해도 다음 것은 하나만).
  //   goal_id 는 U26(goals) 전까지 느슨한 참조, project_id 는 프로젝트 하나(지우면 NULL).
  //   source manual·google·nanalog·candidate·briefing·command·agent, (source, source_ref) 는 source_ref 가 있을 때만 UNIQUE(가져오기 다시 돌리기 중복 막기).
  // 되돌리기: DROP TABLE todos; PRAGMA user_version = 28; (옛 core 는 이 표를 모른 채 돈다 — 할 일만 안 보임. 지우기 전에 내보낼 것)
  `
  CREATE TABLE todos (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    notes       TEXT NOT NULL DEFAULT '',
    due_date    TEXT,
    due_time    TEXT,
    remind_at   TEXT,
    repeat_rule TEXT,
    repeat_from INTEGER REFERENCES todos(id) ON DELETE SET NULL,
    goal_id     TEXT,
    project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped')),
    done_at     TEXT,
    source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'google', 'nanalog', 'candidate', 'briefing', 'command', 'agent')),
    source_ref  TEXT,
    sort        REAL NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX todos_open ON todos(status, due_date);
  CREATE INDEX todos_done ON todos(status, done_at);
  CREATE INDEX todos_project ON todos(project_id);
  CREATE INDEX todos_goal ON todos(goal_id);
  CREATE INDEX todos_remind ON todos(remind_at) WHERE remind_at IS NOT NULL;
  CREATE UNIQUE INDEX todos_repeat_from ON todos(repeat_from) WHERE repeat_from IS NOT NULL;
  CREATE UNIQUE INDEX todos_source_ref ON todos(source, source_ref) WHERE source_ref IS NOT NULL;
  `,
  // v30 — OTTO 기록 core 2(U23, records/workout.ts·custom.ts): 운동(종목·세트)과 직접 만드는 앱.
  //   rec_workout: kind run(러닝)·weight(웨이트)·body(몸 — 체성분)·other(그 밖 「운동 한 번」). 거리는 m, 시간은 초.
  //     종류마다 다른 숫자(심박·케이던스·체중·체지방률 …)는 metrics_json(레지스트리 칸 정의의 json 칸). source manual·health·garmin·import.
  //   rec_workout_sets: 웨이트 세트(종목·무게·횟수) — 본문 문서 대신(frame 기록 회의 1). 운동을 지우면 같이 지워진다.
  //   custom_apps: 직접 만드는 앱 정의(spec_json — 칸 이름·종류, 나날로그 custom lib 의 칸 종류). custom_rows: 그 앱의 줄(data_json).
  //   rec_workout·custom_rows 공통 칸은 U22 와 같은 규칙(source_line_id FK SET NULL, ext_id 부분 UNIQUE). custom_rows 의 ext_id 는 앱마다 UNIQUE.
  // 되돌리기: DROP TABLE rec_workout_sets; DROP TABLE rec_workout; DROP TABLE custom_rows; DROP TABLE custom_apps; PRAGMA user_version = 29;
  //          (옛 core 는 이 표를 모른 채 그대로 돈다 — 운동·직접 만드는 앱만 안 보임. 지우기 전에 기록을 내보낼 것)
  `
  CREATE TABLE rec_workout (
    id             INTEGER PRIMARY KEY,
    date           TEXT NOT NULL,
    kind           TEXT NOT NULL CHECK (kind IN ('run', 'weight', 'body', 'other')),
    title          TEXT NOT NULL DEFAULT '',
    distance_m     REAL CHECK (distance_m IS NULL OR distance_m >= 0),
    duration_s     REAL CHECK (duration_s IS NULL OR duration_s >= 0),
    metrics_json   TEXT NOT NULL DEFAULT '{}',
    tags           TEXT NOT NULL DEFAULT '[]',
    note           TEXT NOT NULL DEFAULT '',
    source         TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'health', 'garmin', 'import')),
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX rec_workout_date ON rec_workout(date);
  CREATE INDEX rec_workout_line ON rec_workout(source_line_id);
  CREATE UNIQUE INDEX rec_workout_ext ON rec_workout(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_workout_sets (
    workout_id INTEGER NOT NULL REFERENCES rec_workout(id) ON DELETE CASCADE,
    seq        INTEGER NOT NULL CHECK (seq >= 1),
    exercise   TEXT NOT NULL,
    weight_kg  REAL CHECK (weight_kg IS NULL OR weight_kg >= 0),
    reps       INTEGER CHECK (reps IS NULL OR reps >= 0),
    note       TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (workout_id, seq)
  );

  CREATE TABLE custom_apps (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    spec_json   TEXT NOT NULL,
    ext_id      TEXT,
    archived_at TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE UNIQUE INDEX custom_apps_name ON custom_apps(name) WHERE archived_at IS NULL;
  CREATE UNIQUE INDEX custom_apps_ext ON custom_apps(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE custom_rows (
    id             INTEGER PRIMARY KEY,
    app_id         INTEGER NOT NULL REFERENCES custom_apps(id) ON DELETE CASCADE,
    date           TEXT,
    data_json      TEXT NOT NULL DEFAULT '{}',
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX custom_rows_app_date ON custom_rows(app_id, date);
  CREATE INDEX custom_rows_line ON custom_rows(source_line_id);
  CREATE UNIQUE INDEX custom_rows_ext ON custom_rows(app_id, ext_id) WHERE ext_id IS NOT NULL;
  `,
  // v31 — OTTO 기록 core 3(U24, vault/service.ts·photos/store.ts): 비밀 보관함(O-16 — 값은 암호문만)·사진 메타.
  //   vault_items: 값(그리고 계정·메모)은 AES-256-GCM 암호문(ciphertext·iv·tag)과 열쇠 판(key_version)만. 열쇠는 Keychain otto-vault-key.
  //     평문으로 남는 칸은 title(서비스 이름)·kind·tags·date 뿐 — 목록·찾기에 쓰는 것. 값·계정·메모는 암호문 JSON 안.
  //   rec_photos: 파일은 data/photos/YYYY/MM/<sha256>.<ext>(path 는 photos 아래 상대 경로), 같은 해시는 한 줄·한 파일(sha256 UNIQUE).
  //     붙은 기록은 record_kind(기록 앱 이름 — ledger 등)·record_id. 기록을 지워도 사진은 남는다(외래 키 없음 — 앱마다 표가 달라서).
  //   공통 칸 source_line_id·ext_id 는 U22 rec_* 와 같은 규칙(ext_id 는 부분 UNIQUE, 빈 글자는 저장소가 NULL 로).
  // 되돌리기: DROP TABLE vault_items; DROP TABLE rec_photos; PRAGMA user_version = 30;
  //          (옛 core 는 이 표를 모른 채 그대로 돈다. 지우기 전에 data/photos 와 보관함을 내보낼 것 — 보관함 암호문은 열쇠 없이 못 연다)
  `
  CREATE TABLE vault_items (
    id             INTEGER PRIMARY KEY,
    title          TEXT NOT NULL,
    kind           TEXT NOT NULL DEFAULT 'password' CHECK (kind IN ('password', 'pin', 'card', 'bank', 'key', 'note', 'other')),
    tags           TEXT NOT NULL DEFAULT '[]',
    date           TEXT,
    ciphertext     BLOB NOT NULL,
    iv             BLOB NOT NULL,
    tag            BLOB NOT NULL,
    key_version    INTEGER NOT NULL,
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX vault_items_line ON vault_items(source_line_id);
  CREATE UNIQUE INDEX vault_items_ext ON vault_items(ext_id) WHERE ext_id IS NOT NULL;

  CREATE TABLE rec_photos (
    id             INTEGER PRIMARY KEY,
    path           TEXT NOT NULL UNIQUE,
    sha256         TEXT NOT NULL UNIQUE,
    ext            TEXT NOT NULL,
    bytes          INTEGER NOT NULL,
    taken_at       TEXT,
    width          INTEGER,
    height         INTEGER,
    caption        TEXT NOT NULL DEFAULT '',
    record_kind    TEXT,
    record_id      INTEGER,
    source_line_id INTEGER REFERENCES record_lines(id) ON DELETE SET NULL,
    ext_id         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    CHECK ((record_kind IS NULL) = (record_id IS NULL))
  );
  CREATE INDEX rec_photos_record ON rec_photos(record_kind, record_id);
  CREATE INDEX rec_photos_taken ON rec_photos(taken_at);
  CREATE INDEX rec_photos_line ON rec_photos(source_line_id);
  CREATE UNIQUE INDEX rec_photos_ext ON rec_photos(ext_id) WHERE ext_id IS NOT NULL;
  `,
  // v32 — 계획 core(U26, docs/decisions.md O-04·O-11·O-17, plan/store.ts): 목표·인생 계획.
  //   goals: 층 year·month·week, 기간 period_start~period_end(한국 날짜, 주는 월~일), 위 층 목표 하나(parent_id — 지우면 NULL),
  //     measure_json 세는 법({source, filter, agg, field, period, target, direction} 또는 {source:"check"}), 상태 active·done·carried·shrunk·dropped.
  //     id 는 TEXT(UUID) — v27 project_goal_tags.goal_id·v29 todos.goal_id 가 TEXT 라 표를 다시 만들지 않고 잇는다.
  //   life_plan: 방향 문장 한 줄(id=1 하나뿐). life_areas: 영역 이름·되고 싶은 모습. 인생 층에는 숫자 칸이 없다(O-17).
  //   plan_tag_seen: OTTO 가 이미 권한 (프로젝트, 목표) 짝 — 사용자가 뗀 권함을 다시 권하지 않게.
  //   잇기: todos.goal_id·project_goal_tags.goal_id 는 이제 goals.id 만(트리거가 없는 id 를 막음), 목표를 지우면 할 일은 떼고 태그는 지운다.
  //     v31 까지 넣어 둔 느슨한 목표 id 는 가리킬 목표가 없으므로(goals 표가 이제 생김) 비운다.
  // 되돌리기: DROP TRIGGER todos_goal_ins; DROP TRIGGER todos_goal_upd; DROP TRIGGER pgt_goal_ins; DROP TRIGGER pgt_goal_upd; DROP TRIGGER goals_unlink;
  //          DROP TABLE plan_tag_seen; DROP TABLE life_areas; DROP TABLE life_plan; DROP TABLE goals; PRAGMA user_version = 31;
  //          (옛 core 는 이 표를 모른 채 돈다 — 목표만 안 보임. 비운 느슨한 goal_id 는 돌아오지 않는다)
  `
  CREATE TABLE goals (
    id           TEXT PRIMARY KEY,
    level        TEXT NOT NULL CHECK (level IN ('year', 'month', 'week')),
    period_start TEXT NOT NULL,
    period_end   TEXT NOT NULL,
    text         TEXT NOT NULL,
    parent_id    TEXT REFERENCES goals(id) ON DELETE SET NULL,
    measure_json TEXT NOT NULL DEFAULT '{"source":"check"}',
    status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'carried', 'shrunk', 'dropped')),
    done_at      TEXT,
    sort         REAL NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    CHECK (period_start <= period_end)
  );
  CREATE INDEX goals_period ON goals(level, period_start);
  CREATE INDEX goals_parent ON goals(parent_id);
  CREATE INDEX goals_status ON goals(status);

  CREATE TABLE life_plan (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    direction_md TEXT NOT NULL DEFAULT '',
    updated_at   TEXT NOT NULL
  );
  CREATE TABLE life_areas (
    id     INTEGER PRIMARY KEY,
    name   TEXT NOT NULL,
    vision TEXT NOT NULL DEFAULT '',
    sort   REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE plan_tag_seen (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    goal_id    TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    at         TEXT NOT NULL,
    PRIMARY KEY (project_id, goal_id)
  );

  UPDATE todos SET goal_id = NULL WHERE goal_id IS NOT NULL;
  DELETE FROM project_goal_tags;

  CREATE TRIGGER todos_goal_ins BEFORE INSERT ON todos
    WHEN NEW.goal_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM goals WHERE id = NEW.goal_id)
    BEGIN SELECT RAISE(ABORT, 'goal_not_found'); END;
  CREATE TRIGGER todos_goal_upd BEFORE UPDATE OF goal_id ON todos
    WHEN NEW.goal_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM goals WHERE id = NEW.goal_id)
    BEGIN SELECT RAISE(ABORT, 'goal_not_found'); END;
  CREATE TRIGGER pgt_goal_ins BEFORE INSERT ON project_goal_tags
    WHEN NOT EXISTS (SELECT 1 FROM goals WHERE id = NEW.goal_id)
    BEGIN SELECT RAISE(ABORT, 'goal_not_found'); END;
  CREATE TRIGGER pgt_goal_upd BEFORE UPDATE OF goal_id ON project_goal_tags
    WHEN NOT EXISTS (SELECT 1 FROM goals WHERE id = NEW.goal_id)
    BEGIN SELECT RAISE(ABORT, 'goal_not_found'); END;
  CREATE TRIGGER goals_unlink AFTER DELETE ON goals
    BEGIN
      UPDATE todos SET goal_id = NULL WHERE goal_id = OLD.id;
      DELETE FROM project_goal_tags WHERE goal_id = OLD.id;
    END;
  `,
  // v33 — 후보함 + 들은 것 개편(U27, candidates/store.ts·heard/meeting.ts, frame 들은 것 회의 1·2).
  //   candidates: 대화 정리에서 나온 할 일(todo)·약속(promise)·기록(record) 후보. 나오자마자 pending 으로 들어가고 넣기(accepted)·버리기(dropped).
  //     talk_ref 는 「talk:<묶음 첫 대화 번호>」(listen_talk_summaries.first_conversation_id), 같은 묶음·종류·글은 한 줄(다시 정리해도 안 늚).
  //     due_date·due_time 은 정리가 준 날짜(약속의 날짜) — 없으면 넣기 때 글에서 찾고, 그래도 없으면 오늘(promise).
  //     todo_id 는 넣기로 만든 할 일, record_line_id 는 U28 한 줄 갈라 넣기가 채운다(지금은 느슨한 참조).
  //   listen_meetings: 회의 같은 대화(같은 기기 묶음이 10분 넘게·화자 2명 이상)를 알아챈 기록 — 「회의록 쓸까요?」는 묶음마다 한 번.
  //     accepted_at 회의록 켬 누름, turned_on 1 이면 끝날 때 회의록 쓰기를 다시 끔(일상으로), project_suggestions 끝날 때 권한 프로젝트(JSON).
  //     project_id 는 사용자가 고른 프로젝트 — 정리 줄(listen_talk_summaries.project_id)이 생기기 전이면 여기 두었다가 옮긴다.
  // 되돌리기: DROP TABLE candidates; DROP TABLE listen_meetings; PRAGMA user_version = 32;
  //          (옛 core 는 이 표를 모른 채 돈다 — 후보함·회의록 권함만 안 보임. 넣기로 만든 할 일은 todos 에 남는다)
  `
  CREATE TABLE candidates (
    id             INTEGER PRIMARY KEY,
    kind           TEXT NOT NULL CHECK (kind IN ('todo', 'promise', 'record')),
    text           TEXT NOT NULL,
    due_date       TEXT,
    due_time       TEXT,
    talk_ref       TEXT,
    project_id     TEXT REFERENCES projects(id) ON DELETE SET NULL,
    status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dropped')),
    todo_id        INTEGER REFERENCES todos(id) ON DELETE SET NULL,
    record_line_id INTEGER,
    created_at     TEXT NOT NULL,
    decided_at     TEXT
  );
  CREATE INDEX candidates_status ON candidates(status, created_at);
  CREATE INDEX candidates_talk ON candidates(talk_ref);
  CREATE UNIQUE INDEX candidates_talk_item ON candidates(talk_ref, kind, text) WHERE talk_ref IS NOT NULL;

  CREATE TABLE listen_meetings (
    group_id            INTEGER PRIMARY KEY,
    device_id           TEXT NOT NULL,
    started_at          TEXT NOT NULL,
    speakers            INTEGER NOT NULL,
    suggested_at        TEXT NOT NULL,
    accepted_at         TEXT,
    dismissed_at        TEXT,
    turned_on           INTEGER NOT NULL DEFAULT 0,
    ended_at            TEXT,
    project_suggestions TEXT,
    project_id          TEXT REFERENCES projects(id) ON DELETE SET NULL
  );
  `,
  // v34 — 알림(U30, notify/engine.ts, docs/migration.md §3.8). 모든 알림(푸시 한 줄 + 오늘 띠)은 이 표를 거친다.
  //   kind: briefing·wrap(아침 브리핑·저녁 정리), midweek(주 중반 점검), pre_event(일정·할 일 전 알림), review(돌아보기),
  //         my_turn(이름만 옛것 — 승인 카드·맡은 세션 소식, O-30), command(「오토야」 명령 결과), suggest(권유).
  //   day: 만든 한국 날짜. deliver_at: 보낼 때(조용 시간이면 끝나는 07:00), delivered_at: 실제로 보낸 때(NULL 이면 기다림).
  //   capped 1: 하루 권유 상한을 넘어 푸시하지 않고 deferred_to(그 저녁 정리 날짜)로 미룸 — 저녁 정리가 folded_into(정리 알림 id)로 묶는다.
  //   ref: 같은 알림 두 번 막기(예: todo:<id>:<remind_at>, rhythm:briefing:<날짜>), live 1: 지금 하는 일에 대한 알림(조용 시간에도 바로).
  // 되돌리기: DROP TABLE notifications; PRAGMA user_version = 33; (옛 core 는 이 표를 모른 채 돈다 — 알림은 푸시로 바로 감)
  `
  CREATE TABLE notifications (
    id           INTEGER PRIMARY KEY,
    kind         TEXT NOT NULL CHECK (kind IN ('briefing', 'wrap', 'midweek', 'pre_event', 'review', 'my_turn', 'command', 'suggest')),
    title        TEXT NOT NULL,
    body         TEXT NOT NULL DEFAULT '',
    url          TEXT,
    tag          TEXT,
    ref          TEXT,
    live         INTEGER NOT NULL DEFAULT 0,
    day          TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    deliver_at   TEXT NOT NULL,
    delivered_at TEXT,
    capped       INTEGER NOT NULL DEFAULT 0,
    deferred_to  TEXT,
    folded_into  INTEGER
  );
  CREATE INDEX notifications_due ON notifications(delivered_at, deliver_at);
  CREATE INDEX notifications_day ON notifications(day, kind);
  CREATE UNIQUE INDEX notifications_ref ON notifications(ref) WHERE ref IS NOT NULL;
  `,
  // v35 — 아침 브리핑·저녁 정리(U31, rhythm/briefing.ts, docs/migration.md §3). 그날(kind, date) 한 줄 — 다시 쓰면 덮어쓴다.
  //   body_md: OTTO(코치 자리) 글, suggestions_json: 아침 오늘 할 일 제안 [{title, goalId, todoId}](누르면 todoId 가 찬다 — 저절로 넣지 않음),
  //   material_json: 글을 쓴 재료(일정·할 일·주 목표·승인 기다림 / 닿은·안 닿은 일·남은 후보·기록 빈 곳·미뤄진 권유·돌아보기 자리),
  //   by: model(코치 턴) · rules(모델 없이 — 모델 실패·시각 전 미리 보기). final 1: 정한 시각에 낸 것(0 은 띠 미리 보기 — 잠깐마다 다시 만듦).
  // 되돌리기: DROP TABLE briefings; PRAGMA user_version = 34;
  `
  CREATE TABLE briefings (
    id               INTEGER PRIMARY KEY,
    kind             TEXT NOT NULL CHECK (kind IN ('morning', 'evening')),
    date             TEXT NOT NULL,
    body_md          TEXT NOT NULL DEFAULT '',
    suggestions_json TEXT NOT NULL DEFAULT '[]',
    material_json    TEXT NOT NULL DEFAULT '{}',
    by               TEXT NOT NULL DEFAULT 'rules' CHECK (by IN ('model', 'rules')),
    final            INTEGER NOT NULL DEFAULT 0,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
  );
  CREATE UNIQUE INDEX briefings_day ON briefings(kind, date);
  `,
  // v36 — 「오토야」 말 명령(U29, command/service.ts, docs/decisions.md O-14, docs/migration.md §3.7).
  //   command_runs: 말 명령 한 번 = 한 줄. via: glass(안경)·phone(폰 마이크)·input(입력칸). action: 승인 행동 ID(google.calendar_create_event·todos.add …).
  //   status: done(바로 실행함)·undone(되돌림)·asked(확인 카드를 올림 — approval_id)·failed. reversible 1: 되돌리기 함수가 있는 행동.
  //   args_json: 실행 payload, result_json: 실행 결과(ExecOutcome — ref 가 되돌리기 열쇠), undo_json: 되돌린 결과.
  //   decided_by: wake(「오토야」로 시작한 말 — 확인 없이 실행)·me(카드 승인)·policy. 감사 로그에도 같은 값.
  //   notifications.actions_json: 푸시 동작 단추(명령 결과의 「되돌리기」 — 받는 쪽 서비스 워커는 U44).
  // 되돌리기: DROP TABLE command_runs; ALTER TABLE notifications DROP COLUMN actions_json; PRAGMA user_version = 35;
  `
  CREATE TABLE command_runs (
    id           INTEGER PRIMARY KEY,
    utterance    TEXT NOT NULL,
    via          TEXT NOT NULL CHECK (via IN ('glass', 'phone', 'input')),
    wake         INTEGER NOT NULL DEFAULT 0,
    action       TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('read', 'write')),
    summary      TEXT NOT NULL DEFAULT '',
    notice       TEXT NOT NULL DEFAULT '',
    args_json    TEXT NOT NULL DEFAULT 'null',
    result_json  TEXT,
    undo_json    TEXT,
    reversible   INTEGER NOT NULL DEFAULT 0,
    status       TEXT NOT NULL CHECK (status IN ('done', 'undone', 'asked', 'failed')),
    decided_by   TEXT,
    approval_id  TEXT,
    thread_id    TEXT,
    created_at   TEXT NOT NULL,
    undone_at    TEXT
  );
  CREATE INDEX command_runs_recent ON command_runs(status, created_at);
  ALTER TABLE notifications ADD COLUMN actions_json TEXT;
  `,
  // v37 — 주·월 돌아보기(U32, rhythm/review.ts, docs/migration.md §3.8·§4).
  //   plan_reviews: (level, period_start) 한 줄. draft_json: OTTO 초안(한 것·못 한 것과 권하는 선택·다음 목표 제안·알게 된 것·
  //   안 닿은 주/달 짚기·보관 권함). user_note: 사용자 한두 마디. decisions_json: 목표마다 고른 것({goalId: {choice, target?, nextId?}})과
  //   저장한 알게 된 것. status draft·done.
  //   goals.source: 그 목표가 어디서 왔나(NULL 직접 · carried 이어가기 · shrunk 줄이기), goals.from_goal_id: 앞 기간 목표.
  // 되돌리기: DROP TABLE plan_reviews; ALTER TABLE goals DROP COLUMN from_goal_id; ALTER TABLE goals DROP COLUMN source; PRAGMA user_version = 36;
  `
  CREATE TABLE plan_reviews (
    id             INTEGER PRIMARY KEY,
    level          TEXT NOT NULL CHECK (level IN ('week', 'month')),
    period_start   TEXT NOT NULL,
    period_end     TEXT NOT NULL,
    draft_json     TEXT NOT NULL DEFAULT '{}',
    user_note      TEXT NOT NULL DEFAULT '',
    decisions_json TEXT NOT NULL DEFAULT '{}',
    status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'done')),
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    done_at        TEXT
  );
  CREATE UNIQUE INDEX plan_reviews_period ON plan_reviews(level, period_start);
  ALTER TABLE goals ADD COLUMN source TEXT CHECK (source IS NULL OR source IN ('carried', 'shrunk'));
  ALTER TABLE goals ADD COLUMN from_goal_id TEXT REFERENCES goals(id) ON DELETE SET NULL;
  `,
  // v38 — 매일 질문 · 밤 일기 초안(O-29, daily/service.ts, docs/ref/daily-questions-research.md).
  //   daily_asks: 그날 묻는 질문 한 줄(아침 1 · 저녁 2~3 · follow-up · 앱 물음 sys.*). qid = 질문 은행 id(daily/bank.ts) — 「같은 꼴」 세기 열쇠.
  //     seq 는 화면 차례(follow-up 은 앞 질문 seq + 0.5). status open·answered·skipped(건너뛰기 = 답으로 셈)·expired(답 없이 지남).
  //     reflection: 답 뒤 OTTO 가 돌려준 한 문장(follow-up 대신). meta_json: 채운 빈칸·고른 까닭·낮은 기분·위기 표시.
  //   daily_drafts: 그날 일기 초안(문장마다 출처 sentences_json). draft 는 7일 뒤 지운다(확정하지 않으면). confirmed 면 rec_diary 번호(diary_id).
  //     skipped = 위기 낱말이 나온 날(초안을 만들지 않음 — note).
  //   daily_insights: 주마다 「알게 된 것」 후보. accepted 만 memory_facts 로 간다(fact_id).
  //   notifications.kind 에 'question'(매일 질문 알림)을 더한다 — CHECK 를 바꾸려고 표를 다시 만든다(줄·번호 그대로 옮김).
  // 되돌리기: DROP TABLE daily_insights; DROP TABLE daily_drafts; DROP TABLE daily_asks;
  //          DELETE FROM notifications WHERE kind = 'question'; 그다음 notifications 를 v34 CHECK 로 다시 만들고 PRAGMA user_version = 37;
  //          (옛 core 는 새 표를 모른 채 돈다. 확정한 일기는 rec_diary 에 ext_id 'otto-daily:<날짜>' 로 남는다)
  `
  CREATE TABLE daily_asks (
    id           INTEGER PRIMARY KEY,
    day          TEXT NOT NULL,
    slot         TEXT NOT NULL CHECK (slot IN ('morning', 'evening')),
    seq          REAL NOT NULL,
    qid          TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'question' CHECK (kind IN ('question', 'followup', 'system')),
    parent_id    INTEGER REFERENCES daily_asks(id) ON DELETE CASCADE,
    text         TEXT NOT NULL,
    form         TEXT NOT NULL DEFAULT 'short' CHECK (form IN ('choice', 'scale', 'short', 'free')),
    choices_json TEXT NOT NULL DEFAULT '[]',
    source       TEXT,
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'skipped', 'expired')),
    answer       TEXT,
    reflection   TEXT,
    meta_json    TEXT NOT NULL DEFAULT '{}',
    created_at   TEXT NOT NULL,
    answered_at  TEXT
  );
  CREATE INDEX daily_asks_day ON daily_asks(day, slot, seq);
  CREATE INDEX daily_asks_qid ON daily_asks(qid, day);

  CREATE TABLE daily_drafts (
    day            TEXT PRIMARY KEY,
    status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'skipped')),
    sentences_json TEXT NOT NULL DEFAULT '[]',
    sources_json   TEXT NOT NULL DEFAULT '[]',
    mood           TEXT,
    note           TEXT,
    by             TEXT NOT NULL DEFAULT 'rules' CHECK (by IN ('model', 'rules')),
    diary_id       INTEGER,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    confirmed_at   TEXT
  );

  CREATE TABLE daily_insights (
    id          INTEGER PRIMARY KEY,
    week        TEXT NOT NULL,
    key         TEXT NOT NULL,
    text        TEXT NOT NULL,
    basis       TEXT NOT NULL DEFAULT '',
    sensitive   INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'accepted', 'rejected', 'passed')),
    fact_id     INTEGER,
    created_at  TEXT NOT NULL,
    decided_at  TEXT
  );
  CREATE UNIQUE INDEX daily_insights_key ON daily_insights(week, key);

  CREATE TABLE notifications_v38 (
    id           INTEGER PRIMARY KEY,
    kind         TEXT NOT NULL CHECK (kind IN ('briefing', 'wrap', 'midweek', 'pre_event', 'review', 'my_turn', 'command', 'suggest', 'question')),
    title        TEXT NOT NULL,
    body         TEXT NOT NULL DEFAULT '',
    url          TEXT,
    tag          TEXT,
    ref          TEXT,
    live         INTEGER NOT NULL DEFAULT 0,
    day          TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    deliver_at   TEXT NOT NULL,
    delivered_at TEXT,
    capped       INTEGER NOT NULL DEFAULT 0,
    deferred_to  TEXT,
    folded_into  INTEGER,
    actions_json TEXT
  );
  INSERT INTO notifications_v38 (id, kind, title, body, url, tag, ref, live, day, created_at, deliver_at, delivered_at, capped, deferred_to, folded_into, actions_json)
    SELECT id, kind, title, body, url, tag, ref, live, day, created_at, deliver_at, delivered_at, capped, deferred_to, folded_into, actions_json FROM notifications;
  DROP TABLE notifications;
  ALTER TABLE notifications_v38 RENAME TO notifications;
  CREATE INDEX notifications_due ON notifications(delivered_at, deliver_at);
  CREATE INDEX notifications_day ON notifications(day, kind);
  CREATE UNIQUE INDEX notifications_ref ON notifications(ref) WHERE ref IS NOT NULL;
  `,
  // v39 — 심부름 고정 · 이름 바꾸기(O-45, tasks/service.ts).
  //   aside_chats.pinned_at: 고정한 때(null 이면 고정 안 함). title_mine: 1 이면 사용자가 지은 이름 — Aside 가 준 제목으로 덮지 않는다.
  // 되돌리기: ALTER TABLE aside_chats DROP COLUMN title_mine; ALTER TABLE aside_chats DROP COLUMN pinned_at; PRAGMA user_version = 38;
  //          (옛 core 는 두 칸을 모른 채 돈다. 바꾼 이름은 title 에 남는다)
  `
  ALTER TABLE aside_chats ADD COLUMN pinned_at TEXT;
  ALTER TABLE aside_chats ADD COLUMN title_mine INTEGER NOT NULL DEFAULT 0;
  `,
  // v40 — OTTO 자체 로그인(O-51 ②-1, auth/builtin.ts). Cloudflare Access 운영(auth=access)에서는 비어 있는 채 쓰지 않는다.
  //   auth_owner: 주인 한 줄(id=1 고정 — 한 사람당 OTTO 하나). password_hash 는 scrypt 글(비밀번호 없이 패스키만이면 null).
  //   auth_passkeys: 패스키(WebAuthn) 공개 열쇠. auth_sessions: 로그인 세션 — 쿠키 값은 두지 않고 sha256 만.
  // 되돌리기: DROP TABLE auth_sessions; DROP TABLE auth_passkeys; DROP TABLE auth_owner; PRAGMA user_version = 39;
  //          (옛 core 는 세 표를 모른 채 돈다 — 자체 로그인 주인·세션만 사라짐)
  `
  CREATE TABLE auth_owner (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    name          TEXT NOT NULL,
    password_hash TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );
  CREATE TABLE auth_passkeys (
    id           TEXT PRIMARY KEY,
    public_key   BLOB NOT NULL,
    counter      INTEGER NOT NULL DEFAULT 0,
    transports   TEXT,
    label        TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    last_used_at TEXT
  );
  CREATE TABLE auth_sessions (
    id_hash      TEXT PRIMARY KEY,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    method       TEXT NOT NULL,
    label        TEXT
  );
  CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);
  `,
  // 41 — 실행마다 새 작업 폴더에서 돈 자동 기록의 이름 모으기(O-53): 「kit-<번호> (자동)」·「call-<여덟 글자> (자동)」 → 「akadia-studio (자동)」.
  //      토큰 수·세션·시각은 그대로, 이름만. 새 기록은 relay 의 이름 규칙(projectFromPath 의 _run)이 처음부터 이렇게 붙인다.
  // 되돌리기: PRAGMA user_version = 40; (옛 core 는 그대로 돈다. 옛 이름은 배포 전 백업에만 있다)
  `
  UPDATE cc_tokens SET project = 'akadia-studio (자동)'
   WHERE project GLOB 'kit-[0-9]* (자동)' OR project GLOB 'call-???????? (자동)';
  `,
  // 42 — ACP 세션(O-58 — Antigravity 등)의 대화 칸. relay 가 보낸 칸(acp.items)을 세션마다 쌓는다(Claude 세션은 relay 가 jsonl 을 읽어
  //      답하므로 이 표를 쓰지 않는다). ord: 칸 차례(같은 칸이 바뀌면 그대로), rev: 바뀐 차례(웹의 「이 뒤로 바뀐 것」). data: TranscriptItem JSON.
  //      relay 가 칸을 처음부터 다시 보내면(session/load — epoch 가 바뀜) 그 세션 줄을 지우고 다시 쌓는다.
  // 되돌리기: DROP TABLE acp_items; PRAGMA user_version = 41; (옛 core 는 이 표를 모른다. ACP 세션 줄은 cc_sessions 에 agent 칸과 함께
  //          남아 옛 core 목록에 「herdr 밖」 세션으로 보이고 6시간 뒤 끝남으로 정리된다)
  `
  CREATE TABLE acp_items (
    host       TEXT NOT NULL,
    session_id TEXT NOT NULL,
    item_id    TEXT NOT NULL,
    ord        INTEGER NOT NULL,
    rev        INTEGER NOT NULL,
    at         TEXT NOT NULL,
    data       TEXT NOT NULL,
    PRIMARY KEY (host, session_id, item_id)
  );
  CREATE INDEX acp_items_ord ON acp_items(host, session_id, ord);
  CREATE INDEX acp_items_rev ON acp_items(host, session_id, rev);
  `,
  // 43 — iPhone 알림 입구(O-57 N5, phone-notify/store.ts): 단축어 「알림」 자동화가 보낸 알림 원문. 30일 뒤 지운다(prune).
  //      hash = sha256(앱·제목·부제·본문·받은 분) UNIQUE — 단축어가 같은 알림을 두 번 보내도 한 줄. result: 가계부 읽기(N6~) 결과 한 마디.
  // 되돌리기: DROP TABLE phone_notifications; PRAGMA user_version = 42; (옛 core 는 이 표를 모른다 — 받은 알림 원문만 사라짐)
  `
  CREATE TABLE phone_notifications (
    id          INTEGER PRIMARY KEY,
    app         TEXT NOT NULL,
    title       TEXT NOT NULL,
    subtitle    TEXT NOT NULL,
    body        TEXT NOT NULL,
    received_at TEXT NOT NULL,
    source      TEXT NOT NULL,
    hash        TEXT NOT NULL UNIQUE,
    result      TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX phone_notifications_at ON phone_notifications(received_at);
  `,
  // 44 — 들은 것 재개편(O-59, candidates/store.ts·heard/picks.ts·insights.ts).
  //   candidates: 종류에 결정(decision)·알게 된 것(fact)·질문(question)을, 상태에 「나중에」(later)를 더한다 — CHECK 를 바꾸려고 표를 다시 만든다(줄·번호 그대로 옮김).
  //     quote_seg_id: 근거 문장(listen_segments.id — 느슨한 참조, 자막 보관 기한이 지나면 없을 수 있음).
  //     tentative 1: 정리가 날짜·시각을 어림한 할 일·약속(잠정). later_until: 「나중에」를 누른 후보가 다시 고를 것에 오는 때(다음 날 07:00, 주인 시간대).
  //   listen_speaker_names: 대화 묶음(첫 대화 번호) 안 화자 번호(음성 인식이 붙인 「사람n」)에 주인이 붙인 이름.
  // 되돌리기(새 종류·나중에 줄은 지우거나 pending 으로 — 옛 CHECK 에 안 맞음):
  //   DELETE FROM candidates WHERE kind NOT IN ('todo', 'promise', 'record');
  //   UPDATE candidates SET status = 'pending', decided_at = NULL WHERE status = 'later';
  //   CREATE TABLE candidates_v33 (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('todo', 'promise', 'record')), text TEXT NOT NULL,
  //     due_date TEXT, due_time TEXT, talk_ref TEXT, project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  //     status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dropped')),
  //     todo_id INTEGER REFERENCES todos(id) ON DELETE SET NULL, record_line_id INTEGER, created_at TEXT NOT NULL, decided_at TEXT);
  //   INSERT INTO candidates_v33 (id, kind, text, due_date, due_time, talk_ref, project_id, status, todo_id, record_line_id, created_at, decided_at)
  //     SELECT id, kind, text, due_date, due_time, talk_ref, project_id, status, todo_id, record_line_id, created_at, decided_at FROM candidates;
  //   DROP TABLE candidates; ALTER TABLE candidates_v33 RENAME TO candidates;
  //   CREATE INDEX candidates_status ON candidates(status, created_at); CREATE INDEX candidates_talk ON candidates(talk_ref);
  //   CREATE UNIQUE INDEX candidates_talk_item ON candidates(talk_ref, kind, text) WHERE talk_ref IS NOT NULL;
  //   DROP TABLE listen_speaker_names; PRAGMA user_version = 43;
  //   (옛 core 는 그대로 돈다 — 결정·알게 된 것·질문 후보와 화자 이름만 사라짐. 넣기로 만든 할 일·기록 줄은 남는다)
  `
  CREATE TABLE candidates_v44 (
    id             INTEGER PRIMARY KEY,
    kind           TEXT NOT NULL CHECK (kind IN ('todo', 'promise', 'record', 'decision', 'fact', 'question')),
    text           TEXT NOT NULL,
    due_date       TEXT,
    due_time       TEXT,
    talk_ref       TEXT,
    project_id     TEXT REFERENCES projects(id) ON DELETE SET NULL,
    status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dropped', 'later')),
    todo_id        INTEGER REFERENCES todos(id) ON DELETE SET NULL,
    record_line_id INTEGER,
    created_at     TEXT NOT NULL,
    decided_at     TEXT,
    quote_seg_id   INTEGER,
    tentative      INTEGER NOT NULL DEFAULT 0,
    later_until    TEXT
  );
  INSERT INTO candidates_v44 (id, kind, text, due_date, due_time, talk_ref, project_id, status, todo_id, record_line_id, created_at, decided_at)
    SELECT id, kind, text, due_date, due_time, talk_ref, project_id, status, todo_id, record_line_id, created_at, decided_at FROM candidates;
  DROP TABLE candidates;
  ALTER TABLE candidates_v44 RENAME TO candidates;
  CREATE INDEX candidates_status ON candidates(status, created_at);
  CREATE INDEX candidates_talk ON candidates(talk_ref);
  CREATE UNIQUE INDEX candidates_talk_item ON candidates(talk_ref, kind, text) WHERE talk_ref IS NOT NULL;

  CREATE TABLE listen_speaker_names (
    group_id   INTEGER NOT NULL,
    speaker    TEXT NOT NULL,
    name       TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (group_id, speaker)
  );
  `,
  // 45 — 목소리 알아보기(O-63, g2/voice-id.ts).
  //   voices: 목소리 하나(이름이 없으면 모르는 목소리 무리). vec 은 특징 벡터 합(Float32 × 256), source samples = 이름표 붙인 옛 조각에서, heard = 들은 것에서.
  //   voice_segments: 문장 → 목소리. vec 은 그 판단에 쓴 특징(짧은 뒷말은 NULL). 문장이 지워지면 함께 지워진다.
  // 되돌리기: DROP TABLE voice_segments; DROP TABLE voices; PRAGMA user_version = 44; (data/voice/heard 폴더도 지운다 — 자동 이름만 사라짐)
  `
  CREATE TABLE voices (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT,
    source     TEXT NOT NULL CHECK (source IN ('samples', 'heard')),
    vec        BLOB NOT NULL,
    turns      INTEGER NOT NULL DEFAULT 0,
    secs       REAL NOT NULL DEFAULT 0,
    text       TEXT NOT NULL DEFAULT '',
    dismissed  INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_at    TEXT NOT NULL
  );
  CREATE TABLE voice_segments (
    segment_id INTEGER PRIMARY KEY REFERENCES listen_segments(id) ON DELETE CASCADE,
    voice_id   INTEGER NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
    score      REAL,
    vec        BLOB
  );
  CREATE INDEX voice_segments_voice ON voice_segments(voice_id);
  `,
  // 46 — 기록 「회의록」 하나로 합침(O-64). 나날로그 가져오기(U47)가 탭마다 앱 하나로 만든 「회의록 · 회의록」과 「회의록 · 액션 아이템」을
  //   한 앱 「회의록」(회의 하나 = 줄 하나, 그 안에 액션 아이템)으로 합친다. 줄은 지우지 않는다:
  //   - 회의록 앱: 이름 「회의록」, 칸 끝에 {key: actions, header: 액션 아이템, kind: longtext}, spec.meeting = true,
  //     spec.merged = {v: 46, from: 옛 이름, actionsApp: 액션 앱 번호}(되돌리기가 읽음).
  //   - 액션 아이템 줄 하나 → 마크다운 할 일 한 줄 「- [ ] 할 일 (담당 가, 마감 2030-01-08, 상태 하는 중)」. 완료(check) 칸이 참이면 [x].
  //     할 일 낱말 칸 = 머리 「할 일」인 칸, 없으면 처음 글 칸. 날짜·할 일·완료 밖의 칸은 값이 있으면 「머리 값」으로 괄호 안에(숨긴 칸 포함 — 잃지 않게).
  //   - 같은 날(줄 date, 없으면 만든 날)의 액션 아이템을 그날 첫 회의(번호가 가장 작은 줄)의 actions 에 줄 차례대로 넣는다.
  //     그날 회의가 없으면 회의록 줄을 새로 만든다(제목 「액션 아이템」, ext_id 'merge-v46:<날>').
  //   - 액션 아이템 앱은 보관(archived_at)한다 — 줄은 그대로 남아 되돌리기가 그대로 살린다.
  //   하지 않는 때(아무것도 바꾸지 않음): 둘 중 하나가 없음, 보관 안 한 「회의록」 앱이 이미 있음, 회의록 앱에 actions 칸·「액션 아이템」 머리가 이미 있음,
  //   칸이 이미 20개, 날짜 칸(spec.date)이나 제목 칸이 없음.
  // 되돌리기: 아래 V46_UNDO(시험이 그대로 돌림). 합친 뒤 회의록에서 고친 액션 아이템은 옛 액션 앱 줄에 돌아가지 않는다(옛 줄은 합치기 전 그대로).
  `
  CREATE TEMP TABLE m46 AS
  SELECT m.id AS mid, a.id AS aid, a.spec_json AS aspec,
    json_extract(m.spec_json, '$.date') AS mdate,
    (SELECT json_extract(c.value, '$.key') FROM json_each(m.spec_json, '$.cols') c
      WHERE json_extract(c.value, '$.kind') IN ('text', 'longtext')
      ORDER BY CASE WHEN json_extract(c.value, '$.header') = '제목' THEN 0 ELSE 1 END, c.key LIMIT 1) AS mtitle,
    json_extract(a.spec_json, '$.date') AS adate,
    (SELECT json_extract(c.value, '$.key') FROM json_each(a.spec_json, '$.cols') c
      WHERE json_extract(c.value, '$.kind') IN ('text', 'longtext')
      ORDER BY CASE WHEN json_extract(c.value, '$.header') = '할 일' THEN 0 ELSE 1 END, c.key LIMIT 1) AS aitem,
    (SELECT json_extract(c.value, '$.key') FROM json_each(a.spec_json, '$.cols') c
      WHERE json_extract(c.value, '$.kind') = 'check'
      ORDER BY CASE WHEN json_extract(c.value, '$.header') = '완료' THEN 0 ELSE 1 END, c.key LIMIT 1) AS adone
  FROM custom_apps m, custom_apps a
  WHERE m.name = '회의록 · 회의록' AND m.archived_at IS NULL
    AND a.name = '회의록 · 액션 아이템' AND a.archived_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM custom_apps x WHERE x.name = '회의록' AND x.archived_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM json_each(m.spec_json, '$.cols') c WHERE json_extract(c.value, '$.key') = 'actions' OR json_extract(c.value, '$.header') = '액션 아이템')
    AND json_array_length(m.spec_json, '$.cols') < 20;
  DELETE FROM m46 WHERE mdate IS NULL OR mtitle IS NULL;

  CREATE TEMP TABLE a46 AS
  SELECT r.id AS rid, COALESCE(r.date, substr(r.created_at, 1, 10)) AS day, r.created_at AS created_at,
    '- [' || CASE WHEN k.adone IS NOT NULL AND json_type(r.data_json, '$.' || k.adone) = 'true' THEN 'x' ELSE ' ' END || '] ' ||
    COALESCE(NULLIF(trim(CAST(json_extract(r.data_json, '$.' || k.aitem) AS TEXT)), ''), '(할 일 없음)') ||
    COALESCE(' (' || (
      SELECT group_concat(json_extract(c.value, '$.header') || ' ' ||
          CASE json_type(r.data_json, '$.' || json_extract(c.value, '$.key'))
            WHEN 'array' THEN (SELECT group_concat(e.value, ', ') FROM json_each(r.data_json, '$.' || json_extract(c.value, '$.key')) e)
            WHEN 'true' THEN '예'
            ELSE CAST(json_extract(r.data_json, '$.' || json_extract(c.value, '$.key')) AS TEXT)
          END, ', ' ORDER BY c.key)
      FROM json_each(k.aspec, '$.cols') c
      WHERE json_extract(c.value, '$.key') NOT IN (COALESCE(k.aitem, ''), COALESCE(k.adone, ''), COALESCE(k.adate, ''))
        AND json_type(r.data_json, '$.' || json_extract(c.value, '$.key')) NOT IN ('null', 'false')
        AND trim(CAST(json_extract(r.data_json, '$.' || json_extract(c.value, '$.key')) AS TEXT)) NOT IN ('', '[]')
    ) || ')', '') AS line
  FROM custom_rows r JOIN m46 k ON r.app_id = k.aid;

  CREATE TEMP TABLE t46 AS
  SELECT day,
    (SELECT min(x.id) FROM custom_rows x WHERE x.app_id = (SELECT mid FROM m46) AND x.date = a46.day) AS target,
    group_concat(line, char(10) ORDER BY rid) AS lines,
    min(created_at) AS created_at
  FROM a46 GROUP BY day;

  UPDATE custom_rows SET data_json = json_set(data_json, '$.actions', (SELECT lines FROM t46 WHERE t46.target = custom_rows.id))
  WHERE id IN (SELECT target FROM t46 WHERE target IS NOT NULL);

  INSERT INTO custom_rows (app_id, date, data_json, ext_id, created_at, updated_at)
  SELECT k.mid, t.day,
    json_set(json_set(json_object('actions', t.lines), '$.' || k.mdate, t.day), '$.' || k.mtitle, '액션 아이템'),
    'merge-v46:' || t.day, t.created_at, t.created_at
  FROM t46 t, m46 k WHERE t.target IS NULL;

  UPDATE custom_apps SET name = '회의록',
    spec_json = json_set(
      json_insert(spec_json, '$.cols[#]', json_object('key', 'actions', 'header', '액션 아이템', 'kind', 'longtext')),
      '$.meeting', json('true'),
      '$.merged', json_object('v', 46, 'from', name, 'actionsApp', (SELECT aid FROM m46))),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = (SELECT mid FROM m46);
  UPDATE custom_apps SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = (SELECT aid FROM m46);

  DROP TABLE t46;
  DROP TABLE a46;
  DROP TABLE m46;
  `,
  // 47 — 「지금 상황」 쌓기 + 하루 흐름(O-66, g2/situation-log.ts).
  //   situation_lines: 안경 맨 아래 「장소 · 하는 일」 한 줄(2분마다)을 받을 때마다. 같은 기기에서 같은 글이 이어지면(30분 안) 새 줄 대신 last_at 만 늘린다.
  //     place = 줄의 장소 칸(모델이 준 곳 또는 동 이름), area = 마지막 폰 위치의 동 이름, doing = 하는 일 칸, sounds = 최근 3분 소리, event = 지금 일정.
  //   situation_days: 지난 하루(주인 시간대 날짜)의 줄을 밤 12시 지나 한 장으로 정리한 것. from = otto(모델) | rule(두뇌 없음·모델 실패).
  //   지우는 일은 없다(원래 줄은 계속 쌓는다).
  // 되돌리기: DROP TABLE situation_days; DROP TABLE situation_lines; PRAGMA user_version = 46; (옛 core 는 이 표를 모른 채 돈다 — 하루 흐름만 안 보임)
  `
  CREATE TABLE situation_lines (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    at        TEXT NOT NULL,
    last_at   TEXT NOT NULL,
    text      TEXT NOT NULL,
    place     TEXT,
    area      TEXT,
    doing     TEXT,
    sounds    TEXT,
    event     TEXT
  );
  CREATE INDEX situation_lines_at ON situation_lines(at);
  CREATE INDEX situation_lines_device ON situation_lines(device_id, id);
  CREATE TABLE situation_days (
    date       TEXT PRIMARY KEY,
    headline   TEXT NOT NULL,
    body       TEXT NOT NULL,
    lines      INTEGER NOT NULL,
    "from"     TEXT NOT NULL CHECK ("from" IN ('otto', 'rule')),
    created_at TEXT NOT NULL
  );
  `,
  // 48 — iPhone 알림 읽기 바탕(O-65 P0, phone-notify/reads.ts).
  //   notify_rooms: 「대화 상대」(앱 + 방 — 카카오톡 단톡방은 부제, 1:1·메일은 보낸 이, 카드·은행 앱은 앱 하나). 받은 수·후보 넣음/버림 수·끔 → 중요도.
  //     voice_id = 들은 것의 사람(O-63 voices)과 이름이 같으면 그 번호(제안만 — 합치지 않는다). 방 줄은 지우지 않는다(끔·학습이 남게).
  //   notify_reads: 알림 하나를 한 번 읽은 것(종류·보낸 이·나에게 묻나·기한·금액·한 줄 요약). by = rule | model | pending(모델 차례 기다림).
  //     원문(phone_notifications)이 30일 뒤 지워지면 함께 지워진다(CASCADE). candidate_id = 이 알림으로 만든·이은 후보, closed_at = 「확인」으로 닫은 물음,
  //     reminded_at = 다시 알림(E)을 보낸 때.
  // 되돌리기: DROP TABLE notify_reads; DROP TABLE notify_rooms; PRAGMA user_version = 47; (옛 core 는 이 표를 모른 채 돈다 — 가계부는 그대로)
  `
  CREATE TABLE notify_rooms (
    id         INTEGER PRIMARY KEY,
    app        TEXT NOT NULL,
    room_key   TEXT NOT NULL,
    name       TEXT NOT NULL,
    is_group   INTEGER NOT NULL DEFAULT 0,
    muted      INTEGER NOT NULL DEFAULT 0,
    received   INTEGER NOT NULL DEFAULT 0,
    accepted   INTEGER NOT NULL DEFAULT 0,
    dropped    INTEGER NOT NULL DEFAULT 0,
    voice_id   INTEGER,
    last_at    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (app, room_key)
  );
  CREATE TABLE notify_reads (
    notification_id INTEGER PRIMARY KEY REFERENCES phone_notifications(id) ON DELETE CASCADE,
    room_id      INTEGER REFERENCES notify_rooms(id) ON DELETE SET NULL,
    sender       TEXT NOT NULL DEFAULT '',
    kind         TEXT NOT NULL CHECK (kind IN ('pay', 'request', 'meeting', 'chat', 'notice', 'ad', 'security', 'expiry', 'other')),
    asks_me      INTEGER NOT NULL DEFAULT 0,
    due_date     TEXT,
    due_time     TEXT,
    amount       INTEGER,
    summary      TEXT NOT NULL DEFAULT '',
    by           TEXT NOT NULL CHECK (by IN ('rule', 'model', 'pending')),
    candidate_id INTEGER,
    closed_at    TEXT,
    reminded_at  TEXT,
    received_at  TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  );
  CREATE INDEX notify_reads_at ON notify_reads(received_at);
  CREATE INDEX notify_reads_room ON notify_reads(room_id, received_at);
  CREATE INDEX notify_reads_pending ON notify_reads(by) WHERE by = 'pending';
  `,
  // 49 — 「곧 끝나는 것」(O-65 F, phone-notify/expiries.ts): 체험 종료·정기 결제 갱신·서비스 종료·계좌 만기 안내를 한 줄씩.
  //   원문(30일)보다 오래 남아야 해서(석 달 뒤 만기도 있음) 따로 둔다 — notification_id 는 처음 알림 번호(원문이 지워져도 줄은 남음, FK 없음).
  //   key = 방 + 끝나는 날(날짜를 모르면 방 + 요약) — 같은 안내가 또 와도 한 줄. ledger_* = 가계부에서 같은 이름으로 다달이 나간 지출(있으면).
  //   status open → done(끝남·처리함) | dismissed(목록에서 뺌). reminded_at = 사흘 전 알림을 보낸 때.
  // 되돌리기: DROP TABLE notify_expiries; PRAGMA user_version = 48;
  `
  CREATE TABLE notify_expiries (
    id              INTEGER PRIMARY KEY,
    key             TEXT NOT NULL UNIQUE,
    title           TEXT NOT NULL,
    source          TEXT NOT NULL,
    ends_on         TEXT,
    notification_id INTEGER,
    ledger_memo     TEXT,
    ledger_amount   INTEGER,
    status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dismissed')),
    reminded_at     TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );
  CREATE INDEX notify_expiries_open ON notify_expiries(status, ends_on);
  `,
  // 50 — 예전에 따로 연 대화를 하나의 OTTO 대화로 합침(O-70, 사용자 「예전 대화 39개도 하나의 대화에 합쳐줘」).
  //   하나의 대화 = kv momo.thread(otto/line.ts 소식 줄). 그 kv 나 그 대화가 없으면 아무것도 하지 않는다(새 DB·시험 DB).
  //   합치는 대화: 지우지 않은(archived = 0) 다른 대화 전부. 빼는 것:
  //     - 지운 대화(archived = 1) — 사용자가 지운 것이라 되살리지 않는다.
  //     - 아직 끝나지 않은 계획 인터뷰의 대화(kv plan.interview.<id> 의 step 이 confirmed 가 아님) — 인터뷰가 그 대화의 말을
  //       모델 history·숫자 검사 재료로 읽어서(plan/interview.ts history·context), 옮기면 이어 할 때 앞 이야기를 잃는다.
  //   말(messages): thread_id 를 하나의 대화로, created_at 은 그대로(시간순으로 섞인다 — 같은 때 나눈 두 이야기는 번갈아 보이는 게 정직한 차례).
  //     meta.fromThread = {id, title, v: 50, bare?: 1(옛 meta 가 NULL)} — 웹이 「따로 나눴던 이야기 · 제목」 표시를 달고, 되돌리기가 읽는다.
  //   그 대화를 가리키던 승인·명령 기록(approvals·command_runs.thread_id)은 하나의 대화로, 알림 주소(notifications.url 의 thread=<id>)도
  //     하나의 대화로 바꾼다 — 「이 요청이 나온 대화 보기」·알림이 지운 대화(404) 대신 하나의 대화를 연다. 옛 값은 kv otto.merge.v50 에 적는다.
  //   비운 대화는 지운 것으로(archived = 1). 줄은 지우지 않는다.
  //   SQLite UPDATE 의 SET 식은 모두 옛 줄 값으로 계산된다(meta 의 fromThread.id 가 옛 thread_id).
  // 되돌리기: 아래 V50_UNDO(시험이 그대로 돌림).
  `
  CREATE TEMP TABLE v50_from AS
    SELECT t.id AS id, t.title AS title, m.value AS main
    FROM threads t JOIN kv m ON m.key = 'momo.thread'
    WHERE t.archived = 0 AND t.id <> m.value
      AND EXISTS (SELECT 1 FROM threads x WHERE x.id = m.value)
      AND NOT EXISTS (SELECT 1 FROM kv i WHERE i.key = 'plan.interview.' || t.id
                      AND (NOT json_valid(i.value) OR json_extract(i.value, '$.step') IS NOT 'confirmed'));
  INSERT INTO kv (key, value)
    SELECT 'otto.merge.v50', json_object(
      'main', (SELECT main FROM v50_from LIMIT 1),
      'at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      'threads', (SELECT json_group_array(json_object('id', id, 'title', title)) FROM v50_from),
      'approvals', (SELECT json_group_array(json_array(a.id, a.thread_id)) FROM approvals a WHERE a.thread_id IN (SELECT id FROM v50_from)),
      'runs', (SELECT json_group_array(json_array(r.id, r.thread_id)) FROM command_runs r WHERE r.thread_id IN (SELECT id FROM v50_from)),
      'notifications', (SELECT json_group_array(json_array(n.id, n.url)) FROM notifications n
                        WHERE EXISTS (SELECT 1 FROM v50_from f WHERE instr(n.url, 'thread=' || f.id) > 0)))
    WHERE EXISTS (SELECT 1 FROM v50_from);
  UPDATE messages SET
    meta = json_set(CASE WHEN meta IS NOT NULL AND json_valid(meta) THEN meta ELSE '{}' END, '$.fromThread',
      json(CASE WHEN meta IS NULL
        THEN json_object('id', thread_id, 'title', (SELECT title FROM v50_from f WHERE f.id = messages.thread_id), 'v', 50, 'bare', 1)
        ELSE json_object('id', thread_id, 'title', (SELECT title FROM v50_from f WHERE f.id = messages.thread_id), 'v', 50) END)),
    thread_id = (SELECT main FROM v50_from f WHERE f.id = messages.thread_id)
    WHERE thread_id IN (SELECT id FROM v50_from);
  UPDATE approvals SET thread_id = (SELECT main FROM v50_from f WHERE f.id = approvals.thread_id) WHERE thread_id IN (SELECT id FROM v50_from);
  UPDATE command_runs SET thread_id = (SELECT main FROM v50_from f WHERE f.id = command_runs.thread_id) WHERE thread_id IN (SELECT id FROM v50_from);
  UPDATE notifications SET url = (SELECT replace(notifications.url, 'thread=' || f.id, 'thread=' || f.main) FROM v50_from f WHERE instr(notifications.url, 'thread=' || f.id) > 0)
    WHERE EXISTS (SELECT 1 FROM v50_from f WHERE instr(notifications.url, 'thread=' || f.id) > 0);
  UPDATE threads SET archived = 1 WHERE id IN (SELECT id FROM v50_from);
  DROP TABLE temp.v50_from;
  `,
  // 51 — 세컨드 브레인 1단계(O-71): 자료 원본(sources)·조각(chunks)·낱말 찾기(chunks_fts)·벡터(chunk_vecs). docs/decisions.md O-71.
  //   sources = 들어온 자료 하나의 원본(불변). kind: heard(들은 대화)·talk(대화 정리)·meeting(회의록)·diary·memo·reading·share(폰 공유 본문)·
  //     video(영상 글)·notification(iPhone 알림)·chat(OTTO 대화 말). ref = 어디서 왔나(「표:번호」 또는 「video:<채널>/<파일>」) — 원래 줄이
  //     보존 기한으로 지워져도 여기 글은 남는다. hash = 글 해시: 같은 ref·같은 hash 는 다시 넣지 않는다(멱등). 원래 줄이 고쳐지면
  //     새 줄을 넣고 옛 줄은 status superseded(superseded_by) — 지우지 않고 닫는다. 원래 줄을 사용자가 지우면 status gone(조각·색인만 걷음).
  //     비밀 보관함(vault_items)은 넣지 않는다(사용자 결정).
  //   chunks = 원본을 나눈 조각 + 맥락 한 줄(context — Contextual Retrieval. 규칙으로 만든 줄이면 context_by 'rule', 모델이 쓰면 모델 id).
  //   chunks_fts = 조각의 색인 낱말(sources/text.ts indexTerms — 한글 두 글자씩, 내용 없는 FTS5). rowid = chunks.id. 조각을 지우면 트리거가 걷는다.
  //   chunk_vecs = 조각 임베딩(float32 리틀엔디언). model 이 바뀌면 다시 만든다.
  //   주제 페이지(pages·page_sources …)는 2단계 — 이 표들이 그 출처가 된다(page_sources → chunks.id).
  // 되돌리기: 아래 V51_UNDO(시험이 그대로 돌림) — 새 표 다섯과 kv sources.* 만 걷는다(원래 표는 건드리지 않았으므로 그것만으로 끝).
  //   공유 본문(kind share)은 이 표에만 있으니 되돌리면 그 본문은 사라진다(원래 공유 말은 messages 에 그대로).
  `
  CREATE TABLE sources (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL,
    ref           TEXT NOT NULL,
    url           TEXT,
    title         TEXT NOT NULL DEFAULT '',
    captured_at   TEXT NOT NULL,
    captured_via  TEXT NOT NULL DEFAULT '',
    text          TEXT NOT NULL,
    hash          TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'indexed', 'failed', 'superseded', 'gone')),
    lang          TEXT,
    meta          TEXT,
    superseded_by INTEGER REFERENCES sources(id),
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );
  CREATE UNIQUE INDEX sources_ref_hash ON sources(ref, hash);
  CREATE INDEX sources_live ON sources(ref) WHERE status NOT IN ('superseded', 'gone');
  CREATE INDEX sources_kind_at ON sources(kind, captured_at);
  CREATE INDEX sources_status ON sources(status);
  CREATE TABLE chunks (
    id          INTEGER PRIMARY KEY,
    source_id   INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    ord         INTEGER NOT NULL,
    text        TEXT NOT NULL,
    context     TEXT NOT NULL DEFAULT '',
    context_by  TEXT NOT NULL DEFAULT 'rule',
    token_count INTEGER NOT NULL DEFAULT 0,
    UNIQUE (source_id, ord)
  );
  CREATE VIRTUAL TABLE chunks_fts USING fts5(terms, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 0');
  CREATE TRIGGER chunks_fts_del AFTER DELETE ON chunks BEGIN
    DELETE FROM chunks_fts WHERE rowid = old.id;
  END;
  CREATE TABLE chunk_vecs (
    chunk_id INTEGER PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
    model    TEXT NOT NULL,
    dim      INTEGER NOT NULL,
    vec      BLOB NOT NULL
  );
  CREATE INDEX chunk_vecs_model ON chunk_vecs(model);
  `,
  // 52 — 세컨드 브레인 2단계(O-72): 주제 쪽(pages). 자료(sources·chunks)와 기억(memory_facts)·기록 표를 근거로 OTTO 가 쓰고 고치는 쪽.
  //   pages = 쪽 하나(kind person·project·topic·place·inbox). body_md 의 문장 끝 [c:조각 id]·[f:사실 id] 가 근거. user_lines = 사용자가 쓴 줄(밤 다시 쓰기가 그대로 둔다).
  //     seed_key = 씨앗 출처(「project:<id>」·「facts:<낱말>」·「voice:<id>」·「record:<앱>」·「travel:<id>」·「inbox」) — 씨앗 뿌리기를 다시 돌려도 늘지 않는다.
  //     status merged 면 merged_into 로 간다. dirty_at = 아직 다시 쓰지 않은 새 근거가 붙은 때(밤 다시 쓰기가 이것만 본다).
  //   page_aliases = 다른 이름(별칭으로 붙일 곳 찾기). norm = 소문자·공백 없앤 글.
  //   page_sources = 쪽 ↔ 근거. role attach(붙임 — state pending 이면 아직 다시 쓰지 않음, done 이면 반영, moved 면 사용자가 옮김) · cite(지금 본문이 가리키는 근거 — marker 「c:12」, anchor 「L3」 줄).
  //   page_links = 쪽 ↔ 쪽(relation 은 자유 글). page_revisions = 고칠 때마다 옛 본문 전체(by otto·user·seed, why = 근거 id JSON).
  //   corrections = 사용자가 고친 것(「그건 다른 주제야」 — 붙이기 판단 예시로 다시 씀). page_proposals = 새 쪽·합치기 제안(사용자가 받아야 생김 — 2단계는 스스로 합치지 않는다).
  //   page_records = 쪽 ↔ 기록 앱 묶음(app + filter JSON). 「기록」 칸은 이 묶음으로 코드가 센다(모델이 숫자를 쓰지 않는다).
  // 되돌리기: 아래 V52_UNDO(시험이 그대로 돌림) — 새 표 여덟과 kv pages.* 만 걷는다. 대화에 남긴 「받았어 — …」 줄(messages meta.pages)은 그대로 남는다.
  `
  CREATE TABLE pages (
    id           INTEGER PRIMARY KEY,
    kind         TEXT NOT NULL CHECK (kind IN ('person', 'project', 'topic', 'place', 'inbox')),
    title        TEXT NOT NULL,
    summary      TEXT NOT NULL DEFAULT '',
    body_md      TEXT NOT NULL DEFAULT '',
    user_lines   TEXT NOT NULL DEFAULT '[]',
    status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'merged')),
    merged_into  INTEGER REFERENCES pages(id),
    seed_key     TEXT,
    created_by   TEXT NOT NULL CHECK (created_by IN ('seed', 'otto', 'user')),
    dirty_at     TEXT,
    rewritten_at TEXT,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  );
  CREATE UNIQUE INDEX pages_seed ON pages(seed_key) WHERE seed_key IS NOT NULL;
  CREATE INDEX pages_dirty ON pages(dirty_at) WHERE dirty_at IS NOT NULL;
  CREATE TABLE page_aliases (
    page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    alias   TEXT NOT NULL,
    norm    TEXT NOT NULL,
    by      TEXT NOT NULL DEFAULT 'seed',
    PRIMARY KEY (page_id, norm)
  );
  CREATE INDEX page_aliases_norm ON page_aliases(norm);
  CREATE TABLE page_sources (
    id         INTEGER PRIMARY KEY,
    page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('attach', 'cite')),
    source_id  INTEGER REFERENCES sources(id) ON DELETE SET NULL,
    chunk_id   INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
    fact_id    INTEGER REFERENCES memory_facts(id) ON DELETE SET NULL,
    marker     TEXT,
    anchor     TEXT,
    state      TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done', 'moved')),
    by         TEXT NOT NULL DEFAULT 'rule',
    why        TEXT,
    created_at TEXT NOT NULL,
    done_at    TEXT
  );
  CREATE INDEX page_sources_page ON page_sources(page_id, role, state);
  CREATE INDEX page_sources_source ON page_sources(source_id);
  CREATE INDEX page_sources_fact ON page_sources(fact_id);
  CREATE TABLE page_links (
    from_page  INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    to_page    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    relation   TEXT NOT NULL DEFAULT '',
    by         TEXT NOT NULL DEFAULT 'otto',
    created_at TEXT NOT NULL,
    PRIMARY KEY (from_page, to_page)
  );
  CREATE TABLE page_revisions (
    id           INTEGER PRIMARY KEY,
    page_id      INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    by           TEXT NOT NULL CHECK (by IN ('otto', 'user', 'seed')),
    why          TEXT NOT NULL DEFAULT '{}',
    changes      TEXT NOT NULL DEFAULT '[]',
    prev_summary TEXT NOT NULL DEFAULT '',
    prev_body    TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL
  );
  CREATE INDEX page_revisions_page ON page_revisions(page_id, id);
  CREATE TABLE corrections (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL CHECK (kind IN ('move', 'detach', 'note')),
    source_id  INTEGER REFERENCES sources(id) ON DELETE SET NULL,
    fact_id    INTEGER REFERENCES memory_facts(id) ON DELETE SET NULL,
    from_page  INTEGER REFERENCES pages(id) ON DELETE SET NULL,
    to_page    INTEGER REFERENCES pages(id) ON DELETE SET NULL,
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE page_proposals (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('new', 'merge')),
    title         TEXT NOT NULL DEFAULT '',
    page_kind     TEXT,
    page_id       INTEGER REFERENCES pages(id) ON DELETE CASCADE,
    other_page_id INTEGER REFERENCES pages(id) ON DELETE CASCADE,
    reason        TEXT NOT NULL DEFAULT '',
    source_ids    TEXT NOT NULL DEFAULT '[]',
    status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
    created_at    TEXT NOT NULL,
    decided_at    TEXT
  );
  CREATE INDEX page_proposals_open ON page_proposals(status);
  CREATE TABLE page_records (
    id         INTEGER PRIMARY KEY,
    page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    app        TEXT NOT NULL,
    filter     TEXT NOT NULL DEFAULT '{}',
    added_by   TEXT NOT NULL DEFAULT 'seed' CHECK (added_by IN ('seed', 'otto', 'user')),
    created_at TEXT NOT NULL,
    UNIQUE (page_id, app, filter)
  );
  CREATE INDEX page_records_app ON page_records(app);
  `,
  // 53 — 세컨드 브레인 3단계(O-74): 점검·합치기·지표.
  //   merge_log = 사용자가 받은 합치기 하나(keep_page 가 gone_page 를 품음). snapshot = 되돌리기에 쓰는 것(옮긴 붙임 id·옛 state, 더한 별칭 norm,
  //     옮긴 기록 묶음 id, 바꾼 잇기 옛 줄, 두 쪽의 옛 상태·본문). undone_at 이 있으면 되돌린 합치기(잘못 합친 비율 = 되돌림 / 합치기).
  //   page_lint = 밤 점검이 찾은 것(no_sources·broken_link·duplicate·stale·gone_cite·past_pileup). 같은 (kind, page_id, other_page_id) 는 한 줄 —
  //     다시 찾으면 last_at 만, 안 보이면 resolved. duplicate 의 verdict = 모델 확인(same·different — 다시 묻지 않음).
  //   fact_sources = 기억 사실 ↔ 근거 자료(대화 말 등). memory_facts.source_type·source_id(출처 종류 글·대화 id)는 그대로 두고 따로 잇는다.
  //   brain_metrics = 하루 하나 지표 사본(day → JSON).
  // 되돌리기: 아래 V53_UNDO(시험이 그대로 돌림) — 새 표 넷과 kv pages.lint·cluster·metrics·hints·factsrc 만 걷는다.
  //   합친 쪽은 v52 꼴(status merged · merged_into) 그대로라 옛 core 가 읽는다(되돌리려면 V53_UNDO 전에 merge 되돌리기를 먼저).
  `
  CREATE TABLE merge_log (
    id          INTEGER PRIMARY KEY,
    proposal_id INTEGER REFERENCES page_proposals(id) ON DELETE SET NULL,
    keep_page   INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    gone_page   INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    snapshot    TEXT NOT NULL DEFAULT '{}',
    by          TEXT NOT NULL DEFAULT 'user',
    created_at  TEXT NOT NULL,
    undone_at   TEXT
  );
  CREATE INDEX merge_log_keep ON merge_log(keep_page);
  CREATE INDEX merge_log_gone ON merge_log(gone_page);
  CREATE TABLE page_lint (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('no_sources', 'broken_link', 'duplicate', 'stale', 'gone_cite', 'past_pileup')),
    page_id       INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    other_page_id INTEGER REFERENCES pages(id) ON DELETE CASCADE,
    detail        TEXT NOT NULL DEFAULT '{}',
    verdict       TEXT CHECK (verdict IN ('same', 'different')),
    status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    first_at      TEXT NOT NULL,
    last_at       TEXT NOT NULL,
    resolved_at   TEXT
  );
  CREATE INDEX page_lint_key ON page_lint(kind, page_id, other_page_id);
  CREATE INDEX page_lint_open ON page_lint(status, kind);
  CREATE TABLE fact_sources (
    fact_id    INTEGER NOT NULL REFERENCES memory_facts(id) ON DELETE CASCADE,
    source_id  INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    how        TEXT NOT NULL,
    score      REAL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (fact_id, source_id)
  );
  CREATE INDEX fact_sources_source ON fact_sources(source_id);
  CREATE TABLE brain_metrics (
    day        TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
  // v54: 바깥 에이전트 OAuth(O-75 — claude.ai 커넥터·Muse 같은 원격 MCP 클라이언트가 동의 화면을 거쳐 토큰을 받는다).
  //   mcp_oauth_clients = 동적 등록(RFC 7591)한 공개 클라이언트(client_secret 없음 — token_endpoint_auth_method none). redirect_uris 는 JSON 배열.
  //   mcp_oauth_codes = 인가 코드(sha256 해시만, 60초, 한 번만 — used_at·그때 낸 grant_id: 다시 쓰이면 그 허가를 끊는다). code_challenge 는 PKCE S256 값.
  //   mcp_oauth_grants = 사용자가 동의한 허가 하나(설정 화면 「외부 도구」 목록에 보임). 접근 토큰·갱신 토큰은 해시만 —
  //     갱신하면 둘 다 바뀌고(회전) 옛 갱신 토큰 해시는 prev_refresh_hash 에 남겨, 다시 쓰이면 그 허가를 통째로 끊는다(재사용 감지).
  //     다만 회전 뒤 30초 안(rotated_at)에 옛 것이 다시 오면 같은 앱이 동시에 갱신한 것으로 보고 새 쌍을 하나 더 준다 —
  //     먼저 준 쌍은 alt_access_hash·alt_refresh_hash 로 같이 살려 둔다(다음 회전 때 걷음).
  //   kv mcp.tokens(설정 화면 토큰)는 그대로 — 그 줄의 scope 칸(read|write)은 JSON 안이라 표를 바꾸지 않는다.
  // 되돌리기: 아래 V54_UNDO(시험이 그대로 돌림) — 새 표 셋을 걷는다. kv mcp.tokens 의 scope 칸은 옛 core 가 무시한다(모두 읽기만으로 돈다).
  `
  CREATE TABLE mcp_oauth_clients (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    client_uri    TEXT,
    created_at    TEXT NOT NULL,
    last_used_at  TEXT
  );
  CREATE TABLE mcp_oauth_codes (
    code_hash      TEXT PRIMARY KEY,
    client_id      TEXT NOT NULL REFERENCES mcp_oauth_clients(id) ON DELETE CASCADE,
    redirect_uri   TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    scope          TEXT NOT NULL CHECK (scope IN ('read', 'write')),
    resource       TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    expires_at     TEXT NOT NULL,
    used_at        TEXT,
    grant_id       TEXT
  );
  CREATE TABLE mcp_oauth_grants (
    id                 TEXT PRIMARY KEY,
    client_id          TEXT NOT NULL REFERENCES mcp_oauth_clients(id) ON DELETE CASCADE,
    scope              TEXT NOT NULL CHECK (scope IN ('read', 'write')),
    resource           TEXT NOT NULL,
    access_hash        TEXT NOT NULL,
    access_expires_at  TEXT NOT NULL,
    refresh_hash       TEXT NOT NULL,
    refresh_expires_at TEXT NOT NULL,
    prev_refresh_hash  TEXT,
    rotated_at         TEXT,
    alt_access_hash    TEXT,
    alt_refresh_hash   TEXT,
    created_at         TEXT NOT NULL,
    last_used_at       TEXT,
    revoked_at         TEXT,
    revoked_why        TEXT
  );
  CREATE UNIQUE INDEX mcp_oauth_grants_access ON mcp_oauth_grants(access_hash);
  CREATE UNIQUE INDEX mcp_oauth_grants_refresh ON mcp_oauth_grants(refresh_hash);
  CREATE INDEX mcp_oauth_grants_prev ON mcp_oauth_grants(prev_refresh_hash);
  CREATE INDEX mcp_oauth_grants_alt_access ON mcp_oauth_grants(alt_access_hash);
  CREATE INDEX mcp_oauth_grants_alt_refresh ON mcp_oauth_grants(alt_refresh_hash);
  `,
];

/** v54 되돌리기(O-75) — 바깥 에이전트 OAuth 표 셋을 걷는다. kv mcp.tokens 의 scope 칸은 그대로(옛 core 는 모두 읽기만으로 돈다) */
export const V54_UNDO = `
  DROP TABLE IF EXISTS mcp_oauth_grants;
  DROP TABLE IF EXISTS mcp_oauth_codes;
  DROP TABLE IF EXISTS mcp_oauth_clients;
  PRAGMA user_version = 53;
`;

/** v53 되돌리기(O-74) — 점검·합치기 기록·사실 근거·지표 표를 걷는다. 합친 쪽(pages status merged)은 v52 꼴이라 그대로 둔다 */
export const V53_UNDO = `
  DROP TABLE IF EXISTS brain_metrics;
  DROP TABLE IF EXISTS fact_sources;
  DROP TABLE IF EXISTS page_lint;
  DROP TABLE IF EXISTS merge_log;
  DELETE FROM kv WHERE key LIKE 'pages.lint%' OR key LIKE 'pages.cluster%' OR key LIKE 'pages.metrics%' OR key LIKE 'pages.hints%' OR key LIKE 'pages.factsrc%';
  PRAGMA user_version = 52;
`;

/** v52 되돌리기(O-72) — 주제 쪽 표들을 걷는다. 원래 표·자료 표는 v52 가 건드리지 않았다 */
export const V52_UNDO = `
  DROP TABLE IF EXISTS page_records;
  DROP TABLE IF EXISTS page_proposals;
  DROP TABLE IF EXISTS corrections;
  DROP TABLE IF EXISTS page_revisions;
  DROP TABLE IF EXISTS page_links;
  DROP TABLE IF EXISTS page_sources;
  DROP TABLE IF EXISTS page_aliases;
  DROP TABLE IF EXISTS pages;
  DELETE FROM kv WHERE key LIKE 'pages.%';
  PRAGMA user_version = 51;
`;

/** v51 되돌리기(O-71) — 자료 표들을 걷는다. 원래 표(기록·들은 것·대화)는 v51 이 건드리지 않았다 */
export const V51_UNDO = `
  DROP TRIGGER IF EXISTS chunks_fts_del;
  DROP TABLE IF EXISTS chunk_vecs;
  DROP TABLE IF EXISTS chunks_fts;
  DROP TABLE IF EXISTS chunks;
  DROP TABLE IF EXISTS sources;
  DELETE FROM kv WHERE key LIKE 'sources.%';
  PRAGMA user_version = 50;
`;

/**
 * v50 되돌리기(O-70) — 옮긴 말을 옛 대화로(meta.fromThread 를 걷고, 옛 meta 가 NULL 이면 NULL), 그 대화들을 다시 살리고,
 * 승인·명령 기록·알림 주소를 kv otto.merge.v50 에 적힌 옛 값으로. 합친 뒤 하나의 대화에 새로 생긴 말은 그대로 남는다.
 */
export const V50_UNDO = `
  UPDATE messages SET thread_id = json_extract(meta, '$.fromThread.id'),
    meta = CASE WHEN json_extract(meta, '$.fromThread.bare') = 1 THEN NULL ELSE json_remove(meta, '$.fromThread') END
    WHERE json_valid(meta) AND json_extract(meta, '$.fromThread.v') = 50;
  UPDATE threads SET archived = 0
    WHERE id IN (SELECT json_extract(e.value, '$.id') FROM kv, json_each(kv.value, '$.threads') e WHERE kv.key = 'otto.merge.v50');
  UPDATE approvals SET thread_id = (SELECT json_extract(e.value, '$[1]') FROM kv, json_each(kv.value, '$.approvals') e
      WHERE kv.key = 'otto.merge.v50' AND json_extract(e.value, '$[0]') = approvals.id)
    WHERE id IN (SELECT json_extract(e.value, '$[0]') FROM kv, json_each(kv.value, '$.approvals') e WHERE kv.key = 'otto.merge.v50');
  UPDATE command_runs SET thread_id = (SELECT json_extract(e.value, '$[1]') FROM kv, json_each(kv.value, '$.runs') e
      WHERE kv.key = 'otto.merge.v50' AND json_extract(e.value, '$[0]') = command_runs.id)
    WHERE id IN (SELECT json_extract(e.value, '$[0]') FROM kv, json_each(kv.value, '$.runs') e WHERE kv.key = 'otto.merge.v50');
  UPDATE notifications SET url = (SELECT json_extract(e.value, '$[1]') FROM kv, json_each(kv.value, '$.notifications') e
      WHERE kv.key = 'otto.merge.v50' AND json_extract(e.value, '$[0]') = notifications.id)
    WHERE id IN (SELECT json_extract(e.value, '$[0]') FROM kv, json_each(kv.value, '$.notifications') e WHERE kv.key = 'otto.merge.v50');
  DELETE FROM kv WHERE key = 'otto.merge.v50';
  PRAGMA user_version = 49;
`;

/**
 * v46 되돌리기(O-64) — 액션 앱을 되살리고, 합치며 만든 줄을 지우고, 회의록 줄의 actions 값·칸·표시를 걷고 옛 이름으로.
 * 회의록 앱이 합친 뒤 고친 다른 칸은 그대로 남는다(옛 core 도 그 칸들을 안다).
 */
export const V46_UNDO = `
  UPDATE custom_apps SET archived_at = NULL
    WHERE id IN (SELECT json_extract(spec_json, '$.merged.actionsApp') FROM custom_apps WHERE json_extract(spec_json, '$.merged.v') = 46);
  DELETE FROM custom_rows WHERE ext_id LIKE 'merge-v46:%'
    AND app_id IN (SELECT id FROM custom_apps WHERE json_extract(spec_json, '$.merged.v') = 46);
  UPDATE custom_rows SET data_json = json_remove(data_json, '$.actions')
    WHERE app_id IN (SELECT id FROM custom_apps WHERE json_extract(spec_json, '$.merged.v') = 46);
  UPDATE custom_apps SET name = json_extract(spec_json, '$.merged.from'),
    spec_json = json_remove(
      json_set(spec_json, '$.cols', json((SELECT json_group_array(json(c.value) ORDER BY c.key) FROM json_each(custom_apps.spec_json, '$.cols') c WHERE json_extract(c.value, '$.key') <> 'actions'))),
      '$.merged', '$.meeting')
    WHERE json_extract(spec_json, '$.merged.v') = 46;
  PRAGMA user_version = 45;
`;

/** 모모에서 글자 그대로 옮긴 마이그레이션 수(1~26). OTTO 표는 그 뒤에 이어 붙는다 */
export const MOMO_MIGRATIONS = 26;

export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

/** 마지막까지 올린다 */
export function migrate(db: DatabaseSync): void {
  migrateTo(db, MIGRATIONS.length);
}

/** 표 구조를 version 까지만 올린다(이미 그 이상이면 그대로). 합성 모모 DB(v25)나 중간 버전에서 이어 오르는 시험에 쓴다. */
export function migrateTo(db: DatabaseSync, version: number): void {
  if (!Number.isInteger(version) || version < 0 || version > MIGRATIONS.length) throw new Error(`없는 마이그레이션 버전: ${version}`);
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = row.user_version; v < version; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}

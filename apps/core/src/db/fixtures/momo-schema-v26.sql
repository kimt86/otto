CREATE INDEX approvals_status ON approvals(status, created_at);

CREATE INDEX approvals_thread ON approvals(thread_id, created_at);

CREATE INDEX aside_chats_session ON aside_chats(aside_id);

CREATE INDEX aside_chats_updated ON aside_chats(updated_at);

CREATE INDEX aside_messages_chat ON aside_messages(chat_id, id);

CREATE INDEX aside_script_runs_script ON aside_script_runs(script_id, id);

CREATE INDEX cc_notes_cwd ON cc_notes(host, cwd);

CREATE INDEX cc_notes_session ON cc_notes(host, session_id);

CREATE INDEX cc_sessions_pane ON cc_sessions(host, pane);

CREATE INDEX cc_sessions_updated ON cc_sessions(updated_at);

CREATE INDEX cc_timeline_session ON cc_timeline(host, session_id, id);

CREATE INDEX cc_tokens_at ON cc_tokens(at);

CREATE INDEX listen_conversations_started ON listen_conversations(started_at);

CREATE INDEX listen_conversations_status ON listen_conversations(status, device_id);

CREATE INDEX listen_locations_at ON listen_locations(at);

CREATE INDEX listen_segments_conv ON listen_segments(conversation_id, start_at);

CREATE INDEX listen_songs_at ON listen_songs(at);

CREATE INDEX listen_sounds_minute ON listen_sounds(minute_at);

CREATE INDEX listen_suggestions_created ON listen_suggestions(created_at);

CREATE INDEX listen_suggestions_score ON listen_suggestions(score, created_at);

CREATE INDEX listen_talk_summaries_ended ON listen_talk_summaries(ended_at);

CREATE INDEX memory_facts_open ON memory_facts(valid_to, kind);

CREATE INDEX messages_thread ON messages(thread_id, created_at);

CREATE INDEX momo_shifts_thread ON momo_shifts(thread_id, id);

CREATE INDEX org_log_task ON org_log(task_id, id);

CREATE INDEX org_task_sessions_task ON org_task_sessions(task_id);

CREATE INDEX org_tasks_lead ON org_tasks(lead_id, status);

CREATE TABLE "approvals" (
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

CREATE TABLE "listen_suggestions" (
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
  , account TEXT, source TEXT NOT NULL DEFAULT 'momo', synced_at TEXT);

CREATE TABLE aside_kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

CREATE TABLE aside_master_messages (
    id         INTEGER PRIMARY KEY,
    role       TEXT NOT NULL CHECK (role IN ('me', 'master', 'tool', 'event')),
    text       TEXT NOT NULL DEFAULT '',
    data       TEXT,
    created_at TEXT NOT NULL
  );

CREATE TABLE aside_messages (
    id         INTEGER PRIMARY KEY,
    chat_id    TEXT NOT NULL REFERENCES aside_chats(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('me', 'aside')),
    kind       TEXT NOT NULL DEFAULT 'say' CHECK (kind IN ('say', 'steer', 'answer', 'error', 'stopped')),
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL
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

CREATE TABLE aside_scripts (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    code       TEXT NOT NULL,
    chat_id    TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  , account TEXT);

CREATE TABLE audit_log (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    ts     TEXT NOT NULL,
    actor  TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    detail TEXT NOT NULL
  );

CREATE TABLE cc_limit_samples (
    account    TEXT NOT NULL,
    at         TEXT NOT NULL,
    percent    REAL NOT NULL,
    resets_at  TEXT NOT NULL,
    seen_at    TEXT NOT NULL,
    cur        INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (account, at)
  );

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

CREATE TABLE cc_sessions (
    host       TEXT NOT NULL,
    session_id TEXT NOT NULL,
    pane       TEXT,
    state      TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    data       TEXT NOT NULL, hidden_at TEXT, task_line TEXT, task_line_at TEXT, situation TEXT,
    PRIMARY KEY (host, session_id)
  );

CREATE TABLE cc_status_summaries (
    host       TEXT NOT NULL,
    path       TEXT NOT NULL,
    mtime      TEXT NOT NULL,
    lines      TEXT NOT NULL,
    at         TEXT NOT NULL,
    PRIMARY KEY (host, path)
  );

CREATE TABLE cc_timeline (
    id         INTEGER PRIMARY KEY,
    host       TEXT NOT NULL,
    session_id TEXT NOT NULL,
    at         TEXT NOT NULL,
    title      TEXT NOT NULL,
    detail     TEXT
  );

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

CREATE TABLE events (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    ts   TEXT NOT NULL,
    type TEXT NOT NULL,
    data TEXT NOT NULL
  );

CREATE TABLE kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

CREATE TABLE listen_conversations (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id  TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at   TEXT NOT NULL,
    status     TEXT NOT NULL,
    closed_at  TEXT,
    segments   INTEGER NOT NULL DEFAULT 0,
    chars      INTEGER NOT NULL DEFAULT 0
  , decision TEXT, decided_by TEXT, decision_rule TEXT, decision_reason TEXT, decided_at TEXT, label TEXT, labeled_at TEXT);

CREATE TABLE listen_locations (
    id         INTEGER PRIMARY KEY,
    device_id  TEXT NOT NULL,
    at         TEXT NOT NULL,
    lat        REAL NOT NULL,
    lon        REAL NOT NULL,
    acc        REAL,
    speed      REAL
  );

CREATE TABLE listen_place_names (
    key        TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );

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

CREATE TABLE listen_songs (
    id         INTEGER PRIMARY KEY,
    device_id  TEXT NOT NULL,
    at         TEXT NOT NULL,
    artist     TEXT NOT NULL,
    title      TEXT NOT NULL,
    album      TEXT,
    link       TEXT
  );

CREATE TABLE listen_sounds (
    id         INTEGER PRIMARY KEY,
    device_id  TEXT NOT NULL,
    minute_at  TEXT NOT NULL,
    windows    INTEGER NOT NULL,
    main       TEXT NOT NULL,
    groups     TEXT NOT NULL,
    top        TEXT NOT NULL
  );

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
  , insights TEXT, insights_attempts INTEGER NOT NULL DEFAULT 0);

CREATE TABLE memory_digests (
    day        TEXT PRIMARY KEY,
    text       TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    through_at TEXT
  );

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

CREATE TABLE org_log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES org_tasks(id),
    lead_id TEXT,
    at      TEXT NOT NULL,
    actor   TEXT NOT NULL,
    kind    TEXT NOT NULL,
    text    TEXT NOT NULL
  );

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

CREATE TABLE push_subscriptions (
    endpoint   TEXT PRIMARY KEY,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    label      TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_ok_at TEXT,
    failures   INTEGER NOT NULL DEFAULT 0
  );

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

CREATE TABLE sqlite_sequence(name,seq);

CREATE TABLE threads (
    id                  TEXT PRIMARY KEY,
    title               TEXT NOT NULL DEFAULT '',
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    sdk_session_id      TEXT NOT NULL,
    sdk_session_started INTEGER NOT NULL DEFAULT 0,
    archived            INTEGER NOT NULL DEFAULT 0
  );

// 자료 모으기(O-71) — 원래 표·폴더에서 바뀐 것만 sources 로 옮긴다. 모델 없이, 멱등(같은 글은 다시 넣지 않음).
// i18n-ignore-file — 자료 글 머리(「화자 1」 등)는 찾기·모델이 읽는 글
//   종류마다 바뀐 때 칸(updated_at 등)으로 kv sources.cursor.<종류> 뒤만 읽는다. 처음엔 전부(뒤채움).
//   - heard: 들은 대화(listen_conversations, status closed·decision keep) — 그 대화의 받아쓴 줄(listen_segments)을 「[시:분] 화자 N: 글」로.
//     원래 줄은 보존 기한(OTTO_RETENTION_DELETE)으로 지워질 수 있다 — 여기 글은 남는다(사용자 결정: 지워지기 전에 넣기).
//     나중에 discard 로 바뀌면 gone.
//   - talk: 대화 정리(listen_talk_summaries 요약 + 통찰 points·결정·할 일·질문).
//   - meeting: 회의록 앱 줄(custom_rows — 보관 안 한 「회의록」 앱).
//   - diary·memo·reading: 기록 표. 사용자가 지운 줄은 gone.
//   - video: 영상 글 폴더(~/video-blog/<채널>/*.md). 파일이 없어지면 gone.
//   - notification: iPhone 알림(30일 보존 전에). 인증번호·OTP 알림은 넣지 않는다(쓸모없고 민감).
//   - chat: OTTO 대화의 말(지우지 않은 대화, 끝난 말만 — 주제 쪽 알림 줄 meta.pageNote 는 뺌). 대화를 지우면 gone.
//   - ledger·workout·meal·travel·record: 기록 앱(O-72, collect-records.ts).
//   - share 는 공유가 올 때 share 서비스가 직접 넣는다(sources/share-body.ts).
//   비밀 보관함(vault_items)은 읽지 않는다.
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { splitFront } from "../videos/library.ts";
import { collectRecords } from "./collect-records.ts";
import type { SourceInput, SourceKind, SourceStore } from "./store.ts";

type Row = Record<string, unknown>;
const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const arr = (v: unknown): string[] => {
  try {
    const x = JSON.parse(s(v) || "[]") as unknown;
    return Array.isArray(x) ? x.map((y) => s(y)).filter(Boolean) : [];
  } catch {
    return [];
  }
};

export interface CollectOptions {
  /** 영상 글 폴더(없으면 영상은 건너뜀) */
  videoDir?: string | null;
  /** 한국 시각 시:분(들은 대화 줄 머리) */
  hm?: (iso: string) => string;
}

export interface CollectReport {
  added: Partial<Record<SourceKind, number>>;
  gone: number;
  ms: number;
}

const OTP = /인증\s*번호|인증\s*코드|verification code|OTP|일회용\s*비밀번호|보안\s*코드/i;

const defaultHm = (iso: string) => {
  const d = new Date(Date.parse(iso) + 9 * 3600_000);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(11, 16);
};

const hasTable = (db: DatabaseSync, name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

/** 한 번 훑기: 바뀐 것 넣기 + 사라진 것 gone */
export function collectOnce(store: SourceStore, o: CollectOptions = {}): CollectReport {
  const t0 = Date.now();
  const db = store.db;
  const added: Partial<Record<SourceKind, number>> = {};
  const put = (i: SourceInput) => {
    if (!i.text.trim()) return;
    if (store.put(i).created) added[i.kind] = (added[i.kind] ?? 0) + 1;
  };
  const cursor = (name: string, run: (since: string) => string | null) => {
    const key = `sources.cursor.${name}`;
    const next = run(store.getKv(key) ?? "");
    if (next) store.setKv(key, next);
  };
  const hm = o.hm ?? defaultHm;
  let gone = 0;
  const goneWhere = (kindPrefix: string, missing: (ref: string) => boolean) => {
    for (const x of store.liveByRefPrefix(kindPrefix)) {
      if (!missing(x.ref)) continue;
      store.markGone(x.id);
      gone++;
    }
  };
  const idOf = (ref: string) => Number(ref.slice(ref.indexOf(":") + 1));

  // 들은 대화
  if (hasTable(db, "listen_conversations"))
    cursor("heard", (since) => {
      const rows = db
        .prepare(
          "SELECT id, started_at, ended_at, decision, label, max(COALESCE(closed_at, ''), COALESCE(decided_at, ''), COALESCE(labeled_at, '')) AS changed FROM listen_conversations WHERE status = 'closed' AND max(COALESCE(closed_at, ''), COALESCE(decided_at, ''), COALESCE(labeled_at, '')) > ? ORDER BY changed",
        )
        .all(since) as Row[];
      const segs = db.prepare("SELECT start_at, speaker, text FROM listen_segments WHERE conversation_id = ? ORDER BY start_at, id");
      let last: string | null = null;
      for (const r of rows) {
        last = s(r.changed);
        const ref = `listen_conversations:${s(r.id)}`;
        if (r.decision !== "keep") {
          goneWhere(ref, (x) => x === ref);
          continue;
        }
        const lines = (segs.all(Number(r.id)) as Row[]).map((g) => `[${hm(s(g.start_at))}] ${g.speaker ? `화자 ${s(g.speaker)}: ` : ""}${s(g.text).trim()}`);
        if (!lines.length) continue; // 보존 기한으로 이미 지워진 대화 — 있던 자료는 그대로 둔다
        const title = s(r.label) || `${hm(s(r.started_at))}–${hm(s(r.ended_at))} 대화`;
        put({ kind: "heard", ref, title, capturedAt: s(r.started_at), via: "g2", text: lines.join("\n"), meta: { endedAt: s(r.ended_at) } });
      }
      return last;
    });

  // 대화 정리
  if (hasTable(db, "listen_talk_summaries"))
    cursor("talk", (since) => {
      const rows = db.prepare("SELECT * FROM listen_talk_summaries WHERE summary IS NOT NULL AND updated_at > ? ORDER BY updated_at").all(since) as Row[];
      let last: string | null = null;
      for (const r of rows) {
        last = s(r.updated_at);
        const parts = [s(r.summary).trim()];
        try {
          const ins = JSON.parse(s(r.insights) || "{}") as { points?: { text?: string }[]; decisions?: unknown[]; todos?: unknown[]; questions?: unknown[] };
          const line = (x: unknown) => (typeof x === "string" ? x : x && typeof x === "object" && "text" in x ? s((x as { text: unknown }).text) : "");
          for (const [h, xs] of [["", ins.points], ["결정: ", ins.decisions], ["할 일: ", ins.todos], ["질문: ", ins.questions]] as const)
            for (const x of xs ?? []) if (line(x)) parts.push(`- ${h}${line(x)}`);
        } catch {
          /* 통찰이 깨졌으면 요약만 */
        }
        put({ kind: "talk", ref: `listen_talk_summaries:${s(r.first_conversation_id)}`, title: s(r.summary).slice(0, 60), capturedAt: s(r.started_at), via: "g2", text: parts.join("\n"), meta: { lastConversation: Number(r.last_conversation_id), endedAt: s(r.ended_at) } });
      }
      return last;
    });

  // 회의록 앱 줄
  if (hasTable(db, "custom_rows")) {
    const apps = db.prepare("SELECT id, spec_json FROM custom_apps WHERE archived_at IS NULL AND (name = '회의록' OR json_extract(spec_json, '$.meeting') = 1)").all() as Row[];
    for (const a of apps) {
      let cols: { key: string; header: string }[] = [];
      try {
        cols = (JSON.parse(s(a.spec_json)) as { cols?: { key: string; header: string }[] }).cols ?? [];
      } catch {
        /* 칸 없음 */
      }
      cursor(`meeting.${s(a.id)}`, (since) => {
        const rows = db.prepare("SELECT * FROM custom_rows WHERE app_id = ? AND updated_at > ? ORDER BY updated_at").all(Number(a.id), since) as Row[];
        let last: string | null = null;
        for (const r of rows) {
          last = s(r.updated_at);
          let data: Record<string, unknown> = {};
          try {
            data = JSON.parse(s(r.data_json)) as Record<string, unknown>;
          } catch {
            /* 빈 줄 */
          }
          const val = (v: unknown): string => (Array.isArray(v) ? v.map(val).join(", ") : v && typeof v === "object" ? JSON.stringify(v) : s(v));
          const lines = cols.filter((c) => c.key !== "date" && val(data[c.key]).trim()).map((c) => `${c.header}: ${val(data[c.key]).trim()}`);
          const title = val(data.title) || "회의";
          put({ kind: "meeting", ref: `custom_rows:${s(r.id)}`, title, capturedAt: s(r.date) || s(r.created_at), via: "records", text: lines.join("\n"), meta: { app: Number(a.id) } });
        }
        return last;
      });
    }
    const has = db.prepare("SELECT 1 FROM custom_rows r JOIN custom_apps a ON a.id = r.app_id WHERE r.id = ? AND a.archived_at IS NULL");
    goneWhere("custom_rows:", (ref) => !has.get(idOf(ref)));
  }

  // 기록: 일기·메모·독서
  const records: { kind: SourceKind; table: string; build: (r: Row) => Omit<SourceInput, "kind" | "ref"> }[] = [
    {
      kind: "diary",
      table: "rec_diary",
      build: (r) => ({
        title: s(r.title),
        capturedAt: s(r.date),
        via: "records",
        text: [s(r.title), s(r.body_md), s(r.place) && `장소: ${s(r.place)}`, arr(r.people).length ? `사람: ${arr(r.people).join(", ")}` : "", arr(r.tags).length ? `태그: ${arr(r.tags).join(", ")}` : "", s(r.mood) && `기분: ${s(r.mood)}`, s(r.weather) && `날씨: ${s(r.weather)}`].filter(Boolean).join("\n"),
      }),
    },
    {
      kind: "memo",
      table: "rec_memo",
      build: (r) => ({ title: s(r.title), capturedAt: s(r.date) || s(r.created_at), via: "records", text: [s(r.title), s(r.body_md), arr(r.tags).length ? `태그: ${arr(r.tags).join(", ")}` : ""].filter(Boolean).join("\n") }),
    },
    {
      kind: "reading",
      table: "rec_reading",
      build: (r) => ({
        title: s(r.title),
        url: s(r.link) || null,
        capturedAt: s(r.started) || s(r.finished) || s(r.created_at),
        via: "records",
        text: [`${s(r.title)}${s(r.author) ? ` — ${s(r.author)}` : ""}`, s(r.status) && `상태: ${s(r.status)}`, r.rating ? `별점: ${s(r.rating)}` : "", s(r.note)].filter(Boolean).join("\n"),
      }),
    },
  ];
  for (const rec of records) {
    if (!hasTable(db, rec.table)) continue;
    cursor(rec.kind, (since) => {
      const rows = db.prepare(`SELECT * FROM ${rec.table} WHERE updated_at > ? ORDER BY updated_at`).all(since) as Row[];
      let last: string | null = null;
      for (const r of rows) {
        last = s(r.updated_at);
        put({ kind: rec.kind, ref: `${rec.table}:${s(r.id)}`, ...rec.build(r) });
      }
      return last;
    });
    const has = db.prepare(`SELECT 1 FROM ${rec.table} WHERE id = ?`);
    goneWhere(`${rec.table}:`, (ref) => !has.get(idOf(ref)));
  }

  // 기록 앱(O-72): 가계부 하루·운동 한 번 묶음 글, 식사·여행·사용자 앱 줄(collect-records.ts)
  collectRecords(db, store, { put, gone: (ref) => goneWhere(ref, (x) => x === ref), cursor, goneWhere });

  // iPhone 알림
  if (hasTable(db, "phone_notifications"))
    cursor("notification", (since) => {
      const rows = db.prepare("SELECT * FROM phone_notifications WHERE created_at > ? ORDER BY created_at").all(since) as Row[];
      let last: string | null = null;
      for (const r of rows) {
        last = s(r.created_at);
        const text = [s(r.title), s(r.subtitle), s(r.body)].map((x) => x.trim()).filter(Boolean).join("\n");
        if (OTP.test(text)) continue;
        put({ kind: "notification", ref: `phone_notifications:${s(r.id)}`, title: `${s(r.app)}${s(r.title) ? ` · ${s(r.title)}` : ""}`, capturedAt: s(r.received_at), via: s(r.source) || "iphone", text: `${s(r.app)}\n${text}` });
      }
      return last;
    });

  // OTTO 대화 말
  cursor("chat", (since) => {
    const rows = db
      .prepare("SELECT m.* FROM messages m JOIN threads t ON t.id = m.thread_id WHERE t.archived = 0 AND m.status = 'complete' AND m.created_at > ? AND NOT (json_valid(m.meta) AND json_extract(m.meta, '$.pageNote') IS NOT NULL) ORDER BY m.created_at")
      .all(since) as Row[];
    let last: string | null = null;
    for (const r of rows) {
      last = s(r.created_at);
      const text = s(r.content).trim();
      if (!text || text === "SILENT") continue;
      const who = r.role === "user" ? "나" : "OTTO";
      put({ kind: "chat", ref: `messages:${s(r.id)}`, title: `${who}: ${text.replace(/\s+/g, " ").slice(0, 50)}`, capturedAt: s(r.created_at), via: "otto", text, meta: { role: s(r.role), threadId: s(r.thread_id) } });
    }
    return last;
  });
  const msgLive = db.prepare("SELECT 1 FROM messages m JOIN threads t ON t.id = m.thread_id WHERE m.id = ? AND t.archived = 0");
  goneWhere("messages:", (ref) => !msgLive.get(ref.slice("messages:".length)));

  // 영상 글
  if (o.videoDir && fs.existsSync(o.videoDir)) {
    const root = o.videoDir;
    cursor("video", (since) => {
      let last = since;
      for (const folder of fs.readdirSync(root)) {
        if (folder.startsWith(".")) continue;
        const dir = path.join(root, folder);
        if (!fs.statSync(dir).isDirectory()) continue;
        for (const file of fs.readdirSync(dir)) {
          if (!file.endsWith(".md")) continue;
          const full = path.join(dir, file);
          const m = fs.statSync(full).mtime.toISOString();
          if (m <= since) continue;
          if (m > last) last = m;
          const { front, body } = splitFront(fs.readFileSync(full, "utf8"));
          const date = s(front.published).slice(0, 10) || /^(\d{4}-\d{2}-\d{2})_/.exec(file)?.[1] || m.slice(0, 10);
          put({ kind: "video", ref: `video:${folder}/${file}`, url: s(front.url) || null, title: s(front.title) || file.replace(/\.md$/, ""), capturedAt: date, via: s(front.source) || "youtube", text: body, meta: { folder, file, channel: s(front.channel) || folder } });
        }
      }
      return last || null;
    });
    goneWhere("video:", (ref) => !fs.existsSync(path.join(root, ref.slice("video:".length))));
  }

  return { added, gone, ms: Date.now() - t0 };
}

// 바꿔치기 dry-run(U49)의 합성 자료 — 에이전트가 돌릴 때 쓰는 가짜 모모 DB·data/ 와 가짜 나날로그 Google·Google 할 일.
// 모두 가짜 이름·가짜 값이다(실제 계정·사람·가게 이름 없음). 모모 실제 DB·data 는 열지 않는다.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MOMO_MIGRATIONS, migrateTo } from "../../../apps/core/src/db/db.ts";
import { fakeJpeg } from "../../../apps/core/src/photos/test-images.ts";
import { fakeDoc, fakeGoogle, rangeFor, type FakeFile, type FakeGoogle } from "../google-records/fake-google.ts";
import { isoToSerial } from "../nanalog-read/ledger/ledger.ts";
import { docUrl, fileUrl, rangeOf } from "../nanalog-read/store/schema.ts";
import { SECRETS } from "../nanalog-read/vault/spec.ts";
import { fakeTasks, type FakeTasks } from "../tasks/fake.ts";

const d = (iso: string) => isoToSerial(iso);
const T = "2026-12-01T00:00:00.000Z";

/** 합성 모모 DB 한 벌의 줄 수(dry-run 이 이어받은 뒤 확인할 때 쓴다) */
export const SYNTHETIC_COUNTS = { threads: 2, messages: 3, ccSessions: 3, projects: 2, push: 1, pendingSuggestions: 1 } as const;

function ccSession(id: string, cwd: string, startedAt: string) {
  return {
    host: "fake-mac",
    sessionId: id,
    pane: null,
    tabId: null,
    title: `가짜 세션 ${id}`,
    cwd,
    state: "ended",
    stateAt: startedAt,
    lastPrompt: null,
    lastPromptAt: null,
    lastMessage: null,
    lastMessageAt: null,
    lastError: null,
    viaHerdr: true,
    startedAt,
    endedAt: startedAt,
    updatedAt: startedAt,
  };
}

/**
 * 합성 모모 DB(user_version 26 = 모모 마지막 마이그레이션)와 모모 data/ 폴더를 dir 아래에 만든다.
 * 돌려주는 것: { momoDb, momoData }. momo.db 는 WAL 을 쓰지 않고 닫아 -wal 이 남지 않는다(이어받기 스크립트가 -wal 을 보면 멈춤).
 */
export function makeSyntheticMomo(dir: string): { momoDb: string; momoData: string } {
  const momoData = path.join(dir, "momo-data");
  fs.mkdirSync(momoData, { recursive: true });
  const momoDb = path.join(momoData, "momo.db");
  const db = new DatabaseSync(momoDb);
  try {
    migrateTo(db, MOMO_MIGRATIONS);
    const ins = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args);
    ins("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id) VALUES ('th-1', '가짜 대화 하나', ?, ?, 'sdk-1')", T, T);
    ins("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id) VALUES ('th-2', '가짜 대화 둘', ?, ?, 'sdk-2')", T, T);
    ins("INSERT INTO messages (thread_id, role, content, created_at) VALUES ('th-1', 'user', '가짜 질문', ?)", T);
    ins("INSERT INTO messages (thread_id, role, content, created_at) VALUES ('th-1', 'assistant', '가짜 답', ?)", T);
    ins("INSERT INTO messages (thread_id, role, content, created_at) VALUES ('th-2', 'user', '가짜 질문 둘', ?)", T);
    const sessions = [
      ccSession("s-a1", "/Users/fakeuser/work/alpha", "2026-11-02T00:00:00.000Z"),
      ccSession("s-a2", "/Users/fakeuser/work/alpha/apps/web", "2026-11-03T00:00:00.000Z"),
      ccSession("s-b1", "/Users/fakeuser/work/beta", "2026-11-04T00:00:00.000Z"),
    ];
    for (const s of sessions)
      ins("INSERT INTO cc_sessions (host, session_id, pane, state, updated_at, data) VALUES (?, ?, NULL, ?, ?, ?)", s.host, s.sessionId, s.state, s.updatedAt, JSON.stringify(s));
    ins("INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES ('https://push.example.invalid/fake-1', 'fake-p256dh', 'fake-auth', ?)", T);
    ins(
      `INSERT INTO listen_suggestions (scene, device_id, kind, title, due, due_time, confidence, quote, rule, said_at, created_at, accepted_at, score)
       VALUES ('scene-1', 'fake-dev', 'task', '가짜 서류 보내기', NULL, NULL, 0.9, '가짜 인용', 'fake', ?, ?, NULL, NULL)`,
      T,
      T,
    );
  } finally {
    db.close();
  }
  // data/: 기억 파일 하나, 안경 폴더, 계정 상태 파일(빼야 함)
  fs.mkdirSync(path.join(momoData, "memory"), { recursive: true });
  fs.writeFileSync(path.join(momoData, "memory", "fake-note.md"), "# 가짜 기억\n- 가짜 사실 하나\n");
  fs.mkdirSync(path.join(momoData, "g2"), { recursive: true });
  fs.writeFileSync(path.join(momoData, "g2", "fake-device.json"), JSON.stringify({ name: "가짜 안경" }));
  fs.writeFileSync(path.join(momoData, "account.json"), JSON.stringify({ fake: true }));
  return { momoDb, momoData };
}

/** 드라이브 파일 id 는 나날로그 fileIdOf·docIdOf 가 읽는 꼴(20자 이상) */
const IDS = { diaryDoc: "fakeDryRunDiaryDoc000001", mealPhoto: "fakeDryRunMealPhoto00001" };

/** 가짜 나날로그 Google: 가계부·일기(본문 문서)·캘린더·식사(사진)·비밀 보관함·할 일 시트 */
export function syntheticNanalog(): FakeGoogle {
  const files: FakeFile[] = [
    {
      id: "dry-sheet-ledger",
      name: "나날로그 가계부",
      prop: "ledger",
      ranges: {
        "'거래'!A2:G": [
          [d("2026-11-01"), "가짜 김밥", 4500, "식비", "현금", "", "tx-1"],
          [d("2026-11-02"), "가짜 버스", 1500, "교통", "현금", "", "tx-2"],
        ],
        "'계정'!A2:D": [
          ["현금", "자산", 0, false],
          ["식비", "비용", 0, false],
          ["교통", "비용", 0, false],
        ],
      },
    },
    {
      id: "dry-sheet-diary",
      name: "나날로그 일기",
      prop: "diary",
      ranges: { "'일기'!A2:I": [[d("2026-11-03"), "가짜 일기", "🙂", "☀️", "가짜 공원", "", "산책", docUrl(IDS.diaryDoc), "d-1"]] },
    },
    {
      id: "dry-sheet-calendar",
      name: "나날로그 캘린더",
      prop: "calendar",
      ranges: { "'일정'!A2:I": [["가짜 모임", d("2026-11-10"), 19 / 24, "", "", "가짜 장소", "", "", "c-1"]] },
    },
    {
      id: "dry-sheet-meal",
      name: "나날로그 식사",
      prop: "meal",
      ranges: { "'식사'!A2:K": [[d("2026-11-01"), "점심", "가짜 비빔밥", fileUrl(IDS.mealPhoto), 650, 20, "추정", "가짜 식당", 4, "", "m-1"]] },
    },
    {
      id: "dry-sheet-vault",
      name: "나날로그 비밀 보관함",
      prop: "vault",
      ranges: { [rangeOf(SECRETS)]: [["가짜 서비스", "fake-acct@example.invalid", "fake-pw-dryrun", "가짜 메모", "", "", "v-1"]] },
    },
    { id: IDS.mealPhoto, name: "가짜 점심.jpg", prop: "meal-photo", bytes: fakeJpeg(32, 24, "dry-run"), mimeType: "image/jpeg" },
    {
      id: "dry-sheet-todo",
      name: "나날로그 할 일",
      prop: "todo",
      ranges: { [rangeFor("할 일", 8)]: [["가짜 장보기", "2026-12-20", "09:30", false, "", "집", false, "", "nrow-1"]] },
    },
  ];
  return fakeGoogle(files, { [IDS.diaryDoc]: fakeDoc([{ text: "가짜 공원에 갔다." }]) });
}

/** 가짜 Google 할 일: 목록 하나에 열린 할 일 둘 */
export function syntheticTasks(): FakeTasks {
  return fakeTasks([
    {
      list: { id: "L1", title: "가짜 개인" },
      tasks: [
        { id: "t1", title: "가짜 책 반납", status: "needsAction", due: "2026-12-15T00:00:00.000Z" },
        { id: "t2", title: "가짜 청소", status: "needsAction" },
      ],
    },
  ]);
}

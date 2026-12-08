// 나날로그 Google → OTTO 기록 가져오기 시험(U47). 가짜 Google(앱마다 가짜 시트 한 개)·합성 DB 로만 — 실제 Google·Keychain·모모 데이터 없음.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../apps/core/src/db/db.ts";
import { fakeDoc, fakeGoogle, headerRow, rangeFor, type FakeFile, type FakeGoogle } from "./google-records/fake-google.ts";
import { copyNanalogKeys, MOMO_NAMES } from "./copy-nanalog-keys.mjs";
import { googleSource } from "./google-records/source.ts";
import { main, NANALOG_SECRET_NAMES, realDeps } from "./import-google-records.mjs";
import { isoToSerial } from "./nanalog-read/ledger/ledger.ts";
import { docUrl } from "./nanalog-read/store/schema.ts";

const d = (iso: string) => isoToSerial(iso);
// 문서 id 는 나날로그 docIdOf 가 읽는 꼴(20자 이상)
const DOC = { diary1: "fakeDiaryDoc000000000001", diary2: "fakeDiaryDoc000000000002", weight: "fakeWeightDoc00000000001", memo1: "fakeMemoDoc0000000000001", trip: "fakeTripDoc0000000000001" };

function nanalogFiles(): { files: FakeFile[]; docs: Record<string, unknown> } {
  const files: FakeFile[] = [
    {
      id: "sheet-ledger",
      name: "나날로그 가계부",
      prop: "ledger",
      ranges: {
        "'거래'!A2:G": [
          [d("2026-11-01"), "김밥", 4500, "식비", "현금", "", "tx-1"],
          [d("2026-11-02"), "버스", 1500, "교통", "신용카드", "출근", "tx-2"],
          [d("2026-11-03"), "11월 월급", 3000000, "은행 통장", "월급", "", "tx-3"],
          [d("2026-11-04"), "카드값", 1500, "신용카드", "은행 통장", "", "tx-4"],
          [d("2026-11-05"), "저녁", 12000, "식비", "신용카드", "", "tx-5"],
        ],
        "'계정'!A2:D": [
          ["현금", "자산", 0, false],
          ["은행 통장", "자산", 0, false],
          ["신용카드", "부채", 0, false],
          ["월급", "수입", 0, false],
          ["식비", "비용", 0, false],
          ["교통", "비용", 0, false],
        ],
      },
    },
    {
      id: "sheet-diary",
      name: "나날로그 일기",
      prop: "diary",
      ranges: {
        "'일기'!A2:I": [
          [d("2026-11-01"), "첫 일기", "🙂", "☀️", "공원", "가짜친구", "산책, 가을", docUrl(DOC.diary1), "d-1"],
          [d("2026-11-02"), "둘째 일기", "😴", "🌧️", "", "", "", docUrl(DOC.diary2), "d-2"],
        ],
      },
    },
    {
      id: "sheet-calendar",
      name: "나날로그 캘린더",
      prop: "calendar",
      ranges: {
        "'일정'!A2:I": [
          ["가짜 모임", d("2026-11-10"), 19 / 24, "", "", "가짜 식당", "", "", "c-1"],
          ["가족 여행", d("2026-12-01"), "", d("2026-12-03"), "", "", "매년", "메모", "c-2"],
        ],
      },
    },
    {
      id: "sheet-workout",
      name: "나날로그 운동",
      prop: "workout",
      ranges: {
        "'러닝'!A2:M": [
          [d("2026-11-01"), 5.2, 32 / 1440, "", 150, 170, "실외", "", "", "", "", "가볍게", "r-1"],
          [d("2026-11-03"), 10, (60 + 2) / 1440, "6'12\"", "", "", "실내", "", "", "", "", "", "r-2"],
        ],
        "'웨이트'!A2:F": [[d("2026-11-02"), "하체", "하체, 헬스장", "무릎 조심", docUrl(DOC.weight), "w-1"]],
      },
    },
    {
      id: "sheet-meal",
      name: "나날로그 식사",
      prop: "meal",
      ranges: {
        "'식사'!A2:K": [
          [d("2026-11-01"), "점심", "비빔밥", "https://drive.google.com/file/d/fakePhotoFile00000000001/view", 650, 20, "추정", "가짜 식당", 4, "", "m-1"],
          [d("2026-11-01"), "저녁", "샐러드", "", 300, "", "", "", 0, "", "m-2"],
        ],
      },
    },
    {
      id: "sheet-reading",
      name: "나날로그 독서",
      prop: "reading",
      ranges: { "'책'!A2:I": [["가짜 책", "가짜 저자", "완독", 5, d("2026-10-01"), d("2026-10-20"), "", "좋았다", "b-1"]] },
    },
    {
      id: "sheet-travel",
      name: "나날로그 여행",
      prop: "travel",
      ranges: { "'여행'!A2:G": [["가짜 섬 여행", d("2026-09-01"), d("2026-09-03"), "가족", "", docUrl(DOC.trip), "t-1"]] },
    },
    {
      id: "sheet-memo",
      name: "나날로그 메모",
      prop: "memo",
      ranges: {
        "'메모'!A2:G": [
          ["장보기", "생활", "노랑", true, d("2026-11-01"), docUrl(DOC.memo1), "n-1"],
          ["빈 메모", "", "기본", false, "", "", "n-2"],
        ],
      },
    },
    // 할 일 — 이 스크립트는 값을 읽지 않는다
    { id: "sheet-todo", name: "나날로그 할 일", prop: "todo", ranges: { "'할 일'!A2:H": [["가짜 할 일", "", "", "", "", "", "", "td-1"]] } },
    // 직접 만드는 앱: 정의서(드라이브 JSON) + 시트
    {
      id: "spec-water",
      name: "물 마시기.json",
      prop: "app-spec",
      json: {
        format: 1,
        id: "water01abc",
        revision: 2,
        name: "물 마시기",
        desc: "하루 물",
        icon: "GlassWater",
        hue: "sky",
        tabs: [
          {
            title: "기록",
            cols: [
              { key: "date", header: "날짜", kind: "date", required: true },
              { key: "ml", header: "양", kind: "number", unit: "ml" },
              { key: "cup", header: "컵", kind: "select", options: ["머그", "텀블러"] },
              { key: "done", header: "목표", kind: "check" },
              { key: "pic", header: "사진", kind: "files" },
            ],
            record: { title: "{ml}ml" },
            date: "date",
          },
        ],
        views: [{ type: "list", tab: 0 }],
        ai: { hint: "물을 마셨다고 하면" },
      },
    },
    {
      id: "sheet-water",
      name: "나날로그 물 마시기",
      prop: "app:water01abc",
      ranges: {
        "'기록'!A2:F": [
          [d("2026-11-01"), 300, "머그", true, "", "w1"],
          [d("2026-11-02"), 500, "유리컵", false, "", "w2"],
        ],
        "'기록'!1:1": headerRow(["날짜", "양", "컵", "목표", "사진"]),
      },
    },
  ];
  const docs = {
    [DOC.diary1]: fakeDoc([{ text: "오늘", style: "HEADING_2" }, { text: "공원을 걸었다." }, { text: "" }, { text: "사과", bullet: true }, { text: "배", bullet: true }]),
    [DOC.diary2]: fakeDoc([{ text: "비가 왔다." }, { image: "fakePhotoFile00000000002" }]),
    [DOC.weight]: fakeDoc([{ text: "스쿼트 60kg 5회 3세트" }, { text: "오늘은 컨디션이 별로" }]),
    [DOC.memo1]: fakeDoc([{ text: "우유" }, { text: "달걀" }]),
    [DOC.trip]: fakeDoc([{ text: "바다를 봤다." }]),
  };
  return { files, docs };
}

const COUNTS: Record<string, number> = {
  rec_ledger: 5,
  rec_diary: 2,
  rec_calendar: 2,
  rec_workout: 3,
  rec_workout_sets: 3,
  rec_meal: 2,
  rec_reading: 1,
  rec_travel: 1,
  rec_memo: 2,
  custom_apps: 1,
  custom_rows: 2,
};

let dir: string;
let dbPath: string;
let google: FakeGoogle;
let lines: string[];

function counts(file: string): Record<string, number> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return Object.fromEntries(Object.keys(COUNTS).map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]));
  } finally {
    db.close();
  }
}

const run = (argv: string[]) => main(["--db", dbPath, ...argv], { api: () => google.api, log: (s) => lines.push(s) });
const sha = (f: string) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-u47-"));
  dbPath = path.join(dir, "otto.db");
  openDb(dbPath).close(); // OTTO 가 만든 빈 DB(합성)
  const { files, docs } = nanalogFiles();
  google = fakeGoogle(files, docs);
  lines = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("--apply", () => {
  it("앱마다 가짜 시트 한 개를 넣으면 표마다 그만큼 줄이 생기고, 두 번 돌려도 줄 수가 같다", async () => {
    const first = await run(["--apply"]);
    expect(counts(dbPath)).toEqual(COUNTS);
    expect(first.apps.reduce((n, a) => n + a.skipped.length, 0)).toBe(0);
    const second = await run(["--apply"]);
    expect(counts(dbPath)).toEqual(COUNTS);
    expect(second.apps.reduce((n, a) => n + a.created, 0)).toBe(0);
    expect(second.apps.find((a) => a.app === "ledger")?.updated).toBe(5);
  });

  it("웨이트 본문 '스쿼트 60kg 5회 3세트' 는 세트 3줄, 못 읽는 본문은 note 에 남고 건너뛴 수가 출력된다", async () => {
    const rep = await run(["--apply"]);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const w = db.prepare("SELECT id, note, ext_id FROM rec_workout WHERE kind = 'weight'").get() as { id: number; note: string; ext_id: string };
    const sets = db.prepare("SELECT seq, exercise, weight_kg, reps FROM rec_workout_sets WHERE workout_id = ? ORDER BY seq").all(w.id);
    db.close();
    expect(sets.map((s) => ({ ...s }))).toEqual([1, 2, 3].map((seq) => ({ seq, exercise: "스쿼트", weight_kg: 60, reps: 5 })));
    expect(w.note).toContain("무릎 조심");
    expect(w.note).toContain("오늘은 컨디션이 별로");
    expect(w.ext_id).toBe("nanalog:workout:weight:w-1");
    expect(rep.weight).toEqual({ docs: 1, readLines: 1, sets: 3, unreadLines: 1 });
    expect(lines.join("\n")).toMatch(/못 읽고 건너뛴 줄 1/);
  });

  it("칸이 OTTO 뜻으로 옮겨진다 — 가계부 복식→단식, 일기 본문 마크다운, 러닝 km→m, 메모 색 기본=NULL, 직접 만드는 앱 정의", async () => {
    await run(["--apply"]);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const all = <T>(sql: string) => db.prepare(sql).all().map((r) => ({ ...r }) as T);
    expect(all("SELECT ext_id, kind, category, method, amount FROM rec_ledger ORDER BY date")).toEqual([
      { ext_id: "nanalog:ledger:tx-1", kind: "expense", category: "식비", method: "현금", amount: 4500 },
      { ext_id: "nanalog:ledger:tx-2", kind: "expense", category: "교통", method: "신용카드", amount: 1500 },
      { ext_id: "nanalog:ledger:tx-3", kind: "income", category: "월급", method: "은행 통장", amount: 3000000 },
      { ext_id: "nanalog:ledger:tx-4", kind: "transfer", category: "신용카드", method: "은행 통장", amount: 1500 },
      { ext_id: "nanalog:ledger:tx-5", kind: "expense", category: "식비", method: "신용카드", amount: 12000 },
    ]);
    const diary = all<{ title: string; body_md: string; people: string; tags: string }>("SELECT title, body_md, people, tags FROM rec_diary ORDER BY date");
    expect(diary[0]).toEqual({ title: "첫 일기", body_md: "## 오늘\n\n공원을 걸었다.\n\n- 사과\n- 배", people: '["가짜친구"]', tags: '["산책","가을"]' });
    expect(diary[1]!.body_md).toBe("비가 왔다.\n\n![사진](drive:fakePhotoFile00000000002)");
    const runs = all<{ distance_m: number; duration_s: number; metrics_json: string }>("SELECT distance_m, duration_s, metrics_json FROM rec_workout WHERE kind = 'run' ORDER BY date");
    expect(runs[0]).toMatchObject({ distance_m: 5200, duration_s: 1920 });
    expect(JSON.parse(runs[0]!.metrics_json)).toMatchObject({ hr: 150, place: "outdoor" });
    expect(all("SELECT start_time, repeat FROM rec_calendar ORDER BY date")).toEqual([
      { start_time: "19:00", repeat: null },
      { start_time: null, repeat: "yearly" },
    ]);
    expect(all("SELECT slot, rating FROM rec_meal ORDER BY ext_id")).toEqual([
      { slot: "lunch", rating: 4 },
      { slot: "dinner", rating: null },
    ]);
    expect(all("SELECT title, color, pinned, body_md FROM rec_memo ORDER BY ext_id")).toEqual([
      { title: "장보기", color: "yellow", pinned: 1, body_md: "우유\n\n달걀" },
      { title: "빈 메모", color: null, pinned: 0, body_md: "" },
    ]);
    const app = all<{ name: string; spec_json: string; ext_id: string }>("SELECT name, spec_json, ext_id FROM custom_apps")[0]!;
    expect(app.name).toBe("물 마시기");
    expect(app.ext_id).toBe("nanalog:app:water01abc:0");
    const spec = JSON.parse(app.spec_json);
    expect(spec.cols.map((c: { key: string }) => c.key)).toEqual(["date", "ml", "cup", "done"]); // 사진 칸은 U47b
    expect(spec.cols[2].options).toEqual(["머그", "텀블러", "유리컵"]); // 시트에 적힌 목록 밖 값
    const rows = all<{ date: string; data_json: string }>("SELECT date, data_json FROM custom_rows ORDER BY date");
    expect(JSON.parse(rows[1]!.data_json)).toEqual({ date: "2026-11-02", ml: 500, cup: "유리컵", done: false });
    db.close();
  });

  it("할 일 시트는 건너뛴다 — 값을 읽지 않고 건너뛴다고만 알린다", async () => {
    await run(["--apply"]);
    expect(google.calls.some((c) => c.url.includes("sheet-todo"))).toBe(false);
    expect(lines.join("\n")).toMatch(/할 일: 건너뜀/);
  });

  it("커넥터를 주입받고 실제 Google·Keychain 호출이 0건이다(가짜 fetch 기록만)", async () => {
    const realFetch = vi.spyOn(globalThis, "fetch");
    const keychain = vi.spyOn(realDeps, "api");
    await run(["--apply"]);
    expect(realFetch).not.toHaveBeenCalled();
    expect(keychain).not.toHaveBeenCalled();
    expect(google.calls.length).toBeGreaterThan(0);
    expect(google.tokenCalls()).toBe(google.calls.length);
    expect(new Set(google.calls.map((c) => c.method))).toEqual(new Set(["GET"]));
    for (const c of google.calls) expect(new URL(c.url).host).toMatch(/^(www|sheets|docs)\.googleapis\.com$/);
  });
});

describe("--dry-run(기본)", () => {
  it("DB 를 바꾸지 않는다 — 파일 바이트가 같고, 보고는 넣을 줄 수를 낸다", async () => {
    const before = sha(dbPath);
    const rep = await run([]);
    expect(rep.apply).toBe(false);
    expect(sha(dbPath)).toBe(before);
    expect(Object.values(counts(dbPath)).every((n) => n === 0)).toBe(true);
    expect(rep.apps.find((a) => a.app === "ledger")?.created).toBe(5);
    expect(lines[0]).toMatch(/dry-run/);
  });

  it("이미 가져온 DB 에 dry-run 하면 모두 고침으로 세고 DB 는 그대로", async () => {
    await run(["--apply"]);
    const before = sha(dbPath);
    const rep = await run(["--dry-run"]);
    expect(sha(dbPath)).toBe(before);
    expect(rep.apps.reduce((n, a) => n + a.created, 0)).toBe(0);
    expect(counts(dbPath)).toEqual(COUNTS);
  });

  it("DB 파일이 없으면 dry-run 은 만들지 않고, --apply 는 거절한다", async () => {
    fs.rmSync(dbPath);
    await run([]);
    expect(fs.existsSync(dbPath)).toBe(false);
    await expect(run(["--apply"])).rejects.toThrow(/OTTO DB 가 없어요/);
  });
});

describe("고르기·옵션", () => {
  it("--only 로 고른 앱만 읽는다", async () => {
    const rep = await run(["--apply", "--only", "ledger,memo"]);
    expect(rep.apps.map((a) => a.app)).toEqual(["ledger", "memo"]);
    const c = counts(dbPath);
    expect([c.rec_ledger, c.rec_memo, c.rec_diary]).toEqual([5, 2, 0]);
  });

  it("모르는 옵션·앱은 시작 전에 거절한다", async () => {
    await expect(run(["--force"])).rejects.toThrow(/모르는 옵션/);
    await expect(run(["--only", "todo"])).rejects.toThrow(/모르는 앱/);
  });

  it("날짜·금액을 못 읽는 가계부 줄과 ID 없는 줄 — 앞은 건너뛴 까닭을, 뒤는 값 해시 ext_id 로 넣고 다시 돌려도 한 줄", async () => {
    const f = google.files.find((x) => x.prop === "ledger")!;
    f.ranges!["'거래'!A2:G"]!.push(["어제", "이상한 줄", 1000, "식비", "현금", "", "tx-bad"], [d("2026-11-06"), "직접 넣은 줄", 2000, "식비", "현금", "", ""]);
    await run(["--apply"]);
    const rep = await run(["--apply"]);
    const ledger = rep.apps.find((a) => a.app === "ledger")!;
    expect(ledger.skipped).toEqual([{ ref: "거래 7행", why: "날짜를 못 읽음" }]);
    expect(counts(dbPath).rec_ledger).toBe(6);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const ext = (db.prepare("SELECT ext_id FROM rec_ledger WHERE memo = '직접 넣은 줄'").get() as { ext_id: string }).ext_id;
    db.close();
    expect(ext).toMatch(/^nanalog:ledger:h:[0-9a-f]{16}$/);
  });

  it("직접 만드는 앱 이름이 이미 쓰이면 (2) 를 붙여 만들고, 다시 돌리면 같은 앱을 쓴다", async () => {
    const db = openDb(dbPath);
    db.prepare("INSERT INTO custom_apps (name, spec_json, created_at, updated_at) VALUES (?, ?, ?, ?)").run(
      "물 마시기",
      JSON.stringify({ format: 1, cols: [{ key: "x", header: "x", kind: "text" }] }),
      "2026-01-01",
      "2026-01-01",
    );
    db.close();
    await run(["--apply", "--only", "custom"]);
    await run(["--apply", "--only", "custom"]);
    const r = new DatabaseSync(dbPath, { readOnly: true });
    const names = r.prepare("SELECT name FROM custom_apps ORDER BY id").all().map((x) => (x as { name: string }).name);
    r.close();
    expect(names).toEqual(["물 마시기", "물 마시기(2)"]);
    expect(counts(dbPath).custom_rows).toBe(2);
  });
});

describe("나날로그 열쇠(표시는 나날로그 OAuth 클라이언트로만 보인다)", () => {
  it("실제 연결은 OTTO 본 연결이 아니라 나날로그 전용 Keychain 이름을 쓴다", () => {
    expect(NANALOG_SECRET_NAMES).toEqual({ client: "otto-nanalog-oauth-client", grant: "otto-nanalog-oauth-grant" });
  });

  it("가져올 파일이 하나도 안 보이면(빈 가짜 Google) 열쇠 안내와 함께 실패하고, --apply 는 DB 를 건드리기 전에 거절한다", async () => {
    google = fakeGoogle([]);
    const before = sha(dbPath);
    await expect(run([])).rejects.toThrow(/나날로그 OAuth 클라이언트.*otto-nanalog-oauth-client/);
    await expect(run(["--apply"])).rejects.toThrow(/하나도 안 보여요/);
    expect(sha(dbPath)).toBe(before);
    expect(google.calls.every((c) => c.url.startsWith("https://www.googleapis.com/drive/v3/files?"))).toBe(true);
    expect(lines).toEqual([]);
  });

  it("할 일 시트만 보여도 가져올 파일이 없으면 실패, --only 로 고른 앱의 파일이 없을 때도 실패", async () => {
    google = fakeGoogle(nanalogFiles().files.filter((f) => f.prop === "todo"));
    await expect(run(["--apply"])).rejects.toThrow(/하나도 안 보여요/);
    google = fakeGoogle(nanalogFiles().files.filter((f) => f.prop !== "memo"));
    await expect(run(["--apply", "--only", "memo"])).rejects.toThrow(/앱: 메모/);
    expect(counts(dbPath).rec_ledger).toBe(0);
  });

  it("CLI 로 돌리면 0 이 아닌 종료 코드 — 실패 글이 stderr 로(진짜 실행 길, Keychain 없이: 쓰지 않을 --db 와 모르는 앱)", async () => {
    // 실제 Google·Keychain 을 부르지 않으려고 인자 단계에서 실패하는 길만 본다. 빈 Google 실패는 위 시험이 main 으로 본다.
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(process.execPath, [fileURLToPath(new URL("./import-google-records.mjs", import.meta.url)), "--only", "nope"], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/가져오기 실패: 모르는 앱/);
  });

  it("모모 나날로그 열쇠를 OTTO 이름으로 옮긴다 — 값 그대로, 있으면 --force 없이는 덮지 않음, 모모에 없으면 missing", async () => {
    const store = (init: Record<string, string>) => {
      const m = new Map(Object.entries(init));
      return { m, get: async (k: string) => m.get(k), set: async (k: string, v: string) => void m.set(k, v) };
    };
    const momo = store({ [MOMO_NAMES.client]: '{"id":"fake.apps.googleusercontent.com","secret":"fake"}', [MOMO_NAMES.grant]: '{"refreshToken":"fake-refresh"}' });
    const otto = store({ [NANALOG_SECRET_NAMES.grant]: '{"refreshToken":"old"}' });
    expect(await copyNanalogKeys(momo, otto)).toEqual({ client: "copied", grant: "kept" });
    expect(otto.m.get(NANALOG_SECRET_NAMES.client)).toBe(momo.m.get(MOMO_NAMES.client));
    expect(otto.m.get(NANALOG_SECRET_NAMES.grant)).toBe('{"refreshToken":"old"}');
    expect(await copyNanalogKeys(momo, otto, { force: true })).toEqual({ client: "copied", grant: "copied" });
    expect(otto.m.get(NANALOG_SECRET_NAMES.grant)).toBe('{"refreshToken":"fake-refresh"}');
    expect(await copyNanalogKeys(store({}), store({}))).toEqual({ client: "missing", grant: "missing" });
    expect([...momo.m.keys()].sort()).toEqual([MOMO_NAMES.client, MOMO_NAMES.grant].sort()); // 모모 쪽은 그대로
  });
});

describe("드라이브 찾기 쪽 나누기", () => {
  it("nextPageToken 을 따라 끝까지 읽는다(말없이 잘리지 않음)", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `spec-${i}`, name: `앱 ${i}.json`, prop: "app-spec" }));
    const g = fakeGoogle(many, {}, { drivePageSize: 2 });
    const found = await googleSource(g.api).findByProp("app-spec");
    expect(found.map((f) => f.id)).toEqual(many.map((f) => f.id));
    expect(g.calls.length).toBe(3);
    expect(new URL(g.calls[1]!.url).searchParams.get("pageToken")).toBe("2");
  });
});

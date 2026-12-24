// 공개 데모 데이터: 미리 보기 데이터(scripts/preview/build.ts)에, 거기서는 비어 있는 화면을 더 채운다.
//   주제 쪽 · 대시보드 · 대화 안 문서 · 폰 알림과 보낸 링크 · 곧 끝나는 것 · 열린 탭. 모두 지어낸 것이다(실제 사람·계정 없음).
//   바깥 프로그램이 있어야 답하는 것(루틴·마이크·Google 연결)은 overlay.json 에 적어 두고 gate.mjs 가 대신 답한다.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../../apps/core/src/db/db.ts";
import { BOARDS_DIR, BoardStore } from "../../apps/core/src/boards/store.ts";
import { checkSpec } from "../../apps/core/src/boards/spec.ts";
import { PageStore, type PageKind } from "../../apps/core/src/pages/store.ts";
import { DOCS_DIR, DocStore } from "../../apps/core/src/screen/docs.ts";
import { localDay } from "../../packages/shared/src/tz.ts";
import { buildPreview } from "../preview/build.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const MOVE_HTML = `<h1>이사 업체 세 곳, 한눈에</h1>
<p>3월 둘째 주 토요일에 올 수 있는 곳만 골랐어요.</p>
<table><tr><th>업체</th><th class="num">견적</th><th>사다리차</th><th>남은 일</th></tr>
<tr><td>가람 이사</td><td class="num">128만 원</td><td>포함</td><td>계약금 10%</td></tr>
<tr><td>누리 익스프레스</td><td class="num">141만 원</td><td>포함</td><td>이번 주 안에 답하면 5만 원 깎음</td></tr>
<tr><td>다온 이사</td><td class="num">135만 원</td><td>따로 9만 원</td><td>방문 견적</td></tr></table>
<h2>권하는 곳</h2><p>가람 이사예요. 사다리차까지 넣으면 다온 이사보다 16만 원 싸요.</p>`;
const RACE_HTML = `<h1>하프 마라톤 12주 계획</h1><p>목표는 1시간 45분, 지난 기록은 1시간 52분 40초예요.</p>
<table><tr><th>주</th><th>긴 달리기</th><th class="num">주 거리</th></tr>
<tr><td>1~3주</td><td>12km 천천히</td><td class="num">25km</td></tr><tr><td>4~6주</td><td>15km, 마지막 3km 대회 속도</td><td class="num">32km</td></tr>
<tr><td>7~9주</td><td>18km</td><td class="num">38km</td></tr><tr><td>10~11주</td><td>대회 속도 10km</td><td class="num">34km</td></tr><tr><td>12주</td><td>쉬고 대회</td><td class="num">21km</td></tr></table>
<h2>매주 지키는 것</h2><ul><li>긴 달리기는 토요일 7시 반, 하람과 같이</li><li>근력 운동 두 번</li><li>무릎이 아프면 하루 쉬기</li></ul>`;

type P = { kind: PageKind; title: string; summary: string; body: string; facts: number[]; aliases?: string[]; app?: [string, Record<string, unknown>] };
const PAGES: P[] = [
  { kind: "person", title: "하람", summary: "러닝 크루 친구. 하프 마라톤을 같이 나간다.", facts: [3, 1, 9], app: ["workout", { kind: "run" }],
    body: "## 어떤 사람\n- 러닝 크루에서 만난 친구이고 하프 마라톤을 같이 나간다 [f:3]\n- 점심은 주로 성수동 국숫집에서 먹는다 [f:9]\n\n## 같이 하기로 한 것\n- 토요일 아침 7시 반 장거리 러닝 [f:1]\n- 하프 마라톤 신청은 이번 주 안에 하기" },
  { kind: "person", title: "서윤", summary: "회사 디자인 팀장. 기록 화면 리뷰를 같이 한다.", facts: [6], body: "## 어떤 사람\n- 회사 디자인 팀장 [f:6]\n- 금요일 오후에는 회의를 잡지 않는다 [f:6]\n\n## 요즘 나눈 말\n- 기록 화면은 하루 타임라인을 기본으로 두기로 했다 [f:8]" },
  { kind: "person", title: "엄마", summary: "생신이 음력이라 해마다 날이 바뀐다.", facts: [12], body: "## 기억할 것\n- 생신은 음력이라 1월 초에 날짜를 확인한다 [f:12]\n- 지난달 경주 나들이를 같이 다녀왔다" },
  { kind: "project", title: "이사 준비", summary: "3월 둘째 주 이사. 업체 세 곳을 견주는 중.", facts: [4, 14], body: "## 지금\n- 3월 둘째 주에 이사한다 [f:4]\n- 한강 가까운 집 쪽으로 기운다 [f:4]\n- 업체는 세 곳 견적을 받았고 가람 이사가 가장 싸다\n\n## 바뀐 것\n- 처음에는 2월 말, 강 건너 쪽으로 생각했다 [f:14]\n\n## 남은 일\n- 계약금 넣기\n- 인터넷 옮기기" },
  { kind: "project", title: "OTTO 새 화면", summary: "조용한 잡지 쪽으로 다시 그리는 중.", facts: [8, 13], body: "## 방향\n- 상자 없이 글과 괘선으로 간다 [f:8]\n- 아침 브리핑은 세 줄, 숫자는 맨 앞에 둔다 [f:13]\n\n## 정한 것\n- 기록은 하루 타임라인이 기본이다\n- 들은 것은 같은 타임라인 위에 겹친다" },
  { kind: "topic", title: "러닝", summary: "주 세 번, 주말에는 장거리. 다음 목표는 하프 1:45.", facts: [1, 10, 11], app: ["workout", { kind: "run" }], body: "## 버릇\n- 주말 장거리는 토요일 아침 7시 반에 뛴다 [f:1]\n- 러닝화는 600km쯤 바꾼다 [f:10]\n\n## 기록과 목표\n- 11월 하프 마라톤은 1:52:40 이었다 [f:11]\n- 다음 목표는 1:45 다 [f:11]" },
  { kind: "topic", title: "먹는 것", summary: "점심은 국물, 오후 3시 뒤에는 디카페인.", facts: [2, 7], app: ["meal", {}], body: "## 좋아하는 것\n- 점심은 국물 있는 메뉴를 좋아한다 [f:2]\n- 오후 3시가 넘으면 디카페인만 마신다 [f:7]" },
  { kind: "topic", title: "잠과 알림", summary: "밤 11시 뒤에는 조용히.", facts: [5, 13], body: "## 지킬 것\n- 밤 11시가 넘으면 알림을 받지 않는다 [f:5]\n- 브리핑은 세 줄을 넘지 않는다 [f:13]" },
  { kind: "place", title: "성수동 국숫집", summary: "회사에서 걸어서 10분, 점심 약속 자리.", facts: [9, 2], app: ["meal", { terms: ["국수"] }], body: "## 여기는\n- 점심 약속을 주로 잡는 곳이다 [f:9]\n- 회사에서 걸어서 10분 걸린다 [f:9]" },
];

/** [몇 분 전, 앱, 방·제목, 보낸 이, 글, 종류, 금액] */
const NOTI: [number, string, string, string, string, string, number | null][] = [
  [12, "카카오톡", "러닝 크루", "하람", "토요일 7시 반 한강 어때요?", "meeting", null],
  [35, "카카오톡", "디자인 팀", "서윤", "리뷰 자료 11시 전까지 부탁해요", "request", null],
  [58, "하늘카드", "승인", "", "성수 커피 4,800원 승인", "pay", 4800],
  [90, "택배", "배송", "", "오늘 오후 2~4시에 도착해요", "notice", null],
  [125, "카카오톡", "가족", "엄마", "주말에 김장 김치 가지러 와", "chat", null],
  [160, "하늘카드", "승인", "", "지하철 1,550원 승인", "pay", 1550],
  [26 * 60, "카카오톡", "러닝 크루", "민재", "단체복 치수 적어 주세요", "request", null],
  [28 * 60, "구독", "영상 구독", "", "다음 결제일이 7일 남았어요", "expiry", null],
];
const LINKS: [number, string, string][] = [
  [20, "https://example.com/half-marathon-plan", "하프 마라톤 12주 계획표"],
  [75, "https://example.com/small-kitchen", "작은 부엌 수납 아이디어 열 가지"],
  [140, "https://example.com/timeline-ui", "타임라인 화면을 읽기 쉽게 만드는 법"],
];

export async function buildDemo(dataDir: string, now = Date.now()): Promise<void> {
  // 대시보드·문서는 DB 밖 폴더라 buildPreview 가 새로 만들지 않는다 — 어제 것이 쌓이지 않게 먼저 걷는다
  for (const d of [BOARDS_DIR, DOCS_DIR]) fs.rmSync(path.join(dataDir, d), { recursive: true, force: true });
  await buildPreview({ dataDir, now });
  const db = openDb(path.join(dataDir, "otto.db"));
  const iso = (min: number) => new Date(now - min * 60_000).toISOString();
  const dayStart = Date.parse(`${localDay(now)}T00:00:00+09:00`);
  // 새벽에 새로 만들어도 「오늘」 칸이 비지 않게, 오늘 것은 자정 뒤로 당긴다
  const today = (min: number) => (min >= 24 * 60 ? iso(min) : new Date(Math.max(now - min * 60_000, dayStart + (now - dayStart) * (1 - min / (24 * 60)))).toISOString());
  try {
    // 주제 쪽(근거는 기억 사실)
    const ids = new Map<string, number>();
    PAGES.forEach((p, i) => {
      const store = new PageStore(db, () => now - (i * 7 + 3) * HOUR);
      const page = store.create({ kind: p.kind, title: p.title, summary: p.summary, by: "seed" });
      ids.set(p.title, page.id);
      for (const f of p.facts) store.attach(page.id, { factId: f, by: "rule" });
      store.setBody(page.id, { summary: p.summary, body: p.body, changes: ["새 기억을 넣어 다시 썼어요"] }, "otto");
      store.markDone(store.pending(page.id).map((x) => x.id));
      store.settleDirty(page.id);
      if (p.app) store.bindRecords(page.id, p.app[0], p.app[1], "seed");
    });
    const pages = new PageStore(db, () => now - 2 * HOUR);
    for (const [a, b, why] of [["하람", "러닝", "같이 뛴다"], ["하람", "성수동 국숫집", "점심 약속"], ["서윤", "OTTO 새 화면", "화면 리뷰"], ["먹는 것", "성수동 국숫집", "자주 간다"]] as const) pages.link(ids.get(a)!, ids.get(b)!, why);
    pages.propose({ kind: "new", title: "하프 마라톤", pageKind: "topic", reason: "이번 주 대화 세 번에 나왔어요" });

    // 폰 알림 · 방 · 곧 끝나는 것 · 보낸 링크
    const sha = (s: string) => createHash("sha256").update(s).digest("hex");
    NOTI.forEach(([min, app, room, sender, text, kind, amount], i) => {
      const at = today(min);
      db.prepare("INSERT INTO notify_rooms (app, room_key, name, is_group, received, accepted, last_at, created_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?) ON CONFLICT(app, room_key) DO NOTHING").run(app, room, room, room === "러닝 크루" || room === "디자인 팀" || room === "가족" ? 1 : 0, at, iso(30 * 24 * 60));
      db.prepare("UPDATE notify_rooms SET received = received + ?, accepted = accepted + 1 WHERE app = ? AND room_key = ?").run(6 + i, app, room);
      const roomId = Number((db.prepare("SELECT id FROM notify_rooms WHERE app = ? AND room_key = ?").get(app, room) as { id: number }).id);
      const id = Number(db.prepare("INSERT INTO phone_notifications (app, title, subtitle, body, received_at, source, hash, created_at) VALUES (?, ?, ?, ?, ?, 'demo', ?, ?)").run(app, room, sender, text, at, sha(`${i}${text}`), at).lastInsertRowid);
      db.prepare("INSERT INTO notify_reads (notification_id, room_id, sender, kind, asks_me, amount, summary, by, received_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'rule', ?, ?, ?)").run(id, roomId, sender, kind, kind === "request" ? 1 : 0, amount, text, at, at, at);
    });
    const ends: [string, string, number, string | null, number | null][] = [["영상 구독 무료 체험", "구독", 7, "영상 구독", 13_900], ["자동차 보험", "보험", 19, null, null], ["도서관 책 두 권", "도서관", 3, null, null]];
    for (const [title, source, d, memo, amount] of ends)
      db.prepare("INSERT INTO notify_expiries (key, title, source, ends_on, ledger_memo, ledger_amount, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(title, title, source, localDay(now + d * DAY), memo, amount, iso(600), iso(600));
    for (const [min, url, title] of LINKS) {
      const at = today(min);
      db.prepare("INSERT INTO sources (kind, ref, url, title, captured_at, captured_via, text, hash, status, created_at, updated_at) VALUES ('share', ?, ?, ?, ?, 'share', ?, ?, 'indexed', ?, ?)").run(`share:${url}`, url, title, at, title, sha(url), at, at);
    }

    // 대시보드
    const boards = new BoardStore(path.join(dataDir, BOARDS_DIR), () => now - 5 * HOUR);
    const board = (title: string, spec: unknown) => boards.keep(boards.create(title, checkSpec(spec)).id, true);
    const run = { app: "workout", field: "distance_km", kind: "run", label: "달린 거리" };
    const spend = { app: "ledger", field: "amount", kind: "expense", label: "쓴 돈" };
    board("러닝 한눈에", { unit: "week", spans: [4, 8, 12], span: 8, parts: [{ kind: "number", q: run, compare: true }, { kind: "bars", q: run }, { kind: "days", q: { app: "workout", kind: "run" } }, { kind: "list", q: { app: "workout", kind: "run" }, limit: 6 }] });
    board("돈은 어디로 갔나", { unit: "month", spans: [3, 6], span: 3, parts: [{ kind: "number", q: spend, compare: true }, { kind: "bars", q: spend, split: "category" }, { kind: "rank", q: spend, by: "category" }, { kind: "list", q: spend, limit: 8 }] });
    board("운동한 주와 외식", { unit: "week", spans: [8, 12], span: 12, parts: [{ kind: "pair", a: run, b: { app: "meal", label: "적은 끼니" }, at: 15, step: 5 }, { kind: "checks", label: "이번 주 지킬 것", items: ["장거리 한 번", "근력 두 번", "평일 외식 두 번까지"] }] });

    // 대화 안 문서
    const docs = new DocStore(path.join(dataDir, DOCS_DIR), () => now - 4 * HOUR);
    const move = docs.create("이사 업체 비교", MOVE_HTML);
    const race = docs.create("하프 마라톤 12주 계획", RACE_HTML);
    const thread = (db.prepare("SELECT id FROM threads LIMIT 1").get() as { id: string }).id;
    const msg = db.prepare("INSERT INTO messages (id, thread_id, role, content, status, model, meta, created_at) VALUES (?, ?, ?, ?, 'complete', ?, ?, ?)");
    const say = (min: number, ask: string, answer: string, doc: { id: string; title: string }) => {
      msg.run(`demo-${doc.id}-q`, thread, "user", ask, null, null, iso(min + 1));
      msg.run(`demo-${doc.id}-a`, thread, "assistant", answer, "preview", JSON.stringify({ docs: [{ id: doc.id, v: 1, title: doc.title }] }), iso(min));
    };
    say(26 * 60, "하프 마라톤 준비 계획을 표로 만들어 줘", "12주 계획을 문서로 만들었어요. 긴 달리기는 토요일 아침에 맞췄어요.", race);
    say(25 * 60, "이사 업체 세 곳 비교해서 보여 줘", "세 곳을 표로 견줬어요. 사다리차까지 치면 **가람 이사**가 가장 싸요.", move);

    // 처음 온 사람에게 열어 둘 탭(그 뒤로는 방문자마다 자기 브라우저에 둔다 — demo.js)
    const at = iso(5);
    const first = boards.list()[0]!;
    const tab = (id: string, hash: string, title: string, name: string | null = null) => ({ id, hash, title, by: "me", at, name });
    // 루틴의 다음·지난 때는 「매주 월요일 09:00」 글과 맞게 셈한다(dow: 0 일요일, null 이면 날마다)
    const slot = (dow: number | null, hour: number, dir: 1 | -1) => {
      for (let d = 0; ; d += dir) {
        const t = dayStart + d * DAY + hour * HOUR;
        if ((dow === null || new Date(t + 9 * HOUR).getUTCDay() === dow) && (dir === 1 ? t > now : t < now)) return t;
      }
    };
    const routine = (id: string, name: string, when: string, dow: number | null, hour: number, paused = false) => {
      const last = slot(dow, hour, -1);
      return { id, account: "u1:demo", name, when, paused, nextAt: paused ? null : new Date(slot(dow, hour, 1)).toISOString(), last: { at: new Date(last).toISOString(), running: false, session: `s-${id}`, updatedAt: last }, parentSession: null };
    };
    const mic = (id: string, kind: string, name: string, state: string, battery: number | null) => ({ id, kind, name, state, connected: state !== "offline", heard: state === "heard", lastSoundAt: iso(1), lastSeenAt: iso(1), connectedAt: state === "offline" ? null : iso(140), battery });
    const google = { clientConfigured: true, connected: true, email: "me@example.com", scopes: [], missingScopes: [], connectedAt: iso(60 * 24 * 40), lastOkAt: iso(4), needsReconnect: false, lastError: null };
    const overlay = {
      "/api/tabs": { tabs: [tab("t-otto", "#/otto", "OTTO"), tab("t-today", "#/today", "오늘"), tab("t-work", "#/workshop", "WORK"), tab("t-board", `#/board/${first.id}`, first.title, first.title)] },
      "/api/aside/routines": { routines: [routine("r1", "아침 뉴스 세 줄 요약", "매일 07:00", null, 7), routine("r2", "이사 매물 새로 나온 것 보기", "매주 월요일 09:00", 1, 9), routine("r3", "러닝화 할인 확인", "매주 금요일 18:00", 5, 18), routine("r4", "도서관 반납일 확인", "매주 수요일 10:00", 3, 10, true)], failed: [] },
      "/api/g2/mics": { mics: [mic("g2-demo", "glasses", "G2 안경", "heard", 82), mic("web-phone-mic", "phone", "폰 마이크", "standby", null), mic("mac-demo", "external", "맥 마이크", "offline", null)], selection: { pinned: null, heard: "g2-demo" } },
      "/api/google/status": google,
    };
    // core 의 답에 이 칸만 덮는다. Google 은 「연결됨」으로 — 공개 쪽에 비밀 값을 넣는 칸을 보이지 않는다
    const merge = { "/api/settings": { google }, "/api/aside": { available: true } };
    fs.writeFileSync(path.join(dataDir, "overlay.json"), JSON.stringify({ overlay, merge }));
  } finally {
    db.close();
  }
}

const dir = process.argv[process.argv.indexOf("--data-dir") + 1];
if (process.argv.includes("--data-dir") && dir) await buildDemo(path.resolve(dir));

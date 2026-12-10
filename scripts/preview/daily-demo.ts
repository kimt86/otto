// 미리 보기: 매일 질문(O-29) 화면 확인용 — 오늘 날짜로 아침 질문·저녁 흐름·일기 초안을 만들어 둔다(모델 없이 규칙 길).
//   node scripts/preview/daily-demo.ts --data-dir <폴더> --at morning|evening|draft
// morning: 아침 질문 하나가 열려 있음(저녁 시각을 23:59 로 미뤄 저녁 자리는 아직) · evening: 아침·저녁 첫 질문에 답하고 둘째가 열려 있음
// draft: 저녁까지 다 답하고 밤 일기 초안(#/today/diary/<오늘>)이 있음. 답은 지어낸 것 — 실제 사람의 답이 아니다.
// 운영 데이터 폴더(data/)는 거절한다. 같은 폴더에 다시 돌리면 그날 매일 질문 줄을 지우고 새로 만든다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DailyService } from "../../apps/core/src/daily/service.ts";
import { openDb } from "../../apps/core/src/db/db.ts";
import { Repo } from "../../apps/core/src/db/repo.ts";
import { EventBus } from "../../apps/core/src/events/bus.ts";
import { FactMemory } from "../../apps/core/src/memory/facts.ts";
import { PlanStore } from "../../apps/core/src/plan/store.ts";
import { RecordRegistry } from "../../apps/core/src/records/registry.ts";
import { RecordStore } from "../../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../../apps/core/src/records/workout.ts";
import { DAILY_GOALS } from "./daily-seed.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const arg = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const dataDir = arg("--data-dir");
const at = (arg("--at") ?? "evening") as "morning" | "evening" | "draft";
if (!dataDir) throw new Error("--data-dir <폴더> 가 필요해요");
const abs = path.resolve(dataDir);
if (abs === path.join(REPO, "data")) throw new Error("운영 데이터 폴더(data/)에는 쓰지 않아요");

const KST_MS = 9 * 3600_000;
const today = new Date(Date.now() + KST_MS).toISOString().slice(0, 10);
const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
let now = Date.parse(`${today}T08:01:00+09:00`);
const db = openDb(path.join(abs, "otto.db"));
const repo = new Repo(db);
const registry = new RecordRegistry();
registry.register(WORKOUT_APP);
const records = new RecordStore(repo, registry);
const plan = new PlanStore({ repo, records: () => records, now: () => now });
const svc = new DailyService({
  repo,
  now: () => now,
  plan: () => plan,
  records: () => records,
  facts: () => new FactMemory(repo, new EventBus(repo), () => now),
  notify: async () => {},
  model: null,
  log: (m) => console.log(`· ${m}`),
});

// 목표·오늘 기록(처음 한 번)
if (!repo.getKv("preview.daily_seeded")) {
  for (const g of DAILY_GOALS) {
    const { goal } = await plan.create({ text: g.text, level: "year" });
    if (g.obstacle) repo.setKv(`plan.goal.obstacle.${goal.id}`, JSON.stringify(g.obstacle));
  }
  const ts = new Date().toISOString();
  db.prepare("INSERT INTO rec_calendar (date, start_time, title, place, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(today, "10:00", "주간 회의", "", ts, ts);
  db.prepare("INSERT INTO rec_calendar (date, start_time, title, place, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(today, "19:30", "테니스 동호회", "동네 테니스장", ts, ts);
  db.prepare("INSERT INTO rec_calendar (date, start_time, title, place, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(tomorrow, "18:30", "아이 학원 상담", "", ts, ts);
  db.prepare("INSERT INTO rec_workout (date, kind, title, duration_s, metrics_json, created_at, updated_at) VALUES (?, 'other', '테니스', 5400, '{}', ?, ?)").run(today, ts, ts);
  db.prepare("INSERT INTO rec_meal (date, slot, food, created_at, updated_at) VALUES (?, 'lunch', '제육볶음', ?, ?)").run(today, ts, ts);
  db.prepare("INSERT INTO rec_meal (date, slot, food, created_at, updated_at) VALUES (?, 'dinner', '김밥', ?, ?)").run(today, ts, ts);
  const s = new Date(Date.parse(`${today}T12:30:00+09:00`)).toISOString();
  const { id } = db.prepare("INSERT INTO listen_conversations (device_id, started_at, ended_at, status, segments, chars) VALUES ('g2-test', ?, ?, 'closed', 2, 0) RETURNING id").get(s, s) as { id: number };
  db.prepare("INSERT INTO listen_segments (conversation_id, start_at, end_at, text, speaker) VALUES (?, ?, ?, ?, '1')").run(id, s, s, "보고서는 금요일까지 초안만 주세요");
  db.prepare("INSERT INTO listen_segments (conversation_id, start_at, end_at, text, speaker) VALUES (?, ?, ?, ?, '2')").run(id, s, s, "연말이라 다들 정신없네요");
  db.prepare("INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'fake', ?, ?)").run(
    id,
    id,
    s,
    s,
    "점심에 팀원과 연말 보고서 일정을 이야기했다",
    ts,
    ts,
  );
  repo.setKv("preview.daily_seeded", "1");
}

// 그날 매일 질문 줄은 새로
db.prepare("DELETE FROM daily_asks WHERE day = ?").run(today);
db.prepare("DELETE FROM daily_drafts WHERE day = ?").run(today);
for (const k of ["fired.morning", "fired.evening", "why", "done", "topup", "low", "crisis"]) db.prepare("DELETE FROM kv WHERE key = ?").run(k.startsWith("fired") ? `daily.${k}.${today}` : `daily.${k}.${today}`);

const answerOpen = async (slot: "morning" | "evening", n: number, texts: string[]) => {
  for (let i = 0; i < n; i++) {
    const a = svc.asks(today, slot).find((x) => x.status === "open");
    if (!a) return;
    now += 60_000;
    if (a.form === "choice" && a.choices.length) await svc.answer(a.id, { choice: a.qid === "e13_feeling_word" ? 0 : 0 });
    else if (a.form === "scale") await svc.answer(a.id, { text: "6" });
    else await svc.answer(a.id, { text: texts[i] ?? texts.at(-1)! });
  }
};

repo.setKv("daily.mode", "on");
// 미리 보기 core 는 질문 시각을 리듬(저녁 정리)에서 읽는다(O-29 알림 묶기) — 아침 화면이면 저녁 자리가 안 열리게 미뤄 둔다(이 미리 보기 폴더만)
for (const k of ["rhythm.weekday.wrap", "rhythm.weekend.wrap"]) repo.setKv(k, at === "morning" ? "23:59" : "21:30");
if (at === "morning") {
  repo.setKv("daily.evening", "23:59");
  await svc.ensureSlot(today, "morning");
} else {
  repo.setKv("daily.evening", "00:01");
  await svc.ensureSlot(today, "morning");
  await answerOpen("morning", 2, ["퇴근하고 9시", "보고서 초안 넘기기"]);
  now = Date.parse(`${today}T21:01:00+09:00`);
  await svc.ensureSlot(today, "evening");
  if (at === "evening") await answerOpen("evening", 1, ["보고서 초안 넘김"]);
  else {
    await answerOpen("evening", 6, ["보고서 초안 넘김, 어제 미리 해둬서", "테니스 치고 온 저녁", "스트레칭 10분"]);
    now = Date.parse(`${today}T23:00:30+09:00`);
    await svc.build(today);
  }
}
for (const a of svc.asks(today)) console.log(`${a.slot} ${a.kind} ${a.status} [${a.qid}] ${a.text}${a.answer ? ` → ${a.answer}` : ""}${a.reflection ? ` (${a.reflection})` : ""}`);
const d = svc.draftRow(today);
if (d) for (const s of d.sentences) console.log(`초안 [${s.src}] ${s.text}`);
console.log(`열기: #/today${d ? ` · #/today/diary/${today}` : ""}`);
db.close();

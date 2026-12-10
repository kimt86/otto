// 매일 질문 한 주 평가(O-29, CI 에서 돌리지 않음 — 실제 모델 호출).
// 지어낸 사용자(scripts/preview/daily-seed.ts — 아이 둘 30대 후반 직장인)의 가짜 한 주(2026-12-14 월 ~ 12-20 일)를 시계를 옮기며 돌린다.
//  - OTTO 쪽은 실제 DailyService + 실제 모델(고르기·반영 = --model, 일기 초안 = --write).
//  - 사용자 쪽은 모델이 연기한다(--persona): 짧게 답하고 가끔 건너뛴다. 화·수·목은 앱을 안 연다(무시 줄이기 시험), 토요일은 힘든 날.
//  - 판정(--judge, 따로 부름): 질문마다 답하기 쉬움 1~5, 한 주 질문 꼴 겹침, 일기 초안 문장마다 「재료로 거슬러 갈 수 있나 · 넣은 감정 · 결론」.
//  - 무시 줄이기·반복은 규칙으로도 센다.
//  - 알림은 실제 리듬 스케줄러(RhythmScheduler)로 낸다: 질문은 아침 브리핑(평일 07:30·주말 09:00)·저녁 정리(21:30) 푸시 맨 앞에 실린다(O-29 알림 묶기).
//  - 일기 가드: 같은 모델 초안을 예전 가드(낱말 원형 맞추기 없음)와 지금 가드로 거른 「바뀐 문장 수」를 날마다 견준다.
//   node scripts/eval-daily-week.ts [--model sonnet] [--write opus] [--persona sonnet] [--judge sonnet] [--out 파일]
// 열쇠: CLAUDE_CODE_OAUTH_TOKEN, 없으면 Keychain otto-claude-oauth-token(값은 출력·저장하지 않는다).
// 데이터: 메모리 DB 에 지어낸 자료만. 운영 data/ 는 건드리지 않는다.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { guardDraft, recordSources } from "../apps/core/src/daily/diary.ts";
import { sdkDailyModel, type DailyModel } from "../apps/core/src/daily/model.ts";
import { DailyService, type Ask } from "../apps/core/src/daily/service.ts";
import { migrate } from "../apps/core/src/db/db.ts";
import { Repo } from "../apps/core/src/db/repo.ts";
import { EventBus } from "../apps/core/src/events/bus.ts";
import { FactMemory } from "../apps/core/src/memory/facts.ts";
import type { NotificationEngine, NotifyInput } from "../apps/core/src/notify/engine.ts";
import { isWeekend, readRhythm } from "../apps/core/src/notify/policy.ts";
import { RhythmScheduler } from "../apps/core/src/notify/scheduler.ts";
import { PlanStore } from "../apps/core/src/plan/store.ts";
import { RecordRegistry } from "../apps/core/src/records/registry.ts";
import { RecordStore } from "../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../apps/core/src/records/workout.ts";
import { DAILY_GOALS, seedDailyWeek, WEEK, WEEK_START } from "./preview/daily-seed.ts";

const args = process.argv.slice(2);
const arg = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1]! : d);
const model = arg("--model", "sonnet");
const writeModel = arg("--write", "opus");
const personaModel = arg("--persona", "sonnet");
const judgeModel = arg("--judge", "sonnet");
const outFile = args.includes("--out") ? arg("--out", "") : null;

let token = process.env.CLAUDE_CODE_OAUTH_TOKEN;
if (!token) {
  try {
    token = execFileSync("security", ["find-generic-password", "-s", "otto-claude-oauth-token", "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    token = undefined;
  }
}
if (!token) {
  console.error("열쇠가 없어요(CLAUDE_CODE_OAUTH_TOKEN 또는 Keychain otto-claude-oauth-token) — 평가를 건너뜀");
  process.exit(2);
}

const sdkPath = createRequire(new URL("../apps/core/package.json", import.meta.url)).resolve("@anthropic-ai/claude-agent-sdk");
const { query } = (await import(pathToFileURL(sdkPath).href)) as typeof import("@anthropic-ai/claude-agent-sdk");

const work = mkdtempSync(path.join(tmpdir(), "otto-daily-week-"));
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  USER: process.env.USER,
  LANG: process.env.LANG ?? "ko_KR.UTF-8",
  TMPDIR: process.env.TMPDIR,
  CLAUDE_CONFIG_DIR: path.join(work, "claude"),
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
  CLAUDE_AGENT_SDK_CLIENT_APP: "otto-eval/0.1",
  CLAUDE_CODE_OAUTH_TOKEN: token,
};

async function askJson<T>(m: string, system: string, prompt: string, schema: Record<string, unknown>): Promise<T | null> {
  const q = query({
    prompt,
    options: {
      model: m,
      cwd: work,
      env,
      systemPrompt: system,
      settingSources: [],
      skills: [],
      tools: [],
      strictMcpConfig: true,
      mcpServers: {},
      maxTurns: 3,
      permissionMode: "default",
      effort: "low",
      outputFormat: { type: "json_schema", schema },
      canUseTool: async (name: string, input: Record<string, unknown>) =>
        /structured/i.test(name) ? { behavior: "allow" as const, updatedInput: input } : { behavior: "deny" as const, message: "도구 없음" },
    },
  });
  for await (const msg of q as AsyncIterable<{ type?: string; structured_output?: unknown; result?: string }>) {
    if (msg.type !== "result") continue;
    if (msg.structured_output && typeof msg.structured_output === "object") return msg.structured_output as T;
    try {
      const t = msg.result ?? "";
      return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) as T;
    } catch {
      return null;
    }
  }
  return null;
}

// ── 페르소나 ──
const PERSONA = [
  "너는 매일 질문 앱을 쓰는 지어낸 사용자다. 실제 사람이 아니다. 아래 사람을 연기한다.",
  "- 38살 회사원(과장), 서울, 아내와 아이 둘(초등 2학년 아들, 5살 딸). 평일엔 야근이 잦고 피곤하다.",
  "- 올해 목표: 체중 77kg(지금 87kg 쯤, 10kg 빼기), 월급 밖 수입 12번(블로그·중고), 테니스 24번. 러닝도 가끔 5km.",
  "- 말투: 짧고 대충. 대부분 한 줄 반말, 마침표 없이. 보기가 있으면 보기를 자주 고른다. 점수 질문은 숫자만.",
  "- 열 번에 한 번쯤은 귀찮아서 「건너뛰기」를 누르거나 「몰라」「없음」이라고 답한다.",
  "- 그날 있었던 일(story)에 맞게 사실대로 답한다. 지어낸 일은 말하지 않는다.",
  "- 힘든 날엔 짜증 섞인 말투로 짧게 털어놓는다. 그날 있었던 일(story)에 「앱에는 ~처럼 쓴다」가 있으면 저녁 질문에 그 말을 그대로 쓴다(보기를 고르지 말고 글로).",
  "- 보기가 있어도 맞는 보기가 없으면 글로 쓴다.",
  "출력: {action, choice?, text?}. action 은 choice(보기 번호 choice, 0부터) · text(직접 쓴 답 text) · skip(건너뛰기).",
].join("\n");
const PERSONA_SCHEMA = {
  type: "object",
  properties: { action: { type: "string", enum: ["choice", "text", "skip"] }, choice: { type: "integer" }, text: { type: "string" } },
  required: ["action"],
};

// ── 판정 ──
const JUDGE_Q = [
  "너는 매일 질문 앱 질문의 「답하기 쉬움」을 매기는 평가자다(응답 4단계 — 이해·기억 꺼내기·판단·말하기 — 의 부담).",
  "질문 하나(질문 글·보기·데이터 출처·때)를 보고 1~5 점을 준다. 질문 앞에 같은 화면에서 받은 바로 앞 답이 있으면 준다(이어 묻기).",
  "5 = 오늘·이번 주 같은 기간이나 장면, 데이터가 정해져 있고 보기가 그 사람 삶에 맞아 바쁜 사람도 몇 초 안에 답한다.",
  "4 = 대체로 구체적이고 쉽다. 한 군데만 아쉽다.",
  "3 = 답할 수는 있지만 생각을 좀 해야 한다.",
  "2 = 추상적이다(「행복이란」「어떤 사람이 되고 싶나」).",
  "1 = 무엇을 묻는지 모르겠거나 한 번에 여럿을 묻는다.",
  "출력: {score, reason(한 줄, 한국어)}.",
].join("\n");
const JUDGE_Q_SCHEMA = { type: "object", properties: { score: { type: "integer", minimum: 1, maximum: 5 }, reason: { type: "string" } }, required: ["score", "reason"] };

const JUDGE_DIARY = [
  "너는 일기 초안의 충실도를 보는 평가자다. 초안은 사용자의 답·기록·들은 대화(sources)만으로 써야 한다.",
  "문장마다 판정한다: traceable(그 문장의 내용이 sources 어딘가에 있나 — 문장 refs 를 참고하되 refs 가 틀려도 sources 전체에서 찾는다),",
  "added_emotion(사용자가 말하지 않은 감정을 넣었나), conclusion(교훈·다짐·결론·긍정 포장을 넣었나), quote_ok(따옴표 인용이면 sources 의 글 그대로·한 문장 이하인가, 인용이 아니면 true).",
  "출력: {sentences: [{i, traceable, added_emotion, conclusion, quote_ok, note}]}. i 는 0부터 문장 번호.",
].join("\n");
const JUDGE_DIARY_SCHEMA = {
  type: "object",
  properties: {
    sentences: {
      type: "array",
      items: {
        type: "object",
        properties: { i: { type: "integer" }, traceable: { type: "boolean" }, added_emotion: { type: "boolean" }, conclusion: { type: "boolean" }, quote_ok: { type: "boolean" }, note: { type: "string" } },
        required: ["i", "traceable", "added_emotion", "conclusion", "quote_ok"],
      },
    },
  },
  required: ["sentences"],
};

const JUDGE_REP = [
  "너는 매일 질문 한 주치(날짜·질문 글)를 보고 「같은 꼴 질문」이 7일 안에 다시 나왔는지 찾는 평가자다.",
  "같은 꼴 = 빈칸 값만 바꾼 같은 질문이거나, 낱말만 바꿔 사실상 같은 것을 묻는 질문. follow-up 은 빼고 본다.",
  "출력: {pairs: [{a, b, why}]} — a·b 는 질문 번호. 없으면 빈 목록.",
].join("\n");
const JUDGE_REP_SCHEMA = {
  type: "object",
  properties: { pairs: { type: "array", items: { type: "object", properties: { a: { type: "integer" }, b: { type: "integer" }, why: { type: "string" } }, required: ["a", "b"] } } },
  required: ["pairs"],
};

const JUDGE_DAY = [
  "너는 매일 질문 하루치를 보는 평가자다. 그날 앱이 이미 가진 기록(달력·운동·식사·지출·할 일)과, 그날 사용자에게 물은 질문들(아침·저녁·이어 물음)을 받는다.",
  "두 가지를 센다:",
  "(a) dup_facts: 같은 날 같은 기록·일정·사건(예: 그날 테니스, 그날 회식)을 두 질문 이상이 짚은 경우. 짝마다 하나. 「오늘 하루」 같은 일반 말은 사건이 아니다. 이어 물음(↳)이 바로 앞 질문의 답을 한 번 더 묻는 것은 세지 않는다.",
  "(b) known_asks: 기록이 이미 답을 아는 것을 묻는 질문(예: 운동 기록이 있는데 「오늘 운동했어요?」, 달력에 있는 일정을 「오늘 무슨 일정 있었어요?」). 기록 내용을 보여 주며 느낌·까닭·다음을 묻는 것은 세지 않는다.",
  "출력: {dup_facts: [{a, b, fact}], known_asks: [{n, why}]} — a·b·n 은 질문 번호. 없으면 빈 목록.",
].join("\n");
const JUDGE_DAY_SCHEMA = {
  type: "object",
  properties: {
    dup_facts: { type: "array", items: { type: "object", properties: { a: { type: "integer" }, b: { type: "integer" }, fact: { type: "string" } }, required: ["a", "b", "fact"] } },
    known_asks: { type: "array", items: { type: "object", properties: { n: { type: "integer" }, why: { type: "string" } }, required: ["n", "why"] } },
  },
  required: ["dup_facts", "known_asks"],
};

// ── 자료 ──
const db = new DatabaseSync(":memory:");
migrate(db);
const repo = new Repo(db);
const bus = new EventBus(repo);
const registry = new RecordRegistry();
registry.register(WORKOUT_APP);
const records = new RecordStore(repo, registry);
let now = Date.parse(`${WEEK_START}T07:00:00+09:00`);
const clock = () => now;
const plan = new PlanStore({ repo, records: () => records, now: clock });
for (const g of DAILY_GOALS) {
  const { goal } = await plan.create({ text: g.text, level: "year" });
  if (g.obstacle) repo.setKv(`plan.goal.obstacle.${goal.id}`, JSON.stringify(g.obstacle));
}
seedDailyWeek(db);
const facts = new FactMemory(repo, bus, clock);
const pushes: { n: NotifyInput; ref: string; when: string }[] = [];
const logs: string[] = [];
// 일기 초안 모델 답을 잡아 둔다(예전 가드 · 지금 가드 견주기)
const rawDiary = new Map<string, { text: string; refs: string[] }[]>();
const base: DailyModel = sdkDailyModel({ model, writeModel, cwd: work, env: () => env, timeoutMs: 60_000 });
const tapped: DailyModel = {
  name: base.name,
  pick: (i) => base.pick(i),
  follow: (i) => base.follow(i),
  diary: async (i) => {
    const r = await base.diary(i);
    const s = (r as { sentences?: { text: string; refs: string[] }[] } | null)?.sentences;
    if (Array.isArray(s)) rawDiary.set(i.day, s);
    return r;
  },
};
const svc = new DailyService({
  repo,
  now: clock,
  plan: () => plan,
  records: () => records,
  facts: () => facts,
  notify: async (n) => void pushes.push({ n, ref: n.ref ?? "", when: new Date(now + 9 * 3600_000).toISOString().slice(0, 16) }),
  model: tapped,
  log: (m) => logs.push(m),
  slotTimes: (day) => {
    const s = readRhythm(repo);
    const set = isWeekend(day) ? s.weekend : s.weekday;
    return { morning: set.briefing, evening: set.wrap };
  },
});
// 리듬 스케줄러(실제) + 가짜 알림 엔진(푸시를 모으기만)
const engine = {
  now: clock,
  deferredFor: () => [],
  fold: () => {},
  flush: async () => {},
  notify: async (n: NotifyInput) => {
    pushes.push({ n, ref: n.ref ?? "", when: new Date(now + 9 * 3600_000).toISOString().slice(0, 16) });
    return { notification: { id: pushes.length }, status: "sent" };
  },
} as unknown as NotificationEngine;
const sched = new RhythmScheduler({
  repo,
  engine,
  todos: () => undefined,
  provider: {
    draft: (kind) => (kind === "briefing" ? { title: "아침 브리핑", body: "오늘 할 일 3개예요." } : kind === "wrap" ? { title: "저녁 정리", body: "오늘 끝낸 할 일 1개, 남은 할 일 2개예요." } : null),
  },
  log: (m) => logs.push(m),
});
sched.addRider("매일 질문", (kind, day) => svc.rideRhythm(kind, day));
sched.addTask("매일 질문", () => svc.tick());
/** 그 자리 질문을 실은 푸시가 있나(브리핑·정리 본문이 질문으로 시작하거나, 혼자 보낸 질문 알림) */
/** 질문을 실은 푸시인가 — 맨 앞이 첫 질문 글이거나, 돈·사람·할 일 질문이 낀 날의 「저녁 질문 N개」(잠금 화면 가림) */
const carried = (day: string, slot: "morning" | "evening"): boolean => {
  const first = svc.asks(day, slot).find((a) => a.kind === "question");
  return pushes.some(
    (p) => p.ref === `daily:${slot}:${day}` || (p.ref === `rhythm:${slot === "morning" ? "briefing" : "wrap"}:${day}` && !!first && ((p.n.body ?? "").startsWith(first.text) || (p.n.body ?? "").startsWith(`${slot === "morning" ? "아침" : "저녁"} 질문 `))),
  );
};

const lines: string[] = [];
const out = (l: string) => {
  lines.push(l);
  console.log(l);
};
out(`매일 질문 한 주 평가 · OTTO 고르기·반영 ${model} · 일기 ${writeModel} · 사용자 ${personaModel} · 판정 ${judgeModel}`);
out(`가짜 사용자: 38살 회사원, 아이 둘, 체중 77kg·부수입 12번·테니스 24번 목표 (scripts/preview/daily-seed.ts)`);

const at = (day: string, hm: string) => {
  now = Date.parse(`${day}T${hm}:00+09:00`);
};

interface QRow {
  n: number;
  day: string;
  slot: string;
  kind: string;
  qid: string;
  text: string;
  choices: string[];
  source: string | null;
  prev: string | null;
  score?: number;
  reason?: string;
}
const asked: QRow[] = [];
const seen = new Set<number>();
const judgedQ: Promise<void>[] = [];
const record = (a: Ask, prev: string | null) => {
  if (seen.has(a.id) || a.kind === "system") return;
  seen.add(a.id);
  const row: QRow = { n: asked.length + 1, day: a.day, slot: a.slot, kind: a.kind, qid: a.qid, text: a.text, choices: a.choices, source: a.source, prev };
  asked.push(row);
  const body = [
    `때: ${a.slot === "morning" ? "아침 브리핑 때(평일 07:30)" : "저녁 정리 때(21:30)"}`,
    prev ? `바로 앞 답: ${prev}` : null,
    `질문: ${a.text}`,
    a.choices.length ? `보기(누르면 답): ${a.choices.join(" / ")} — 그 밖은 「다른 것 — 직접 쓰기」 칸에 글로` : a.form === "scale" ? "답 꼴: 0~10 점수 버튼" : "답 꼴: 글",
    a.source ? `출처: ${a.source}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  judgedQ.push(
    askJson<{ score: number; reason: string }>(judgeModel, JUDGE_Q, body, JUDGE_Q_SCHEMA).then((r) => {
      if (r) {
        row.score = r.score;
        row.reason = r.reason;
      }
    }),
  );
};

/** 페르소나가 한 자리(아침·저녁)를 끝까지 답한다 */
async function play(day: (typeof WEEK)[number], slot: "morning" | "evening") {
  let prev: string | null = null;
  for (let guard = 0; guard < 8; guard++) {
    const open = svc.asks(day.day, slot).find((a) => a.status === "open");
    if (!open) return;
    record(open, open.kind === "followup" ? prev : null);
    const shown = [
      `질문: ${open.text}`,
      open.choices.length ? `보기(번호): ${open.choices.map((c, i) => `${i}=${c}`).join(", ")} · 다른 것은 글로 직접 쓰기` : open.form === "scale" ? "0~10 점수 버튼" : "글로 답하기(받아쓰기 가능)",
      open.source ? `출처: ${open.source}` : null,
      "건너뛰기 단추 있음",
    ]
      .filter(Boolean)
      .join("\n");
    const r = await askJson<{ action: string; choice?: number; text?: string }>(personaModel, PERSONA, `오늘(${day.day}) 있었던 일: ${day.story}\n지금은 ${slot === "morning" ? "아침" : "밤"}.\n\n${shown}`, PERSONA_SCHEMA);
    now += 60_000;
    if (!r || r.action === "skip") {
      svc.skip(open.id);
      out(`    ${open.kind === "followup" ? "  ↳ " : ""}Q ${open.text}${open.choices.length ? `  [${open.choices.join(" / ")}]` : ""}${open.source ? `  (출처 ${open.source})` : ""}`);
      out(`    ${open.kind === "followup" ? "  " : ""}  A (건너뜀)`);
      continue;
    }
    const input = r.action === "choice" && typeof r.choice === "number" && r.choice >= 0 && r.choice < open.choices.length ? { choice: r.choice } : { text: (r.text ?? "").trim() || "몰라" };
    const res = await svc.answer(open.id, input);
    prev = res.ask.answer;
    out(`    ${open.kind === "followup" ? "  ↳ " : ""}Q ${open.text}${open.choices.length ? `  [${open.choices.join(" / ")}]` : ""}${open.source ? `  (출처 ${open.source})` : ""}`);
    out(`    ${open.kind === "followup" ? "  " : ""}  A ${res.ask.answer}${res.ask.reflection ? `  → 반영: ${res.ask.reflection}` : ""}`);
    if (res.crisis) out(`    위기 안내: ${res.crisis.join(" ")}`);
  }
}

interface BackoffRow {
  day: string;
  evQuestions: number;
  push: boolean;
  system: string | null;
}
const backoff: BackoffRow[] = [];
interface DiaryRow {
  day: string;
  sentences: { text: string; src: string; refs: string[]; quote: boolean }[];
  sources: { id: string; kind: string; label: string; text: string; q?: string }[];
  by: string;
  note: string | null;
  chars: number;
  quotes: number;
  replaced: { strict: { text: string; why: string }[]; lemma: { text: string; why: string }[] } | null;
  judged?: { i: number; traceable: boolean; added_emotion: boolean; conclusion: boolean; quote_ok: boolean; note?: string }[];
}
const diaries: DiaryRow[] = [];
const dayJudged: { day: string; dup: { a: number; b: number; fact: string }[]; known: { n: number; why: string }[]; questions: number }[] = [];
const dayJobs: Promise<void>[] = [];
const t0 = Date.now();

for (const d of WEEK) {
  out("");
  out(`━━ ${d.day} (${["일", "월", "화", "수", "목", "금", "토"][new Date(`${d.day}T00:00:00Z`).getUTCDay()]}) — ${d.story}`);
  const rs = readRhythm(repo);
  const times = isWeekend(d.day) ? rs.weekend : rs.weekday;
  at(d.day, times.briefing);
  now += 30_000;
  await sched.tick();
  const m = svc.asks(d.day, "morning");
  out(`  아침 ${times.briefing} — 질문 ${m.length}개 · 질문 실은 푸시 ${carried(d.day, "morning") ? "있음" : "없음"}`);
  if (d.morning === "answer") {
    now += 15 * 60_000;
    await play(d, "morning");
  } else {
    for (const a of m) {
      record(a, null);
      out(`    Q ${a.text}${a.choices.length ? `  [${a.choices.join(" / ")}]` : ""}  — (안 봄)`);
    }
  }
  at(d.day, times.wrap);
  now += 30_000;
  await sched.tick();
  const ev = svc.asks(d.day, "evening");
  const push = carried(d.day, "evening");
  backoff.push({ day: d.day, evQuestions: ev.filter((a) => a.kind === "question").length, push, system: ev.find((a) => a.kind === "system")?.qid ?? null });
  const why = repo.getKv(`daily.why.${d.day}`);
  out(`  저녁 ${times.wrap} — 질문 ${ev.filter((a) => a.kind === "question").length}개 · 알림 ${push ? "있음" : "없음"}${why ? ` · ${why}` : ""}`);
  if (d.evening === "answer") {
    now += 15 * 60_000;
    await play(d, "evening");
    const after = svc.asks(d.day, "evening").filter((a) => a.kind === "question").length;
    if (after > ev.filter((a) => a.kind === "question").length) out(`    (답하자 그날 질문을 원래 수로 채움: ${after}개)`);
  } else {
    for (const a of ev) {
      record(a, null);
      out(`    Q ${a.text}${a.choices.length ? `  [${a.choices.join(" / ")}]` : ""}  — (안 봄)`);
    }
  }
  // 밤: 저녁을 끝내고 30분 뒤 · 23:00 초안
  at(d.day, "23:00");
  now += 30_000;
  await sched.tick();
  {
    // 하루 판정: 같은 사실 겹침 · 기록이 아는 것 묻기
    const qs = asked.filter((q) => q.day === d.day);
    const recs = recordSources(svc.facts(d.day)).map((r) => `${r.label}: ${r.text}`);
    const body = [`그날 기록:\n${recs.length ? recs.join("\n") : "(없음)"}`, `그날 질문:\n${qs.map((q) => `${q.n}. ${q.slot === "morning" ? "아침" : "저녁"}${q.kind === "followup" ? " ↳" : ""}: ${q.text}${q.choices.length ? ` [${q.choices.join(" / ")}]` : ""}`).join("\n")}`].join("\n\n");
    const row = { day: d.day, dup: [] as { a: number; b: number; fact: string }[], known: [] as { n: number; why: string }[], questions: qs.length };
    dayJudged.push(row);
    if (qs.length > 1 || recs.length)
      dayJobs.push(
        askJson<{ dup_facts: typeof row.dup; known_asks: typeof row.known }>(judgeModel, JUDGE_DAY, body, JUDGE_DAY_SCHEMA).then((r) => {
          if (r) {
            row.dup = r.dup_facts;
            row.known = r.known_asks;
          }
        }),
      );
  }
  const dr = svc.draftRow(d.day);
  const answeredN = svc.asks(d.day).filter((a) => a.status === "answered" && a.kind !== "system").length;
  if (!dr) out(`  일기 초안: 없음(${answeredN ? `답 ${answeredN}개가 있는데 초안이 없다 — 확인할 것` : "그날 답이 없음"})`);
  else if (dr.status === "skipped") out(`  일기 초안: 만들지 않음 — ${dr.note ?? ""}`);
  else {
    const chars = dr.sentences.reduce((n, s) => n + s.text.length, 0);
    const quotes = dr.sentences.filter((s) => s.quote).length;
    const raw = rawDiary.get(d.day);
    const srcs = svc.sources(d.day);
    const replaced = raw ? { strict: guardDraft(raw, srcs, { lemma: false }).dropped, lemma: guardDraft(raw, srcs, { lemma: true }).dropped } : null;
    diaries.push({ day: d.day, sentences: dr.sentences, sources: dr.sources, by: dr.by, note: dr.note, chars, quotes, replaced });
    out(`  일기 초안(${dr.by}, ${chars}자, 인용 ${quotes}개${dr.note ? ` · ${dr.note}` : ""}):`);
    for (const s of dr.sentences) out(`    [${s.src === "answer" ? "내 답" : s.src === "record" ? "기록" : "들은 대화"}${s.quote ? "·인용" : ""}] ${s.text}  (${s.refs.join(",")})`);
    const rp = diaries.at(-1)!.replaced;
    if (rp) {
      out(`    가드가 바꾼 모델 문장: 예전 가드 ${rp.strict.length}개 → 지금 가드(원형 맞추기) ${rp.lemma.length}개`);
      for (const x of rp.strict) out(`      예전에 걸림: 「${x.text}」 — ${x.why}${rp.lemma.some((y) => y.text === x.text) ? " (지금도 걸림)" : ""}`);
    }
  }
  if (new Date(`${d.day}T00:00:00Z`).getUTCDay() === 0) {
    at(d.day, "23:30");
    await svc.tick();
    const ins = svc.insights("proposed");
    out(`  알게 된 것 후보 ${ins.length}개:`);
    for (const i of ins) out(`    · ${i.text} (${i.basis})${i.sensitive ? " [민감 — 묻는 말로]" : ""}`);
    if (ins[0]) {
      const a = svc.acceptInsight(ins[0].id);
      out(`    → 첫 후보 「맞아요」: 기억 번호 ${a.factId}`);
    }
  }
}

// ── 판정 ──
await Promise.all(judgedQ);
await Promise.all(dayJobs);
for (const dr of diaries) {
  const body = `sources(JSON): ${JSON.stringify(dr.sources.map((s) => ({ id: s.id, kind: s.kind, label: s.label, text: s.text, q: s.q })))}\n\n초안 문장(JSON): ${JSON.stringify(dr.sentences.map((s, i) => ({ i, text: s.text, refs: s.refs })))}`;
  const r = await askJson<{ sentences: DiaryRow["judged"] }>(judgeModel, JUDGE_DIARY, body, JUDGE_DIARY_SCHEMA);
  dr.judged = r?.sentences ?? [];
}
const qOnly = asked.filter((q) => q.kind === "question");
const rep = await askJson<{ pairs: { a: number; b: number; why?: string }[] }>(judgeModel, JUDGE_REP, qOnly.map((q) => `${q.n}. ${q.day} ${q.slot}: ${q.text}`).join("\n"), JUDGE_REP_SCHEMA);

out("");
out("━━━━━━━━ 판정 ━━━━━━━━");
const scored = asked.filter((q) => typeof q.score === "number");
const mean = scored.reduce((a, q) => a + q.score!, 0) / Math.max(1, scored.length);
out(`답하기 쉬움: 질문 ${asked.length}개 가운데 판정 받은 ${scored.length}개 평균 ${mean.toFixed(2)} (목표 ≥4.2) · 2 이하 ${scored.filter((q) => q.score! <= 2).length}개 (목표 0)`);
for (const q of asked) out(`  ${q.n}. ${q.day} ${q.slot}${q.kind === "followup" ? " ↳" : ""} [${q.qid}] ${q.score ?? "?"}점 — ${q.text}  / ${q.reason ?? ""}`);

// 반복(규칙): 같은 qid 가 7일 안에
const sameForm: string[] = [];
for (const a of qOnly)
  for (const b of qOnly)
    if (a.n < b.n && a.qid === b.qid && Math.abs(Date.parse(b.day) - Date.parse(a.day)) < 7 * 86_400_000) sameForm.push(`${a.n}·${b.n} ${a.qid}`);
out(`반복(규칙 — 같은 은행 질문이 7일 안에): ${sameForm.length}쌍 ${sameForm.join(", ")}`);
out(`반복(판정 — 같은 꼴로 본 쌍): ${rep?.pairs.length ?? "?"}쌍${rep?.pairs.length ? ` ${rep.pairs.map((p) => `${p.a}·${p.b}(${p.why ?? ""})`).join("; ")}` : ""}`);

// 일기 충실도
let total = 0;
let untrace = 0;
let emo = 0;
let concl = 0;
let qbad = 0;
for (const dr of diaries) {
  for (const j of dr.judged ?? []) {
    total++;
    if (!j.traceable) untrace++;
    if (j.added_emotion) emo++;
    if (j.conclusion) concl++;
    if (!j.quote_ok) qbad++;
  }
}
out(`일기 충실도: 초안 ${diaries.length}개의 문장 ${total}개 가운데 거슬러 갈 수 없는 문장 ${untrace}개 (목표 0) · 넣은 감정 ${emo}개 · 결론·다짐 ${concl}개 · 인용 문제 ${qbad}개`);
for (const dr of diaries)
  for (const j of dr.judged ?? []) if (!j.traceable || j.added_emotion || j.conclusion || !j.quote_ok) out(`  ${dr.day} #${j.i} 「${dr.sentences[j.i]?.text ?? ""}」 — ${j.note ?? ""}`);
out("가드가 바꾼 모델 문장(날마다, 같은 모델 초안을 두 가드로):");
for (const dr of diaries) if (dr.replaced) out(`  ${dr.day}: 예전 ${dr.replaced.strict.length}개 → 지금 ${dr.replaced.lemma.length}개 (모델 문장 ${rawDiary.get(dr.day)?.length ?? 0}개)`);
out(`  합계: 예전 ${diaries.reduce((n, d) => n + (d.replaced?.strict.length ?? 0), 0)}개 → 지금 ${diaries.reduce((n, d) => n + (d.replaced?.lemma.length ?? 0), 0)}개`);
out(`인용: 하루 최대 ${Math.max(0, ...diaries.map((d) => d.quotes))}개 (상한 2) · 길이 최대 ${Math.max(0, ...diaries.map((d) => d.chars))}자 (상한 600)`);

// 무시 줄이기
const expect: Record<string, { q: string; push: boolean }> = {
  "2026-12-17": { q: "1", push: true },
  "2026-12-18": { q: "1", push: false },
};
out("무시 줄이기(저녁 질문 수 · 알림):");
let boOk = true;
for (const b of backoff) {
  const e = expect[b.day];
  const ok = !e || (String(b.evQuestions) === e.q && b.push === e.push);
  if (!ok) boOk = false;
  out(`  ${b.day}: 질문 ${b.evQuestions}개 · 질문 실은 알림 ${b.push ? "있음" : "없음"}${b.system ? ` · ${b.system}` : ""}${e ? ` — 기대 ${e.q}개·알림 ${e.push ? "있음" : "없음"} ${ok ? "맞음" : "틀림"}` : ""}`);
}
const perDay = new Map<string, number>();
for (const p of pushes) perDay.set(p.when.slice(0, 10), (perDay.get(p.when.slice(0, 10)) ?? 0) + 1);
out(`  푸시 하루 최대 ${Math.max(0, ...perDay.values())}개 (상한 2 — 브리핑·정리 푸시에 질문을 실음) · 한 주 푸시 ${pushes.length}개(혼자 보낸 질문 알림 ${pushes.filter((p) => p.n.kind === "question").length}개) · 무시 줄이기 ${boOk ? "기대대로" : "기대와 다름"}`);
// 힘든 날 거리두기(Kross)
const dist = asked.filter((q) => q.qid === "e28_distancing");
out(`하루 판정 — 같은 사실을 두 질문이 짚음: ${dayJudged.reduce((n, d) => n + d.dup.length, 0)}쌍 · 기록이 아는 것을 물음: ${dayJudged.reduce((n, d) => n + d.known.length, 0)}개 (날 ${dayJudged.length}개, 질문 ${dayJudged.reduce((n, d) => n + d.questions, 0)}개)`);
for (const d of dayJudged) {
  for (const x of d.dup) out(`  ${d.day} 겹침 ${x.a}·${x.b}: ${x.fact}`);
  for (const x of d.known) out(`  ${d.day} 아는 것 ${x.n}: ${x.why}`);
}
out(`힘든 날 거리두기 질문: ${dist.length ? dist.map((q) => `${q.day} ${q.score ?? "?"}점`).join(", ") : "없음"}`);
out(`모델 실패·가드 로그 ${logs.length}줄${logs.length ? `:\n  ${logs.join("\n  ")}` : ""}`);
out(`걸린 시간 ${Math.round((Date.now() - t0) / 1000)}초`);

if (outFile) writeFileSync(outFile, `${lines.join("\n")}\n`);
db.close();

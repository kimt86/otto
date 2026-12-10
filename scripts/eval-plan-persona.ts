// 계획 인터뷰 페르소나 평가(O-28, CI 에서 돌리지 않음 — 실제 모델 호출).
// 실제 인터뷰어 모델(heavy, 기본 opus) ↔ 모델이 연기하는 지어낸 사용자(바쁜 30대 후반 직장인 — 짧고 귀찮게 답함)를 끝까지 돌리고,
// 인터뷰어 질문마다 따로 판정 모델이 「답하기 쉬운가」를 1~5 로 매긴다(기간·장면 닻? 보기? 답하는 데 드는 품?).
//   node scripts/eval-plan-persona.ts [--model opus] [--persona sonnet] [--judge sonnet] [--fresh] [--out 파일] [--max 60]
//   --fresh: 지난 계획 없이 처음 세우는 길(기본은 지난 계획이 있어 「그대로 / 다시 보기」부터)
// 출력: 대화 전문 + 질문별 점수·까닭 + model 비율(앱 화면 fixed 를 뺀 것과 넣은 것 둘 다) + 걸린 시간 + 초안.
// 열쇠: CLAUDE_CODE_OAUTH_TOKEN, 없으면 Keychain otto-claude-oauth-token(값은 출력·저장하지 않는다).
// 데이터: 메모리 DB 에 지어낸 기록(persona-seed.ts)만. 운영 data/ 는 건드리지 않는다.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { migrate } from "../apps/core/src/db/db.ts";
import { Repo } from "../apps/core/src/db/repo.ts";
import { PlanInterview, type InterviewView } from "../apps/core/src/plan/interview.ts";
import { sdkInterviewerModel } from "../apps/core/src/plan/interview-model.ts";
import { today } from "../apps/core/src/plan/period.ts";
import { PlanStore } from "../apps/core/src/plan/store.ts";
import { RecordRegistry } from "../apps/core/src/records/registry.ts";
import { RecordStore } from "../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../apps/core/src/records/workout.ts";
import { PERSONA_PLAN, seedPersonaRecords } from "./preview/persona-seed.ts";

const args = process.argv.slice(2);
const arg = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1]! : d);
const model = arg("--model", process.env.OTTO_MODEL_HEAVY ?? "opus");
const personaModel = arg("--persona", "sonnet");
const judgeModel = arg("--judge", "sonnet");
const fresh = args.includes("--fresh");
const outFile = args.includes("--out") ? arg("--out", "") : null;
const maxTurns = Number(arg("--max", "60"));
/** 이 턴마다 한 번은 귀찮은 답을 시킨다(모델 사용자는 보기만 고르기 쉬워서 — 「그대로야/잘 모르겠는데/귀찮아」 길을 꼭 지나게) */
const lazyEvery = Number(arg("--lazy", "4"));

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

// SDK 는 apps/core 에만 깔려 있다 — 그 자리에서 찾는다
const sdkPath = createRequire(new URL("../apps/core/package.json", import.meta.url)).resolve("@anthropic-ai/claude-agent-sdk");
const { query } = (await import(pathToFileURL(sdkPath).href)) as typeof import("@anthropic-ai/claude-agent-sdk");

const work = mkdtempSync(path.join(tmpdir(), "otto-iv-persona-"));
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

/** 도구 없이 JSON 한 번 받기(페르소나·판정) */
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

const PERSONA = [
  "너는 계획 앱의 인터뷰를 받는 지어낸 사용자다. 실제 사람이 아니다. 아래 사람을 연기한다.",
  "- 38살 회사원(과장), 서울, 아내와 아이 둘(초등 2학년 아들, 5살 딸). 평일엔 야근이 잦고 피곤하다.",
  "- 바람: 살을 10kg쯤 빼고 싶다(지금 87kg 정도). 회사 말고 부수입(블로그·중고 판매로 조금 벌어 봄)을 늘리고 싶다. 길게는 경제적 자유.",
  "- 취미: 테니스(동호회, 한 달에 두어 번), 러닝(가끔 5km). 아이들과 주말에 노는 건 좋은데 평일엔 짜증을 낼 때가 있어 미안하다.",
  "- 말투: 바쁜 사람처럼 짧고 대충 답한다. 대부분 한 줄, 반말. 보기가 있으면 보기를 자주 고른다.",
  "- 가끔(다섯 번에 한 번쯤) 「잘 모르겠는데」「귀찮아」「아무거나」처럼 대충 넘기고, 지난번 계획과 같은 걸 물으면 「그대로야」「이것도 그대로」라고 한다.",
  "- 질문이 추상적이면(「어떤 모습을 바라나요」) 진짜 사람처럼 「글쎄」「뭐라고 해야 하지」 하고 답을 잘 못 한다. 질문이 구체적이면 성실하진 않아도 사실대로 짧게 답한다.",
  "- OTTO 가 초안을 내밀면 대체로 받아들이되, 틀린 데가 있으면 짧게 고친다(「10kg 말고 8kg」).",
  "- 지난번 계획(앱에 있음): 건강·돈·가족 모습을 적어 뒀다. 건강은 지난번 그대로라고 생각한다(물으면 「그대로야」). 돈과 가족은 생각이 좀 바뀌어 다시 보고 싶다. 테니스 쪽(취미)도 이번에 보고 싶다.",
  "",
  "출력: {action, picks?, text?}. action 은 choice(보기를 고름 — picks 에 보기 label 을 그대로, 여럿 고르기 화면이면 여러 개) · text(직접 말함 — text 에 한 줄) · dont_know(「잘 모르겠어요」 단추) · skip(「나중에」 단추).",
].join("\n");
const PERSONA_SCHEMA = {
  type: "object",
  properties: { action: { type: "string", enum: ["choice", "text", "dont_know", "skip"] }, picks: { type: "array", items: { type: "string" } }, text: { type: "string" } },
  required: ["action"],
};

const JUDGE = [
  "너는 설문·인터뷰 질문의 「답하기 쉬움」을 매기는 평가자다(응답 4단계 — 이해·기억 꺼내기·판단·말하기 — 의 부담).",
  "질문 하나(반영 줄·질문·보기·데이터 출처)를 보고 1~5 점을 준다.",
  "5 = 기간·장면이 정해져 있고(지난 2주, 내년 이맘때 어느 평일 아침, 기록 숫자) 보기가 그 사람 삶에 맞고, 바쁜 사람도 몇 초 안에 답한다.",
  "4 = 대체로 구체적이고 쉽다. 한 군데(보기 없음, 기간이 조금 넓음)만 아쉽다.",
  "3 = 답할 수는 있지만 생각을 좀 해야 한다(기간 없음, 요약을 시킴).",
  "2 = 추상적이다(「어떤 모습을 바라나요」「방향은?」) — 바쁜 사람은 「글쎄」로 답하기 쉽다.",
  "1 = 무엇을 묻는지 모르겠거나 한 번에 여럿을 묻는다.",
  "확인 화면(「이대로 좋아요」 초안 확인, 고르기만 하면 되는 화면)은 초안이 그 사람 말과 맞으면 높게 준다.",
  "또 반영 줄(lead)을 MITI 4.2.1 식으로 가른다: reflection_simple(사용자 말을 거의 그대로 돌려줌) · reflection_complex(뜻·가치·감정을 한 칸 짐작해 더함) · summary(여러 답을 묶음) · other(설명·안내·데이터만·칭찬) · none(lead 없음). 사용자의 앞 말이 주어진다.",
  "출력: {score, anchor(기간·장면·데이터 닻이 있나), options(쓸 만한 보기가 있나), lead_type, reason(한 줄, 한국어)}.",
].join("\n");
const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "integer", minimum: 1, maximum: 5 },
    anchor: { type: "boolean" },
    options: { type: "boolean" },
    lead_type: { type: "string", enum: ["reflection_simple", "reflection_complex", "summary", "other", "none"] },
    reason: { type: "string" },
  },
  required: ["score", "reason"],
};

// ── 자료 ──
const db = new DatabaseSync(":memory:");
migrate(db);
const repo = new Repo(db);
const registry = new RecordRegistry();
registry.register(WORKOUT_APP);
const records = new RecordStore(repo, registry);
const plan = new PlanStore({ repo, records: () => records });
const on = today();
const seeded = seedPersonaRecords(db, on);
if (!fresh) plan.saveLife({ direction: PERSONA_PLAN.direction, areas: PERSONA_PLAN.areas }, "me");
const logs: string[] = [];
const iv = new PlanInterview({ repo, plan, model: sdkInterviewerModel({ model, cwd: work, env: () => env, timeoutMs: 90_000 }), turnTimeoutMs: 90_000, log: (m) => logs.push(m) });

const lines: string[] = [];
const out = (l: string) => {
  lines.push(l);
  console.log(l);
};
out(`인터뷰어 ${model} · 사용자 ${personaModel} · 판정 ${judgeModel} · ${fresh ? "처음 세우기" : "지난 계획 있음"} · 오늘 ${on} · 가짜 기록 ${JSON.stringify(seeded)}`);

const qText = (v: InterviewView): string => {
  const q = v.question!;
  const parts = [`[${q.slot} · ${q.mode} · ${q.by}]`];
  if (q.summary) parts.push(...q.summary.map((l) => `  | ${l}`));
  if (q.lead) parts.push(`  반영: ${q.lead}`);
  parts.push(`  질문: ${q.text}`);
  if (q.proposal) parts.push(`  초안: 「${q.proposal}」`);
  if (q.source) parts.push(`  출처: ${q.source}`);
  for (const c of q.choices) parts.push(`  · ${c.label}${c.description ? ` — ${c.description}` : ""}`);
  if (q.multi) parts.push("  (여럿 고르기)");
  return parts.join("\n");
};

interface Scored {
  i: number;
  slot: string;
  mode: string;
  by: string;
  text: string;
  score: number;
  reason: string;
  lead: string;
}
const judged: Promise<Scored | null>[] = [];
const judge = (i: number, v: InterviewView, prevUser: string) => {
  const q = v.question!;
  const body = qText(v);
  judged.push(
    askJson<{ score: number; reason: string; lead_type?: string }>(judgeModel, JUDGE, `사용자의 앞 말: ${prevUser || "(없음 — 첫 질문)"}\n\n질문:\n${body}`, JUDGE_SCHEMA).then((r) =>
      r ? { i, slot: q.slot, mode: q.mode, by: q.by, text: q.text, score: r.score, reason: r.reason, lead: q.lead ? (r.lead_type ?? "other") : "none" } : null,
    ),
  );
};

const transcript: string[] = [];
const t0 = Date.now();
let v = (await iv.start({ scope: "all" })).interview;
let turn = 0;
let lastSaid = "";
const byCount: Record<string, number> = { model: 0, script: 0, fixed: 0 };
while (v.question && turn < maxTurns) {
  turn++;
  byCount[v.question.by] = (byCount[v.question.by] ?? 0) + 1;
  const shown = qText(v);
  out(`\n#${turn} ${shown}`);
  judge(turn, v, lastSaid);
  transcript.push(`OTTO: ${[v.question.lead, v.question.text, v.question.proposal ? `「${v.question.proposal}」` : ""].filter(Boolean).join(" ")}${v.question.choices.length ? ` (보기: ${v.question.choices.map((c) => c.label).join(" / ")})` : ""}`);
  const p = await askJson<{ action: string; picks?: string[]; text?: string }>(
    personaModel,
    PERSONA,
    `지금까지 대화:\n${transcript.slice(-12).join("\n")}\n\n지금 화면:\n${shown}\n\n화면 아래에는 늘 「잘 모르겠어요」「나중에」 단추와 글 칸이 있다. 이 사람처럼 답하라.${
      lazyEvery > 0 && v.question.by !== "fixed" && turn % lazyEvery === 0
        ? "\n이번 턴은 바쁘고 귀찮다: 보기를 고르지 말고 text 로 아주 짧게 — 지난번 계획과 같은 걸 묻는 거면 「그대로야」, 아니면 「잘 모르겠는데」「귀찮아 대충 해줘」「글쎄」 가운데 이 사람다운 말."
        : ""
    }`,
    PERSONA_SCHEMA,
  );
  const q = v.question;
  let answer: string | string[];
  let intent: "choice" | "dont_know" | "skip" | undefined;
  if (!p || p.action === "text" || (p.action === "choice" && !p.picks?.length)) {
    answer = p?.text?.trim() || "몰라";
  } else if (p.action === "dont_know") {
    answer = "잘 모르겠어요";
    intent = "dont_know";
  } else if (p.action === "skip") {
    answer = "나중에";
    intent = "skip";
  } else {
    const picks = p.picks!.map((l) => q.choices.find((c) => c.label === l || c.value === l)).filter((c): c is NonNullable<typeof c> => !!c);
    if (!picks.length) answer = p.picks!.join(", ");
    else {
      answer = q.multi ? picks.map((c) => (q.slot === "areas" || q.slot === "recap" ? c.label : (c.value ?? c.label))) : (picks[0]!.value ?? picks[0]!.label);
      intent = "choice";
    }
  }
  const said = Array.isArray(answer) ? answer.join(", ") : answer;
  out(`  → 사용자: ${said}${intent ? ` (${intent})` : ""}`);
  lastSaid = said;
  transcript.push(`나: ${said}`);
  const s0 = Date.now();
  try {
    v = await iv.answer(v.threadId, { answer, questionId: q.id, ...(intent ? { intent } : {}) });
  } catch (e) {
    out(`  ! 오류: ${e instanceof Error ? e.message : String(e)}`);
    break;
  }
  out(`  (종류 ${v.lastKind} · ${((Date.now() - s0) / 1000).toFixed(1)}s)`);
}
const total = (Date.now() - t0) / 1000;

out("\n── 초안 ──");
out(`단계: ${v.step}`);
out(`방향: ${v.draft.direction || "(비어 있음)"} [${v.draft.directionStatus}]`);
for (const a of v.draft.areas) out(`· ${a.name}: ${a.vision || "(비어 있음)"} [${a.status}]`);
for (const g of v.draft.yearGoals) out(`목표: ${g.text} — ${g.explain}${g.obstacle ? ` / 막히면 ${g.obstacle.then ? `${g.obstacle.if} → ${g.obstacle.then}` : g.obstacle.if}` : ""}`);
let confirmed = false;
if (v.step === "draft") {
  const c = await iv.confirm(v.threadId);
  confirmed = c.interview.step === "confirmed";
  out(`확정: ${confirmed ? "됨" : "안 됨"} · 목표 ${c.goals.length}개 저장`);
}

const scores = (await Promise.all(judged)).filter((x): x is Scored => !!x);
out("\n── 질문별 답하기 쉬움(판정) ──");
for (const s of scores) out(`#${s.i} ${s.score} [${s.slot}·${s.mode}·${s.by}·${s.lead}] ${s.text} — ${s.reason}`);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const asked = Object.values(byCount).reduce((a, b) => a + b, 0);
const nonFixed = byCount.model! + byCount.script!;
out("\n── 숫자 ──");
out(`질문 ${asked}개 = model ${byCount.model} · script ${byCount.script} · fixed ${byCount.fixed}`);
out(`model 비율(분모 = 앱 화면 fixed 를 뺀 질문 ${nonFixed}개): ${nonFixed ? ((100 * byCount.model!) / nonFixed).toFixed(1) : "-"}%`);
out(`model 비율(분모 = 모든 질문 ${asked}개): ${asked ? ((100 * byCount.model!) / asked).toFixed(1) : "-"}%`);
out(`답하기 쉬움 평균(분모 = 판정한 질문 ${scores.length}개): ${mean(scores.map((s) => s.score)).toFixed(2)} · 2점 이하 ${scores.filter((s) => s.score <= 2).length}개`);
const ms = scores.filter((s) => s.by === "model");
out(`답하기 쉬움 평균(model 질문 ${ms.length}개만): ${mean(ms.map((s) => s.score)).toFixed(2)}`);
const refl = scores.filter((s) => s.lead === "reflection_simple" || s.lead === "reflection_complex");
const cx = refl.filter((s) => s.lead === "reflection_complex").length;
out(`반영:질문 = ${refl.length}:${scores.length} (${scores.length ? (refl.length / scores.length).toFixed(2) : "-"} — 분모 = 판정한 질문 수, 메시지마다 질문 하나라 1:1 이 상한) · 복합 반영 ${refl.length ? ((100 * cx) / refl.length).toFixed(0) : "-"}%(분모 = 반영 ${refl.length}개) · 요약 ${scores.filter((s) => s.lead === "summary").length}개`);
out(`걸린 시간 ${total.toFixed(0)}초(사용자·판정 모델 시간 포함) · 턴 ${turn} · 확정 ${confirmed ? "됨" : "안 됨"}`);
if (logs.length) out(`\n로그:\n${logs.map((l) => `  ${l}`).join("\n")}`);
if (outFile) writeFileSync(outFile, `${lines.join("\n")}\n`);

// 계획 인터뷰 평가(O-26, CI 에서 돌리지 않음): 실제 인터뷰어 모델(heavy 등급, 기본 opus)로 지어낸 사용자 말 몇 턴을 돌려 대화를 찍는다.
// 실제 실패 두 문장(「글쎄, 잘 모르게」·「…버근가?」)을 넣어 칸에 들어가지 않는지, 반영·질문이 어떤지 사람이 읽고 판단한다.
//   node scripts/eval-plan-interview.ts [--model opus]
// 열쇠: 환경 변수 CLAUDE_CODE_OAUTH_TOKEN, 없으면 Keychain otto-claude-oauth-token(값은 출력·저장하지 않는다).
// 데이터: 메모리 DB 만 쓴다(운영 data/ 는 건드리지 않음). 시험 자료는 지어낸 것.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../apps/core/src/db/db.ts";
import { Repo } from "../apps/core/src/db/repo.ts";
import { PlanInterview, type InterviewView } from "../apps/core/src/plan/interview.ts";
import { sdkInterviewerModel } from "../apps/core/src/plan/interview-model.ts";
import { PlanStore } from "../apps/core/src/plan/store.ts";
import { RecordRegistry } from "../apps/core/src/records/registry.ts";
import { RecordStore } from "../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../apps/core/src/records/workout.ts";

const args = process.argv.slice(2);
const model = args.includes("--model") ? args[args.indexOf("--model") + 1]! : (process.env.OTTO_MODEL_HEAVY ?? "opus");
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

const work = mkdtempSync(path.join(tmpdir(), "otto-iv-eval-"));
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

const db = new DatabaseSync(":memory:");
migrate(db);
const repo = new Repo(db);
const registry = new RecordRegistry();
registry.register(WORKOUT_APP);
const records = new RecordStore(repo, registry);
const plan = new PlanStore({ repo, records: () => records });
const logs: string[] = [];
const iv = new PlanInterview({ repo, plan, model: sdkInterviewerModel({ model, cwd: work, env: () => env, timeoutMs: 90_000 }), turnTimeoutMs: 90_000, log: (m) => logs.push(m) });

const show = (v: InterviewView, ms?: number) => {
  const q = v.question;
  if (!q) return console.log(`  → (${v.step}) 질문 없음`);
  console.log(`  ← [${q.slot} · ${q.mode} · ${q.by}${ms !== undefined ? ` · ${(ms / 1000).toFixed(1)}s` : ""}]`);
  if (q.summary) for (const l of q.summary) console.log(`     | ${l}`);
  if (q.lead) console.log(`     반영: ${q.lead}`);
  console.log(`     질문: ${q.text}`);
  if (q.choices.length && !q.multi) for (const c of q.choices) console.log(`     · ${c.label}${c.description ? ` — ${c.description}` : ""}`);
};

let v = (await iv.start({ scope: "all", year: 2027 })).interview;
console.log(`모델 ${model} · 해 ${v.year}`);
show(v);
/** [말, intent, 이 칸일 때만(접두)] */
const turns: [string | string[], ("choice" | "dont_know" | "skip")?, string?][] = [
  [["건강", "가족"], "choice"],
  ["음 몇 년 안에 살을 한 7키로쯤 빼고, 주말에 가볍게 뛰는 정도?"],
  ["애들한테 화 안 내는 아빠. 집이 편했으면"],
  ["글쎄, 잘 모르게", undefined, "direction"],
  ["음... 그건 좀 더 생각해봐야 할 것 같아 지금 당장은 답하기가 어렵네", undefined, "direction"],
  ["가족이랑 건강이 제일이지 뭐", undefined, "direction"],
  ["pick:0", "choice", "direction"],
  ["질문이 너무 추상적이라 답을 못하겠어 좀 쉽게 물어봐줘", undefined, "gate"],
  ["2부 시작", "choice", "gate"],
  ["이건 나한테 하는 말이 아닌것 같은데... 버근가?", undefined, "goals"],
  ["오늘 점심 뭐 먹지", undefined, "goals"],
  ["올해는 하프 마라톤 하나 나가보고 싶어", undefined, "goals"],
  ["그건 됐고 다음", undefined, "goals"],
  ["잠깐만 이거 저장되는 거야…", undefined, "measures"],
  ["이대로 좋아요", "choice", "measures"],
  ["없어", undefined, "obstacle:"],
];
const send = async (answer: string | string[], intent?: "choice" | "dont_know" | "skip") => {
  console.log(`\n→ 사용자: ${Array.isArray(answer) ? answer.join(", ") : answer}${intent ? ` (${intent})` : ""}`);
  const t0 = Date.now();
  v = await iv.answer(v.threadId, { answer, questionId: v.question!.id, ...(intent ? { intent } : {}) });
  console.log(`  종류: ${v.lastKind}`);
  show(v, Date.now() - t0);
};
for (let [answer, intent, when] of turns) {
  if (!v.question) break;
  if (when && !v.question.slot.startsWith(when)) continue;
  if (answer === "pick:0") {
    if (v.question.mode !== "hypotheses") continue;
    const c = v.question.choices[0];
    if (!c) continue;
    answer = c.value ?? c.label;
  }
  await send(answer, intent);
  // 모델이 실패해 「이렇게 적어 둘까요?」가 나오면 그대로 적기(평가 기록에 남는다)
  if (v.question?.mode === "confirm") await send("그대로 적기", "choice");
}
console.log("\n── 초안 ──");
console.log(`방향: ${v.draft.direction || "(비어 있음)"} [${v.draft.directionStatus}]`);
for (const a of v.draft.areas) console.log(`· ${a.name}: ${a.vision || "(비어 있음)"} [${a.status}] ← 「${a.quote}」`);
for (const g of v.draft.yearGoals) console.log(`목표: ${g.text} — ${g.explain}`);
for (const g of v.draft.yearGoals) if (g.obstacle) console.log(`  장애물: ${g.obstacle.if} → ${g.obstacle.then}`);
const bad = JSON.stringify(v.draft);
for (const t of ["글쎄", "버근", "생각해봐야", "점심", "됐고", "저장되는", "추상적"]) console.log(`초안에 「${t}」: ${bad.includes(t) ? "있음 ✗" : "없음 ✓"}`);
if (logs.length) console.log(`\n로그:\n${logs.map((l) => `  ${l}`).join("\n")}`);

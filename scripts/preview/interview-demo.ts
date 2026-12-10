// 미리 보기: 계획 인터뷰를 중간까지 진행해 둔다(O-28 화면 확인용).
//   node scripts/preview/interview-demo.ts --data-dir <폴더> [--at recap|explore|propose|direction|gate|phase2|obstacle|draft]
// 미리 보기 폴더의 otto.db 에 가짜 페르소나 기록(persona-seed.ts — 운동·가계부·달력·할 일)과 지어낸 지난 계획을 넣고,
// 새 인터뷰 대화 하나를 지어낸 답으로 모델 없이(대본 길) 진행한다 — 실제 사람의 답이 아니다.
// recap: 첫 화면 「그대로 / 다시 보기」 · explore: 돈 영역 첫 구체 질문(가계부 출처 줄) · propose: 돈 모습 초안
// direction: 방향 후보 · gate: 1부 요약 · phase2: 목표 후보 · obstacle: 첫 장애물 · draft: 확정 화면.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../../apps/core/src/db/db.ts";
import { Repo } from "../../apps/core/src/db/repo.ts";
import { PlanInterview, type InterviewView } from "../../apps/core/src/plan/interview.ts";
import { PlanStore } from "../../apps/core/src/plan/store.ts";
import { RecordRegistry } from "../../apps/core/src/records/registry.ts";
import { RecordStore } from "../../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../../apps/core/src/records/workout.ts";
import { PERSONA_PLAN, seedPersonaRecords } from "./persona-seed.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export type DemoStop = "recap" | "explore" | "propose" | "direction" | "gate" | "phase2" | "obstacle" | "draft";
const SEEDED_KEY = "preview.persona_seeded";

/** 영역 하나를 대본 질문열로 지나며 줄 지어낸 답(차례대로, 모자라면 마지막 것) */
const ANSWERS: Record<string, string[]> = {
  돈: ["외식·배달", "애들 학원비 낼 때 망설였어", "4점쯤", "월급 말고 들어오는 돈이 달마다 조금씩 찍혀 있으면"],
  가족: ["주말 나들이", "조금 더 늘리고 싶어", "화를 덜 낸 것"],
  "취미·놀이": ["테니스 치고 온 날", "주말에 애들이랑 공원", "대회 나가던 거", "주말 아침 테니스 치고 와서 애들이랑 노는 장면"],
};

export async function seedInterviewDemo(dataDir: string, stop: DemoStop = "explore"): Promise<InterviewView> {
  const abs = path.resolve(dataDir);
  if (abs === path.join(REPO, "data")) throw new Error("운영 데이터 폴더(data/)에는 쓰지 않아요");
  const db = openDb(path.join(abs, "otto.db"));
  try {
    const repo = new Repo(db);
    const registry = new RecordRegistry();
    registry.register(WORKOUT_APP);
    const records = new RecordStore(repo, registry);
    const plan = new PlanStore({ repo, records: () => records });
    if (!repo.getKv(SEEDED_KEY)) {
      seedPersonaRecords(db, new Date().toISOString().slice(0, 10));
      plan.saveLife({ direction: PERSONA_PLAN.direction, areas: PERSONA_PLAN.areas }, "me");
      repo.setKv(SEEDED_KEY, "1");
    }
    const iv = new PlanInterview({ repo, plan, model: null });
    let v = (await iv.start({ scope: "all" })).interview;
    const say = async (answer: string | string[], intent?: "choice" | "dont_know" | "skip") => {
      v = await iv.answer(v.threadId, { answer, questionId: v.question!.id, ...(intent ? { intent } : {}) });
      if (v.question?.mode === "confirm") v = await iv.answer(v.threadId, { answer: "그대로 적기", questionId: v.question.id, intent: "choice" });
      return v;
    };
    /** 지금 영역의 구체 질문에 답해 초안(propose)까지 */
    const explore = async () => {
      const area = v.question!.area ?? "";
      const list = ANSWERS[area] ?? ["지난주 주말", "평일 저녁", "5점", "주말 아침이 여유로운 장면"];
      for (let i = 0; v.question?.slot === `vision:${area}` && v.question.mode !== "propose" && i < 8; i++) await say(list[Math.min(i, list.length - 1)]!);
    };
    if (stop === "recap") return v;
    await say(["돈", "가족"], "choice");
    if (stop === "explore") return v;
    await explore();
    if (stop === "propose") return v;
    while (v.question?.slot.startsWith("vision:")) {
      if (v.question.mode === "propose") await say("맞아");
      else await explore();
    }
    if (stop === "direction") return v;
    await say("그대로야");
    if (stop === "gate") return v;
    await say("2부 시작", "choice");
    if (stop === "phase2") return v;
    while (v.question?.slot === "goals") {
      const c = v.question.choices.find((x) => x.label !== "올해는 안 정하기" && x.label !== "이 정도면 돼요");
      if (c) await say(c.value ?? c.label, "choice");
      else await say("이 정도면 돼요", "choice");
    }
    if (v.question?.slot === "measures") await say("이대로 좋아요", "choice");
    if (stop === "obstacle") return v;
    while (v.question?.slot.startsWith("obstacle:")) {
      const c = v.question.choices[0];
      await say(c ? (c.value ?? c.label) : "나중에", c ? "choice" : "skip");
      if (v.question?.mode === "plan") await say("10분만 스트레칭한다");
    }
    return v;
  } finally {
    db.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const dir = a[a.indexOf("--data-dir") + 1];
  const at = (a.includes("--at") ? a[a.indexOf("--at") + 1] : "explore") as DemoStop;
  if (!dir || a.indexOf("--data-dir") < 0) {
    console.error("--data-dir <폴더> 가 필요해요");
    process.exit(1);
  }
  const v = await seedInterviewDemo(dir, at);
  console.log(`인터뷰 대화 ${v.threadId} · 단계 ${v.step} · 칸 ${v.progress.done}/${v.progress.total}`);
}

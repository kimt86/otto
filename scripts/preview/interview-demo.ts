// 미리 보기: 계획 인터뷰를 중간까지 진행해 둔다(O-26 화면 확인용).
//   node scripts/preview/interview-demo.ts --data-dir <폴더> [--at reframe|direction|gate|phase2|meta|goals|draft]
// seed.ts 로 만든 미리 보기 폴더의 otto.db 에 새 인터뷰 대화 하나를 만들고 지어낸 답으로 모델 없이(대본 길) 진행한다 — 실제 사람의 답이 아니다.
// 기본 --at direction: 1부에서 방향을 두 번 「모르겠다」 해 가설 칩이 뜬 자리(실시간 초안·보류 빈칸·걸음 점이 다 보임).
// reframe: 방향 첫 「모르겠다」 뒤 · phase2: 2부 첫 질문 · meta: 2부 첫 질문에 「…버근가?」 뒤 · draft: 확정 화면.
// 대본 길은 글을 바로 쓰지 않고 「이렇게 적어 둘까요?」를 묻는다 — 여기서는 그대로 적기를 골라 이어 간다.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../../apps/core/src/db/db.ts";
import { Repo } from "../../apps/core/src/db/repo.ts";
import { PlanInterview, type InterviewView } from "../../apps/core/src/plan/interview.ts";
import { PlanStore } from "../../apps/core/src/plan/store.ts";
import { RecordRegistry } from "../../apps/core/src/records/registry.ts";
import { RecordStore } from "../../apps/core/src/records/store.ts";
import { WORKOUT_APP } from "../../apps/core/src/records/workout.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export type DemoStop = "reframe" | "direction" | "gate" | "phase2" | "meta" | "goals" | "draft";

export async function seedInterviewDemo(dataDir: string, stop: DemoStop = "direction"): Promise<InterviewView> {
  const abs = path.resolve(dataDir);
  if (abs === path.join(REPO, "data")) throw new Error("운영 데이터 폴더(data/)에는 쓰지 않아요");
  const db = openDb(path.join(abs, "otto.db"));
  try {
    const repo = new Repo(db);
    const registry = new RecordRegistry();
    registry.register(WORKOUT_APP);
    const records = new RecordStore(repo, registry);
    const plan = new PlanStore({ repo, records: () => records });
    const iv = new PlanInterview({ repo, plan, model: null });
    let v = (await iv.start({ scope: "all" })).interview;
    const say = async (answer: string | string[], intent?: "choice" | "dont_know" | "skip") => {
      v = await iv.answer(v.threadId, { answer, questionId: v.question!.id, ...(intent ? { intent } : {}) });
      if (v.question?.mode === "confirm") v = await iv.answer(v.threadId, { answer: "그대로 적기", questionId: v.question.id, intent: "choice" });
      return v;
    };
    await say(["건강", "일", "가족", "돈", "취미·놀이"], "choice");
    await say("몇 년 안에 체중을 8kg쯤 줄이고, 주말마다 가볍게 10km 를 뛰는 몸");
    await say("회사 밖에서도 버는 길을 만들어서 일을 내가 고르는 삶");
    await say("화내지 않고 다정한 아빠이자 남편, 집이 편한 곳");
    await say("잘 모르겠어요", "dont_know");
    await say("나중에", "skip");
    await say("배드민턴 동호회 대회에서 한 번은 입상하고, 주말엔 아이와 공 차기");
    await say("글쎄, 잘 모르겠네");
    if (stop === "reframe") return v;
    await say("몰라");
    if (stop === "direction") return v;
    await say(v.question!.choices[0]!.value ?? v.question!.choices[0]!.label, "choice");
    if (stop === "gate") return v;
    await say("2부 시작", "choice");
    if (stop === "phase2") return v;
    await say("이건 나한테 하는 말이 아닌것 같은데... 버근가?");
    if (stop === "meta") return v;
    await say("2027년 운동 100번\n2027년 배드민턴 대회 2번 나가기");
    if (stop === "goals") return v;
    await say("이 정도면 돼요", "choice");
    await say("이대로 좋아요", "choice");
    await say("야근이 이어지는 주에는 점심에 20분 걷는다");
    await say("없어");
    return v;
  } finally {
    db.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const dir = a[a.indexOf("--data-dir") + 1];
  const at = (a.includes("--at") ? a[a.indexOf("--at") + 1] : "direction") as DemoStop;
  if (!dir || a.indexOf("--data-dir") < 0) {
    console.error("--data-dir <폴더> 가 필요해요");
    process.exit(1);
  }
  const v = await seedInterviewDemo(dir, at);
  console.log(`인터뷰 대화 ${v.threadId} · 단계 ${v.step} · 칸 ${v.progress.done}/${v.progress.total}`);
}

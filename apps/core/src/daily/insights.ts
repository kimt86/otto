// 「나를 알아가기」 — 주마다 「알게 된 것」 후보(O-29, docs/ref/daily-questions-research.md §6, P12).
// - 후보만 만든다. 몰래 기억에 쓰지 않는다: 사용자가 「맞아요」를 고른 것만 OTTO 기억(memory_facts)에 들어간다(Memory Sandbox 2023 — 보고·고치고·지우기).
// - 숫자는 실제 집계만, 분모를 같이 쓴다(CLAUDE.md 원칙). 모델을 쓰지 않는다 — 지어낸 패턴이 기억으로 가는 길을 막는다.
// - 감정·관계 후보는 sensitive — 화면이 「이런 게 보이는데, 적어 둘까요?」로 묻고, 답이 없으면 주가 바뀔 때 버린다(passed).
// - 재료는 지난 28일의 답(건너뛴·모르겠어요 빼고). 초안 일기는 재료로 쓰지 않는다(research §6).
import { stem } from "../memory/facts.ts";
import { squash } from "../plan/interview-rules.ts";
import { weekdayKo } from "./rules.ts";

export interface AnswerRow {
  day: string;
  qid: string;
  answer: string;
}

export interface InsightCandidate {
  key: string;
  text: string;
  /** 분모·출처 한 줄 */
  basis: string;
  sensitive: boolean;
}

const STOP = new Set(["오늘", "그냥", "하루", "조금", "정도", "그리고", "있었", "했다", "했어", "해서", "같아", "없음", "없어", "모르", "아침", "저녁", "시간", "생각"]);
const words = (t: string) =>
  [...new Set(squash(t).split(/[\s,.!?·…:;()「」"'~]+/).map((w) => stem(w)).filter((w) => /^[가-힣]{2,}$/.test(w) && !STOP.has(w)))];

const isReal = (a: string) => {
  const s = squash(a);
  return (/\d/.test(s) || s.replace(/[\s.,!?…~]/g, "").length >= 2) && !/^(없음|없어|몰라|모르겠|패스|글쎄|ㅇㅇ|응|아니)/.test(s);
};

/** 한 주의 후보 2~3개(데이터가 모자라면 0개) */
export function weeklyCandidates(rows: AnswerRow[], workoutDays: Set<string>): InsightCandidate[] {
  const real = rows.filter((r) => isReal(r.answer));
  const out: InsightCandidate[] = [];

  // ① 아침 에너지 요일(M-6): 답한 날 4일 이상, 그 요일 2일 이상
  const energy = real.filter((r) => r.qid === "m06_energy").map((r) => ({ day: r.day, n: Number(/\d+/.exec(r.answer)?.[0]) })).filter((x) => Number.isFinite(x.n));
  if (energy.length >= 4) {
    const by = new Map<string, number[]>();
    for (const e of energy) by.set(weekdayKo(e.day), [...(by.get(weekdayKo(e.day)) ?? []), e.n]);
    const avg = [...by.entries()].filter(([, v]) => v.length >= 2).map(([d, v]) => ({ d, k: v.length, a: v.reduce((x, y) => x + y, 0) / v.length }));
    if (avg.length >= 2) {
      const low = avg.sort((x, y) => x.a - y.a)[0]!;
      out.push({ key: `energy-low-${low.d}`, text: `아침 에너지는 ${low.d}요일이 가장 낮았어요(평균 ${low.a.toFixed(1)}점).`, basis: `아침 에너지를 답한 ${energy.length}일 가운데 ${low.d}요일 ${low.k}일`, sensitive: false });
    }
  }

  // ② 운동한 날의 기분 낱말(E-13): 운동하고 기분을 답한 날 3일 이상
  const moods = real.filter((r) => r.qid === "e13_feeling_word");
  const onWork = moods.filter((m) => workoutDays.has(m.day));
  if (onWork.length >= 3) {
    const count = new Map<string, number>();
    for (const m of onWork) count.set(squash(m.answer), (count.get(squash(m.answer)) ?? 0) + 1);
    const [word, k] = [...count.entries()].sort((a, b) => b[1] - a[1])[0]!;
    if (k >= 2) out.push({ key: `mood-workout-${word}`, text: `운동한 날엔 기분 답이 '${word}'인 날이 많았어요.`, basis: `운동하고 기분을 답한 ${onWork.length}일 가운데 ${k}일`, sensitive: true });
  }

  // ③ 잘된 일·시간이 빨리 간 때·나다운 일·수고한 장면에 되풀이된 낱말(서로 다른 날 2번 이상)
  const good = real.filter((r) => /^(e27_good_thing|e16_time_flew|e19_like_me|e33_well_done)$/.test(r.qid));
  if (good.length >= 3) {
    const days = new Map<string, Set<string>>();
    for (const g of good) for (const w of words(g.answer)) days.set(w, new Set([...(days.get(w) ?? []), g.day]));
    const top = [...days.entries()].filter(([, d]) => d.size >= 2).sort((a, b) => b[1].size - a[1].size)[0];
    if (top) {
      const relation = /(아이|애들|아들|딸|아내|와이프|남편|엄마|아빠|부모|친구|가족|동료|팀장)/.test(top[0]);
      out.push({
        key: `good-word-${top[0]}`,
        text: `잘된 일·시간이 빨리 간 때를 답할 때 '${top[0]}' 이야기가 자주 나왔어요.`,
        basis: `그런 답 ${good.length}개 가운데 서로 다른 ${top[1].size}일`,
        sensitive: relation,
      });
    }
  }

  // ④ 장애물이 나타난 횟수(E-24)
  const obs = real.filter((r) => r.qid === "e24_obstacle_showed");
  if (obs.length >= 2) {
    const showed = obs.filter((r) => /나타났/.test(r.answer) && !/안\s*나타/.test(r.answer)).length;
    out.push({ key: "obstacle-count", text: `연간 계획의 장애물은 물어본 날 가운데 ${showed}번 나타났어요.`, basis: `장애물을 물어본 ${obs.length}번 가운데 ${showed}번`, sensitive: false });
  }
  return out.slice(0, 3);
}

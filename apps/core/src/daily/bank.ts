// 매일 질문 은행(O-29, docs/ref/daily-questions-research.md §3.1 틀 · §3.2 예시 40개).
// - 문장은 은행 문장 + 빈칸({goal}·{event} …)이다. 빈칸은 그날 기록·답으로만 채운다(select.ts fill). 모델은 문장을 새로 쓰지 않는다
//   — research §9 추천 기본값: 답하기 쉬움을 미리 점검할 수 있고(조사 2 cognitive interviewing), 반복을 셀 수 있고, 말투가 흔들리지 않는다.
// - 번호(no)는 research §3.2 의 M-n·E-n 번호다. 근거 꼬리표(evidence)는 그 문서·플레이북에 있는 이름만 쓴다.
// - E-35(안경 대화를 일기에 넣을까요)는 뺐다: 사용자가 일기 안 인용을 미리 허락했고(O-29), 질문에는 들은 대화를 꺼내지 않는다(먼저 묻기 규칙).
// - E-28(거리두기)·E-31(자신감)은 follow-up 으로만 쓴다(은행 슬롯 질문이 아님).
// - 쉬는 기간(cooldownDays)은 모두 7일 이상이다: 같은 꼴을 일주일 안에 되풀이하지 않는다(P8 — Kocielnik 2018 지루함, Lyubomirsky 2005
//   「주 1회 감사는 올랐고 주 3회는 아니었다」). research 의 3일(감사)·2일(진전) 기본값보다 길게 잡았다(decisions O-29).

export type Slot = "morning" | "evening";
export type Category = "know" | "plan" | "motivate" | "diary";
export type Subtype =
  | "energy"
  | "emotion"
  | "relation"
  | "value"
  | "goal_link"
  | "next_step"
  | "obstacle"
  | "progress"
  | "good_thing"
  | "efficacy"
  | "hard_thing"
  | "day_line";
export type StartLevel = "notice" | "understand" | "next";
export type AnswerForm = "choice" | "scale" | "short" | "free";

/** 이 질문을 쓸 수 있는 조건(모두 맞아야 함) — select.ts 의 DayFacts 로 판정 */
export type Trigger =
  | "always"
  | "goal"
  | "activity_goal"
  | "meal_goal"
  | "goal_obstacle"
  | "has_calendar_today"
  | "has_people_today"
  | "yesterday_goal_record"
  | "no_goal_activity_7d"
  | "goal_activity_7d"
  | "mon_tue"
  | "first_weekday_of_month"
  | "morning_energy_answered"
  | "morning_done_answered"
  | "has_workout_today"
  | "spent_over_usual"
  | "has_calendar_tomorrow"
  | "goal_planned_no_record"
  | "todo_open_3d"
  | "goal_record_this_week"
  | "thu_to_sun"
  | "month_end_change"
  | "few_records_today"
  | "has_meal_today"
  | "has_place_today"
  | "sunday";

export type AvoidIf = "low_mood_today";

/**
 * follow-up 규칙(research §3.4 — 한 질문에 최대 하나, 저녁 전체 최대 둘, 맞지 않으면 반영 한 문장).
 *  - when: 이 답일 때만 묻는다(choice 번호들 · 글 정규식 · 「했다」류 · 까닭 없음 · 점수 차 3 이상 · 늘)
 *  - ask: follow-up 질문 문장(빈칸 {a} = 답). 없으면 반영만
 *  - reflect: 반영 꼴(ifthen = 답을 if-then 문장으로 돌려줌, affirm = 해낸 것 인정 C5, plain = 단순 반영 C2)
 */
export interface FollowRule {
  when?: { choices?: number[]; re?: string; did?: boolean; noReason?: boolean; scaleDiff?: number; any?: boolean };
  ask?: { text: string; choices?: string[]; form?: AnswerForm };
  reflect: "ifthen" | "affirm" | "plain";
}

export interface BankItem {
  id: string;
  /** research §3.2 번호(M-n·E-n) */
  no: number;
  slot: Slot;
  category: Category;
  subtype: Subtype;
  startLevel: StartLevel;
  answerForm: AnswerForm;
  targetSec: 15 | 30 | 60;
  trigger: Trigger[];
  /** 데이터 꺼내기 전에 묻나 — 은행 질문은 일기·들은 대화 내용을 쓰지 않아 모두 false */
  needsConsent: boolean;
  followUp: FollowRule;
  cooldownDays: number;
  avoidIf: AvoidIf[];
  evidence: string[];
  /** 연간 목표와 잇는 질문(research §3.3-5 — 사흘에 한 번 이상) */
  goalLinked: boolean;
  /** 저녁 셋째 자리에 올 수 있는 데이터 질문(research §3.3-4: 18·21·22·36·37) */
  dataQuestion: boolean;
  /** 문장(빈칸 {…}). 기간·장면 닻을 넣어 답하기 쉬움 검사를 넘게 쓴다 */
  text: string;
  choices?: string[];
  /** 같은 결(꼴)의 질문 묶음 — 묶음 안 하나를 쓰면 나머지도 7일 쉰다(평가에서 「같은 꼴」로 본 짝 — NOTES O-29) */
  family?: string;
  /** 데이터 출처 한 줄(화면이 질문 밑에 작게 — 조사 2 §3 「출처를 밝힌다」) */
  source?: string;
  /** 일기 초안에 옮길 때 문장 틀({a} = 답). 없으면 답 그대로 */
  diary?: string;
}

const B = (x: Omit<BankItem, "needsConsent" | "avoidIf" | "cooldownDays" | "goalLinked" | "dataQuestion"> & Partial<Pick<BankItem, "avoidIf" | "cooldownDays" | "goalLinked" | "dataQuestion">>): BankItem => ({
  needsConsent: false,
  avoidIf: [],
  cooldownDays: 7,
  goalLinked: false,
  dataQuestion: false,
  ...x,
});

const FEELINGS = ["홀가분", "뿌듯", "평온", "그저 그럼", "지침", "답답"];

export const BANK: BankItem[] = [
  // ── 아침(하나만 고른다 — P1·P6: 「오늘 걸릴 일 하나 + 그때 할 일」, Parke 2018 contingent planning) ──
  B({
    id: "m01_cal_shift",
    family: "calendar_shift",
    no: 1,
    slot: "morning",
    category: "plan",
    subtype: "obstacle",
    startLevel: "next",
    answerForm: "short",
    targetSec: 30,
    trigger: ["has_calendar_today", "activity_goal"],
    followUp: { reflect: "ifthen" },
    evidence: ["ifthen", "Parke2018"],
    goalLinked: true,
    text: "오늘 달력에 {eventTime} 「{event}」이 있네요. 그 일정 때문에 {activity}이 밀리면, 대신 언제 할까요?",
    source: "달력 · 오늘",
    diary: "{event} 때문에 {activity}이 밀리면 {a}에 하기로 했다.",
  }),
  B({
    id: "m02_ifthen_today",
    family: "obstacle_check",
    no: 2,
    slot: "morning",
    category: "plan",
    subtype: "obstacle",
    startLevel: "next",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["goal_obstacle"],
    followUp: { when: { choices: [0] }, ask: { text: "오늘 그 상황은 몇 시쯤일 것 같아요?", choices: ["오후", "퇴근 무렵", "밤"], form: "choice" }, reflect: "plain" },
    evidence: ["ifthen", "Gollwitzer2006"],
    goalLinked: true,
    text: "연간 계획에 적은 「{obstacleIf} → {obstacleThen}」, 오늘 쓰일 것 같아요?",
    choices: ["쓸 것 같다", "아닐 것 같다", "오늘은 쉰다"],
    source: "계획 · 장애물",
  }),
  B({
    id: "m03_hard_moment",
    no: 3,
    slot: "morning",
    category: "plan",
    subtype: "obstacle",
    startLevel: "next",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: { when: { any: true }, ask: { text: "「{a}」에 걸리면, 그때 대신 할 작은 일 하나는요?" }, reflect: "ifthen" },
    evidence: ["Parke2018"],
    text: "오늘 하루 중 가장 걸릴 만한 때는 언제예요?",
    choices: ["오전 회의", "점심 뒤", "퇴근 무렵", "저녁 집"],
    diary: "아침에는 {a} 때가 가장 걸릴 것 같았다.",
  }),
  B({
    id: "m04_tiny_step",
    family: "tiny_step",
    no: 4,
    slot: "morning",
    category: "plan",
    subtype: "next_step",
    startLevel: "next",
    answerForm: "short",
    targetSec: 30,
    trigger: ["goal", "goal_activity_7d"],
    followUp: { reflect: "plain" },
    evidence: ["TinyHabits", "playbook-p9"],
    goalLinked: true,
    text: "오늘 「{goal}」 쪽으로 할 수 있는 가장 작은 한 가지는 뭐예요?",
    source: "계획 · 올해 목표",
    diary: "{goal} 쪽으로 오늘 할 작은 일은 {a}.",
  }),
  B({
    id: "m05_no_record_week",
    no: 5,
    slot: "morning",
    category: "plan",
    subtype: "goal_link",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["goal", "no_goal_activity_7d"],
    followUp: { reflect: "plain" },
    evidence: ["playbook-C17", "playbook-C18", "SDT-MBCT6"],
    goalLinked: true,
    text: "지난 7일 동안 「{goal}」 쪽 기록이 없었어요. 오늘은 어떻게 할까요?",
    choices: ["아주 작게 하나", "이번 주는 쉬기", "목표를 고치고 싶다"],
    source: "기록 · 지난 7일",
  }),
  B({
    id: "m06_energy",
    no: 6,
    slot: "morning",
    category: "know",
    subtype: "energy",
    startLevel: "notice",
    answerForm: "scale",
    targetSec: 15,
    trigger: ["always"],
    followUp: { reflect: "plain" },
    evidence: ["TorreLieberman2018", "P7"],
    text: "10은 가장 가뿐한 아침, 0은 일어나기도 힘든 아침이에요. 오늘 아침 몸 에너지는 몇 점이에요?",
    diary: "아침 몸 에너지는 {a}점.",
  }),
  B({
    id: "m07_done_one",
    no: 7,
    slot: "morning",
    category: "know",
    subtype: "goal_link",
    startLevel: "next",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: { reflect: "plain" },
    evidence: ["Stoic-structure"],
    text: "오늘 끝날 때 '이건 했다' 싶으면 좋을 한 가지는요?",
    diary: "아침에 정한 '이건 했다' 하나는 {a}.",
  }),
  B({
    id: "m08_people",
    no: 8,
    slot: "morning",
    category: "know",
    subtype: "relation",
    startLevel: "next",
    answerForm: "short",
    targetSec: 30,
    trigger: ["has_people_today"],
    followUp: { reflect: "plain" },
    evidence: ["research-2-data"],
    text: "없으면 '없음'도 괜찮아요. 오늘 달력의 「{people}」에서 챙기고 싶은 사람 한 명은요?",
    source: "달력 · 오늘",
  }),
  B({
    id: "m09_yesterday_progress",
    no: 9,
    slot: "morning",
    category: "motivate",
    subtype: "progress",
    startLevel: "next",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["yesterday_goal_record"],
    followUp: { reflect: "plain" },
    evidence: ["Amabile2011", "Harkin2016", "playbook-C16"],
    goalLinked: true,
    text: "기록을 보면 어제 {yesterdayRecord}을 했어요. 오늘도 이어 간다면 언제가 좋을까요?",
    choices: ["출근 전", "점심때", "퇴근 뒤", "오늘은 쉰다"],
    source: "기록 · 어제",
  }),
  B({
    id: "m10_meal_plan",
    no: 10,
    slot: "morning",
    category: "plan",
    subtype: "next_step",
    startLevel: "next",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["meal_goal"],
    followUp: { when: { choices: [0, 1] }, ask: { text: "오늘 {a}은 뭐로 할까요?" }, reflect: "plain" },
    evidence: ["ifthen"],
    goalLinked: true,
    text: "오늘 식사 중 미리 정해 두고 싶은 끼니가 있어요?",
    choices: ["점심", "저녁", "없음"],
    source: "계획 · 올해 목표",
  }),
  B({
    id: "m11_looking_forward",
    no: 11,
    slot: "morning",
    category: "know",
    subtype: "value",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["mon_tue"],
    followUp: { reflect: "plain" },
    evidence: ["research-1.10-assumed"],
    text: "이번 주 남은 날 중 가장 기대되는 때는요?",
  }),
  B({
    id: "m12_fresh_month",
    no: 12,
    slot: "morning",
    category: "plan",
    subtype: "goal_link",
    startLevel: "next",
    answerForm: "short",
    targetSec: 30,
    trigger: ["first_weekday_of_month", "goal"],
    followUp: { reflect: "plain" },
    evidence: ["Dai2014-fresh-start"],
    goalLinked: true,
    cooldownDays: 28,
    text: "새 달이 시작됐어요. 이번 달 「{goal}」에서 바꿔 보고 싶은 것 하나만 고르면요?",
    source: "계획 · 올해 목표",
  }),

  // ── 저녁(2–3개 — P1. 첫 질문은 notice 단계 + 고르기/척도) ──
  B({
    id: "e13_feeling_word",
    no: 13,
    slot: "evening",
    category: "know",
    subtype: "emotion",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["always"],
    followUp: { reflect: "plain" },
    evidence: ["TorreLieberman2018"],
    text: "오늘 기분에 가장 가까운 말은요?",
    choices: FEELINGS,
    diary: "오늘 기분은 {a}.",
  }),
  B({
    id: "e14_energy_again",
    no: 14,
    slot: "evening",
    category: "know",
    subtype: "energy",
    startLevel: "notice",
    answerForm: "scale",
    targetSec: 15,
    trigger: ["morning_energy_answered"],
    followUp: { when: { scaleDiff: 3 }, ask: { text: "아침과 지금 사이, 오늘 무엇이 가장 크게 바꿨을까요?" }, reflect: "plain" },
    evidence: ["P7", "Kocielnik2018-follow-previous"],
    text: "아침엔 에너지가 {m6}점이었어요(10 = 가장 가뿐). 지금은 몇 점이에요?",
    diary: "아침 에너지 {m6}점, 저녁엔 {a}점.",
  }),
  B({
    id: "e15_done_check",
    no: 15,
    slot: "evening",
    category: "know",
    subtype: "progress",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["morning_done_answered"],
    followUp: { when: { did: true }, ask: { text: "오늘 그건 어떻게 해냈어요?" }, reflect: "affirm" },
    evidence: ["Stoic-structure", "playbook-C7"],
    text: "아침에 '이건 했다' 싶은 걸로 「{m7}」을 말씀하셨어요. 오늘 어떻게 됐어요?",
    diary: "아침에 정한 「{m7}」은 {a}.",
  }),
  B({
    id: "e16_time_flew",
    no: 16,
    slot: "evening",
    category: "know",
    subtype: "value",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: { when: { any: true }, ask: { text: "그때 뭘 하고 있었어요?" }, reflect: "plain" },
    evidence: ["research-assumed-flow-scene"],
    text: "오늘 가장 시간이 빨리 간 때는 언제였어요?",
    diary: "시간이 가장 빨리 간 때는 {a}.",
  }),
  B({
    id: "e17_drained",
    no: 17,
    slot: "evening",
    category: "know",
    subtype: "hard_thing",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    avoidIf: ["low_mood_today"],
    followUp: { reflect: "plain" },
    evidence: ["Watkins2008-concrete"],
    text: "한 단어여도 돼요. 오늘 가장 기운을 뺀 일은 뭐였어요?",
    diary: "오늘 기운을 가장 뺀 일은 {a}.",
  }),
  B({
    id: "e18_people_word",
    family: "calendar_recall",
    no: 18,
    slot: "evening",
    category: "know",
    subtype: "relation",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["has_people_today"],
    followUp: { reflect: "plain" },
    evidence: ["research-2-data"],
    dataQuestion: true,
    text: "오늘 달력의 「{people}」에서 기억나는 말 하나만 꼽으면요?",
    source: "달력 · 오늘",
    diary: "{people}에서 기억나는 말은 {a}.",
  }),
  B({
    id: "e19_like_me",
    no: 19,
    slot: "evening",
    category: "know",
    subtype: "value",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 60,
    trigger: ["always"],
    followUp: { when: { any: true }, ask: { text: "「{a}」에서 어떤 점이 나다웠어요?" }, reflect: "plain" },
    evidence: ["Seligman2005-strengths"],
    text: "오늘 한 일 중에 '이건 나답다' 싶은 장면 하나만 꼽으면요?",
    diary: "'이건 나답다' 싶은 일은 {a}.",
  }),
  B({
    id: "e20_workout_body",
    no: 20,
    slot: "evening",
    category: "know",
    subtype: "energy",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["has_workout_today"],
    followUp: { when: { choices: [2] }, ask: { text: "그럼 내일 운동은 어떻게 할까요?", choices: ["쉰다", "가볍게", "그대로"], form: "choice" }, reflect: "plain" },
    evidence: ["Kocielnik2018-data-closed"],
    text: "기록을 보면 오늘 {workout}을 했어요. 하고 나서 몸은 어땠어요?",
    choices: ["개운", "그냥 그럼", "무리했다"],
    source: "운동 기록 · 오늘",
    diary: "{workout} 하고 나서 몸은 {a}.",
  }),
  B({
    id: "e21_spent_more",
    no: 21,
    slot: "evening",
    category: "know",
    subtype: "value",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["spent_over_usual"],
    followUp: { reflect: "plain" },
    evidence: ["research-2-data", "playbook-C23"],
    dataQuestion: true,
    text: "가계부를 보면 오늘 {spendCat}에 평소보다 많이 썼어요({spendAmount}). 쓰고 나니 어느 쪽에 가까워요?",
    choices: ["쓸 만했다", "조금 아깝다", "잘 모르겠다"],
    source: "가계부 · 오늘",
    diary: "{spendCat}에 {spendAmount} 썼다. {a}.",
  }),
  B({
    id: "e22_tomorrow_slot",
    family: "calendar_shift",
    no: 22,
    slot: "evening",
    category: "plan",
    subtype: "next_step",
    startLevel: "next",
    answerForm: "choice",
    targetSec: 30,
    trigger: ["has_calendar_tomorrow", "activity_goal"],
    followUp: { reflect: "ifthen" },
    evidence: ["ifthen", "Gollwitzer2006"],
    goalLinked: true,
    dataQuestion: true,
    text: "내일 달력에 {tEventTime} 「{tEvent}」이 있어요. 그 앞뒤로 {activity}할 틈이 있을까요?",
    choices: ["앞에", "뒤에", "내일은 어렵다"],
    source: "달력 · 내일",
    diary: "내일 {tEvent} {a} {activity}할 틈을 보기로 했다.",
  }),
  B({
    id: "e23_blocked",
    no: 23,
    slot: "evening",
    category: "plan",
    subtype: "obstacle",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 30,
    trigger: ["goal_planned_no_record"],
    followUp: { when: { re: "(있|응|네|어|막혔|못)" }, ask: { text: "다음에 같은 순간이 오면, 그때 뭘 할까요?" }, reflect: "ifthen" },
    evidence: ["WOOP", "playbook-C22"],
    goalLinked: true,
    text: "아침에 말한 작은 일, 오늘 하려다 막힌 순간이 있었어요?",
    diary: "아침에 정한 작은 일은 {a}.",
  }),
  B({
    id: "e24_obstacle_showed",
    family: "obstacle_check",
    no: 24,
    slot: "evening",
    category: "plan",
    subtype: "obstacle",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["goal_obstacle"],
    followUp: { when: { choices: [1] }, ask: { text: "다음에 그 상황이 오면, 그때 뭘 바꾸면 될까요?" }, reflect: "affirm" },
    evidence: ["Gollwitzer2006", "Harkin2016"],
    goalLinked: true,
    text: "연간 계획의 장애물 「{obstacleIf}」, 오늘 나타났어요?",
    choices: ["나타났고 계획대로 했다", "나타났는데 못 했다", "안 나타났다"],
    source: "계획 · 장애물",
    diary: "장애물 「{obstacleIf}」은 오늘 {a}.",
  }),
  B({
    id: "e25_tomorrow_step",
    family: "tiny_step",
    no: 25,
    slot: "evening",
    category: "plan",
    subtype: "next_step",
    startLevel: "next",
    answerForm: "short",
    targetSec: 30,
    trigger: ["goal"],
    followUp: {
      when: { any: true },
      ask: { text: "10은 꼭 할 수 있다, 0은 전혀 못 할 것 같다예요. 내일 「{a}」, 할 수 있다는 마음은 몇 점이에요?", form: "scale" },
      reflect: "plain",
    },
    evidence: ["TinyHabits", "playbook-C9", "playbook-C18"],
    goalLinked: true,
    text: "내일 「{goal}」 쪽으로 할 가장 작은 걸음은요?",
    source: "계획 · 올해 목표",
    diary: "내일은 {a}.",
  }),
  B({
    id: "e26_old_todo",
    no: 26,
    slot: "evening",
    category: "plan",
    subtype: "next_step",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["todo_open_3d"],
    followUp: { reflect: "plain" },
    evidence: ["playbook-C17"],
    text: "할 일 「{todo}」이 {todoDays}일째 남아 있어요. 어떻게 하고 싶어요?",
    choices: ["내일 한다", "날짜를 옮긴다", "지울까 한다"],
    source: "할 일",
  }),
  B({
    id: "e27_good_thing",
    no: 27,
    slot: "evening",
    category: "motivate",
    subtype: "good_thing",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: { when: { noReason: true }, ask: { text: "그 일에는 뭐가 도왔을까요?" }, reflect: "affirm" },
    evidence: ["Seligman2005-3GT", "Lyubomirsky2005-weekly"],
    text: "오늘 잘된 일 하나와 그게 잘된 까닭은요?",
    diary: "오늘 잘된 일은 {a}.",
  }),
  B({
    id: "e29_best_one_week",
    no: 29,
    slot: "evening",
    category: "motivate",
    subtype: "progress",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 30,
    trigger: ["thu_to_sun", "goal_record_this_week"],
    followUp: { when: { any: true }, ask: { text: "「{a}」 그날은 다른 날과 뭐가 달랐어요?" }, reflect: "affirm" },
    evidence: ["Harkin2016", "playbook-C7"],
    goalLinked: true,
    text: "이번 주 기록에 {weekRecord}이 {weekCount}번 있어요. 가장 잘 된 한 번은 언제였어요?",
    source: "기록 · 이번 주",
    diary: "이번 주 {weekRecord} 가운데 가장 잘 된 건 {a}.",
  }),
  B({
    id: "e30_closer",
    no: 30,
    slot: "evening",
    category: "motivate",
    subtype: "progress",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["goal"],
    followUp: { reflect: "affirm" },
    evidence: ["Amabile2011"],
    goalLinked: true,
    text: "없으면 '없음'도 괜찮아요. 오늘 「{goal}」에 아주 조금이라도 다가간 게 있어요?",
    source: "계획 · 올해 목표",
    diary: "{goal} 쪽으로는 {a}.",
  }),
  B({
    id: "e32_month_change",
    no: 32,
    slot: "evening",
    category: "motivate",
    subtype: "progress",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 30,
    trigger: ["month_end_change"],
    followUp: { reflect: "plain" },
    evidence: ["Harkin2016"],
    cooldownDays: 28,
    text: "운동 기록이 지난달엔 {lastMonthCount}번, 이번 달은 {thisMonthCount}번이에요. 뭐가 달라졌다고 느껴요?",
    source: "운동 기록 · 두 달",
  }),
  B({
    id: "e33_well_done",
    no: 33,
    slot: "evening",
    category: "motivate",
    subtype: "efficacy",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["few_records_today"],
    followUp: { reflect: "plain" },
    evidence: ["BreinesChen2012"],
    text: "오늘 스스로에게 '수고했다'고 할 만한 장면 하나는요?",
    diary: "'수고했다' 할 만한 장면은 {a}.",
  }),
  B({
    id: "e34_one_line",
    no: 34,
    slot: "evening",
    category: "diary",
    subtype: "day_line",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: { reflect: "plain" },
    evidence: ["MindfulDiary2024"],
    text: "한 단어여도 돼요. 오늘 하루를 한 줄로 쓰면요?",
    diary: "{a}",
  }),
  B({
    id: "e36_meal",
    no: 36,
    slot: "evening",
    category: "diary",
    subtype: "day_line",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["has_meal_today"],
    followUp: { reflect: "plain" },
    evidence: ["research-2-data"],
    dataQuestion: true,
    text: "식사 기록에 오늘 {meals}이 있어요. 그중 가장 맛있었던 건요?",
    source: "식사 기록 · 오늘",
    diary: "오늘 먹은 것 중 가장 맛있었던 건 {a}.",
  }),
  B({
    id: "e37_place",
    family: "calendar_recall",
    no: 37,
    slot: "evening",
    category: "diary",
    subtype: "day_line",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["has_place_today"],
    followUp: { reflect: "plain" },
    evidence: ["AppleJournal"],
    dataQuestion: true,
    text: "달력을 보면 오늘 「{place}」에 다녀오셨네요. 그곳에서 기억나는 장면 하나는요?",
    source: "달력 · 오늘",
    diary: "{place}에서 기억나는 장면은 {a}.",
  }),
  B({
    id: "e38_note_tomorrow",
    no: 38,
    slot: "evening",
    category: "diary",
    subtype: "next_step",
    startLevel: "next",
    answerForm: "short",
    targetSec: 60,
    trigger: ["always"],
    followUp: { reflect: "plain" },
    evidence: ["research-assumed"],
    text: "없으면 '없음'도 괜찮아요. 내일 아침의 나에게 남길 한마디는요?",
    diary: "내일의 나에게: {a}.",
  }),
  B({
    id: "e39_unlike_me",
    no: 39,
    slot: "evening",
    category: "know",
    subtype: "value",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 60,
    trigger: ["sunday"],
    avoidIf: ["low_mood_today"],
    followUp: { reflect: "plain" },
    evidence: ["Watkins2008-scene"],
    text: "판단 말고 장면만요. 이번 주 가장 '나답지 않았던' 순간은요?",
  }),
  B({
    id: "e40_one_year_scene",
    no: 40,
    slot: "evening",
    category: "plan",
    subtype: "goal_link",
    startLevel: "next",
    answerForm: "short",
    targetSec: 60,
    trigger: ["goal"],
    followUp: { reflect: "plain" },
    evidence: ["BestPossibleSelf-small", "Madore-episodic"],
    goalLinked: true,
    cooldownDays: 28,
    text: "1년 뒤 「{goal}」이 이뤄진 날 저녁, 그날 하루 중 한 장면만 그려 보면요?",
    source: "계획 · 올해 목표",
  }),
];

/** follow-up 으로만 쓰는 질문(은행 슬롯 질문이 아님) */
export const DISTANCING: BankItem = B({
  id: "e28_distancing",
  no: 28,
  slot: "evening",
  category: "motivate",
  subtype: "hard_thing",
  startLevel: "understand",
  answerForm: "short",
  targetSec: 30,
  trigger: ["always"],
  followUp: { reflect: "plain" },
  evidence: ["Kross2011-self-distancing", "BreinesChen2012"],
  text: "힘든 하루였네요. 친구가 오늘 같은 날을 보냈다면 뭐라고 해 주겠어요?",
});

export const byId = (id: string): BankItem | undefined => (id === DISTANCING.id ? DISTANCING : BANK.find((b) => b.id === id));

/** 하루 질문 수 — 아침 1, 저녁 기본 2(데이터 질문이 있을 때만 3). research §1.7·P1 */
export const MORNING_COUNT = 1;
export const EVENING_BASE = 2;
export const EVENING_MAX = 3;
/** follow-up 상한(research §3.4): 한 질문에 하나, 저녁 전체 둘, 아침 하나 */
export const FOLLOW_PER_EVENING = 2;
export const FOLLOW_PER_MORNING = 1;
/** 사용자가 두 번 건너뛴 질문은 30일 쉰다(research §3.1 규칙) */
export const SKIP_REST_DAYS = 30;

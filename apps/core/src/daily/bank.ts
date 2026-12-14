// i18n-ignore-file — 매일 질문·일기 초안은 한국어 말 처리(은행 문장·조사·감정 낱말·모델 지시문)다. 영어 질문 은행은 따로 — open-items O-51 ②-2b.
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
  | "sunday"
  | "no_goal_record_today"
  | "evening_event"
  | "after_crisis";

export type AvoidIf = "low_mood_today";

/**
 * follow-up 규칙(research §3.4 — 한 질문에 최대 하나, 저녁 전체 최대 둘, 맞지 않으면 반영 한 문장).
 *  - when: 이 답일 때만 묻는다(choice 번호들 · 글 정규식 · 「했다」류 · 까닭 없음 · 점수 차 3 이상 · 늘)
 *  - ask: follow-up 질문 문장(빈칸 {a} = 답). 없으면 반영만
 *  - reflect: 반영 꼴(ifthen = 답을 if-then 문장으로 돌려줌, affirm = 해낸 것 인정 C5, plain = 단순 반영 C2)
 */
export interface FollowRule {
  when?: { choices?: number[]; re?: string; did?: boolean; noReason?: boolean; scaleDiff?: number; any?: boolean };
  /**
   * ask.text 의 {a} 는 답의 핵심 말(rules.keyPhrase — 보기 이름이나 짧은 답 그대로). 긴 글 답을 「…」로 잘라 되받지 않는다:
   * 핵심 말을 못 뽑으면 noA(답을 되받지 않는 문장)를 묻는다. 보기는 고르기 쉽게(조사 2 §4 — 글 질문에도 그날에 맞춘 보기 + 직접 쓰기).
   */
  ask?: { text: string; noA?: string; choices?: string[]; form?: AnswerForm; diary?: string; diaryBy?: Record<string, string> };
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
  /** 보기마다 다른 일기 문장(「쉰다」 → 「쉬기로 했다」처럼 틀 하나로 안 되는 것) */
  diaryBy?: Record<string, string>;
  /** 질문 밑 작은 도움말(「한 줄이면 충분해요」) */
  hint?: string;
  /** 잠금 화면 푸시에 글을 싣지 않는다(돈·사람·할 일 — 「저녁 질문 3개」로만) */
  private?: boolean;
  /** 답에 늘 붙이는 반영(모델·규칙 대신 — 「답으로만 적어요」처럼 할 일을 바꾸지 않는다는 말) */
  note?: string;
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
    // 저녁(17시 뒤) 일정만 — 점심 약속 때문에 운동이 밀린다는 억지 인과를 묻지 않는다(Fable 판정 O-29)
    trigger: ["evening_event", "activity_goal"],
    followUp: { reflect: "ifthen" },
    evidence: ["ifthen", "Parke2018"],
    goalLinked: true,
    text: "오늘 달력에 {eventTime} 「{event}」이 있네요. 그 일정 때문에 {activity}이 밀리면, 대신 언제 할까요?",
    choices: ["점심때", "퇴근 뒤", "자기 전", "오늘은 쉰다"],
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
    followUp: { when: { choices: [0] }, ask: { text: "오늘 그 상황은 몇 시쯤일 것 같아요?", choices: ["오후", "퇴근 무렵", "밤"], form: "choice", diary: "그 상황은 {a}쯤일 것 같았다." }, reflect: "plain" },
    evidence: ["ifthen", "Gollwitzer2006"],
    goalLinked: true,
    text: "연간 계획에 적은 「{obstacleIf} → {obstacleThen}」, 오늘 쓰일 것 같아요?",
    choices: ["쓸 것 같다", "아닐 것 같다", "오늘은 쉰다"],
    source: "계획 · 장애물",
    diary: "{a}.",
    diaryBy: { "쓸 것 같다": "아침에는 「{obstacleIf}」 상황이 올 것 같았다.", "아닐 것 같다": "아침에는 「{obstacleIf}」 상황은 없을 것 같았다.", "오늘은 쉰다": "오늘은 쉬기로 했다." },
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
    followUp: {
      when: { any: true },
      ask: { text: "「{a}」에 계획이 밀리면, 대신 할 작은 일 하나는요?", noA: "그때 계획이 밀리면, 대신 할 작은 일 하나는요?", choices: ["10분 걷기", "5분 스트레칭", "내일로 옮기기"], diary: "계획이 밀리면 대신 {a}을 하기로 했다." },
      reflect: "ifthen",
    },
    evidence: ["Parke2018"],
    text: "오늘 하루 중 계획이 가장 밀리기 쉬운 때는 언제예요?",
    // 보기 앞쪽은 그날 달력(select.dayChoices), 나머지는 이것
    choices: ["점심 뒤", "퇴근 무렵", "저녁 집에서"],
    diary: "아침에는 {a}에 계획이 가장 밀릴 것 같았다.",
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
    // 보기는 목표 종류에 맞춘다(select.dayChoices — Tiny Habits 「아주 작게」의 예)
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
    diary: "{goal} 쪽으로는 {a}.",
    diaryBy: { "아주 작게 하나": "{goal} 쪽으로 오늘은 아주 작게 하나 하기로 했다.", "이번 주는 쉬기": "{goal}은 이번 주는 쉬기로 했다.", "목표를 고치고 싶다": "{goal}은 고치고 싶다고 생각했다." },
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
    // 보기 앞쪽은 오늘 달력·오래된 할 일(select.dayChoices)
    choices: ["밀린 일 하나 끝내기", "운동 하나", "일찍 자기"],
    diary: "아침에 정한 '이건 했다' 하나는 {a}.",
  }),
  B({
    id: "m09_yesterday_progress",
    family: "calendar_shift",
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
    diary: "어제에 이어 오늘은 {a}에 하기로 했다.",
    diaryBy: { "오늘은 쉰다": "오늘은 쉬기로 했다." },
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
    followUp: { when: { choices: [0, 1] }, ask: { text: "오늘 {a}은 뭐로 할까요?", choices: ["샐러드", "밥 반 공기", "단백질 위주", "아직 모름"], diary: "{p}은 {a}로 하기로 했다.", diaryBy: { "아직 모름": "{p}은 아직 정하지 못했다." } }, reflect: "plain" },
    evidence: ["ifthen"],
    goalLinked: true,
    text: "오늘 식사 중 미리 정해 두고 싶은 끼니가 있어요?",
    choices: ["점심", "저녁", "없음"],
    source: "계획 · 올해 목표",
    diary: "{a}을 미리 정해 두기로 했다.",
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
    // 보기는 이번 주 남은 요일(select.dayChoices)
    diary: "{a}이 이번 주 가장 기대된다.",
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
    choices: ["횟수", "시간대", "방법", "그대로"],
    source: "계획 · 올해 목표",
    diary: "이번 달 {goal}에서는 {a}을 바꿔 보고 싶다.",
    diaryBy: { "그대로": "이번 달 {goal}은 그대로 가기로 했다." },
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
    followUp: { when: { scaleDiff: 3 }, ask: { text: "아침과 지금 사이, 오늘 무엇이 가장 크게 바꿨을까요?", choices: ["일", "잠·피로", "운동", "사람"], diary: "{a}이 아침과 저녁 사이 에너지를 가장 바꿨다." }, reflect: "plain" },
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
    followUp: { when: { did: true }, ask: { text: "「{m7}」, 오늘 어떻게 해냈어요?", noA: "오늘 그건 어떻게 해냈어요?", choices: ["미리 시간을 정해 뒀다", "작게 나눠서 했다", "누가 도와줬다", "그냥 했다"], diary: "{m7}은 {aSeo} 해냈다.", diaryBy: { "그냥 했다": "{m7}은 그냥 했다." } }, reflect: "affirm" },
    evidence: ["Stoic-structure", "playbook-C7"],
    text: "아침에 '이건 했다' 싶은 걸로 「{m7}」을 말씀하셨어요. 오늘 어떻게 됐어요?",
    choices: ["했다", "반쯤 했다", "못 했다"],
    diary: "{m7}은 {a}.",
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
    followUp: { reflect: "plain" },
    evidence: ["research-assumed-flow-scene"],
    // 보기를 시간대와 일로 섞지 않는다(평가 판정 — 「활동과 시간대가 섞여 생각이 필요」): 일로만 묻는다
    text: "오늘 가장 시간이 빨리 간 일은 뭐였어요?",
    // 보기 앞쪽은 오늘 달력·운동(select.dayChoices)
    choices: ["회사 일", "가족과 시간", "혼자 쉬는 시간"],
    diary: "{a}, 시간이 빨리 갔다.",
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
    choices: ["회의", "출퇴근 길", "야근", "집안일"],
    diary: "{a}에 기운이 빠졌다.",
  }),
  B({
    id: "e18_people_word",
    private: true,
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
    text: "오늘 달력의 「{people}」, 다녀오고 나서 마음은 어땠어요?",
    choices: ["가벼워졌다", "그대로다", "신경이 쓰인다", "아직 안 했다"],
    source: "달력 · 오늘",
    diary: "「{people}」 뒤 마음은 {a}.",
  }),
  B({
    id: "e19_like_me",
    family: "good_scene",
    no: 19,
    slot: "evening",
    category: "know",
    subtype: "value",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 60,
    trigger: ["always"],
    followUp: {
      when: { any: true },
      // 강점(VIA)은 「어떤 점이 좋았나」로 — 「나답다」는 판정이 추상적이라고 봤다(평가 O-29)
      ask: { text: "「{a}」, 어떤 점이 좋았어요?", noA: "그 일은 어떤 점이 좋았어요?", choices: ["끝까지 했다", "꼼꼼히 챙겼다", "남을 도왔다", "재미있었다"], diary: "{p}은 {aSeo} 좋았다." },
      reflect: "plain",
    },
    evidence: ["Seligman2005-strengths"],
    text: "오늘 한 일 중 내일 또 해도 좋겠다 싶은 일은요?",
    // 보기 앞쪽은 오늘 달력·운동·끝낸 할 일(select.dayChoices)
    choices: ["회사 일", "집안일", "사람 챙기기"],
    diary: "{a}은 내일 또 해도 좋겠다.",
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
    followUp: { when: { choices: [2] }, ask: { text: "그럼 내일 운동은 어떻게 할까요?", choices: ["쉰다", "가볍게", "그대로"], form: "choice", diary: "내일 운동은 {a}.", diaryBy: { "쉰다": "내일 운동은 쉬기로 했다.", "가볍게": "내일 운동은 가볍게 하기로 했다.", "그대로": "내일 운동은 그대로 하기로 했다." } }, reflect: "plain" },
    evidence: ["Kocielnik2018-data-closed"],
    text: "기록을 보면 오늘 {workout}을 했어요. 하고 나서 몸은 어땠어요?",
    choices: ["개운", "그냥 그럼", "무리했다"],
    source: "운동 기록 · 오늘",
    diary: "{workout} 하고 나서 몸은 {a}.",
  }),
  B({
    id: "e21_spent_more",
    private: true,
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
    followUp: {
      when: { re: "(있|응|네|어|막혔|못|잊)" },
      ask: { text: "다음에 같은 순간이 오면, 그때 뭘 할까요?", choices: ["시간을 옮긴다", "더 작게 줄인다", "알림을 맞춘다"], diary: "다음에 같은 순간이 오면 {a}." },
      reflect: "ifthen",
    },
    evidence: ["WOOP", "playbook-C22"],
    goalLinked: true,
    text: "아침에 말한 작은 일, 오늘 하려다 막힌 순간이 있었어요?",
    choices: ["막힌 순간이 있었다", "하려다 잊었다", "안 막혔다"],
    diary: "아침에 정한 작은 일은 {a}.",
    diaryBy: { "막힌 순간이 있었다": "아침에 정한 작은 일은 하려다 막혔다.", "하려다 잊었다": "아침에 정한 작은 일은 하려다 잊었다.", "안 막혔다": "아침에 정한 작은 일은 막히지 않았다." },
  }),
  B({
    id: "e24_obstacle_showed",
    private: true,
    family: "obstacle_check",
    no: 24,
    slot: "evening",
    category: "plan",
    subtype: "obstacle",
    startLevel: "notice",
    answerForm: "choice",
    targetSec: 15,
    trigger: ["goal_obstacle"],
    followUp: { when: { choices: [1] }, ask: { text: "다음에 그 상황이 오면, 그때 뭘 바꾸면 될까요?", choices: ["시간을 옮긴다", "더 작게 줄인다", "미리 준비해 둔다"], diary: "다음에 그 상황이 오면 {a}." }, reflect: "affirm" },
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
      ask: { text: "10은 꼭 할 수 있다, 0은 전혀 못 할 것 같다예요. 내일 「{a}」, 할 수 있다는 마음은 몇 점이에요?", form: "scale", diary: "내일 할 수 있다는 마음은 {a}점." },
      reflect: "plain",
    },
    evidence: ["TinyHabits", "playbook-C9", "playbook-C18"],
    goalLinked: true,
    text: "내일 「{goal}」 쪽으로 할 가장 작은 걸음은요?",
    // 보기는 목표 종류에 맞춘다(select.dayChoices)
    source: "계획 · 올해 목표",
    diary: "내일은 {a}.",
  }),
  B({
    id: "e26_old_todo",
    private: true,
    // 할 일은 바꾸지 않는다(승인 길 없이 고치지 않음) — 그렇다고 말해 둔다
    note: "할 일은 그대로 두고, 답으로만 적어 둘게요.",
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
    diary: "오래 남은 할 일 {todo}은 {a}고 정했다.",
    choices: ["내일 한다", "날짜를 옮긴다", "지울까 한다"],
    source: "할 일",
  }),
  B({
    id: "e27_good_thing",
    family: "good_scene",
    no: 27,
    slot: "evening",
    category: "motivate",
    subtype: "good_thing",
    startLevel: "notice",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    // 3GT 의 「까닭」은 follow-up 으로 따로 묻는다(한 물음에 둘을 묻지 않는다 — 평가 판정 O-29)
    followUp: { when: { noReason: true }, ask: { text: "「{a}」에는 뭐가 도왔을까요?", noA: "그 일에는 뭐가 도왔을까요?", choices: ["미리 정해 뒀다", "시간이 있었다", "누가 도와줬다", "컨디션이 좋았다"], diary: "{p}은 {aSeo} 잘됐다." }, reflect: "affirm" },
    evidence: ["Seligman2005-3GT", "Lyubomirsky2005-weekly"],
    text: "오늘 잘된 일 하나는요?",
    // 보기 앞쪽은 오늘 운동·끝낸 할 일·달력(select.dayChoices)
    choices: ["일이 잘 풀렸다", "운동했다", "가족과 시간", "잘 먹었다"],
    diary: "{a}이 잘됐다.",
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
    followUp: {
      when: { any: true },
      ask: { text: "「{a}」, 그날은 다른 날과 뭐가 달랐어요?", noA: "그날은 다른 날과 뭐가 달랐어요?", choices: ["잠을 잘 잤다", "시간이 넉넉했다", "같이 한 사람", "몸이 가벼웠다"], diary: "{p}은 {aSeo} 잘 됐다.", diaryBy: { "같이 한 사람": "{p}은 같이 한 사람이 있어 잘 됐다." } },
      reflect: "affirm",
    },
    evidence: ["Harkin2016", "playbook-C7"],
    goalLinked: true,
    text: "이번 주 기록에 {weekRecord}이 {weekCount}번 있어요. 가장 잘 된 한 번은 언제였어요?",
    // 보기는 이번 주 운동 기록 「화 테니스」(select.dayChoices)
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
    // 오늘 목표 쪽 기록이 있으면 묻지 않는다(기록이 이미 안다 — Fable 판정 O-29)
    trigger: ["goal", "no_goal_record_today"],
    followUp: { reflect: "affirm" },
    evidence: ["Amabile2011"],
    goalLinked: true,
    text: "없으면 '없음'도 괜찮아요. 오늘 「{goal}」에 아주 조금이라도 다가간 게 있어요?",
    // 보기는 오늘 목표 쪽 기록 + 「없음」(기록이 없으면 「조금 했다」)
    choices: ["조금 했다", "없음"],
    source: "계획 · 올해 목표",
    diary: "{goal} 쪽으로 오늘 {a}을 했다.",
    diaryBy: { "조금 했다": "{goal} 쪽으로 오늘 조금 다가갔다.", "없음": "{goal} 쪽으로 다가간 건 오늘 없었다." },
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
    choices: ["시간이 생겼다", "날씨", "마음이 달라졌다", "잘 모르겠다"],
    source: "운동 기록 · 두 달",
    diary: "{aSeo} 운동 횟수가 달라진 것 같다.",
    diaryBy: { "날씨": "날씨 때문에 운동 횟수가 달라진 것 같다.", "잘 모르겠다": "운동 횟수가 달라진 까닭은 잘 모르겠다." },
  }),
  B({
    id: "e33_well_done",
    family: "good_scene",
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
    // 보기 앞쪽은 오늘 달력·끝낸 할 일(select.dayChoices)
    choices: ["출근한 것", "끝까지 버틴 것", "집안일"],
    diary: "{a}, 수고했다.",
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
    choices: ["바쁜 하루", "무난한 하루", "긴 하루", "조용한 하루"],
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
    diary: "{a}이 가장 맛있었다.",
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
    // 보기 앞쪽은 내일 달력(select.dayChoices)
    choices: ["일찍 자자", "물 먼저 마시기", "없음"],
    diary: "내일의 나에게 남긴 말은 {a}.",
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
    // 「1년 뒤 한 장면 그리기」는 판정이 추상적이라고 봤다(평가 O-29, 2점) — 이룬 날 저녁의 한 장면을 「누구에게 말하나」로 좁힌다
    text: "「{goal}」을 이룬 날 저녁을 떠올리면, 가장 먼저 누구에게 말하고 싶어요?",
    choices: ["가족", "친구", "동료", "나 혼자 알기"],
    source: "계획 · 올해 목표",
    diary: "{goal}을 이루면 {a}에게 가장 먼저 말하고 싶다.",
    diaryBy: { "나 혼자 알기": "{goal}을 이루면 나 혼자 알고 싶다." },
  }),
  // ── 나를 알아가기 — 한 번 고르고 끝나지 않게 「무엇이」를 한 번 더(research §3 가치·에너지·관계, 「왜」 없이) ──
  B({
    id: "e41_energy_up",
    no: 41,
    slot: "evening",
    category: "know",
    subtype: "energy",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: {
      when: { any: true },
      ask: { text: "「{a}」, 무엇이 기운을 줬어요?", noA: "그때 무엇이 기운을 줬어요?", choices: ["사람", "몸을 움직인 것", "해냈다는 느낌", "혼자 있는 시간"], diary: "{p}에 기운을 준 건 {a}이었다." },
      reflect: "plain",
    },
    evidence: ["research-3-energy", "Watkins2008-concrete"],
    text: "오늘 기운이 났던 순간 하나는요?",
    // 보기 앞쪽은 오늘 달력·운동·끝낸 할 일(select.dayChoices)
    choices: ["아침 시간", "일하다가", "집에 와서"],
    diary: "{a}에 기운이 났다.",
  }),
  B({
    id: "e42_easy_person",
    no: 42,
    slot: "evening",
    category: "know",
    subtype: "relation",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: {
      when: { choices: [0, 1, 2] },
      ask: { text: "그 사람과 있을 때 어떤 점이 편했어요?", choices: ["말이 잘 통했다", "부담이 없었다", "같이 웃었다", "도움을 받았다"], diary: "{p}과 있을 때 {aSeo} 편했다." },
      reflect: "plain",
    },
    evidence: ["research-3-relation", "SDT-relatedness"],
    private: true,
    text: "오늘 이야기한 사람 가운데 가장 편했던 사람은요?",
    choices: ["가족", "동료", "친구", "없었다"],
    diary: "{a}과 있을 때 가장 편했다.",
    diaryBy: { "없었다": "오늘은 특별히 편했던 사람이 없었다." },
  }),
  B({
    id: "e43_more_time",
    no: 43,
    slot: "evening",
    category: "know",
    subtype: "value",
    startLevel: "understand",
    answerForm: "short",
    targetSec: 30,
    trigger: ["always"],
    followUp: {
      when: { any: true },
      ask: { text: "「{a}」에 시간을 조금 더 쓴다면, 이번 주 언제가 좋을까요?", noA: "그 일에 시간을 조금 더 쓴다면, 이번 주 언제가 좋을까요?", choices: ["내일 저녁", "주말 오전", "이번 주는 어렵다"], diary: "{p}에 시간을 더 쓰는 건 {a}로 정했다.", diaryBy: { "이번 주는 어렵다": "{p}에 시간을 더 쓰는 건 이번 주는 어렵다." } },
      reflect: "ifthen",
    },
    evidence: ["research-3-values", "ACT-values-action"],
    text: "오늘 시간을 더 쓰고 싶었던 일은요?",
    // 보기 앞쪽은 오늘 달력·운동(select.dayChoices)
    choices: ["가족", "운동", "쉬기", "배우기"],
    diary: "{a}에 시간을 더 쓰고 싶었다.",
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
  // 보기를 두지 않는다(글·받아쓰기만): 보기는 답을 이끈다 — Kross 2011 은 스스로 말해 보기(평가에서 보기 「그럴 수 있어」를 그대로 골랐다, O-29)
  text: "힘든 하루였네요. 친구가 오늘 같은 날을 보냈다면 뭐라고 해 주겠어요?",
  hint: "한 줄이면 충분해요.",
    diary: "친구라면 「{a}」라고 해 줬을 거다.",
});

/** 위기 안내가 있었던 다음 날 아침 — 이 한 줄만 묻는다(Fable 판정 O-29) */
export const GENTLE_MORNING: BankItem = B({
  id: "m13_gentle_line",
  no: 34,
  slot: "morning",
  category: "diary",
  subtype: "day_line",
  startLevel: "notice",
  answerForm: "short",
  targetSec: 30,
  trigger: ["after_crisis"],
  followUp: { reflect: "plain" },
  evidence: ["MindfulDiary2024", "research-3.4-crisis"],
  text: "한 단어여도 돼요. 오늘 아침을 한 줄로 쓰면요?",
  hint: "건너뛰어도 괜찮아요.",
  diary: "{a}",
});

export const byId = (id: string): BankItem | undefined => (id === DISTANCING.id ? DISTANCING : id === GENTLE_MORNING.id ? GENTLE_MORNING : BANK.find((b) => b.id === id));

/** 하루 질문 수 — 아침 1, 저녁 기본 2(데이터 질문이 있을 때만 3). research §1.7·P1 */
export const MORNING_COUNT = 1;
export const EVENING_BASE = 2;
export const EVENING_MAX = 3;
/** follow-up 상한(research §3.4): 한 질문에 하나, 저녁 전체 둘, 아침 하나 */
export const FOLLOW_PER_EVENING = 2;
export const FOLLOW_PER_MORNING = 1;
/** 사용자가 두 번 건너뛴 질문은 30일 쉰다(research §3.1 규칙) */
export const SKIP_REST_DAYS = 30;

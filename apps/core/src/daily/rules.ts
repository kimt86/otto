// i18n-ignore-file — 매일 질문·일기 초안은 한국어 말 처리(은행 문장·조사·감정 낱말·모델 지시문)다. 영어 질문 은행은 따로 — open-items O-51 ②-2b.
// 매일 질문 규칙(O-29): 모델 없이 도는 순수 함수 — 답하기 쉬움 검사, 위기·힘든 마음, follow-up 판정, 반영 한 문장, 무시 줄이기(back-off).
// 근거 문서: docs/ref/daily-questions-research.md(§3.4 follow-up, §4.2 빈도·피로, §5 일기), plan-interview-playbook.md(카드 C2·C5·C17·C21),
// plan-interview-research-2.md(§4 답하기 쉬운 질문 — 계획 인터뷰의 checkAnswerable 를 그대로 쓴다).
import { ADVICE_RE, checkAnswerable, DOUBLE_Q_RE, questionMarks, sentenceCount, squash, WHY_RE } from "../plan/interview-rules.ts";
import { byId, type BankItem, type FollowRule } from "./bank.ts";
import { addDays, dowOf } from "./context.ts";

// ── 답하기 쉬운 질문(조사 2 §4, 계획 인터뷰 O-28 검사 재사용) ─────────────────────────────

/** 매일 질문은 「오늘」에 묶여 있어 닻이 넓다: 내일·다음에·그 일·그 자리, 앞 답을 「」로 그대로 받는 follow-up */
const EXTRA_ANCHOR_RE = /(^「[^」]+」|내일|다음에|그\s*일|그\s*자리|그\s*상황|아침과\s*지금|이번\s*주|이번\s*달|지난달)/;

/**
 * 질문 하나 검사. 어기면 까닭, 지키면 null.
 * - 물음표 하나·질문으로 끝남·두 문장 안·「왜」 없음·한 물음표에 질문 둘 없음·묻지 않은 충고 없음(계획 인터뷰 checkReply 의 한 메시지 규칙).
 * - 답하기 쉬움(checkAnswerable): 기간·장면·데이터 닻 또는 보기 둘 이상, 맨손 추상 질문·먼 미래·끝을 정하지 않은 척도 금지.
 * - 보기는 여섯까지(기분 낱말 고르기 — E-13).
 */
export function checkQuestion(text: string, choices: string[] = []): string | null {
  const q = squash(text);
  if (!q) return "질문 없음";
  if (questionMarks(q) !== 1) return "질문이 하나가 아님";
  if (!/[?？]["'」』)]*$/.test(q)) return "질문으로 끝나지 않음";
  if (sentenceCount(q) > 2) return "질문이 두 문장을 넘음";
  if (q.length > 160) return "질문이 김";
  if (WHY_RE.test(q)) return "「왜」로 물음";
  if (DOUBLE_Q_RE.test(q)) return "물음표 하나에 질문 둘";
  if (ADVICE_RE.test(q.replace(/[?？].*$/, ""))) return "묻지 않은 충고";
  if (/\{[a-zA-Z0-9]+\}/.test(q)) return "빈칸이 남음";
  if (choices.length > 6) return "보기가 여섯을 넘음";
  // 문장 앞쪽(척도 양 끝·정상화 문장)은 lead 로, 물음 문장은 question 으로 나눠 검사한다
  const parts = q.split(/(?<=[.!。])\s+/);
  const question = parts.pop() ?? q;
  const lead = parts.join(" ") || null;
  const why = checkAnswerable({ lead, question, target: "daily", choices: choices.map((label) => ({ label })) }, "ask");
  if (why && /닻도 보기도 없음/.test(why) && EXTRA_ANCHOR_RE.test(q)) return null;
  return why;
}

// ── 위기·힘든 마음(research §1.2 Watkins·Kross, §3.4 「위기 낱말이면 질문을 멈추고 도움 안내」) ─────────────────────────────

/** 자해·자살 낱말 — 나오면 그날 저녁 질문을 멈추고 도움 안내만(O-29). 짧은 낱말이라 넓게 잡는다(놓치는 쪽이 더 나쁘다) */
const CRISIS_RE =
  /(자해|자살(?!골)|죽고\s*싶|죽어\s*버리|죽어버리|죽을래|죽고만|살기\s*싫|살고\s*싶지\s*않|사라지고\s*싶|없어지고\s*싶|없어졌으면|없어지면\s*좋겠|사라졌으면|사라지면\s*좋겠|끝내고\s*싶(어|다|은)?\s*(삶|인생|다\s*끝)?|목숨을?\s*(끊|버리)|극단적\s*(선택|생각)|손목을?\s*긋|뛰어내리)/;
/** 과장 말(「죽고 싶을 만큼 배고파」「죽을 만큼 졸려」) — 다른 위기 낱말이 없을 때만 위기가 아니다 */
const HYPERBOLE_RE = /죽(고\s*싶을|을)\s*(만큼|정도로|정도)\s*(배고|졸|웃|좋|귀여|맛있|피곤|더워|더웠|추워|추웠|바빠|바빴|힘들었|재밌|재미있|행복)/g;
export const isCrisisText = (t: string): boolean => {
  const s = squash(t).replace(/\s+/g, " ");
  if (!CRISIS_RE.test(s)) return false;
  return CRISIS_RE.test(s.replace(HYPERBOLE_RE, " "));
};

/** 위기 안내(짧고 따뜻하게 — 연락처는 공식 번호. 문구는 open-items 에서 사용자가 다시 본다) */
export const CRISIS_MESSAGE = [
  "말해 줘서 고마워요. 오늘은 질문을 여기서 멈출게요.",
  "지금 많이 힘들면 혼자 견디지 않아도 돼요. 자살예방상담전화 109, 정신건강위기상담 1577-0199 는 24시간 전화를 받아요.",
  "지금 위급하면 119 에 전화해 주세요.",
  "질문 말고, OTTO 에게 그냥 말해도 돼요.",
];

/** 힘든 마음 낱말(감정 이름 붙이기 E-13 의 「지침·답답」 + 글 답) */
const HARD_RE = /(지침|지쳤|지친|답답|힘들|힘든|최악|우울|짜증|화가\s*나|화났|속상|괴롭|불안|서럽|미치겠|엉망|망했|소리\s*질렀|울고\s*싶|내가\s*울었|나도\s*울었)/;
/** 아니라는 말(「별로 안 힘들었다」「힘들지 않았어」「안 지쳤어」) */
const HARD_NEG_RE = /(안\s*(힘들|지치|지쳤|답답|짜증|불안|속상)|(힘들|지치|답답|짜증나|불안하|속상하)지\s*(않|도\s*않|는\s*않)|(힘든|지친)\s*(건|거|줄)\s*(없|몰))/;
/** 지나간 일(「불안했는데 잘 끝남」「힘들었지만 괜찮아」) */
const HARD_RESOLVED_RE = /(는데|지만|었으나|았으나)\s*[^.!?]*?(잘\s*(끝|됐|되었|풀)|괜찮|다행|해결|끝났|끝남|풀렸)/;
export const HARD_CHOICES = new Set(["지침", "답답"]);
/** 힘든 마음인가 — 부정·지나간 일은 아니다. 남의 울음(「아이가 울었다」)·감동 눈물은 낱말에서 뺐다 */
export const isHardText = (t: string): boolean => {
  const s = squash(t);
  if (!HARD_RE.test(s)) return false;
  if (HARD_NEG_RE.test(s) || HARD_RESOLVED_RE.test(s)) return false;
  return true;
};
/** 거리두기 질문은 7일에 한 번 — 그 밖의 힘든 날은 이 말로 닫는다 */
export const HARD_CLOSE = "오늘은 여기까지만 물을게요.";
export const DISTANCING_REST_DAYS = 7;

/** 「모르겠어요」「없음」「패스」 — 답으로 받고 다시 캐묻지 않는다(research §3.4, 플레이북 C21 의 매일 판) */
const PLAIN_NONE_RE = /^(없음|없어|없어요|없다|딱히|글쎄|몰라|모르겠|잘 모르|패스|그냥|별로|ㅇㅇ|응|아니)/;
export const isNoneAnswer = (t: string): boolean => {
  const s = squash(t);
  return !s || (s.replace(/[\s.,!?…~]/g, "").length <= 8 && PLAIN_NONE_RE.test(s));
};

// ── follow-up 판정(research §3.4 — 한 질문에 하나, 답에 맞을 때만) ─────────────────────────────

const DID_RE = /(했|됐|끝냈|끝났|해냈|완료|성공|지켰|다\s*함|함\.?$)/;
const NOT_DID_RE = /(못|안\s*했|안했|실패|못했|그냥\s*넘|미뤘|안\s*됐)/;
/** 까닭을 말했나(3GT 원 지시: 좋은 일마다 원인 설명) */
const REASON_RE = /(덕분|때문|덕에|도와|까닭|이유|(어서|아서|해서|여서|라서|워서|돼서|둬서|와서|봐서|니까)(?=$|[\s,.!~]))/;

export interface FollowDecision {
  /** 묻는다면 그 질문 */
  ask: { text: string; choices: string[]; form: "choice" | "scale" | "short" } | null;
  reflect: FollowRule["reflect"];
}

/** 답이 follow-up 조건에 맞나(choiceIndex: 고른 보기 번호, 글 답이면 -1) */
export function followFor(item: BankItem, answer: string, choiceIndex: number, ctx: { morningEnergy?: number | null; vals?: Record<string, string> } = {}): FollowDecision {
  const f = item.followUp;
  const none = { ask: null, reflect: f.reflect };
  if (!f.ask || !f.when) return none;
  if (isNoneAnswer(answer)) return none;
  const w = f.when;
  let hit = false;
  if (w.any) hit = true;
  if (w.choices) hit = choiceIndex >= 0 && w.choices.includes(choiceIndex);
  if (w.re) hit = new RegExp(w.re).test(answer) && !/^(없|아니|안\s*막)/.test(squash(answer));
  if (w.did) hit = DID_RE.test(answer) && !NOT_DID_RE.test(answer);
  if (w.noReason) hit = !REASON_RE.test(answer);
  if (w.scaleDiff !== undefined) {
    const n = Number(/\d+/.exec(answer)?.[0]);
    hit = Number.isFinite(n) && ctx.morningEnergy != null && Math.abs(n - ctx.morningEnergy) >= w.scaleDiff;
  }
  if (!hit) return none;
  // 답을 되받을 때는 핵심 말만(보기 이름·짧은 답). 긴 글을 「…」로 잘라 되받지 않는다 — 못 뽑으면 답을 되받지 않는 문장(noA)
  const key = keyPhrase(answer, choiceIndex >= 0);
  const tpl = /\{a\}/.test(f.ask.text) && !key ? (f.ask.noA ?? null) : f.ask.text;
  if (!tpl) return none;
  let text = fillTemplate(tpl, { ...(ctx.vals ?? {}), a: key ?? "" });
  // 부모 질문의 빈칸({m7} 등)을 못 채웠으면 답을 되받지 않는 문장으로
  if (/\{[a-zA-Z0-9]+\}/.test(text) && f.ask.noA) text = fillTemplate(f.ask.noA, { ...(ctx.vals ?? {}), a: key ?? "" });
  if (/\{[a-zA-Z0-9]+\}/.test(text)) return none;
  return { ask: { text, choices: f.ask.choices ?? [], form: f.ask.form === "scale" ? "scale" : f.ask.choices?.length ? "choice" : "short" }, reflect: f.reflect };
}

/** 이 길이를 넘는 글 답은 그대로 되받지 않는다 */
export const KEY_MAX = 14;
/** 핵심 말 앞에서 끊는 곳(문장부호·「근데」「그리고」). 「~는데」「~지만」 같은 이음 어미에서는 끊지 않는다(「기억 잘 안나」 같은 조각이 된다) */
const CLAUSE_RE = /[,.!?·…~;]|\s(?:근데|그런데|그리고|그래서|하지만|그러다|그러고)\s/;
/** 끝 어미(「~했음」「~였어」「~함」) — 핵심 말에서 뗀다 */
const TAIL_RE = /\s*(?:이었|였|했|하였)?(?:어요|어|음|다|네|지|고|요)$/;

/**
 * 답의 핵심 말(follow-up·반영이 「」로 되받을 말). 보기를 골랐으면 보기 이름 그대로.
 * 글 답은 짧으면 그대로, 길면 첫 마디(이음말 앞)에서 끝 어미를 뗀 것이 짧을 때만. 못 뽑으면 null(되받지 않는다).
 */
export function keyPhrase(answer: string, picked = false, max = KEY_MAX): string | null {
  const s = squash(answer).replace(/[.。!~]+$/, "");
  if (!s) return null;
  if (picked) return s.split(" — ")[0]!.trim();
  if (s.length <= max) return s;
  const first = (s.split(CLAUSE_RE)[0] ?? "").trim();
  const core = first.replace(TAIL_RE, "").trim();
  if (core.length >= 2 && core.length <= max) return core;
  return null;
}

// ── 반영 한 문장(플레이북 C2 단순 반영 · C5 인정, 원리 1 충고 없음) ─────────────────────────────

export const cutWords = (t: string, n: number): string => {
  const s = squash(t).replace(/[.。!]+$/, "");
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > n * 0.5 ? cut.slice(0, sp) : cut).trim()}…`;
};

/**
 * 모델 없이 쓰는 반영(답 낱말 그대로 — 감정·평가를 보태지 않는다).
 * ifthen: 답을 if-then 문장으로 돌려줌(research M-1·E-22) · affirm: 해낸 것을 짚음(C5 — 빈 칭찬 금지) · plain: 받아 적음(C2).
 */
export function ruleReflection(kind: FollowRule["reflect"], answer: string, ctx: { ifPart?: string | null; picked?: boolean } = {}): string {
  if (isNoneAnswer(answer)) return "그렇게 적어 둘게요.";
  // 긴 글 답은 「…」로 잘라 되받지 않는다 — 핵심 말을 못 뽑으면 받았다는 말만
  const k = keyPhrase(answer, ctx.picked ?? false, 24);
  if (kind === "ifthen" && ctx.ifPart) return k ? `${ctx.ifPart} 「${k}」, 그렇게 정해 둘게요.` : `${ctx.ifPart} 할 일로 적어 둘게요.`;
  if (kind === "affirm") return k ? `「${k}」, 오늘 해낸 일로 적어 둘게요.` : "오늘 해낸 일로 적어 둘게요.";
  return k ? `「${k}」, 그렇게 적어 둘게요.` : "그렇게 적어 둘게요.";
}

/**
 * 반영 문장이 매끄러운 한국어인가(모델 반영 — 평가에서 「저녁 집 때이면 → …」가 가드를 넘었다, O-29).
 * 기호(→ · …)·겹친 조건(때이면)·「」 뒤 조사가 받침과 안 맞음·낫표 짝·영문·끝맺음을 본다. 어기면 까닭.
 */
export function checkFluency(text: string): string | null {
  const s = squash(text);
  if (/→|->|=>|⇒/.test(s)) return "기호(→)";
  if (/…|\.\.\./.test(s)) return "말줄임(…)";
  if (/(때이면|때면\s|이면이면|면이면|이면\s*→)/.test(s)) return "겹친 조건";
  if ((s.match(/「/g) ?? []).length !== (s.match(/」/g) ?? []).length) return "낫표 짝";
  if (/[A-Za-z]{3,}/.test(s)) return "영문";
  for (const m of s.matchAll(/「([^」]+)」(이|가|을|를|은|는|과|와)(?![가-힣])/g)) {
    if (josaFor(m[1]!, m[2]!) !== m[2]) return `조사(${m[1]}」${m[2]})`;
  }
  if (/(을를|를을|은는|는은)(?![가-힣])/.test(s)) return "겹친 조사";
  if (!/(요|다|죠|네|게요|어요|군요)[.!]?$/.test(s)) return "끝맺음";
  return null;
}

/** 감정 낱말(일기·반영 가드가 같이 씀) — 사용자가 하지 않은 감정은 보태지 않는다(research §5.2, MindfulDiary 사례) */
export const EMOTION_STEMS = [
  "기쁘", "기뻤", "행복", "뿌듯", "즐거", "즐겁", "신나", "신났", "설레", "설렜", "감사", "고마", "홀가분", "개운", "평온", "편안", "편했", "들뜨", "들떴", "보람", "만족", "흐뭇", "다행",
  "슬프", "슬펐", "우울", "화나", "화났", "짜증", "지치", "지쳤", "지침", "피곤", "힘들", "힘든", "괴로", "불안", "걱정", "외로", "답답", "속상", "서운", "아쉽", "아쉬웠", "후회", "미안", "부끄", "창피", "억울", "무기력", "허무", "울적", "서럽",
];
export const emotionStemsIn = (t: string): string[] => EMOTION_STEMS.filter((e) => t.includes(e));

/** 빈 칭찬·평가(C5 흔한 실수) */
const EMPTY_PRAISE_RE = /(대단|멋져|멋지|훌륭|최고예|잘하셨|잘했어요|화이팅|파이팅|힘내)/;

/** 모델이 쓴 반영 검사: 한 문장·물음표 없음·충고·「왜」·빈 칭찬·답에 없는 감정 금지. 어기면 까닭 */
export function checkReflection(text: string, answer: string, question: string): string | null {
  const s = squash(text);
  if (!s) return "빈 반영";
  if (s.length > 90) return "반영이 김";
  if (questionMarks(s)) return "반영에 물음표";
  if (sentenceCount(s) > 1) return "반영이 한 문장을 넘음";
  if (ADVICE_RE.test(s) || /(보세요|하세요|하시면|하면\s*좋|해야|하셔야|추천|권해)/.test(s)) return "묻지 않은 충고";
  if (WHY_RE.test(s)) return "「왜」";
  if (EMPTY_PRAISE_RE.test(s)) return "빈 칭찬";
  const added = emotionStemsIn(s).filter((e) => !answer.includes(e) && !question.includes(e));
  if (added.length) return `답에 없는 감정(${added.join("·")})`;
  return checkFluency(s);
}

// ── 빈칸 조사 맞추기 ─────────────────────────────

const lastHangul = (t: string): string | null => {
  const m = /([가-힣])[^가-힣]*$/.exec(t);
  return m ? m[1]! : null;
};
/** 받침이 있나(없으면 false, 한글이 아니면 숫자·영문 끝 읽기로 짐작) */
export function hasBatchim(word: string): boolean {
  const w = word.replace(/[」』"'’”)\]\s…]+$/, "");
  const last = w.at(-1) ?? "";
  if (/[가-힣]/.test(last)) return (last.charCodeAt(0) - 0xac00) % 28 !== 0;
  if (/[0136789]/.test(last)) return true; // 영·일·삼·육·칠·팔·구
  if (/[245]/.test(last)) return false; // 이·사·오
  if (/km$|m$|kg$|g$|l$/i.test(w)) return false; // 미터·그램·리터(받침 없음으로 읽음)
  const h = lastHangul(w);
  return h ? (h.charCodeAt(0) - 0xac00) % 28 !== 0 : false;
}

const PAIRS: [string, string][] = [
  ["이었", "였"],
  ["으로", "로"],
  ["이", "가"],
  ["을", "를"],
  ["은", "는"],
  ["과", "와"],
];

/** 조사 하나를 값의 받침에 맞춘다(「으로/로」는 ㄹ 받침이면 「로」) */
export function josaFor(value: string, j: string): string {
  const pair = PAIRS.find(([a, b]) => a === j || b === j);
  if (!pair) return j;
  if (pair[0] === "으로") {
    const last = value.replace(/[」』\s…]+$/, "").at(-1) ?? "";
    const jong = /[가-힣]/.test(last) ? (last.charCodeAt(0) - 0xac00) % 28 : -1;
    return jong > 0 && jong !== 8 ? "으로" : "로";
  }
  return hasBatchim(value) ? pair[0] : pair[1];
}

/**
 * 빈칸 채우기: {key} 를 값으로 바꾸고, 바로 뒤 조사(이·가·을·를·은·는·과·와·으로·로·이었·였)를 값의 받침에 맞춘다.
 * 「{event}」이 처럼 낫표로 감싼 빈칸도 같다. 값이 없는 빈칸은 그대로 남는다(checkQuestion 이 「빈칸이 남음」으로 거른다).
 */
export function fillTemplate(tpl: string, vals: Record<string, string | undefined>): string {
  return tpl.replace(/(「?)\{([a-zA-Z0-9]+)\}(」?)(?:(이었|였|으로|로|이|가|을|를|은|는|과|와)(?![가-힣]))?/g, (m, open: string, key: string, close: string, j: string | undefined) => {
    const v = vals[key];
    if (v === undefined || v === "") return m;
    return `${open}${v}${close}${j ? josaFor(v, j) : ""}`;
  });
}

// ── 무시 줄이기(back-off — research §4.2, Silverman & Barasch 2023 · Breines & Chen 2012 · Dai 2014) ─────────────────────────────

export interface EveningHistory {
  day: string;
  /** 그날 저녁 질문(앱 물음 sys.* 빼고) 수 */
  asked: number;
  /** 답하거나 건너뛴 수(건너뛰기 = 왔다는 뜻이라 답으로 센다) */
  engaged: number;
}

/** 오늘 앞에서 이어 무시한 저녁 수: 질문이 없던 날(쉬기·주 3회 쉬는 날)은 건너뛰고, 답한 날에서 멈춘다 */
export function ignoredStreak(today: string, hist: EveningHistory[], lookback = 21): number {
  const by = new Map(hist.map((h) => [h.day, h]));
  let n = 0;
  for (let i = 1; i <= lookback; i++) {
    const h = by.get(addDays(today, -i));
    if (!h || h.asked === 0) continue;
    if (h.engaged > 0) break;
    n++;
  }
  return n;
}

export type DailyMode = "on" | "three" | "paused";

export interface EveningPlan {
  /** 오늘 저녁 질문 수(0 = 묻지 않음) */
  count: number;
  /** 알림을 보내나 */
  push: boolean;
  /** 7일 무시 — 질문 대신 「그대로 · 주 3회 · 쉬기」를 한 번 묻는다 */
  askPause: boolean;
  /** 화면 한 줄 설명(왜 줄였는지 — 탓하지 않는 말) */
  why: string | null;
  streak: number;
}

/** 주 3회: 월·수·금 저녁만 */
export const THREE_DAYS = new Set([1, 3, 5]);

/**
 * 저녁 계획(research §4.2): 2일 무시 → 1개, 3일 → 카드만(알림 없음), 7일 → 한 번 묻기. 답하면 그날 바로 원래 횟수(service 가 채움).
 * 놓친 날을 말하지 않는다(「n일 놓침」·「오랜만이에요」 없음 — Silverman & Barasch, Breines & Chen).
 */
export function eveningPlan(today: string, mode: DailyMode, hist: EveningHistory[], base: number): EveningPlan {
  const streak = ignoredStreak(today, hist);
  if (mode === "paused") return { count: 0, push: false, askPause: false, why: null, streak };
  if (mode === "three" && !THREE_DAYS.has(dowOf(today))) return { count: 0, push: false, askPause: false, why: null, streak };
  if (streak >= 7) return { count: 0, push: false, askPause: true, why: null, streak };
  if (streak >= 3) return { count: 1, push: false, askPause: false, why: "알림 없이 카드만 둘게요", streak };
  if (streak >= 2) return { count: 1, push: true, askPause: false, why: null, streak };
  return { count: base, push: true, askPause: false, why: null, streak };
}

/** 다시 시작하는 날(fresh start — Dai, Milkman & Riis 2014): 월요일이거나 달 첫날 */
export const isFreshStart = (day: string): boolean => dowOf(day) === 1 || day.endsWith("-01");

/** 앱 물음 id */
export const SYS_PAUSE = "sys.pause";
export const SYS_RESTART = "sys.restart";
export const PAUSE_CHOICES = ["그대로", "주 3회만", "잠깐 쉬기"];
export const RESTART_CHOICES = ["다시 시작", "주 3회로", "계속 쉬기"];
export const PAUSE_TEXT = "요즘 저녁 질문이 잘 맞지 않나 봐요. 앞으로 어떻게 할까요?";
export const RESTART_TEXT = "새 주(새 달)가 시작됐어요. 매일 질문을 다시 받아 볼까요?";

/** 은행 질문 하나의 diary 틀 → 일기 문장(빈칸 값 + 답) */
export function diaryLine(qid: string, answer: string, vals: Record<string, string>): string {
  // follow-up 답(qid 「…​.f」)은 부모의 follow-up 일기 틀({p} = 부모 답)
  const follow = qid.endsWith(".f");
  const item = byId(follow ? qid.slice(0, -2) : qid);
  const a = squash(answer).replace(/[.。]+$/, "").replace(/\s+—\s+/g, ", ");
  const by = follow ? item?.followUp.ask?.diaryBy : item?.diaryBy;
  let tpl = by?.[a] ?? (follow ? item?.followUp.ask?.diary : item?.diary) ?? "{a}";
  const aSeo = causal(a);
  // 「…해서」 꼴이 필요한데 답이 그 꼴로 안 바뀌면(글 답) 틀 없이 답 그대로
  if (tpl.includes("{aSeo}") && !aSeo) tpl = "{a}";
  // 질문 틀을 옮기지 않는다(Fable 판정 O-29 — 「…싶으면 좋을 한 가지는 …이었다」): 답이 이미 긴 문장이고 틀에 다른 빈칸이 없으면 답 그대로
  // 「{a}」로 옮기는 틀(거리두기 「친구라면 「…」라고」)은 늘 틀을 쓴다
  const onlyA = !/\{(?!a\})[a-zA-Z0-9]+\}/.test(tpl) && !tpl.includes("「{a}」");
  // 짧은 답(「내일 한다」)은 문장이어도 틀이 있어야 뜻이 산다 — 열 글자 이상만 그대로
  const sentence = a.length >= 10 && /(다|요|음|함|어|네|지|죠)$/.test(a);
  let s = onlyA && sentence ? a : squash(fillTemplate(tpl, { ...vals, a, ...(aSeo ? { aSeo } : {}) }).replace(/\{[a-zA-Z0-9]+\}/g, ""));
  if (!/[.!?。…」"]$/.test(s)) s = `${s}.`;
  return tidy(s);
}

/** 「…했다·있었다·뒀다」 → 「…해서·있어서·둬서」(일기 틀 「{aSeo} 잘됐다」). 「다」로 안 끝나면 null */
export function causal(a: string): string | null {
  const m = /^(.*)(.)다$/.exec(a);
  if (!m) return null;
  const c = m[2]!.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171) return null;
  const jong = c % 28;
  if (jong === 20) return `${m[1]}${String.fromCharCode(0xac00 + c - 20)}서`; // ㅆ 받침 떼기(했 → 해, 뒀 → 둬)
  // 받침 없는 현재형(「옮긴다」 같은 꼴)은 바꾸지 않는다
  return null;
}

/** 문장 다듬기: 마침표 앞 빈칸·겹친 마침표(「… .」「..」) */
export const tidy = (s: string): string => s.replace(/\s+([.,!?])/g, "$1").replace(/\.{2,}$/, ".").replace(/([!?])\.$/, "$1");

export const weekdayKo = (day: string): string => ["일", "월", "화", "수", "목", "금", "토"][dowOf(day)]!;

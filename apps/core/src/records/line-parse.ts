// 한 줄 갈라 넣기 규칙 파서(U28): 말·글 한 줄 → 넣을 기록 계획(앱·칸·세트). 모델을 부르지 않는 순수 함수.
// 읽는 것: 날짜 말(오늘·어제·그제), 금액(12,000원·1만2천원·4천원·₩), 거리(km·m)·시간(시간·분·초·mm:ss), 무게×횟수×세트, 몸무게·체지방률, 끼니 낱말.
// 못 읽으면 null — 그때 갈라 넣기 서비스(line.ts)가 light 모델에 묻는다.
//
// 규칙(예):
//  - 「점심 김치찌개 12,000원」 → 가계부 지출 12000 식비(내용 김치찌개) + 식사 점심 김치찌개(가계부 줄에 이음 — line.ts 가 ledgerId 를 채움)
//  - 「5km 32분 뛰었어」 → 운동 러닝 5000m 1920초
//  - 「스쿼트 60kg 5회 3세트」 → 운동 웨이트(스쿼트) 세트 3개
//  - 「커피 4,500원」 → 가계부 지출 4500 식비(커피)
// 끼니 낱말이 있어도 메뉴·금액이 없으면 식사를 만들지 않는다(「저녁에 5km 뛰었어」는 러닝만).
// 금액도 「먹었」도 없을 때 끼니 낱말에 때 조사(에·에는·엔)가 붙었거나 남은 낱말에 먹기 아닌 동사 말꼬리·시각(N시)이 있으면
// 끼니가 아니라 때를 말한 것으로 보고 식사를 만들지 않는다(「아침 7시에 일어났어」·「점심에 친구 만났어」 → null → 모델).

export interface PlanSet {
  exercise: string;
  weightKg: number | null;
  reps: number | null;
}

export interface PlanItem {
  /** 기록 앱 이름(레지스트리) */
  app: string;
  /** 레지스트리 칸(key) → 값 */
  fields: Record<string, unknown>;
  /** 운동(웨이트)의 세트 */
  sets?: PlanSet[];
}

export interface LinePlan {
  source: "rule" | "model";
  items: PlanItem[];
}

/** 날짜 하나 앞뒤로(YYYY-MM-DD, UTC 셈 — 날짜만) */
export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const NUM = String.raw`\d+(?:\.\d+)?`;

/** 끼니 낱말 → 식사 slot 값(registry MEAL_SLOTS) */
const SLOT_WORDS: [RegExp, string][] = [
  [/아침/, "breakfast"],
  [/브런치|점심/, "lunch"],
  [/저녁/, "dinner"],
  [/간식|야식/, "snack"],
];
const SLOT_RE = /(아침|브런치|점심|저녁|간식|야식)(으로|에는|에|은|는|엔|밥)?/;
/** 끼니 낱말에 붙은 때 조사(「점심에 친구 만났어」 — 끼니가 아니라 때를 말함) */
const TIME_PARTICLE = /^(에|에는|엔)$/;
/** 먹기 아닌 동사 말꼬리(일어났어·만났어·갔다·했음) — 낱말 끝 */
const OTHER_VERB = /(았|었|였|했|났|갔|왔|봤|웠|셨|겠)(어|다|음|네|지|고|어요|습니다)?$/;
/** 시각(7시·10시 반) */
const CLOCK = /\d+\s*시(?!간)/;

/** 범주 낱말(registry EXPENSE_CATEGORIES 의 이름으로) — 앞에 있는 것이 먼저 */
const CATEGORY_WORDS: [RegExp, string][] = [
  [/커피|카페|라떼|아메리카노|식당|밥|치킨|피자|빵|떡볶이|술|맥주|소주|배달|도시락|편의점|찌개|국밥|라면|햄버거|김밥|디저트|케이크|마라탕|초밥|고기/, "식비"],
  [/택시|버스|지하철|기차|ktx|srt|주유|기름|톨게이트|주차|교통/i, "교통"],
  [/월세|관리비|통신비|휴대폰|핸드폰|인터넷|전기요금|가스요금|수도요금/, "주거·통신"],
  [/영화|공연|전시|넷플릭스|유튜브|게임|노래방|여행|책|도서/, "문화·여가"],
  [/병원|약국|약값|치과|한의원|헬스장|pt|필라테스|요가/i, "건강"],
  [/마트|다이소|생필품|세제|휴지|옷|미용실|이발/, "생활"],
];

const INCOME_RE = /월급|급여|용돈\s*받|받았|입금|수입/;

/** 쓰고 남은 낱말 중 버릴 것(동사·말꼬리·날짜 말) */
const STOP = /^(먹었어|먹었다|먹었음|먹음|먹고|먹었네|먹었어요|샀어|샀다|샀음|삼|씀|썼어|썼다|썼음|했어|했다|했음|함|했어요|결제|결제함|결제했어|지출|오늘|어제|그제|그저께|요|ㅎㅎ|ㅋㅋ|그리고|및|에서|으로|원|해서|하고)$/;

/** 결제 수단 낱말(가계부 method 로 읽고 메뉴·내용에서는 뺀다) */
const METHOD_WORD = /^(신용카드|카드|현금|계좌|통장)(로|으로|결제)?$/;

/** 운동 종류 낱말 → (kind, 제목) */
const ACTIVITIES: [RegExp, "run" | "other", string][] = [
  [/뛰었|뛰고|뛰기|뜀|달렸|달리기|달림|러닝|런닝|조깅/, "run", "러닝"],
  [/걸었|걷기|걸음|산책/, "other", "걷기"],
  [/자전거|라이딩/, "other", "자전거"],
  [/수영/, "other", "수영"],
  [/등산/, "other", "등산"],
  [/요가/, "other", "요가"],
  [/필라테스/, "other", "필라테스"],
];

interface Cursor {
  /** 아직 안 쓴 글(쓴 조각은 빈칸으로 바꿈) */
  rest: string;
}

/** 처음 맞는 곳을 지우고 그 match 를 돌려준다 */
function take(c: Cursor, re: RegExp): RegExpExecArray | null {
  const m = re.exec(c.rest);
  if (!m) return null;
  c.rest = `${c.rest.slice(0, m.index)} ${c.rest.slice(m.index + m[0].length)}`;
  return m;
}

function num(s: string | undefined): number {
  return s === undefined ? NaN : Number(s.replace(/,/g, ""));
}

/** 금액(원). 없으면 null */
function takeAmount(c: Cursor): number | null {
  let m = take(c, new RegExp(String.raw`(${NUM})\s*만\s*(?:(\d+)\s*천\s*)?원`));
  if (m) return Math.round(num(m[1]) * 10_000 + (m[2] ? num(m[2]) * 1_000 : 0));
  m = take(c, /(\d+)\s*천\s*원/);
  if (m) return num(m[1]) * 1_000;
  m = take(c, /₩\s*(\d{1,3}(?:,\d{3})+|\d+)/);
  if (m) return num(m[1]);
  m = take(c, /(\d{1,3}(?:,\d{3})+|\d+)\s*원/);
  if (m) return num(m[1]);
  return null;
}

/** 무게×횟수×세트(웨이트). 「kg」이나 「세트」 중 하나는 있어야 한다(「회의 3번」 같은 것을 운동으로 읽지 않게) */
function takeSets(c: Cursor): PlanSet[] {
  const out: PlanSet[] = [];
  const EX = String.raw`([가-힣A-Za-z][가-힣A-Za-z ]{0,30}?)`;
  const KG = String.raw`(?:kg|킬로|키로)`;
  // 꼴 1: 스쿼트 60kg 5회 3세트 · 푸시업 20회 3세트 · 스쿼트 60kg 5회
  const a = new RegExp(String.raw`${EX}\s*(?:(${NUM})\s*${KG}\s*[x×*]?\s*)?(\d+)\s*(?:회|개|번|reps?)\s*(?:[x×*]?\s*(\d+)\s*세트)?`, "i");
  // 꼴 2: 스쿼트 60kg x 5 x 3 · 스쿼트 60 x 5 x 3
  const b = new RegExp(String.raw`${EX}\s*(${NUM})\s*(?:${KG})?\s*[x×*]\s*(\d+)\s*[x×*]\s*(\d+)`, "i");
  for (let guard = 0; guard < 20; guard++) {
    const before = c.rest;
    let m = b.exec(c.rest);
    let w: number | null;
    let reps: number;
    let n: number;
    if (m) {
      w = num(m[2]);
      reps = num(m[3]);
      n = num(m[4]);
    } else {
      m = a.exec(c.rest);
      if (!m || (m[2] === undefined && m[4] === undefined)) break;
      w = m[2] === undefined ? null : num(m[2]);
      reps = num(m[3]);
      n = m[4] === undefined ? 1 : num(m[4]);
    }
    const exercise = m[1]!
      .split(/\s+/)
      .filter((t) => t && !STOP.test(t) && !/^(헬스|운동|웨이트)$/.test(t))
      .join(" ")
      .trim();
    c.rest = `${before.slice(0, m.index)} ${before.slice(m.index + m[0].length)}`;
    if (!exercise || !(n >= 1 && n <= 50) || !Number.isInteger(reps)) continue;
    for (let i = 0; i < n; i++) out.push({ exercise, weightKg: w, reps });
  }
  return out;
}

/** 거리(m). 없으면 null */
function takeDistance(c: Cursor): number | null {
  let m = take(c, new RegExp(String.raw`(${NUM})\s*(?:km|킬로미터|킬로|키로|k)(?![a-z가-힣])`, "i"));
  if (m) return Math.round(num(m[1]) * 1000);
  m = take(c, /(\d+)\s*(?:m|미터)(?![a-z])/i);
  if (m) return num(m[1]);
  return null;
}

/** 시간(초). 없으면 null */
function takeDuration(c: Cursor): number | null {
  let m = take(c, /(\d+)\s*시간\s*(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?/);
  if (m) return num(m[1]) * 3600 + (m[2] ? num(m[2]) * 60 : 0) + (m[3] ? num(m[3]) : 0);
  m = take(c, /(\d+)\s*분\s*(?:(\d+)\s*초)?/);
  if (m) return num(m[1]) * 60 + (m[2] ? num(m[2]) : 0);
  m = take(c, /(?<![\d:])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?![\d:])/);
  if (m) return (m[1] ? num(m[1]) * 3600 : 0) + num(m[2]) * 60 + num(m[3]);
  m = take(c, /(\d+)\s*초/);
  if (m) return num(m[1]);
  return null;
}

/** 남은 낱말(동사·말꼬리 빼고, 목적격 조사 뗌) */
function leftover(rest: string): string {
  return rest
    .split(/[\s,.!?~·]+/)
    .map((t) => t.replace(/(을|를)$/, ""))
    .filter((t) => t && !STOP.test(t) && !METHOD_WORD.test(t) && !/^\d+$/.test(t))
    .join(" ")
    .trim();
}

/**
 * 한 줄 → 계획. today 는 한국 날짜(YYYY-MM-DD). 읽은 것이 하나도 없으면 null.
 */
export function parseLineByRules(text: string, today: string): LinePlan | null {
  const c: Cursor = { rest: ` ${text.replace(/\s+/g, " ").trim()} ` };
  let date = today;
  const d = take(c, /(그저께|그제|어제|오늘)/);
  if (d) date = shiftDate(today, d[1] === "어제" ? -1 : d[1] === "오늘" ? 0 : -2);

  const items: PlanItem[] = [];

  // 몸(체중·체지방률)
  const body: Record<string, unknown> = {};
  const bw = take(c, new RegExp(String.raw`(?:몸무게|체중)\s*(?:은|는|이)?\s*(${NUM})\s*(?:kg|킬로|키로)?`, "i"));
  if (bw) body.weightKg = num(bw[1]);
  const bf = take(c, new RegExp(String.raw`체지방(?:률|율)?\s*(?:은|는|이)?\s*(${NUM})\s*%`));
  if (bf) body.fatPct = num(bf[1]);
  if (Object.keys(body).length) items.push({ app: "workout", fields: { date, kind: "body", ...body } });

  // 웨이트 세트
  const sets = takeSets(c);
  if (sets.length) {
    const names = [...new Set(sets.map((s) => s.exercise))];
    items.push({ app: "workout", fields: { date, kind: "weight", title: names.join("·") }, sets });
  }

  // 금액은 거리·시간보다 먼저(「12,000원」의 숫자를 거리로 읽지 않게)
  const amount = takeAmount(c);

  // 러닝·운동 한 번
  const act = ACTIVITIES.find(([re]) => re.test(c.rest));
  const dist = takeDistance(c);
  const dur = act || dist !== null ? takeDuration(c) : null;
  if (act || dist !== null) {
    const [re, kind, title] = act ?? [null, "run" as const, "러닝"];
    if (re) take(c, new RegExp(`[가-힣]*(?:${re.source})[가-힣]*`));
    if (dist !== null || dur !== null || act) {
      items.push({
        app: "workout",
        fields: { date, kind, ...(kind === "other" ? { title } : {}), ...(dist !== null ? { distanceM: dist } : {}), ...(dur !== null ? { durationS: dur } : {}) },
      });
    }
  }

  // 끼니
  const slotM = take(c, SLOT_RE);
  const slot = slotM ? SLOT_WORDS.find(([re]) => re.test(slotM[1]!))![1] : null;
  const ate = /먹었|먹음|먹고/.test(c.rest);
  const words = leftover(c.rest);
  // 금액도 「먹었」도 없으면 끼니 낱말이 때를 말하는지 본다(때 조사·먹기 아닌 동사·시각 → 식사 아님)
  const timeOnly =
    amount === null &&
    !ate &&
    ((slotM?.[2] !== undefined && TIME_PARTICLE.test(slotM[2])) || CLOCK.test(words) || words.split(" ").some((t) => OTHER_VERB.test(t)));

  if ((slot || ate) && (words || amount !== null) && !timeOnly) {
    items.push({ app: "meal", fields: { date, ...(slot ? { slot } : {}), ...(words ? { food: words } : {}) } });
  }

  if (amount !== null && amount > 0) {
    const income = INCOME_RE.test(text);
    const hasMeal = items.some((i) => i.app === "meal");
    const category = income
      ? /월급|급여/.test(text)
        ? "월급"
        : "기타 수입"
      : hasMeal
        ? "식비"
        : CATEGORY_WORDS.find(([re]) => re.test(text))?.[1];
    const method = /신용카드|카드/.test(text) ? "신용카드" : /현금/.test(text) ? "현금" : /계좌|통장/.test(text) ? "은행 통장" : undefined;
    const memo = words || (slotM ? slotM[1]! : "");
    items.unshift({
      app: "ledger",
      fields: {
        date,
        kind: income ? "income" : "expense",
        amount,
        ...(category ? { category } : {}),
        ...(method ? { method } : {}),
        ...(memo ? { memo } : {}),
      },
    });
  }

  return items.length ? { source: "rule", items } : null;
}

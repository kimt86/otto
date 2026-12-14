// 일정 확인 힌트(scene "schedule", 2026-10-24 계획 R-D1·지시문 S): 확정 자막에 날짜·시각 말(「월요일 3시」, 「다음 주 목요일」, 「11월 6일」,
// 「내일 오후」)이 나오면 모델 없이 규칙으로 잡고, core 가 이미 들고 있는 가까운 일정(HudService 가 5분마다 받아 둔 것)에서
// 그날·그 시각을 찾아 안경에 한 줄로 띄운다. 예 `일정 월 10/26 15:00 · 비어 있음`, `일정 목 10/29 · 연차 · 14:00 치과`.
//   - 날짜 풀이는 말한 때(자막 시각, 한국 시각) 기준. 지난 날짜·애매한 말(「언제 한번」, 「다음 주」만, 오늘이 그 요일인데 요일만)·
//     SCHEDULE_DAYS(60일, 11-04 전엔 7일) 밖은 띄우지 않는다. 시각은 「3시」처럼 오전/오후가 없으면 1~6시는 오후, 9~11시는 오전, 7·8시는 모름(그날 일정 요약으로).
//   - 기다림 없음: 풀이·요약은 글과 메모리 캐시만 본다(네트워크·모델 안 부름). 캐시가 없거나 오래됐으면 띄우지 않는다(「비어 있음」을 잘못 말하지 않게).
// 글만 보는 순수 함수 — 기록·안경 보내기는 suggestions.ts(SuggestionJudge)가 한다.
// i18n-ignore-file — 남은 한글은 한국어 날짜·때 말 풀이(낱말·정규식)뿐. 안경에 나가는 글은 t("coreG2.sched…")(O-51 ②-2b).
import { localHm, wallClock, zonedMs } from "@otto/shared/tz";
import { addDays, calEvents, kstDate, type CalItem } from "../calendar-pick.ts";
import { language, t } from "../i18n.ts";

/** 장면: 일정 확인 */
export const SCHEDULE_SCENE = "schedule";
/** 규칙이 바뀌면 올린다(기록의 rule 이 s1: 처럼) */
export const SCHEDULE_RULES_VERSION = 2;
/** 오늘부터 이만큼 뒤 날까지만 띄운다(그 밖은 일정 캐시에 없다) */
// 11-04 7 → 60(힌트 쓸모 조사 후보 5 — 「11월 14일 결혼식」처럼 먼 날짜를 far 로 버렸다, 14일 동안 9번). 일정은 hud.ts 가 이만큼 받아 둔다
export const SCHEDULE_DAYS = 60;
/** 같은 날짜를 이 안에 다시 띄우지 않는다(기기마다) */
export const SCHEDULE_DUP_MS = 2 * 60_000;
/** 일정 캐시가 이보다 오래됐으면 띄우지 않는다(5분마다 받으니 세 번 넘게 실패한 것) */
export const SCHEDULE_STALE_MS = 20 * 60_000;
/** 이 버전부터의 플러그인만 일정 확인 장면을 그릴 줄 안다(0.1.24 까지는 날짜를 두 번 쓰고 「누르면 담기」를 붙인다) */
export const SCHEDULE_MIN_PLUGIN = "0.1.25";
/** 시각을 말하면 그 시각부터 이만큼을 본다(겹침) */
const SLOT_MS = 60 * 60_000;
/** 요약에 넣는 일정 수(넘으면 「외 N」), 일정 제목 글자 수 */
const LIST_MAX = 2;
const TITLE_MAX = 10;

const DAY_MS = 86_400_000;
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
/** 안경 글의 요일·때 이름(주인 언어) — 위 WEEKDAY·PARTS 는 한국어 말 풀이용 */
const WEEKDAY_KEY = ["wdSun", "wdMon", "wdTue", "wdWed", "wdThu", "wdFri", "wdSat"] as const;
const PART_KEY = { 새벽: "partDawn", 아침: "partMorning", 오전: "partAm", 점심: "partLunch", 낮: "partDay", 오후: "partPm", 저녁: "partEvening", 밤: "partNight" } as const;

/** 하루 중 때 — [시작 시, 끝 시) */
const PARTS = {
  새벽: [0, 6],
  아침: [6, 10],
  오전: [6, 12],
  점심: [11, 14],
  낮: [11, 17],
  오후: [12, 18],
  저녁: [17, 21],
  밤: [20, 24],
} as const;
export type DayPart = keyof typeof PARTS;

export type WhenSkip = "past" | "far" | "vague";

export type WhenHit =
  | { ok: true; date: string; time: string | null; part: DayPart | null; at: number; rule: string }
  | { ok: false; reason: WhenSkip; date: string | null; at: number; rule: string };

const SENTENCE_RE = /[^.!?。！？…\n]+[.!?。！？…]*/g;

/** 오늘·내일·모레… (오늘날·그제서야 같은 것은 뺀다) */
const DAY_WORD_RE = /(?<![가-힣])(오늘(?!날)|내일\s*모레|내일|모레|글피|어저께|어제|그끄저께|엊그저께|엊그제|그저께|그제(?!서|야))/g;
const DAY_WORD: Record<string, number> = { 오늘: 0, 내일: 1, 내일모레: 2, 모레: 2, 글피: 3, 어제: -1, 어저께: -1, 그저께: -2, 그제: -2, 엊그제: -2, 엊그저께: -2, 그끄저께: -3 };
/** (다음 주) 목요일 — 앞말은 긴 것부터 */
const WEEKDAY_RE =
  /(?<![가-힣])(?:(다다음\s*주|다음\s*주|담주|이번\s*주|금주|지난\s*주|저번\s*주|매주|다음|지난|저번|이번|오는)\s*)?([월화수목금토일])(?:요일|욜)/g;
/** 넓은 때(「11월 중에」, 「11월쯤」, 「11월에」 — 날 없이 달만): 그 안의 어느 날인지 모른다 — 애매 */
const BROAD_RE = /(?<!\d)\d{1,2}\s*월(?!\s*\d)/;
/** 시각 고르기(「3시 아니면 4시」, 「2시나 3시」, 「3시 또는 4시」) — 어느 시각인지 모른다: 시각 없이 그날 요약 */
const TIME_ALT_GAP_RE = /^\s*(?:이나|나|아니면|아님|또는|혹은|이든|든|이던|던|\/|,)\s*$/;
/** 시각 바로잡기(「9시… 아니 10시」, 「3시 말고 4시」) — 뒤 시각으로(날짜 바로잡기와 같은 원칙). 「아니면」은 고르기라 여기 안 든다 */
const TIME_FIX_GAP_RE = /^[\s,]*(?:은|는|이|가|에)?[\s,]*(?:아니|아니고|아니다|아니지|아니야|아니아니|말고)[\s,]*$/;
/** 「그 다음 주」: 어느 주의 다음 주인지 앞 말에 달렸다 — 애매 */
const THAT_NEXT_RE = /그\s*다음\s*(?:주|달)/;
/** 11월 6일 */
const ABS_RE = /(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일(?!\s*(?:동안|간|째))/g;
/** 26일에·26일날 (「3일에 한 번」「3일에 걸쳐」는 뺀다) */
const DAY_ONLY_RE = /(?<![\d월]\s*)(?<![\d])(\d{1,2})\s*일(?:날|에)(?!\s*(?:한\s*번|걸쳐|동안|정도|씩))/g;
/** 버릇·되풀이(「월요일마다」, 「매주 목요일」) — 그날 하나를 가리키지 않는다 */
const HABIT_RE = /마다|매주|매일|매달|격주/;
/** 지난 일(요일·날짜만 말할 때 다가오는 날로 잘못 풀지 않게) — 대략 */
const PAST_RE = /(?:었|았|였|했|갔|왔|봤|됐|샀|탔|냈|났|줬|썼|웠|렸|겼|쳤|켰|졌|셨)(?:어|다|는데|고|지|잖|네|더|던|을\s*때)/;
/** 정한 앞일을 지난 말투로 전함(「월요일에 보기로 했어」, 「온다고 했어」) — 지난 일로 보지 않는다 */
const PLAN_RE = /기로\s*(?:했|됐|정했|하셨)|(?:자고|다고|라고)\s*(?:했|하셨)/;

/**
 * 약속·계획 말(2026-10-28 힌트 쓸모 계획 「일정 확인 고치기」): 날짜 말이 있어도 앞으로 날짜·시간을 정하거나 묻는 말일 때만 띄운다.
 * 운영 기록(10-25~10-27)에서 지난 일 「일요일에 … 잠을 잤는」, 약속 아닌 미래 「내일 오를 거 같은 종목」에 걸렸다.
 */
const ASK_RE =
  /\?|만나|보자|볼까|볼래|봬요|뵐|뵙|할까|하자|할래|하실|할게|갈게|올게|볼게|어때|어떠|어떻|돼요|되나|될까|되세요|괜찮|가능|시간\s*(?:되|있|괜|비)|약속|예약|잡(?:자|을|아|고|았|으)|갈까|가자|갈래|가요|가실|올래|오세요|오실|올\s*수|와요|회의|미팅|일정|비어|비었|뭐\s*해|뭐해|언제|몇\s*시/;
/** 지난 일(과거 시제) — 날짜 말 뒤 문장에 「~었/았/였/했/갔/왔/잤/봤/됐/났/샀」 + 끝말 */
const PAST_ANY_RE = /(?:었|았|였|했|갔|왔|잤|봤|됐|났|샀|줬|먹었|탔)(?:어|다|는|던|고|지|네|요|습|음|더|잖)/;
/** 앞으로 날짜·시간을 정하거나 묻는 말인가 */
export const planLike = (sentence: string) => {
  // 「보기로 했어」처럼 정한 앞일을 지난 말투로 전하는 것은 계획으로 본다
  if (PLAN_RE.test(sentence)) return true;
  return ASK_RE.test(sentence) && !PAST_ANY_RE.test(sentence.replace(/\?.*$/, ""));
};

const NATIVE: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
/** (오후) 3시 (30분|반) · 세 시 반 — 「3시간」「한시도」 같은 것은 뺀다 */
const HOUR_RE =
  /(?:(오전|오후|아침|저녁|밤|새벽|낮|점심)\s*)?(?:(\d{1,2})|(?<![가-힣])(열한|열두|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열))\s*시(?![간작장청험계키켜각대즌기민설스절안원선금합티트도리외공급점사식골댁집])(?:\s*(\d{1,2})\s*분|\s*(반))?/g;
const CLOCK_RE = /(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/g;
/** 때만(「내일 오후」) */
const PART_RE = /(?<![가-힣])(새벽|아침|오전|점심|오후|저녁|밤)/g;
/**
 * 날짜 말 바로 뒤의 부정(「내일은 안 돼」, 「월요일 말고」, 「내일 아니고」) — 그 날짜는 뺀다. 날짜에 붙은 시각(「모레 3시 말고」)은 건너뛰고 본다.
 * 「아니면」(고르기)은 부정이 아니다 — 「수요일 아니면 목요일」은 날짜가 둘이라 애매.
 */
const NEGATED_RE =
  /^\s*(?:(?:오전|오후|아침|저녁|밤|새벽|낮|점심)\s*)?(?:\d{1,2}\s*시(?:\s*\d{1,2}\s*분|\s*반)?\s*)?(?:은|는|이|가|도|에|에는|엔|은요|는요)?\s*(?:말고|아니고|아니라|빼고|안\s*되고|안\s*돼|안\s*되는데|안\s*된다|안\s*될|못\s*하고|못\s*해)/;
/** 바로 뒤가 시각 말(부정 뒤 「4시」 — 시각 바로잡기인지 보려고) */
const TIME_NEXT_RE = /^[\s,]*(?:(?:오전|오후|아침|저녁|밤|새벽|낮|점심)\s*)?(?:\d{1,2}|열한|열두|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열)\s*시(?!간)/;
/** 날짜 말 바로 앞에 붙은 시각으로 볼 틈(「3시 반에 내일」): 토씨·쉼표·때 말만 */
const ADJ_GAP_RE = /^[\s,]*(?:에|에는|엔|은|는|쯤|쯤에|경|경에)?[\s,]*$/;

const pad2 = (n: number) => String(n).padStart(2, "0");
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS);
/** 0 = 일요일 */
const weekdayOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const validDate = (y: number, m: number, d: number): string | null => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const s = `${y}-${pad2(m)}-${pad2(d)}`;
  const t = new Date(`${s}T00:00:00Z`);
  return t.getUTCMonth() + 1 === m && t.getUTCDate() === d ? s : null;
};

/** 시·분 + 때 → HH:MM. 오전/오후가 없으면 1~6시 오후, 9~12시 그대로, 7·8시는 모름(null) */
function clock(h: number, min: number, part: string | undefined): string | null {
  if (h > 24 || min > 59) return null;
  let hh = h;
  if (part === "오후" || part === "저녁" || part === "밤") {
    if (h === 12 && part === "밤") return null;
    if (h < 12) hh = h + 12;
  } else if (part === "낮" || part === "점심") {
    if (h <= 6) hh = h + 12;
  } else if (part === "오전" || part === "아침" || part === "새벽") {
    if (h === 12) return null;
  } else if (h >= 1 && h <= 6) hh = h + 12;
  else if (h === 7 || h === 8) return null;
  if (hh >= 24) return null;
  return `${pad2(hh)}:${pad2(min)}`;
}

/** 문장 안의 시각들(자리와 함께). time null = 시각 말은 있는데 오전/오후를 모름(7·8시 등) */
function timesIn(s: string): { start: number; end: number; time: string | null }[] {
  const out: { start: number; end: number; time: string | null }[] = [];
  for (const c of s.matchAll(CLOCK_RE)) out.push({ start: c.index!, end: c.index! + c[0].length, time: `${pad2(Number(c[1]))}:${c[2]}` });
  for (const c of s.matchAll(/정오/g)) out.push({ start: c.index!, end: c.index! + c[0].length, time: "12:00" });
  for (const m of s.matchAll(HOUR_RE)) {
    if (out.some((o) => m.index! < o.end && m.index! + m[0].length > o.start)) continue;
    const h = m[2] ? Number(m[2]) : NATIVE[m[3]!]!;
    const min = m[5] ? 30 : m[4] ? Number(m[4]) : 0;
    out.push({ start: m.index!, end: m.index! + m[0].length, time: clock(h, min, m[1]) });
  }
  return out.sort((a, b) => a.start - b.start);
}

type Cand = { date: string | null; at: number; end: number; rule: string; past?: boolean; vague?: boolean; weekday?: number; label?: boolean; negated?: boolean };

/** 한 문장에서 날짜 후보들(말한 날 today 기준) — 같은 종류의 말도 모두 */
function candidates(s: string, today: string): Cand[] {
  const out: Cand[] = [];
  const [y, mo, d] = today.split("-").map(Number) as [number, number, number];
  const habit = HABIT_RE.test(s);
  const pastTense = PAST_RE.test(s) && !PLAN_RE.test(s);

  const abs = [...s.matchAll(ABS_RE)];
  for (const a of abs) {
    const m = Number(a[1]);
    const dd = Number(a[2]);
    let date = validDate(y, m, dd);
    // 지난 날짜: 반년 안이면 지난 말(안 띄움), 더 지났으면 내년(「1월 5일」을 12월에 말할 때)
    if (date && date < today && dayDiff(today, date) > 180) date = validDate(y + 1, m, dd) ?? date;
    out.push({ date, at: a.index!, end: a.index! + a[0].length, rule: "abs", ...(date ? {} : { vague: true }) });
  }

  for (const dw of s.matchAll(DAY_WORD_RE)) {
    const n = DAY_WORD[dw[1]!.replace(/\s+/g, "")]!;
    out.push({ date: addDays(today, n), at: dw.index!, end: dw.index! + dw[0].length, rule: "day" });
  }

  const broad = BROAD_RE.exec(s);
  if (broad) out.push({ date: null, at: broad.index, end: broad.index + broad[0].length, rule: "broad", vague: true });

  const thatNext = THAT_NEXT_RE.exec(s);
  if (thatNext) out.push({ date: null, at: thatNext.index, end: thatNext.index + thatNext[0].length, rule: "weekday", vague: true });

  for (const wd of s.matchAll(WEEKDAY_RE)) {
    const at = wd.index!;
    const end = at + wd[0].length;
    if (thatNext && at >= thatNext.index && at < thatNext.index + thatNext[0].length + 2) continue; // 「그 다음 주 화요일」은 위에서 애매로
    const pre = (wd[1] ?? "").replace(/\s+/g, "");
    const want = WEEKDAY.indexOf(wd[2]!);
    // 월요일 시작 주: 이번 주 월요일 = 오늘 - (요일+6)%7
    const mon = addDays(today, -((weekdayOf(today) + 6) % 7));
    const inWeek = (k: number) => addDays(mon, 7 * k + ((want + 6) % 7));
    const c: Cand = { date: null, at, end, rule: "weekday", weekday: want };
    // 「11월 6일 금요일」: 날짜 바로 뒤 요일은 그 날짜가 맞는지만 본다(날짜를 따로 정하지 않음)
    const before = abs.find((a) => /^[\s,]*$/.test(s.slice(a.index! + a[0].length, at)));
    if (pre === "매주" || habit) c.vague = true;
    else if (before && !pre) c.label = true;
    else if (pre === "다음주" || pre === "담주") c.date = inWeek(1);
    else if (pre === "다다음주") c.date = inWeek(2);
    else if (pre === "이번주" || pre === "금주") c.date = inWeek(0);
    else if (pre === "지난주" || pre === "저번주" || pre === "지난" || pre === "저번") c.past = true;
    else if (pre === "다음") c.vague = true; // 「다음 월요일」: 오는 월요일인지 다음 주 월요일인지 갈린다
    else {
      // 요일만(이번·오는 포함): 다가오는 그 요일. 오늘이 그 요일이면 오늘인지 다음 주인지 모름, 지난 말투면 지난 그 요일일 수 있다
      const ahead = (want - weekdayOf(today) + 7) % 7;
      if (ahead === 0) c.vague = true;
      else if (pastTense && pre !== "이번" && pre !== "오는") c.past = true;
      else c.date = addDays(today, ahead);
    }
    out.push(c);
  }

  for (const only of s.matchAll(DAY_ONLY_RE)) {
    if (abs.some((a) => only.index! >= a.index! && only.index! < a.index! + a[0].length)) continue;
    const dd = Number(only[1]);
    let date = dd >= d ? validDate(y, mo, dd) : mo === 12 ? validDate(y + 1, 1, dd) : validDate(y, mo + 1, dd);
    if (pastTense && dd < d) date = null;
    out.push({ date, at: only.index!, end: only.index! + only[0].length, rule: "dayonly", ...(date ? {} : pastTense ? { past: true } : { vague: true }) });
  }
  out.sort((a, b) => a.at - b.at);
  // 「A 말고/아니고/안 돼, B」: A 는 뺀다(말한 사람이 지운 날). 남은 날이 하나일 때만 띄운다(sentenceWhen)
  // 단 부정 뒤에 바로 시각이 오면(「내일 3시 말고 4시」) 날짜가 아니라 시각을 바로잡는 말 — 날짜는 그대로(시각은 sentenceWhen 에서)
  for (const c of out) {
    if (c.label) continue;
    const neg = NEGATED_RE.exec(s.slice(c.end));
    if (neg && !TIME_NEXT_RE.test(s.slice(c.end + neg[0].length))) c.negated = true;
  }
  return out;
}

/** 한 문장 → 풀이(날짜 말이 없으면 null). said: 말한 때(ms) */
function sentenceWhen(s: string, said: number): Omit<Extract<WhenHit, { ok: true }>, "at"> | Omit<Extract<WhenHit, { ok: false }>, "at"> | null {
  const today = kstDate(said);
  const all = candidates(s, today);
  if (!all.length) return null;
  const rule = [...new Set(all.map((c) => c.rule))].join("+") + (all.some((c) => c.negated) ? "+not" : "");
  const cands = all.filter((c) => !c.negated);
  // 다 지웠으면(「내일은 안 돼」만) 띄울 날이 없다
  if (!cands.length) return { ok: false, reason: "vague", date: null, rule };
  if (cands.some((c) => c.past)) return { ok: false, reason: "past", date: null, rule };
  if (cands.some((c) => c.vague)) return { ok: false, reason: "vague", date: null, rule };
  const dated = cands.filter((c) => c.date);
  const dates = new Set(dated.map((c) => c.date));
  // 남은 날이 둘 이상(「수요일이나 목요일」, 「수요일 아니면 목요일」)이면 애매 — 어느 날을 보여야 할지 모른다
  if (dates.size !== 1) return { ok: false, reason: "vague", date: null, rule };
  const date = dated[0]!.date!;
  if (cands.some((c) => c.weekday !== undefined && weekdayOf(date) !== c.weekday)) return { ok: false, reason: "vague", date, rule };
  const ahead = dayDiff(date, today);
  if (ahead < 0) return { ok: false, reason: "past", date, rule };
  if (ahead > SCHEDULE_DAYS) return { ok: false, reason: "far", date, rule };
  // 시각·때는 그 날짜 말에 붙은 것만: 날짜 말 뒤(다음 날짜 말 전까지)에 오거나, 바로 앞에 토씨만 두고 붙은 것(「3시 반에 내일」).
  // 떨어진 시각(「6시에 퇴근하고 내일 보자」)은 붙이지 않는다 — 그날 요약으로
  const from = Math.min(...cands.map((c) => c.at));
  const to = Math.max(...cands.map((c) => c.end));
  const next = Math.min(s.length, ...all.filter((c) => c.at >= to).map((c) => c.at));
  const prev = Math.max(0, ...all.filter((c) => c.end <= from).map((c) => c.end));
  const near = (x: { start: number; end: number }) => (x.start >= to && x.start < next) || (x.end <= from && x.start >= prev && ADJ_GAP_RE.test(s.slice(x.end, from)));
  const ts = timesIn(s);
  let t = ts.find(near);
  // 시각을 바로잡으면(「9시… 아니 10시」) 뒤 시각으로 — 바로잡은 뒤 시각도 그 날짜 말에 붙어 있어야(다음 날짜 말 전)
  for (let fix = t && ts.find((o) => o.start >= t!.end && near(o) && TIME_FIX_GAP_RE.test(s.slice(t!.end, o.start))); fix; ) {
    t = fix;
    fix = ts.find((o) => o.start >= t!.end && near(o) && TIME_FIX_GAP_RE.test(s.slice(t!.end, o.start)));
  }
  // 시각끼리 고르는 말(「3시 아니면 4시」)이면 시각을 모른다 — 그날 요약(아래 +hour? 로 남김)
  const alt = t && ts.find((o) => o.start >= t!.end && TIME_ALT_GAP_RE.test(s.slice(t!.end, o.start)));
  if (t && alt) t = { ...t, time: null };
  const pm = t ? null : [...s.matchAll(PART_RE)].map((m) => ({ start: m.index!, end: m.index! + m[0].length, part: m[1] as DayPart })).find(near);
  const time = t?.time ?? null;
  const part = pm ? pm.part : null;
  const saidMin = Math.floor((wallClock(said).getTime() % DAY_MS) / 60_000);
  if (ahead === 0) {
    // 오늘: 시각·때가 있어야 띄운다(「오늘」만은 너무 흔하다 — 오늘 일정은 상태 줄에 이미 보인다). 지난 시각·때는 안 띄움
    if (time) {
      const [hh, mm] = time.split(":").map(Number) as [number, number];
      if (hh * 60 + mm + 60 <= saidMin) return { ok: false, reason: "past", date, rule };
    } else if (part) {
      if (PARTS[part][1] * 60 <= saidMin) return { ok: false, reason: "past", date, rule };
    } else return { ok: false, reason: "vague", date, rule };
  }
  return { ok: true, date, time, part, rule: `${rule}${time ? "+time" : t ? "+hour?" : part ? "+part" : ""}` };
}

/**
 * 받아쓴 한 덩어리에서 날짜·시각 말 찾기. 띄울 만한 첫 문장(ok)을, 없으면 처음 걸렸지만 뺀 문장(이유와 함께)을 준다.
 * 날짜 말이 하나도 없으면 null. said: 말한 때(자막 시각, ms)
 */
export function findWhen(text: string, said: number): WhenHit | null {
  // 말줄임(…, ...)은 문장을 끊지 않는다 — 「어저께는… 할머니 내일」처럼 말이 이어지는 데가 많다(같은 길이의 띄어쓰기로 바꿔 자리는 그대로)
  const s = text.normalize("NFKC").replace(/\.{2,}/g, (m) => " ".repeat(m.length));
  let skipped: WhenHit | null = null;
  for (const m of s.matchAll(SENTENCE_RE)) {
    const w = sentenceWhen(m[0], said);
    if (!w) continue;
    const at = m.index! + (m[0].length - m[0].trimStart().length);
    if (w.ok) return { ...w, at };
    skipped ??= { ...w, at };
  }
  return skipped;
}

const hhmm = (ms: number) => localHm(ms);
const clip = (x: string) => (x.length > TITLE_MAX ? `${x.slice(0, TITLE_MAX - 1).trimEnd()}…` : x);
/** 앞 둘 + 「외 N」 */
const list = (xs: string[]) => xs.slice(0, LIST_MAX).join(" · ") + (xs.length > LIST_MAX ? t("coreG2.schedMore", { count: xs.length - LIST_MAX }) : "");

/** 2026-10-26 → "월 10/26" */
export function dayLabel(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return t("coreG2.schedDay", { weekday: t(`coreG2.${WEEKDAY_KEY[weekdayOf(date)]!}`), m: m!, d: d! });
}

/** 은/는 — 끝 글자 받침(숫자는 읽는 소리: 2·4·5·9 는 받침 없음) */
export function topicMark(word: string): "은" | "는" {
  const c = word.trim().at(-1) ?? "";
  if (/[0-9]/.test(c)) return "2459".includes(c) ? "는" : "은";
  const code = c.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return "은";
  return code % 28 === 0 ? "는" : "은";
}

/**
 * 그날·그 시각의 일정 한 문장(11-03~ 안경 모모 아이콘 뒤에 바로 — 「월 10/26 15:00에 14:30 팀 회의 일정이 겹칩니다.」). kind: free(그 시각·그날이 비어 있음) / busy.
 *   시각: 그 시각부터 1시간과 겹치는 시간 일정 — 없으면 「비어 있음」(+ 그날 종일 일정), 있으면 「겹침 14:30 회의」
 *   때(오후 등): 그 때와 겹치는 시간 일정 — 없으면 「비어 있음」(+ 종일), 있으면 그 일정들
 *   날짜만: 종일 일정 → 시간 일정 차례로, 없으면 「일정 없음」
 * 둘까지 쓰고 넘으면 「외 N」. 취소·거절한 일정은 뺀다(calendar-pick.ts).
 */
export function scheduleLine(w: Extract<WhenHit, { ok: true }>, items: CalItem[], now: number): { kind: "free" | "busy"; title: string } {
  const dayStart = zonedMs(w.date);
  const dayEnd = dayStart + DAY_MS;
  const evs = calEvents(items, now);
  const allDay = evs.filter((x) => x.allDay && x.s <= dayStart && x.e > dayStart).map((x) => clip(x.title));
  const timed = evs.filter((x) => !x.allDay && x.s < dayEnd && Math.max(x.e, x.s + 1) > dayStart).sort((a, b) => a.s - b.s || a.e - b.e);
  const label = (x: (typeof timed)[number]) => (x.s < dayStart ? clip(x.title) : `${hhmm(x.s)} ${clip(x.title)}`);
  let from = dayStart;
  let to = dayEnd;
  if (w.time) {
    const [hh, mm] = w.time.split(":").map(Number) as [number, number];
    from = dayStart + (hh * 60 + mm) * 60_000;
    to = from + SLOT_MS;
  } else if (w.part) {
    from = dayStart + PARTS[w.part][0] * 3600_000;
    to = dayStart + PARTS[w.part][1] * 3600_000;
  }
  const hit = timed.filter((x) => x.s < to && Math.max(x.e, x.s + 1) > from);
  const head = `${dayLabel(w.date)}${w.time ? ` ${w.time}` : w.part ? ` ${t(`coreG2.${PART_KEY[w.part]}`)}` : ""}`;
  // 문장으로(2026-11-03 사용자 「모모 아이콘에 바로 내용 — 6/13 00시에 ㅇㅇㅇ 일정이 있습니다」 — 머리글 「일정 확인」을 없앴다)
  if (!w.time && !w.part) {
    const xs = [...allDay, ...hit.map(label)];
    return { kind: xs.length ? "busy" : "free", title: xs.length ? t("coreG2.schedBusy", { head, list: list(xs) }) : t("coreG2.schedNone", { head }) };
  }
  if (hit.length) return { kind: "busy", title: t(w.time ? "coreG2.schedOverlap" : "coreG2.schedBusy", { head, list: list(hit.map(label)) }) };
  // 은/는(topicMark)은 한국어 문법이라 ko 에서만 머리에 붙인다(자리표가 언어마다 같아야 해서 글 묶음에 두지 않음)
  return { kind: "free", title: t("coreG2.schedFree", { head: language() === "ko" ? `${head}${topicMark(head)}` : head }) + (allDay.length ? t("coreG2.schedAllDay", { list: list(allDay) }) : "") };
}

/** "0.1.25" ≥ "0.1.24" — 숫자 칸끼리. 모르면 false */
export function versionAtLeast(v: string | null | undefined, min: string): boolean {
  if (!v || !/^\d+(\.\d+)*$/.test(v)) return false;
  const a = v.split(".").map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/** 이 플러그인 버전이 그 장면을 그릴 줄 아나 — 일정 확인만 버전을 본다(약속·궁금증은 0.1.20~ 부터 그림) */
export const pluginShows = (scene: string, version: string | null | undefined) => scene !== SCHEDULE_SCENE || versionAtLeast(version, SCHEDULE_MIN_PLUGIN);

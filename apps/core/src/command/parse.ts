// 「오토야」 말 명령 규칙 파서(U29, docs/decisions.md O-14·docs/migration.md §3.7). 모델을 부르지 않는 순수 함수.
// 말 한 줄(부름을 뗀 것) → 무엇을 할지(intent). 못 읽으면 null — 그때 부른 쪽이 OTTO 대화(에이전트)로 넘긴다
// (에이전트 쓰기 도구도 「오토야」 턴이면 말 명령 서비스가 바로 실행한다 — agent/registry.ts WakeWriter).
//
// 읽는 것:
//  - 되돌리기: 「취소」·「되돌려」·「방금 거 취소해」 → undo(「오토야」로 시작한 말만 — service.ts 가 가림)
//  - 일정 넣기: 날짜 말(오늘·내일·모레·글피·N월 N일·(다음 주) N요일) + 시각(15:00·15시·오후 3시 반) 또는 「일정·약속·예약」 + 넣기 끝맺음
//    → 「내일 15:00 치과 넣어」 = 일정 내일 15:00 「치과」. 시각 없는 일정은 종일.
//  - 할 일 넣기: 「할 일」 낱말 + 넣기 끝맺음, 또는 시각 없는 「내일 장보기 넣어」·「우유 사기 추가해」
//  - 기록 한 줄: 금액·거리·세트 같은 숫자 꼴(records/line-parse.ts parseLineByRules 가 읽는 것) → U28 갈라 넣기
//  - 프로젝트 만들기: 「이사 준비 프로젝트 만들어」
//  - 지우기·바꾸기·미루기(「…지워」·「…취소해」·「…미뤄」): 규칙이 만들지 않음 → null(에이전트). 숫자 꼴이 있어도 기록 아님
//  - 메일·메시지 보내기: 되돌릴 수 없는 일 — 받는 이·본문을 만들 수 없으니 kind "agent"(에이전트가 쓰기 도구로 카드를 올림)
//  - 읽기: 「내일 일정 알려 줘」·「오늘 할 일 뭐야」 → 바로 읽기. 날짜 말(내일·요일·N월 N일)·기간 말(이번 주·다음 주·주말·이번 달·다음 달)을
//    그대로 읽는다 — 못 읽는 날짜 말(어제·지난주·12월·올해 …)이면 「오늘」로 줄이지 않고 null(H4-1)
//  - 목표 넣기(H4-1): 「목표」 낱말 + 넣기 끝맺음(또는 「목표로·목표는」) + 층 말(이번 주·이번 달·올해·다음 주·다음 달·내년) → goal_add.
//    층 말이 없거나 묻는 말이면 null(에이전트 goal_add 도구). 할 일·기록 길로 보내지 않는다(「이번 달 목표 러닝 60km 추가」가 운동 기록 한 줄로
//    들어가 진척을 부풀리던 것). 「할 일」 낱말이 함께 있으면 예전대로 할 일
//  - 물음 꼴(J5-1): 물음표로 끝나거나 물음 말끝(뭐야·얼마야·했나 …)·물음 낱말(몇·얼마·언제·어디·뭐 …) + 말끝이면 읽기 말고는 아무것도
//    만들지 않는다(null → 대화). 「이번 주 러닝 몇 번 했어?」가 숫자 꼴 기록 한 줄로 읽혀 빈 운동 기록을 넣던 것. 메일·프로젝트 만들기도 같다.
//  - 기간 마감(H4-1): 「이번 주 안에·까지」→ 그 주 일요일, 「다음 주까지」→ 다음 주 일요일, 「이번 달 안에·말까지」→ 말일
// 시각만 있고 오전·오후가 없으면 1~7시는 오후로 본다(약속 시각 관례 — 「3시 치과」 = 15:00).
import { parseLineByRules } from "../records/line-parse.ts";
import { formatRepeat, nextDate, type RepeatRule, type Weekday } from "../todos/repeat.ts";
import { periodOf, type Level } from "../plan/period.ts";

export type CommandIntent =
  | { kind: "undo" }
  | { kind: "calendar_add"; title: string; date: string; time: string | null; when: string }
  | { kind: "todo_add"; title: string; date: string | null; time: string | null; when: string; /** 반복 규칙 RRULE 글자(반복 말이 있을 때만 — H3-1) */ repeat?: string }
  | { kind: "record"; text: string }
  | { kind: "project_create"; name: string }
  /** 규칙으로 만들 수 없는 쓰기(메일 등) — 에이전트로 */
  | { kind: "agent"; why: "mail" }
  /** 목표 하나(H4-1) — date 가 든 층 기간에 만든다(다음 주·다음 달·내년이면 그 기간의 날). when 은 층 말(「이번 달」) */
  | { kind: "goal_add"; level: Level; date: string; when: string; text: string }
  /** end 는 기간 말(이번 주·이번 달 …)일 때만 — 그때 date 가 첫날 */
  | { kind: "calendar_read"; date: string; end?: string; when: string }
  /** 날짜 말이 없거나 「오늘」이면 칸 없음(오늘 할 일 — 날짜 없음·밀린 것 포함). 날짜·기간 말이면 그 날(기간) 마감인 열린 할 일만(H4-1) */
  | { kind: "todo_read"; date?: string; end?: string; when?: string };

const WEEKDAYS = "일월화수목금토";

/** 물음표로 끝남 */
const ASK_MARK = /[?？]\s*$/;
/** 물음 말끝 — 물음표 없이도 묻는 말(「오늘 일정 뭐야」「점심 얼마였어」「운동 했나」) */
const ASK_TAIL = /(뭐야|뭐지|뭐였어|뭐였지|얼마야|얼마지|얼마였어|얼마였지|언제야|언제지|어디야|어디지|어때|할까|될까|했나|했니|했냐|었나|았나|였나|었니|았니|인가|인가요|일까|나요)\s*$/
/** 물음 낱말(몇·얼마·언제·어디·누구·무슨·뭐·무엇·왜·어떻게) — 말끝이 반말·존댓말 끝이면 묻는 말(「오늘 몇 km 뛰었지」「몇 번 했어」) */
const ASK_WORD = /(?<![가-힣])(몇|얼마|언제|어디|누구|누가|무슨|뭐|무엇|왜|어떻게)/;
const ASK_WORD_END = /(어|지|니|냐|나|까|야|요|래)\s*$/;

/**
 * 묻는 말인가(J5-1). 묻는 말은 읽기(일정·할 일 알려 줘) 말고는 아무것도 만들지 않는다 — 기록·할 일·일정·목표·프로젝트·메일 모두.
 * web shell/route-line.ts QUESTION 과 같은 뜻(화면은 물음 꼴이면 명령 API 를 아예 부르지 않는다).
 */
export function isQuestion(text: string): boolean {
  const t = text.trim().replace(/[.!~。]+$/, "").trim();
  if (!t) return false;
  if (ASK_MARK.test(t) || ASK_TAIL.test(t)) return true;
  return ASK_WORD.test(t) && ASK_WORD_END.test(t);
}

/** 날짜 하나 앞뒤로(YYYY-MM-DD, 날짜만) */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

interface Cut {
  rest: string;
}

/** 맞은 곳을 빈칸으로 바꾸며 꺼낸다 */
function take(c: Cut, re: RegExp): RegExpMatchArray | null {
  const m = c.rest.match(re);
  if (!m || m.index === undefined) return null;
  c.rest = `${c.rest.slice(0, m.index)} ${c.rest.slice(m.index + m[0].length)}`;
  return m;
}

/** 날짜 말 뒤에 붙어 마감으로 읽는 조사(「내일까지」「금요일 안에」) — 함께 뗀다 */
const DUE_JOSA = "까지는|까지만|까지|\\s*안에|\\s*안으로|\\s*전에";

/** 날짜 말 → {date, label}. today 는 한국 날짜 */
export function takeDate(c: Cut, today: string): { date: string; label: string } | null {
  const d = takeDateDue(c, today);
  return d ? { date: d.date, label: d.label } : null;
}

const RE_DUE_TAIL = new RegExp(`(?:${DUE_JOSA})$`);

/** takeDate + 날짜 말에 마감 조사(까지·안에·전에)가 붙었는지(due) */
function takeDateDue(c: Cut, today: string): { date: string; label: string; due: boolean } | null {
  const r = takeDateRaw(c, today);
  return r ? { date: r.date, label: r.label, due: !!r.due || RE_DUE_TAIL.test(r.m) } : null;
}

/** 기간 말 하나 → 그 기간(이번 주 = 그 주 월~일, 이번 달 = 1일~말일, 주말 = 그 주 토~일) */
function rangeOf(word: string, today: string): { start: string; end: string; label: string } {
  const w = word.replace(/\s+/g, "");
  const week = periodOf("week", today);
  const nextWeek = periodOf("week", addDays(week.end, 1));
  const month = periodOf("month", today);
  if (w === "이번주말" || w === "주말") return { start: addDays(week.end, -1), end: week.end, label: w === "주말" ? "주말" : "이번 주말" };
  if (w === "다음주말") return { start: addDays(nextWeek.end, -1), end: nextWeek.end, label: "다음 주말" };
  if (w === "이번주" || w === "금주") return { ...week, label: "이번 주" };
  if (w === "다음주" || w === "담주") return { ...nextWeek, label: "다음 주" };
  if (w === "이번달" || w === "이달") return { ...month, label: "이번 달" };
  return { ...periodOf("month", addDays(month.end, 1)), label: "다음 달" };
}

const RANGE_WORD = "이번\\s*주말|다음\\s*주말|이번\\s*주|금주|다음\\s*주|담주|이번\\s*달|이달|다음\\s*달|담달";
/** 기간 말 + 마감 조사(「이번 주 안에」「다음 주까지」「이번 달 말까지」) — 마감 = 기간 끝날(H4-1) */
const RE_RANGE_DUE = new RegExp(`(?<![가-힣])(${RANGE_WORD})\\s*(말일?)?\\s*(?:까지는|까지만|까지|안에|안으로|내에|내로|이내에|이내)(?![가-힣])`);

function takeDateRaw(c: Cut, today: string): { date: string; label: string; m: string; due?: boolean } | null {
  const rel = take(c, new RegExp(`(?<![가-힣])(오늘|내일|낼|모레|글피)(?:은|는|에는|에|${DUE_JOSA})?(?![가-힣])`));
  if (rel) {
    const w = rel[1]!;
    const n = w === "오늘" ? 0 : w === "내일" || w === "낼" ? 1 : w === "모레" ? 2 : 3;
    return { date: addDays(today, n), label: w === "낼" ? "내일" : w, m: rel[0] };
  }
  const md = take(c, new RegExp(`(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일(?:에는|에|은|는|${DUE_JOSA})?`));
  if (md) {
    const mo = Number(md[1]);
    const d = Number(md[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      let y = Number(today.slice(0, 4));
      const pad = (n: number) => String(n).padStart(2, "0");
      let date = `${y}-${pad(mo)}-${pad(d)}`;
      if (date < today) date = `${++y}-${pad(mo)}-${pad(d)}`;
      return { date, label: `${mo}월 ${d}일`, m: md[0] };
    }
  }
  const wd = take(c, new RegExp(`(이번\\s*주|다음\\s*주|담주)?\\s*([일월화수목금토])요일(?:에는|에|은|는|${DUE_JOSA})?`));
  if (wd) {
    const target = WEEKDAYS.indexOf(wd[2]!);
    const cur = weekdayOf(today);
    const next = !!wd[1] && !/이번/.test(wd[1]);
    let date: string;
    if (next) {
      // 다음 주(월요일 시작) 그 요일
      const toMon = (8 - (cur === 0 ? 7 : cur)) % 7 || 7;
      const monday = addDays(today, toMon);
      date = addDays(monday, (target + 6) % 7);
    } else date = addDays(today, (target - cur + 7) % 7);
    return { date, label: `${next ? "다음 주 " : ""}${wd[2]}요일`, m: wd[0] };
  }
  const rd = take(c, RE_RANGE_DUE);
  if (rd) {
    // 「이번 주 말까지」의 「말」은 주말과 같은 날(일요일) — 주·달 모두 기간 끝날
    const r = rangeOf(rd[1]!, today);
    return { date: r.end, label: `${r.label}${rd[2] ? " 말" : ""}까지`, m: rd[0], due: true };
  }
  return null;
}

/** 읽기의 기간 말(「이번 주 일정」「다음 주 할 일」「주말 일정」) — 뒤에 요일이 오면(「이번 주 금요일」) 날짜 말이라 아님 */
const RE_READ_RANGE = new RegExp(`(?<![가-힣])(${RANGE_WORD}|주말)(?:에는|에|은|는|의|까지는|까지|안에|중에)?(?!\\s*[일월화수목금토]요일)(?![가-힣])`);
/** 읽기에서 못 읽는 날짜 말 — 남아 있으면 「오늘」로 줄이지 않고 null(H4-1) */
const RE_READ_UNKNOWN = /(?<![가-힣])(?:어제|그제|그저께|엊그제|지난\s*주|저번\s*주|지난\s*달|저번\s*달|다다음|올해|금년|내년|작년|연말|월말|연초|분기|하반기|상반기)|\d+\s*월(?!\s*\d+\s*일)|\d+\s*일(?![가-힣])/;

/** 시각 말 → "HH:MM". 오전·오후가 없으면 1~7시는 오후 */
export function takeTime(c: Cut): string | null {
  const colon = take(c, /(오전|오후|아침|저녁|밤|낮|새벽)?\s*(\d{1,2}):(\d{2})(?:에|부터)?/);
  const hm = colon ?? take(c, /(오전|오후|아침|저녁|밤|낮|새벽)?\s*(\d{1,2})\s*시(?!간)\s*(?:(\d{1,2})\s*분|(반))?(?:에|부터)?/);
  if (!hm) return null;
  let h = Number(hm[2]);
  const min = hm[4] === "반" ? 30 : hm[3] ? Number(hm[3]) : 0;
  const ampm = hm[1];
  if (h > 24 || min > 59) return null;
  if (ampm && /오후|저녁|밤|낮/.test(ampm)) {
    if (h < 12) h += 12;
  } else if (ampm && /오전|아침|새벽/.test(ampm)) {
    if (h === 12) h = 0;
  } else if (!colon && h >= 1 && h <= 7) h += 12;
  if (h === 24) h = 0;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** 넣기·만들기 끝맺음(문장 끝) */
const WRITE_END = /\s*(넣어|추가해|추가|등록해|등록|잡아|만들어|예약해|기록해|적어|저장해|메모해)\s*(줘|주라|줄래|주세요|둬|놔|놓아|봐)?\s*(요)?\s*$/;
/** 읽기 끝맺음 */
const READ_END = /(알려\s*줘|알려\s*줄래|알려\s*주세요|알려|보여\s*줘|보여|뭐야|뭐\s*있어|뭐\s*있지|뭐지|있어|있나|확인해\s*줘|확인해|말해\s*줘)\s*(요)?\s*[?？]?\s*$/;
const UNDO = /^(?:방금\s*(?:거|것|건|한\s*거)?\s*)?(?:취소|되돌려|되돌리기|무르기|없던\s*걸로)\s*(?:해)?\s*(?:줘|주세요)?\s*(?:요)?$/;
/**
 * 지우기·바꾸기 끝맺음 — 넣기의 반대. 규칙은 이런 쓰기를 만들지 않는다(null → 에이전트). 숫자 꼴이 있어도 기록으로 보지 않는다
 * (「어제 5km 뛴 거 지워」가 새 기록 한 줄로 들어가던 것 — U29 고침 2).
 */
const CHANGE_END = /(지워|지우기|삭제|취소|바꿔|변경|고쳐|수정|미뤄|당겨|옮겨|빼|없애|제거)\s*(해|하자|할래|해\s*줘|해\s*줄래|해\s*주세요)?\s*(줘|주라|줄래|주세요|봐|버려)?\s*(요)?\s*$/;
const MAIL = /(메일|이메일|문자|메시지|카톡|답장)/;
const SEND = /(보내|전송|답장해)/;
const CAL_WORD = /(일정|약속|예약|미팅|회의)/;
/** 기록 앱 말(H2-1) */
const RECORD_WORD = /일기|메모|가계부|식사|독서|여행|운동\s*기록/;
/** 기록 앱 말 + 넣는 곳 조사(「일기에」「가계부에다」「메모에다가」) — 끝맺음이 「추가해·넣어」여도 기록 길 */
const RECORD_PLACE = /(?:일기|메모|가계부|식사\s*기록|독서\s*기록|여행\s*기록|운동\s*기록)(?:장)?(?:에다가|에다|에)(?![가-힣])/;
/** 기록 끝맺음 — 「적어·기록해·메모해·저장해」(「추가해·넣어·등록해·잡아」는 아님) */
const RECORD_END = /(기록해|적어|저장해|메모해)\s*(줘|주라|줄래|주세요|둬|놔|놓아|봐)?\s*(요)?\s*$/;
const TODO_WORD = /할\s*일|할일|투두/;

// 반복 말(H3-1) — 할 일만. todos/repeat.ts 가 담는 것(매일·평일·매주 요일·매달 N일)만 규칙으로 읽고, 못 담는 것(격주·N주·N일마다·매년·분기…)은 unsupported.
const DAY_CH = "월화수목금토일";
const DAY_CODE: Record<string, Weekday> = { 월: "MO", 화: "TU", 수: "WE", 목: "TH", 금: "FR", 토: "SA", 일: "SU" };
const DAY_ONE = `(?:[${DAY_CH}]요일|[${DAY_CH}]{2,7}(?:요일)?)`;
const DAY_LIST = `${DAY_ONE}(?:\\s*[,·、]?\\s*${DAY_ONE})*`;
const NH = "(?![가-힣])";
const RE_MONTHLY = /(?<![가-힣])(?:매달|매월|달마다)\s*(\d{1,2})\s*일(?:\s*마다|에)?(?![가-힣])/;
/**
 * repeat.ts 가 못 담는 반복 — 격주·격월·매년·매 분기·N주/N달/N일마다·하루/일주일에 N번 …
 * 「분기」는 「매 분기·분기마다·분기별」만(「3분기 실적」「분기 보고서」는 반복 아님 — H3-1 고침 4).
 */
const RE_UNSUPPORTED = /(?<![가-힣])(?:격주|격월|매\s*년|해마다|매\s*분기|분기\s*(?:마다|별)|(?:\d+|[한두세네]|이)\s*(?:주|달|개월)\s*(?:마다|에\s*한\s*번)|\d+\s*일\s*(?:마다|간격)|이틀\s*마다|사흘\s*마다|(?:이틀|사흘)(?:에\s*한\s*번)|일주일\s*마다|하루\s*마다|(?:하루|일주일|한\s*주|한\s*달|매\s*주|매\s*달|매\s*월)\s*(?:에\s*)?(?:\d+|한|두|세|네|다섯)\s*(?:번|회)(?:\s*씩)?|매\s*일\s*(?:\d+|두|세|네|다섯)\s*(?:번|회)(?:\s*씩)?)(?![가-힣]|\s*후)/;
/** 날짜를 못 읽은 「매달·매월·달마다」(「매월 말일」「매달 25일까지」「매달 1일과 15일」…) — 어느 날인지 몰라 규칙으로 못 읽는다(H3-1 고침 1) */
const RE_MONTHLY_BARE = /(?<![가-힣])(?:매\s*달|매\s*월|달\s*마다)(?:\s*마다)?(?:\s*말일?|말)?(?![가-힣])/;
/**
 * 날짜 반복 뒤 날짜가 하나 더(「매달 1일, 15일」「1일과 15일」「1일, 15일에」「10일, 25일은」) — BYMONTHDAY 하나로 못 담는다
 * (H3-1 고침 2, 둘째 날짜 뒤 조사는 2차 고침 1). 「10일치·15일분」 같은 분량 말은 조사가 아니라 제목에 남는다.
 */
const RE_MORE_DAY = /^\s*(?:[,·、/]|과|와|하고|이랑|랑|및|그리고)?\s*\d{1,2}\s*일(?:날에는|날에|날은|날|에는|에도|에만|에|엔|은|는|도|만|이|을|마다|까지|부터|쯤)?(?![가-힣])/;
const RE_WEEKDAYS = new RegExp(`(?<![가-힣])(?:주중\\s*매일|주중\\s*마다|평일(?:\\s*마다|\\s*매일)?)${NH}`);
const RE_WEEKEND = new RegExp(`(?<![가-힣])(?:매\\s*주말|주말\\s*마다)(?:에|은|는)?${NH}`);
const RE_WEEKLY_A = new RegExp(`(?<![가-힣])매\\s*(?:주\\s*)?(?:${DAY_LIST})(?:\\s*마다|에)?${NH}`);
const RE_WEEKLY_B = new RegExp(`(?<![가-힣])(?:${DAY_LIST})\\s*마다${NH}`);
const RE_WEEKLY_C = new RegExp(`(?<![가-힣])매\\s*주\\s*(?:에)?${NH}`);
const RE_DAILY = new RegExp(`(?<![가-힣])(?:매일매일|매일|날마다)(?:\\s*마다)?${NH}`);

/** 시작 날짜 「~부터」(시각 「9시부터」「9:00부터」「3시 반부터」는 아님) */
const FROM = /(?<![시분반\d]\s*)\s*부터(?![가-힣])/;

type RepeatScan = { kind: "rule"; rule: RepeatRule; rest: string } | { kind: "unsupported" } | null;

/** 한 줄에서 반복 말을 찾아 뗀다. 없으면 null */
function scanRepeat(text: string): RepeatScan {
  const c: Cut = { rest: text };
  const mo = take(c, RE_MONTHLY);
  if (mo) {
    const day = Number(mo[1]);
    const tail = c.rest.slice(mo.index! + 1);
    if (day < 1 || day > 31 || RE_MORE_DAY.test(tail)) return { kind: "unsupported" };
    return { kind: "rule", rule: { freq: "monthly", day }, rest: c.rest };
  }
  if (RE_UNSUPPORTED.test(text) || RE_MONTHLY_BARE.test(text)) return { kind: "unsupported" };
  if (take(c, RE_WEEKDAYS)) return { kind: "rule", rule: { freq: "weekly", days: ["MO", "TU", "WE", "TH", "FR"] }, rest: c.rest };
  if (take(c, RE_WEEKEND)) return { kind: "rule", rule: { freq: "weekly", days: ["SA", "SU"] }, rest: c.rest };
  const wk = take(c, RE_WEEKLY_A) ?? take(c, RE_WEEKLY_B);
  if (wk) {
    const chars = [...wk[0].replace(/요일/g, "")].filter((ch) => DAY_CH.includes(ch));
    const set = new Set(chars.map((ch) => DAY_CODE[ch]!));
    const days = (["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as Weekday[]).filter((d) => set.has(d));
    return days.length ? { kind: "rule", rule: { freq: "weekly", days }, rest: c.rest } : null;
  }
  if (take(c, RE_DAILY)) return { kind: "rule", rule: { freq: "daily" }, rest: c.rest };
  // 요일 없는 「매주」 — 어느 요일인지 모르니 규칙으로 못 읽는다
  if (RE_WEEKLY_C.test(text)) return { kind: "unsupported" };
  return null;
}

/** 제목에서 떼어 낼 군말·조사 */
function cleanTitle(s: string): string {
  return s
    .replace(/(캘린더|달력|일정표)(?:에|에다|에다가)?/g, " ")
    .replace(/할\s*일(?:로|에|에다|목록에)?|할일(?:로|에)?|투두(?:에)?/g, " ")
    .replace(/(?:^|\s)(일정|약속)(?:으로|을|를|이|하나)?(?=\s|$)/g, " ")
    .replace(/(?:^|\s)(좀|하나|그거|그)(?=\s|$)/g, " ")
    .replace(/[,.!?~…]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:을|를|으로|로|에|에다|에다가)$/, "")
    .replace(/^(?:에|에는|은|는|까지는|까지만|까지)\s+/, "")
    .trim();
}

// 목표 말(H4-1) — 계획 층(O-17)에 넣을 말이 할 일·기록 길로 새지 않게
const GOAL_WORD = /목표(?!물)/;
/** 목표에만 쓰는 끝맺음(「올해 목표 책 12권으로 세워 줘」) — WRITE_END 에 넣지 않는다(「텐트 세워」가 할 일이 되지 않게) */
const GOAL_END = /\s*(세워|정해|설정해)\s*(줘|주라|줄래|주세요|둬|봐)?\s*(요)?\s*$/;
/** 「목표로·목표는」 — 끝맺음이 없어도 목표를 말하는 꼴 */
const GOAL_MARK = /목표\s*(?:로|으로|는|은)(?![가-힣])/;
/** 목표를 묻는 말(「올해 목표는 어떻게 돼」) — 목표를 만들지 않는다 */
const GOAL_ASK = /[?？]|어떻게|뭐|몇|얼마|어때|있나|있어|됐|했나|했어|맞아|인가/;
/** 층 말 — 목표를 둘 기간 */
const RE_LEVEL = /(?<![가-힣])(이번\s*주|금주|다음\s*주|담주|이번\s*달|이달|금월|다음\s*달|담달|올해|금년|내년|주간|월간|연간)(?:의|에|에는|엔|은|는|도)?(?![가-힣])/;

function levelOf(word: string, today: string): { level: Level; date: string; when: string } {
  const w = word.replace(/\s+/g, "");
  if (/^(이번주|금주|주간)$/.test(w)) return { level: "week", date: today, when: "이번 주" };
  if (/^(다음주|담주)$/.test(w)) return { level: "week", date: addDays(periodOf("week", today).end, 1), when: "다음 주" };
  if (/^(이번달|이달|금월|월간)$/.test(w)) return { level: "month", date: today, when: "이번 달" };
  if (/^(다음달|담달)$/.test(w)) return { level: "month", date: addDays(periodOf("month", today).end, 1), when: "다음 달" };
  if (w === "내년") return { level: "year", date: `${Number(today.slice(0, 4)) + 1}-01-01`, when: "내년" };
  return { level: "year", date: today, when: "올해" };
}

/**
 * 목표 말이면 goal_add 또는 null(에이전트), 목표 말이 아니면 undefined(다른 길로).
 * 목표 말 = 「목표」 낱말이 있고 「할 일」 낱말이 없고, 날짜·시각·기간 마감(「이번 주 안에」)도 없다(「내일 3시 목표 점검 회의 넣어」는 일정,
 * 「이번 달 안에 목표 정리 추가」는 할 일). 기록 앱에 넣는 곳 조사(「일기에 …」)가 있으면 예전대로 기록 길.
 */
function goalOf(t: string, write: boolean, today: string): CommandIntent | null | undefined {
  if (!GOAL_WORD.test(t) || TODO_WORD.test(t)) return undefined;
  const gEnd = !write && GOAL_END.test(t);
  const body = (write ? t.replace(WRITE_END, "") : gEnd ? t.replace(GOAL_END, "") : t).trim();
  if (RECORD_PLACE.test(body) || RE_RANGE_DUE.test(body)) return undefined;
  const mark = GOAL_MARK.test(body);
  if (!mark && (takeDate({ rest: body }, today) || takeTime({ rest: body }))) return undefined;
  // 여기서부터는 목표 말 — 할 일·기록으로 만들지 않는다
  if (!write && !gEnd && !mark) return null;
  if (GOAL_ASK.test(body)) return null;
  // 「기록해·적어」 끝맺음은 목표를 넣으라는 말인지 기록하라는 말인지 모른다(「이번 주 목표 달성 기록해」)
  if (write && RECORD_END.test(t) && !mark) return null;
  const c: Cut = { rest: body };
  const lv = take(c, RE_LEVEL);
  if (!lv || RE_LEVEL.test(c.rest)) return null;
  const text = cleanTitle(c.rest.replace(/목표\s*(?:로|으로|는|은|를|을|에다가|에다|에|도|하나|:)?/g, " ").replace(/(?:^|\s)새(?=\s|$)/g, " "));
  if (!text || GOAL_WORD.test(text)) return null;
  return { kind: "goal_add", ...levelOf(lv[1]!, today), text };
}

/**
 * 말 한 줄 → 할 일. text 는 부름(「오토야」)을 뗀 것. today 는 한국 날짜(YYYY-MM-DD).
 */
export function parseCommand(text: string, today: string): CommandIntent | null {
  const t = text.replace(/\s+/g, " ").replace(/^[\s,.~!。、]+/, "").replace(/[.!~。]+$/, "").trim();
  if (!t) return null;
  if (UNDO.test(t)) return { kind: "undo" };
  // 묻는 말(J5-1) — 아래 읽기 길만 탄다. 메일을 「보냈어?」 묻는 말·「프로젝트 만들어야 할까?」도 만들지 않는다
  const ask = isQuestion(t);
  if (!ask && MAIL.test(t) && SEND.test(t)) return { kind: "agent", why: "mail" };
  if (CHANGE_END.test(t)) return null;

  const proj = ask ? null : t.match(/^(.+?)\s*(?:이라는|라는)?\s*프로젝트\s*(?:를|을|하나)?\s*(?:새로\s*)?(?:만들어|생성해|추가해|시작해)/);
  if (proj) {
    const name = proj[1]!.replace(/^["'「『]|["'」』]$/g, "").replace(/^새\s*/, "").trim();
    if (name) return { kind: "project_create", name };
  }
  // 이름 없는 「프로젝트 만들어」 — 할 일 「프로젝트」로 읽지 않는다(이름을 물어야 하니 에이전트로)
  if (!ask && /^(?:새\s*)?프로젝트\s*(?:를|을|하나)?\s*(?:새로\s*)?(?:만들어|생성해|추가해|시작해)/.test(t)) return null;

  const write = WRITE_END.test(t);
  const read = !write && READ_END.test(t);
  if (read) {
    const cal = CAL_WORD.test(t) || /스케줄/.test(t);
    if (!cal && !TODO_WORD.test(t)) return null;
    // 날짜·기간 말을 읽는다. 못 읽는 날짜 말이 남으면 「오늘」로 줄여 답하지 않고 null(에이전트 — H4-1)
    const c: Cut = { rest: t.replace(READ_END, " ") };
    const rm = take(c, RE_READ_RANGE);
    const rg = rm ? rangeOf(rm[1]!, today) : null;
    const d = rg ? null : takeDate(c, today);
    if (RE_READ_UNKNOWN.test(c.rest) || (rg && (takeDate(c, today) || RE_READ_RANGE.test(c.rest)))) return null;
    if (cal) {
      if (rg) return { kind: "calendar_read", date: rg.start, end: rg.end, when: rg.label };
      return { kind: "calendar_read", date: d?.date ?? today, when: d?.label ?? "오늘" };
    }
    if (rg) return { kind: "todo_read", date: rg.start, end: rg.end, when: rg.label };
    if (d && d.date !== today) return { kind: "todo_read", date: d.date, when: d.label };
    return { kind: "todo_read" };
  }
  // 묻는 말은 여기서 끝 — 숫자 꼴(「몇 번」「몇 km」)이 있어도 기록 한 줄로 읽지 않는다(null → 대화가 답한다)
  if (ask) return null;

  const goal = goalOf(t, write, today);
  if (goal !== undefined) return goal;

  const c: Cut = { rest: write ? t.replace(WRITE_END, "") : t };
  const body = c.rest.trim();

  // 반복 말(H3-1): 할 일 길일 때만(일정·기록 길은 그대로). 못 담는 반복은 한 번짜리로 만들지 않고 null(에이전트)
  const rep = write && !(RECORD_END.test(t) && !TODO_WORD.test(t)) && (TODO_WORD.test(body) || !CAL_WORD.test(body)) ? scanRepeat(body) : null;
  if (rep?.kind === "unsupported") return null;
  if (rep) {
    const rc: Cut = { rest: rep.rest };
    // 「<날짜>부터」(「내일부터 매일」) = 시작 날짜 — 첫날은 그날 이후(그날 포함) 규칙에 맞는 날. 못 읽으면 null(H3-1 고침 3)
    let start: { date: string; label: string } | null = null;
    const from = rc.rest.match(FROM);
    if (from) {
      const head = rc.rest.slice(0, from.index).trimEnd();
      const before: Cut = { rest: head };
      const sd = takeDate(before, today);
      // 날짜 말이 「부터」 바로 앞에서 끝나야 시작 날짜로 본다(take 는 맞은 곳을 빈칸 하나로 바꾼다)
      if (!sd || !before.rest.endsWith(" ") || !head.startsWith(before.rest.slice(0, -1))) return null;
      start = sd;
      rc.rest = `${before.rest}${rc.rest.slice(from.index! + from[0].length)}`;
    }
    const rdate = takeDateDue(rc, today);
    if (start && rdate) return null; // 시작 날짜와 다른 날짜가 함께 — 어느 것이 마감인지 모른다
    // 반복 + 「<날짜>까지·안에·전에」 = 끝 날짜(「12월 20일까지 매일 운동」). repeat.ts 가 끝 날짜를 못 담으니 첫 마감으로 읽지 않고 null(2차 고침 2)
    if (rdate?.due) return null;
    const rtime = takeTime(rc);
    const rtitle = cleanTitle(rc.rest);
    if (rtitle) {
      // 따로 말한 날짜가 없으면 규칙에 맞는 첫날(오늘 포함, 시작 날짜가 있으면 그날 포함)
      const date = rdate?.date ?? nextDate(rep.rule, addDays(start?.date ?? today, -1));
      const when = [start ? `${start.label}부터` : rdate?.label, rtime].filter(Boolean).join(" ");
      return { kind: "todo_add", title: rtitle, date, time: rtime, when, repeat: formatRepeat(rep.rule) };
    }
  }
  const date = takeDate(c, today);
  const time = takeTime(c);
  const title = cleanTitle(c.rest);

  if (write && TODO_WORD.test(body) && title) {
    return { kind: "todo_add", title, date: date?.date ?? null, time, when: [date?.label, time].filter(Boolean).join(" ") };
  }
  if (write && (time || CAL_WORD.test(body)) && title) {
    const d = date ?? { date: today, label: "오늘" };
    return { kind: "calendar_add", title, date: d.date, time, when: [d.label, time].filter(Boolean).join(" ") };
  }
  // 숫자 꼴(금액·거리·세트 …)이 있는 한 줄 → 기록(U28). 「기록해·적어」 끝맺음이나 끝맺음 없는 줄
  if (parseLineByRules(body, today)) return { kind: "record", text: body };
  // 할 일 말이 없고 (a) 끝맺음이 기록 말(적어·기록해·메모해·저장해)이면서 기록 앱 말이 있거나 (b) 기록 앱 말에 넣는 곳 조사가
  // 붙었으면(「일기에」「가계부에」) 할 일로 새지 않게 기록 한 줄 길로(규칙이 못 읽으면 light 모델이 가른다 — H2-1).
  // 「식사 준비 추가해」「여행 가방 싸기 추가해」처럼 조사 없는 기록 앱 이름 + 「추가해·넣어」는 예전대로 할 일.
  // (끝맺음 「메모해」 자체가 기록 말이라 body 가 아니라 한 줄 전체 t 로 본다)
  if (write && !TODO_WORD.test(t) && ((RECORD_END.test(t) && RECORD_WORD.test(t)) || RECORD_PLACE.test(body))) {
    return { kind: "record", text: body };
  }
  if (write && title) return { kind: "todo_add", title, date: date?.date ?? null, time, when: [date?.label, time].filter(Boolean).join(" ") };
  return null;
}

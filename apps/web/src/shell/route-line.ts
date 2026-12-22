// OTTO 줄 하나로 모든 길 — docs/design.md §4.2 「줄 하나로 모든 길」(O-20).
// 순서:
//   1. `#이름 …` 이면 시키기(POST /api/projects/:id/dispatch — 고르기만 하고 확신이면 5초 셈, dispatch-model.ts DispatchFlow).
//   2. 그 밖은 먼저 말 명령 규칙(POST /api/commands, via:"input"). 읽었으면 바로 실행하고 영수증에 되돌리기(POST /api/commands/:id/undo).
//      단 물음 꼴(isQuestion — 물음표·물음 말끝)은 명령 규칙을 건너뛴다(J5-1): 「이번 주 러닝 몇 번 했어?」가 운동 기록으로 들어가던 것.
//      묻기 칩이면 바로 대화로, 사람이 적기·할 일 칩을 직접 골랐으면 그 칩을 따른다.
//   3. 못 읽었고 뜻 칩이 「적기」면 기록 한 줄(POST /api/records/line → 되돌리기 POST /api/records/line/:id/undo).
//      core 는 물음 꼴이면 force 없이 아무것도 만들지 않는다(422 question) — 물음 꼴에 사람이 「적기」를 고르면 force:true.
//      뜻 칩이 「할 일」이면 할 일 한 줄(POST /api/todos → 되돌리기 DELETE /api/todos/:id) — 추천값, docs/open-items/D1-F2.md.
//   +. 뜻 칩 줄의 `+ 사진·파일` 은 사진을 올려 사진 갈래에 넣는다(POST /api/photos → 되돌리기 DELETE /api/photos/:id). 파일(PDF 등)은 아직 — open-items.
//   4. 나머지는 대화(CHAT_SHEET_EVENT → chat-sheet.tsx 가 /api/threads·/api/otto 쪽으로), 지금 화면이 맥락.
// 뜻 칩의 미리 읽기는 화면 규칙(readIntent): 물음표·물음 말끝 → 묻기, `#` → 시키기, 금액·끼니·운동 낱말 → 적기, 「~해 줘」·날짜+할 일 낱말 → 할 일.
//   날짜·시각 낱말(오늘·내일·모레·요일·N시·N일) + 명사형/「-기」 끝 + 물음 아님 → 할 일(「내일 오전 10시 세탁소 들르기」 — J1-5).
//   단 조회 명사 끝(「오늘 날씨」)·혼잣말 끝(「오늘 너무 피곤」)·「오늘」만 + 명사 끝(「오늘 회의」)은 자리 기본 칩 그대로(J1-5 다듬기).
//   할 일로 보낼 때는 날짜·시각을 떼어 dueDate·dueTime 으로 넣고 제목에서 뺀다(splitTodoWhen).
// 기본 칩은 자리를 따른다(placeIntent): 기록 = 적기, 작업실 프로젝트 방 = 시키기, 그 밖 = 묻기.
// 줄에 직접 친 글은 「오토야」 없이도 쓰기를 바로 실행한다(명령 API 에 wake:true). 되돌릴 수 없는 일만 core 가 먼저 묻는다(O-14).
import { localDay, localHm } from "@otto/shared/tz";
import { askTrim, isQuestion as sharedIsQuestion } from "@otto/shared/ask";
import { AuthError, call } from "../api.ts";
import { commandsApi, type CommandOutcome } from "../heard/commands.tsx";
import { isDispatchText, projectIdOf, splitDispatch } from "../projects/dispatch-model.ts";
import { dispatchTo, type DispatchReply } from "../projects/projects-api.ts";
import { recordsApi, type LineSendResult } from "../records/records-api.ts";
import type { Route } from "../nav.ts";
import { t, t as tr } from "../i18n.ts";
import { askContext, openChatSheet, type AskContext, type ChatSheetOpen } from "./line-events.ts";

/** 뜻 칩 넷 */
export type Intent = "write" | "todo" | "ask" | "order";
export const INTENTS: readonly { id: Intent; label: string }[] = [
  { id: "write", get label() { return t("shell.intentWrite"); } },
  { id: "todo", get label() { return t("shell.intentTodo"); } },
  { id: "ask", get label() { return t("shell.intentAsk"); } },
  { id: "order", get label() { return t("shell.intentOrder"); } },
];
export const intentLabel = (i: Intent): string => INTENTS.find((x) => x.id === i)!.label;

/** 자리가 정하는 기본 칩: 기록 = 적기, 작업실 프로젝트 방 = 시키기, 그 밖 = 묻기 */
export function placeIntent(r: Route): Intent {
  // 모아 보기(#/records)는 적는 장부가 아니라 고르는 자리 — OTTO 에게(O-81). 금액·끼니 꼴의 글은 거기서도 적기로 읽힌다
  if (r.view === "tab" && r.tab === "records" && r.path.length) return "write";
  if (r.view === "tab" && r.tab === "workshop" && r.path[0] === "projects" && r.path.length >= 2) return "order";
  return "ask";
}

const MONEY = /(\d[\d,]*\s*(원|만\s*원|천\s*원|만원|천원)|₩\s*\d)/;
const MEAL = /(아침|점심|저녁|간식|야식|브런치)\s*\S|먹었|마셨/;
const BODY = /(\d+(\.\d+)?\s*(km|㎞|킬로|분|회|세트|kg))|달렸|뛰었|걸었|운동|헬스|스쿼트|벤치/;
const DIARY = /^(일기|메모|기록)\s*[:：]/;
/** 화면 쪽 덧붙임 물음 끝 — 「알려 줘·보여 줘·뭐였·얼마였·몇 개/번/시/분/원」(core 명령 규칙은 「알려 줘」를 읽기 명령으로 따로 읽는다) */
const WEB_ASK_TAIL = /(뭐였|얼마였|있어\?|몇\s*(개|번|시|분|원)|알려\s*줘|보여\s*줘)\s*$/;
/**
 * 물음 꼴인가(J5-1) — 이 꼴이면 뜻 칩은 묻기, 명령 규칙(POST /api/commands)은 부르지 않는다.
 * 바탕은 core 와 같은 함수(@otto/shared/ask isQuestion — 물음표·물음 말끝·물음 낱말 + 말끝), 그 위에 화면 쪽 덧붙임.
 */
export function isQuestion(text: string): boolean {
  return sharedIsQuestion(text) || WEB_ASK_TAIL.test(askTrim(text));
}
const TODO = /(해야\s*(해|돼|함|지)|하기\s*$|챙기기|사기\s*$|보내기\s*$|까지\s*\S+|^할\s*일\s*[:：]?)|(오늘|내일|모레|다음\s*주|[월화수목금토일]요일)\s.*(하기|사기|보내기|전화|예약|제출|마감)/;
/** 「N일」 뒤에 오면 날짜가 아니라 기간·차례인 말(「3일 동안」「3일째」「3일 전」) — 「N일 뒤·후」는 상대 날짜로 따로 읽는다 */
const DAY_SPAN = "(?!\\s*(?:동안|간|째|치|차|뒤|후|전(?!에)))"; // i18n-ignore — 한국어 날짜·낱말 읽기
/** 날짜·시각 낱말 — 할 일 꼴을 읽는 단서 */
const WHEN_WORD = new RegExp(
  `(?<![가-힣])(오늘|내일|낼|모레|글피|다음\\s*주|담주|이번\\s*주)(?![가-힣])|[월화수목금토일]요일|\\d{1,2}\\s*시(?!간)|\\d{1,2}:\\d{2}|\\d{1,2}\\s*일\\s*(?:뒤|후)|\\d{1,2}\\s*일${DAY_SPAN}(?![가-힣])|\\d{1,2}\\s*월\\s*\\d{1,2}\\s*일`, // i18n-ignore — 한국어 날짜·낱말 읽기
);
/** 앞날 낱말 — 끼니·운동 낱말이 있어도 기록보다 할 일로 먼저 읽는다(「내일 점심 약속」) */
const FUTURE_WORD = /(?<![가-힣])(내일|낼|모레|글피|다음\s*주|담주)(?![가-힣])|[월화수목금토일]요일|\d{1,2}\s*일\s*(?:뒤|후)|\d{1,2}\s*월\s*\d{1,2}\s*일/;
/** 시각 낱말(N시·HH:MM) — 「오늘」만으로는 할 일로 안 읽지만 시각이 붙으면 약속이다(「오늘 저녁 7시 하람이랑 저녁」) */
const TIME_WORD = /\d{1,2}\s*시(?!간)|\d{1,2}:\d{2}/;
/** 「오늘」·「이번 주」 말고 날을 짚는 낱말(앞날·요일·N일) — 이것이나 시각이 있어야 명사형 끝을 할 일로 읽는다 */
const DAY_WORD = new RegExp(`${FUTURE_WORD.source}|\\d{1,2}\\s*일${DAY_SPAN}(?![가-힣])`); // i18n-ignore — 한국어 날짜·낱말 읽기
/** 동사·형용사 말끝(명사형이 아닌 끝) — 「내일 비 온대」「내일 회의 길었어」는 할 일 아님 */
const VERB_END = /(다|요|어|아|야|해|지|네|까|니|래|자|죠|게|데|고|서|면|며|나|군|걸|대|든|줘|와|워|봐|라|냐|ㅋ|ㅎ|함|됨)$/;
/** 조회 명사 끝 — 물음표 없이 치는 짧은 조회(「오늘 날씨」「내일 일정」「오늘 매출」)는 묻기다(J1-5 다듬기) */
const LOOKUP_END = /(날씨|기온|미세\s*먼지|일정|스케줄|계획|할\s*일|한\s*일|매출|지출|수입|식비|가계부|잔고|잔액|기분|컨디션|뉴스|요약|브리핑|기록|요일|날짜|운세|환율|주가|상황|현황|정리)$/;
/** 부사·형용사 어간·혼잣말 끝 — 명사형으로 치지 않는다(「오늘 기분 별로」「오늘 너무 피곤」) */
const MOOD_END = /(별로|피곤|너무|많이|조금|좀|진짜|정말|완전|그냥|최고|최악|대박|짜증|우울|행복|심심|졸림|배고픔|힘듦|ㅠ|ㅜ)$/;
/**
 * 할 일 꼴: 날짜·시각 낱말 + 「-기」 또는 명사형 끝, 과거(-었·-았·했) 없음.
 * 「오늘」만 있고 시각도 「-기」 끝도 없으면 할 일이 아니다(「오늘 회의」는 묻기·혼잣말일 때가 더 많다).
 */
function whenTodo(t: string): boolean {
  if (!WHEN_WORD.test(t) || /(었|았|였|했)/.test(t)) return false;
  const body = t.replace(/[\s.!~。]+$/, "");
  const last = body.split(/\s+/).pop() ?? "";
  if (!/[가-힣]$/.test(last)) return false;
  // 「-기」 끝은 할 일(「들르기」「내기」) — 「-기」로 끝나는 이름씨(일기·얘기·분위기·경기)는 빼고
  if (/기$/.test(last)) return !/(일기|얘기|이야기|분위기|경기|날씨)$/.test(last);
  if (VERB_END.test(last) || LOOKUP_END.test(body) || MOOD_END.test(last)) return false;
  return DAY_WORD.test(t) || TIME_WORD.test(t);
}
const ORDER = /(해\s*줘|해\s*주세요|해\s*줄래|만들어\s*줘|고쳐\s*줘|정리해\s*줘|돌려\s*줘|올려\s*줘)\s*[.!]?\s*$/;

/**
 * 뜻 칩 미리 읽기(화면 규칙, 순수). 글이 비었거나 규칙에 안 걸리면 base(자리 기본 칩).
 * 우선순위: `#` → 시키기 · 물음 → 묻기 · 「일기:」·금액 → 적기 · 앞날 낱말 + 할 일 꼴 → 할 일 · 끼니·운동 → 적기
 * · 할 일 꼴(「-기」·「해야 해」·날짜·시각 + 명사형 끝) → 할 일 · 「~해 줘」 → 시키기(작업실) / 묻기(그 밖).
 */
export function readIntent(text: string, base: Intent): Intent {
  const t = text.trim();
  if (!t) return base;
  if (/^[#＃]\S/.test(t)) return "order";
  if (isQuestion(t)) return "ask";
  if (DIARY.test(t) || MONEY.test(t)) return "write";
  if ((FUTURE_WORD.test(t) || TIME_WORD.test(t)) && whenTodo(t)) return "todo";
  if (MEAL.test(t) || BODY.test(t)) return "write";
  if (TODO.test(t) || whenTodo(t)) return "todo";
  if (ORDER.test(t)) return base === "order" ? "order" : "ask";
  return base;
}

/** 할 일 한 줄에서 뗀 날짜·시각 — 제목·마감 날(YYYY-MM-DD)·시각(HH:MM)·영수증 낱말(「내일 10:00」) */
export type TodoWhen = { title: string; dueDate: string | null; dueTime: string | null; when: string };

const WEEK = "일월화수목금토"; // i18n-ignore — 한국어 날짜·낱말 읽기
const pad2 = (n: number) => String(n).padStart(2, "0");
const addDay = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 한국 날짜 YYYY-MM-DD */
export const kstToday = (now: number = Date.now()): string => localDay(now);
/** 날짜 말 뒤 조사(에·까지·에는·안에·전에) */
const JOSA = "(?:까지는|까지|에는|에|은|는|\\s*안에|\\s*전에)?"; // i18n-ignore — 한국어 날짜·낱말 읽기

/**
 * 할 일 한 줄 → 제목 + 마감(화면 규칙, 순수 — core command/parse.ts takeDate·takeTime 과 같은 읽기).
 * 「내일 오전 10시 세탁소 들르기」 → {title:「세탁소 들르기」, dueDate: 내일, dueTime:"10:00", when:「내일 10:00」}.
 * 시각만 있으면 오늘 — 그 시각이 지금(now, 한국 시각 HH:MM)보다 앞이면 내일(「10시 세탁소」를 13:10 에 치면 내일 10:00).
 * 오전·오후가 없는 1~7시는 오후. 「N일 뒤·후」는 오늘부터 N일 뒤, 「N일 동안·째·간·전」은 날짜가 아니다. 못 읽으면 글 그대로 제목.
 */
export function splitTodoWhen(text: string, today: string, now?: string): TodoWhen {
  let rest = ` ${text.trim().replace(/^할\s*일\s*[:：]\s*/, "")} `;
  const cut = (re: RegExp): RegExpMatchArray | null => {
    const m = rest.match(re);
    if (!m || m.index === undefined) return null;
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
    return m;
  };
  let dueDate: string | null = null;
  let label = "";
  const after = cut(/(?<![\d월])(\d{1,2})\s*일\s*(뒤|후)에?(?![가-힣])/);
  if (after && +after[1]! >= 1) {
    dueDate = addDay(today, +after[1]!);
    label = `${+after[1]!}일 뒤`; // i18n-ignore — 한국어 날짜·낱말 읽기
  }
  const rel = dueDate ? null : cut(new RegExp(`(?<![가-힣])(오늘|내일|낼|모레|글피)${JOSA}(?![가-힣])`)); // i18n-ignore — 한국어 날짜·낱말 읽기
  if (rel) {
    const w = rel[1]!;
    dueDate = addDay(today, w === "오늘" ? 0 : w === "내일" || w === "낼" ? 1 : w === "모레" ? 2 : 3); // i18n-ignore — 한국어 날짜·낱말 읽기
    label = w === "낼" ? "내일" : w; // i18n-ignore — 한국어 날짜·낱말 읽기
  }
  if (!dueDate) {
    const md = cut(new RegExp(`(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일${JOSA}(?![가-힣])`)); // i18n-ignore — 한국어 날짜·낱말 읽기
    if (md && +md[1]! >= 1 && +md[1]! <= 12 && +md[2]! >= 1 && +md[2]! <= 31) {
      let y = +today.slice(0, 4);
      let d = `${y}-${pad2(+md[1]!)}-${pad2(+md[2]!)}`;
      if (d < today) d = `${++y}-${pad2(+md[1]!)}-${pad2(+md[2]!)}`;
      dueDate = d;
      label = `${+md[1]!}월 ${+md[2]!}일`; // i18n-ignore — 한국어 날짜·낱말 읽기
    }
  }
  if (!dueDate) {
    const wd = cut(new RegExp(`(이번\\s*주|다음\\s*주|담주)?\\s*([일월화수목금토])요일${JOSA}(?![가-힣])`)); // i18n-ignore — 한국어 날짜·낱말 읽기
    if (wd) {
      const target = WEEK.indexOf(wd[2]!);
      const cur = new Date(`${today}T00:00:00Z`).getUTCDay();
      const next = !!wd[1] && !/이번/.test(wd[1]);
      if (next) {
        const monday = addDay(today, (8 - (cur === 0 ? 7 : cur)) % 7 || 7);
        dueDate = addDay(monday, (target + 6) % 7);
      } else dueDate = addDay(today, (target - cur + 7) % 7);
      label = `${next ? "다음 주 " : ""}${wd[2]}요일`; // i18n-ignore — 한국어 날짜·낱말 읽기
    }
  }
  if (!dueDate) {
    // 「15일」만 — 이번 달 그날(지났으면 다음 달)
    const dm = cut(new RegExp(`(?<![\\d월])(\\d{1,2})\\s*일${DAY_SPAN}${JOSA}(?![가-힣])`)); // i18n-ignore — 한국어 날짜·낱말 읽기
    if (dm && +dm[1]! >= 1 && +dm[1]! <= 31) {
      let y = +today.slice(0, 4);
      let mo = +today.slice(5, 7);
      if (+dm[1]! < +today.slice(8, 10)) {
        mo++;
        if (mo > 12) (mo = 1), y++;
      }
      dueDate = `${y}-${pad2(mo)}-${pad2(+dm[1]!)}`;
      label = `${mo}월 ${+dm[1]!}일`; // i18n-ignore — 한국어 날짜·낱말 읽기
    }
  }
  let dueTime: string | null = null;
  const tm =
    cut(/(오전|오후|아침|저녁|밤|낮|새벽)?\s*(\d{1,2}):(\d{2})(?:에|까지|부터)?(?![가-힣\d])/) ??
    cut(/(오전|오후|아침|저녁|밤|낮|새벽)?\s*(\d{1,2})\s*시(?!간)\s*(?:(\d{1,2})\s*분|(반))?(?:에|까지|부터)?(?![가-힣])/);
  if (tm) {
    let h = +tm[2]!;
    const min = tm[4] === "반" ? 30 : tm[3] ? +tm[3] : 0; // i18n-ignore — 한국어 날짜·낱말 읽기
    const ampm = tm[1];
    if (h <= 24 && min <= 59) {
      if (ampm && /오후|저녁|밤|낮/.test(ampm)) {
        if (h < 12) h += 12;
      } else if (ampm && /오전|아침|새벽/.test(ampm)) {
        if (h === 12) h = 0;
      } else if (!tm[0].includes(":") && h >= 1 && h <= 7) h += 12;
      if (h === 24) h = 0;
      dueTime = `${pad2(h)}:${pad2(min)}`;
      if (!dueDate) {
        // 날짜 낱말 없이 시각만 — 지났으면 내일로
        const past = !!now && dueTime < now;
        dueDate = past ? addDay(today, 1) : today;
        label = past ? tr("shell.whenTomorrow") : tr("shell.whenToday");
      }
    }
  }
  const title = rest.replace(/\s+/g, " ").replace(/^[\s,·]+|[\s,·]+$/g, "").trim();
  // 다 떼고 남은 제목이 없으면 글 그대로(「내일 3시」만 친 경우)
  if (!title) return { title: text.trim(), dueDate: null, dueTime: null, when: "" };
  return { title, dueDate, dueTime, when: [label, dueTime].filter(Boolean).join(" ") };
}

/** 기록 자리 갈래 미리보기(화면 규칙): 「점심 김치찌개 12,000원」 → 먹은 것 · 점심 김치찌개 / 돈 · 식비 12,000 */
export type Branch = { grain: "money" | "food" | "body" | "words"; label: string; text: string };
const GRAIN_LABEL: Record<Branch["grain"], string> = {
  get money() { return tr("shell.grainMoney"); },
  get food() { return tr("shell.grainFood"); },
  get body() { return tr("shell.grainBody"); },
  get words() { return tr("shell.grainWords"); },
};
export function previewBranches(text: string): Branch[] {
  const t = text.trim();
  if (!t) return [];
  const out: Branch[] = [];
  const money = t.match(/(\d[\d,]*)\s*(만\s*원|천\s*원|원)/);
  const meal = t.match(/(아침|점심|저녁|간식|야식|브런치)/);
  const rest = t
    .replace(/(\d[\d,]*)\s*(만\s*원|천\s*원|원)/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (meal) out.push({ grain: "food", label: GRAIN_LABEL.food, text: rest });
  if (money) {
    const unit = money[2]!.replace(/\s/g, "");
    const n = Number(money[1]!.replace(/,/g, "")) * (unit === "만원" ? 10_000 : unit === "천원" ? 1_000 : 1); // i18n-ignore — 한국어 날짜·낱말 읽기
    out.push({ grain: "money", label: GRAIN_LABEL.money, text: `${meal ? tr("shell.mealCostPrefix") : ""}${n.toLocaleString("ko-KR")}` });
  }
  if (!out.length && BODY.test(t)) out.push({ grain: "body", label: GRAIN_LABEL.body, text: t });
  if (!out.length && DIARY.test(t)) out.push({ grain: "words", label: GRAIN_LABEL.words, text: t.replace(DIARY, "").trim() });
  return out;
}

/** 영수증 되돌리기 꼬리표 */
export type Undo = { kind: "command"; id: number } | { kind: "line"; id: number } | { kind: "todo"; id: number } | { kind: "photo"; id: number } | { kind: "local"; run: () => void };

/** 한 번 보낸 결과 — 데스크가 상태(receipt·countdown·answering)로 그린다 */
export type LineOutcome =
  /** 시키기: 고르기 시작함(상태는 DispatchFlow 가 알린다). 프로젝트 key·이름·시킬 글 */
  | { kind: "dispatch"; key: string; name: string; body: string }
  /** 쓰기를 했다: 영수증 한 줄(되돌리기) */
  | { kind: "receipt"; what: string; where?: string; undo?: Undo; open?: string }
  /** 읽기 답(명령 규칙이 읽은 것 — 일정 보기 등): 대화 시트 없이 영수증 자리에 답 한 줄 */
  | { kind: "answer"; text: string }
  /** 확인이 필요한 쓰기(core 가 asked) — 대화에서 이어 간다 */
  | { kind: "asked"; text: string }
  /** 실패 — 인주 「확인 필요 · 다시」 */
  | { kind: "fail"; text: string }
  /** 대화로 넘김 */
  | { kind: "chat"; open: ChatSheetOpen };

/** POST /api/todos 몸 — 마감은 읽었을 때만 */
export type TodoInput = { title: string; dueDate?: string; dueTime?: string };

/** 할 일 영수증: 「세탁소 들르기 · 내일 10:00 — 되돌리기」(제목은 말줄임, 어디에는 늘 보인다) */
export function todoReceipt(w: TodoWhen, r: { todo: { id: number; title: string } }): LineOutcome {
  return { kind: "receipt", what: r.todo.title, where: shortWhen(w.when) || tr("shell.intentTodo"), undo: { kind: "todo", id: r.todo.id }, open: "#/today" };
}
/** 영수증 언제 낱말 줄이기 — 「다음 주 월요일 15:30」 → 「다음 주 월 15:30」(제목에 자리를 더 준다). 요일만이면 그대로 */
export const shortWhen = (when: string): string => (/^(다음|이번)\s*주 /.test(when) ? when.replace(/([일월화수목금토])요일/, "$1") : when);

/** 한국 시각 HH:MM */
export const kstNow = (now: number = Date.now()): string => localHm(now);

/** 길 고르기가 부르는 것(시험은 가짜를 넣는다). 기본은 진짜 API */
export interface LineDeps {
  command: (text: string) => Promise<CommandOutcome>;
  /** force: 물음 꼴인데 사람이 「적기」 칩을 직접 골랐다 — core 의 물음 가리기를 건너뛴다 */
  recordLine: (text: string, o?: { force?: boolean }) => Promise<LineSendResult>;
  todo: (t: TodoInput) => Promise<{ todo: { id: number; title: string }; created: boolean }>;
  chat: (d: ChatSheetOpen) => void;
}

export const lineApi = {
  command: (text: string) => commandsApi.handle(text),
  recordLine: (text: string, o?: { force?: boolean }) => recordsApi.sendLine(text, "text", o),
  todo: (t: TodoInput) => call<{ todo: { id: number; title: string }; created: boolean }>("/api/todos", { method: "POST", body: JSON.stringify(t) }),
  undoCommand: (id: number) => commandsApi.undo(id),
  undoLine: (id: number) => recordsApi.undoLine(id),
  undoTodo: (id: number) => call<{ ok: true }>(`/api/todos/${id}`, { method: "DELETE" }),
  /** + 사진·파일: 사진을 올려 사진 갈래에 넣는다(POST /api/photos) → 되돌리기 DELETE /api/photos/:id */
  attachPhoto: (file: File) => recordsApi.uploadPhoto(file),
  undoPhoto: (id: number) => call<unknown>(`/api/photos/${id}`, { method: "DELETE" }),
  dispatch: (key: string, text: string, o: { dryRun?: boolean }) => dispatchTo(key, text, o),
};

export const realDeps: LineDeps = {
  command: lineApi.command,
  recordLine: lineApi.recordLine,
  todo: lineApi.todo,
  chat: (d) => void openChatSheet(d),
};

/** 「#이름 …」 → 프로젝트 key(id, 모르면 이름 그대로)·이름·시킬 글. 시키기 글이 아니면 null */
export function dispatchTarget(text: string, projects: { id: string; name: string; archivedAt: string | null }[]): { key: string; name: string; body: string } | null {
  if (!isDispatchText(text)) return null;
  const sp = splitDispatch(
    text,
    projects.map((p) => p.name),
  );
  if (!sp) return null;
  return { key: projectIdOf(sp.name, projects) ?? sp.name, ...sp };
}

/** 명령 결과 → 영수증(되돌릴 수 있으면 undo). 못 읽었으면 null */
export function commandReceipt(o: CommandOutcome): LineOutcome | null {
  if (o.status === "unknown" || o.status === "agent" || o.status === "nothing") return null;
  if (o.status === "read") return { kind: "answer", text: o.text || o.notice };
  if (o.status === "asked") return { kind: "asked", text: o.notice };
  if (o.status === "failed") return { kind: "fail", text: o.notice };
  const run = o.run;
  // 기록 한 줄을 명령 길이 넣었으면 영수증 글은 갈래 이름으로(서버 notice 의 낡은 앱 이름·괄호 내용을 쓰지 않는다)
  const what = run?.action === "records.line" ? grainsLine(appsOfNotice(o.notice)) : o.notice;
  return { kind: "receipt", what, ...(run?.action === "records.line" ? { open: "#/records/all/day" } : {}), ...(run && run.status === "done" && run.reversible ? { undo: { kind: "command", id: run.id } as Undo } : {}) };
}

/** 기록 앱 key → 삶의 결 이름(docs/design.md §6 렌즈 낱말). 모르는 앱(내가 만든 것)은 「기록」 */
type GrainId = "money" | "body" | "food" | "words" | "read" | "photo" | "place" | "video" | "calendar" | "other";
const APP_GRAIN: Record<string, GrainId> = {
  ledger: "money",
  workout: "body",
  meal: "food",
  diary: "words",
  memo: "words",
  reading: "read",
  travel: "place",
  photos: "photo",
  videos: "video",
  calendar: "calendar",
};
/** 갈래 순서(렌즈 줄 순서) */
const GRAIN_ORDER: readonly GrainId[] = ["money", "body", "food", "words", "read", "photo", "place", "video", "calendar", "other"];
const GRAIN_NAME: Record<GrainId, () => string> = {
  money: () => tr("shell.grainMoney"),
  body: () => tr("shell.grainBody"),
  food: () => tr("shell.grainFood"),
  words: () => tr("shell.grainWords"),
  read: () => tr("shell.grainRead"),
  photo: () => tr("shell.grainPhoto"),
  place: () => tr("shell.grainPlace"),
  video: () => tr("shell.grainVideo"),
  calendar: () => tr("shell.grainCalendar"),
  other: () => tr("shell.grainOther"),
};
const grainOf = (app: string): GrainId => APP_GRAIN[app] ?? "other";
export const grainNameOf = (app: string): string => GRAIN_NAME[grainOf(app)]();
/** core 레지스트리의 기록 앱 이름(낡은 이름) → app key — 명령 길 notice 에서 갈래만 뽑을 때 */
const LABEL_APP: Record<string, string> = { 가계부: "ledger", 식사: "meal", 운동: "workout", 일기: "diary", 메모: "memo", 독서: "reading", 여행: "travel", 사진: "photos", "영상 글": "videos", 캘린더: "calendar" }; // i18n-ignore — core notice 의 한국어 앱 이름 읽기
/** 「가계부(…) · 식사(…)에 넣었어요」 → ["ledger","meal"] (명령 API 결과는 made 를 주지 않아서 — open-items) */
export function appsOfNotice(notice: string): string[] {
  const head = notice.split("에 넣었어요")[0] ?? ""; // i18n-ignore — core notice 의 한국어 앱 이름 읽기
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of head) {
    if (ch === "(") {
      if (depth === 0 && cur.trim()) out.push(cur.replace(/^\s*·\s*/, "").trim());
      depth++;
      cur = "";
    } else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) cur += ch;
  }
  return out.map((l) => LABEL_APP[l] ?? l);
}
const grainsLine = (apps: string[]): string => {
  const names = [...new Set(apps.map(grainOf))].sort((a, b) => GRAIN_ORDER.indexOf(a) - GRAIN_ORDER.indexOf(b)).map((g) => GRAIN_NAME[g]());
  return names.length ? tr("shell.savedTo", { names: names.join("·") }) : tr("shell.savedToRecords");
};

/**
 * 기록 한 줄 결과 → 영수증 「돈·먹은 것에 넣었어요」.
 * 서버 notice(「가계부(지출 12,000원 …) · 식사(…)에 넣었어요」)는 쓰지 않는다 — made 의 갈래(app)만 뽑아 화면에서 짓는다.
 */
export function lineReceipt(r: LineSendResult): LineOutcome {
  if (!r.ok) return { kind: "fail", text: tr("shell.lineNotUnderstood") };
  return { kind: "receipt", what: grainsLine(r.made.map((m) => m.app)), undo: { kind: "line", id: r.line.id }, open: "#/records/all/day" };
}

/**
 * 줄 하나 보내기. 네 길 가운데 하나로 가고 결과를 돌려준다(시키기는 고르기를 시작만 — 셈·후보는 DispatchFlow).
 * 예외는 그대로 던진다(로그인 만료 등) — 데스크가 「확인 필요」로 바꾼다.
 */
export async function routeLine(
  text: string,
  o: { intent: Intent; route: Route; projects: { id: string; name: string; archivedAt: string | null }[]; /** 한국 날짜(시험이 고정) */ today?: string; /** 한국 시각 HH:MM(시험이 고정) */ now?: string },
  deps: LineDeps = realDeps,
): Promise<LineOutcome | null> {
  const t = text.trim();
  if (!t) return null;
  const context: AskContext = askContext(o.route);
  // 1. 시키기
  const d = dispatchTarget(t, o.projects);
  if (d) return { kind: "dispatch", ...d };
  // 2. 말 명령 규칙(묻기 칩이어도 먼저 — 「내일 3시 치과」는 묻기 자리에서도 바로 넣는다).
  //    물음 꼴은 부르지 않는다(J5-1) — 묻는 말이 기록·할 일로 들어가지 않게. 답은 대화가 한다
  if (!isQuestion(t)) {
    let cmd: CommandOutcome | null = null;
    try {
      cmd = await deps.command(t);
    } catch (e) {
      // 명령 API 가 없거나 잠깐 실패하면 다음 길로(로그인 만료는 위로)
      if (e instanceof AuthError) throw e;
      cmd = null;
    }
    const fromCmd = cmd ? commandReceipt(cmd) : null;
    if (fromCmd) return fromCmd;
  }
  // 3. 적기·할 일
  //    물음 꼴인데 칩이 「적기」면 사람이 직접 고른 것(readIntent 는 물음 꼴에 묻기를 준다) — force 로 core 의 물음 가리기를 건너뛴다.
  //    core 도 물음 꼴이면 force 없이는 아무것도 만들지 않는다(둘째 겹 — 화면 규칙이 어긋나도 기록이 새지 않게)
  if (o.intent === "write") {
    const r = await (isQuestion(t) ? deps.recordLine(t, { force: true }) : deps.recordLine(t));
    // core 가 묻는 말로 돌려보냈으면(화면 규칙이 놓친 물음) 대화로 — 아무것도 만들지 않았다
    if (!r.ok && r.question) return toChat(t, context, deps);
    return lineReceipt(r);
  }
  if (o.intent === "todo") {
    const w = splitTodoWhen(t, o.today ?? kstToday(), o.now ?? (o.today ? undefined : kstNow()));
    const r = await deps.todo({ title: w.title, ...(w.dueDate ? { dueDate: w.dueDate } : {}), ...(w.dueTime ? { dueTime: w.dueTime } : {}) });
    return todoReceipt(w, r);
  }
  // 4. 대화
  return toChat(t, context, deps);
}

function toChat(text: string, context: AskContext, deps: LineDeps): LineOutcome {
  const open: ChatSheetOpen = { text, context, routed: true };
  deps.chat(open);
  return { kind: "chat", open };
}

/** 영수증 되돌리기 — 맞는 되돌리기 API 를 부른다. 결과 알림 글 */
export async function undoReceipt(u: Undo, api: Pick<typeof lineApi, "undoCommand" | "undoLine" | "undoTodo" | "undoPhoto"> = lineApi): Promise<string> {
  if (u.kind === "local") {
    u.run();
    return tr("shell.undone");
  }
  if (u.kind === "photo") {
    await api.undoPhoto(u.id);
    return tr("shell.photoRemoved");
  }
  if (u.kind === "command") return (await api.undoCommand(u.id)).notice || tr("shell.undone");
  if (u.kind === "line") {
    const r = await api.undoLine(u.id);
    return r.deleted > 0 ? tr("shell.undoneDeleted", { count: r.deleted }) : tr("shell.undone");
  }
  await api.undoTodo(u.id);
  return tr("shell.todoRemoved");
}

/** DispatchReply 를 시험이 쓰도록 다시 내보낸다 */
export type { DispatchReply };

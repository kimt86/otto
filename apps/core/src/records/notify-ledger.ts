// iPhone 알림 → 가계부 읽기 규칙(O-57 N6·N7). 모델을 부르지 않는 순수 함수와 같은 결제 찾기(SQL)만 둔다 — 넣기·되돌리기·모델은 notify-ledger-service.ts.
// i18n-ignore-file — 한국어 알림 원문 읽기(정규식·낱말 표)와 저장 값(결제 수단·범주 이름)뿐이라 영어판에서도 그대로 둔다
//
// 판정 차례(앱 이름으로 고르지 않고 내용으로 — 사용자 12-17 「모든 결제·이체 알림」):
//  1) 아는 꼴(정확도를 높이는 덧붙임 — 실제 알림 꼴을 보고 짬, 시험은 지어낸 값):
//     - 카드사 앱 꼴: 「<이름> 님, <카드> 승인 / <금액>원 일시불, MM/DD HH:MM / <가맹점> / 누적…」(취소는 승인 자리에 취소 — 가정)
//     - 토스 꼴: 제목 「<금액>원 결제 취소」(본 꼴)·「<금액>원 결제」(맞짝 가정), 본문 「<카드> | <가맹점> 잔액 …」
//     - 은행 꼴 ①(제목 출금·입금): 「<금액>원 <받는 곳> <통장 이름>(<끝자리>) / MM.DD HH:MM」
//     - 은행 꼴 ②(본문 머리 출금·입금): 「출금 <금액>원 <받는 곳> 잔액 <금액>원 / MM/DD HH:MM <계좌>」
//     - 승인 문자 꼴: 「[Web발신] [<카드>승인] <이름>(<끝자리>) MM/DD HH:MM (금액)<금액>원 <가맹점>」
//     - 결제 안내 메일: PG 「<가게>에서 [신용카드]결제하신 내역입니다」·간편결제 「결제하신 내역을 안내해드립니다」·쇼핑 「주문하신 내역」.
//       메일 알림은 본문 앞부분만 와서 금액이 없을 수 있다 → 금액이 없으면 줄을 만들지 않고 같은 때 줄의 가맹점 보강(hint)만.
//  2) 광고·혜택 거르기: (광고)·혜택·적립·캐시백·포인트·쿠폰·이벤트·청구·결제 예정·명세서·개인정보 이용내역 … → 버림(모델에 안 보냄).
//  3) 공통 꼴: 금액(잔액·누적 뺀 것) + 돈 움직임 말(승인·결제·출금·입금·이체·송금·취소) + 결제 알림 꼴 표시(날짜 시각·잔액·누적·일시불·
//     끝자리·카드·계좌·[Web발신]) 셋이 모두 있어야 결제 알림으로 본다. 셋 중 하나라도 없으면 버림 — 일반 대화(「5만원 보냈어」)는 모델에도 안 간다.
//     셋이 있고 금액 하나·가맹점·날짜 시각을 읽으면 확신(read), 아니면 unsure(→ light 모델 한 번 → 낮으면 후보함).
// 원천 순위(N7 겹침의 기준 줄): 카드사·은행 알림 4 > 승인 문자 3 > 간편결제 2 > PG·쇼핑 메일 1.
import type { DatabaseSync } from "node:sqlite";
import { localDay } from "@otto/shared/tz";
import { ledgerCategoryOf } from "./line-parse.ts";

export type MoneyOp = "spend" | "cancel" | "income" | "transfer";
export type MoneySource = "card" | "sms" | "pay" | "mail";
export const SOURCE_RANK: Record<MoneySource, number> = { card: 4, sms: 3, pay: 2, mail: 1 };

export interface MoneyRead {
  op: MoneyOp;
  /** 원. 메일 hint 는 null */
  amount: number | null;
  merchant: string;
  /** 결제 수단(카드·통장 이름 — 알림 글에서) */
  method: string;
  /** 결제 날짜(주인 시간대 YYYY-MM-DD) */
  date: string;
  /** 결제 시각 HH:MM(글에 있으면) */
  time: string | null;
  source: MoneySource;
  /** 맞은 규칙 이름(결과 칸·시험) */
  rule: string;
  /** 이체일 때 어디로(범주) */
  to?: string;
}

export type ReadOutcome =
  | { status: "read"; read: MoneyRead }
  /** 금액 없는 결제 안내 메일 — 줄을 만들지 않고 같은 때 줄의 가맹점 보강만 */
  | { status: "hint"; read: MoneyRead }
  | { status: "ignore"; why: string }
  /** 결제 알림 같지만 규칙이 확신하지 못함 → 모델 */
  | { status: "unsure" };

export interface NotifyText {
  app: string;
  title: string;
  subtitle: string;
  body: string;
  /** ISO */
  receivedAt: string;
}

const AMT = String.raw`(\d{1,3}(?:,\d{3})+|\d+)`;
const num = (s: string) => Number(s.replace(/,/g, ""));
const clean = (s: string) => s.replace(/\r/g, "").replace(/[ \t]+/g, " ");
const trimName = (s: string) => s.replace(/^[\s,.:·|-]+|[\s,.:·|-]+$/g, "").trim();

/** 광고·혜택·청구 안내(결제 아님) */
export const NOT_PAYMENT = /\(광고\)|\[광고\]|혜택|적립|캐시백|포인트|쿠폰|이벤트|당첨|추첨|청구\s*(금액|예정|서)|결제\s*예정|결제일|명세서|개인정보|이용\s*내역\s*안내|이용대금|연체|대출|금리|한도\s*(상향|안내|변경)|지원금|장려금|받아\s*가세요|드려요|알려\s*드려요/;
/** 광고·개인정보 안내(메일 결제 꼴보다 먼저 거름) */
const AD = /\(광고\)|\[광고\]|개인정보|이용\s*내역\s*안내/;
/** 돈 움직임 말 */
const MOVE = /승인|결제|출금|입금|이체|송금|취소|사용/;
/** 결제 알림 꼴 표시(일반 대화와 가름) */
const STRUCTURE = /\d{1,2}[/.]\d{1,2}\s+\d{1,2}:\d{2}|잔액|누적|일시불|\d+\s*개월|\(\d{3,4}\)|\*{2,}|\[Web발신\]|카드|계좌|체크/i;
/** 금액에서 뺄 것: 잔액·누적·한도 */
const SIDE_AMOUNT = new RegExp(String.raw`(잔액|누적|잔여|한도|사용\s*가능)\s*:?\s*${AMT}\s*원`, "g");

/** MM/DD(또는 MM.DD) → 받은 때의 해(받은 날보다 이틀 넘게 뒤면 지난해 — 12/31 결제를 1/1 에 받은 경우) */
export function dateFrom(mm: string, dd: string, receivedAt: string): string {
  const got = localDay(Date.parse(receivedAt));
  let y = Number(got.slice(0, 4));
  const pad = (n: string) => n.padStart(2, "0");
  let d = `${y}-${pad(mm)}-${pad(dd)}`;
  if (Date.parse(`${d}T00:00:00Z`) - Date.parse(`${got}T00:00:00Z`) > 2 * 86_400_000) d = `${--y}-${pad(mm)}-${pad(dd)}`;
  return d;
}
const hm = (h: string, m: string) => `${h.padStart(2, "0")}:${m}`;

/** 출금 받는 곳이 내 돈 옮김(카드 대금·적금·예금·증권)이면 이체 — line-parse H4-2 와 같은 뜻. 사람·가게로 보낸 것은 지출 */
export function transferTo(counterparty: string): string | null {
  if (/카드\s*(값|대금)|카드$/.test(counterparty)) return "신용카드";
  if (/적금/.test(counterparty)) return "적금";
  if (/예금/.test(counterparty)) return "예금";
  if (/저축|저금/.test(counterparty)) return "저축";
  if (/증권|투자/.test(counterparty)) return "투자 계좌";
  return null;
}

function bankOp(word: string, counterparty: string): { op: MoneyOp; to?: string } {
  if (word === "입금") return { op: "income" };
  const to = transferTo(counterparty);
  return to ? { op: "transfer", to } : { op: "spend" };
}

function base(n: NotifyText) {
  return { date: localDay(Date.parse(n.receivedAt)), time: null as string | null };
}

// ── 아는 꼴 ─────────────────────────────

/** 카드사 앱 꼴(이름 님, 카드 승인 / 금액 일시불, 날짜 / 가맹점 / 누적) */
function cardAppForm(n: NotifyText, text: string): ReadOutcome | null {
  const m = new RegExp(String.raw`^(?:[^\n]*?님,\s*)?([^\n]+?)\s*(승인\s*취소|승인취소|취소|승인)\s*\n\s*${AMT}원\s*(일시불|\d+\s*개월)?[^\n]*?(\d{1,2})/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*\n\s*([^\n]+?)\s*(?:\n|$)`).exec(n.body.replace(/\r/g, "").trim());
  if (!m) return null;
  const merchant = trimName(m[9]!);
  if (!merchant || /^누적/.test(merchant)) return null;
  return {
    status: "read",
    read: { op: /취소/.test(m[2]!) ? "cancel" : "spend", amount: num(m[3]!), merchant, method: trimName(m[1]!), date: dateFrom(m[5]!, m[6]!, n.receivedAt), time: hm(m[7]!, m[8]!), source: "card", rule: "card-app" },
  };
}

/** 토스 꼴: 제목 「N원 결제 (취소)」, 본문 「카드 | 가맹점 잔액 …」. 토스뱅크 카드면 카드사 알림, 다른 카드를 알리면 간편결제 순위 */
function tossForm(n: NotifyText, _text: string): ReadOutcome | null {
  const t = new RegExp(String.raw`^${AMT}원\s*결제\s*(취소)?$`).exec(clean(n.title).trim());
  if (!t) return null;
  const b = /^([^|\n]+?)\s*\|\s*([^\n]+?)(?:\s+잔액\s*[\d,]+\s*원)?\s*$/.exec(clean(n.body).trim());
  if (!b) return null;
  const method = trimName(b[1]!);
  const merchant = trimName(b[2]!);
  if (!merchant) return null;
  return { status: "read", read: { op: t[2] ? "cancel" : "spend", amount: num(t[1]!), merchant, method, ...base(n), source: /토스/.test(method) ? "card" : "pay", rule: "toss" } };
}

/** 은행 꼴 ①: 제목 출금·입금, 본문 「N원 받는곳 통장이름(끝자리) / MM.DD HH:MM」 */
function bankTitleForm(n: NotifyText, _text: string): ReadOutcome | null {
  const w = /^(출금|입금)$/.exec(clean(n.title).trim());
  if (!w) return null;
  const m = new RegExp(String.raw`^${AMT}원\s+(.+)\s+([^\s(]+)\(\d{2,6}\)\s*\n\s*(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})`).exec(clean(n.body).trim());
  if (!m) return null;
  const who = trimName(m[2]!);
  const bank = n.app.trim().split(/\s+/)[0] ?? "";
  return { status: "read", read: { ...bankOp(w[1]!, who), amount: num(m[1]!), merchant: who, method: `${bank} ${m[3]}`.trim(), date: dateFrom(m[4]!, m[5]!, n.receivedAt), time: hm(m[6]!, m[7]!), source: "card", rule: "bank-title" } };
}

/** 은행 꼴 ②: 본문 「출금 N원 받는곳 잔액 N원 / MM/DD HH:MM 계좌」 */
function bankLineForm(n: NotifyText, _text: string): ReadOutcome | null {
  const m = new RegExp(String.raw`^(출금|입금)\s+${AMT}원\s+(.+?)\s+잔액\s*[\d,]+\s*원\s*\n\s*(\d{1,2})/(\d{1,2})\s+(\d{1,2}):(\d{2})`).exec(clean(n.body).trim());
  if (!m) return null;
  const who = trimName(m[3]!);
  return { status: "read", read: { ...bankOp(m[1]!, who), amount: num(m[2]!), merchant: who, method: n.app.trim() || "은행 통장", date: dateFrom(m[4]!, m[5]!, n.receivedAt), time: hm(m[6]!, m[7]!), source: "card", rule: "bank-line" } };
}

/** 승인 문자 꼴: 「[Web발신] [카드승인] 이름(끝자리) MM/DD HH:MM (금액)N원 가맹점」 */
function smsForm(n: NotifyText, text: string): ReadOutcome | null {
  const m = new RegExp(String.raw`\[([^\]\n]{1,20}?)\s*(승인\s*취소|승인취소|취소|승인)\]\s*[^\n]*?(\d{1,2})/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*(?:\(금액\))?\s*${AMT}\s*원\s*(?:일시불|\d+\s*개월)?\s*([^\n]*)`).exec(text);
  if (!m) return null;
  const merchant = trimName(m[8]!.replace(SIDE_AMOUNT, "").replace(/누적.*$/, ""));
  if (!merchant) return null;
  return { status: "read", read: { op: /취소/.test(m[2]!) ? "cancel" : "spend", amount: num(m[7]!), merchant, method: trimName(m[1]!), date: dateFrom(m[3]!, m[4]!, n.receivedAt), time: hm(m[5]!, m[6]!), source: "sms", rule: "sms" } };
}

/** 금액(잔액·누적 뺀 것) 하나면 그 값, 없거나 여럿이면 null·NaN */
function oneAmount(text: string): number | null {
  const found = [...text.replace(SIDE_AMOUNT, " ").matchAll(new RegExp(String.raw`(?:\(금액\)|₩\s*)?${AMT}\s*원`, "g"))].map((m) => num(m[1]!));
  const uniq = [...new Set(found)];
  if (!uniq.length) return null;
  return uniq.length === 1 ? uniq[0]! : NaN;
}

/** 결제 안내 메일(PG·간편결제·쇼핑) */
function mailForm(n: NotifyText, text: string): ReadOutcome | null {
  const pg = /([^\n\]]{1,30}?)에서\s*\[([^\]]{1,10})\]\s*결제하신\s*내역/.exec(text);
  const easy = /결제하신\s*내역을\s*안내/.test(text);
  const order = /주문하신\s*내역/.test(text);
  if (!pg && !easy && !order) return null;
  const amount = oneAmount(text);
  let merchant = pg ? trimName(pg[1]!) : "";
  let method = pg ? trimName(pg[2]!) : "";
  let source: MoneySource = "mail";
  if (easy && !pg) {
    const pay = /(네이버\s*페이|카카오\s*페이|삼성\s*페이|페이코|토스\s*페이|[가-힣A-Za-z]+페이)/.exec(text);
    method = pay ? pay[1]!.replace(/\s+/g, "") : "";
    source = "pay";
  }
  if (!merchant && order) {
    // 쇼핑 주문 메일: 보낸 곳(제목 줄)이 짧으면 그것을 가게로
    const who = trimName(clean(n.title));
    if (who && who.length <= 20 && !/내역|주문|결제/.test(who)) merchant = who;
  }
  const read: MoneyRead = { op: "spend", amount: Number.isFinite(amount) ? amount : null, merchant, method, ...base(n), source, rule: pg ? "mail-pg" : easy ? "mail-pay" : "mail-order" };
  if (read.amount === null) return merchant ? { status: "hint", read } : { status: "ignore", why: "mail-no-amount" };
  return { status: "read", read };
}

/** 공통 꼴: 금액 하나 + 움직임 말 + 날짜 시각 + 가맹점 */
function commonForm(n: NotifyText, text: string): ReadOutcome {
  const amount = oneAmount(text);
  if (amount === null || !MOVE.test(text) || !STRUCTURE.test(text)) return { status: "ignore", why: "not-payment" };
  if (Number.isNaN(amount)) return { status: "unsure" };
  const op: MoneyOp = /취소/.test(text) ? "cancel" : /입금|받았|들어왔/.test(text) ? "income" : "spend";
  const dt = /(\d{1,2})[/.](\d{1,2})\s+(\d{1,2}):(\d{2})/.exec(text);
  if (!dt) return { status: "unsure" };
  // 가맹점: 알려진 조각을 지운 뒤 남은 마지막 줄
  const rest = text
    .replace(SIDE_AMOUNT, " ")
    .replace(/\[Web발신\]/gi, " ")
    .replace(/[^\n]*?님,?/g, " ")
    .replace(new RegExp(String.raw`(?:\(금액\))?${AMT}\s*원`, "g"), " ")
    .replace(/\d{1,2}[/.]\d{1,2}\s+\d{1,2}:\d{2}/g, " ")
    .replace(/\(?\d{3,6}\)?|\*+[\d*-]*|[\d-]*\*+/g, " ")
    .replace(/\S*(승인|결제|취소|출금|입금|이체|송금|일시불|개월|카드|체크|신용|은행|뱅크|계좌|사용)\S*/g, " ");
  const lines = rest.split("\n").map(trimName).filter((l) => /[가-힣A-Za-z]/.test(l));
  const merchant = lines.at(-1) ?? "";
  if (!merchant || merchant.length > 30) return { status: "unsure" };
  const card = /([가-힣A-Za-z]+(?:카드|체크|뱅크|은행|페이))/.exec(text);
  const app = n.app;
  const source: MoneySource = /메일|mail/i.test(app) ? "mail" : /메시지|문자|message/i.test(app) || /\[Web발신\]/i.test(text) ? "sms" : /페이|pay/i.test(app) ? "pay" : "card";
  const word = /출금|이체|송금/.exec(text);
  const moved = op === "spend" && word ? bankOp("출금", merchant) : { op };
  return {
    status: "read",
    read: { ...moved, amount, merchant, method: card?.[1] ?? app.trim(), date: dateFrom(dt[1]!, dt[2]!, n.receivedAt), time: hm(dt[3]!, dt[4]!), source, rule: "common" },
  };
}

/** 알림 하나 읽기 */
export function readNotification(n: NotifyText): ReadOutcome {
  const text = clean([n.title, n.subtitle, n.body].filter(Boolean).join("\n")).trim();
  for (const f of [cardAppForm, tossForm, bankTitleForm, bankLineForm, smsForm]) {
    const r = f(n, text);
    if (r) return r;
  }
  if (AD.test(text)) return { status: "ignore", why: "ad" };
  const mail = mailForm(n, text);
  if (mail) return mail;
  if (NOT_PAYMENT.test(text)) return { status: "ignore", why: "promo" };
  return commonForm(n, text);
}

/** 가계부 줄 칸(규칙이 읽은 것 → rec_ledger). 취소는 줄을 만들지 않는다 */
export function ledgerFields(r: MoneyRead): Record<string, unknown> {
  const kind = r.op === "income" ? "income" : r.op === "transfer" ? "transfer" : "expense";
  const category = r.op === "transfer" ? r.to : r.op === "income" ? "기타 수입" : ledgerCategoryOf(r.merchant);
  return {
    date: r.date,
    kind,
    amount: r.amount,
    ...(category ? { category } : {}),
    ...(r.method ? { method: r.method } : {}),
    ...(r.merchant ? { memo: r.merchant } : {}),
  };
}

// ── 같은 결제 찾기(N7) ─────────────────────────────

/** 가맹점 이름 맞추기용: 빈칸·괄호·(주)·지점 꼬리 뗌 */
export function merchantKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(주\)|주식회사|㈜/g, "")
    .replace(/[\s()[\]·.,_-]/g, "")
    .replace(/(본점|지점|[가-힣]{1,6}점)$/, "");
}

/** 가맹점이 비슷한가 — 한쪽이 다른 쪽을 품거나 앞 두 글자가 같다. 한쪽이 비면 비슷한 것으로 */
export function similarMerchant(a: string, b: string): boolean {
  const x = merchantKey(a);
  const y = merchantKey(b);
  if (!x || !y) return true;
  return x.includes(y) || y.includes(x) || (x.length >= 2 && y.length >= 2 && x.slice(0, 2) === y.slice(0, 2));
}

/** 겹침으로 보는 받은 시각 차이 — 앱 알림·문자끼리 3분, 메일이 끼면 15분(메일은 늦게 온다) */
export const OVERLAP_MS = 3 * 60_000;
export const OVERLAP_MAIL_MS = 15 * 60_000;

/**
 * 손·말로 적은 같은 지출(ext_id 없음) 찾기 — 운동 findWorkoutTwin 과 같은 뜻.
 * 같은 날·같은 금액·지출. 하나면 그 줄, 여럿이면 내용(memo)이 가맹점과 비슷한 것이 딱 하나일 때만. 못 고르면 null.
 */
export function findManualLedgerTwin(db: DatabaseSync, probe: { date: string; amount: number; merchant: string }): number | null {
  const rows = db
    .prepare("SELECT id, memo FROM rec_ledger WHERE date = ? AND amount = ? AND kind = 'expense' AND currency = 'KRW' AND ext_id IS NULL ORDER BY id")
    .all(probe.date, probe.amount) as { id: number; memo: string }[];
  if (rows.length <= 1) return rows[0]?.id ?? null;
  const fit = rows.filter((r) => r.memo && probe.merchant && similarMerchant(r.memo, probe.merchant) && merchantKey(r.memo) !== "");
  return fit.length === 1 ? fit[0]!.id : null;
}

/**
 * 반대 방향(한 줄 갈라 넣기): 알림이 먼저 넣은 같은 지출(ext_id notify:, 아직 손으로 적은 줄과 맞추지 않은 것) 찾기.
 * 같은 날·같은 금액·지출. 하나면 그 줄, 여럿이면 memo 가 비슷한 것이 딱 하나일 때만.
 */
export function findNotifyLedgerTwin(db: DatabaseSync, probe: { date: string; amount: number; memo?: string }): number | null {
  const rows = db
    .prepare(
      `SELECT id, memo FROM rec_ledger WHERE date = ? AND amount = ? AND kind = 'expense' AND currency = 'KRW' AND ext_id LIKE 'notify:%' AND source_line_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM record_lines l, json_each(CASE WHEN json_valid(l.parsed_json) THEN l.parsed_json ELSE '{}' END, '$.matched') m
                          WHERE l.status = 'applied' AND json_extract(m.value, '$.app') = 'ledger' AND json_extract(m.value, '$.id') = rec_ledger.id)
       ORDER BY id`,
    )
    .all(probe.date, probe.amount) as { id: number; memo: string }[];
  if (rows.length <= 1) return rows[0]?.id ?? null;
  const fit = rows.filter((r) => probe.memo && similarMerchant(r.memo, probe.memo) && merchantKey(probe.memo) !== "");
  return fit.length === 1 ? fit[0]!.id : null;
}

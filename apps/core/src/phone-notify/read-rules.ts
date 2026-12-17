// iPhone 알림 읽기 규칙(O-65 P0) — 모델 없이 알림 하나를 「누가·어디서·무엇을」로 읽는다.
// i18n-ignore-file — 한국어 알림 원문을 읽는 정규식·낱말 표뿐이다(화면 글 없음)
//
// 차례:
//  1) 결제·이체는 가계부 읽기(N6~N8, records/notify-ledger*)가 이미 판정했다 — 그 결과(result)를 그대로 쓴다(다시 가르지 않는다).
//     ledger:* · candidate:* · undone:* · ignored:mail-no-amount → pay. 그 밖의 ignored:* 만 아래 규칙으로 간다.
//  2) 보안(로그인 시도·새 기기·접근 토큰 발급) → security, 광고(「(광고)」·수신 거부) → ad, 개인정보 이용내역 → notice. 셋은 모델에 안 간다.
//  3) 회사·가게가 보낸 것(메일·문자 [Web발신]·카카오톡 알림톡 「[이름]」)의 혜택·할인 → ad.
//  4) 구독·만료(체험 종료·자동 갱신·서비스 종료·만기) → expiry + 날짜(읽히면).
//  5) 사람이 보낸 대화(카카오톡·Google Chat·문자): 약속 말 → meeting, 부탁 말 → request, 물음 → chat(나에게 묻나), 짧은 맞장구 → chat(끝).
//  6) 그 밖: 메일 → notice, 회사 알림 → notice, 앱 → other.
// settled = 규칙으로 끝(모델에 안 감). 아니면 두뇌가 있을 때 light 모델이 같은 방 묶음으로 다시 읽는다(read-model.ts).
import { localDay } from "@otto/shared/tz";
import { whenFromText } from "../candidates/store.ts";
import { maskNumbers } from "../mask.ts";

export const READ_KINDS = ["pay", "request", "meeting", "chat", "notice", "ad", "security", "expiry", "other"] as const;
export type ReadKind = (typeof READ_KINDS)[number];

/** 알림이 온 길 */
export type Channel = "chat" | "mail" | "sms" | "app";

export interface NotifyLike {
  app: string;
  title: string;
  subtitle: string;
  body: string;
  receivedAt: string;
  result: string | null;
}

export interface RoomOf {
  app: string;
  /** 방 열쇠(앱 안에서 하나) */
  key: string;
  /** 보이는 이름 */
  name: string;
  isGroup: boolean;
  /** 보낸 이(방 안의 사람 — 1:1 이면 방 이름과 같음) */
  sender: string;
  channel: Channel;
  /** 사람이 보낸 대화인가(회사 알림톡·광고 문자·봇이 아님) */
  person: boolean;
}

export interface RuleRead {
  kind: ReadKind;
  asksMe: boolean;
  dueDate: string | null;
  dueTime: string | null;
  amount: number | null;
  summary: string;
  /** 규칙으로 끝(모델에 안 감) */
  settled: boolean;
}

/** 보이지 않는 글자·겹친 빈칸 걷기(Google Chat 제목에 폭 없는 빈칸이 낀다) */
export const clean = (s: string) => s.replace(/[​-‍⁠﻿]/g, "").replace(/[ \t]+/g, " ").trim();

const KAKAO = /카카오톡|kakao/i;
const MAIL = /메일|mail|outlook/i;
const SMS = /^(메시지|문자|messages?)$/i;
/** 카카오톡 회사 계정·시스템 줄 */
const KAKAO_SYSTEM = /^(메일 알리미|메시지 공유 완료|카카오톡|카카오페이|카카오뱅크)$/;
/** 회사가 보낸 글 표시: 「[이름] …」으로 시작, 가린 이름 「김*수님」, 고객님·회원님 */
const BUSINESS_BODY = /^\s*[[【]|[가-힣]\*[가-힣]{0,2}\s?(님|고객)|고객님|회원님|\[Web발신\]/;
/** 봇·앱이 보낸 Google Chat(이름에 「(앱)」·「(App)」) */
const BOT_SENDER = /\((앱|App|Bot)\)|bot$/i;

/** 앱·제목·부제·본문 → 방 */
export function roomOf(n: Pick<NotifyLike, "app" | "title" | "subtitle" | "body">): RoomOf {
  const app = clean(n.app) || "?";
  const title = clean(n.title);
  const subtitle = clean(n.subtitle);
  const body = clean(n.body);
  if (KAKAO.test(app)) {
    if (subtitle) return { app, key: subtitle, name: subtitle, isGroup: true, sender: title, channel: "chat", person: true };
    const who = title || app;
    const business = KAKAO_SYSTEM.test(who) || BUSINESS_BODY.test(body) || /개인정보|안내$/.test(who);
    return { app, key: who, name: who, isGroup: false, sender: who, channel: "chat", person: !business };
  }
  // Gmail 앱의 Google Chat: 「보낸 이 • 공간 • 방」·「보낸 이 • 채팅」
  if (/ • /.test(title)) {
    const parts = title.split(" • ").map((x) => x.trim());
    const sender = parts[0] ?? "";
    const at = parts.indexOf("공간");
    const bot = BOT_SENDER.test(sender);
    if (at >= 0 && parts.length > at + 1) {
      const room = parts.slice(at + 1).join(" • ");
      return { app, key: `space:${room}`, name: room, isGroup: true, sender, channel: "chat", person: !bot };
    }
    return { app, key: `dm:${sender}`, name: sender, isGroup: false, sender, channel: "chat", person: !bot };
  }
  if (MAIL.test(app)) {
    // 메일: 제목 = 보낸 이(Gmail). 네이버 메일처럼 제목이 비면 앱 하나가 방
    if (title) return { app, key: `mail:${title}`, name: title, isGroup: false, sender: title, channel: "mail", person: false };
    return { app, key: app, name: app, isGroup: false, sender: "", channel: "mail", person: false };
  }
  if (SMS.test(app)) {
    const who = title || app;
    return { app, key: who, name: who, isGroup: !!subtitle, sender: who, channel: "sms", person: !/\[Web발신\]/.test(body) && !/^[+\d\s-]{7,}$/.test(who) };
  }
  return { app, key: app, name: app, isGroup: false, sender: title, channel: "app", person: false };
}

// ── 낱말 표 ─────────────────────────────

const SECURITY = /로그인.{0,4}시도|본인인지\s*확인|새로운?\s*기기|새\s*기기에서|비밀번호.{0,6}(변경|재설정)|접근\s*토큰.{0,10}발급|보안\s*경고|해외\s*로그인|sign[- ]?in attempt|new sign[- ]?in|security alert|suspicious (activity|sign)/i;
const AD_STRONG = /\(광고\)|\[광고\]|광고성\s*정보|수신\s*거부|무료\s*거부|unsubscribe/i;
const PRIVACY = /개인정보.{0,14}(이용|제공).{0,14}(내역|통지|안내)/;
const PROMO = /할인|특가|세일|쿠폰|혜택|적립|캐시백|포인트|이벤트|당첨|무료\s*배송|lowest price|% off|\bsale\b|\bfree\b|\bdeal\b|\boffer\b|discount|newsletter|webinar|웨비나|신상품|구독자 전용/i;
const EXPIRY = /만료|만기|체험.{0,4}(종료|끝)|구독.{0,8}(갱신|종료|해지|만료)|자동\s*(갱신|연장)|정기\s*결제|서비스\s*종료|종료\s*예정|sunset|trial (ends|ending|expires)|subscription (ends|renews|expires)|expir(es|ing|ation)|renews? on|will be (discontinued|shut down)/i;
const REQUEST = /결재.{0,6}(부탁|요청|바랍)|회신.{0,6}(요청|부탁|바랍|주)|확인.{0,4}(부탁|요청|바랍|해\s*주|해주)|검토.{0,6}(부탁|요청|바랍)|(?<!잘\s?)부탁\s*드(립|려)|요청\s*드(립|려)|해\s*주(세요|시기|실\s*수|시면|셨으면)|주시기\s*바랍|(금일|오늘|내일|이번\s*주)\s*(중|까지)|까지\s*(회신|제출|확인|보내)|please (review|approve|confirm|reply|respond)|action required/i;
const MEET_WHEN = /오늘|내일|모레|이번\s*주|다음\s*주|담주|주말|[월화수목금토일]요일|[월화수목금토일]욜|\d{1,2}\s*시|\d{1,2}:\d{2}|점심|저녁|아침|\d{1,2}월\s*\d{1,2}일|\d{1,2}\/\d{1,2}/;
const MEET_ASK = /어때|같이|함께|어떠|가능|괜찮|만나|만날|보자|볼까|봐요|봬요|뵙|약속|미팅|회의|모임|식사|밥\s*(먹|한\s*번)|커피|한\s*잔|시간\s*(있|돼|되|괜)|일정/;
const QUESTION = /[?？]|(나요|까요|가요|니|냐|어때|할래|있어|됐어|했어|인가요|셨나요|실래요|하죠)[\s.!~ㅎㅋ]*$/;
const MENTION_ALL = /@(모두|all|everyone|channel)|여러분/i;
const TRIVIAL = /^(이모티콘|사진|동영상|파일|첨부\s*파일|음성\s*메시지)(을|를)?\s*(보냈습니다|보냄)\.?$|^[ㅋㅎㅠㅜ!~.?\s^]+$/;
/** 카카오톡 방 놀이(사다리·뽑기·포춘쿠키)가 남긴 줄 */
const ROOM_GAME = /(게임|뽑기)\s*시작!|게임 결과는|포춘쿠키 메시지|나의 결과는/;
/** 인사·맞장구(짧으면 대화로 끝) */
const PLEASANTRY = /^(감사|고맙|환영|축하|수고|잘\s*부탁|안녕|넵|네[!~.\s]|좋아요|ㅇㅋ|오케이|확인했|알겠)/;
/** 공지 머리표(메일 제목·본문 앞) */
const NOTICE_TAG = /\[(공지|보안\s*공지|인사\s*발령|안내|알림|Notice)\]/i;

/** 결제 판정 결과(가계부 읽기)를 그대로 쓰는 것 */
export function payFromLedger(result: string | null): boolean {
  if (!result) return false;
  return /^(ledger|candidate|undone):/.test(result) || result === "ignored:mail-no-amount";
}

/** 한 줄 요약(규칙): 본문(없으면 부제·제목) 앞 60자, 카드번호 꼴 가림 */
export function ruleSummary(n: Pick<NotifyLike, "title" | "subtitle" | "body">): string {
  const s = clean([n.body, n.subtitle, n.title].find((x) => clean(x)) ?? "").replace(/\s+/g, " ");
  const m = maskNumbers(s);
  return m.length > 60 ? `${m.slice(0, 60)}…` : m;
}

const addDaysTo = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
const okDay = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null);

/** 만료 안내의 날짜: 적힌 날짜(2027.01.05 · 1월 5일 · 1/5) 또는 남은 날(7일 후 · in 7 days · 7 days left · D-7 · 2 weeks left). 받은 날보다 앞이면 버림 */
export function expiryDate(text: string, receivedAt: string): string | null {
  const today = localDay(Date.parse(receivedAt));
  const year = Number(today.slice(0, 4));
  const found: string[] = [];
  for (const m of text.matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g)) {
    const d = okDay(Number(m[1]), Number(m[2]), Number(m[3]));
    if (d) found.push(d);
  }
  if (!found.length)
    for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\s*(?:월\s*(\d{1,2})\s*일|\/(\d{1,2})(?![\d/]))/g)) {
      const mm = Number(m[1]);
      const dd = Number(m[2] ?? m[3]);
      let d = okDay(year, mm, dd);
      if (d && d < today) d = okDay(year + 1, mm, dd);
      if (d) found.push(d);
    }
  const rel =
    /(\d{1,3})\s*일\s*(후|뒤|남|이내|안에)/.exec(text) ??
    /in\s+(\d{1,3})\s+days?/i.exec(text) ??
    /(\d{1,3})\s+days?\s+(left|remaining)/i.exec(text) ??
    /D\s*-\s*(\d{1,3})(?!\d)/.exec(text);
  if (rel) found.push(addDaysTo(today, Number(rel[1])));
  const weeks = /(\d{1,2})\s+weeks?\s+(left|remaining)|in\s+(\d{1,2})\s+weeks?/i.exec(text);
  if (weeks) found.push(addDaysTo(today, 7 * Number(weeks[1] ?? weeks[3])));
  return found.filter((d) => d >= today).sort()[0] ?? null;
}

/** 부탁·약속 글의 기한(「금일까지」·「내일 7시」·「금요일」) — 받은 때 기준 */
export function dueOf(text: string, receivedAt: string): { date: string; time: string | null } | null {
  const s = text.replace(/금일/g, "오늘").replace(/익일/g, "내일");
  return whenFromText(s, Date.parse(receivedAt));
}

export interface RuleOptions {
  /** 주인 이름(단톡방에서 나를 부른 말 가르기) */
  ownerName?: string;
  /** 가계부 줄 금액 찾기(결과 ledger:<op>:<줄>) */
  ledgerAmount?: (lineId: number) => number | null;
}

/** 알림 하나 → 규칙 읽기 */
export function ruleRead(n: NotifyLike, room: RoomOf, o: RuleOptions = {}): RuleRead {
  const summary = ruleSummary(n);
  const base = { asksMe: false, dueDate: null, dueTime: null, amount: null, summary } as const;
  if (payFromLedger(n.result)) {
    const line = /^ledger:[a-z-]+:(\d+)/.exec(n.result ?? "");
    const amount = line && o.ledgerAmount ? o.ledgerAmount(Number(line[1])) : null;
    return { ...base, kind: "pay", amount, settled: true };
  }
  const title = clean(n.title);
  const body = clean(n.body);
  const text = [title, clean(n.subtitle), body].filter(Boolean).join("\n");
  if (SECURITY.test(text)) return { ...base, kind: "security", settled: true };
  if (AD_STRONG.test(text)) return { ...base, kind: "ad", settled: true };
  if (PRIVACY.test(text)) return { ...base, kind: "notice", settled: true };
  if (!room.person && (n.result === "ignored:promo" || PROMO.test(text)) && !EXPIRY.test(text)) return { ...base, kind: "ad", settled: true };
  if (EXPIRY.test(text) && !room.isGroup) {
    const due = expiryDate(text, n.receivedAt);
    return { ...base, kind: "expiry", dueDate: due, settled: !!due };
  }
  if (room.channel === "chat" && !room.person) return { ...base, kind: "notice", settled: true };
  const owner = o.ownerName?.trim();
  const callsMe = !room.isGroup || MENTION_ALL.test(text) || (!!owner && owner !== "사용자" && text.includes(owner));
  if (room.person) {
    if (TRIVIAL.test(body) || ROOM_GAME.test(body) || (body.length <= 24 && PLEASANTRY.test(body) && !QUESTION.test(body)) || (body.length <= 12 && !QUESTION.test(body) && !REQUEST.test(body) && !(MEET_WHEN.test(body) && MEET_ASK.test(body)))) return { ...base, kind: "chat", settled: true };
    if (MEET_WHEN.test(body) && MEET_ASK.test(body)) {
      const due = dueOf(body, n.receivedAt);
      return { ...base, kind: "meeting", asksMe: callsMe, dueDate: due?.date ?? null, dueTime: due?.time ?? null, settled: false };
    }
    if (REQUEST.test(text)) {
      const due = dueOf(text, n.receivedAt);
      return { ...base, kind: "request", asksMe: callsMe, dueDate: due?.date ?? null, dueTime: due?.time ?? null, settled: false };
    }
    return { ...base, kind: "chat", asksMe: callsMe && QUESTION.test(body), settled: false };
  }
  if (room.channel === "mail") {
    if (REQUEST.test(text) && !NOTICE_TAG.test(text)) {
      const due = dueOf(text, n.receivedAt);
      return { ...base, kind: "request", asksMe: true, dueDate: due?.date ?? null, dueTime: due?.time ?? null, settled: false };
    }
    return { ...base, kind: "notice", settled: false };
  }
  if (room.channel === "sms") return { ...base, kind: "notice", settled: true };
  return { ...base, kind: "other", settled: true };
}

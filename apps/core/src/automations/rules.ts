// 자동화(O-116)의 셈만 모은 곳(바깥을 부르지 않음): 예약 문자 읽기, 정오 셈, 참석 세기, 코치 답 꼴 검사.
// i18n-ignore-file — 문자·모델 답을 읽는 규칙
import { zonedMs } from "@otto/shared/tz";
import type { CoachItem, CoachKind, Meetup } from "./types.ts";

export const TZ = "Asia/Seoul";
/** 결제 문자를 기다리는 시간 — 결제하지 않은 예약은 한 시간쯤 뒤 저절로 취소된다 */
export const PAY_WAIT_MS = 60 * 60_000;
export const MIN_ATTEND = 2;
/** 처음 카드로 묻는 기간 */
export const TRIAL_MS = 14 * 86_400_000;

export interface Booking {
  date: string;
  start: string;
  end: string;
  court: string;
  indoor: boolean;
  /** 결제 뒤에 오는 문자인가(앞에 「[실외]테니스/」 가 없는 것) */
  paid: boolean;
}

const BOOKED = /부산시설공단-(\[(?:실외|실내)\][^/\n]*\/)?(실외|실내)테니스장\(([^)\n]{1,20})\)\s*(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}:\d{2})\s*~\s*(\d{2}:\d{2})\s*예약이 완료/;

export function parseBooking(n: { app: string; title: string; body: string }): Booking | null {
  if (n.app !== "메시지" || !n.title.includes("스포원")) return null;
  const m = BOOKED.exec(n.body);
  if (!m) return null;
  const date = `${m[4]}-${m[5]}-${m[6]}`;
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || m[7]! >= m[8]!) return null;
  return { date, start: m[7]!, end: m[8]!, court: m[3]!.trim(), indoor: m[2] === "실내", paid: !m[1] };
}
export const isRefundSms = (n: { app: string; title: string; body: string }) => n.app === "메시지" && n.title.includes("스포원") && /대관 결제취소가 처리완료/.test(n.body);
export const isCourtPayment = (n: { app: string; title: string; body: string }) => n.app === "토스" && /^[\d,]+원 결제$/.test(n.title.trim()) && n.body.includes("부산시설공단");

export const weekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
export const meetupId = (b: { date: string; start: string; end: string }) => `${b.date}_${b.start}_${b.end}`;
export const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
export const startMs = (m: Pick<Meetup, "date" | "start">) => zonedMs(m.date, m.start, TZ);
/** 참석을 세는 때: 하루 전 정오 */
export const checkMs = (m: Pick<Meetup, "date">) => zonedMs(dayBefore(m.date), "12:00", TZ);
/** 온라인 환불신청 마감: 전날 24시 */
export const refundMs = (m: Pick<Meetup, "date">) => zonedMs(m.date, "00:00", TZ);
/** 그 날짜의 예약이 열리는 때: 7일 전 09:00 */
export const openMs = (date: string) => zonedMs(date, "09:00", TZ) - 7 * 86_400_000;

export interface Member { nickname?: string; attend?: number; me?: boolean; owner?: boolean }
/**
 * 본인을 포함한 참석 수. attend 1 참석 · 2 불참 · 3 미정. 일정을 올린 본인이 답하지 않았으면 참석으로 센다(직접 불참을 누르면 빼고).
 * known: 참석 칸을 실제로 읽었나 — 아니면 묻지 않고 취소하지 않는다.
 */
export function countAttend(members: readonly Member[] | undefined): { count: number; known: boolean } {
  const list = members ?? [];
  const me = list.find((m) => m.me);
  const others = list.filter((m) => !m.me && m.attend === 1).length;
  return { count: others + (me?.attend === 2 || me?.attend === 3 ? 0 : 1), known: list.length > 0 };
}

const KINDS: readonly CoachKind[] = ["court", "meetup", "notice", "question"];
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const hm = (v: unknown) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
const ymd = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);

/** 모델 답 → 할 일. none 은 "none", 꼴이 틀리면 null(다시 물을 수 있게) */
export function coachAnswer(raw: string): Pick<CoachItem, "kind" | "date" | "start" | "end" | "court" | "postMeetup" | "summary" | "reply" | "notice"> | "none" | null {
  const a = raw.indexOf("{");
  const b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw.slice(a, b + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (o.kind === "none") return "none";
  const kind = KINDS.find((k) => k === o.kind);
  if (!kind) return null;
  const start = hm(o.start);
  const end = hm(o.end);
  return {
    kind,
    date: ymd(o.date),
    start,
    end: start && end && end > start ? end : null,
    court: text(o.court, 30).replace(/^0?(\d{1,2})번\s*코트$/, "$1번") || null,
    postMeetup: o.post_meetup === true,
    summary: text(o.summary, 80),
    reply: text(o.reply, 1000),
    notice: text(o.notice, 2000),
  };
}

// 자동화(O-116)의 자료 꼴. 상태는 kv 한 줄(automations.v1)에 JSON 으로 둔다 — 표를 새로 만들지 않는다.
export interface Court {
  /** 문자에 적힌 그대로(「10번」·「서브코트」) */
  name: string;
  indoor: boolean;
  /** 결제까지 끝난 것을 문자나 토스 알림으로 보았나 */
  paid: boolean;
  seenAt: string;
}

/**
 * waiting 결제 확인·캘린더를 기다림 → asking 등록 카드 → posted 방에 있음 → kept 그대로 진행 / cancel_asking 취소 카드
 * → cancelled 방에서 내림 → refund_asking 환불 카드 → refunding Aside 가 하는 중 → refund_requested → refunded.
 * 멈춘 것: declined 거절·만료, skipped 때가 지남, gone 방에서 이미 지워짐, failed 실패(다시 할 수 있음)
 */
export type MeetupStage =
  | "waiting" | "asking" | "posted" | "kept" | "cancel_asking" | "cancelled" | "refund_asking" | "refunding" | "refund_requested" | "refunded"
  | "declined" | "skipped" | "gone" | "failed";
export type MeetupStep = "post" | "cancel" | "refund";

export interface Meetup {
  /** 날짜_시작_끝 */
  id: string;
  date: string;
  start: string;
  end: string;
  courts: Court[];
  stage: MeetupStage;
  eventId: string | null;
  /** 이미 방에 있던 일정을 이어받았나 — 이런 것은 늘 카드로 묻는다 */
  adopted: boolean;
  approvalId: string | null;
  asideChatId: string | null;
  /** 본인을 포함한 참석(못 읽었으면 null) */
  attending: number | null;
  attendingAt: string | null;
  /** 실패했거나 거절된 단계(다시 하기가 여기서부터) */
  step: MeetupStep | null;
  /** 지금 막힌 까닭(캘린더 로그인 등) */
  blocked: string | null;
  updatedAt: string;
  log: { at: string; text: string }[];
}

export type CoachKind = "court" | "meetup" | "notice" | "question";
export interface CoachItem {
  id: string;
  at: string;
  /** 코치가 쓴 글 */
  quotes: string[];
  kind: CoachKind;
  date: string | null;
  start: string | null;
  end: string | null;
  court: string | null;
  postMeetup: boolean;
  summary: string;
  reply: string;
  notice: string;
  status: "open" | "done";
  asideChatId: string | null;
  meetupId: string | null;
  note: string | null;
  log: { at: string; text: string }[];
}

export type Mode = "ask" | "auto";
export interface Settings {
  /** 모임을 올리는 방 */
  room: string;
  /** 요청을 읽는 대화 상대 */
  coach: string;
  on: { meetup: boolean; cancel: boolean; coach: boolean };
  mode: { meetup: Mode; cancel: Mode };
}

export interface State {
  settings: Settings;
  /** 묻기로 시작한 때 — 2주를 센다 */
  startedAt: string | null;
  lastSmsId: number;
  lastCoachId: number;
  meetups: Meetup[];
  coach: CoachItem[];
  /** 톡캘린더 로그인: null 모름 */
  calendarOk: boolean | null;
}

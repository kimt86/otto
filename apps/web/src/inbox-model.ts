// 알림함 셈(순수) — docs/decisions.md O-32. 화면은 inbox.tsx.
// core GET /api/notifications/inbox 가 지나간 알림(나간 것 · 저녁 정리로 미룬 것)을 새 것 먼저 준다. 여기서는
// 종류 낱말 · 누르면 갈 주소 · 날 묶음(오늘 · 어제 · 12월 9일 (화))만 정한다. 「내 차례」 낱말은 쓰지 않는다(O-30).
import { language, t } from "./i18n.ts";

export type InboxKind = "briefing" | "wrap" | "midweek" | "pre_event" | "review" | "my_turn" | "command" | "suggest" | "question";

export interface InboxItem {
  id: number;
  kind: InboxKind;
  title: string;
  body: string;
  url: string | null;
  tag: string | null;
  /** 보인 시각(나간 시각, 미룬 것은 만든 시각) ISO */
  at: string;
  status: "sent" | "held" | "capped" | "folded" | "muted";
}

export interface InboxPage {
  items: InboxItem[];
  /** 더 오래된 쪽 커서(없으면 끝) */
  next: string | null;
  /** 알림함을 마지막으로 연 시각(없으면 null) */
  seenAt: string | null;
  unseen: number;
}

const KIND_WORD: Record<Exclude<InboxKind, "my_turn" | "pre_event">, string> = {
  get briefing() {
    return t("me.kindBriefing");
  },
  get wrap() {
    return t("me.kindWrap");
  },
  get midweek() {
    return t("me.kindMidweek");
  },
  get review() {
    return t("me.kindReview");
  },
  get command() {
    return t("me.kindCommand");
  },
  get suggest() {
    return t("me.kindSuggest");
  },
  get question() {
    return t("me.kindQuestion");
  },
};

/**
 * 종류 낱말. my_turn 은 core 의 바탕 알림(승인 요청 · 세션 완료 · 심부름 · 마이크 · 계정)을 한데 담는 내부 이름이라 tag·주소·제목으로 가른다.
 * seal: 인주로 칠할 낱말(승인 기다림 — design.md §1 「인주 = 지금·승인 기다림」)
 */
export function kindWord(n: Pick<InboxItem, "kind" | "tag" | "url" | "title">): { word: string; seal: boolean } {
  const tag = n.tag ?? "";
  const url = n.url ?? "";
  if (n.kind === "pre_event") return { word: tag.startsWith("todo-") ? t("me.kindTodo") : t("me.kindEvent"), seal: false };
  if (n.kind !== "my_turn") return { word: KIND_WORD[n.kind] ?? "OTTO", seal: false };
  if (tag.startsWith("errand-")) return { word: t("me.kindErrand"), seal: false };
  if (tag.startsWith("g2-")) return { word: t("me.kindMic"), seal: false };
  if (tag === "account-auto" || tag === "usage-limit" || tag === "model-limit") return { word: t("me.kindAccount"), seal: false };
  // i18n-ignore — core 가 보낸 한국어 제목을 가른다
  if (/권한 요청|승인 요청|신뢰 질문|Claude Code 질문/.test(n.title) || url.includes("/workshop/approvals") || url.includes("/workshop/sessions?card=")) return { word: t("me.kindApproval"), seal: true };
  if (tag.startsWith("cc-") || url.includes("/workshop/session/")) return { word: t("me.kindSession"), seal: false };
  return { word: "OTTO", seal: false };
}

/** core 알림 주소(「/#/today」 · 옛 「/today」) → 앱 주소(#/…). 없으면 오늘 */
export function inboxHref(url: string | null): string {
  if (!url) return "#/today";
  const u = url.trim();
  const i = u.indexOf("#/");
  if (i >= 0) return u.slice(i);
  const path = u.replace(/^\/+/, "");
  return path ? `#/${path}` : "#/today";
}

/** 한 줄에 보일 글: 제목이 「OTTO」뿐이면(보고 턴) 본문만 */
export function lineOf(n: Pick<InboxItem, "title" | "body">): { title: string; body: string } {
  const title = n.title.trim();
  const body = n.body.replace(/\s+/g, " ").trim();
  if (!title || title === "OTTO") return { title: body, body: "" };
  return { title, body };
}

const pad = (n: number) => String(n).padStart(2, "0");
/** 이 기기 시각의 날 열쇠 YYYY-MM-DD */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"]; // i18n-ignore — 한국어 날 머리에만(영어는 Intl)

/** 날 머리: 오늘 · 어제 · 12월 9일 (화). 해가 다르면 「2025년 12월 9일 (화)」 */
export function dayLabel(key: string, now: number): string {
  const today = new Date(now);
  const y = new Date(now - 86_400_000);
  if (key === dayKey(today)) return t("me.today");
  if (key === dayKey(y)) return t("me.yesterday");
  const [yy, mm, dd] = key.split("-").map(Number) as [number, number, number];
  if (language() !== "ko")
    return new Date(yy, mm - 1, dd).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(yy !== today.getFullYear() ? { year: "numeric" } : {}) });
  const w = WEEK[new Date(yy, mm - 1, dd).getDay()];
  // i18n-ignore — 한국어 날 머리
  return `${yy !== today.getFullYear() ? `${yy}년 ` : ""}${mm}월 ${dd}일 (${w})`;
}

/** 「14:20」 */
export const timeOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 새 것 먼저 받은 줄을 날마다 묶는다(차례 그대로) */
export function groupByDay(items: InboxItem[]): { key: string; items: InboxItem[] }[] {
  const out: { key: string; items: InboxItem[] }[] = [];
  for (const n of items) {
    const d = new Date(n.at);
    const key = Number.isNaN(d.getTime()) ? "?" : dayKey(d);
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(n);
    else out.push({ key, items: [n] });
  }
  return out;
}

/** 이 줄을 아직 안 봤나(알림함을 마지막으로 연 뒤 나간 것) */
export const isUnseen = (n: Pick<InboxItem, "at" | "status">, seenAt: string | null) => n.status === "sent" && (!seenAt || n.at > seenAt);

/** 숫자 표시(9 넘으면 9+) */
export const countText = (n: number) => (n > 9 ? "9+" : String(n));

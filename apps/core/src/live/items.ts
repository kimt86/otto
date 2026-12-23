// LIVE 「흐름」(O-92) — 하루에 들어온 것을 한 꼴로 모은다(읽기만, 새 표 없음).
//   말(들은 대화) · 알림(iPhone) · 링크(공유) · WORK(세션이 차례를 마칠 때마다 한 줄 — cc_timeline) · 결제(가계부 읽기가 넣은 줄) · 심부름(Aside).
//   quiet = 목록에는 있지만 한 시간 문장에 쓰지 않고 모델에도 보내지 않는 것: 광고·보안 알림, 꺼진 방, 짧은 조각.
//   보안 알림은 글을 싣지 않는다(앱 이름만). 보관함(vault)은 읽지 않는다.
import { dayBounds, wallClock } from "@otto/shared/tz";
import type { DatabaseSync } from "node:sqlite";

export const LIVE_KINDS = ["voice", "noti", "link", "work", "money", "aside"] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];

export interface LiveItem {
  /** 「noti:12」 — 화면 key */
  id: string;
  kind: LiveKind;
  at: string;
  /** 0~23(주인 시간대) */
  hour: number;
  /** 어디서: 방·앱·세션·도메인. 없으면 빈 글 */
  who: string;
  text: string;
  /** 둘째 줄(있을 때만) */
  sub: string;
  /** 누르면 갈 곳: 앱 안 주소(#/…) 또는 http(s) */
  href: string | null;
  quiet: boolean;
}

/** 들은 대화 한 줄(insights.day 카드에서 쓰는 칸) */
export interface LiveTalk {
  id: number;
  startedAt: string;
  state: string;
  summary: string | null;
  summaryState: string;
  title?: string | null;
  kind?: string | null;
}

export const one = (s: unknown, max = 160): string => {
  const t = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

const http = (u: unknown): string | null => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : null);
const hostOf = (u: string | null): string => {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};
const json = (s: unknown): Record<string, unknown> => {
  try {
    const v = JSON.parse(String(s)) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
type Row = Record<string, unknown>;

/** 그날 들어온 것, 이른 것부터 */
export function liveItems(db: DatabaseSync, day: string, talks: readonly LiveTalk[], hiddenChats: ReadonlySet<string> = new Set()): LiveItem[] {
  const [a, b] = dayBounds(day);
  const [from, to] = [new Date(a).toISOString(), new Date(b).toISOString()];
  const rows = (sql: string) => db.prepare(sql).all(from, to) as Row[];
  const out: LiveItem[] = [];
  const add = (kind: LiveKind, id: string | number, at: unknown, x: { who?: string; text: string; sub?: string; href?: string | null; quiet?: boolean }) => {
    const ms = Date.parse(String(at));
    if (!Number.isFinite(ms) || !x.text) return;
    out.push({ id: `${kind}:${id}`, kind, at: new Date(ms).toISOString(), hour: wallClock(ms).getUTCHours(), who: x.who ?? "", text: x.text, sub: x.sub && x.sub !== x.text ? x.sub : "", href: x.href ?? null, quiet: !!x.quiet });
  };

  for (const t of talks) {
    const text = one(t.title) || one(t.summary);
    // 글이 아직 없는 대화는 화면이 상태 낱말을 붙인다(text 는 빈칸 대신 「…」)
    add("voice", t.id, t.startedAt, { text: text || "…", sub: one(t.summary), href: `#/heard/talks/${t.id}`, quiet: !text || t.kind === "noise" || t.summaryState === "short" });
  }

  for (const r of rows(
    `SELECT p.id, p.app, p.title, p.body, p.received_at, p.result, r.kind, r.sender, r.summary, m.name AS room, m.is_group, m.muted, l.memo, l.amount, l.currency, l.kind AS lkind
     FROM phone_notifications p LEFT JOIN notify_reads r ON r.notification_id = p.id LEFT JOIN notify_rooms m ON m.id = r.room_id
     LEFT JOIN rec_ledger l ON p.result LIKE 'ledger:created:%' AND l.id = CAST(substr(p.result, 16) AS INTEGER)
     WHERE p.received_at >= ? AND p.received_at < ?`,
  )) {
    const app = one(r.app, 40);
    if (r.amount != null) {
      const won = Math.round(Number(r.amount)).toLocaleString("en-US");
      const money = !r.currency || r.currency === "KRW" ? `${won}원` : `${won} ${String(r.currency)}`; // i18n-ignore — 돈 단위(가계부와 같음)
      add("money", String(r.id), r.received_at, { who: app, text: `${one(r.memo, 60) || app} ${r.lkind === "income" ? "+" : ""}${money}`, href: "#/records/expense" });
      continue;
    }
    if (r.kind === "security") {
      add("noti", String(r.id), r.received_at, { who: app, text: "•••", quiet: true });
      continue;
    }
    const who = one(r.room, 40) || app;
    const said = one(r.summary) || one([r.title, r.body].filter(Boolean).join(" "));
    add("noti", String(r.id), r.received_at, { who, text: r.is_group && r.sender ? `${one(r.sender, 20)}: ${said}` : said, quiet: !!r.muted || r.kind === "ad" || r.kind === "pay" });
  }

  // 손으로·말로 넣은 가계부 줄(알림에서 온 것은 위에서 셌다). 한꺼번에 가져온 줄은 source_line_id 가 없어 빠진다
  for (const r of rows("SELECT id, memo, amount, currency, kind, created_at FROM rec_ledger WHERE source_line_id IS NOT NULL AND (ext_id IS NULL OR ext_id NOT LIKE 'notify:%') AND created_at >= ? AND created_at < ?")) {
    const won = Math.round(Number(r.amount)).toLocaleString("en-US");
    add("money", `l${String(r.id)}`, r.created_at, { text: `${one(r.memo, 60)} ${r.kind === "income" ? "+" : ""}${!r.currency || r.currency === "KRW" ? `${won}원` : `${won} ${String(r.currency)}`}`.trim(), href: "#/records/expense" }); // i18n-ignore — 돈 단위
  }

  const answer = db.prepare("SELECT content FROM messages WHERE thread_id = ? AND role = 'assistant' AND status = 'complete' AND created_at > ? ORDER BY created_at LIMIT 1");
  for (const r of rows("SELECT id, url, title, text, meta, captured_at FROM sources WHERE kind = 'share' AND superseded_by IS NULL AND captured_at >= ? AND captured_at < ?")) {
    const url = http(r.url);
    // OTTO 가 열어 보고 한 답의 첫 줄 — 공유한 것이 무엇인지는 제목(「Instagram」)보다 이쪽이 잘 말한다
    const m = json(r.meta);
    const said = typeof m.threadId === "string" ? (answer.get(m.threadId, String(r.captured_at)) as Row | undefined)?.content : null;
    const first = one(String(said ?? "").split("\n").find((x) => x.trim()) ?? "").replace(/\*\*/g, "");
    const title = one(r.title);
    add("link", String(r.id), r.captured_at, { who: hostOf(url), text: first || title || one(r.text) || (url ?? ""), sub: first ? title : "", href: url });
  }

  for (const r of rows("SELECT t.id, t.host, t.session_id, t.at, t.title, t.detail, s.data FROM cc_timeline t LEFT JOIN cc_sessions s ON s.host = t.host AND s.session_id = t.session_id WHERE t.at >= ? AND t.at < ?")) {
    const d = json(r.data);
    add("work", String(r.id), r.at, {
      who: one(d.title, 40) || one(d.name, 40) || one(String(d.cwd ?? "").split("/").at(-1), 40),
      text: one(r.title),
      sub: one(r.detail, 240),
      href: `#/workshop/session/${encodeURIComponent(String(r.host))}/${encodeURIComponent(String(r.session_id))}`,
    });
  }

  for (const r of rows("SELECT id, title, status, progress, error, COALESCE(turn_at, created_at) AS at FROM aside_chats WHERE COALESCE(turn_at, created_at) >= ? AND COALESCE(turn_at, created_at) < ?")) {
    if (hiddenChats.has(String(r.id))) continue;
    add("aside", String(r.id), r.at, { who: "Aside", text: one(r.title), sub: one(r.status === "failed" ? r.error : r.status === "running" ? r.progress : ""), href: `#/errands/c/${encodeURIComponent(String(r.id))}` });
  }

  return out.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : x.id < y.id ? -1 : 1));
}

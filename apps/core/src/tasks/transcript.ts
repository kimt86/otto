// Aside 세션 기록 읽기(놓친 대화 가져오기). 맥서버 Aside 앱에서 직접 한 대화도 OTTO 목록에 보이게 한다.
// Aside 는 2.26.1210 부터 sessions/<날짜>_<id>/messages.jsonl 을 남기지 않는다 → ~/.aside/u/<계정 번호>/state.db 표 session_turns 를 읽기 전용으로 연다(실측 2026-12-14).
//   한 줄 = 한 차례. user_message · steering_messages · final_assistant_message 는 JSON 배열(글), started_at · finished_at · aborted_at 은 unix 초.
//   user_message 에는 system-message · user-message-metadata 가 섞인다 → role user 만. content 는 [{type:"text",text}] 또는 글 하나.
//   끝난 차례의 답만 싣는다(도는 중이면 service 가 inspect 로 따라가 답을 붙인다). 사람이 멈춘 차례는 「멈췄습니다」.
// 생각(thinking)·도구 호출·도구 결과는 싣지 않는다.
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { t as tr } from "../i18n.ts";

export interface TranscriptMessage {
  role: "me" | "aside";
  kind: "say" | "steer" | "answer" | "stopped";
  text: string;
  /** ISO 시각(없으면 null) */
  at: string | null;
}

/** session_turns 한 줄에서 읽는 칸 */
export interface TurnRow {
  user_message: unknown;
  steering_messages: unknown;
  final_assistant_message: unknown;
  finished_at: unknown;
  aborted_at: unknown;
}

type Block = { type?: string; text?: string };
type Msg = { role?: unknown; content?: unknown; timestamp?: unknown };

const textOf = (content: unknown): string => {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return (content as Block[])
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text!)
    .join("\n\n")
    .trim();
};
const iso = (ms: unknown) => (typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const isoSec = (sec: unknown) => (typeof sec === "number" ? iso(sec * 1000) : null);

/** 칸 하나(JSON 배열 글) → 그 역할의 말들. 깨진 칸은 빈 목록 */
function said(cell: unknown, role: string): { text: string; at: string | null }[] {
  if (typeof cell !== "string") return [];
  let j: unknown;
  try {
    j = JSON.parse(cell);
  } catch {
    return [];
  }
  if (!Array.isArray(j)) return [];
  return (j as Msg[])
    .filter((m) => m?.role === role)
    .map((m) => ({ text: textOf(m.content), at: iso(m.timestamp) }))
    .filter((m) => m.text);
}

/** 차례들(때 순서) → 내 말과 Aside 답(순수) */
export function parseTurns(rows: TurnRow[]): TranscriptMessage[] {
  const out: TranscriptMessage[] = [];
  for (const r of rows) {
    said(r.user_message, "user").forEach((m, i) => out.push({ role: "me", kind: i ? "steer" : "say", ...m }));
    for (const m of said(r.steering_messages, "steering")) out.push({ role: "me", kind: "steer", ...m });
    if (r.finished_at === null && r.aborted_at === null) continue;
    const a = said(r.final_assistant_message, "assistant").at(-1);
    if (a) out.push({ role: "aside", kind: "answer", ...a });
    if (r.aborted_at !== null) out.push({ role: "aside", kind: "stopped", text: tr("coreWork.workTaskStopped"), at: isoSec(r.aborted_at) });
  }
  return out;
}

/** OTTO 가 가진 말과 Aside 기록을 합친다(순수). 기록에만 있는 내 말이 없으면 null(손댈 것 없음).
 *  OTTO 에만 있는 말(기록에 안 남은 끼어들기·오류)은 버리지 않고 제 시각 자리에 남긴다 */
export function mergeTranscript<M extends { role: string; text: string; at: string | null }>(mine: M[], record: TranscriptMessage[]): (M | TranscriptMessage)[] | null {
  const key = (m: { role: string; text: string }) => `${m.role}\n${m.text.trim()}`;
  const left = new Map<string, number>();
  for (const m of record) left.set(key(m), (left.get(key(m)) ?? 0) + 1);
  const extra = mine.filter((m) => {
    const n = left.get(key(m)) ?? 0;
    if (n) left.set(key(m), n - 1);
    return !n;
  });
  if (!record.some((m) => m.role === "me" && left.get(key(m)))) return null;
  const out: (M | TranscriptMessage)[] = [];
  for (const m of record) {
    while (extra.length && m.at && extra[0]!.at && extra[0]!.at < m.at) out.push(extra.shift()!);
    out.push(m);
  }
  return [...out, ...extra];
}

/** 세션 하나의 말들. 파일이 없거나 표 꼴이 다르면(Aside 새 판) 던진다 — 빈 대화로 잘못 알지 않게 */
export function readTranscript(home: string, account: string | null, sessionId: string): TranscriptMessage[] {
  const n = account?.match(/^u(\d{1,3}):/)?.[1] ?? "0";
  const db = new DatabaseSync(path.join(home, ".aside", "u", n, "state.db"), { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 500");
    return parseTurns(
      db
        .prepare(
          "SELECT user_message, steering_messages, final_assistant_message, finished_at, aborted_at FROM session_turns WHERE session_id = ? ORDER BY started_at, id",
        )
        .all(sessionId) as unknown as TurnRow[],
    );
  } finally {
    db.close();
  }
}

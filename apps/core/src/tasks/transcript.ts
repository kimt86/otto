// Aside 세션 기록 읽기(12-03 셋째 판 — 놓친 대화 가져오기). 맥서버 Aside 앱에서 직접 한 대화도 OTTO 목록에 보이게 한다.
// 기록 파일: ~/.aside/u/<계정 번호>/sessions/<날짜>_<세션 id>/messages.jsonl — 한 줄에 하나(role: user · assistant · toolResult · system ·
// system-message · turn-lifecycle{event: started|finished}). 실측 12-03(285줄 세션).
//   user.content 는 [{type:"text",text}] 또는 글 하나. 한 차례(started→finished) 안의 첫 user 는 「말」, 그 뒤 user 는 「끼어들기」.
//   assistant.content 에 text 가 여럿 — 차례의 답은 stopReason "stop" 인 마지막 assistant 의 글(없으면 차례의 마지막 글).
// 생각(thinking)·도구 호출·도구 결과는 싣지 않는다.
import fs from "node:fs";
import path from "node:path";

export interface TranscriptMessage {
  role: "me" | "aside";
  kind: "say" | "steer" | "answer";
  text: string;
  /** ISO 시각(없으면 null) */
  at: string | null;
}

type Block = { type?: string; text?: string };

const textOf = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as Block[])
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text!)
    .join("\n\n");
};
const iso = (ts: unknown) => (typeof ts === "number" && Number.isFinite(ts) ? new Date(ts).toISOString() : null);

/** messages.jsonl 글 → 내 말과 Aside 답(순수). 깨진 줄은 건너뛴다 */
export function parseTranscript(jsonl: string): TranscriptMessage[] {
  const out: TranscriptMessage[] = [];
  let inTurn = false;
  let saidThisTurn = false;
  let lastText: { text: string; at: string | null } | null = null;
  let finalText: { text: string; at: string | null } | null = null;
  const closeTurn = () => {
    const a = finalText ?? lastText;
    if (a && a.text.trim()) out.push({ role: "aside", kind: "answer", text: a.text.trim(), at: a.at });
    lastText = null;
    finalText = null;
    saidThisTurn = false;
  };
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!j || typeof j !== "object") continue;
    const role = j.role;
    if (role === "turn-lifecycle") {
      if (j.event === "started") {
        if (inTurn) closeTurn();
        inTurn = true;
      } else if (j.event === "finished") {
        closeTurn();
        inTurn = false;
      }
    } else if (role === "user") {
      const t = textOf(j.content).trim();
      if (!t) continue;
      // 차례 표시가 없는 기록도 있다 — 앞 답이 있으면 차례가 바뀐 것으로
      if (!inTurn && (lastText || finalText)) closeTurn();
      out.push({ role: "me", kind: saidThisTurn ? "steer" : "say", text: t, at: iso(j.timestamp) });
      saidThisTurn = true;
    } else if (role === "assistant") {
      const t = textOf(j.content).trim();
      if (!t) continue;
      const x = { text: t, at: iso(j.timestamp) };
      lastText = x;
      if (j.stopReason === "stop") finalText = x;
    }
  }
  closeTurn();
  return out;
}

/** 세션 기록 파일 경로: ~/.aside/u/<n>/sessions/*_<id>/messages.jsonl (없으면 null) */
export function transcriptPath(home: string, account: string | null, sessionId: string): string | null {
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(sessionId)) return null;
  const n = account?.match(/^u(\d{1,3}):/)?.[1] ?? "0";
  const dir = path.join(home, ".aside", "u", n, "sessions");
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const hit = names.find((x) => x === sessionId || x.endsWith(`_${sessionId}`));
  if (!hit) return null;
  const f = path.join(dir, hit, "messages.jsonl");
  return fs.existsSync(f) ? f : null;
}

/** 기록 읽기(파일 상한 20MB — 넘으면 뒤쪽만) */
export function readTranscript(file: string): TranscriptMessage[] {
  const MAX = 20 * 1024 * 1024;
  const st = fs.statSync(file);
  if (st.size <= MAX) return parseTranscript(fs.readFileSync(file, "utf8"));
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(MAX);
    fs.readSync(fd, buf, 0, MAX, st.size - MAX);
    const s = buf.toString("utf8");
    return parseTranscript(s.slice(s.indexOf("\n") + 1));
  } finally {
    fs.closeSync(fd);
  }
}

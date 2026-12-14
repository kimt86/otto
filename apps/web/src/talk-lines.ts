// 들은 것 화면이 쓰는 글 만들기 잎(순수 함수) — 모모 glance.ts·today-model.ts·home-lines.ts 에서 들은 것에 쓰이는 것만 떼어 왔다.
// 오늘 화면(U35a)이 glance 를 다시 짜도 들은 것 쪽은 이 파일만 본다(docs/open-items.md U43).
import { wallClock } from "@otto/shared/tz";
import type { GlanceTalk, Today } from "./api.ts";
import { t as tr } from "./i18n.ts";

const DAY_MS = 86_400_000;
const kst = (ms: number) => wallClock(ms);
const kstDate = (ms: number) => kst(ms).toISOString().slice(0, 10);
const hhmm = (ms: number) => kst(ms).toISOString().slice(11, 16);

/** 첫 문장 조각: tone 이 있으면 강조(warn = 주황 바탕, accent = 보라 바탕) */
export interface SayPart {
  text: string;
  tone?: "warn" | "accent";
}
export const sayText = (parts: SayPart[]) => parts.map((p) => p.text).join("");

/** 안경 연결 한 줄(/api/today g2.state): 듣는 중 · 연결됨(조용) · 연결됨(마이크 멈춤) · 연결 끊김 */
export function g2StateText(g2: Today["g2"]): string {
  if (!g2) return tr("heard.g2Unknown");
  return g2.state === "listening" ? tr("heard.listening") : g2.state === "quiet" ? tr("heard.g2Quiet") : g2.state === "paused" ? tr("heard.g2Paused") : tr("heard.g2Disconnected");
}

export function span(fromIso: string, toIso: string): string {
  const m = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000);
  if (m < 1) return tr("heard.underMin");
  if (m < 60) return tr("heard.mins", { n: m });
  return m % 60 ? tr("heard.hoursMins", { h: Math.floor(m / 60), m: m % 60 }) : tr("heard.hours", { h: Math.floor(m / 60) });
}

/** 대화 묶음 머리: "14:02–14:48 · 46분" / "어제 21:10–21:30 · 20분" / "지금 · 15:10부터" */
export function talkWhen(t: Pick<GlanceTalk, "startedAt" | "endedAt" | "state">, now: number): string {
  const s = Date.parse(t.startedAt);
  if (t.state === "live") return tr("heard.liveSince", { time: hhmm(s) });
  const diff = Math.round((Date.parse(`${kstDate(now)}T00:00:00Z`) - Date.parse(`${kstDate(s)}T00:00:00Z`)) / DAY_MS);
  const day = diff === 0 ? "" : diff === 1 ? tr("heard.yesterdayPrefix") : `${kst(s).getUTCMonth() + 1}/${kst(s).getUTCDate()} `;
  return `${day}${hhmm(s)}–${hhmm(Date.parse(t.endedAt))}, ${span(t.startedAt, t.endedAt)}`;
}

/** 요약 자리 글 */
export function talkLine(t: Pick<GlanceTalk, "state" | "summary" | "summaryState" | "segments">): string {
  if (t.summary) return t.summary;
  if (t.state === "live") return tr("heard.talkLive");
  if (t.state === "settling") return tr("heard.talkSettling");
  if (t.summaryState === "short") return tr("heard.talkShort", { n: t.segments });
  if (t.summaryState === "failed") return tr("heard.talkFailed", { n: t.segments });
  if (t.summaryState === "retry") return tr("heard.talkRetry", { n: t.segments });
  return tr("heard.talkSummarizing");
}

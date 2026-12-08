// 설정 리듬 칸(U30)의 모델: 칸 목록, 칸 값 읽기, 칸 하나 고침 → PUT /api/settings/rhythm 조각. 화면(settings.tsx RhythmCard)은 이것만 부른다
// (apps/web 시험엔 DOM 이 없어 단추 일을 함수로 뗌 — NOTES 함정).
import type { RhythmPatch, RhythmSettings, RhythmState } from "./api.ts";

export type RhythmField = "weekdayBriefing" | "weekdayWrap" | "weekendBriefing" | "weekendWrap" | "quietFrom" | "quietTo" | "suggestCap";

export interface RhythmFieldDef {
  id: RhythmField;
  label: string;
  kind: "time" | "count";
  group: "weekday" | "weekend" | "quiet" | "cap";
}

export const RHYTHM_FIELDS: RhythmFieldDef[] = [
  { id: "weekdayBriefing", label: "아침 브리핑", kind: "time", group: "weekday" },
  { id: "weekdayWrap", label: "저녁 정리", kind: "time", group: "weekday" },
  { id: "weekendBriefing", label: "아침 브리핑", kind: "time", group: "weekend" },
  { id: "weekendWrap", label: "저녁 정리", kind: "time", group: "weekend" },
  { id: "quietFrom", label: "시작", kind: "time", group: "quiet" },
  { id: "quietTo", label: "끝", kind: "time", group: "quiet" },
  { id: "suggestCap", label: "하루 권유", kind: "count", group: "cap" },
];

export const RHYTHM_GROUP_LABEL: Record<RhythmFieldDef["group"], string> = { weekday: "평일", weekend: "주말", quiet: "조용 시간", cap: "하루 상한" };

/** 하루 권유 상한 고르기 칸(0~10) */
export const CAP_CHOICES = Array.from({ length: 11 }, (_, i) => i);

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function fieldValue(s: RhythmSettings, f: RhythmField): string {
  switch (f) {
    case "weekdayBriefing":
      return s.weekday.briefing;
    case "weekdayWrap":
      return s.weekday.wrap;
    case "weekendBriefing":
      return s.weekend.briefing;
    case "weekendWrap":
      return s.weekend.wrap;
    case "quietFrom":
      return s.quiet.from;
    case "quietTo":
      return s.quiet.to;
    case "suggestCap":
      return String(s.suggestCap);
  }
}

/** 칸 하나 고침 → PUT 조각. 틀린 값이면 null(보내지 않음) */
export function patchFor(f: RhythmField, raw: string): RhythmPatch | null {
  const v = raw.trim();
  if (f === "suggestCap") {
    const n = Number(v);
    return v !== "" && Number.isInteger(n) && n >= 0 && n <= 20 ? { suggestCap: n } : null;
  }
  if (!HHMM.test(v)) return null;
  switch (f) {
    case "weekdayBriefing":
      return { weekday: { briefing: v } };
    case "weekdayWrap":
      return { weekday: { wrap: v } };
    case "weekendBriefing":
      return { weekend: { briefing: v } };
    case "weekendWrap":
      return { weekend: { wrap: v } };
    case "quietFrom":
      return { quiet: { from: v } };
    case "quietTo":
      return { quiet: { to: v } };
  }
}

export type SaveResult = { ok: true; state: RhythmState } | { ok: false; error: string };

/** 칸 하나 저장(PUT). 값이 안 바뀌었거나 틀리면 보내지 않는다 */
export async function saveRhythmField(a: { saveRhythm: (p: RhythmPatch) => Promise<RhythmState> }, current: RhythmSettings, f: RhythmField, raw: string): Promise<SaveResult | null> {
  if (fieldValue(current, f) === raw.trim()) return null;
  const patch = patchFor(f, raw);
  if (!patch) return { ok: false, error: f === "suggestCap" ? "0~20 사이 숫자" : "시각은 HH:MM" };
  try {
    return { ok: true, state: await a.saveRhythm(patch) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 다음 예정 한 줄(「다음 브리핑 12월 9일 08:00」) */
export function nextLine(state: RhythmState): string {
  const f = (iso: string) => {
    const d = new Date(Date.parse(iso) + 9 * 3600_000);
    return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  };
  return `다음 브리핑 ${f(state.next.briefing)}, 다음 정리 ${f(state.next.wrap)}`;
}

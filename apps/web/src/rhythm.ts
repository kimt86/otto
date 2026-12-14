// 설정 리듬 칸(U30)의 모델: 칸 목록, 칸 값 읽기, 칸 하나 고침 → PUT /api/settings/rhythm 조각. 화면(settings.tsx RhythmCard)은 이것만 부른다
// (apps/web 시험엔 DOM 이 없어 단추 일을 함수로 뗌 — NOTES 함정).
import { wallClock } from "@otto/shared/tz";
import { t } from "./i18n.ts";
import { monthDay } from "./today/dates.ts";
import type { RhythmPatch, RhythmSettings, RhythmState } from "./api.ts";

export type RhythmField = "weekdayBriefing" | "weekdayWrap" | "weekendBriefing" | "weekendWrap" | "quietFrom" | "quietTo" | "suggestCap";

export interface RhythmFieldDef {
  id: RhythmField;
  label: string;
  kind: "time" | "count";
  group: "weekday" | "weekend" | "quiet" | "cap";
}

export const RHYTHM_FIELDS: RhythmFieldDef[] = [
  { id: "weekdayBriefing", get label() { return t("today.rhyBriefing"); }, kind: "time", group: "weekday" },
  { id: "weekdayWrap", get label() { return t("today.rhyWrap"); }, kind: "time", group: "weekday" },
  { id: "weekendBriefing", get label() { return t("today.rhyBriefing"); }, kind: "time", group: "weekend" },
  { id: "weekendWrap", get label() { return t("today.rhyWrap"); }, kind: "time", group: "weekend" },
  { id: "quietFrom", get label() { return t("today.rhyStart"); }, kind: "time", group: "quiet" },
  { id: "quietTo", get label() { return t("today.rhyEnd"); }, kind: "time", group: "quiet" },
  { id: "suggestCap", get label() { return t("today.rhyCap"); }, kind: "count", group: "cap" },
];

export const RHYTHM_GROUP_LABEL: Record<RhythmFieldDef["group"], string> = {
  get weekday() {
    return t("today.rhyWeekday");
  },
  get weekend() {
    return t("today.rhyWeekend");
  },
  get quiet() {
    return t("today.rhyQuiet");
  },
  get cap() {
    return t("today.rhyCapGroup");
  },
};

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
  if (!patch) return { ok: false, error: f === "suggestCap" ? t("today.rhyErrCap") : t("today.rhyErrTime") };
  try {
    return { ok: true, state: await a.saveRhythm(patch) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 시각 칸 초안(advisor U30 고칠 점 1): 시각 칸은 onChange 마다 저장하지 않는다. 치는 동안(데스크톱 시 칸 '0'→'8',
 * 아이폰 시각 휠 한 칸씩)의 중간 값은 칸마다 로컬 초안에만 두고, 칸을 떠날 때(onBlur) 한 번만 저장한다.
 * 빈 값(칸을 지움·다 치지 않음)은 조용히 버린다 — 실패 토스트 없이 서버 값으로 돌아간다.
 */
export type RhythmDrafts = Partial<Record<RhythmField, string>>;

/** 칸에 보일 값: 초안이 있으면 초안, 없으면 서버 값 */
export const shownValue = (s: RhythmSettings, drafts: RhythmDrafts, f: RhythmField): string => drafts[f] ?? fieldValue(s, f);

/** 치는 중(onChange): 초안만 바꾼다(저장 없음) */
export const editDraft = (drafts: RhythmDrafts, f: RhythmField, raw: string): RhythmDrafts => ({ ...drafts, [f]: raw });

/** 초안 하나 지움 */
export function dropDraft(drafts: RhythmDrafts, f: RhythmField): RhythmDrafts {
  const { [f]: _gone, ...rest } = drafts;
  return rest;
}

/** 확정(onBlur): 초안이 있고 비어 있지 않으면 save 를 한 번 부른다. 돌려주는 것은 그 칸 초안을 뺀 초안들 */
export async function commitDraft(drafts: RhythmDrafts, f: RhythmField, save: (f: RhythmField, raw: string) => unknown): Promise<RhythmDrafts> {
  const raw = drafts[f];
  if (raw !== undefined && raw.trim() !== "") await save(f, raw);
  return dropDraft(drafts, f);
}

/** 다음 예정 한 줄(「다음 브리핑 12월 9일 08:00」) */
export function nextLine(state: RhythmState): string {
  const f = (iso: string) => {
    const d = wallClock(Date.parse(iso));
    return `${monthDay(d.getUTCMonth() + 1, d.getUTCDate())} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  };
  return t("today.rhyNext", { briefing: f(state.next.briefing), wrap: f(state.next.wrap) });
}

// 소리 흐름(core g2/sound.ts — 소리 상황 1단계)의 글 — 순수 함수(시험: sounds.test.ts).
import { localHm } from "@otto/shared/tz";
import type { PlaceName, SoundRun } from "./api.ts";
import { t } from "./i18n.ts";

// 읽을 때마다 지금 언어(getter)
export const SOUND_LABEL: Record<string, string> = {
  get talk() { return t("heard.soundTalk"); },
  get music() { return t("heard.soundMusic"); },
  get vehicle() { return t("heard.soundVehicle"); },
  get kitchen() { return t("heard.soundKitchen"); },
  get home() { return t("heard.soundHome"); },
  get outdoor() { return t("heard.soundOutdoor"); },
  get noise() { return t("heard.soundNoise"); },
  get other() { return t("heard.soundOther"); },
};

/** 보일 토막: 잡음·조용함은 빼고(hideNoise), 짧은 토막(minMinutes 아래)도 뺀다 */
export function visibleRuns(runs: SoundRun[], o: { hideNoise: boolean; minMinutes: number }): SoundRun[] {
  return runs.filter((r) => (!o.hideNoise || r.main !== "noise") && r.minutes >= o.minMinutes);
}

const hm = (iso: string) => localHm(Date.parse(iso));
const mins = (n: number) => (n < 60 ? t("heard.mins", { n }) : n % 60 ? t("heard.hoursMins", { h: Math.floor(n / 60), m: n % 60 }) : t("heard.hours", { h: Math.floor(n / 60) }));

/** "14:02~14:20 · 음악 · 18분" */
export const runText = (r: SoundRun) => `${hm(r.from)}~${hm(r.to)}, ${SOUND_LABEL[r.main] ?? r.main}, ${mins(r.minutes)}`;

/** 머문 곳 이름: "스타벅스 역삼점(카페) · 역삼1동", 장소가 없으면 동네만, 이름이 아직 없으면 좌표 */
export function placeText(s: { lat: number; lon: number; name?: PlaceName | null }): string {
  const n = s.name;
  if (n?.place) return `${n.place}${n.category ? `(${n.category})` : ""}${n.region ? `, ${n.region}` : ""}`;
  if (n?.region) return n.region;
  return `${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}`;
}

/** 머문 곳 한 줄: "09:10~11:05 · 1시간 55분 · 스타벅스 역삼점(카페) · 역삼1동" */
export function stayText(s: { from: string; to: string; lat: number; lon: number; name?: PlaceName | null }): string {
  const n = Math.round((Date.parse(s.to) - Date.parse(s.from)) / 60_000);
  return `${hm(s.from)}~${hm(s.to)}, ${mins(n)}, ${placeText(s)}`;
}

/** 찾은 노래 한 줄 — "14:05 아이유 — 밤편지" */
export function songText(s: { at: string; artist: string; title: string }): string {
  return `${hm(s.at)} ${s.artist} — ${s.title}`;
}

/** 하루 합계: 갈래별 분(잡음 제외), 많은 순 — "말소리 3시간 2분 · 음악 48분" */
export function daySummary(runs: SoundRun[]): string {
  const by = new Map<string, number>();
  for (const r of runs) if (r.main !== "noise") by.set(r.main, (by.get(r.main) ?? 0) + r.minutes);
  return [...by.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${SOUND_LABEL[k] ?? k} ${mins(n)}`)
    .join(", ");
}

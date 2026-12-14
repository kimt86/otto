// 기록 렌즈 B(D2-5 — 글·읽은 것·사진·다닌 곳·보관함·내가 만든 렌즈. 영상 글은 O-39 에 도구로 옮김)가 함께 쓰는 작은 셈.
// 날짜 글(「12월 8일 월」)·구간·이 기기 시각·잠깐 담아 두기. 화면 밖 순수 함수라 시험한다.
import type { DateRange } from "../lens-types.ts";
import { language } from "../../i18n.ts";

const DOW = "일월화수목금토"; // i18n-ignore — 한국어 요일 한 자(영어는 Intl)

/** YYYY-MM-DD → 날짜(이 기기 자정) */
export const dateOf = (iso: string) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
/** 날짜 → YYYY-MM-DD(이 기기) */
export const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIso = (now = Date.now()) => isoOf(new Date(now));
export const addDays = (iso: string, n: number) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
/** 그 달의 같은 날(없으면 말일). n 달 앞뒤 */
export function addMonths(iso: string, n: number): string {
  const d = dateOf(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return isoOf(d);
}

/** 2026-12-08 → 「12월 8일 화」 · en 「Tue, Dec 8」 */
export const dayLabel = (iso: string) =>
  language() === "en"
    ? dateOf(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일 ${DOW[dateOf(iso).getDay()]}`; // i18n-ignore — 한국어 날짜 글
/** 2026-12-08 → 「12월 8일 화요일」 · en 「Tuesday, December 8」 */
export const longDayLabel = (iso: string) =>
  language() === "en" ? dateOf(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) : `${dayLabel(iso)}요일`; // i18n-ignore — 한국어 날짜 글
/** 2026-12-08 → 「12.8」 */
export const dotDay = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;

/** ISO 시각 → 이 기기 YYYY-MM-DD·HH:MM. 못 읽으면 null */
export function localStamp(iso: string | null | undefined): { date: string; time: string } | null {
  if (!iso) return null;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  return { date: isoOf(t), time: `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}` };
}

export const inRange = (iso: string | null | undefined, r: DateRange) => !!iso && iso >= r.from && iso <= r.to;

/** 그 달의 날 칸들(1일 ~ 말일, YYYY-MM-DD) */
export function monthDays(iso: string): string[] {
  const d = dateOf(iso);
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => isoOf(new Date(d.getFullYear(), d.getMonth(), i + 1)));
}

/** 「1,250」 — 정수면 쉼표, 아니면 소수 한 자리 */
export const num = (n: number) => (Number.isInteger(n) ? n.toLocaleString("ko-KR") : (Math.round(n * 10) / 10).toLocaleString("ko-KR"));

/** 받침이 있나(마지막 글자) — 「을/를」 고르기 */
export function hasBatchim(word: string): boolean {
  const c = word.trim().slice(-1).charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 !== 0;
  return /[136780lmn]$/i.test(word.trim());
}
export const josa = (word: string, withB: string, without: string) => (hasBatchim(word) ? withB : without);

// ── 잠깐 담아 두기(같은 목록을 렌즈·대표 자리가 함께 부를 때 한 번만) ──
const memo = new Map<string, { at: number; p: Promise<unknown> }>();
/** key 로 ttl 동안 같은 약속을 돌려준다. 실패하면 담지 않는다 */
export function cached<T>(key: string, ttlMs: number, run: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = memo.get(key);
  if (hit && now - hit.at < ttlMs) return hit.p as Promise<T>;
  const p = run();
  memo.set(key, { at: now, p });
  p.catch(() => {
    if (memo.get(key)?.p === p) memo.delete(key);
  });
  return p;
}
/** key 가 prefix 로 시작하는 것을 잊는다(고친 뒤) */
export function forget(prefix = ""): void {
  for (const k of [...memo.keys()]) if (k.startsWith(prefix)) memo.delete(k);
}

/** 렌즈가 기록을 고쳤다 — 흐름이 다시 읽게 알린다(records/book 이 듣는다. 서버 records.changed 도 따로 온다) */
export const LENS_CHANGED = "otto:lens-changed";
export function lensChanged(lens: string): void {
  forget();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(LENS_CHANGED, { detail: { lens } }));
}
/** 다른 렌즈로 옮겨 달라(내가 만든 렌즈를 막 만든 뒤) — records/book 이 듣는다 */
export const LENS_OPEN = "otto:lens-open";
export function openLens(id: string): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(LENS_OPEN, { detail: { id } }));
}

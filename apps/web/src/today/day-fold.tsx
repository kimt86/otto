// 하루 접기(docs/design.md §6-4) — 저녁판 끝의 「오늘 닫기」를 누르면 하루 줄이 위아래로 접혀 날 머리와 요약 한 줄이 되고,
// 그 장이 자리 줄의 「기록」 낱말로 미끄러져 들어간다. 닫은 날은 기기에 적어 두고(otto.dayClosed = YYYY-MM-DD) 오늘 화면은 접힌 장으로 보인다.
// 기록을 열면 그 날 머리에 「닫은 하루」 요약 줄이 붙는다(records/book — closedDayOf). 방금 닫았으면 인주 씻김 4초.
import { useCallback, useState } from "react";
import { MOTION, prefersReducedMotion, WordLinks } from "../design/index.ts";
import { useT } from "../i18n.ts";

export const DAY_CLOSED_KEY = "otto.dayClosed";
/** 닫은 하루의 요약 한 줄과 닫은 시각(기록 흐름의 날 머리가 읽는다) — { date, line, at } */
export const DAY_CLOSED_NOTE_KEY = "otto.dayClosedNote";
/** 이만큼 안에 기록을 열면 「방금 닫음」 — 그 줄에 인주 씻김 4초 */
export const JUST_CLOSED_MS = 2 * 60_000;

const read = (): string | null => {
  try {
    return localStorage.getItem(DAY_CLOSED_KEY);
  } catch {
    return null;
  }
};

export interface ClosedDayNote {
  date: string;
  line: string;
  at: number;
}

/** 닫은 하루 요약(기록 흐름) — 닫은 날 표지(otto.dayClosed)와 날짜가 같을 때만 */
export function readClosedDay(): ClosedDayNote | null {
  try {
    const date = localStorage.getItem(DAY_CLOSED_KEY);
    const raw = localStorage.getItem(DAY_CLOSED_NOTE_KEY);
    if (!date || !raw) return null;
    const n = JSON.parse(raw) as Partial<ClosedDayNote>;
    if (n.date !== date || typeof n.line !== "string" || typeof n.at !== "number") return null;
    return { date, line: n.line, at: n.at };
  } catch {
    return null;
  }
}

/** 이 날을 닫았나 — 기기마다(서버에 적지 않음: 화면 모양일 뿐) */
export function useDayFold(date: string) {
  const [closedDay, setClosedDay] = useState<string | null>(read);
  const close = useCallback(
    (line?: string) => {
      try {
        localStorage.setItem(DAY_CLOSED_KEY, date);
        if (line) localStorage.setItem(DAY_CLOSED_NOTE_KEY, JSON.stringify({ date, line, at: Date.now() }));
      } catch {
        /* 저장 못 해도 이번 화면은 접는다 */
      }
      setClosedDay(date);
    },
    [date],
  );
  const open = useCallback(() => {
    try {
      localStorage.removeItem(DAY_CLOSED_KEY);
      localStorage.removeItem(DAY_CLOSED_NOTE_KEY);
    } catch {
      /* 무시 */
    }
    setClosedDay(null);
  }, []);
  return { closed: closedDay === date, close, open };
}

/** 지금 보이는 「기록」 자리 낱말(폰 자리 줄 또는 넓은 화면 목차 단) */
export function recordsTarget(doc: Document = document): HTMLElement | null {
  for (const el of doc.querySelectorAll<HTMLElement>('a[href="#/records"]')) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/**
 * 접는 움직임: ① 하루 줄이 「지금 보이는 영역의 위쪽」(보통 하루 줄 첫머리, 「오늘 닫기」 바로 아래)으로 접힌다(turn)
 * — 긴 하루 줄의 제 가운데로 접으면 그 점이 화면 아래 밖이라 빈 화면만 보였다(D2-9 advisor 6).
 * ② 접히는 동안 그 선 위에 날 머리 + 요약 장이 화면 안에서 떠오르고 ③ 「기록」 낱말로 줄어들며 미끄러진다(land) ④ 낱말에 인주 점이 톡.
 * 움직임 줄이기면 바로 끝낸다.
 */
export async function foldDay(day: HTMLElement | null, card: { head: string; line: string }): Promise<void> {
  if (!day || prefersReducedMotion() || typeof day.animate !== "function") return;
  const r = day.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight;
  // 접는 선(요소 안 px): 보이는 부분의 위쪽. 하루 줄 머리가 보이면 0
  const oy = Math.min(Math.max(-r.top + 8, 0), Math.max(r.height - 1, 0));
  const lineY = Math.min(Math.max(r.top + oy, 8), vh - 220);
  const turn = { duration: MOTION.turn.ms, easing: MOTION.turn.ease, fill: "forwards" as const };
  day.style.transformOrigin = `50% ${oy}px`;
  const folding = day.animate(
    [
      { opacity: 1, transform: "scaleY(1)" },
      { opacity: 0.5, transform: "scaleY(.5)", offset: 0.55 },
      { opacity: 0, transform: "scaleY(.02)" },
    ],
    turn,
  );
  const sheet = document.createElement("div");
  // 저녁판(먹지) 위에서 접으면 장도 먹지로 — body 에 붙으니 테마를 손으로 잇는다
  sheet.className = day.closest(".d-dark") ? "today-fold__flying d-dark" : "today-fold__flying";
  sheet.setAttribute("aria-hidden", "true");
  const h = document.createElement("p");
  h.className = "t-label";
  h.textContent = card.head;
  const l = document.createElement("p");
  l.className = "t-body";
  l.textContent = card.line;
  sheet.append(h, l);
  sheet.style.left = `${r.left}px`;
  sheet.style.top = `${lineY}px`;
  sheet.style.width = `${Math.min(r.width, 520)}px`;
  document.body.append(sheet);
  // 접히는 뒤 절반 동안 장이 그 선에서 떠오른다 — 빈 화면 구간이 없게
  const rise = sheet.animate(
    [
      { opacity: 0, transform: "scaleY(.3)" },
      { opacity: 1, transform: "scaleY(1)" },
    ],
    { duration: MOTION.turn.ms * 0.55, delay: MOTION.turn.ms * 0.4, easing: MOTION.turn.ease, fill: "backwards" },
  );
  await Promise.all([folding.finished.catch(() => {}), rise.finished.catch(() => {})]);
  await new Promise((res) => setTimeout(res, 220));
  const target = recordsTarget();
  if (target) {
    const s = sheet.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    const dx = t.left + t.width / 2 - (s.left + s.width / 2);
    const dy = t.top + t.height / 2 - (s.top + s.height / 2);
    await sheet
      .animate(
        [
          { transform: "translate(0,0) scale(1)", opacity: 1 },
          { transform: `translate(${dx * 0.35}px, ${dy * 0.25}px) scale(.7)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${dx}px, ${dy}px) scale(.06)`, opacity: 0.25 },
        ],
        { duration: MOTION.land.ms + 200, easing: MOTION.turn.ease, fill: "forwards" },
      )
      .finished.catch(() => {});
    target.classList.add("today-fold__landed");
    setTimeout(() => target.classList.remove("today-fold__landed"), 1600);
  }
  sheet.remove();
}

/** 접힌 하루: 날 머리 + 요약 한 줄 + 「다시 펼치기 · 기록에서 보기」 */
export function FoldedDay({ head, line, onOpen }: { head: string; line: string; onOpen: () => void }) {
  const t = useT();
  return (
    <section className="today-fold" data-part="day-folded" aria-label={t("today.foldLabel")}>
      <p className="t-label today-fold__head">{head}</p>
      <p className="t-lead today-fold__line">{line}</p>
      <WordLinks
        className="today-fold__acts"
        items={[
          { label: t("today.viewInRecords"), href: "#/records/all/day" },
          { label: t("today.reopen"), onClick: onOpen },
        ]}
      />
    </section>
  );
}

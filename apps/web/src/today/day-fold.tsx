// 하루 접기(docs/design.md §6-4) — 저녁판 끝의 「오늘 닫기」를 누르면 하루 줄이 위아래로 접혀 날 머리와 요약 한 줄이 되고,
// 그 장이 자리 줄의 「기록」 낱말로 미끄러져 들어간다. 닫은 날은 기기에 적어 두고(otto.dayClosed = YYYY-MM-DD) 오늘 화면은 접힌 장으로 보인다.
// 「기록을 열면 그 장이 흐름 맨 위」는 기록 흐름(D2-3)이 합쳐진 뒤 붙인다(open-items/D2-9.md).
import { useCallback, useState } from "react";
import { MOTION, prefersReducedMotion, WordLinks } from "../design/index.ts";

export const DAY_CLOSED_KEY = "otto.dayClosed";

const read = (): string | null => {
  try {
    return localStorage.getItem(DAY_CLOSED_KEY);
  } catch {
    return null;
  }
};

/** 이 날을 닫았나 — 기기마다(서버에 적지 않음: 화면 모양일 뿐) */
export function useDayFold(date: string) {
  const [closedDay, setClosedDay] = useState<string | null>(read);
  const close = useCallback(() => {
    try {
      localStorage.setItem(DAY_CLOSED_KEY, date);
    } catch {
      /* 저장 못 해도 이번 화면은 접는다 */
    }
    setClosedDay(date);
  }, [date]);
  const open = useCallback(() => {
    try {
      localStorage.removeItem(DAY_CLOSED_KEY);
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
 * 접는 움직임: ① 하루 줄이 가운데로 접힌다(turn) ② 남은 장(날 머리 + 요약)이 「기록」 낱말로 줄어들며 미끄러진다(land)
 * ③ 그 낱말에 인주 점이 톡. 움직임 줄이기면 바로 끝낸다.
 */
export async function foldDay(day: HTMLElement | null, card: { head: string; line: string }): Promise<void> {
  if (!day || prefersReducedMotion() || typeof day.animate !== "function") return;
  const turn = { duration: MOTION.turn.ms, easing: MOTION.turn.ease, fill: "forwards" as const };
  await day.animate(
    [
      { clipPath: "inset(0 0 0 0)", opacity: 1, transform: "scaleY(1)" },
      { clipPath: "inset(48% 0 48% 0)", opacity: 0.6, transform: "scaleY(.06)" },
    ],
    turn,
  ).finished.catch(() => {});
  const from = day.getBoundingClientRect();
  const sheet = document.createElement("div");
  sheet.className = "today-fold__flying";
  sheet.setAttribute("aria-hidden", "true");
  const h = document.createElement("p");
  h.className = "t-label";
  h.textContent = card.head;
  const l = document.createElement("p");
  l.className = "t-body";
  l.textContent = card.line;
  sheet.append(h, l);
  sheet.style.left = `${from.left}px`;
  sheet.style.top = `${Math.max(from.top - 40, 8)}px`;
  sheet.style.width = `${Math.min(from.width, 520)}px`;
  document.body.append(sheet);
  const target = recordsTarget();
  if (target) {
    const s = sheet.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    const dx = t.left + t.width / 2 - (s.left + s.width / 2);
    const dy = t.top + t.height / 2 - (s.top + s.height / 2);
    await sheet.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${dx * 0.4}px, ${dy * 0.15}px) scale(.8)`, opacity: 1, offset: 0.35 },
        { transform: `translate(${dx}px, ${dy}px) scale(.08)`, opacity: 0.2 },
      ],
      { duration: MOTION.land.ms + 200, easing: MOTION.turn.ease, fill: "forwards" },
    ).finished.catch(() => {});
    target.classList.add("today-fold__landed");
    setTimeout(() => target.classList.remove("today-fold__landed"), 1600);
  }
  sheet.remove();
}

/** 접힌 하루: 날 머리 + 요약 한 줄 + 「다시 펼치기 · 기록에서 보기」 */
export function FoldedDay({ head, line, onOpen }: { head: string; line: string; onOpen: () => void }) {
  return (
    <section className="today-fold" data-part="day-folded" aria-label="닫은 하루">
      <p className="t-label today-fold__head">{head}</p>
      <p className="t-lead today-fold__line">{line}</p>
      <WordLinks
        className="today-fold__acts"
        items={[
          { label: "기록에서 보기", href: "#/records" },
          { label: "다시 펼치기", onClick: onOpen },
        ]}
      />
    </section>
  );
}

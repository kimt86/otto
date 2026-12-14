// 오늘 장의 빈 자리 — docs/design.md §5.3 「날 머리」·§3 SlotLine.
// 아직 없는 종류가 ink-3 점선 줄 「일기 — 아직」으로 보인다. 누르면 OTTO 줄에 「일기: 」가 채워진다.
// 빈 곳은 core GET /api/records/gaps?date= (그날 기록이 없는 daily 기록) + 때가 지난 끼니(book-data.ts todaySlots).
import { useEffect, useState } from "react";
import { GrainDot } from "../../design/index.ts";
import { fillLine } from "../../shell/line-events.ts";
import { recordsApi } from "../records-api.ts";
import type { Slot } from "./book-data.ts";
import { useT } from "../../i18n.ts";

/** 그날 빈 곳(core). 못 읽으면 빈 목록(빈 자리는 덤이라 오류 줄을 띄우지 않는다) */
export function useGaps(date: string, nonce: number): { app: string }[] {
  const [gaps, setGaps] = useState<{ app: string }[]>([]);
  useEffect(() => {
    let live = true;
    recordsApi
      .gaps(date)
      .then((r) => live && setGaps(r.gaps))
      .catch(() => live && setGaps([]));
    return () => {
      live = false;
    };
  }, [date, nonce]);
  return gaps;
}

export function SlotLines({ slots, onFill = fillLine }: { slots: Slot[]; onFill?: (text: string) => void }) {
  const t = useT();
  if (!slots.length) return null;
  return (
    <ul className="book-slots" aria-label={t("records.slotsLabel")}>
      {slots.map((s) => (
        <li key={s.label}>
          <button type="button" className="book-slot" onClick={() => onFill(s.fill || `${s.label} `)}>
            <span className="book-slot__time" aria-hidden="true" />
            <span className="book-slot__dot" aria-hidden="true">
              <GrainDot grain={s.grain} />
            </span>
            <span className="book-slot__label t-body">{s.label}</span>
            <span className="book-slot__fill" aria-hidden="true" />
            <span className="book-slot__hint t-caption">{t("records.slotNotYet")}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

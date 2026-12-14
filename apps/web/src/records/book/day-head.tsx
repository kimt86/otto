// 날 머리 — docs/design.md §5.3 「날 머리」: 명조 19 「12월 8일 화」 + 오른쪽 caption 그날 요약(「지출 34,500 · 달리기 · 일기」).
// 흐름을 내려가는 동안 지금 보는 날의 머리가 위에 붙어 따라온다(sticky). 오늘은 날짜 앞 인주 점.
import { dayHeadText } from "./dates.ts";
import { useT } from "../../i18n.ts";

export function DayHead({ date, today, summary, id }: { date: string; today: boolean; summary: string; id?: string }) {
  const t = useT();
  return (
    <header className={`book-day__head${today ? " book-day__head--today" : ""}`} id={id}>
      <h2 className="book-day__date">
        {today && <span className="book-day__now" aria-label={t("records.today")} />}
        {dayHeadText(date)}
      </h2>
      {summary && <p className="book-day__sum t-caption">{summary}</p>}
    </header>
  );
}

// 직접 만드는 앱 요약 보기(G2-2 — 모모 nanalog/custom/custom-app.tsx 의 StatsView·SplitStats·HabitView 를 OTTO 카드 칸으로 옮김).
// 목록 위 카드 격자(chart.tsx CustomViews)에 그림 보기와 나란히 놓인다. 셈은 views.ts(measureValue·measureText·inBucket·habit).
// 통계 — 이번 기간(지난 기간 덧글)·전체 KPI 두 줄, 나눠 보기(by)면 칸 값마다 표 둘(이번 기간·전체). 카드 칸 전체 폭.
// 잔디 — 최근 n주 요일 격자(월~일 세로, 오래된 주부터 가로) + 이어 한 날·이번 달. 격자 자리는 CSS grid 흐름만(style 속성 없음).
import { Kpi, KpiRow } from "../../design/legacy/legacy-ui.tsx";
import type { CustomColDef, CustomSpecInfo } from "../extra-api.ts";
import type { Row } from "../model.ts";
import { habit, inBucket, lastBuckets, measureText, measureValue, splitRows, type HabitView, type Per, type StatsView } from "./views.ts";

export const PER_NOW: Record<Per, string> = { day: "오늘", week: "이번 주", month: "이번 달" };
export const PER_PREV: Record<Per, string> = { day: "어제", week: "지난주", month: "지난달" };

/** 나눠 본 통계 표 — 줄 = 칸 값, 열 = 항목 */
function SplitTable({ spec, view, col, rows, head }: { spec: CustomSpecInfo; view: StatsView; col: CustomColDef; rows: Row[]; head: string }) {
  const groups = splitRows(rows, col);
  return (
    <>
      <h4 className="nlcu-head">
        {head} <span>{col.header}별</span>
      </h4>
      {groups.length === 0 ? (
        <p className="nlr-empty">기록이 없어요.</p>
      ) : (
        <div className="nlcu-table-wrap">
          <table className="nlcu-table">
            <thead>
              <tr>
                <th scope="col">{col.header}</th>
                {view.items.map((m, i) => (
                  <th key={i} scope="col">
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.label}>
                  <th scope="row">{g.label}</th>
                  {view.items.map((m, i) => (
                    <td key={i}>{measureText(measureValue(g.rows, m, spec.date), m, spec.cols)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** 통계 카드 — 이번 기간·전체(지난 기간은 덧글) */
export function StatsCard({ spec, view, rows, today }: { spec: CustomSpecInfo; view: StatsView; rows: Row[]; today: string }) {
  const dateKey = spec.date!;
  const [now, prev] = lastBuckets(today, view.per, 2).reverse() as [string, string];
  const cur = inBucket(rows, dateKey, view.per, now);
  const last = inBucket(rows, dateKey, view.per, prev);
  const title = view.title || "통계";
  const byCol = view.by ? spec.cols.find((c) => c.key === view.by) : undefined;
  const text = (rs: Row[], m: StatsView["items"][number]) => measureText(measureValue(rs, m, dateKey), m, spec.cols);
  return (
    <section className="nlcu-card nlcu-card--wide" aria-label={title}>
      <h3 className="nlcu-card__title">
        {title}
        <span>
          {PER_NOW[view.per]}, 전체 {rows.length}줄
        </span>
      </h3>
      {byCol ? (
        <>
          <SplitTable spec={spec} view={view} col={byCol} rows={cur} head={PER_NOW[view.per]} />
          <SplitTable spec={spec} view={view} col={byCol} rows={rows} head="전체" />
        </>
      ) : (
        <>
          <h4 className="nlcu-head">{PER_NOW[view.per]}</h4>
          <KpiRow label={PER_NOW[view.per]}>
            {view.items.map((m, i) => (
              <Kpi key={i} label={m.label} value={text(cur, m)} sub={`${PER_PREV[view.per]} ${text(last, m)}`} />
            ))}
          </KpiRow>
          <h4 className="nlcu-head">전체</h4>
          <KpiRow label="전체">
            {view.items.map((m, i) => (
              <Kpi key={i} label={m.label} value={text(rows, m)} />
            ))}
          </KpiRow>
        </>
      )}
    </section>
  );
}

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

/** 잔디 카드 — 최근 n주 요일 격자 + 이어 한 날·이번 달 */
export function HabitCard({ spec, view, rows, today }: { spec: CustomSpecInfo; view: HabitView; rows: Row[]; today: string }) {
  const h = habit(rows, spec.date!, view.where, today, view.weeks);
  const title = view.title || "날마다";
  const hits = h.weeks.flat().filter((c) => c.hit).length;
  return (
    <section className="nlcu-card" aria-label={title}>
      <h3 className="nlcu-card__title">
        {title} <span>최근 {view.weeks}주</span>
      </h3>
      <p className="nlcu-habit__sum">
        이어 한 날 <b>{h.streak}일</b>, 이번 달 <b>{h.month}일</b>
      </p>
      <div className="nlcu-habit" role="img" aria-label={`최근 ${view.weeks}주 중 한 날 ${hits}일`}>
        {WEEKDAYS.map((d, i) => (
          <span key={d} className="nlcu-habit__day" aria-hidden="true">
            {i % 2 === 0 ? d : ""}
          </span>
        ))}
        {h.weeks.flatMap((w) =>
          w.map((c) => (
            <i
              key={c.day}
              title={`${c.day}${c.hit ? " ✓" : ""}`}
              data-day={c.day}
              className={`nlcu-habit__cell${c.future ? " nlcu-habit__cell--future" : c.hit ? " nlcu-habit__cell--hit" : ""}${c.day === today ? " nlcu-habit__cell--today" : ""}`}
            />
          )),
        )}
      </div>
    </section>
  );
}

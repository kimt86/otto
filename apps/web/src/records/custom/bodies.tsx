// 직접 만드는 앱 몸 보기(G2-2 — 모모 nanalog/custom/custom-app.tsx 의 ListView·ChecklistView·BoardView·CardsView 를 OTTO 줄로 옮김).
// 정의서에 몸 보기(목록·체크리스트·칸반·카드)가 있으면 목록 자리에 그 보기를 그리고, 위에 보기 고르기(정의서 보기들 + 「찾기」 = OTTO 찾기 목록).
// 몸 보기가 없으면 children(찾기 목록)만 — 지금 화면 그대로. 줄이 하나도 없을 때도 찾기 목록(빈 안내)으로.
// 체크리스트 동그라미·칸반 칸 바꾸기는 onToggle·onMove 로 넘기고, 화면(custom-app.tsx)이 custom-flow toggleCheck·moveToLane 으로 그 칸 하나만 PATCH 한다.
// 셈(차례·묶음)은 views.ts. 사진 칸이 OTTO 에 없어 카드의 photo 는 그리지 않는다(open-items G2-2).
import { useState, type ReactNode } from "react";
import { Segmented } from "../kit.tsx";
import type { CustomSpecInfo } from "../extra-api.ts";
import type { Row } from "../model.ts";
import { Deletable } from "../record-delete.tsx";
import { rowSub, rowText } from "./custom-flow.ts";
import { BLANK_LANE, boardLanes, cardsOrder, checklistOrder, groupLabel, groupRows, measureText, measureValue, type BoardView, type BodyView, type CardsView, type ChecklistView, type ListView } from "./views.ts";

export const VIEW_NAME: Record<BodyView["kind"], string> = { list: "목록", checklist: "체크리스트", board: "칸반", cards: "카드" };
/** 보기 고르기의 마지막 칸 — OTTO 찾기 목록 */
export const SEARCH_PICK = "search";

export interface BodyActions {
  onOpen: (r: Row) => void;
  /** 체크리스트 동그라미 — 그 줄 check 칸 뒤집기 */
  onToggle: (r: Row, check: string) => void;
  /** 칸반 옮기기 — 그 줄 by 칸을 lane 값으로(빈 글 = 비움) */
  onMove: (r: Row, by: string, lane: string) => void;
  /** 지금 고치는 줄(그 줄 단추를 잠근다) */
  busyId?: string | null;
}

interface BodyProps<V> extends BodyActions {
  spec: CustomSpecInfo;
  view: V;
  rows: Row[];
  today: string;
}

/** 날짜 글 — 12월 8일 */
const dateText = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? `${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일` : "");

function RowButton({ spec, r, onOpen, extra }: { spec: CustomSpecInfo; r: Row; onOpen: (r: Row) => void; extra?: string }) {
  const sub = [extra, rowSub(spec, r)].filter(Boolean).join(", ");
  return (
    <button type="button" className={`nlr-row${r.problems.length ? " nlr-row--problem" : ""}`} onClick={() => onOpen(r)}>
      <span className="nlr-row__title">{rowText(spec, r)}</span>
      {sub && <span className="nlr-row__sub">{sub}</span>}
    </button>
  );
}

/** 목록 — 날짜 칸으로 묶고(늦은 것부터) 묶음 머리에 합계(total) */
export function ListBody({ spec, view, rows, today, onOpen }: BodyProps<ListView>) {
  const groups = groupRows(rows, spec.date, view.group);
  return (
    <div className="nlcu-body">
      {groups.map((g) => (
        <section key={g.key || "all"} className="nlcu-group" aria-label={g.key ? groupLabel(g.key, view.group, today) : "목록"}>
          {view.group !== "none" && (
            <h3 className="nlcu-head">
              {groupLabel(g.key, view.group, today)}
              {view.total && <span>{measureText(measureValue(g.rows, view.total, spec.date), view.total, spec.cols)}</span>}
            </h3>
          )}
          <ul className="nlr-list">
            {g.rows.map((r) => (
              <Deletable key={r.id} item={r} as="li">
                <RowButton spec={spec} r={r} onOpen={onOpen} />
              </Deletable>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** 체크리스트 — 남은 것(날짜 이른 것부터) 위, 끝낸 것(늦은 것부터) 아래 흐리게. 동그라미를 누르면 그 칸만 PATCH */
export function ChecklistBody({ spec, view, rows, onOpen, onToggle, busyId }: BodyProps<ChecklistView>) {
  const { open, done } = checklistOrder(rows, view.check, spec.date);
  const header = spec.cols.find((c) => c.key === view.check)?.header ?? "";
  const item = (r: Row) => {
    const on = r.values[view.check] === true;
    const d = spec.date ? dateText(r.values[spec.date]) : "";
    return (
      <Deletable key={r.id} item={r} as="li" className={on ? "nlcu-check--done" : ""}>
        <span className="nlcu-check">
          <button
            type="button"
            className={`nlcu-check__box${on ? " nlcu-check__box--on" : ""}`}
            role="checkbox"
            aria-checked={on}
            aria-label={`${rowText(spec, r)} — ${header}`}
            disabled={busyId === r.id}
            onClick={() => onToggle(r, view.check)}
          />
          <RowButton spec={spec} r={r} onOpen={onOpen} {...(d ? { extra: d } : {})} />
        </span>
      </Deletable>
    );
  };
  return (
    <div className="nlcu-body">
      <section className="nlcu-group" aria-label="남은 것">
        <h3 className="nlcu-head">
          남은 것 <span>{open.length}개</span>
        </h3>
        {open.length ? <ul className="nlr-list">{open.map(item)}</ul> : <p className="nlr-empty">다 했어요.</p>}
      </section>
      {done.length > 0 && (
        <section className="nlcu-group" aria-label="끝낸 것">
          <h3 className="nlcu-head">
            {header || "끝낸 것"} <span>{done.length}개</span>
          </h3>
          <ul className="nlr-list">{done.map(item)}</ul>
        </section>
      )}
    </div>
  );
}

/** 칸반 — 고를 값마다 열(빈 열도), 카드 아래 고르기로 다른 열로 옮긴다(그 칸만 PATCH) */
export function BoardBody({ spec, view, rows, onOpen, onMove, busyId }: BodyProps<BoardView>) {
  const col = spec.cols.find((c) => c.key === view.by)!;
  const lanes = boardLanes(rows, col);
  return (
    <div className="nlcu-board">
      {lanes.map((l) => (
        <section key={l.label} className="nlcu-lane" aria-label={l.label}>
          <h3 className="nlcu-head">
            {l.label} <span>{l.rows.length}</span>
          </h3>
          <ul className="nlcu-lane__cards">
            {l.rows.map((r) => {
              const sub = rowSub(spec, r);
              const extra = l.label !== BLANK_LANE && !col.options?.includes(l.label) ? [l.label] : [];
              return (
                <Deletable key={r.id} item={r} as="li">
                  <div className="nlcu-bcard">
                    <button type="button" className="nlcu-bcard__main" onClick={() => onOpen(r)}>
                      <span className="nlr-row__title">{rowText(spec, r)}</span>
                      {sub && <span className="nlr-row__sub">{sub}</span>}
                    </button>
                    <select aria-label={`${col.header} 바꾸기`} value={typeof r.values[col.key] === "string" ? (r.values[col.key] as string) : ""} disabled={busyId === r.id} onChange={(e) => onMove(r, col.key, e.target.value)}>
                      <option value="">{BLANK_LANE}</option>
                      {[...(col.options ?? []), ...extra].map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>
                </Deletable>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** 카드 — 날짜 늦은 것부터(없으면 최근에 넣은 것부터) 격자 */
export function CardsBody({ spec, rows, onOpen }: BodyProps<CardsView>) {
  return (
    <ul className="nlcu-cards">
      {cardsOrder(rows, spec.date).map((r) => {
        const sub = rowSub(spec, r);
        const d = spec.date ? dateText(r.values[spec.date]) : "";
        return (
          <Deletable key={r.id} item={r} as="li">
            <button type="button" className={`nlcu-ccard${r.problems.length ? " nlcu-ccard--problem" : ""}`} onClick={() => onOpen(r)}>
              <span className="nlr-row__title">{rowText(spec, r)}</span>
              {sub && <span className="nlr-row__sub">{sub}</span>}
              {d && <span className="nlr-row__sub">{d}</span>}
            </button>
          </Deletable>
        );
      })}
    </ul>
  );
}

/** 몸 보기 하나 */
export function BodyViewOf(props: BodyProps<BodyView>) {
  const { view } = props;
  switch (view.kind) {
    case "list":
      return <ListBody {...props} view={view} />;
    case "checklist":
      return <ChecklistBody {...props} view={view} />;
    case "board":
      return <BoardBody {...props} view={view} />;
    case "cards":
      return <CardsBody {...props} view={view} />;
  }
}

/**
 * 목록 자리 — 몸 보기가 없거나 줄이 없으면 children(찾기 목록) 그대로.
 * 있으면 보기 고르기(정의서 차례 + 「찾기」)와 고른 보기. 처음은 첫 보기(initial 로 바꿀 수 있다 — 시험용).
 */
export function CustomBody({ spec, views, rows, today, children, initial = "0", ...actions }: BodyActions & { spec: CustomSpecInfo; views: BodyView[]; rows: Row[]; today: string; children: ReactNode; initial?: string }) {
  const [pick, setPick] = useState(initial);
  if (!views.length || !rows.length) return <>{children}</>;
  const ix = Number(pick);
  const view = pick === SEARCH_PICK ? null : (views[Number.isInteger(ix) && ix < views.length ? ix : 0] ?? null);
  const options = [...views.map((v, i) => ({ value: String(i), label: v.title || VIEW_NAME[v.kind] })), { value: SEARCH_PICK, label: "찾기" }];
  return (
    <>
      <div className="nlcu-pick">
        <Segmented options={options} value={view ? String(views.indexOf(view)) : SEARCH_PICK} onChange={(v) => setPick(v)} label="보기" />
      </div>
      {view ? <BodyViewOf spec={spec} view={view} rows={rows} today={today} {...actions} /> : children}
    </>
  );
}

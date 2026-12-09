// 돈 렌즈 — docs/design.md §5.3. 기록장의 같은 흐름에서 돈 줄만 남기고 맨 위 대표 자리를 바꾼다.
// 대표 자리: numeral-xl 이번 달 지출 + 「지난달 이맘때보다 8만 적음」 + 날짜별 막대(오늘만 인주) + 분류별 낱말·숫자·진척 선.
// 「자산」은 낱말 전환(알약 탭 아님), 좌우 밀기 = 앞뒤 달(「← 11월 · 1월 →」 낱말로도). 지출·수입·차이 상자, 떠 있는 + 단추는 없다.
// 셈은 model.ts(U37b 가계부 셈을 옮김 — 이체는 지출·수입 합에 넣지 않는다), 읽기·쓰기는 /api/records/ledger.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Field, Numeral, Progress, Spark, WordLinks } from "../../../design/index.ts";
import { createDrag, shouldCommit } from "../../../design/gesture.ts";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import type { Row } from "../../model.ts";
import { daysInMonth, entryOf, latestDate, listRows, numText, patchChanged, plain, rowOfEntry, sameDayTime, str, todayStr } from "../kit/data.ts";
import { FieldPair, LineEditor, WordPick } from "../kit/editor.tsx";
import { LensLine } from "../kit/line.tsx";
import {
  accountBalances,
  amountText,
  compareLine,
  deltaText,
  inMonth,
  kindOf,
  lineTitle,
  monthlyBalances,
  moneySub,
  netSeries,
  num,
  openMonth,
  shiftMonth,
  spendByDay,
  splitBySign,
  topCategories,
  totals,
  type LedgerKind,
} from "./model.ts";
import "./lens.css";

const APP = "ledger";
const LENS = "money";

/** 12 → 12월 */
const mLabel = (m: string) => `${Number(m.slice(5, 7))}월`;

// ── 줄 ──

export function moneyEntry(r: Row): Entry {
  return entryOf(LENS, r, lineTitle(r), { time: sameDayTime(str(r, "date"), r.createdAt), amount: num(r) });
}

export async function loadMoney(range: DateRange): Promise<Entry[]> {
  return (await listRows(APP, range)).map(moneyEntry);
}

export function MoneyLine({ entry }: { entry: Entry }) {
  const r = rowOfEntry(entry);
  const k = kindOf(r);
  return (
    <LensLine
      title={lineTitle(r)}
      sub={moneySub(r)}
      num={amountText(r)}
      tone={k === "income" ? "pine" : k === "transfer" ? "quiet" : undefined}
      label={`${lineTitle(r)} ${k === "income" ? "수입" : k === "transfer" ? "이체" : "지출"} ${plain(num(r))}원`}
    />
  );
}

// ── 고치기 ──

const KINDS = [
  { id: "expense", label: "지출" },
  { id: "income", label: "수입" },
  { id: "transfer", label: "이체" },
] as const;

export function MoneyEditor({ entry, onDone }: { entry: Entry; onDone(): void }) {
  const r = rowOfEntry(entry);
  const [kind, setKind] = useState<LedgerKind>(kindOf(r));
  const [amount, setAmount] = useState(num(r) ? plain(num(r)) : "");
  const [category, setCategory] = useState(str(r, "category"));
  const [method, setMethod] = useState(str(r, "method"));
  const [memo, setMemo] = useState(str(r, "memo"));
  const [note, setNote] = useState(str(r, "note"));
  const after = () => ({ kind, amount: numText(amount), category: category.trim(), method: method.trim(), memo: memo.trim(), note: note.trim() });
  const dirty = JSON.stringify(after()) !== JSON.stringify({ kind: kindOf(r), amount: num(r) || null, category: str(r, "category"), method: str(r, "method"), memo: str(r, "memo"), note: str(r, "note") });
  const save = async () => {
    const v = after();
    if (v.amount === null || Number.isNaN(v.amount) || v.amount <= 0) return "금액을 숫자로 적어 주세요";
    await patchChanged(APP, r, v);
    return null;
  };
  const transfer = kind === "transfer";
  return (
    <LineEditor app={APP} row={r} title={lineTitle(r)} dirty={dirty} onSave={save} onDone={onDone}>
      <FieldPair>
        <Field label="금액" value={amount} onChange={setAmount} inputMode="numeric" autoFocus />
        <WordPick label="종류" items={KINDS} value={kind} onChange={setKind} />
      </FieldPair>
      <FieldPair>
        <Field label={transfer ? "받은 곳" : "분류"} value={category} onChange={setCategory} />
        <Field label={transfer ? "보낸 곳" : "결제 수단"} value={method} onChange={setMethod} />
      </FieldPair>
      <Field label="내용" value={memo} onChange={setMemo} />
      <Field label="메모" value={note} onChange={setNote} />
    </LineEditor>
  );
}

// ── 대표 자리 ──

/** 막대 위 끝 — 다른 날의 네 배를 넘는 날(월세 같은 큰 날)은 위를 잘라 다른 날이 보이게 한다. 잘린 날 목록과 함께 */
export function barCeiling(data: number[]): { ceil: number; cut: number[] } {
  const xs = data.filter((v) => v > 0).sort((a, b) => a - b);
  if (!xs.length) return { ceil: 1, cut: [] };
  const p75 = xs[Math.floor((xs.length - 1) * 0.75)]!;
  const normal = xs.filter((v) => v <= p75 * 4);
  const ceil = xs.length >= 4 && normal.length < xs.length ? normal[normal.length - 1]! * 1.15 : xs[xs.length - 1]!;
  return { ceil, cut: data.flatMap((v, i) => (v > ceil ? [i] : [])) };
}

/** 날짜별 막대 — 먹색, 오늘만 인주. 지나지 않은 날은 바닥 점. 잘린 날은 끝에 끊김 표시 + 아래 caption 으로 값 */
export function MoneyBars({ data, today, label, height = 72 }: { data: number[]; today?: number | undefined; label: string; height?: number }) {
  const { ceil, cut } = barCeiling(data);
  const n = data.length;
  const W = n * 12;
  return (
    <figure className="money-bars">
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" height={height} role="img" aria-label={label} className="money-bars__svg">
        <line className="money-bars__base" x1="0" x2={W} y1={height - 0.5} y2={height - 0.5} vectorEffect="non-scaling-stroke" />
        {data.map((v, i) => {
          const ahead = today !== undefined && i > today;
          if (ahead || v <= 0) return <rect key={i} className={`money-bars__nil${ahead ? " money-bars__nil--ahead" : ""}${i === today ? " money-bars__bar--today" : ""}`} x={i * 12 + 3} width={6} y={height - (i === today ? 3 : 2)} height={i === today ? 2 : 1} />;
          const h = Math.max(2, (Math.min(v, ceil) / ceil) * (height - 8));
          return (
            <g key={i}>
              <rect className={i === today ? "money-bars__bar money-bars__bar--today" : "money-bars__bar"} x={i * 12 + 2.5} width={7} y={height - 1 - h} height={h} />
              {v > ceil && <rect className="money-bars__cut" x={i * 12 + 1} width={10} y={height - 1 - h + 5} height={2} />}
            </g>
          );
        })}
      </svg>
      <figcaption className="money-head__axis t-caption">
        <span>1</span>
        <span>{Math.ceil(n / 2)}</span>
        <span>{n}</span>
        {today !== undefined && today >= 0 && today < n && (
          <span className="money-bars__today" style={{ left: `${((today + 0.5) / n) * 100}%` } as CSSProperties}>
            오늘
          </span>
        )}
      </figcaption>
      {cut.length > 0 && <p className="t-caption money-bars__cutnote">{cutNote(cut, data)}</p>}
    </figure>
  );
}

/** 잘라 그린 막대 설명 — 「1일 710,550원은 줄여 그렸어요」 */
export const cutNote = (cut: number[], data: number[]) => `${cut.map((i) => `${i + 1}일 ${plain(data[i]!)}원`).join(" · ")}은 줄여 그렸어요`;

/** 큰 숫자의 폭(글자 크기 배수) — 명조 숫자는 한 자리 0.56em, 쉼표 0.26em, 부호 0.6em(390px 폰에서 잰 값).
 *  CSS 가 이 값으로 「읽는 폭 ÷ 폭」과 72px 중 작은 쪽을 고른다 — 1,767,150 은 약 56px, 13,176,878 은 약 50px 로 줄어 단위 「원」까지 화면 안에 든다 */
export function figureEm(text: string): number {
  let em = 0;
  for (const ch of text) em += /\d/.test(ch) ? 0.56 : ch === "," ? 0.26 : 0.6;
  return Math.round(em * 100) / 100;
}
const Figure = ({ text, children }: { text: string; children: React.ReactNode }) => (
  <div className="lens-head__figure money-head__figure" style={{ "--fig-em": figureEm(text) } as CSSProperties}>
    {children}
  </div>
);

type View = "flow" | "assets";

/** 대표 자리의 몸(상태 없음 — 시험이 그대로 그린다) */
export function MoneyHeadBody({
  rows,
  month,
  today,
  view,
  onMonth,
  onView,
}: {
  rows: Row[];
  month: string;
  today: string;
  view: View;
  onMonth?: (m: string) => void;
  onView?: (v: View) => void;
}) {
  const nowMonth = today.slice(0, 7);
  const list = useMemo(() => inMonth(rows, month), [rows, month]);
  const t = totals(list);
  const byDay = useMemo(() => spendByDay(rows, month), [rows, month]);
  const cats = topCategories(list);
  const cmp = compareLine(rows, month, today);
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const transfers = list.filter((r) => kindOf(r) === "transfer").length;
  const todayAt = month === nowMonth ? Number(today.slice(8, 10)) - 1 : undefined;
  const days = daysInMonth(month);

  const toggle = (
    <WordLinks
      className="money-head__views"
      items={[
        { label: "흐름", current: view === "flow", onClick: () => onView?.("flow") },
        { label: "자산", current: view === "assets", onClick: () => onView?.("assets") },
      ]}
    />
  );

  if (view === "assets") return <AssetsBody rows={rows} today={today} toggle={toggle} />;

  return (
    <>
      <div className="lens-head__top">
        <p className="t-label lens-head__eyebrow">
          {month.slice(0, 4) !== nowMonth.slice(0, 4) ? `${month.slice(0, 4)} · ` : ""}
          {mLabel(month)} 지출
        </p>
        {toggle}
      </div>
      <Figure text={plain(t.out)}>
        <Numeral value={plain(t.out)} unit="원" label={`${mLabel(month)} 지출 ${plain(t.out)}원`} />
      </Figure>
      {cmp && <p className={`t-body lens-head__note${cmp.diff < 0 ? " money-head__note--less" : ""}`}>{cmp.text}</p>}
      {(t.in > 0 || transfers > 0) && (
        <p className="t-caption money-head__in">
          {t.in > 0 && (
            <>
              들어온 돈 <span className="t-pine money-head__in-n">+{plain(t.in)}</span>
            </>
          )}
          {t.in > 0 && transfers > 0 && " · "}
          {transfers > 0 && `이체 ${transfers}건은 셈에서 뺐어요`}
        </p>
      )}
      <MoneyBars data={byDay} today={todayAt} label={`${mLabel(month)} 날짜별 지출`} />
      <WordLinks
        className="money-head__months"
        items={[
          { label: `← ${mLabel(prev)}`, onClick: () => onMonth?.(prev), ariaLabel: `${mLabel(prev)} 보기` },
          { label: `${mLabel(next)} →`, onClick: () => onMonth?.(next), disabled: next > nowMonth, ariaLabel: `${mLabel(next)} 보기` },
        ]}
      />
      {cats.length > 0 && (
        <section className="lens-head__section" aria-label="분류별 지출">
          <div className="lens-head__section-title">
            <h3 className="t-label">분류별</h3>
            <span className="t-caption">{cats.length}가지</span>
          </div>
          <ul className="money-cats">
            {cats.map(([name, sum], i) => (
              <li key={name} className="money-cats__row" style={{ "--i": i } as CSSProperties}>
                <span className="t-body money-cats__name">{name}</span>
                <Progress value={sum} max={t.out} count={false} label={`${name} ${plain(sum)}원, 지출의 ${t.out ? Math.round((sum / t.out) * 100) : 0}%`} />
                <span className="money-cats__n">{plain(sum)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** 자산 보기 — 순자산 큰 숫자 + 지난달 대비 + 달 끝 순자산 선 + 계정 표(괘선만) */
function AssetsBody({ rows, today, toggle }: { rows: Row[]; today: string; toggle: React.ReactNode }) {
  const split = splitBySign(accountBalances(rows));
  const mb = monthlyBalances(rows, today.slice(0, 7));
  const series = netSeries(mb).slice(-12);
  const last = series.length - 1;
  const delta = last >= 1 ? series[last]! - series[last - 1]! : 0;
  const netText = `${split.net < 0 ? "−" : ""}${plain(split.net)}`;
  return (
    <>
      <div className="lens-head__top">
        <p className="t-label lens-head__eyebrow">순자산</p>
        {toggle}
      </div>
      <Figure text={netText}>
        <Numeral value={netText} unit="원" label={`순자산 ${split.net < 0 ? "마이너스 " : ""}${plain(split.net)}원`} />
      </Figure>
      {last >= 1 && <p className="t-body lens-head__note">지난달 끝보다 {deltaText(delta)}</p>}
      {series.length > 1 && (
        <div className="money-head__spark">
          <Spark kind="line" data={series} highlight={last} height={56} label="달 끝 순자산" />
          <div className="money-head__axis t-caption" aria-hidden="true">
            <span>{mLabel(mb.months[mb.months.length - series.length]!)}</span>
            <span>{mLabel(mb.months[mb.months.length - 1]!)}</span>
          </div>
        </div>
      )}
      <section className="lens-head__section" aria-label="계정">
        <table className="lens-table money-accounts">
          <thead>
            <tr>
              <th scope="col">가진 것</th>
              <th scope="col" className="lens-table__num">
                {plain(split.assetSum)}
              </th>
            </tr>
          </thead>
          <tbody>
            {split.assets.map(([n, v]) => (
              <tr key={n}>
                <td className="t-body">{n}</td>
                <td className="lens-table__num">{plain(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {split.debts.length > 0 && (
          <table className="lens-table money-accounts money-accounts--debt">
            <thead>
              <tr>
                <th scope="col">갚을 것</th>
                <th scope="col" className="lens-table__num">
                  {plain(split.debtSum)}
                </th>
              </tr>
            </thead>
            <tbody>
              {split.debts.map(([n, v]) => (
                <tr key={n}>
                  <td className="t-body">{n}</td>
                  <td className="lens-table__num">{plain(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="t-caption money-accounts__note">거래에서 센 잔액이에요.</p>
      </section>
    </>
  );
}

/** 돈 줄 전부(달 넘기기·자산은 기록장 구간 밖을 보므로 따로 읽는다). 흐름 줄이 바뀌면 다시 읽는다 */
function useLedger(dep: unknown): { rows: Row[] | null; error: string | null } {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listRows(APP).then(
      (r) => live && (setRows(r), setError(null)),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [dep]);
  return { rows, error };
}

interface SwipeState {
  view: View;
  month: string;
  /** 판 폭(넘김 판정 35%) */
  width: number;
  go: (m: string) => void;
}

/** 대표 자리 좌우 밀기 = 앞뒤 달. 최신 상태는 read() 로 읽는다(만든 뒤에 바뀌어도). 놓으면 늘 setX(0) */
export function monthSwipe(read: () => SwipeState, setX: (x: number) => void) {
  return createDrag({
    axis: "x",
    onMove: ({ dx }) => setX(dx * 0.35),
    onEnd: ({ dx, velocity }) => {
      setX(0);
      const s = read();
      if (s.view !== "flow" || !shouldCommit(dx, s.width, velocity)) return;
      s.go(shiftMonth(s.month, dx > 0 ? -1 : 1));
    },
  });
}

export function MoneyHead({ range, entries }: { range: DateRange; entries: Entry[] }) {
  const today = todayStr();
  const { rows, error } = useLedger(entries);
  const [month, setMonth] = useState<string | null>(null);
  const [view, setView] = useState<View>("flow");
  const [x, setX] = useState(0);
  const shown = month ?? (rows ? openMonth(rows, range.to < today ? range.to : today) : range.to.slice(0, 7));
  const go = (m: string) => {
    if (m > today.slice(0, 7)) return;
    setMonth(m);
  };
  const box = useRef<HTMLElement>(null);
  // 밀기는 한 번만 만든다 — 렌더마다 새로 만들면 첫 움직임의 setX 로 다시 그려질 때 시작점을 잃어 뒤 움직임·놓기가 버려진다
  const latest = useRef<SwipeState>({ view, month: shown, width: 320, go });
  latest.current = { view, month: shown, width: 320, go };
  const dragRef = useRef<ReturnType<typeof monthSwipe> | null>(null);
  dragRef.current ??= monthSwipe(() => ({ ...latest.current, width: box.current?.offsetWidth ?? 320 }), setX);
  const drag = dragRef.current;
  return (
    <section
      ref={box}
      className={`lens-head money-head${x ? " money-head--drag" : ""}`}
      aria-label="돈"
      style={x ? ({ "--drag-x": `${x}px` } as CSSProperties) : undefined}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
      onPointerCancel={drag.onPointerCancel}
    >
      {rows ? (
        <MoneyHeadBody rows={rows} month={shown} today={today} view={view} onMonth={go} onView={setView} />
      ) : error ? (
        <p className="t-caption lens-head__error">돈 기록을 아직 못 읽었어요 · {error}</p>
      ) : (
        <div className="lens-head__top">
          <p className="t-label lens-head__eyebrow">{mLabel(shown)} 지출</p>
        </div>
      )}
    </section>
  );
}

/** 달·해 줌의 농담 — 그날 지출 합 */
export function moneyDayValue(entries: Entry[]): number {
  return entries.reduce((s, e) => (kindOf(rowOfEntry(e)) === "expense" ? s + num(rowOfEntry(e)) : s), 0);
}

/** 날 머리 요약 — 「지출 34,500」(지출이 없으면 「수입」「이체」) */
export function moneySummary(entries: Entry[]): string {
  const spend = moneyDayValue(entries);
  if (spend) return `지출 ${plain(spend)}`;
  return entries.some((e) => kindOf(rowOfEntry(e)) === "income") ? "수입" : entries.length ? "이체" : "";
}

const lens: LensDef = {
  id: LENS,
  label: "돈",
  grain: "--grain-money",
  order: 10,
  load: loadMoney,
  Head: MoneyHead,
  Line: MoneyLine,
  Editor: MoneyEditor,
  editorOwnsActs: true,
  quietWhenEmpty: true,
  latest: (before: string) => latestDate(APP, before),
  dayValue: moneyDayValue,
  summary: moneySummary,
};
export default lens;

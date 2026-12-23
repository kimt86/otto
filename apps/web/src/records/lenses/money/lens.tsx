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
  kindWord,
  lineTitle,
  monthName,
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
import { t as tr, useT } from "../../../i18n.ts";
import "./lens.css";

const APP = "ledger";
const LENS = "money";

/** 12 → 12월 */
const mLabel = (m: string) => tr("records.moneyMonth", { m: monthName(m) });
/** 12,345원 — 원 붙은 금액 글(부호 없음) */
const wonText = (n: string) => tr("records.moneyWon", { sign: "", n });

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
      label={`${lineTitle(r)} ${kindWord(k)} ${wonText(plain(num(r)))}`}
    />
  );
}

// ── 고치기 ──

const KINDS = [
  {
    id: "expense",
    get label() {
      return tr("records.moneyExpense");
    },
  },
  {
    id: "income",
    get label() {
      return tr("records.moneyIncome");
    },
  },
  {
    id: "transfer",
    get label() {
      return tr("records.moneyTransfer");
    },
  },
] as const;

export function MoneyEditor({ entry, onDone }: { entry: Entry; onDone(): void }) {
  const t = useT();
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
    if (v.amount === null || Number.isNaN(v.amount) || v.amount <= 0) return t("records.moneyAmountNeeded");
    await patchChanged(APP, r, v);
    return null;
  };
  const transfer = kind === "transfer";
  return (
    <LineEditor app={APP} row={r} title={lineTitle(r)} dirty={dirty} onSave={save} onDone={onDone}>
      <FieldPair>
        <Field label={t("records.moneyAmount")} value={amount} onChange={setAmount} inputMode="numeric" autoFocus />
        <WordPick label={t("records.moneyKind")} items={KINDS} value={kind} onChange={setKind} />
      </FieldPair>
      <FieldPair>
        <Field label={transfer ? t("records.moneyTo") : t("records.moneyCategory")} value={category} onChange={setCategory} />
        <Field label={transfer ? t("records.moneyFrom") : t("records.moneyMethod")} value={method} onChange={setMethod} />
      </FieldPair>
      <Field label={t("records.moneyMemo")} value={memo} onChange={setMemo} />
      <Field label={t("records.moneyNote")} value={note} onChange={setNote} />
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
  const t = useT();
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
            {t("records.moneyToday")}
          </span>
        )}
      </figcaption>
      {cut.length > 0 && <p className="t-caption money-bars__cutnote">{cutNote(cut, data)}</p>}
    </figure>
  );
}

/** 잘라 그린 막대 설명 — 「1일 710,550원은 줄여 그렸어요」 */
export const cutNote = (cut: number[], data: number[]) => tr("records.moneyCutNote", { days: cut.map((i) => tr("records.moneyCutDay", { d: i + 1, amount: wonText(plain(data[i]!)) })).join(" · ") });

/** 큰 숫자의 폭(글자 크기 배수) — LINE Seed 700 에서 자간 -0.045em 을 뺀 값: 1 은 0.39em, 다른 숫자는 0.63em, 쉼표 0.23em, 부호 0.56em(글꼴 파일의 글자 폭).
 *  CSS 가 이 값으로 「읽는 폭 ÷ 폭」과 72px 중 작은 쪽을 고른다 — 자릿수가 많으면 줄어 단위 「원」까지 화면 안에 든다 */
export function figureEm(text: string): number {
  let em = 0;
  for (const ch of text) em += ch === "1" ? 0.39 : /\d/.test(ch) ? 0.63 : ch === "," ? 0.23 : 0.56;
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
  const t = useT();
  const nowMonth = today.slice(0, 7);
  const list = useMemo(() => inMonth(rows, month), [rows, month]);
  const tot = totals(list);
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
        { label: t("records.moneyFlow"), current: view === "flow", onClick: () => onView?.("flow") },
        { label: t("records.moneyAssets"), current: view === "assets", onClick: () => onView?.("assets") },
      ]}
    />
  );

  if (view === "assets") return <AssetsBody rows={rows} today={today} toggle={toggle} />;

  return (
    <>
      <div className="lens-head__top">
        <p className="t-label lens-head__eyebrow">
          {month.slice(0, 4) !== nowMonth.slice(0, 4) ? `${month.slice(0, 4)} · ` : ""}
          {t("records.moneySpendOf", { month: mLabel(month) })}
        </p>
        {toggle}
      </div>
      <Figure text={plain(tot.out)}>
        <Numeral value={plain(tot.out)} unit={t("records.moneyWonUnit")} label={`${t("records.moneySpendOf", { month: mLabel(month) })} ${wonText(plain(tot.out))}`} />
      </Figure>
      {cmp && <p className={`t-body lens-head__note${cmp.diff < 0 ? " money-head__note--less" : ""}`}>{cmp.text}</p>}
      {(tot.in > 0 || transfers > 0) && (
        <p className="t-caption money-head__in">
          {tot.in > 0 && (
            <>
              {t("records.moneyIn")} <span className="t-pine money-head__in-n">+{plain(tot.in)}</span>
            </>
          )}
          {tot.in > 0 && transfers > 0 && " · "}
          {transfers > 0 && t("records.moneyTransfersLeftOut", { count: transfers })}
        </p>
      )}
      <MoneyBars data={byDay} today={todayAt} label={t("records.moneyByDayLabel", { month: mLabel(month) })} />
      <WordLinks
        className="money-head__months"
        items={[
          { label: `← ${mLabel(prev)}`, onClick: () => onMonth?.(prev), ariaLabel: t("records.moneySeeMonth", { month: mLabel(prev) }) },
          { label: `${mLabel(next)} →`, onClick: () => onMonth?.(next), disabled: next > nowMonth, ariaLabel: t("records.moneySeeMonth", { month: mLabel(next) }) },
        ]}
      />
      {cats.length > 0 && (
        <section className="lens-head__section" aria-label={t("records.moneyByCategoryLabel")}>
          <div className="lens-head__section-title">
            <h3 className="t-label">{t("records.moneyByCategory")}</h3>
            <span className="t-caption">{t("records.moneyKinds", { count: cats.length })}</span>
          </div>
          <ul className="money-cats d-plate">
            {cats.map(([name, sum], i) => (
              <li key={name} className="money-cats__row" style={{ "--i": i } as CSSProperties}>
                <span className="t-body money-cats__name">{name}</span>
                <Progress value={sum} max={tot.out} count={false} label={t("records.moneyCatLabel", { name, amount: wonText(plain(sum)), pct: tot.out ? Math.round((sum / tot.out) * 100) : 0 })} />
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
  const t = useT();
  const split = splitBySign(accountBalances(rows));
  const mb = monthlyBalances(rows, today.slice(0, 7));
  const series = netSeries(mb).slice(-12);
  const last = series.length - 1;
  const delta = last >= 1 ? series[last]! - series[last - 1]! : 0;
  const netText = `${split.net < 0 ? "−" : ""}${plain(split.net)}`;
  return (
    <>
      <div className="lens-head__top">
        <p className="t-label lens-head__eyebrow">{t("records.moneyNetWorth")}</p>
        {toggle}
      </div>
      <Figure text={netText}>
        <Numeral value={netText} unit={t("records.moneyWonUnit")} label={`${t("records.moneyNetWorth")} ${split.net < 0 ? t("records.moneyMinus") : ""}${wonText(plain(split.net))}`} />
      </Figure>
      {last >= 1 && <p className="t-body lens-head__note">{t("records.moneySinceLastMonth", { delta: deltaText(delta) })}</p>}
      {series.length > 1 && (
        <div className="money-head__spark">
          <Spark kind="line" data={series} highlight={last} height={56} label={t("records.moneyNetSpark")} />
          <div className="money-head__axis t-caption" aria-hidden="true">
            <span>{mLabel(mb.months[mb.months.length - series.length]!)}</span>
            <span>{mLabel(mb.months[mb.months.length - 1]!)}</span>
          </div>
        </div>
      )}
      <section className="lens-head__section" aria-label={t("records.moneyAccounts")}>
        <table className="lens-table money-accounts">
          <thead>
            <tr>
              <th scope="col">{t("records.moneyHave")}</th>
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
                <th scope="col">{t("records.moneyOwe")}</th>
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
        <p className="t-caption money-accounts__note">{t("records.moneyBalanceNote")}</p>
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
  const t = useT();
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
      aria-label={t("records.moneyLens")}
      style={x ? ({ "--drag-x": `${x}px` } as CSSProperties) : undefined}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
      onPointerCancel={drag.onPointerCancel}
    >
      {rows ? (
        <MoneyHeadBody rows={rows} month={shown} today={today} view={view} onMonth={go} onView={setView} />
      ) : error ? (
        <p className="t-caption lens-head__error">{t("records.moneyReadFailed", { error })}</p>
      ) : (
        <div className="lens-head__top">
          <p className="t-label lens-head__eyebrow">{t("records.moneySpendOf", { month: mLabel(shown) })}</p>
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
  if (spend) return `${tr("records.moneyExpense")} ${plain(spend)}`;
  return entries.some((e) => kindOf(rowOfEntry(e)) === "income") ? tr("records.moneyIncome") : entries.length ? tr("records.moneyTransfer") : "";
}

const lens: LensDef = {
  id: LENS,
  get label() {
    return tr("records.moneyLens");
  },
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

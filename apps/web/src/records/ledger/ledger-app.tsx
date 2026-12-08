// 가계부 화면(U37b — 모모 nanalog/ledger/ledger-app.tsx 를 OTTO API 로 다시 짬). #/records/ledger.
// 달 넘기기 · 이번 달 지출·수입·차이 · 범주별 지출 · 날짜별 거래 목록. 거래를 누르면 보기 판 → 「편집」 → 저장은 바뀐 칸만 PATCH, 밀어 지우기는 6초 되돌리기.
// 위 「거래 · 자산」 탭(G1-3): 거래 탭에 달별 지출·수입 추이 그래프(최근 12달), 자산 탭은 거래에서 센 계정별 잔액(assets-view.tsx).
// 모모와 다른 점: 계정 표·계정 관리·시트 만들기 흐름이 없다(한 줄 가계부 — ledger-model.ts), 글은 /api/records/ledger 한 곳.
import { useMemo, useState } from "react";
import { AuthError } from "../../api.ts";
import { Button } from "../../ui/button.tsx";
import { Banner } from "../../ui/notice.tsx";
import { toast } from "../../ui/toast.tsx";
import { saveForm, useAppDelete, useAppRows } from "../app-flow.ts";
import { Busy, errText, Fab, PageHead, Segmented, SheetActions, shortDay, useReloadOnReturn } from "../kit.tsx";
import { colsOf, initialValues, localToday, type Row, type Values } from "../model.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import { ViewFirst } from "../record-list.tsx";
import { AssetsBody } from "./assets-view.tsx";
import { LineChart } from "./line-chart.tsx";
import type { AppScreenProps } from "../space.tsx";
import { dayTotal, groupByDay, inMonth, kindOf, lineSub, lineTitle, monthLabel, monthlyFlows, openMonth, shiftMonth, shortWon, signed, spendByCategory, totals, won } from "./ledger-model.ts";
import "./ledger.css";

/** 한 달 몸(상태 없음 — 시험이 그대로 그린다) */
export function LedgerBody({ rows, month, onOpen }: { rows: Row[]; month: string; onOpen: (r: Row) => void }) {
  const list = useMemo(() => inMonth(rows, month), [rows, month]);
  const t = totals(list);
  const cats = spendByCategory(list);
  const days = groupByDay(list);
  const top = cats[0]?.[1] ?? 0;
  const flows = useMemo(() => monthlyFlows(rows, month), [rows, month]);
  return (
    <div className="nlg">
      <dl className="nlg-kpis" aria-label={`${monthLabel(month)} 요약`}>
        <div className="nlg-kpi">
          <dt>지출</dt>
          <dd className="nlg-num nlg-out">{won(t.out)}</dd>
        </div>
        <div className="nlg-kpi">
          <dt>수입</dt>
          <dd className="nlg-num nlg-in">{won(t.in)}</dd>
        </div>
        <div className="nlg-kpi">
          <dt>차이</dt>
          <dd className="nlg-num">{won(t.net)}</dd>
        </div>
      </dl>
      {flows.some((f) => f.out || f.in) && (
        <section className="nlg-sec" aria-label="달별 지출·수입">
          <h3 className="nlg-sec__title">
            달별 지출·수입 <span className="nlg-muted">최근 {flows.length}달</span>
          </h3>
          <LineChart
            label="달별 지출·수입"
            months={flows.map((f) => f.month)}
            series={[
              { name: "지출", tone: "out", values: flows.map((f) => f.out) },
              { name: "수입", tone: "in", values: flows.map((f) => f.in) },
            ]}
            format={shortWon}
            full={won}
          />
        </section>
      )}
      {cats.length > 0 && (
        <section className="nlg-sec" aria-label="범주별 지출">
          <h3 className="nlg-sec__title">범주별 지출</h3>
          <ul className="nlg-cats">
            {cats.map(([name, sum]) => (
              <li key={name} className="nlg-cat">
                <span className="nlg-cat__name">{name}</span>
                <span className="nlg-cat__bar" aria-hidden="true">
                  <i style={{ width: `${top ? Math.max(4, Math.round((sum / top) * 100)) : 0}%` }} />
                </span>
                <span className="nlg-num">{won(sum)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="nlg-sec" aria-label="거래">
        <h3 className="nlg-sec__title">
          거래 <span className="nlg-muted">{list.length}건</span>
        </h3>
        {days.length === 0 ? (
          <p className="nlr-empty">이 달에 거래가 없어요. + 로 적거나 첫 화면 한 줄 입력(「점심 12,000원」)을 써 보세요.</p>
        ) : (
          days.map(([day, rs]) => {
            const d = dayTotal(rs);
            return (
              <div key={day || "none"} className="nlg-day">
                <h4 className="nlg-day__head">
                  <span>{day ? shortDay(day) : "날짜 없음"}</span>
                  {d && <span className={`nlg-num nlg-${d.kind}`}>{d.kind === "out" ? won(-d.sum) : `+${won(d.sum)}`}</span>}
                </h4>
                <ul className="nlg-lines">
                  {rs.map((r) => (
                    <li key={r.id}>
                      <Deletable item={r}>
                        <button type="button" className={`nlg-line nlg-line--${kindOf(r)}`} onClick={() => onOpen(r)}>
                          <span className="nlg-line__main">
                            <span className="nlg-line__title">{lineTitle(r)}</span>
                            {lineSub(r) && <small className="nlg-muted">{lineSub(r)}</small>}
                          </span>
                          <span className="nlg-num">{signed(r)}</span>
                        </button>
                      </Deletable>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}

export default function LedgerApp({ app, info, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const { rows, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "거래", "건", reload);
  useReloadOnReturn(reload);
  const today = localToday();
  const [picked, setMonth] = useState<string | null>(null);
  const month = picked ?? openMonth(rows ?? [], today);
  const [tab, setTab] = useState<"tx" | "assets">("tx");
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = del.shown(rows ?? []);

  const save = async (v: Values) => {
    if (!open) return;
    setSaving(true);
    try {
      const why = await saveForm(info, open.row, v, cols);
      if (why) return void toast("저장하지 못했어요", { body: why, tone: "error" });
      setOpen(null);
      await reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DeleteScope del={del}>
      <PageHead
        title={app.name}
        icon={app.icon}
        sub={rows ? `${inMonth(shown, month).length}건` : undefined}
        actions={
          <>
            <SelectButton del={del} />
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => setOpen({ row: null })}>
              새 거래
            </Button>
            <SheetActions onReload={reload} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        <div className="nlg-tabs">
          <Segmented
            label="가계부 보기"
            options={[
              { value: "tx", label: "거래" },
              { value: "assets", label: "자산" },
            ]}
            value={tab}
            onChange={(v) => setTab(v === "assets" ? "assets" : "tx")}
          />
        </div>
        {tab === "tx" && (
          <nav className="nlg-month" aria-label="달 넘기기">
            <Button variant="ghost" aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}>
              ‹
            </Button>
            <strong className="nlg-month__label">{monthLabel(month)}</strong>
            <Button variant="ghost" aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}>
              ›
            </Button>
            {month !== today.slice(0, 7) && (
              <Button size="sm" onClick={() => setMonth(today.slice(0, 7))}>
                이번 달
              </Button>
            )}
          </nav>
        )}
        {error && <Banner tone="red">{error}</Banner>}
        {rows === null && !error ? <Busy label="가계부를 읽는 중" /> : rows && (tab === "assets" ? <AssetsBody rows={shown} today={today} /> : <LedgerBody rows={shown} month={month} onOpen={(r) => setOpen({ row: r })} />)}
      </div>
      <Fab label="새 거래" onClick={() => setOpen({ row: null })} />
      {open && (
        <ViewFirst
          noun="거래"
          cols={cols}
          row={open.row}
          initial={initialValues(info, month === today.slice(0, 7) ? today : `${month}-01`)}
          busy={saving}
          onClose={() => setOpen(null)}
          onSave={(v) => void save(v)}
          {...(open.row
            ? {
                onDelete: () => {
                  del.remove([open.row!]);
                  setOpen(null);
                },
              }
            : {})}
        />
      )}
    </DeleteScope>
  );
}

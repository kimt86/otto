// 가계부 「자산」 탭(G1-3 — 모모 nanalog/ledger/assets-view.tsx 를 한 줄 가계부로). 계정 표가 없어 거래에서 계정별 잔액을 센다(ledger-model.ts accountBalances).
// 모모와 다른 점: 지금 잔액도 시트 수식이 아니라 거래를 쌓은 값, 자산·부채는 계정 유형이 아니라 잔액 부호로 나눔, 계정 관리(닫기)·닫은 계정 알림·기간 고르기 없음
// (그래프는 최근 36달). 계정을 누르면 위 그래프가 그 계정 달 끝 잔액으로 바뀐다(모모와 같음).
import { useMemo, useState } from "react";
import { accountBalances, changeOver, deltaText, isEquityName, monthlyBalances, nonAccountNames, netSeries, shiftMonth, shortWon, splitBySign, won } from "./ledger-model.ts";
import { LineChart } from "./line-chart.tsx";
import type { Row } from "../model.ts";

/** 그래프에 그릴 달 수(모모 기본 기간 「3년」) */
const SPAN = 36;

export function AssetsBody({ rows, today }: { rows: Row[]; today: string }) {
  const thisMonth = today.slice(0, 7);
  const [picked, setPicked] = useState<string | null>(null);
  const balances = useMemo(() => accountBalances(rows), [rows]);
  const split = splitBySign(balances);
  const equity = useMemo(() => [...nonAccountNames(rows)].filter(isEquityName), [rows]);
  const mb = useMemo(() => monthlyBalances(rows, thisMonth), [rows, thisMonth]);
  const net = useMemo(() => netSeries(mb), [mb]);
  const lastIdx = mb.months.length - 1;
  const from = shiftMonth(mb.months[lastIdx] ?? thisMonth, -(SPAN - 1));
  const shown = mb.months.map((m, i) => [m, i] as const).filter(([m]) => m >= from);
  const baseIdx = mb.months.indexOf(shiftMonth(from, -1));
  const change = (vs: number[] | undefined) => changeOver(vs, lastIdx, baseIdx);
  const since = baseIdx >= 0 ? `${SPAN / 12}년 동안` : "처음부터";
  const current = picked && mb.byAccount.has(picked) ? picked : null;
  const series = current ? mb.byAccount.get(current)! : net;

  if (!balances.length)
    return (
      <p className="nlr-empty">
        아직 셀 계정이 없어요. 거래에 결제 수단(어디서 나가고 어디로 들어왔는지)을 적으면 그 이름별로 잔액을 셉니다.
      </p>
    );

  return (
    <div className="nlg">
      <dl className="nlg-kpis" aria-label="순자산·자산·부채">
        <div className="nlg-kpi">
          <dt>순자산</dt>
          <dd className="nlg-num">{won(split.net)}</dd>
          <small className="nlg-muted">
            {since} {deltaText(change(net))}
          </small>
        </div>
        <div className="nlg-kpi">
          <dt>자산</dt>
          <dd className="nlg-num nlg-in">{won(split.assetSum)}</dd>
        </div>
        <div className="nlg-kpi">
          <dt>부채</dt>
          <dd className="nlg-num nlg-out">{won(split.debtSum)}</dd>
        </div>
      </dl>

      <section className="nlg-sec" aria-label={current ? `${current} 달 끝 잔액` : "순자산 추이"}>
        <h3 className="nlg-sec__title">
          {current ? (
            <>
              {current} <span className="nlg-muted">달 끝 잔액</span>{" "}
              <button type="button" className="nlg-link" onClick={() => setPicked(null)}>
                순자산 보기
              </button>
            </>
          ) : (
            "순자산 추이"
          )}
        </h3>
        <LineChart
          label={current ? `${current} 달 끝 잔액` : "순자산 추이"}
          months={shown.map(([m]) => m)}
          series={[{ name: current ?? "순자산", tone: "net", values: shown.map(([, i]) => series[i] ?? 0) }]}
          format={shortWon}
          full={won}
        />
      </section>

      {(
        [
          ["자산", "잔액 +", split.assets, split.assetSum],
          ["부채", "잔액 −", split.debts, -split.debtSum],
        ] as const
      ).map(([title, hint, list, sum]) =>
        list.length ? (
          <section key={title} className="nlg-sec" aria-label={title}>
            <h3 className="nlg-day__head">
              <span>
                {title} <span className="nlg-muted">{hint}</span>
              </span>
              <span className="nlg-num">{won(sum)}</span>
            </h3>
            <ul className="nlg-lines">
              {list.map(([n, v]) => (
                <AccountRow key={n} name={n} balance={v} share={title === "자산" && sum ? v / sum : null} delta={change(mb.byAccount.get(n))} on={n === current} onPick={() => setPicked(n === current ? null : n)} />
              ))}
            </ul>
          </section>
        ) : null,
      )}

      {split.zero.length > 0 && (
        <details className="nlg-sec">
          <summary className="nlg-muted">0원 계정 {split.zero.length}개</summary>
          <ul className="nlg-lines">
            {split.zero.map(([n, v]) => (
              <AccountRow key={n} name={n} balance={v} share={null} delta={change(mb.byAccount.get(n))} on={n === current} onPick={() => setPicked(n === current ? null : n)} />
            ))}
          </ul>
        </details>
      )}

      <p className="nlg-note">
        계정 표가 없어 거래의 결제 수단·이체 이름별로 잔액을 셉니다(수입은 더하고, 지출은 빼고, 이체는 받는 쪽에 더하고 보내는 쪽에서 뺌). 처음 잔액이 거래로 적혀 있지 않으면 실제 잔액과 달라요. 자산·부채는 잔액 부호로 나눴어요.
        {equity.length > 0 && ` 자본(${equity.map((n) => `「${n}」`).join(" ")})과 지출·수입 범주로 쓰인 이름은 계정으로 세지 않아요.`}
      </p>
    </div>
  );
}

/** 계정 한 줄 — 이름 · 비중 막대(자산만) · 잔액 · 기간 변화. 누르면 위 그래프가 그 계정으로 */
function AccountRow(props: { name: string; balance: number; share: number | null; delta: number; on: boolean; onPick: () => void }) {
  const { share, delta: d } = props;
  return (
    <li>
      <button type="button" className={`nlg-line nlg-acct${props.on ? " nlg-acct--on" : ""}`} aria-pressed={props.on} onClick={props.onPick}>
        <span className="nlg-line__main">
          <span className="nlg-line__title">{props.name}</span>
          {share != null && (
            <span className="nlg-share">
              <span className="nlg-cat__bar" aria-hidden="true">
                <i style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
              </span>
              <small className="nlg-muted">{Math.round(share * 1000) / 10}%</small>
            </span>
          )}
        </span>
        <span className="nlg-acct__trail">
          <b className="nlg-num">{won(props.balance)}</b>
          <small className="nlg-muted">{deltaText(d)}</small>
        </span>
      </button>
    </li>
  );
}

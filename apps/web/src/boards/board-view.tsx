// 대시보드 한 벌(O-81) — 답 아래 카드와 한 장이 같이 쓴다. 누르는 셈은 모두 여기(서버에 다시 묻지 않는다), 고른 것만 모아 저장한다.
import { bucketEnd, bucketOf, buckets, byKey, fold, foldIn, keyOrder, splitPair, thresholdOf, tidy, within, type BoardPart, type BoardQuery, type BoardSpec, type BoardState, type PartData, type Series } from "@otto/shared/board";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { WordLink } from "../design/words.tsx";
import { useT } from "../i18n.ts";
import { recordsApi } from "../records/records-api.ts";
import { boardsApi } from "./boards-api.ts";
import { Bars, Days, Pair } from "./chart.tsx";
import { compareText } from "./face.ts";
import { bucketText, keyText, lastText, queryName, REST, spanText, unitKey, valueText } from "./format.ts";

const SAVE_WAIT = 500;
/** 색을 갖는 갈래 수 — 그 뒤는 「그 밖」 하나 */
export const SLOTS = 5;
const sameQ = (a: BoardQuery, b: BoardQuery) => JSON.stringify({ ...a, label: 0 }) === JSON.stringify({ ...b, label: 0 });

/** 고른 것: 바로 그리고 조금 모아 저장 */
function useBoardState(id: string, first: BoardState) {
  const [state, set] = useState(first);
  const wait = useRef<{ s: BoardState; h: ReturnType<typeof setTimeout> } | null>(null);
  const flush = useCallback(() => {
    if (!wait.current) return;
    clearTimeout(wait.current.h);
    void boardsApi.saveState(id, wait.current.s).catch(() => {});
    wait.current = null;
  }, [id]);
  useEffect(() => flush, [flush]);
  const change = (patch: BoardState) => {
    const s = { ...state, ...patch };
    set(s);
    if (wait.current) clearTimeout(wait.current.h);
    wait.current = { s, h: setTimeout(flush, SAVE_WAIT) };
  };
  return [state, change] as const;
}

export interface BoardViewProps {
  id: string;
  spec: BoardSpec;
  state: BoardState;
  data: readonly PartData[];
  today: string;
}

export function BoardView({ id, spec, state: first, data, today }: BoardViewProps) {
  const t = useT();
  const [state, change] = useBoardState(id, first);
  const { unit } = spec;
  const now = bucketOf(today, unit);
  const span = state.span && spec.spans.includes(state.span) ? state.span : spec.span;
  const bs = buckets(today, unit, span);
  const [pick, setPick] = useState(now);
  const at = bs.includes(pick) ? pick : now;

  // 갈래: 쌓은 막대가 있으면 그 갈래로 켜고 끈다. 같은 것을 재는 숫자·순위도 따라간다
  const si = spec.parts.findIndex((p, i) => p.kind === "bars" && p.split && data[i]?.kind === "series");
  const sp = spec.parts[si] as Extract<BoardPart, { kind: "bars" }> | undefined;
  const sd = data[si];
  const split = sp && sd?.kind === "series" ? sd.s : null;
  const order = split ? keyOrder(split.rows) : [];
  const named = order.length > SLOTS + 1 ? order.slice(0, SLOTS) : order;
  const slotOf = (k: string) => {
    const i = named.indexOf(k);
    return i < 0 ? SLOTS : Math.min(i, SLOTS);
  };
  const chips = named.length < order.length ? [...named, REST] : named;
  const off = new Set((state.off ?? []).filter((k) => chips.includes(k)));
  const shown = (s: Series): Series => (off.size ? { ...s, rows: s.rows.filter((r) => !off.has(named.includes(r[1]) ? r[1] : REST)) } : s);
  const seriesFor = (q: BoardQuery, own: Series): Series => (split && sp && sameQ(q, sp.q) ? shown(split) : own);
  const cut = (s: Series) => within(s.rows, at, at === now ? today : bucketEnd(at, unit));

  const draw = (p: BoardPart, i: number): ReactNode => {
    const d = data[i];
    if (d?.kind === "error") return <p className="t-caption bd-none">{t("boards.partFailed")}</p>;
    if (p.kind === "text") return <p className="t-body bd-text">{p.text}</p>;
    if (p.kind === "add") return <AddLine hint={p.hint} />;
    if (p.kind === "checks") return <Checks p={p} done={state.checks ?? []} onChange={(checks) => change({ checks })} />;
    if (p.kind === "list" && d?.kind === "list")
      return (
        <section>
          <h3 className="t-label bd-h">{p.q.label ?? t("boards.recentOf", { name: d.app })}</h3>
          {d.lines.length ? (
            <ul className="bd-list">
              {d.lines.map((l, n) => (
                <li key={n}>
                  <span className="t-ui">{l.line}</span>
                  <span className="t-caption">{lastText(l.date, today)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t-caption bd-none">{d.last ? t("boards.lastAt", { day: lastText(d.last, today) }) : t("boards.nothing")}</p>
          )}
        </section>
      );
    if (p.kind === "pair" && d?.kind === "pair") return <PairPart p={p} a={d.a} b={d.b} unit={unit} span={span} today={today} at={state.at?.[i]} onAt={(n) => change({ at: { ...state.at, [i]: n } })} />;
    if (d?.kind !== "series") return null;
    if (p.kind === "number") {
      const s = seriesFor(p.q, d.s);
      const rows = cut(s);
      return (
        <section>
          <h3 className="t-label bd-h">
            {bucketText(at, unit, now)} · {queryName(p.q, s)}
          </h3>
          <p className="bd-num">{valueText(rows.length || s.op === "sum" || s.op === "count" ? fold(rows, s.op) : null, s.unit)}</p>
          <p className="t-caption bd-sub">
            {!rows.length ? (s.last ? t("boards.lastAt", { day: lastText(s.last, today) }) : t("boards.nothing")) : p.compare ? compareText(s, at, unit, today) : ""}
            {off.size && split && sp && sameQ(p.q, sp.q) ? ` · ${t("boards.onlyOn")}` : ""}
          </p>
        </section>
      );
    }
    const s = p.kind === "bars" && i === si ? shown(d.s) : d.s;
    const inSpan = within(s.rows, bs[0]!, today).length > 0;
    const none = <p className="t-caption bd-none">{[t("boards.noneInSpan"), s.last ? t("boards.lastAt", { day: lastText(s.last, today) }) : ""].filter(Boolean).join(" · ")}</p>;
    if (p.kind === "bars")
      return (
        <section>
          <h3 className="t-label bd-h">{queryName(p.q, s)}</h3>
          {inSpan || (i === si && off.size) ? <Bars s={s} unit={unit} span={span} today={today} keys={i === si ? chips : []} slotOf={slotOf} picked={at} onPick={setPick} /> : none}
        </section>
      );
    if (p.kind === "days")
      return (
        <section>
          <h3 className="t-label bd-h">{queryName(p.q, s)}</h3>
          {inSpan ? <Days s={s} from={bs[0]!} today={today} /> : none}
        </section>
      );
    if (p.kind === "rank") {
      const same = split && sp && sp.split === p.by && sameQ(p.q, sp.q);
      const rows = byKey(cut(same ? shown(split) : s), s.op).slice(0, 8);
      const top = Math.max(1e-9, ...rows.map((r) => r.value));
      return (
        <section>
          <h3 className="t-label bd-h">
            {bucketText(at, unit, now)} · {queryName(p.q, s)}
          </h3>
          {rows.length ? (
            <ol className="bd-rank">
              {rows.map((r) => (
                <li key={r.key}>
                  <span className="t-ui">{keyText(r.key)}</span>
                  <span className="t-ui bd-rank__v">{valueText(r.value, s.unit)}</span>
                  <span className="bd-rank__bar" aria-hidden="true">
                    <span className="bd-seg" data-slot={same ? slotOf(r.key) : 0} style={{ width: `${(r.value / top) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="t-caption bd-none">{t("boards.noneInSpan")}</p>
          )}
        </section>
      );
    }
    return null;
  };

  const group = (kinds: readonly BoardPart["kind"][]) => spec.parts.flatMap((p, i) => (kinds.includes(p.kind) ? [<div key={i} className={`bd-part bd-part--${p.kind}`}>{draw(p, i)}</div>] : []));
  const nums = group(["number"]);
  const main = group(["bars", "pair", "days"]);
  const side = group(["rank", "list", "checks", "add", "text"]);
  const charts = main.length > 0;
  return (
    <div className="bd">
      {nums.length > 0 && <div className="bd-nums">{nums}</div>}
      {charts && (chips.length > 1 || spec.spans.length > 1) && (
        <div className="bd-bar">
          {chips.length > 1 && (
            <div className="bd-chips" role="group" aria-label={t("boards.splitLabel")}>
              {chips.map((k) => (
                <button key={k} type="button" className="bd-chip t-ui" aria-pressed={!off.has(k)} onClick={() => change({ off: off.has(k) ? [...off].filter((x) => x !== k) : [...off, k] })}>
                  <span className="bd-swatch" data-slot={slotOf(k)} aria-hidden="true" />
                  {keyText(k)}
                </button>
              ))}
            </div>
          )}
          {spec.spans.length > 1 && (
            <div className="bd-spans" role="group" aria-label={t("boards.spanLabel")}>
              {spec.spans.map((n) => (
                <button key={n} type="button" className="bd-span t-ui" aria-pressed={n === span} onClick={() => change({ span: n })}>
                  {spanText(unit, n)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="bd-body" data-side={charts && side.length ? "" : undefined}>
        {charts && <div className="bd-main">{main}</div>}
        {side.length > 0 && <div className="bd-side">{side}</div>}
      </div>
    </div>
  );
}

function PairPart({ p, a, b, unit, span, today, at: saved, onAt }: { p: Extract<BoardPart, { kind: "pair" }>; a: Series; b: Series; unit: BoardSpec["unit"]; span: number; today: string; at: number | undefined; onAt: (n: number) => void }) {
  const t = useT();
  const bs = buckets(today, unit, span);
  const base = thresholdOf(p, bs.map((k) => foldIn(a, k, unit) ?? 0));
  const at = saved ?? base.at;
  const s = splitPair(bs, unit, a, b, at);
  const [na, nb] = [queryName(p.a, a), queryName(p.b, b)];
  const U = unitKey(unit);
  const none = s.over.n + s.under.n === 0;
  const last = (d: string | null) => (d ? lastText(d, today) : t("boards.never"));
  return (
    <section className="bd-two">
      <div className="bd-two__say">
        <h3 className="t-label bd-h">{na}</h3>
        <div className="bd-step" role="group" aria-label={t("boards.threshold")}>
          <button type="button" aria-label={t("boards.thresholdLess")} disabled={at - base.step <= 0} onClick={() => onAt(tidy(at - base.step))}>
            −
          </button>
          <output className="bd-step__v">{valueText(at, a.unit)}</output>
          <button type="button" aria-label={t("boards.thresholdMore")} onClick={() => onAt(tidy(at + base.step))}>
            +
          </button>
        </div>
        {none ? (
          <p className="t-caption bd-none">
            {t("boards.pairNone")} {t("boards.pairLasts", { a: na, x: last(a.last), b: nb, y: last(b.last) })}
          </p>
        ) : (
          <>
            <dl className="bd-avgs">
              {([["over", s.over], ["under", s.under]] as const).map(([k, v]) => (
                <div key={k}>
                  <dt className="t-caption">{t(`boards.${k}${U}`, { n: v.n })}</dt>
                  <dd>{valueText(v.avg, b.unit)}</dd>
                </div>
              ))}
            </dl>
            <p className="t-caption bd-none">
              {t("boards.avgEach", { name: nb })}. {t("boards.pairCaveat")}
            </p>
          </>
        )}
      </div>
      <div>
        <p className="t-caption bd-two__key">
          {t("boards.up")} {na} · {t("boards.down")} {nb}
        </p>
        <Pair a={a} b={b} unit={unit} span={span} today={today} at={at} />
      </div>
    </section>
  );
}

function Checks({ p, done, onChange }: { p: Extract<BoardPart, { kind: "checks" }>; done: readonly string[]; onChange: (xs: string[]) => void }) {
  const t = useT();
  const left = p.items.filter((x) => !done.includes(x)).length;
  return (
    <section>
      <h3 className="t-label bd-h">
        {p.label ?? t("boards.checksLabel")} · {left ? t("boards.checksLeft", { n: left }) : t("boards.checksDone")}
      </h3>
      <ul className="bd-checks">
        {p.items.map((x) => (
          <li key={x}>
            <label className="t-ui">
              <input type="checkbox" checked={done.includes(x)} onChange={(e) => onChange(e.target.checked ? [...done, x] : done.filter((y) => y !== x))} />
              <span>{x}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 바로 적기: 기록 한 줄 넣기와 같은 길. 받은 것은 이 자리에 되돌리기와 함께 */
function AddLine({ hint }: { hint: string | undefined }) {
  const t = useT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState<{ say: string; id: number | null } | null>(null);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const r = await recordsApi.sendLine(text.trim());
      setGot({ say: r.notice, id: r.ok ? r.line.id : null });
      if (r.ok) setText("");
    } catch (x) {
      setGot({ say: x instanceof Error ? x.message : t("boards.addFailed"), id: null });
    }
    setBusy(false);
  };
  const undo = (id: number) => void recordsApi.undoLine(id).then(() => setGot({ say: t("boards.undone"), id: null }), (x: unknown) => setGot({ say: x instanceof Error ? x.message : t("boards.addFailed"), id }));
  return (
    <form className="bd-add" onSubmit={(e) => void send(e)}>
      <label>
        <span className="t-label bd-h">{t("boards.addLabel")}</span>
        <input className="bd-add__in t-body" value={text} maxLength={300} placeholder={hint ?? t("boards.addHint")} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="submit" className="d-word" disabled={busy || !text.trim()}>
        <span className="d-word__text">{busy ? t("boards.adding") : t("boards.add")}</span>
      </button>
      <p className="t-caption bd-add__got" role="status">
        {got?.say} {got?.id != null && <WordLink label={t("boards.undo")} onClick={() => undo(got.id!)} />}
      </p>
    </form>
  );
}

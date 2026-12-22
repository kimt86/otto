// 모아 보기(#/records, O-81) — 자주 보는 대시보드와 기록 화면. 많이 연 순서이고, 끌거나 Alt+화살표로 바꾸면 그 차례로 고정된다.
import { bucketOf, buckets, byKey, keyOrder, thresholdOf, foldIn, within } from "@otto/shared/board";
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { WordLinks } from "../design/words.tsx";
import { useT } from "../i18n.ts";
import { onData } from "../live-data.ts";
import { DAY_BOOK_HASH, PAGES_HASH } from "../nav.ts";
import { fillLine } from "../shell/line-events.ts";
import { dropKey, moveKey, recordName } from "../shell/tabs.ts";
import { boardsApi, putShelf, refreshShelf, shelfHref, shelfName, useShelf, type ShelfItem } from "./boards-api.ts";
import { SLOTS } from "./board-view.tsx";
import { Bars, Days, Legend, Pair } from "./chart.tsx";
import { faceOf } from "./face.ts";
import { keyText, REST, valueText } from "./format.ts";
import "./boards.css";

function Mini({ x, today }: { x: ShelfItem; today: string }): ReactNode {
  const { part: p, data: d } = x;
  const bs = buckets(today, x.unit, x.span);
  if (d.kind === "list")
    return (
      <span className="bd-tile__lines t-caption">
        {d.lines.slice(1).map((l, i) => (
          <span key={i}>{l.line}</span>
        ))}
      </span>
    );
  if (d.kind === "pair" && p.kind === "pair") return <Pair small a={d.a} b={d.b} unit={x.unit} span={x.span} today={today} at={thresholdOf(p, bs.map((b) => foldIn(d.a, b, x.unit) ?? 0)).at} />;
  if (p.kind === "checks") {
    const n = p.items.filter((i) => (x.checks ?? []).includes(i)).length;
    return (
      <span className="bd-meter" role="img" aria-label={`${n}/${p.items.length}`}>
        <span style={{ width: `${(n / p.items.length) * 100}%` }} />
      </span>
    );
  }
  if (d.kind !== "series") return null;
  if (p.kind === "days") return <Days small s={d.s} from={bs[0]!} today={today} />;
  if (p.kind === "rank") {
    const rows = byKey(within(d.s.rows, bucketOf(today, x.unit), today), d.s.op).slice(1, 4);
    return (
      <span className="bd-tile__lines t-caption">
        {rows.map((r) => (
          <span key={r.key}>
            {keyText(r.key)} {valueText(r.value, d.s.unit)}
          </span>
        ))}
      </span>
    );
  }
  const split = p.kind === "bars" && p.split;
  const order = split ? keyOrder(d.s.rows) : [];
  const named = order.length > SLOTS + 1 ? order.slice(0, SLOTS) : order;
  const keys = named.length < order.length ? [...named, REST] : named;
  const slot = (k: string) => (named.includes(k) ? Math.min(named.indexOf(k), SLOTS) : SLOTS);
  return (
    <>
      <Bars small s={d.s} unit={x.unit} span={x.span} today={today} keys={keys} slotOf={slot} />
      {keys.length > 1 && <Legend items={keys.map((key) => ({ key, slot: slot(key) }))} />}
    </>
  );
}

export function Shelf({ onError }: { onError: (e: unknown) => void }) {
  const t = useT();
  const got = useShelf();
  const [failed, setFailed] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  useEffect(() => {
    boardsApi.shelf().then((v) => (setFailed(false), putShelf(v)), (e: unknown) => (setFailed(true), onError(e)));
    return onData((e) => (e.type === "records.changed" || e.type === "records.line") && refreshShelf());
  }, [onError]);
  if (!got) return <p className="bd-screen bd-wait t-lead" aria-busy={!failed}>{failed ? t("boards.loadFailed") : ""}</p>;
  const keys = got.items.map((x) => x.key);
  const put = (next: string[]) => {
    if (next.join() === keys.join()) return;
    putShelf({ ...got, fixed: true, items: next.map((k) => got.items.find((x) => x.key === k)!) });
    boardsApi.order(next).catch((e: unknown) => (onError(e), refreshShelf(0)));
  };
  const onKey = (e: KeyboardEvent, key: string) => {
    const by = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
    if (!by || !e.altKey) return;
    e.preventDefault();
    put(moveKey(keys, key, by));
  };
  return (
    <article className="bd-screen" aria-label={t("shell.tabRecords")}>
      <header className="bd-head">
        <h1 className="bd-title">{got.fixed ? t("boards.shelfFixed") : t("boards.shelfTitle")}</h1>
        {got.fixed ? <WordLinks items={[{ label: t("boards.shelfAuto"), onClick: () => void boardsApi.order(null).then(() => refreshShelf(0), onError) }]} /> : <p className="t-caption bd-head__hint">{t("boards.shelfHint")}</p>}
      </header>
      <ul className="bd-shelf">
        {got.items.map((x) => {
          const f = faceOf(x, got.today);
          return (
            <li
              key={x.key}
              className="bd-tile"
              data-quiet={f.quiet ? "" : undefined}
              data-drag={drag === x.key ? "" : undefined}
              draggable
              onDragStart={(e) => {
                setDrag(x.key);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => drag && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (drag) put(dropKey(keys, drag, x.key));
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
            >
              <a className="bd-tile__in" href={shelfHref(x.key)} draggable={false} aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" onKeyDown={(e) => onKey(e, x.key)}>
                <span className="bd-tile__name t-ui">
                  {shelfName(x)}
                  {x.key.startsWith("board:") && <span className="t-caption bd-tile__by">{t("boards.byOtto")}</span>}
                </span>
                <span className="bd-tile__big">{f.big}</span>
                <span className="t-caption bd-tile__sub">{f.sub}</span>
                <span className="bd-tile__pic">
                  <Mini x={x} today={got.today} />
                </span>
              </a>
            </li>
          );
        })}
        <li className="bd-tile bd-tile--new">
          <button type="button" className="bd-tile__in" onClick={() => fillLine(t("boards.makeExample"))}>
            <span className="bd-tile__name t-ui">{t("boards.makeNew")}</span>
            <span className="bd-tile__big">「{t("boards.makeExample")}」</span>
            <span className="bd-tile__ask t-ui">{t("boards.makeAsk")}</span>
          </button>
        </li>
      </ul>
      <footer className="bd-more">
        <h2 className="t-label bd-h">{t("boards.moreRecords")}</h2>
        <WordLinks
          items={[
            { label: t("shell.recByDay"), href: DAY_BOOK_HASH },
            { label: t("shell.recByTopic"), href: PAGES_HASH },
            { label: recordName("photo"), href: "#/records/photo" },
            { label: recordName("vault"), href: "#/records/vault" },
            ...got.empty.map((k) => ({ label: recordName(k.replace(/^lens:/, "")), href: shelfHref(k) })),
            { label: t("boards.newRecord"), href: "#/records/new" },
          ]}
        />
      </footer>
    </article>
  );
}

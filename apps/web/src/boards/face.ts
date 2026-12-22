// 모아 보기 한 칸의 큰 글과 작은 글(O-81, 순수) — 그림과 같은 자료에서. 요즘 적지 않은 기록은 0 대신 마지막 날을 말한다.
import { bucketOf, buckets, byKey, fold, foldIn, prevRange, splitPair, thresholdOf, within, type Series } from "@otto/shared/board";
import { t } from "../i18n.ts";
import type { ShelfItem } from "./boards-api.ts";
import { bucketText, keyText, lastText, spanText, unitKey, valueText } from "./format.ts";

export interface Face {
  big: string;
  sub: string;
  /** 요즘 기록이 없다(그림을 옅게) */
  quiet: boolean;
}

/** 앞 기간의 같은 날수와 견준 글. 견줄 기록이 없으면 없다고 */
export function compareText(s: Series, start: string, unit: ShelfItem["unit"], today: string): string {
  const now = bucketOf(today, unit);
  const when = t(`boards.${start === now ? "prev" : "before"}${unitKey(unit)}`);
  const p = prevRange(start, unit, today);
  const rows = within(s.rows, p.from, p.to);
  if (!rows.length) return t("boards.noPrev", { when });
  const d = Math.round(((foldIn(s, start, unit) ?? 0) - (fold(rows, s.op) ?? 0)) * 10) / 10;
  return d === 0 ? t("boards.sameAs", { when }) : t(d > 0 ? "boards.moreThan" : "boards.lessThan", { when, v: valueText(Math.abs(d), s.unit) });
}

export function faceOf(x: ShelfItem, today: string): Face {
  const { part: p, data: d } = x;
  const now = bucketOf(today, x.unit);
  const bs = buckets(today, x.unit, x.span);
  const last = x.last ? t("boards.lastAt", { day: lastText(x.last, today) }) : "";
  if (d.kind === "list") return { big: d.lines[0]?.line ?? t("boards.nothing"), sub: last, quiet: false };
  if (p.kind === "checks") {
    const left = p.items.filter((i) => !(x.checks ?? []).includes(i));
    return { big: left.length ? t("boards.checksLeft", { n: left.length }) : t("boards.checksDone"), sub: left.slice(0, 4).join(", "), quiet: false };
  }
  if (d.kind === "pair" && p.kind === "pair") {
    const { at } = thresholdOf(p, bs.map((b) => foldIn(d.a, b, x.unit) ?? 0));
    const s = splitPair(bs, x.unit, d.a, d.b, at);
    if (s.over.avg === null && s.under.avg === null) return { big: t("boards.quiet"), sub: last, quiet: true };
    return {
      big: t(`boards.pairFace${unitKey(x.unit)}`, { at: valueText(at, d.a.unit), v: valueText(s.over.avg, d.b.unit) }),
      sub: t("boards.pairFaceSub", { v: valueText(s.under.avg, d.b.unit), span: spanText(x.unit, x.span) }),
      quiet: false,
    };
  }
  if (d.kind !== "series") return { big: t("boards.nothing"), sub: "", quiet: true };
  const rows = within(d.s.rows, bs[0]!, today);
  if (!rows.length) return { big: last || t("boards.nothing"), sub: t("boards.quiet"), quiet: true };
  if (p.kind === "days") {
    const n = Math.round((Date.parse(today) - Date.parse(bs[0]!)) / 86_400_000) + 1;
    return { big: t("boards.daysOf", { n, d: new Set(rows.map((r) => r[0])).size }), sub: last, quiet: false };
  }
  const cur = within(rows, now, today);
  const name = bucketText(now, x.unit, now);
  if (!cur.length) return { big: last, sub: t("boards.notYet", { now: name }), quiet: false };
  if (p.kind === "rank") {
    const top = byKey(cur, d.s.op)[0]!;
    return { big: `${keyText(top.key)} ${valueText(top.value, d.s.unit)}`, sub: name, quiet: false };
  }
  return { big: `${name} ${valueText(fold(cur, d.s.op), d.s.unit)}`, sub: compareText(d.s, now, x.unit, today), quiet: false };
}

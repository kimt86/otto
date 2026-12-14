// 듣는 중의 곁 지면 — docs/design.md §5.5 「요점 · 명령 · 후보」.
//   폰: 판 아래에서 조금 올라온 지면(peek). 끌어올리거나 손잡이를 누르면 반까지. 낱말 셋으로 갈래를 고른다.
//   넓은 화면: 판 오른쪽 여백 단(360). 세 갈래를 위에서 아래로 다 편다.
// 명령 결과는 영수증 한 줄(「넣은 것 · 언제·어디서 — 되돌리기」). 후보는 안경에 띄운 약속·기한 — 대화가 끝나면 넣기·버리기로 고른다.
import { localHm } from "@otto/shared/tz";
import { useRef, useState, type CSSProperties } from "react";
import { createDrag, LensRail, Receipt, type RailItem } from "../design/index.ts";
import { hintLabel, listedHints, type LiveDevice } from "../g2-live.ts";
import { canUndo, receiptText, type CommandRunView } from "./commands.tsx";
import { t as tr, useT } from "../i18n.ts";

export type LeafTab = "points" | "commands" | "candidates";

export interface SideLeafProps {
  device: LiveDevice | null;
  /** 오늘 명령 결과(새 것 먼저) */
  runs: readonly CommandRunView[];
  undoBusy: number | null;
  onUndo: (id: number) => void;
}

const hm = (iso: string) => localHm(Date.parse(iso));

/** 요점: 지금 상황 한 줄 + 요점 줄 */
export function LeafPoints({ device }: Pick<SideLeafProps, "device">) {
  const lines = device?.recap?.lines ?? [];
  const situation = device?.situation?.text ?? "";
  useT();
  if (!lines.length && !situation) return <p className="t-caption heard-leaf__quiet">{tr("heard.leafPointsEmpty")}</p>;
  return (
    <div className="heard-leaf__points">
      {situation && <p className="t-caption heard-leaf__situation">{situation}</p>}
      <ol className="heard-leaf__list">
        {lines.map((l, i) => (
          <li key={i} className="heard-leaf__point t-body">
            <span className="heard-leaf__num" aria-hidden="true">
              {i + 1}
            </span>
            {l}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 명령: 영수증 줄 */
export function LeafCommands({ runs, undoBusy, onUndo }: Pick<SideLeafProps, "runs" | "undoBusy" | "onUndo">) {
  if (!runs.length) return <p className="t-caption heard-leaf__quiet">{tr("heard.leafCommandsEmpty")}</p>;
  return (
    <div className="heard-leaf__receipts" data-block="command-runs">
      {runs.map((r) => (
        <div key={r.id} className={`heard-leaf__receipt${r.status === "undone" ? " heard-leaf__receipt--undone" : ""}`} data-run={r.id} aria-busy={undoBusy === r.id || undefined}>
          <Receipt what={receiptText(r).what} where={receiptText(r).where} fail={r.status === "failed"} {...(canUndo(r) && undoBusy === null ? { onUndo: () => onUndo(r.id) } : {})} />
        </div>
      ))}
    </div>
  );
}

/** 후보: 안경에 띄운 약속·기한(대화가 끝나면 넣기·버리기) */
export function LeafCandidates({ device }: Pick<SideLeafProps, "device">) {
  const hints = listedHints(device?.hints ?? []);
  if (!hints.length) return <p className="t-caption heard-leaf__quiet">{tr("heard.leafCandidatesEmpty")}</p>;
  return (
    <div className="heard-leaf__cands">
      <ul className="heard-leaf__list">
        {[...hints].reverse().map((h) => (
          <li key={h.id} className="heard-leaf__cand">
            <span className="t-body-strong">{h.title}</span>
            <span className="t-caption">
              {hm(h.saidAt)} · {hintLabel(h)}
              {h.dueTime ? ` · ${h.dueTime}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="t-caption heard-leaf__after">{tr("heard.leafCandidatesAfter")}</p>
    </div>
  );
}

export const leafCount = (p: Pick<SideLeafProps, "device" | "runs">): Record<LeafTab, number> => ({
  points: p.device?.recap?.lines.length ?? 0,
  commands: p.runs.length,
  candidates: listedHints(p.device?.hints ?? []).length,
});

// 읽을 때마다 지금 언어(getter)
const LABEL: Record<LeafTab, string> = {
  get points() { return tr("heard.leafPoints"); },
  get commands() { return tr("heard.leafCommands"); },
  get candidates() { return tr("heard.leafCandidates"); },
};

/** 넓은 화면: 여백 단에 세 갈래를 다 편다 */
export function SideColumn(p: SideLeafProps) {
  const n = leafCount(p);
  useT();
  return (
    <aside className="heard-side" aria-label={tr("heard.leafAll")}>
      {(["points", "commands", "candidates"] as const).map((t) => (
        <section key={t} className="heard-side__part" aria-label={LABEL[t]}>
          <h2 className="t-label heard-side__head">
            {LABEL[t]}
            {n[t] > 0 && <span className="heard-side__n">{n[t]}</span>}
          </h2>
          {t === "points" ? <LeafPoints device={p.device} /> : t === "commands" ? <LeafCommands runs={p.runs} undoBusy={p.undoBusy} onUndo={p.onUndo} /> : <LeafCandidates device={p.device} />}
        </section>
      ))}
    </aside>
  );
}

/** 폰: 아래에서 조금 올라온 곁 지면. 손잡이·머리를 위로 끌면 반, 아래로 끌면 다시 조금 */
export function SideLeaf(p: SideLeafProps & { initial?: LeafTab }) {
  const [tab, setTab] = useState<LeafTab>(p.initial ?? (p.runs.length ? "commands" : "points"));
  const [tall, setTall] = useState(false);
  const [dy, setDy] = useState(0);
  const leaf = useRef<HTMLDivElement>(null);
  const n = leafCount(p);
  useT();
  const items: RailItem<LeafTab>[] = (["points", "commands", "candidates"] as const).map((t) => ({ id: t, label: n[t] ? `${LABEL[t]} ${n[t]}` : LABEL[t] }));
  const drag = createDrag({
    axis: "y",
    onMove: ({ dy: d }) => setDy(tall ? Math.max(0, d) : Math.min(0, d)),
    onEnd: ({ dy: d, velocity }) => {
      setDy(0);
      if (!tall && (d < -60 || velocity < -500)) setTall(true);
      else if (tall && (d > 60 || velocity > 500)) setTall(false);
    },
  });
  return (
    <div
      className={`heard-leaf${tall ? " heard-leaf--tall" : ""}${dy ? " heard-leaf--drag" : ""}`}
      ref={leaf}
      style={dy ? ({ "--leaf-dy": `${dy}px` } as CSSProperties) : undefined}
      aria-label={tr("heard.leafAll")}
      role="region"
    >
      <div className="heard-leaf__top" onPointerDown={drag.onPointerDown} onPointerMove={drag.onPointerMove} onPointerUp={drag.onPointerUp} onPointerCancel={drag.onPointerCancel}>
        <button type="button" className="heard-leaf__grip" onClick={() => setTall((v) => !v)} aria-label={tall ? tr("heard.leafSmaller") : tr("heard.leafBigger")} aria-expanded={tall}>
          <span />
        </button>
        <LensRail items={items} value={tab} onChange={setTab} label={tr("heard.leafTabs")} />
      </div>
      <div className="heard-leaf__body" role="tabpanel">
        {tab === "points" ? <LeafPoints device={p.device} /> : tab === "commands" ? <LeafCommands runs={p.runs} undoBusy={p.undoBusy} onUndo={p.onUndo} /> : <LeafCandidates device={p.device} />}
      </div>
    </div>
  );
}

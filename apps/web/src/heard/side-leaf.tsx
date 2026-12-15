// 듣는 중의 곁 지면 — docs/design.md §5.5 「요점 · 회의록 · 단신 · 안경」(O-59: 「후보」는 「안경」으로 — 후보는 끝난 뒤 「오늘 고를 것」에서).
//   쓰는 중인 기록의 이름은 회의면 「회의록」, 그 밖의 대화면 「대화 요약」(2026-12-15 사용자). 지금 상황은 자막 아래 「지금 돕는 말」 칸으로 옮겼다(같은 말 두 번 없음).
//   폰: 판 아래에서 조금 올라온 지면(peek). 끌어올리거나 손잡이를 누르면 반까지. 낱말 셋으로 갈래를 고른다.
//   넓은 화면: 판 오른쪽 여백 단(360). 세 갈래를 위에서 아래로 다 편다.
// 명령 결과는 영수증 한 줄(「넣은 것 · 언제·어디서 — 되돌리기」). 후보는 안경에 띄운 약속·기한 — 대화가 끝나면 넣기·버리기로 고른다.
import { localHm } from "@otto/shared/tz";
import { useRef, useState, type CSSProperties } from "react";
import { createDrag, LensRail, Receipt, type RailItem } from "../design/index.ts";
import { hintLabel, listedHints, notesName, type LiveDevice } from "../g2-live.ts";
import { canUndo, receiptText, type CommandRunView } from "./commands.tsx";
import { t as tr, useT } from "../i18n.ts";

export type LeafTab = "points" | "minutes" | "commands" | "candidates";
const TABS = ["points", "minutes", "commands", "candidates"] as const;

export interface SideLeafProps {
  device: LiveDevice | null;
  /** 오늘 명령 결과(새 것 먼저) */
  runs: readonly CommandRunView[];
  undoBusy: number | null;
  onUndo: (id: number) => void;
}

const hm = (iso: string) => localHm(Date.parse(iso));

/** 요점: 요점 줄(지금 상황은 자막 아래 돕는 말 칸에) */
export function LeafPoints({ device }: Pick<SideLeafProps, "device">) {
  const lines = device?.recap?.lines ?? [];
  useT();
  if (!lines.length) return <p className="t-caption heard-leaf__quiet">{tr("heard.leafPointsEmpty")}</p>;
  return (
    <div className="heard-leaf__points">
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

/** 회의록·대화 요약: 쓰는 중인 기록(주제 · 정한 것 · 할 일 · 물음) — 기록이 있을 때만 */
export function LeafMinutes({ device }: Pick<SideLeafProps, "device">) {
  const n = device?.notes;
  useT();
  if (!n || (!n.summary && !n.topics.length && !n.decisions.length && !n.todos.length && !n.questions.length))
    return <p className="t-caption heard-leaf__quiet">{n?.kind === "talk" ? tr("heard.leafTalkNotesEmpty") : tr("heard.leafMinutesEmpty")}</p>;
  return (
    <div className="heard-leaf__minutes" data-block="live-minutes" data-kind={n.kind}>
      {n.summary && <p className="t-body heard-leaf__ai heard-leaf__sum">{n.summary}</p>}
      {n.topics.map((t, i) => (
        <section key={i} className="heard-leaf__topic">
          <h3 className="t-body-strong">{t.title}</h3>
          <ul className="heard-leaf__list">
            {t.points.map((x, j) => (
              <li key={j} className="t-body heard-leaf__ai">
                {x}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {(
        [
          ["notesDecisions", n.decisions],
          ["notesTodos", n.todos.map((t) => [t.what, t.who, t.due].filter(Boolean).join(" · "))],
          ["notesQuestions", n.questions],
        ] as const
      ).map(([k, xs]) =>
        xs.length ? (
          <section key={k} className="heard-leaf__topic">
            <h3 className="t-label">{tr(`heard.${k}`)}</h3>
            <ul className="heard-leaf__list">
              {xs.map((x, j) => (
                <li key={j} className="t-body heard-leaf__ai">
                  {x}
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}

export const leafCount = (p: Pick<SideLeafProps, "device" | "runs">): Record<LeafTab, number> => ({
  points: p.device?.recap?.lines.length ?? 0,
  minutes: (p.device?.notes?.decisions.length ?? 0) + (p.device?.notes?.todos.length ?? 0),
  commands: p.runs.length,
  candidates: listedHints(p.device?.hints ?? []).length,
});

/** 갈래 이름(지금 언어) — 기록 갈래는 회의면 「회의록」, 아니면 「대화 요약」 */
export function leafLabel(t: LeafTab, device: LiveDevice | null): string {
  if (t === "points") return tr("heard.leafPoints");
  if (t === "minutes") return notesName(device?.notes?.kind ?? "meeting");
  if (t === "commands") return tr("heard.leafCommands");
  return tr("heard.leafCandidates");
}

function LeafPart({ tab, ...p }: SideLeafProps & { tab: LeafTab }) {
  return tab === "points" ? <LeafPoints device={p.device} /> : tab === "minutes" ? <LeafMinutes device={p.device} /> : tab === "commands" ? <LeafCommands runs={p.runs} undoBusy={p.undoBusy} onUndo={p.onUndo} /> : <LeafCandidates device={p.device} />;
}

/** 곁 지면 이름: 보이는 갈래 이름을 잇는다(「요점 · 대화 요약 · 단신 · 안경」) */
const leafAll = (device: LiveDevice | null): string =>
  TABS.filter((t) => t !== "minutes" || device?.notes)
    .map((t) => leafLabel(t, device))
    .join(" · ");

/** 넓은 화면: 여백 단에 갈래를 다 편다(회의록은 쓰는 중일 때만) */
export function SideColumn(p: SideLeafProps) {
  const n = leafCount(p);
  useT();
  return (
    <aside className="heard-side" aria-label={leafAll(p.device)}>
      {TABS.filter((t) => t !== "minutes" || p.device?.notes).map((t) => (
        <section key={t} className="heard-side__part" aria-label={leafLabel(t, p.device)} data-part={t}>
          <h2 className="t-label heard-side__head">
            {leafLabel(t, p.device)}
            {n[t] > 0 && <span className="heard-side__n">{n[t]}</span>}
          </h2>
          <LeafPart tab={t} {...p} />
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
  const items: RailItem<LeafTab>[] = TABS.filter((t) => t !== "minutes" || p.device?.notes).map((t) => ({ id: t, label: n[t] ? `${leafLabel(t, p.device)} ${n[t]}` : leafLabel(t, p.device) }));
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
      aria-label={leafAll(p.device)}
      role="region"
    >
      <div className="heard-leaf__top" onPointerDown={drag.onPointerDown} onPointerMove={drag.onPointerMove} onPointerUp={drag.onPointerUp} onPointerCancel={drag.onPointerCancel}>
        <button type="button" className="heard-leaf__grip" onClick={() => setTall((v) => !v)} aria-label={tall ? tr("heard.leafSmaller") : tr("heard.leafBigger")} aria-expanded={tall}>
          <span />
        </button>
        <LensRail items={items} value={tab} onChange={setTab} label={tr("heard.leafTabs")} />
      </div>
      <div className="heard-leaf__body" role="tabpanel">
        <LeafPart tab={tab} {...p} />
      </div>
    </div>
  );
}

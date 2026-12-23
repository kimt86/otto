// 탭의 상태 표시와 상세 카드(O-82, 시안 1안 「이름 앞 표시 하나」). 색만으로 가르지 않는다 — 상태마다 모양이 다르고, 화면 읽기에는 낱말이 간다.
import { useT } from "../i18n.ts";
import { RunRing } from "../running.tsx";
import { COUNTED, markOf, type TabKind, type TabMarkKind, type TabRow, type TabState } from "./tab-state.ts";

/** 프로젝트 카드에 보이는 세션 수 */
export const CARD_ROWS = 8;

export function TabGlyph({ mark, size = 14 }: { mark: TabMarkKind; size?: number }) {
  if (mark === "running") return <RunRing size={size} />;
  return (
    <svg className="tab-glyph" data-mark={mark} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {mark === "ask" && (
        <>
          <circle className="tab-glyph__fill" cx="8" cy="8" r="8" />
          <path className="tab-glyph__cut" d="M5.9 6.2a2.1 2.1 0 1 1 3 1.9c-.7.4-.9.7-.9 1.4M8 12v.01" />
        </>
      )}
      {mark === "error" && <path className="tab-glyph__line" d="M8 1.4 15 14.4H1zM8 6v4M8 12.2v.01" />}
      {mark === "done" && (
        <>
          <circle className="tab-glyph__fill" cx="8" cy="8" r="8" />
          <path className="tab-glyph__cut" d="M4.6 8.3l2.3 2.3 4.5-4.9" />
        </>
      )}
      {mark === "rest" && <circle className="tab-glyph__line" cx="8" cy="8" r="5.6" />}
      {mark === "ended" && <path className="tab-glyph__line" d="M3.5 8h9" />}
    </svg>
  );
}

const WORD = {
  question: "common.askQuestion",
  approval: "common.askApproval",
  error: "shell.pickError",
  running: "common.running",
  done: "shell.pickDone",
  rest: "shell.tabRest",
  ended: "shell.tabEnded",
} as const satisfies Record<TabKind, string>;
const COUNT_WORD = {
  ask: "shell.tabWaiting",
  error: "shell.tabErrors",
  running: "shell.tabRunning",
  done: "shell.tabDones",
} as const satisfies Record<(typeof COUNTED)[number], string>;

/** 이름 앞(세션) — 표시 하나 */
export function TabLead({ state }: { state: TabState | null | undefined }) {
  const t = useT();
  if (state?.kind === "session")
    return (
      <>
        <TabGlyph mark={markOf(state.row.kind)} />
        <span className="d-sr">{t(WORD[state.row.kind])}</span>
      </>
    );
  // 모두 쉬는 프로젝트
  if (state?.kind === "project" && COUNTED.every((k) => !state.counts[k]))
    return (
      <>
        <TabGlyph mark="rest" />
        <span className="d-sr">{t("shell.tabRest")}</span>
      </>
    );
  return null;
}

/** 이름 뒤 — 도는 시간(세션) · 상태마다의 수(프로젝트) · 승인 수(OTTO) */
export function TabTail({ state }: { state: TabState | null | undefined }) {
  const t = useT();
  if (!state) return null;
  if (state.kind === "session") return state.row.kind === "running" && state.row.when ? <span className="tabs__time">{state.row.when}</span> : null;
  const counts = state.kind === "asks" ? { ask: state.n } : state.counts;
  return (
    <>
      {COUNTED.map((k) => {
        const n = (counts as Partial<Record<TabMarkKind, number>>)[k];
        return n ? (
          <span key={k} className="tabs__count" data-mark={k}>
            <TabGlyph mark={k} size={13} />
            <span aria-hidden="true">{n}</span>
            <span className="d-sr">{t(COUNT_WORD[k], { count: n })}</span>
          </span>
        ) : null;
      })}
    </>
  );
}

function Word({ row }: { row: TabRow }) {
  const t = useT();
  return (
    <span className="tab-card__word" data-mark={markOf(row.kind)}>
      {t(WORD[row.kind])}
    </span>
  );
}

/** 탭에 올리면 나오는 상세. 누르면 그 세션(⌘클릭은 새 탭)이라 자판 차례에는 넣지 않는다 — 같은 것이 프로젝트 화면에 있다 */
export function TabCard({ name, state, group }: { name: string; state: Exclude<TabState, { kind: "asks" }>; group?: { label: string; hue: number } | undefined }) {
  const t = useT();
  if (state.kind === "session") {
    const r = state.row;
    const foot = [r.model, r.ctx === null ? "" : t("shell.tabCtx", { n: r.ctx })].filter(Boolean).join(" · ");
    return (
      <>
        <p className="tab-card__head">
          <TabGlyph mark={markOf(r.kind)} size={16} />
          <Word row={r} />
          {r.when && <span className="t-caption">{r.when}</span>}
          {group && (
            <span className="tab-card__group" data-hue={group.hue}>
              {group.label}
            </span>
          )}
        </p>
        <p className="tab-card__name">{name}</p>
        {r.line && <p className="tab-card__line">{r.kind === "rest" || r.kind === "ended" ? t("shell.tabLastAsk", { text: r.line }) : r.line}</p>}
        {foot && <p className="t-caption tab-card__foot">{foot}</p>}
      </>
    );
  }
  const more = state.rows.length - CARD_ROWS;
  return (
    <>
      <p className="t-caption tab-card__foot">{t("shell.tabProject", { count: state.rows.length })}</p>
      <ul className="tab-card__rows">
        {state.rows.slice(0, CARD_ROWS).map((r) => (
          <li key={r.key}>
            <a className="tab-card__row" href={r.href} tabIndex={-1}>
              <TabGlyph mark={markOf(r.kind)} size={15} />
              <span className="tab-card__title">{r.title}</span>
              <Word row={r} />
              <span className="tab-card__does">{r.line}</span>
              <span className="t-caption">{r.when}</span>
            </a>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="t-caption tab-card__foot">{t("shell.tabMore", { count: more })}</p>}
    </>
  );
}

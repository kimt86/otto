// LIVE 첫 화면 「흐름」(O-92 — 시안 1). 상태 없는 몸 — 훅은 heard.tsx HeardHome.
//   위에서 아래: 날짜 → 지금 들어오는 것 네 칸(말 · WORK · 알림 · 링크) → 방금 대화 → [한 시간마다 한 문장 + 종류 묶음(누르면 펼침)] | [손이 필요한 것] → 고를 것 → 찾기 · 끝 낱말.
//   「말」 칸은 상태 줄(paper.tsx StatusLine) 그대로다 — 듣기·크게 보기·마이크 허용·회의록 권함이 여기 있다.
//   지난 날은 네 칸과 「손이 필요한 것」 없이 흐름만 보인다. 지난 날의 말만 보기는 그날 지면(#/heard/talks/day/…).
import { localHm, wallClock } from "@otto/shared/tz";
import { useState, type ReactNode } from "react";
import { WordLink, WordLinks } from "../design/index.ts";
import { HEARD_WEEK_HASH, talkDayHash } from "../nav.ts";
import { t as tr, useT } from "../i18n.ts";
import { RunRing } from "../running.tsx";
import type { SessionPick } from "../shell/recommend.ts";
import { canUndo, receiptText } from "./commands.tsx";
import { flowHours, latestOf, type FlowRow, type LiveDay, type LiveItem, type LiveKind, type LiveNeed } from "./live-api.ts";
import type { CommandRunView } from "./commands.tsx";
import { AskField } from "./paper.tsx";
import "./live-flow.css";

/** 펼친 묶음에서 먼저 보이는 줄 수 · 손이 필요한 것 수 */
export const ROWS_FIRST = 8;
export const NEEDS_FIRST = 6;

const hm = (iso: string) => localHm(Date.parse(iso));
const KIND_WORD: Record<LiveKind, () => string> = {
  voice: () => tr("heard.flowVoice"),
  noti: () => tr("heard.flowNoti"),
  link: () => tr("heard.flowLink"),
  work: () => "WORK",
  money: () => tr("heard.flowMoney"),
  aside: () => tr("heard.flowAside"),
};
const KIND_ICON: Record<LiveKind, ReactNode> = {
  voice: <path d="M10 2.75a2.75 2.75 0 0 0-2.75 2.75v4a2.75 2.75 0 0 0 5.5 0v-4A2.75 2.75 0 0 0 10 2.75zM4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.25" />,
  noti: <path d="M5 13.75V9a5 5 0 0 1 10 0v4.75l1.25 1.25H3.75zM8.25 17.25h3.5" />,
  link: <path d="M8.25 11.75l3.5-3.5M9 5.75l1.5-1.5a3.6 3.6 0 0 1 5.1 5.1L14 10.9M11 14.25l-1.5 1.5a3.6 3.6 0 0 1-5.1-5.1L6 9.1" />,
  work: <path d="M3.75 5.75 8 10l-4.25 4.25M10.25 14.75h6" />,
  money: <path d="M2.75 6.5a1.5 1.5 0 0 1 1.5-1.5h11.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H4.25a1.5 1.5 0 0 1-1.500-1.5zM2.75 8.500h14.5" />,
  aside: <path d="M10 2.75a7.25 7.25 0 1 0 0 14.5 7.25 7.25 0 0 0 0-14.5zM2.75 10h14.5M10 2.75c3.5 4 3.5 10.500 0 14.500M10 2.75c-3.5 4-3.5 10.500 0 14.500" />,
};
export function KindIcon({ kind }: { kind: LiveKind }) {
  return (
    <svg className="d-icon lf-icon" width={18} height={18} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden={true} focusable="false">
      {KIND_ICON[kind]}
    </svg>
  );
}

const outside = (href: string) => (href.startsWith("#") ? {} : { target: "_blank", rel: "noreferrer" });
const shown = (i: LiveItem) => (i.text === "…" ? tr("heard.statusSettling") : i.text);

/** 지금 들어오는 것 한 칸 */
function Well({ kind, meta, item, empty }: { kind: LiveKind; meta?: ReactNode; item: { who: string; text: string; href: string | null } | null; empty: string }) {
  const body = item ? (
    <>
      {item.who && <b>{item.who}</b>} {item.text}
    </>
  ) : (
    empty
  );
  return (
    <section className="lf-well" data-well={kind} aria-label={KIND_WORD[kind]()}>
      <header className="lf-well__head">
        <KindIcon kind={kind} />
        <span>{KIND_WORD[kind]()}</span>
        <span className="lf-well__meta">{meta}</span>
      </header>
      {item?.href ? (
        <a className="lf-well__body" href={item.href} {...outside(item.href)} key={item.text}>
          {body}
        </a>
      ) : (
        <p className={`lf-well__body${item ? "" : " is-empty"}`} key={item?.text ?? ""}>
          {body}
        </p>
      )}
    </section>
  );
}

function Row({ row, busy, onUndo }: { row: FlowRow; busy: number | null; onUndo: (id: number) => void }) {
  if (row.k === "run") {
    const x = receiptText(row.r);
    return (
      <li className="lf-row" data-run={row.r.id}>
        <span className="lf-row__time">{hm(row.at)}</span>
        <span className="lf-row__who">{tr("heard.wakeWord")}</span>
        <span className="lf-row__text">
          {x.what}
          {x.where ? ` · ${x.where}` : ""}
          {row.r.status === "undone" ? tr("heard.undoneTail") : row.r.status === "failed" ? ` · ${tr("heard.runFailed")}` : ""} {canUndo(row.r) && <WordLink label={tr("heard.undo")} disabled={busy !== null} onClick={() => onUndo(row.r.id)} />}
        </span>
      </li>
    );
  }
  const i = row.i;
  const text = (
    <>
      {shown(i)}
      {i.sub && <small>{i.sub}</small>}
    </>
  );
  return (
    <li className={`lf-row${i.quiet ? " is-quiet" : ""}`} data-item={i.id}>
      <span className="lf-row__time">{hm(i.at)}</span>
      <span className="lf-row__who">{i.who}</span>
      {i.href ? (
        <a className="lf-row__text" href={i.href} {...outside(i.href)}>
          {text}
        </a>
      ) : (
        <span className="lf-row__text">{text}</span>
      )}
    </li>
  );
}

export interface NeedCalls {
  close: (id: number) => void;
  accept: (id: number) => void;
  drop: (id: number) => void;
}

/** 손이 필요한 것: 세션의 질문·승인 카드가 먼저, 그다음 알림(물음·후보) 새 것부터 */
export function Needs({ asks, needs, busy, act }: { asks: SessionPick[]; needs: LiveNeed[]; busy: string | null; act: NeedCalls }) {
  useT();
  const [all, setAll] = useState(false);
  const n = asks.length + needs.length;
  const rest = needs.slice(0, all ? undefined : Math.max(0, NEEDS_FIRST - asks.length));
  return (
    <aside className="lf-needs" data-block="needs" aria-label={tr("heard.flowNeeds")}>
      <h2 className="lf-needs__title">
        {tr("heard.flowNeeds")} {n > 0 && <span>{n}</span>}
      </h2>
      {n === 0 && <p className="lf-needs__none">{tr("heard.flowNeedsNone")}</p>}
      <ul>
        {asks.map((s) => (
          <li key={s.key} data-need={s.kind}>
            <span className="lf-needs__from">
              {[s.title, s.project, s.when].filter(Boolean).join(" · ")}
            </span>
            <b>{s.kind === "question" ? tr("heard.flowAskQuestion") : tr("heard.flowAskApproval")}</b>
            <WordLinks items={[{ label: tr("heard.flowOpenSession"), seal: true, href: s.href }]} />
          </li>
        ))}
        {rest.map((x) => (
          <li key={`${x.type}${x.id}`} data-need={x.type}>
            <span className="lf-needs__from">
              {hm(x.at)} {x.who}
            </span>
            <b>{x.text}</b>
            <WordLinks
              items={
                x.type === "question"
                  ? [{ label: tr("heard.flowDone"), disabled: busy !== null, onClick: () => act.close(x.id) }]
                  : [
                      { label: tr("heard.flowToTodo"), seal: true, disabled: busy !== null, onClick: () => act.accept(x.id) },
                      { label: tr("heard.drop"), disabled: busy !== null, onClick: () => act.drop(x.id) },
                    ]
              }
            />
          </li>
        ))}
      </ul>
      {asks.length + rest.length < n && <WordLinks items={[{ label: tr("heard.flowMore", { n: n - asks.length - rest.length }), onClick: () => setAll(true) }]} />}
    </aside>
  );
}

export interface LiveFlowProps {
  data: LiveDay | null;
  failed: boolean;
  onReload: () => void;
  /** 보는 날(null = 오늘) */
  day: string | null;
  today: string;
  onDay: (day: string | null) => void;
  /** 「말」 칸 — StatusLine */
  status: ReactNode;
  /** 도는 세션(왼쪽 단 「지금 볼 것」과 같은 판정) · 카드를 기다리는 세션 */
  running: SessionPick[];
  asks: SessionPick[];
  runs: CommandRunView[];
  undoBusy: number | null;
  onUndo: (id: number) => void;
  needBusy: string | null;
  need: NeedCalls;
  justSlot?: ReactNode;
  picksSlot?: ReactNode;
  onMics: () => void;
  onSettings: () => void;
}

export function LiveFlow(p: LiveFlowProps) {
  useT();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [full, setFull] = useState<ReadonlySet<string>>(new Set());
  const flip = (set: (f: (s: ReadonlySet<string>) => ReadonlySet<string>) => void, k: string) =>
    set((s) => {
      const n = new Set(s);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  const past = p.day !== null && p.day !== p.today;
  const date = p.day ?? p.today;
  // 날을 막 바꿨으면 앞 날의 것을 그리지 않는다
  const data = p.data?.date === date ? p.data : null;
  const hours = flowHours(data, past ? [] : p.runs);
  const w = wallClock(Date.parse(`${date}T03:00:00Z`));
  const run = p.running[0];
  const lastWork = latestOf(data, "work");
  const noti = latestOf(data, "noti");
  const link = latestOf(data, "link");
  const wait = data ? tr("heard.flowNone") : "";
  return (
    <main className="d-page lf" aria-label={tr("heard.title")} data-date={date}>
      <header className="lf-head">
        <h1>
          {tr("heard.folioDate", { mon: tr("heard.months").split(" ")[w.getUTCMonth()] ?? "", d: w.getUTCDate() })} <small>{tr("heard.weekdaysLong").split(" ")[w.getUTCDay()] ?? ""}</small>
        </h1>
        <WordLinks
          items={[
            ...(data?.prev ? [{ label: tr("heard.flowPrev"), onClick: () => p.onDay(data.prev) }] : []),
            ...(past && data?.next && data.next !== p.today ? [{ label: tr("heard.flowNext"), onClick: () => p.onDay(data.next) }] : []),
            ...(past ? [{ label: tr("heard.scopeToday"), seal: true, onClick: () => p.onDay(null) }] : []),
          ]}
        />
      </header>
      {!past && (
        <div className="lf-wells" data-block="now-wells">
          <div className="lf-well lf-well--voice" data-well="voice">
            {p.status}
          </div>
          <Well
            kind="work"
            meta={
              p.running.length ? (
                <span className="lf-run">
                  <RunRing size={12} /> {tr("heard.flowRunning", { n: p.running.length })}
                </span>
              ) : (
                lastWork && hm(lastWork.at)
              )
            }
            item={run ? { who: run.title, text: run.doing || tr("heard.flowWorking"), href: run.href } : lastWork}
            empty={wait}
          />
          <Well kind="noti" meta={noti && hm(noti.at)} item={noti} empty={wait} />
          <Well kind="link" meta={link && hm(link.at)} item={link} empty={data ? tr("heard.flowNoLink") : ""} />
        </div>
      )}
      {!past && p.justSlot}
      <div className={`lf-body${past ? " is-past" : ""}`}>
        <div className="lf-hours d-plate" data-block="hours" aria-busy={!!data?.writing}>
          {p.failed && !data ? (
            <p className="lf-error">
              {tr("heard.flowFailed")} <WordLink label={tr("heard.retry")} onClick={p.onReload} />
            </p>
          ) : (
            data && !hours.length && <p className="lf-error">{past ? tr("heard.flowDayEmpty") : tr("heard.flowEmpty")}</p>
          )}
          {hours.map((x) => (
            <section key={x.h} className="lf-hour" data-hour={x.h}>
              <h2 className="lf-hour__h">{tr("heard.flowHour", { h: x.h })}</h2>
              <div>
                <p className={`lf-hour__text${x.text ? "" : " is-quiet"}`}>{x.text || tr("heard.flowQuiet")}</p>
                <div className="lf-chips">
                  {x.kinds.map((g) => {
                    const k = `${date}-${x.h}-${g.kind}`;
                    return (
                      <button key={g.kind} type="button" className="lf-chip" aria-expanded={open.has(k)} onClick={() => flip(setOpen, k)}>
                        <KindIcon kind={g.kind} />
                        {KIND_WORD[g.kind]()} <span className="lf-chip__n">{g.rows.length}</span>
                      </button>
                    );
                  })}
                </div>
                {x.kinds.map((g) => {
                  const k = `${date}-${x.h}-${g.kind}`;
                  if (!open.has(k)) return null;
                  const rows = full.has(k) ? g.rows : g.rows.slice(0, ROWS_FIRST);
                  return (
                    <div key={g.kind} className="lf-group" role="group" aria-label={KIND_WORD[g.kind]()}>
                      <ol>
                        {rows.map((r) => (
                          <Row key={r.k === "run" ? `r${r.r.id}` : r.i.id} row={r} busy={p.undoBusy} onUndo={p.onUndo} />
                        ))}
                      </ol>
                      {rows.length < g.rows.length && <WordLinks items={[{ label: tr("heard.flowMore", { n: g.rows.length - rows.length }), onClick: () => flip(setFull, k) }]} />}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        {!past && <Needs asks={p.asks} needs={data?.needs ?? []} busy={p.needBusy} act={p.need} />}
      </div>
      {!past && p.picksSlot}
      <footer className="lf-foot">
        <AskField />
        <WordLinks
          items={[
            { label: tr("heard.flowTalksOnly"), href: talkDayHash(date) },
            { label: tr("heard.pastDays"), href: HEARD_WEEK_HASH },
            { label: tr("heard.mic"), onClick: p.onMics },
            { label: tr("heard.listenSettings"), onClick: p.onSettings },
          ]}
        />
      </footer>
    </main>
  );
}

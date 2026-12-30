// 세션 옆 판 「정보」 — docs/design.md §5.4(J1-2 새 얼굴). 상자·카드·아이콘·접힌 카드 없이 작은 장(Chapter small) 한 흐름:
//   지금(상태 낱말 · 경과 · 컨텍스트 caption + 지금 한 줄 lead 명조 + 마지막 지시) → 도는 쉘(running-shells.tsx) → 서브 에이전트
//   → 지금까지의 흐름(시각 칸 + 줄) → 현재 상태(CURRENT.md 요약 + 진행 중 + 「전체 보기」) → 세션(이름·호스트·폴더… 늘 펼친 줄).
// 값이 없는 장은 그리지 않는다(계약의 새 칸은 모두 선택 — 옛 core·relay 면 그 장만 빠진다).
// ≥1100px 은 오른쪽 판의 「정보」 낱말, 그보다 좁으면 ⋯ 시트의 「보기」에서 연다(session-view.tsx).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { docTitle, firstParagraph, headingIs, mdSections, SECTION_NAMES } from "@otto/shared/cc-docs";
import { api, NotFoundError, type CcLiveSubagent, type CcSession, type CcStatusDoc, type CcStatusSummary, type CcSubagent, type CcTimelineItem } from "../api.ts";
import { ago, shortPath, viewOnlyWhy } from "../sessions.tsx";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import { Chapter, WordLink } from "../design/index.ts";
import { durationText } from "./activity.ts";
import { displayState, taskLineOf } from "./list-model.ts";
import { promptSourceLabel, promptView } from "@otto/shared/cc-prompt";
import { baseName } from "./turns.ts";
import { askItems, parseCurrent, plain, type AskItem } from "./current-model.ts";
import { AskSheet } from "./ask-sheet.tsx";
import { filesHash } from "../nav.ts";
import { STATE_WORD } from "./session-header.tsx";
import { language, t as tr, useT } from "../i18n.ts";

/** 시각 글의 로캘(한국어는 그대로 ko-KR) */
const dateLocale = () => (language() === "en" ? "en-US" : "ko-KR");

const BUILTIN_AGENTS = new Set(["general-purpose", "Explore", "Plan", "statusline-setup", "output-style-setup"]);

/** 도는 중 표시: 숨쉬는 점 하나(움직임 줄이기면 멈춤). 예전 도는 고리 자리 */
export function Spin({ size = 12 }: { size?: number }) {
  const d = Math.max(5, Math.min(8, Math.round(size / 2)));
  return <span className="ccs-spin" style={{ width: d, height: d }} aria-hidden="true" />;
}

/** 한 줄로(줄바꿈·연속 빈칸을 하나로) */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** 지시 줄을 처음에 보이는 길이 — 넘으면 「더 보기」로 다 보인다(말줄임으로 숨기지 않는다) */
export const PROMPT_PEEK = 280;

/** 지금 장의 caption 한 줄: 상태 낱말 · 경과 · 컨텍스트 */
export function nowMeta(s: CcSession, now: number): string {
  const working = s.state === "working";
  const since = working ? tr("session.sidePanelFor", { d: durationText(now - Date.parse(s.stateAt)) }) : ago(s.stateAt, now);
  const ctx = s.ctx && s.state !== "ended" ? Math.round(s.ctx.percent) : null;
  return [working ? tr("session.sidePanelWorking") : STATE_WORD[displayState(s, now)], since, ctx !== null ? tr("session.sidePanelCtx", { pct: ctx }) : ""].filter(Boolean).join(" · ");
}

/** 지금 — 상태 caption + 지금 한 줄(lead 명조) + 마지막 지시(길면 「더 보기」) */
export function NowCard({ s, now }: { s: CcSession; now: number }) {
  const t = useT();
  const [full, setFull] = useState(false);
  const view = s.lastPrompt ? promptView(s.lastPrompt) : null;
  const src = view ? promptSourceLabel(view) : null;
  const long = !!view && view.text.length > PROMPT_PEEK;
  const working = s.state === "working";
  const line = taskLineOf(s);
  return (
    <Chapter small title={t("session.sidePanelNow")} meta={nowMeta(s, now)} className={`ccs-pn ccs-pn--now${working ? " ccs-pn--working" : ""}`}>
      <p className="ccs-pn__lead t-lead">
        {working && <Spin />}
        {line ?? (working ? t("session.sidePanelWorking") : t("session.sidePanelNoPrompt"))}
      </p>
      {view && view.text && (
        <div className="ccs-pn__prompt">
          <p className="ccs-pn__src t-label">{src ?? t("session.sidePanelLastPrompt")}</p>
          <p className="ccs-pn__ptext">{long && !full ? `${view.text.slice(0, PROMPT_PEEK)} …` : view.text}</p>
          {long && <WordLink label={full ? t("session.sidePanelCollapse") : t("session.sidePanelMoreChars", { count: view.text.length, n: view.text.length.toLocaleString() })} onClick={() => setFull((v) => !v)} />}
        </div>
      )}
    </Chapter>
  );
}

/** 서브 에이전트 차례: 실행 중(시작 순) → 끝남(끝난 시각 최근 순) */
export function orderSubagents(list: CcSubagent[]): { running: CcSubagent[]; done: CcSubagent[] } {
  const running = list.filter((a) => a.state === "running").sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
  const done = list.filter((a) => a.state !== "running").sort((a, b) => ((a.endedAt ?? a.startedAt) < (b.endedAt ?? b.startedAt) ? 1 : -1));
  return { running, done };
}

/** 지금 도구 한 줄(G7): 「Bash ./run.sh M1」 — 도구가 없으면 null */
export const toolLine = (t: CcLiveSubagent | undefined) => (t?.tool ? oneLine(`${t.tool} ${t.summary ?? ""}`) : null);

/** ③ 서브 에이전트. 끝난 것은 기본으로 접는다(10-27 「끝난 건 접어줘」) — 실행 중인 것만 늘 보인다 */
export function SubagentsCard({ subagents, tools }: { subagents: CcSubagent[] | undefined; tools?: CcLiveSubagent[] | undefined }) {
  const t = useT();
  const [now, setNow] = useState(Date.now());
  const [showDone, setShowDone] = useState(false);
  const list = subagents ?? [];
  const { running, done } = orderSubagents(list);
  useEffect(() => {
    if (!running.length) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running.length]);
  const toolOf = useMemo(() => new Map((tools ?? []).map((x) => [x.id, x])), [tools]);
  if (!list.length) return null;
  const row = (a: CcSubagent) => {
    const live = a.state === "running";
    const end = a.endedAt ? Date.parse(a.endedAt) : now;
    const took = durationText(end - Date.parse(a.startedAt));
    const tool = live ? toolLine(toolOf.get(a.id)) : null;
    return (
      <li key={a.id} className={`ccs-pn__row${live ? " ccs-pn__row--live" : " ccs-pn__row--done"}`}>
        <span className="ccs-pn__when" role="img" aria-label={live ? t("session.sidePanelRunning") : t("session.sidePanelEnded")}>
          {live ? <Spin /> : t("session.sidePanelEndMark")}
        </span>
        <span className="ccs-pn__body">
          <span className="ccs-pn__title">
            {a.description || a.type || t("session.sidePanelSubagent")}
            {a.type && a.description && (
              <code className={`ccs-pn__kind${BUILTIN_AGENTS.has(a.type) ? "" : " ccs-pn__kind--custom"}`} title={t("session.sidePanelKind", { type: a.type })}>
                {a.type}
              </code>
            )}
          </span>
          <span
            className="ccs-pn__note"
            title={a.endedAt ? t("session.sidePanelStartedEnded", { start: new Date(a.startedAt).toLocaleString(dateLocale()), end: new Date(a.endedAt).toLocaleString(dateLocale()) }) : t("session.sidePanelStartedAt", { start: new Date(a.startedAt).toLocaleString(dateLocale()) })}
          >
            {live ? (tool ? t("session.sidePanelNowTool", { tool, d: took }) : t("session.sidePanelFor", { d: took })) : t("session.sidePanelTook", { d: took })}
          </span>
        </span>
      </li>
    );
  };
  return (
    <Chapter
      small
      title={t("session.sidePanelSubagents")}
      meta={running.length ? t("session.sidePanelSubRunning", { count: running.length }) : t("session.sidePanelSubAllDone", { n: done.length })}
      className="ccs-pn"
      {...(done.length ? { link: { label: showDone ? t("session.sidePanelHideDone") : t("session.sidePanelShowDone", { n: done.length }), onClick: () => setShowDone((v) => !v) } } : {})}
    >
      {(running.length > 0 || showDone) && (
        <ul className="ccs-pn__rows">
          {running.map(row)}
          {showDone && done.map(row)}
        </ul>
      )}
    </Chapter>
  );
}

/** 흐름 기록을 패널에 이만큼(최근 것) */
export const FLOW_SHOWN = 5;
/** 바뀐 파일 칩 수(넘으면 「외 N개」) */
export const FILE_CHIPS = 3;

/** 흐름 기록 시각: 오늘이면 「12:20」, 아니면 「10/31 12:20」 */
export function flowTime(iso: string, now: number): string {
  const d = new Date(iso);
  const t = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const n = new Date(now);
  return d.toDateString() === n.toDateString() ? t : `${d.getMonth() + 1}/${d.getDate()} ${t}`;
}

/** 흐름 기록 읽기 결과: 읽는 중 · 옛 core(404 — 칸 숨김) · 기록 */
export type Timeline = { kind: "loading" } | { kind: "missing" } | { kind: "ok"; items: CcTimelineItem[] };

/**
 * 「지금까지의 흐름」 읽기(G6): 켜져 있는 동안(패널이 보일 때) 세션 갱신(stateAt)마다, 그리고 30초마다 다시 읽는다.
 * 404(옛 core)면 그만 묻는다. 다른 실패는 지난 값을 둔 채 다음 차례에 다시.
 */
export const TIMELINE_POLL_MS = 30_000;
export function useTimeline(host: string, sessionId: string, enabled: boolean, stateAt: string | undefined): Timeline {
  const [tl, setTl] = useState<Timeline>({ kind: "loading" });
  useEffect(() => setTl({ kind: "loading" }), [host, sessionId]);
  const missing = tl.kind === "missing";
  useEffect(() => {
    if (!enabled || missing) return;
    let alive = true;
    const read = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      api
        .ccTimeline(host, sessionId)
        .then((r) => alive && setTl({ kind: "ok", items: Array.isArray(r.items) ? r.items : [] }))
        .catch((e: unknown) => {
          if (alive && e instanceof NotFoundError) setTl({ kind: "missing" });
        });
    };
    read();
    const t = setInterval(read, TIMELINE_POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [host, sessionId, enabled, missing, stateAt]);
  return tl;
}

/** ④ 지금까지의 흐름 + 바뀐 파일 칩. 맨 아래가 지금(작업 중이면 지금 한 줄, 아니면 마지막 기록에 표시). 옛 core(404)면 바뀐 파일만 */
export function FlowCard({ timeline, files, s, now }: { timeline: Timeline; files: string[]; s: CcSession; now: number }) {
  const t = useT();
  const ok = timeline.kind === "ok";
  const items = ok ? timeline.items.slice(-FLOW_SHOWN) : [];
  const nowLine = ok && s.state === "working" ? (taskLineOf(s) ?? t("session.sidePanelWorking")) : null;
  const showList = items.length > 0 || nowLine !== null;
  if (!ok && !files.length) return null;
  const chips = files.slice(0, FILE_CHIPS);
  return (
    <Chapter small title={ok ? t("session.sidePanelFlow") : t("session.sidePanelChangedFiles")} meta={ok ? t("session.sidePanelFlowMeta") : undefined} className="ccs-pn ccs-pn--flow">
      {showList ? (
        <ol className="ccs-pn__rows">
          {items.map((it, i) => {
            const last = i === items.length - 1 && nowLine === null;
            return (
              <li key={`${it.at}-${i}`} className={`ccs-pn__row${last ? " ccs-pn__row--now" : ""}`}>
                <time className="ccs-pn__when" dateTime={it.at} title={new Date(it.at).toLocaleString(dateLocale())}>
                  {/* 날짜가 붙으면 두 줄: 한 줄로 두면 칸(44px)을 넘어 구슬 밑으로 들어간다 */}
                  {flowTime(it.at, now)
                    .split(" ")
                    .map((x) => (
                      <span key={x} className="ccs-pn__whenline">
                        {x}
                      </span>
                    ))}
                </time>
                <span className="ccs-pn__body">
                  <span className="ccs-pn__title">{it.title}</span>
                  {it.detail && <span className="ccs-pn__note">{it.detail}</span>}
                </span>
              </li>
            );
          })}
          {nowLine !== null && (
            <li className="ccs-pn__row ccs-pn__row--now">
              <span className="ccs-pn__when">{t("session.sidePanelNow")}</span>
              <span className="ccs-pn__body">
                <span className="ccs-pn__title">{nowLine}</span>
                <span className="ccs-pn__note">{t("session.sidePanelFor", { d: durationText(now - Date.parse(s.stateAt)) })}</span>
              </span>
            </li>
          )}
        </ol>
      ) : ok ? (
        <p className="ccs-pn__empty t-caption">{t("session.sidePanelFlowEmpty")}</p>
      ) : null}
      {chips.length > 0 && (
        <p className="ccs-pn__files" aria-label={t("session.sidePanelChangedFilesN", { n: files.length })}>
          {chips.map((f, i) => (
            <span key={f} className="ccs-pn__file" title={f}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              {baseName(f)}
            </span>
          ))}
          {files.length > chips.length && <span className="ccs-pn__file ccs-pn__file--more">{t("session.sidePanelMoreN", { n: files.length - chips.length })}</span>}
        </p>
      )}
    </Chapter>
  );
}

/** 현재 상태 카드에 보일 진행 중 제목 수 */
export const CURRENT_TITLES = 3;
/** 요약 줄 수 */
export const SUMMARY_LINES = 3;

export interface CurrentView {
  name: string;
  /** 문서 고친 시각(mtime) */
  at: string | null;
  stale: boolean;
  /** 요약(서버 summary → 문서 `## 요약` 칸 → HANDOFF 제목·첫 문단) */
  summary: string[];
  summarySource: "doc" | "haiku" | null;
  /** 진행 중 제목(최대 3)과 옆 한마디(「- 지금:」 줄) */
  doing: { title: string; note: string | null }[];
  /** 진행 중 전체 수 */
  doingCount: number;
  ask: number;
  asks: AskItem[];
}

/** 문서 `## 요약` 칸(맨 위 2~3줄 — 규칙 G9) → 줄들(목록 기호·꾸밈 뺌, 최대 3) */
export function summaryLinesOf(text: string): string[] {
  const sec = mdSections(text).find((x) => x.level === 2 && headingIs(x.title, "요약")); // i18n-ignore — CURRENT.md 칸 이름(문서 꼴)
  if (!sec) return [];
  return sec.lines
    .map((l) => plain(l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")).trim())
    .filter((l) => l && !/^<!--/.test(l))
    .slice(0, SUMMARY_LINES);
}

const TITLE_MAX = 60;
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t);

/**
 * 「진행 중」 일 제목: 새 꼴은 `### 이름 · 단계`(아래 「- 지금: …」 줄이 옆 한마디, 없으면 단계), 옛 꼴은 `- 제목(…): …` 의 괄호·쌍점 앞.
 * 진행 중 칸(2단계 머리글) 몸통과, 다음 2단계 머리글 전까지의 3단계 머리글.
 */
export function doingTitles(text: string): { title: string; note: string | null }[] {
  const secs = mdSections(text);
  const i = secs.findIndex((x) => x.level === 2 && headingIs(x.title, ...SECTION_NAMES.current.doing));
  if (i < 0) return [];
  const out: { title: string; note: string | null }[] = [];
  for (const l of secs[i]!.lines) {
    const m = /^[-*+]\s+(.*)$/.exec(l);
    if (!m) continue;
    const t = plain(m[1]!);
    const cut = t.search(/[(（:：]/);
    const title = (cut > 0 ? t.slice(0, cut) : t).trim();
    if (title && !/^\(?없음\)?[.。]?$/.test(title)) out.push({ title: clip(title, TITLE_MAX), note: null });
  }
  for (let j = i + 1; j < secs.length && secs[j]!.level > 2; j++) {
    const s = secs[j]!;
    if (s.level !== 3) continue;
    const [name, ...stage] = plain(s.title).split(/\s+·\s+/);
    const nowLine = s.lines.map((l) => /^\s*[-*+]\s+지금\s*[:：]\s*(.+)$/.exec(l)?.[1]).find((x): x is string => !!x);
    out.push({ title: clip((name ?? s.title).trim(), TITLE_MAX), note: nowLine ? plain(nowLine) : stage.join(", ") || null });
  }
  return out;
}

/** 현재 상태 카드에 보일 것(순수 — 시험) */
export function currentView(doc: Pick<CcStatusDoc, "path" | "text" | "mtime">, summary: CcStatusSummary | null | undefined, now: number): CurrentView {
  const name = baseName(doc.path);
  const at = doc.mtime || null;
  const served = (summary?.lines ?? []).map((l) => l.trim()).filter(Boolean).slice(0, SUMMARY_LINES);
  if (name === "CURRENT.md") {
    const cur = parseCurrent(doc.text, now);
    const askCard = cur?.cards.find((c) => c.key === "ask");
    const fromDoc = served.length ? [] : summaryLinesOf(doc.text);
    const all = doingTitles(doc.text);
    return {
      name,
      at,
      stale: cur?.stale ?? false,
      summary: served.length ? served : fromDoc,
      summarySource: served.length ? (summary?.source ?? null) : fromDoc.length ? "doc" : null,
      doing: all.slice(0, CURRENT_TITLES),
      doingCount: all.length,
      ask: cur?.askCount ?? 0,
      asks: askCard ? askItems(askCard.body) : [],
    };
  }
  const title = docTitle(doc.text);
  const first = firstParagraph(doc.text.split("\n").filter((l) => !/^#\s/.test(l)));
  const lines = served.length ? served : [title, first ? plain(first).slice(0, 200) : null].filter((x): x is string => !!x).slice(0, SUMMARY_LINES);
  return { name, at, stale: false, summary: lines, summarySource: served.length ? (summary?.source ?? null) : null, doing: [], doingCount: 0, ask: 0, asks: [] };
}

/**
 * ⑤ 현재 상태 카드(G8): 요약 3줄까지 + 진행 중 제목(최대 3) + 답할 것 수 + 「전체 보기」. 1232px 창 패널에서 260px 안에 들게 짰다.
 * 문서가 없거나 옛 relay·끊김이면 숨긴다. 세션 갱신(refreshKey)마다 다시 읽는다.
 */
export function CurrentCard({
  host,
  sessionId,
  refreshKey,
  now,
  s,
  onError,
}: {
  host: string;
  sessionId: string;
  refreshKey: number;
  now: number;
  /** 이 세션(답 보내기 가능 여부) — 모르면 undefined */
  s: CcSession | null | undefined;
  onError: (e: unknown) => void;
}) {
  const [got, setGot] = useState<{ doc: CcStatusDoc; summary: CcStatusSummary | null } | null>(null);
  const [answering, setAnswering] = useState(false);
  useEffect(() => {
    let alive = true;
    api
      .ccStatusDoc(host, sessionId)
      // 문서 없음(doc: null)·409(옛 relay·폴더 밖 링크)·끊김: 칸을 숨긴다. summary 는 응답 맨 위 칸(계약), 혹시 doc 안에 와도 받는다
      .then((r) => alive && setGot(r.doc ? { doc: r.doc, summary: r.summary ?? (r.doc as CcStatusDoc & { summary?: CcStatusSummary | null }).summary ?? null } : null))
      .catch(() => alive && setGot(null));
    return () => {
      alive = false;
    };
  }, [host, sessionId, refreshKey]);
  const view = useMemo(() => (got ? currentView(got.doc, got.summary, now) : null), [got, now]);
  if (!got || !view) return null;
  return (
    <CurrentCardView
      view={view}
      path={got.doc.path}
      href={filesHash(host, sessionId, view.name)}
      truncated={!!got.doc.truncated}
      now={now}
      onAnswer={view.asks.length > 0 ? () => setAnswering(true) : null}
      sheet={<AskSheet open={answering} onClose={() => setAnswering(false)} s={s} asks={view.asks} docName={view.name} onError={onError} />}
    />
  );
}

/** 현재 상태 카드 모양(시험이 바로 그린다) */
export function CurrentCardView({
  view,
  path,
  href,
  truncated = false,
  now,
  onAnswer,
  sheet,
}: {
  view: CurrentView;
  path: string;
  href: string;
  truncated?: boolean;
  now: number;
  onAnswer: (() => void) | null;
  sheet?: ReactNode;
}) {
  const t = useT();
  const more = view.doingCount - view.doing.length;
  const meta = [view.name, view.stale ? t("session.sidePanelStale") : view.at ? t("session.sidePanelUpdated", { ago: ago(view.at, now) }) : ""].filter(Boolean).join(" · ");
  return (
    <Chapter
      small
      title={t("session.sidePanelCurrent")}
      meta={<span title={shortPath(path)}>{meta}</span>}
      className={`ccs-pn ccs-pn--current${view.stale ? " ccs-pn--stale" : ""}`}
      link={{ label: more > 0 ? t("session.sidePanelViewAllMore", { n: more }) : t("session.sidePanelViewAll"), href }}
    >
      {view.summary.length > 0 && (
        <p className="ccs-current__sum" title={view.summarySource === "haiku" ? t("session.sidePanelHaikuSummary") : undefined}>
          {view.summary.join(" ")}
        </p>
      )}
      {view.doing.length > 0 && (
        <ul className="ccs-current__doing" aria-label={t("session.sidePanelDoingN", { n: view.doingCount })}>
          {view.doing.map((d, i) => (
            <li key={i} className={`ccs-current__row${i === 0 ? " ccs-current__row--lead" : ""}`}>
              <span className="ccs-current__rt">{d.title}</span>
              {d.note && <span className="ccs-current__note">{d.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {view.summary.length === 0 && view.doing.length === 0 && <p className="ccs-pn__empty t-caption">{t("session.sidePanelNothingDoing")}</p>}
      {truncated && <p className="ccs-pn__empty t-caption">{t("session.sidePanelTruncated")}</p>}
      {view.ask > 0 && (
        <p className="ccs-current__ask">
          {onAnswer ? <WordLink seal label={t("session.sidePanelToAnswer", { n: view.ask })} onClick={onAnswer} /> : <span className="ccs-current__ask-text">{t("session.sidePanelToAnswer", { n: view.ask })}</span>}
        </p>
      )}
      {sheet}
    </Chapter>
  );
}

/** 세션 장 이름 줄: 「워크스페이스 / 세션 이름」 글 한 줄(구분 빗금 하나). 둘이 같거나 하나뿐이면 하나만 */
export function infoName(s: CcSession): string {
  const ws = workspaceName(s);
  const own = sessionOwnName(s);
  if (!ws) return own || s.sessionId.slice(0, 8) || tr("session.sidePanelSession");
  return own && own.toLowerCase() !== ws.toLowerCase() ? `${ws} / ${own}` : ws;
}

/** 세션 — 이름·호스트·폴더·브랜치·pane·컨텍스트·시각·ID. 접지 않는다(늘 펼친 줄) */
export function InfoCard({ s, now }: { s: CcSession; now: number }) {
  const t = useT();
  const full = (iso: string) => new Date(iso).toLocaleString(dateLocale());
  return (
    <Chapter small title={t("session.sidePanelSession")} className="ccs-pn ccs-pn--info">
      <dl className="ccs-info">
        <dt>{t("session.sidePanelInfoState")}</dt>
        <dd>{STATE_WORD[displayState(s, now)]}</dd>
        <dt>{t("session.sidePanelInfoName")}</dt>
        <dd>{infoName(s)}</dd>
        {s.name && s.title && s.title !== s.name && (
          <>
            <dt>{t("session.sidePanelInfoTermTitle")}</dt>
            <dd>{s.title}</dd>
          </>
        )}
        <dt>{t("session.sidePanelInfoHost")}</dt>
        <dd>
          {s.host}
          {!s.hostConnected && <span className="ccs-info__warn">{t("session.sidePanelInfoDisconnected")}</span>}
        </dd>
        <dt>{t("session.sidePanelInfoFolder")}</dt>
        <dd className="ccs-info__mono">{s.cwd ? shortPath(s.cwd) : "-"}</dd>
        {s.branch && (
          <>
            <dt>{t("session.sidePanelInfoBranch")}</dt>
            <dd className="ccs-info__mono">{s.branch}</dd>
          </>
        )}
        <dt>{t("session.sidePanelInfoPane")}</dt>
        <dd className="ccs-info__mono">{s.viaHerdr && s.pane ? s.pane : !s.viaHerdr ? t("session.sidePanelInfoNoPaneWhy", { why: viewOnlyWhy() }) : t("session.sidePanelInfoNoPane")}</dd>
        {s.ctx && s.state !== "ended" && (
          <>
            <dt>{t("session.sidePanelInfoCtx")}</dt>
            <dd>{Math.round(s.ctx.percent)}%</dd>
          </>
        )}
        <dt>{t("session.sidePanelInfoStarted")}</dt>
        <dd title={full(s.startedAt)}>{ago(s.startedAt, now)}</dd>
        <dt>{t("session.sidePanelInfoLastActive")}</dt>
        <dd title={full(s.updatedAt)}>{ago(s.updatedAt, now)}</dd>
        {s.endedAt && (
          <>
            <dt>{t("session.sidePanelEnded")}</dt>
            <dd title={full(s.endedAt)}>{ago(s.endedAt, now)}</dd>
          </>
        )}
        <dt>{t("session.sidePanelInfoId")}</dt>
        <dd className="ccs-info__mono ccs-info__id">{s.sessionId}</dd>
      </dl>
    </Chapter>
  );
}

// 세션 화면 오른쪽 패널 — 한 흐름(2026-11-01 시안 패널 A, research/2026-11-01-cc-화면-다시/계획.md G5):
// ① 「지금」 카드(진한 바탕: 상태 · 경과 · 컨텍스트% · 지금 한 줄 · 마지막 지시 한 줄) ② 기다리는 카드 띠(「답하기」 → 그 카드)
// ③ 서브 에이전트(실행 중: 설명 · 종류 · 경과 · 지금 도구 / 끝난 것은 접힘) ④ 「지금까지의 흐름」(Stop 마다 haiku 기록 최근 5개 + 바뀐 파일 칩)
// ⑤ 현재 상태(CURRENT.md 요약 + 진행 중 제목 3개 + 답할 것 + 전체 보기) ⑥ 세션 정보(접힘). 「모모에게 요약」 단추는 없앴다(흐름이 늘 자동).
// 값이 없는 칸은 숨긴다(계약의 새 칸은 모두 선택 — 옛 core·relay 면 그 칸만 빠진다).
// ≥1100px 은 오른쪽 칸, 900~1099px 는 대화 위로 접어 올리고, <900 은 ⓘ 로 펼친다(session-view.tsx).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { docTitle, firstParagraph, headingIs, mdSections, SECTION_NAMES } from "@otto/shared/cc-docs";
import { api, NotFoundError, type Approval, type CcLiveSubagent, type CcSession, type CcStatusDoc, type CcStatusSummary, type CcSubagent, type CcTimelineItem } from "../api.ts";
import { briefTitle, collapsedLine } from "../approvals.tsx";
import { ago, SessionLabel, shortPath, VIEW_ONLY_WHY } from "../sessions.tsx";
import { Badge, Card, Icon, StateBadge, stateLabel } from "../ui/index.ts";
import { durationText } from "./activity.ts";
import { displayState, taskLineOf } from "./list-model.ts";
import { promptSourceLabel, promptView } from "@otto/shared/cc-prompt";
import { baseName } from "./turns.ts";
import { ProjectIcon } from "./project-icon.tsx";
import { sessionDisplayName, sessionOwnName, workspaceName } from "@otto/shared/workspace";
import { askItems, parseCurrent, plain, type AskItem } from "./docs-model.ts";
import { AskSheet } from "./ask-sheet.tsx";
import { docsHash } from "../nav.ts";

const BUILTIN_AGENTS = new Set(["general-purpose", "Explore", "Plan", "statusline-setup", "output-style-setup"]);

/** 도는 고리(작업 중 표시 — 움직임 줄이기면 멈춤) */
export function Spin({ size = 13 }: { size?: number }) {
  return (
    <svg className="ccs-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-9-9" />
    </svg>
  );
}

/** 한 줄로(줄바꿈·연속 빈칸을 하나로) */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** 지시 줄을 처음에 보이는 길이 — 넘으면 「더 보기」로 다 보인다(말줄임으로 숨기지 않는다) */
export const PROMPT_PEEK = 280;

/**
 * 방 정보 머리: 대표 이미지 · 세션 이름, 프로젝트 — 정보 탭 맨 위 한 줄.
 * 리디자인 7(12-03 「오른쪽 패널에서도 쓸데없는 프로필 사진 영역이 너무 많이 차지한다」): 56px 글자 얼굴과 가운데 세로 쌓기를 없앴다.
 */
export function RoomHead({ s }: { s: CcSession }) {
  const project = workspaceName(s);
  return (
    <header className="ccs-room">
      <ProjectIcon s={s} className="pico--room" />
      {/* 프로젝트는 옆에 따로 있어 세션 자체의 이름만(없으면 보이는 이름 그대로) */}
      <h2 className="ccs-room__name">{sessionOwnName(s) || sessionDisplayName(s)}</h2>
      <p className="ccs-room__project">{project}</p>
    </header>
  );
}

/** ① 「지금」 카드 — 밝은 연보라 바탕(11-01 「색이 너무 튄다, 글자도 크게 안 해도 돼, … 으로 줄이지 마」) */
export function NowCard({ s, now }: { s: CcSession; now: number }) {
  const [full, setFull] = useState(false);
  const view = s.lastPrompt ? promptView(s.lastPrompt) : null;
  const src = view ? promptSourceLabel(view) : null;
  const long = !!view && view.text.length > PROMPT_PEEK;
  const d = displayState(s, now);
  const working = s.state === "working";
  const since = working ? durationText(now - Date.parse(s.stateAt)) : ago(s.stateAt, now);
  const ctx = s.ctx && s.state !== "ended" ? Math.round(s.ctx.percent) : null;
  const line = taskLineOf(s);
  return (
    <section className={`ccs-now${working ? " ccs-now--working" : ""}`} aria-label="지금">
      <div className="ccs-now__top">
        {working ? <Spin /> : <span className={`ui-sdot st-${d}`} aria-hidden="true" />}
        <span className="ccs-now__state">
          {working ? "일하는 중" : stateLabel(d)}, {since}
        </span>
        {ctx !== null && <span className="ccs-now__ctx">컨텍스트 {ctx}%</span>}
      </div>
      <p className="ccs-now__line">{line ?? (working ? "일하는 중" : "아직 지시가 없습니다")}</p>
      {view && view.text && (
        <div className="ccs-now__prompt">
          <span className="ccs-now__src">{src ?? "지시"}</span>
          <p className="ccs-now__ptext">{long && !full ? `${view.text.slice(0, PROMPT_PEEK)} …` : view.text}</p>
          {long && (
            <button type="button" className="ccs-now__more" aria-expanded={full} onClick={() => setFull((v) => !v)}>
              {full ? "접기" : `더 보기 (${view.text.length.toLocaleString()}자)`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const hasQuestions = (a: Approval) => Array.isArray((a.payload as { questions?: unknown } | undefined)?.questions);

/** 띠 제목: 질문만이면 「질문 n개」, 허용 요청만이면 「허용 요청 n개」, 섞이면 「카드 n개」 */
export function waitLabel(cards: Approval[]): string {
  const ask = cards.filter(hasQuestions).length;
  const kind = ask === cards.length ? "질문" : ask === 0 ? "허용 요청" : "카드";
  return `${kind} ${cards.length}개가 답을 기다림`;
}

/** 첫 카드 한 줄: 질문 글(질문 카드) · 「허용 요청 · 도구」(권한 카드) */
export function waitPeek(a: Approval): string {
  const qs = (a.payload as { questions?: { question: string }[] } | undefined)?.questions;
  if (Array.isArray(qs) && qs.length) {
    const b = briefTitle(a);
    return b.questionInTitle ? b.title : oneLine(qs[0]!.question);
  }
  return collapsedLine(a).title;
}

/** ② 기다리는 카드 띠: 누르면 카드를 펼친다 */
export function WaitBand({ cards, onAnswer }: { cards: Approval[]; onAnswer: () => void }) {
  if (!cards.length) return null;
  return (
    <button type="button" className="ccs-waitband" onClick={onAnswer} aria-label={`${waitLabel(cards)} — 답하기`}>
      <span className="ccs-waitband__mark" aria-hidden="true">
        ?
      </span>
      <span className="ccs-waitband__text">
        <span className="ccs-waitband__title">{waitLabel(cards)}</span>
        <span className="ccs-waitband__peek">{waitPeek(cards[0]!)}</span>
      </span>
      <span className="ccs-waitband__go">답하기</span>
    </button>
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
  const [now, setNow] = useState(Date.now());
  const [showDone, setShowDone] = useState(false);
  const list = subagents ?? [];
  const { running, done } = orderSubagents(list);
  useEffect(() => {
    if (!running.length) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running.length]);
  const toolOf = useMemo(() => new Map((tools ?? []).map((t) => [t.id, t])), [tools]);
  if (!list.length) return null;
  const row = (a: CcSubagent) => {
    const live = a.state === "running";
    const end = a.endedAt ? Date.parse(a.endedAt) : now;
    const took = durationText(end - Date.parse(a.startedAt));
    const tool = live ? toolLine(toolOf.get(a.id)) : null;
    return (
      <li key={a.id} className={`ccs-agent${live ? "" : " ccs-agent--done"}`}>
        <span className={`ccs-agent__mark${live ? " ccs-agent__mark--live" : ""}`} role="img" aria-label={live ? "실행 중" : "끝남"} title={live ? "실행 중" : "끝남"}>
          {live ? <Spin size={14} /> : <Icon name="checkCircle" size={15} />}
        </span>
        <span className="ccs-agent__main">
          <span className="ccs-agent__top">
            {a.description && <span className="ccs-agent__desc">{a.description}</span>}
            {a.type && (
              <code className={`ccs-agent__type${BUILTIN_AGENTS.has(a.type) ? "" : " ccs-agent__type--custom"}`} title={`종류: ${a.type}`}>
                {a.type}
              </code>
            )}
          </span>
          <span
            className={`ccs-agent__time${live ? " ccs-agent__time--live" : ""}`}
            title={a.endedAt ? `${new Date(a.startedAt).toLocaleString("ko-KR")} 시작, ${new Date(a.endedAt).toLocaleString("ko-KR")} 끝남` : `시작 ${new Date(a.startedAt).toLocaleString("ko-KR")}`}
          >
            {live ? (tool ? `지금, ${tool}, ${took}째` : `${took}째`) : `${took} 걸림`}
          </span>
        </span>
      </li>
    );
  };
  return (
    <Card
      as="section"
      className="ccs-side-card"
      title="서브 에이전트"
      icon="bot"
      actions={running.length ? <span className="ccs-side-card__note tone-text-blue">{running.length}개 일하는 중</span> : <span className="ccs-side-card__note">모두 끝남, {done.length}</span>}
    >
      <ul className="ccs-agents">
        {running.map(row)}
        {done.length > 0 && (
          <li className={`ccs-agents__sep${running.length ? "" : " ccs-agents__sep--top"}`}>
            <button type="button" className="ccs-agents__fold" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
              <Icon name={showDone ? "chevronDown" : "chevronRight"} size={14} />
              끝난 것 {done.length}개 {showDone ? "접기" : "보기"}
            </button>
          </li>
        )}
        {showDone && done.map(row)}
      </ul>
    </Card>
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
  const ok = timeline.kind === "ok";
  const items = ok ? timeline.items.slice(-FLOW_SHOWN) : [];
  const nowLine = ok && s.state === "working" ? (taskLineOf(s) ?? "일하는 중") : null;
  const showList = items.length > 0 || nowLine !== null;
  if (!ok && !files.length) return null;
  const chips = files.slice(0, FILE_CHIPS);
  return (
    <section className="ui-card ccs-side-card ccs-flow" aria-label={ok ? "지금까지의 흐름" : "바뀐 파일"}>
      <div className="ccs-flow__head">
        <h3 className="ccs-flow__title">{ok ? "지금까지의 흐름" : "바뀐 파일"}</h3>
        {ok && <span className="ccs-flow__note">자동 요약, 턴마다</span>}
      </div>
      {showList ? (
        <ol className="ccs-flow__list">
          {items.map((it, i) => {
            const last = i === items.length - 1 && nowLine === null;
            return (
              <li key={`${it.at}-${i}`} className={`ccs-flow__item${last ? " ccs-flow__item--now" : ""}`}>
                <span className="ccs-flow__rail" aria-hidden="true">
                  <span className="ccs-flow__dot" />
                </span>
                <span className="ccs-flow__text">
                  <b className="ccs-flow__t">{it.title}</b>
                  <span className="ccs-flow__d">
                    <time dateTime={it.at} title={new Date(it.at).toLocaleString("ko-KR")}>
                      {flowTime(it.at, now)}
                    </time>
                    {it.detail ? `, ${it.detail}` : ""}
                  </span>
                </span>
              </li>
            );
          })}
          {nowLine !== null && (
            <li className="ccs-flow__item ccs-flow__item--now">
              <span className="ccs-flow__rail" aria-hidden="true">
                <span className="ccs-flow__dot" />
              </span>
              <span className="ccs-flow__text">
                <b className="ccs-flow__t">{nowLine}</b>
                <span className="ccs-flow__d">지금, {durationText(now - Date.parse(s.stateAt))}째</span>
              </span>
            </li>
          )}
        </ol>
      ) : ok ? (
        <p className="ccs-side-empty">턴이 끝날 때마다 여기에 한 줄씩 쌓입니다.</p>
      ) : null}
      {chips.length > 0 && (
        <div className="ccs-flow__files" aria-label={`바뀐 파일 ${files.length}`}>
          {chips.map((f) => (
            <span key={f} className="ccs-flow__file" title={f}>
              {baseName(f)}
            </span>
          ))}
          {files.length > chips.length && <span className="ccs-flow__file ccs-flow__file--more">외 {files.length - chips.length}개</span>}
        </div>
      )}
    </section>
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
  const sec = mdSections(text).find((x) => x.level === 2 && headingIs(x.title, "요약"));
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
      href={docsHash(host, sessionId, view.name)}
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
  const more = view.doingCount - view.doing.length;
  return (
    <section className="ui-card ccs-side-card ccs-current" aria-label="현재 상태">
      <div className="ccs-current__head">
        <h3 className="ccs-current__title">현재 상태</h3>
        <span className="ccs-current__name" title={shortPath(path)}>
          {view.name}
        </span>
        {view.stale ? (
          <Badge tone="amber">오래됨</Badge>
        ) : (
          view.at && (
            <span className="ccs-current__date" title={new Date(view.at).toLocaleString("ko-KR")}>
              {ago(view.at, now)} 갱신
            </span>
          )
        )}
      </div>
      {view.summary.length > 0 && (
        <p className="ccs-current__sum" title={view.summarySource === "haiku" ? "문서에 요약 칸이 없어 OTTO 가 만든 요약" : undefined}>
          {view.summary.join(" ")}
        </p>
      )}
      {view.doing.length > 0 && (
        <ul className="ccs-current__doing" aria-label={`진행 중 ${view.doingCount}`}>
          {view.doing.map((d, i) => (
            <li key={i} className="ccs-current__row">
              <span className={`ccs-current__dot${i === 0 ? " ccs-current__dot--lead" : ""}`} aria-hidden="true" />
              <span className="ccs-current__rt">{d.title}</span>
              {d.note && <span className="ccs-current__note">{d.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {view.summary.length === 0 && view.doing.length === 0 && <p className="ccs-current__empty">진행 중인 일이 없습니다</p>}
      {truncated && <p className="ccs-doc__cut">… (200KB 를 넘어 앞부분만 읽음)</p>}
      <div className="ccs-current__foot">
        {view.ask > 0 &&
          (onAnswer ? (
            <button type="button" className="ccs-current__ask" onClick={onAnswer}>
              답할 것 {view.ask}개
            </button>
          ) : (
            <span className="ccs-current__ask ccs-current__ask--text">답할 것 {view.ask}개</span>
          ))}
        <a className="ccs-current__link" href={href}>
          전체 보기{more > 0 ? `, 진행 중 외 ${more}개` : ""}
          <Icon name="chevronRight" size={14} />
        </a>
      </div>
      {sheet}
    </section>
  );
}

/** ⑥ 세션 정보(접힘 — 머리를 누르면 펼침) */
export function InfoCard({ s, now, defaultOpen = false }: { s: CcSession; now: number; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const full = (iso: string) => new Date(iso).toLocaleString("ko-KR");
  return (
    <section className="ui-card ccs-side-card ccs-info-card" aria-label="세션 정보">
      <button type="button" className="ccs-info-card__head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="info" size={15} />
        <span className="ccs-info-card__title">세션 정보</span>
        <Icon name={open ? "chevronUp" : "chevronDown"} size={15} />
      </button>
      {open && (
        <dl className="ccs-info">
          <dt>상태</dt>
          <dd>
            <StateBadge state={displayState(s, now)} />
          </dd>
          <dt>이름</dt>
          <dd>
            <SessionLabel s={s} />
          </dd>
          {s.name && s.title && s.title !== s.name && (
            <>
              <dt>터미널 제목</dt>
              <dd>{s.title}</dd>
            </>
          )}
          <dt>호스트</dt>
          <dd>
            {s.host}
            {!s.hostConnected && <Badge tone="amber">연결 끊김</Badge>}
          </dd>
          <dt>폴더</dt>
          <dd className="ccs-info__mono">{s.cwd ? shortPath(s.cwd) : "-"}</dd>
          {s.branch && (
            <>
              <dt>브랜치</dt>
              <dd className="ccs-info__mono">{s.branch}</dd>
            </>
          )}
          <dt>pane</dt>
          <dd className="ccs-info__mono">{s.viaHerdr && s.pane ? s.pane : !s.viaHerdr ? `없음 — ${VIEW_ONLY_WHY}` : "없음 (herdr 밖, 보기 전용)"}</dd>
          {s.ctx && s.state !== "ended" && (
            <>
              <dt>컨텍스트</dt>
              <dd>{Math.round(s.ctx.percent)}%</dd>
            </>
          )}
          <dt>시작</dt>
          <dd title={full(s.startedAt)}>{ago(s.startedAt, now)}</dd>
          <dt>마지막 활동</dt>
          <dd title={full(s.updatedAt)}>{ago(s.updatedAt, now)}</dd>
          {s.endedAt && (
            <>
              <dt>끝남</dt>
              <dd title={full(s.endedAt)}>{ago(s.endedAt, now)}</dd>
            </>
          )}
          <dt>세션 ID</dt>
          <dd className="ccs-info__mono ccs-info__id">{s.sessionId}</dd>
        </dl>
      )}
    </section>
  );
}

// 대화 정리(docs/insights.md): G2 대화·회의 목록 #/heard/talks?all=1(기간 칩·날짜 고르기·찾기·더 보기)와 상세 #/heard/talks/<번호>(예전 #/now/talks…).
// 상세 = 한 줄 요약 · 핵심 내용 · 결정한 것 · 할 일·약속(→ 할 일로 올리기 = Google 할 일 승인 카드만) · 나온 질문과 답 · 안경 힌트 · 원문.
// 항목마다 근거(시각 + 원문 발췌) → 누르면 원문을 펴고 그 문장으로. 정리 글은 AI 가 쓴 것, 발췌·원문은 받아쓴 글 그대로.
// 폰: 둘 다 깊이 1(한눈에 하위). PC: 왼쪽 목록 + 오른쪽 상세.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, AuthError, ConflictError, type GlanceTalk, type InsightDetail, type InsightHint, type InsightList, type InsightRef } from "./api.ts";
import { talkHash } from "./nav.ts";
import { talkLine, talkWhen } from "./talk-lines.ts";
import { dueText, kindText, SHOWN_LABEL } from "./hints.ts";
import { byDay, countsText, dayLabel, DEFAULT_RANGE, dueShort, insightsNote, RANGES, rangeDates, refTime, todoAction, WHO, type RangeKey } from "./insights.ts";
import { BackButton } from "./tabbar.tsx";
import { Icon } from "./ui/icon.tsx";
import { Skeleton } from "./ui/notice.tsx";
import { Spinner } from "./ui/badge.tsx";

/** 목록 거르기는 앱을 쓰는 동안 기억한다(상세에 갔다 와도 그대로) */
const filters: { range: RangeKey; day: string; q: string } = { range: DEFAULT_RANGE, day: "", q: "" };

const hm = (iso: string, sec = false) =>
  new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", ...(sec ? { second: "2-digit" } : {}), hour12: false });
const kstToday = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
const waitingOf = (t: Pick<GlanceTalk, "state" | "summaryState">) => t.state !== "done" || t.summaryState === "pending";

export function TalksList({ now, selected, bar, onBack, onError }: { now: number; selected: number | null; bar: boolean; onBack: () => void; onError: (e: unknown) => void }) {
  const [range, setRange] = useState<RangeKey>(filters.range);
  const [day, setDay] = useState(filters.day);
  const [input, setInput] = useState(filters.q);
  const [q, setQ] = useState(filters.q);
  const [data, setData] = useState<InsightList | null>(null);
  const [more, setMore] = useState<{ talks: GlanceTalk[]; next: string | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const today = kstToday(now);
  const { from, to } = rangeDates(range, now, day);

  // 찾기는 300ms 쉬면
  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);
  useEffect(() => {
    filters.range = range;
    filters.day = day;
    filters.q = q;
  }, [range, day, q]);

  const talks = [...(data?.talks ?? []), ...(more?.talks ?? [])];
  const waiting = talks.some(waitingOf);
  const load = useCallback(
    () =>
      api
        .insightTalks({ from, to, q })
        .then((r) => {
          setData(r);
          setProblem(null);
        })
        .catch((e) => {
          if (e instanceof AuthError) onError(e);
          else setProblem(e instanceof Error ? e.message : String(e));
        }),
    [from, to, q, onError],
  );
  useEffect(() => {
    setMore(null);
    setData(null);
    void load();
  }, [load]);
  // 요약을 기다리는 것이 있으면 15초, 아니면 1분마다(앞에 보일 때, 더 보기를 안 눌렀을 때)
  useEffect(() => {
    if (more) return;
    const t = setInterval(() => document.visibilityState === "visible" && void load(), waiting ? 15_000 : 60_000);
    return () => clearInterval(t);
  }, [load, waiting, more]);

  const next = more ? more.next : (data?.next ?? null);
  const loadMore = () => {
    if (!next) return;
    setLoadingMore(true);
    api
      .insightTalks({ from, to, q, before: next })
      .then((r) => setMore((m) => ({ talks: [...(m?.talks ?? []), ...r.talks], next: r.next })))
      .catch((e) => (e instanceof AuthError ? onError(e) : setProblem(e instanceof Error ? e.message : String(e))))
      .finally(() => setLoadingMore(false));
  };

  return (
    <>
      {bar && (
        <header className="topbar topbar--session">
          <BackButton onBack={onBack} />
          <h1 className="topbar__title">대화 정리</h1>
          <span />
        </header>
      )}
      <div className="page talks">
        <div className="nowv__column talks__column">
          <div className="talks__tools">
            <input
              className="ccv__search"
              type="search"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="찾기 — 요약·항목·원문에서"
              aria-label="대화 찾기"
              maxLength={50}
            />
            <div className="chips" role="group" aria-label="기간">
              {RANGES.map((r) => (
                <button key={r.key} className={`chip ${range === r.key ? "chip--on" : ""}`} aria-pressed={range === r.key} onClick={() => setRange(r.key)}>
                  {r.label}
                </button>
              ))}
              <label className={`chip talks__day ${range === "day" ? "chip--on" : ""}`}>
                {range === "day" && day ? dueShort(day) : "날짜"}
                <input
                  type="date"
                  value={range === "day" ? day : ""}
                  min={data?.minDate}
                  max={today}
                  aria-label="하루 고르기"
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setDay(e.target.value);
                    setRange("day");
                  }}
                />
              </label>
            </div>
            {data && data.from !== from && <p className="hint">{dueShort(data.minDate)} 앞은 보관 기한(자막 30일)이 지나 없습니다.</p>}
          </div>

          {problem && <p className="page__empty">못 불러왔습니다 — {problem}</p>}
          {!data && !problem && <Skeleton lines={3} height={64} label="대화 정리 불러오는 중" />}
          {data && talks.length === 0 && <p className="page__empty">{q ? `"${q}" 이(가) 든 대화가 없습니다.` : "이 기간에 받아쓴 대화가 없습니다."}</p>}
          {byDay(talks).map((g) => (
            <section key={g.day} aria-label={dayLabel(g.day, now)} className="talks__day-group">
              <h2 className="nowv__h nowv__h--small">{dayLabel(g.day, now)}</h2>
              <div className="stack stack--tight">
                {g.talks.map((t) => (
                  <TalkCard key={t.id} t={t} now={now} selected={selected === t.id} />
                ))}
              </div>
            </section>
          ))}
          {next && (
            <button className="rail__more" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? <Spinner small label="불러오는 중" /> : "더 보기"}
            </button>
          )}
          {data && <p className="hint">G2 대화를 10분 간격으로 묶어 보입니다. 정리는 AI(haiku)가 한 묶음에 한 번 하고, 버림 판단된 소리는 넣지 않습니다.</p>}
        </div>
      </div>
    </>
  );
}

/** 목록·한눈에 카드: 시각 · 한 줄 요약 · 항목 수(또는 찾은 원문) */
export function TalkCard({ t, now, selected = false }: { t: GlanceTalk; now: number; selected?: boolean }) {
  const counts = countsText(t.counts);
  return (
    <a className={`tcard tcard--${t.state} ${selected ? "tcard--on" : ""}`} href={talkHash(t.id)} aria-current={selected ? "page" : undefined}>
      <span className="tcard__when">
        {talkWhen(t, now)}
        {t.conversations > 1 && <span className="tcard__n">, 대화 {t.conversations}개</span>}
      </span>
      <span className={t.summary ? "tcard__sum" : "tcard__sum tcard__sum--dim"}>{talkLine(t)}</span>
      {t.match ? (
        <span className="tcard__meta">
          원문 {hm(t.match.at)} "{t.match.text}"
        </span>
      ) : (
        counts && <span className="tcard__meta">{counts}</span>
      )}
    </a>
  );
}

export function TalkInsightDetail({ id, now, onBack, onError, onApprovalChange }: { id: number; now: number; onBack: () => void; onError: (e: unknown) => void; onApprovalChange: () => void }) {
  const [t, setT] = useState<InsightDetail | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [mark, setMark] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const waiting = !!t && (waitingOf(t) || t.insightsState === "pending");
  const load = useCallback(
    () =>
      api
        .insightTalk(id)
        .then((x) => (setT(x), setProblem(null)))
        .catch((e) => {
          if (e instanceof AuthError) onError(e);
          else setProblem(e instanceof Error ? e.message : String(e));
        }),
    [id, onError],
  );
  useEffect(() => {
    void load();
    // 정리를 기다리는 중이면 15초마다
    const timer = waiting ? setInterval(() => void load(), 15_000) : undefined;
    return () => clearInterval(timer);
  }, [load, waiting]);

  // 근거 › → 원문을 펴고 그 문장으로
  const body = useRef<HTMLDivElement>(null);
  const jump = (segId: number) => {
    setOpen(true);
    setMark(segId);
  };
  useEffect(() => {
    if (!open || mark === null) return;
    body.current?.querySelector(`[data-seg="${mark}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [open, mark]);

  const propose = async (n: number) => {
    setBusy(n);
    setNote(null);
    try {
      await api.proposeTodo(id, n);
      setNote("승인 카드를 올렸습니다 — 한눈에 맨 위 '바로 해야 할 것'에서 승인하면 Google 할 일에 들어갑니다.");
      onApprovalChange();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      void load();
    }
  };

  // 다시 정리 → 서버가 줄에 세우면 pending 이 되어 15초마다 다시 읽는다
  const retry = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      await api.retryTalk(id);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      // 409 = 그새 정리됨 — 다시 읽으면 보인다
      else if (!(e instanceof ConflictError)) setRetryError(e instanceof Error ? e.message : String(e));
    } finally {
      setRetrying(false);
      void load();
    }
  };

  const segs = t?.items.flatMap((c) => c.segments) ?? [];
  const ins = t?.insights ?? null;
  const commit = t?.hints.filter((h) => h.scene === "commitment") ?? [];
  const otherHints = t?.hints.filter((h) => h.scene !== "commitment") ?? [];
  const state = t && insightsNote(t);
  return (
    <>
      <header className="topbar topbar--session">
        <BackButton onBack={onBack} />
        <div className="topbar__title sd__heading">
          <h1 className="sd__title">{t ? `${talkWhen(t, now).split(", ")[0]} 대화` : "대화"}</h1>
        </div>
        <span />
      </header>
      <div className="page tdet">
        <div className="taskd__column">
          {!t && !problem && <Skeleton lines={4} height={28} label="대화 불러오는 중" />}
          {problem && <p className="page__empty">{problem.includes("404") || problem.includes("not_found") ? "이 대화를 찾을 수 없습니다(보관 기한이 지났을 수 있음)." : problem}</p>}
          {t && (
            <>
              <p className="taskd__meta">
                {new Date(t.startedAt).toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" })}, {talkWhen(t, now)}, 대화 {t.conversations}개, {t.segments}문장
              </p>
              <p className={t.summary ? "tdet__sum" : "tdet__sum tdet__sum--dim"}>{talkLine(t)}</p>
              {(t.summary || ins) && <p className="hint">AI 정리, 받아쓴 글에 있는 것만(근거 문장을 누르면 원문), 주변 사람 말이 섞일 수 있습니다.</p>}
              {ins?.truncated && <p className="hint tdet__warn">긴 대화라 가운데 일부는 AI 가 보지 못했습니다 — 원문에서 확인하세요.</p>}
              {state && (
                <p className="hint" role="status">
                  {state.text}
                  {state.retry && (
                    <>
                      {" "}
                      <button className="btn btn--deny btn--small" disabled={retrying} onClick={() => void retry()}>
                        {retrying ? "부르는 중…" : "다시 정리"}
                      </button>
                    </>
                  )}
                  {retryError && <span className="tdet__warn"> 다시 정리 못 함: {retryError}</span>}
                </p>
              )}

              {ins && ins.points.length > 0 && (
                <Part title="핵심 내용">
                  {ins.points.map((x, i) => (
                    <Item key={i} text={x.text} refs={x.refs} onJump={jump} />
                  ))}
                </Part>
              )}
              {ins && ins.decisions.length > 0 && (
                <Part title="결정한 것">
                  {ins.decisions.map((x, i) => (
                    <Item key={i} text={x.text} refs={x.refs} onJump={jump} />
                  ))}
                </Part>
              )}
              {((ins && ins.todos.length > 0) || commit.length > 0) && (
                <Part title="할 일·약속">
                  {ins?.todos.map((x, i) => {
                    const act = todoAction(x);
                    return (
                      <Item key={i} text={x.text} lead={`${WHO[x.who]}${x.due ? `, ${dueShort(x.due)}` : ""}`} refs={x.refs} onJump={jump}>
                        {(act.can || act.label) && (
                          <span className="ins__act">
                            {act.label && <span className={`ins__state ${act.tone ? `ins__state--${act.tone}` : ""}`}>{act.label}</span>}
                            {act.can && (
                              <button className="btn btn--deny btn--small" disabled={busy !== null} onClick={() => void propose(i)}>
                                {busy === i ? "올리는 중…" : act.label ? "다시 올리기" : "할 일로 올리기"}
                              </button>
                            )}
                          </span>
                        )}
                      </Item>
                    );
                  })}
                  {note && (
                    <p className="hint" role="status">
                      {note}
                    </p>
                  )}
                  {commit.length > 0 && <Hints title="안경에 띄운 힌트" hints={commit} onJump={jump} />}
                </Part>
              )}
              {((ins && ins.questions.length > 0) || otherHints.length > 0) && (
                <Part title="나온 질문과 답">
                  {ins?.questions.map((x, i) => (
                    <li key={i} className="ins__item">
                      <span className="ins__text">
                        <b className="ins__q">Q</b> {x.text}
                      </span>
                      <Refs refs={x.refs} onJump={jump} />
                      <span className={`ins__text ${x.answer ? "" : "ins__text--dim"}`}>
                        <b className="ins__q">A</b> {x.answer ?? "대화에서 답이 나오지 않았습니다"}
                      </span>
                      {x.answer && <Refs refs={x.answerRefs} onJump={jump} />}
                    </li>
                  ))}
                  {otherHints.length > 0 && <Hints title="안경 힌트" hints={otherHints} onJump={jump} />}
                </Part>
              )}

              <button className="btn btn--deny tdet__toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
                {open ? "원문 접기" : "원문 보기"}
              </button>
              {open && (
                <div className="g2caps g2conv__body" ref={body}>
                  {segs.map((s, i) => {
                    const prev = segs[i - 1];
                    const cls = [prev && prev.speaker !== s.speaker ? "g2conv__turn" : "", mark === s.id ? "ins__mark" : ""].filter(Boolean).join(" ");
                    return (
                      <p key={s.id} data-seg={s.id} className={cls || undefined}>
                        <time>{hm(s.startAt, true)}</time>
                        {s.speaker && <span className="g2conv__who">{s.speaker}</span>}
                        {s.text}
                      </p>
                    );
                  })}
                </div>
              )}
              <p className="hint">
                원문은 G2 대화 기록 그대로(자막 보관 30일)이고, 이 화면은 요약과 항목(근거 문장 번호)만 따로 저장합니다. 남길지·버릴지 고르기는 설정 › G2 글라스 › 대화에서.
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="ins__part">
      <h2 className="taskd__h">{title}</h2>
      <ul className="ins__list">{children}</ul>
    </section>
  );
}

function Item({ text, lead, refs, onJump, children }: { text: string; lead?: string; refs: InsightRef[]; onJump: (id: number) => void; children?: ReactNode }) {
  return (
    <li className="ins__item">
      <span className="ins__text">
        {lead && <b className="ins__lead">{lead}, </b>}
        {text}
      </span>
      <Refs refs={refs} onJump={onJump} />
      {children}
    </li>
  );
}

/** 근거: 시각 + 원문 발췌(볼 때 원문에서 읽은 것). 원문이 지워졌으면 없음 */
function Refs({ refs, onJump }: { refs: InsightRef[]; onJump: (id: number) => void }) {
  if (refs.length === 0) return <span className="ins__ref ins__ref--gone">근거 원문 없음(보관 기한 지남)</span>;
  return (
    <>
      {refs.slice(0, 1).map((r) => (
        <button key={r.id} className="ins__ref" onClick={() => onJump(r.id)} title="원문에서 보기">
          <time>{refTime(r.at)}</time> "{r.text}" <Icon name="chevronRight" size={13} />
        </button>
      ))}
    </>
  );
}

function Hints({ title, hints, onJump }: { title: string; hints: InsightHint[]; onJump: (id: number) => void }) {
  return (
    <li className="ins__hints">
      <h3 className="ins__subh">{title}</h3>
      <ul className="ins__list">
        {hints.map((h) => {
          const due = dueText(h);
          return (
            <li key={h.id} className="ins__item">
              <span className="ins__text">
                <b className="ins__lead">◆ {kindText(h)}, </b>
                {h.title}
                {due && <span className="ins__dim">, {due}</span>}
              </span>
              <span className="ins__dim">
                {[h.shown ? SHOWN_LABEL[h.shown] : null, h.accepted ? "눌러 담음" : null].filter(Boolean).join(", ")}
                {h.segmentId !== null && (
                  <button className="ins__ref ins__ref--inline" onClick={() => onJump(h.segmentId!)}>
                    <time>{refTime(h.saidAt)}</time> 원문 <Icon name="chevronRight" size={13} />
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </li>
  );
}

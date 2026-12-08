// 오늘 탭 화면(#/today — U35a, 모모 home-view·home-board 를 OTTO 오늘 화면으로 다시 짬). 계산은 today-model.ts, 자료는 today-api.ts.
// 위에서부터 띠(아침 브리핑 / 저녁 정리) → 사다리(연·월·주 한 줄씩 + 오늘 할 일 + 후보 N) → 프로젝트 보고판 → 오늘 일정.
//   - 사다리 층·접힌 프로젝트 줄은 누르면 펼친다. 세션 줄은 세션 화면(#/workshop/session/<호스트>/<세션>)으로 간다.
//   - 띠: 아침 제안 단추(누르면 오늘 할 일), 저녁 정리의 닿은/안 닿은 묶음·남은 후보 모두 넣기/버리기·기록 빈 곳 줄(#/records/<앱>)·
//     일요일·말일 돌아보기(#/plan/review/<week|month>/<기간 시작일>).
//   - 할 일 줄 동작(넣기·체크·편집 시트·권함 줄·지난 할 일·후보 N 펼침)은 todo-view.tsx(U35b).
// 몸(TodayBody)은 상태 없는 부품이다(처음 값·펼침을 prop 으로) — 시험은 DOM 없이 정적 그림으로 보고, 단추 일은 todayActions 로 본다.
// 받아 둔 값 먼저: 탭을 다시 열면 지난번 받은 한 장(lastToday)을 먼저 그리고 뒤에서 새로 받는다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { tabPathHash } from "../nav.ts";
import { Icon } from "../ui/icon.tsx";
import { CAND_KEY, defaultTodoApis, DONE_KEY, emptyPane, TodoBlock, todoActions, UPCOMING_KEY, type TodoActions, type TodoPane } from "./todo-view.tsx";
import { todayApi, type BoardProject, type LadderLevel, type BriefingKind, type TodayApi, type TodayStrip, type TodayView } from "./today-api.ts";
import {
  boardOrder,
  boardSessionHash,
  eventTime,
  levelKey,
  levelMeta,
  othersHash,
  othersText,
  projectHash,
  projectKey,
  projectMeta,
  projectOpen,
  recordsAppHash,
  reviewLinks,
  sessionOrder,
  stateText,
  stripParagraphs,
  stripSwapTarget,
  todayTitle,
  toggleOpen,
  withoutCandidates,
  withSuggestions,
  type OpenKeys,
} from "./today-model.ts";
import { liveRefresh, TODAY_LIVE, type LiveOptions, type LiveRefresh } from "../live-data.ts";
import "./home.css";

/** 오늘 화면을 다시 받는 간격 */
export const TODAY_REFRESH_MS = 60_000;

// ── 단추 일(함수 — 시험이 이것을 부른다) ─────────────────────────────

export interface TodayActions {
  /** 아침 제안 하나 → 오늘 할 일 */
  accept(briefingId: number, key: string): Promise<void>;
  /** 저녁 정리 남은 후보 모두 넣기·버리기 */
  bulk(ids: number[], action: "accept" | "drop"): Promise<void>;
  /** 사다리 층·프로젝트 줄 펼치기 */
  toggle(key: string): void;
  /** 띠 바꾸기(F2-5): 정리 시각 전 저녁 정리 미리 보기 ↔ 아침 브리핑. null 이면 저절로 고른 띠로 */
  swap?(kind: BriefingKind | null): void;
}

export function todayActions(
  a: Pick<TodayApi, "acceptSuggestion" | "bulkCandidates">,
  o: { patch: (f: (v: TodayView) => TodayView) => void; reload: () => void; toggle: (key: string) => void; swap?: (kind: BriefingKind | null) => void; onError: (e: unknown) => void },
): TodayActions {
  return {
    async accept(briefingId, key) {
      try {
        const r = await a.acceptSuggestion(briefingId, key);
        o.patch((v) => withSuggestions(v, r.briefing.suggestions));
        o.reload();
      } catch (e) {
        o.onError(e);
      }
    },
    async bulk(ids, action) {
      if (!ids.length) return;
      try {
        const r = await a.bulkCandidates(ids, action);
        o.patch((v) => withoutCandidates(v, r.results.filter((x) => x.ok).map((x) => x.id), r.pending));
        o.reload();
      } catch (e) {
        o.onError(e);
      }
    },
    toggle: o.toggle,
    ...(o.swap ? { swap: o.swap } : {}),
  };
}

// ── 띠 ─────────────────────────────

function StripBand({ s, levels, act }: { s: TodayStrip; levels: LadderLevel[]; act: TodayActions }) {
  const paras = stripParagraphs(s.body);
  const reviews = reviewLinks(s, levels);
  const ids = s.candidates.items.map((c) => c.id);
  return (
    <section className={`today-strip today-strip--${s.kind}`} data-part="strip" aria-label={s.title}>
      {/* 띠 머리: 이름만(개수 없음 — 모모 NOTES 23행) */}
      <div className="today-strip__top">
        <h2 className="today-strip__head">{s.title}</h2>
        {/* 바꾸기 단추 하나(F2-5): 정리 시각 전에도 저녁 정리를 미리 본다. 저절로 바뀌는 기준은 그대로 */}
        <Button size="sm" variant="ghost" data-strip-swap={s.kind === "morning" ? "evening" : "morning"} onClick={() => act.swap?.(stripSwapTarget(s))}>
          {s.kind === "morning" ? "저녁 정리 미리 보기" : "아침 브리핑"}
        </Button>
      </div>
      {paras.map((p, i) => (
        <p key={i} className="today-strip__body">
          {p}
        </p>
      ))}
      {s.kind === "morning" && s.suggestions.length > 0 && (
        <div className="today-strip__suggest" data-group="suggest">
          {s.suggestions.slice(0, 3).map((x) => (
            <Button key={x.key} size="sm" variant={x.todoId ? "ghost" : "secondary"} icon={x.todoId ? "check" : "plus"} disabled={!!x.todoId} data-suggest={x.key} onClick={() => void act.accept(s.id, x.key)}>
              {x.title}
            </Button>
          ))}
        </div>
      )}
      {s.kind === "evening" && (
        <>
          <div className="today-strip__groups">
            <div className="today-strip__group" data-group="reached">
              <h3 className="today-strip__sub">목표에 닿은 일</h3>
              {s.reached.length ? (
                <ul className="today-strip__list">
                  {s.reached.map((d) => (
                    <li key={d.id}>
                      {d.title}
                      {d.goalText && <small className="today-small">{d.goalText}</small>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="today-muted">아직 없어요</p>
              )}
            </div>
            <div className="today-strip__group" data-group="not-reached">
              <h3 className="today-strip__sub">목표에 안 닿은 일</h3>
              {s.notReached.length ? (
                <ul className="today-strip__list">
                  {s.notReached.map((d) => (
                    <li key={d.id}>{d.title}</li>
                  ))}
                </ul>
              ) : (
                <p className="today-muted">없어요</p>
              )}
            </div>
          </div>
          {s.candidates.items.length > 0 && (
            <div className="today-strip__group" data-group="candidates">
              <h3 className="today-strip__sub">남은 후보</h3>
              <ul className="today-strip__list">
                {s.candidates.items.map((c) => (
                  <li key={c.id}>{c.text}</li>
                ))}
                {/* 띠는 최대 20개(STRIP_CANDIDATES_MAX)만 싣고 일괄은 보인 것만 — 넘는 수를 숨기지 않는다 */}
                {s.candidates.count > s.candidates.items.length && (
                  <li className="today-muted" data-more={s.candidates.count - s.candidates.items.length}>
                    외 {s.candidates.count - s.candidates.items.length}개(보인 것만 처리)
                  </li>
                )}
              </ul>
              <div className="today-strip__acts">
                <Button size="sm" variant="secondary" icon="plus" data-bulk="accept" onClick={() => void act.bulk(ids, "accept")}>
                  모두 넣기
                </Button>
                <Button size="sm" variant="ghost" icon="x" data-bulk="drop" onClick={() => void act.bulk(ids, "drop")}>
                  모두 버리기
                </Button>
              </div>
            </div>
          )}
          {s.gaps.length > 0 && (
            <ul className="today-strip__gaps" data-group="gaps">
              {s.gaps.map((g) => (
                <li key={g.app}>
                  <a className="today-line" href={recordsAppHash(g.app)} data-gap={g.app}>
                    <span>{g.label} 기록이 비었어요</span>
                    <Icon name="chevronRight" size={16} className="today-line__go" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {reviews.map((r) => (
            <a key={r.level} className="today-line today-line--accent" href={r.href} data-review={r.level}>
              <span>돌아보기</span>
              <small className="today-small">{r.label}</small>
              <Icon name="chevronRight" size={16} className="today-line__go" />
            </a>
          ))}
        </>
      )}
    </section>
  );
}

// ── 사다리 ─────────────────────────────

function Ladder({ v, date, open, act, pane, tact }: { v: NonNullable<TodayView["ladder"]>; date: string; open: OpenKeys; act: TodayActions; pane: TodoPane; tact: TodoActions }) {
  return (
    <section className="today-ladder" data-part="ladder" aria-label="계획 사다리">
      <ul className="today-ladder__levels">
        {v.levels.map((l) => {
          const k = levelKey(l.level);
          const on = open.has(k);
          return (
            <li key={l.level} data-level={l.level}>
              <button type="button" className="today-line today-ladder__row" aria-expanded={on} data-toggle={k} onClick={() => act.toggle(k)}>
                <span className="today-ladder__label">{l.label}</span>
                <span className="today-small">{levelMeta(l)}</span>
                <Icon name={on ? "chevronUp" : "chevronDown"} size={16} className="today-line__go" />
              </button>
              {on && (
                <ul className="today-ladder__goals">
                  {l.goals.length ? (
                    l.goals.map((g) => (
                      <li key={g.id} className={g.done ? "is-done" : undefined}>
                        <span>{g.text}</span>
                        <small className="today-small">{g.progress}</small>
                      </li>
                    ))
                  ) : (
                    <li className="today-muted">목표가 없어요</li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <TodoBlock v={v} date={date} open={open} pane={pane} act={tact} toggle={act.toggle} />
    </section>
  );
}

// ── 보고판 ─────────────────────────────

function ProjectBand({ p, open, act }: { p: BoardProject; open: OpenKeys; act: TodayActions }) {
  const on = projectOpen(p, open);
  const meta = projectMeta(p);
  const k = projectKey(p.id);
  return (
    <li className={`today-proj${p.myTurn ? " today-proj--mine" : ""}${on ? "" : " today-proj--folded"}`} data-project={p.id}>
      <div className="today-proj__head">
        <button type="button" className="today-line today-proj__row" aria-expanded={on} data-toggle={k} onClick={() => act.toggle(k)}>
          <span className="today-proj__name">{p.name}</span>
          {meta && (
            <small className="today-small" data-meta="project">
              {meta}
            </small>
          )}
          <Icon name={on ? "chevronUp" : "chevronDown"} size={16} className="today-line__go" />
        </button>
        <a className="today-proj__room" href={projectHash(p.id)} title="프로젝트 방" aria-label={`${p.name} 방`}>
          <Icon name="chevronRight" size={16} />
        </a>
      </div>
      {on && (
        <>
          {(p.doing ?? p.summary) && <p className="today-proj__doing">{p.doing ?? p.summary}</p>}
          {p.sessions.length > 0 && (
            <ul className="today-proj__sessions">
              {sessionOrder(p).map((s) => (
                <li key={`${s.host}/${s.sessionId}`}>
                  <a className={`today-line today-sess${s.myTurn ? " today-sess--mine" : ""}`} href={boardSessionHash(s)} data-session={s.sessionId}>
                    <span className="today-sess__name">{s.name}</span>
                    {s.myTurn ? <b className="today-turn">내 차례</b> : <small className="today-small">{stateText(s.state)}</small>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

function Board({ b, open, act }: { b: NonNullable<TodayView["board"]>; open: OpenKeys; act: TodayActions }) {
  const ps = boardOrder(b.projects);
  return (
    <section className="today-board" data-part="board" aria-label="프로젝트 보고판">
      <h2 className="today-sub">프로젝트</h2>
      {ps.length ? (
        <ul className="today-board__list">
          {ps.map((p) => (
            <ProjectBand key={p.id} p={p} open={open} act={act} />
          ))}
        </ul>
      ) : (
        <p className="today-muted">요즘 움직인 프로젝트가 없어요</p>
      )}
      {b.others && (
        <a className="today-line today-others" href={othersHash(b.others)} data-block="others">
          <span className="today-proj__name">그 밖</span>
          <small className="today-small">{othersText(b.others)}</small>
          <Icon name="chevronRight" size={16} className="today-line__go" />
        </a>
      )}
    </section>
  );
}

// ── 일정 ─────────────────────────────

function Events({ v, error }: { v: TodayView["events"]; error: string | undefined }) {
  return (
    <section className="today-events" data-part="events" aria-label="오늘 일정">
      <h2 className="today-sub">오늘 일정</h2>
      {v === null ? (
        <p className="today-muted">{error ?? "일정을 못 읽었어요"}</p>
      ) : v.length ? (
        <ul className="today-events__list">
          {v.map((e, i) => (
            <li key={`${e.start}-${i}`} className={`today-event${e.ended ? " today-event--ended" : ""}${e.now ? " today-event--now" : ""}`} data-source={e.source ?? "google"}>
              <small className="today-event__time">{eventTime(e)}</small>
              <span>{e.title}</span>
              {/* 기록 캘린더에 적은 일정 — 누르면 기록 캘린더(G1-2). Google 일정은 표시 없음 */}
              {e.source === "record" && (
                <a className="today-event__src" href={tabPathHash("records", "calendar")}>
                  기록
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="today-muted">오늘 일정이 없어요</p>
      )}
      {/* Google 을 못 읽었지만 기록 일정은 보일 때 — 까닭 한 줄 */}
      {v !== null && error && <p className="today-muted">{error}</p>}
    </section>
  );
}

// ── 몸 ─────────────────────────────

/** 시험·처음 그림용 빈 할 일 단추 일 */
const noTodoActions: TodoActions = {
  add: async () => false,
  check: async () => {},
  reopen: async () => {},
  edit: async () => {},
  save: async () => {},
  close: () => {},
  link: async () => false,
  dismiss: () => {},
  loadCandidates: async () => {},
  loadDone: async () => {},
  loadUpcoming: async () => {},
  cand: { accept: async () => {}, drop: async () => {} },
};

export function TodayBody({ view, open, act, pane = emptyPane(), tact = noTodoActions }: { view: TodayView; open: OpenKeys; act: TodayActions; pane?: TodoPane; tact?: TodoActions }) {
  return (
    <div className="today">
      <h1 className="today__date">{todayTitle(view.date)}</h1>
      {view.strip ? (
        <StripBand s={view.strip} levels={view.ladder?.levels ?? []} act={act} />
      ) : (
        <section className="today-strip" data-part="strip">
          <p className="today-muted">{view.errors.strip ?? "브리핑을 준비하고 있어요"}</p>
        </section>
      )}
      {view.ladder ? (
        <Ladder v={view.ladder} date={view.date} open={open} act={act} pane={pane} tact={tact} />
      ) : (
        <section className="today-ladder" data-part="ladder">
          <p className="today-muted">{view.errors.ladder ?? "계획을 못 읽었어요"}</p>
        </section>
      )}
      {view.board ? (
        <Board b={view.board} open={open} act={act} />
      ) : (
        <section className="today-board" data-part="board">
          <p className="today-muted">{view.errors.board ?? "보고판을 못 읽었어요"}</p>
        </section>
      )}
      <Events v={view.events} error={view.errors.events} />
    </div>
  );
}

/**
 * 오늘 한 장 받기 + 띠 바꾸기(F2-5). 고른 띠(null 이면 저절로)를 들고 있다가 받을 때마다 api.today 에 넘긴다.
 * 늦게 온 옛 응답은 seq 로 버린다. 화면 밖에서도 부를 수 있게 따로 둔다(시험이 swap 뒤 api.today 인자를 본다).
 */
export function todayLoader(
  api: Pick<TodayApi, "today">,
  o: { seq: { current: number }; onView: (v: TodayView) => void; onError: (e: unknown) => void },
) {
  let pick: BriefingKind | null = null;
  const reload = (): Promise<void> => {
    const n = ++o.seq.current;
    return api
      .today(pick ?? undefined)
      .then((v) => {
        if (n !== o.seq.current) return;
        o.onView(v);
      })
      .catch(o.onError);
  };
  return {
    reload,
    swap(k: BriefingKind | null) {
      pick = k;
      void reload();
    },
  };
}

/**
 * 열린 오늘 화면이 core 변경 이벤트(G3-2 — 할 일·목표·기록·후보·「오토야」 결과)와 돌아오기에 다시 읽기:
 * 한 장(/api/today — 오늘 할 일 목록이 든다)과 펼쳐 둔 후보함·지난 할 일. 누르는 중(넣기·체크·후보 넣기)이면 끝난 뒤로 미룬다 —
 * 단추 일은 끝나면 스스로 다시 읽고, 늦게 온 옛 응답은 todayLoader 의 seq 가 버린다.
 */
export function todayLive(
  o: { reload: () => unknown; tact: Pick<TodoActions, "loadCandidates" | "loadDone" | "loadUpcoming">; open: () => OpenKeys; pane: () => TodoPane } & Pick<LiveOptions, "target" | "visibility" | "setTimer" | "clearTimer" | "wait">,
): LiveRefresh {
  const { reload, tact, open, pane, ...rest } = o;
  return liveRefresh({
    ...rest,
    types: TODAY_LIVE,
    busy: () => {
      const p = pane();
      return p.busy !== null || p.candBusy !== null;
    },
    run: () => {
      const keys = open();
      return Promise.all([reload(), keys.has(CAND_KEY) ? tact.loadCandidates() : null, keys.has(UPCOMING_KEY) ? tact.loadUpcoming() : null, keys.has(DONE_KEY) ? tact.loadDone() : null]);
    },
  });
}

/** 지난번 받은 한 장(탭을 다시 열면 이것을 먼저 그린다) */
let lastToday: TodayView | null = null;
export const rememberToday = (v: TodayView | null) => void (lastToday = v);

export function TodayScreen({ onError = () => {}, api = todayApi, apis = defaultTodoApis }: { onError?: (e: unknown) => void; api?: TodayApi; apis?: typeof defaultTodoApis }) {
  const [view, setView] = useState<TodayView | null>(lastToday);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [pane, setPane] = useState<TodoPane>(emptyPane);
  const seq = useRef(0);
  // 앱 틀이 그릴 때마다 onError 가 새 함수라 ref 로 — 의존에 넣으면 그릴 때마다 다시 받는다
  const err = useRef(onError);
  err.current = onError;
  const onErr = useCallback((e: unknown) => err.current(e), []);

  // 바꾸기 단추로 고른 띠(null 이면 저절로)는 loader 안에. 주기 받기도 그것을 따른다
  const loader = useMemo(
    () =>
      todayLoader(api, {
        seq,
        onView: (v) => {
          rememberToday(v);
          setView(v);
        },
        onError: onErr,
      }),
    [api, onErr],
  );
  const reload = loader.reload;

  useEffect(() => {
    void reload();
    const t = setInterval(() => void reload(), TODAY_REFRESH_MS);
    return () => clearInterval(t);
  }, [reload]);

  const act = useMemo(
    () =>
      todayActions(api, {
        patch: (f) =>
          setView((v) => {
            const next = v ? f(v) : v;
            rememberToday(next);
            return next;
          }),
        reload,
        swap: loader.swap,
        toggle: (k) => setOpen((o) => toggleOpen(o, k)),
        onError: onErr,
      }),
    [api, reload, loader, onErr],
  );

  // 할 일 칸 단추 일(날짜는 받은 한 장의 오늘 — 없으면 한국 날짜)
  const dateRef = useRef<string>("");
  dateRef.current = view?.date ?? new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const tact = useMemo(
    () =>
      todoActions(apis.todos, apis.candidates, {
        view: (f) =>
          setView((v) => {
            const next = v ? f(v) : v;
            rememberToday(next);
            return next;
          }),
        pane: setPane,
        reload,
        onError: onErr,
        date: () => dateRef.current,
      }),
    [apis, reload, onErr],
  );

  // 후보함·지난 할 일은 펼칠 때마다 새로 받는다(닫혀 있는 동안 바뀐 것을 보이게)
  const candOpen = open.has(CAND_KEY);
  const doneOpen = open.has(DONE_KEY);
  useEffect(() => {
    if (!candOpen) return setPane((p) => ({ ...p, cands: null }));
    void tact.loadCandidates();
  }, [candOpen, tact]);
  const upOpen = open.has(UPCOMING_KEY);
  useEffect(() => {
    if (!upOpen) return setPane((p) => ({ ...p, upcoming: null }));
    void tact.loadUpcoming();
  }, [upOpen, tact]);
  useEffect(() => {
    if (!doneOpen) return;
    void tact.loadDone();
  }, [doneOpen, tact]);

  // 열려 있는 동안 core 변경 이벤트·돌아오기에 다시 읽기(G3-2)
  const openRef = useRef(open);
  openRef.current = open;
  const paneRef = useRef(pane);
  paneRef.current = pane;
  useEffect(() => {
    const r = todayLive({ reload, tact, open: () => openRef.current, pane: () => paneRef.current });
    return () => r.stop();
  }, [reload, tact]);

  if (!view) return <p className="today-muted today-pad">오늘을 불러오는 중…</p>;
  return <TodayBody view={view} open={open} act={act} pane={pane} tact={tact} />;
}

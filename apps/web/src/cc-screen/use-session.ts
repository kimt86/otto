// 세션 화면의 자료(작업 #44): 세션 상태 · 대화 기록 쪽 · 이 세션이 기다리는 승인 카드.
// 세션 상태는 App 이 이미 읽어 둔 목록(/api/cc/sessions)에서 찾는다 — 화면마다 목록을 다시 받으면 목록이 클 때 세션 화면이
// 그만큼 늦게 떴다(2026-10-26 15MB, research/2026-10-26-세션열기-속도/S-조사.md). 기록은 relay 가 읽어 주는 /api/cc/…/transcript
// (끝에서부터 한 쪽, 위로 올리면 이전 쪽, 작업 중이면 3초마다 새로 붙은 것), 카드는 기다리는 승인 중 이 세션 것.
// 받아 둔 기록은 화면을 나가도 기억한다(O-101): 다시 들어오면 그대로 그리고 그 뒤에 붙은 것만 이어 받는다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, AuthError, type Approval, type CcSession, type TranscriptItem, type TranscriptPage } from "../api.ts";
import { clearResources, currentTag, domCount, lagMeter, type OpenTiming, reportTiming, resourceFor } from "./open-timing.ts";

function merge(a: TranscriptItem[], b: TranscriptItem[]): TranscriptItem[] {
  const seen = new Set(a.map((i) => i.id));
  return [...a, ...b.filter((i) => !seen.has(i.id))];
}

/** ACP 세션(O-58): 칸이 그 자리에서 바뀐다(글 조각이 이어 붙고 도구가 끝남) — 같은 id 는 새 것으로 바꾸고 없던 것은 뒤에 */
export function mergeReplace(a: TranscriptItem[], b: TranscriptItem[]): TranscriptItem[] {
  const next = new Map(b.map((i) => [i.id, i]));
  const out = a.map((i) => next.get(i.id) ?? i);
  const had = new Set(a.map((i) => i.id));
  return [...out, ...b.filter((i) => !had.has(i.id))];
}

/** 기억해 두는 세션 수. 넘으면 가장 오래전에 본 것부터 잊는다 */
export const KEPT_SESSIONS = 8;
/** 이전 쪽은 한 번에 이만큼(도구 호출도 한 칸이라 80 칸은 차례 한두 개뿐일 수 있다) */
const OLDER_ITEMS = 200;
/** 지시를 찾을 때는 한 번에 받을 수 있는 만큼(relay 한도) */
const SEEK_ITEMS = 500;
const kept = new Map<string, TranscriptPage>();
/** 받아 둔 기록을 기억한다(앱을 새로 열면 사라진다) */
export function keepPage(key: string, page: TranscriptPage): void {
  kept.delete(key);
  kept.set(key, page);
  while (kept.size > KEPT_SESSIONS) kept.delete(kept.keys().next().value!);
}
export const keptPage = (key: string): TranscriptPage | null => kept.get(key) ?? null;

/** 이전 쪽을 앞에 붙일 때 대화 칸이 할 일 */
export interface Prepend {
  /** 굴림이 멎기를 기다린다(굴러가는 중에 위에 붙이면 화면이 튄다) */
  settle: () => Promise<void>;
  /** 붙이기 직전: 보던 자리를 적어 둔다 */
  keep: () => void;
}

/** 지시를 찾아 이전 쪽을 거슬러 받을 때 대화 칸이 할 일(O-114) */
export interface Seek {
  /** 그만두었나 — 쪽 사이마다 묻는다 */
  stopped: () => boolean;
  /** 앞에 붙이기 직전: 찾은 지시의 id(기록 처음까지 없으면 null) */
  found: (id: string | null) => void;
}

/** 지시가 나올 때까지 앞쪽을 거슬러 모은다. 그만두면 null. 화면에는 다 모은 뒤 한 번에 붙인다 */
export async function seekAsk(
  read: (before: number) => Promise<Pick<TranscriptPage, "items" | "start">>,
  from: number,
  stopped: () => boolean,
): Promise<{ items: TranscriptItem[]; start: number; ask: string | null } | null> {
  const got: TranscriptItem[][] = [];
  let start = from;
  let ask: string | null = null;
  while (start > 0 && ask === null) {
    const o = await read(start);
    if (stopped()) return null;
    got.unshift(o.items);
    ask = o.items.findLast((i) => i.kind === "user")?.id ?? null;
    if (o.start >= start) break; // 더 나아가지 않으면 멈춘다
    start = o.start;
  }
  return { items: got.flat(), start, ask };
}

export interface SessionData {
  /** undefined: 불러오는 중, null: 없는 세션 */
  session: CcSession | null | undefined;
  /** 없는 세션일 때: 이 화면에서 본 적 있으면 true(목록에서 빠짐), 처음부터 없으면 false */
  vanished: boolean;
  page: TranscriptPage | null;
  problem: string | null;
  cards: Approval[];
  loadingOlder: boolean;
  /** 이전 쪽을 못 받았다 — 저절로 다시 부르지 않고 「다시」를 보인다 */
  olderFailed: boolean;
  older: (at: Prepend) => Promise<void>;
  /** 직전 지시가 나올 때까지 이전 쪽을 받아 한 번에 붙인다. 못 받으면 던진다 */
  seek: (at: Seek) => Promise<void>;
  /** 새로 붙은 것 읽기 */
  poll: () => Promise<void>;
  /** 첫 쪽을 다시 읽는다(못 읽었을 때 「다시」) */
  retry: () => void;
  updateCard: (a: Approval) => void;
}

/** 이 세션이 기다리는 카드(순수). answered: 이 화면에서 방금 답한 카드 — 목록을 다시 읽기 전에도 바로 사라진다 */
export function cardsOf(pending: readonly Approval[], host: string, sessionId: string, answered: ReadonlySet<string>): Approval[] {
  return pending.filter((a) => {
    const p = a.payload as { host?: string; sessionId?: string } | undefined;
    return a.source === "cc" && a.status === "pending" && p?.host === host && p?.sessionId === sessionId && !answered.has(a.id);
  });
}

/** pending: App 이 읽은 기다리는 카드 — 왼쪽 단·탭 표시와 같은 목록이라 「표시는 있는데 카드가 없는」 일이 없다(2026-12-22). onAnswered: 답했으니 다시 읽으라
 * sessions·loaded: App 이 읽어 둔 세션 목록과, 한 번이라도 받았는지(받기 전엔 session 이 undefined) */
export function useSession(
  host: string,
  sessionId: string,
  sessions: CcSession[],
  loaded: boolean,
  refreshKey: number,
  pending: readonly Approval[],
  onAnswered: (() => void) | undefined,
  onError: (e: unknown) => void,
): SessionData {
  const listed = useMemo(
    () => (loaded ? (sessions.find((s) => s.host === host && s.sessionId === sessionId) ?? null) : undefined),
    [sessions, loaded, host, sessionId],
  );
  // 목록(끝나지 않은 것 + 끝난 지 하루 안)에 없으면 세션 하나를 따로 읽는다 — 세션 바꾸기·찾기로 오래된·숨긴 세션을 열 때(2026-12-10)
  const key = `${host}/${sessionId}`;
  const [single, setSingle] = useState<{ key: string; s: CcSession | null } | null>(null);
  useEffect(() => {
    if (listed !== null) return;
    let off = false;
    api.ccSessionOne(host, sessionId).then(
      (r) => !off && setSingle({ key, s: r.session }),
      (e) => {
        if (off) return;
        if (e instanceof AuthError) onError(e);
        setSingle({ key, s: null });
      },
    );
    return () => {
      off = true;
    };
  }, [listed, host, sessionId, key, onError]);
  const session = listed !== null ? listed : single?.key === key ? single.s : undefined;
  const [page, setPage] = useState<TranscriptPage | null>(() => keptPage(key));
  const [problem, setProblem] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const cards = useMemo(() => cardsOf(pending, host, sessionId, answered), [pending, host, sessionId, answered]);
  const pageRef = useRef(page);
  pageRef.current = page;
  const seen = useRef(false);
  if (session) seen.current = true;

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    },
    [onError],
  );

  const updateCard = useCallback(
    (a: Approval) => {
      if (a.status !== "pending") setAnswered((ids) => new Set(ids).add(a.id));
      onAnswered?.();
    },
    [onAnswered],
  );

  // 세션 열기 시간(임시 측정 — open-timing.ts): 첫 쪽을 받아 그린 뒤 한 번 core 로그로
  const timing = useRef<(Omit<OpenTiming, "painted" | "res" | "upMin" | "dom" | "lag"> & { meter: { stop: () => number } }) | null>(null);
  /** 「다시」: 첫 쪽을 새로 읽는다 */
  const [again, setAgain] = useState(0);
  /** 기억해 둔 것을 쓰지 않고 처음부터 읽는다 */
  const fresh = useRef(false);
  const retry = useCallback(() => {
    fresh.current = true;
    setAgain((n) => n + 1);
  }, []);
  const keyRef = useRef(key);
  keyRef.current = key;
  // 나가거나 다른 세션으로 바꿀 때 받아 둔 것을 기억한다(치울 때 pageRef 는 아직 나가는 세션 것이다)
  useEffect(() => () => void (pageRef.current && keepPage(key, pageRef.current)), [key]);
  useEffect(() => {
    const had = fresh.current ? null : keptPage(key);
    fresh.current = false;
    setPage(had);
    setProblem(null);
    setOlderFailed(false);
    let alive = true;
    if (had) {
      // 나가 있던 동안 붙은 것을 끝까지 이어 받는다(한 번에 8MB 까지만 온다)
      void (async () => {
        let at = had;
        try {
          for (;;) {
            const n = await api.ccTranscript(host, sessionId, { after: at.end });
            if (!alive) return;
            // 칸 판이 바뀌었거나 기록이 짧아졌으면 기억해 둔 것은 못 쓴다
            if (n.epoch !== at.epoch || n.end < at.end) return retry();
            if (n.end === at.end) return;
            const join = at.epoch !== undefined ? mergeReplace : merge;
            const from = at.end;
            setPage((cur) => (cur && cur.end === from ? { ...cur, items: join(cur.items, n.items), end: n.end } : cur));
            at = { ...at, end: n.end };
          }
        } catch (e) {
          if (alive && e instanceof AuthError) onError(e);
          // 그 밖의 실패는 3초마다 읽기가 다시 해 본다
        }
      })();
      return () => {
        alive = false;
      };
    }
    clearResources();
    const asked = performance.now();
    const meter = lagMeter();
    api
      .ccTranscript(host, sessionId)
      .then((p) => {
        if (!alive) return void meter.stop();
        timing.current = { tag: currentTag(), asked, got: performance.now(), items: p.items.length, meter };
        setPage(p);
      })
      .catch((e: unknown) => {
        meter.stop();
        if (alive) fail(e);
      });
    return () => {
      alive = false;
      timing.current?.meter.stop();
      timing.current = null;
    };
  }, [host, sessionId, key, fail, again, retry, onError]);
  useEffect(() => {
    const t = timing.current;
    if (!page || !t) return;
    timing.current = null;
    const path = `/api/cc/sessions/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}/transcript`;
    // 다음 그리기가 끝난 뒤(rAF 다음 차례)를 「그림」으로 본다
    requestAnimationFrame(() =>
      setTimeout(() => {
        const { meter, ...rest } = t;
        const painted = performance.now();
        reportTiming({ ...rest, painted, upMin: Math.round(painted / 60_000), dom: domCount(), lag: meter.stop(), res: resourceFor(path) });
      }, 0),
    );
  }, [page, host, sessionId]);

  const poll = useCallback(async () => {
    const p = pageRef.current;
    if (!p) return;
    try {
      const n = await api.ccTranscript(host, sessionId, { after: p.end });
      setProblem(null);
      // ACP 세션(O-58): 칸 판이 바뀌었으면(relay 가 세션을 되살려 칸을 새로 만듦) 처음부터 다시 읽는다
      if (p.epoch !== undefined && n.epoch !== p.epoch) {
        retry();
        return;
      }
      if (n.items.length === 0 && n.end === p.end) return;
      const join = p.epoch !== undefined ? mergeReplace : merge;
      setPage((cur) => (cur && cur.end === p.end ? { ...cur, items: join(cur.items, n.items), end: n.end } : cur));
    } catch (e) {
      fail(e);
    }
  }, [host, sessionId, fail, retry]);

  useEffect(() => {
    void poll();
  }, [refreshKey, poll]);

  const live = !!session && session.state !== "ended";
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void poll();
    }, 3000);
    return () => clearInterval(t);
  }, [live, poll]);

  const older = async (at: Prepend) => {
    const p = pageRef.current;
    if (!p || p.start === 0 || loadingOlder) return;
    setLoadingOlder(true);
    setOlderFailed(false);
    /** 그새 다른 세션으로 갔거나 처음부터 다시 읽었나 */
    const gone = () => keyRef.current !== key || pageRef.current?.start !== p.start || pageRef.current.epoch !== p.epoch;
    try {
      const o = await api.ccTranscript(host, sessionId, { before: p.start, limit: OLDER_ITEMS });
      await at.settle();
      if (gone()) return;
      at.keep();
      setPage((cur) => cur && { ...cur, items: merge(o.items, cur.items), start: o.start });
    } catch (e) {
      // 읽던 대화는 그대로 둔다
      if (e instanceof AuthError) onError(e);
      else if (!gone()) setOlderFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  };

  const seek = async (at: Seek) => {
    const p = pageRef.current;
    if (!p || p.start === 0 || loadingOlder) return;
    setLoadingOlder(true);
    setOlderFailed(false);
    const gone = () => at.stopped() || keyRef.current !== key || pageRef.current?.start !== p.start || pageRef.current.epoch !== p.epoch;
    try {
      const got = await seekAsk((before) => api.ccTranscript(host, sessionId, { before, limit: SEEK_ITEMS }), p.start, gone);
      if (!got) return;
      at.found(got.ask);
      setPage((cur) => cur && { ...cur, items: merge(got.items, cur.items), start: got.start });
    } catch (e) {
      if (gone()) return;
      if (e instanceof AuthError) onError(e);
      else throw e;
    } finally {
      setLoadingOlder(false);
    }
  };

  return { session, vanished: seen.current, page, problem, cards, loadingOlder, olderFailed, older, seek, poll, retry, updateCard };
}

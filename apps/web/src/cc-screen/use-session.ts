// 세션 화면의 자료(작업 #44): 세션 상태 · 대화 기록 쪽 · 이 세션이 기다리는 승인 카드.
// 세션 상태는 App 이 이미 읽어 둔 목록(/api/cc/sessions)에서 찾는다 — 화면마다 목록을 다시 받으면 목록이 클 때 세션 화면이
// 그만큼 늦게 떴다(2026-10-26 15MB, research/2026-10-26-세션열기-속도/S-조사.md). 기록은 relay 가 읽어 주는 /api/cc/…/transcript
// (끝에서부터 한 쪽, 위로 올리면 이전 쪽, 작업 중이면 3초마다 새로 붙은 것), 카드는 기다리는 승인 중 이 세션 것.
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

export interface SessionData {
  /** undefined: 불러오는 중, null: 없는 세션 */
  session: CcSession | null | undefined;
  /** 없는 세션일 때: 이 화면에서 본 적 있으면 true(목록에서 빠짐), 처음부터 없으면 false */
  vanished: boolean;
  page: TranscriptPage | null;
  problem: string | null;
  cards: Approval[];
  loadingOlder: boolean;
  /** 이전 쪽을 앞에 붙였다(보던 자리를 지키라는 신호) — 붙이기 직전에 부른다 */
  older: (beforePrepend: () => void) => Promise<void>;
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
  const [page, setPage] = useState<TranscriptPage | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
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
  const retry = useCallback(() => setAgain((n) => n + 1), []);
  useEffect(() => {
    setPage(null);
    setProblem(null);
    let alive = true;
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
  }, [host, sessionId, fail, again]);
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
        setAgain((k) => k + 1);
        return;
      }
      if (n.items.length === 0 && n.end === p.end) return;
      const join = p.epoch !== undefined ? mergeReplace : merge;
      setPage((cur) => (cur && cur.end === p.end ? { ...cur, items: join(cur.items, n.items), end: n.end } : cur));
    } catch (e) {
      fail(e);
    }
  }, [host, sessionId, fail]);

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

  const older = async (beforePrepend: () => void) => {
    const p = pageRef.current;
    if (!p || p.start === 0 || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const o = await api.ccTranscript(host, sessionId, { before: p.start });
      beforePrepend();
      setPage((cur) => cur && { ...cur, items: merge(o.items, cur.items), start: o.start });
    } catch (e) {
      fail(e);
    } finally {
      setLoadingOlder(false);
    }
  };

  return { session, vanished: seen.current, page, problem, cards, loadingOlder, older, poll, retry, updateCard };
}

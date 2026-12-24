// 대화 기록(설계서 §5.4 대화 창, O-94 「보고」): 맨 위 차례 띠, 차례마다 지시 → 한 일 → 결론, 맨 끝에 이 세션이 묻는 카드.
// 맨 아래를 보고 있으면 새 내용이 붙을 때 따라 내려가고, 위로 올리면 멈춘다. 상태: 로딩 · 못 읽음 · 기록 0 · 없는 세션.
// 위로 올려 둔 동안 위쪽 높이가 바뀌면(단계가 접힘·이전 기록이 붙음·그림이 늦게 뜸) 보던 줄을 그 자리에 붙든다(anchor — Safari 는 스스로 하지 않는다).
// 묻는 카드(ask)는 기록 맨 끝 한 항목이다(2026-12-11). 마지막 차례를 읽는 동안에는 입력 줄 바로 위에 떠 있고(--float), 앞 차례로 올라가면 함께 사라져
// 대화 칸을 좁히지 않는다. 그동안은 칸 아래에 작은 「질문 1 ↓」만 둔다. 카드가 칸 높이의 절반을 넘으면 띄우지 않는다.
// 지시 하나로 오래 도는 차례는 받은 것이 접힌 가운데 단계 속으로만 들어간다 — 그때는 그 차례를 접지 않고 다 보인다(O-112).
// 이전 기록은 누르지 않아도 이어진다(O-101): 위쪽에 남은 것이 화면 두 장보다 적어지면 미리 받아 앞에 붙인다. 굴림이 멎은 틈에 붙여 화면이 튀지 않게 한다.
// 「직전 지시 ↑」(O-114): 화면 위로 지나간 가장 가까운 지시로 간다. 받아 둔 기록에 없으면 나올 때까지 받아 한 번에 붙인다.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TranscriptPage } from "../api.ts";
import { WordLink } from "../design/index.ts";
import { toast } from "../ui/index.ts";
import { RequestBubble, ReplyBlock, tookText } from "./turn.tsx";
import { CardsJump, JumpPill } from "./approval-rise.tsx";
import { reportOf, waitOf, worksOn, type Wait } from "./report.ts";
import { stripMark, stripText, stripWhen, stripWord, TurnStrip, type StripItem } from "./turn-strip.tsx";
import { askAbove, reuseTurns, START, toTurns, turnKeys, type HeldKeys, type Turn } from "./turns.ts";
import type { Prepend, Seek } from "./use-session.ts";
import { useT } from "../i18n.ts";
import "./report.css";

/** 일이 끝난 뒤에도 결론이 기록에 닿기까지(3초마다 읽는다) 도는 중으로 둔다 — 「결론 없음」이 잠깐 비치지 않게 */
const CLOSING_MS = 4500;
function useClosing(working: boolean): boolean {
  const [closing, setClosing] = useState(false);
  const was = useRef(working);
  useEffect(() => {
    const ended = was.current && !working;
    was.current = working;
    setClosing(ended);
    if (!ended) return;
    const timer = setTimeout(() => setClosing(false), CLOSING_MS);
    return () => clearTimeout(timer);
  }, [working]);
  return closing;
}

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 이전 기록을 미리 받을 때인가(순수): 위쪽에 남은 높이가 화면 두 장보다 적다 */
export const nearTop = (scrollTop: number, clientHeight: number): boolean => scrollTop < clientHeight * 2;
/** 이전 쪽을 붙여도 이만큼은 길어져야 「보탬이 됐다」로 친다(px) */
const GREW_PX = 40;
/** 보탬 없는 쪽이 잇따라 이만큼이면 저절로 받기를 쉰다 — 접힌 단계 속으로만 들어가는 긴 차례에서 끝없이 받지 않게(O-109) */
export const IDLE_PAGES = 2;
/** 굴림이 이만큼 조용하면 멎은 것으로 본다 */
const SETTLE_MS = 120;
const SETTLE_MAX_MS = 3000;
/** 차례가 하나여도 답 조각이 이만큼이면 띠를 둔다(직전 지시로 갈 일이 있다) */
const LONG_PARTS = 10;

/** 이 세션이 지금 하는 것 — 마지막 차례의 상태를 정한다 */
export interface Doing {
  working: boolean;
  /** 마지막 지시를 보낸 시각(세션 값) */
  lastPromptAt?: string | null;
  /** 내 답을 기다리나. tool: 허락을 기다리는 도구 */
  wait?: Wait | null;
  now: number;
}

export function Transcript({
  page,
  problem,
  missing,
  loadingOlder,
  olderFailed = false,
  stickSignal,
  onOlder,
  onSeek,
  askCard = false,
  doing,
  onRedo,
  onRetry,
  ask = null,
  children,
}: {
  page: TranscriptPage | null;
  problem: string | null;
  /** 세션을 못 찾음(목록 받은 뒤) */
  missing: boolean;
  loadingOlder: boolean;
  /** 바뀌면 맨 아래로 따라가기를 다시 켠다(요청을 보낸 뒤) */
  stickSignal: number;
  /** 이전 쪽을 못 받음: 저절로 다시 부르지 않는다 */
  olderFailed?: boolean;
  /** 이전 쪽 불러오기. 굴림이 멎기를 기다렸다가(settle), 앞에 붙이기 직전에 keep() 을 부르면 보던 자리를 지킨다 */
  onOlder: (at: Prepend) => void;
  /** 직전 지시가 나올 때까지 이전 쪽을 받아 붙이기. 없으면 받아 둔 기록 안에서만 간다 */
  onSeek?: ((at: Seek) => Promise<void>) | undefined;
  /** 이 세션에 기다리는 질문 카드가 있는지(없으면 답 없는 질문에 터미널을 가리킨다) */
  askCard?: boolean;
  doing?: Doing | undefined;
  /** 지시를 입력칸에 다시 넣기(보낼 수 있는 세션만) */
  onRedo?: ((text: string) => void) | undefined;
  /** 못 읽었을 때 「다시」 */
  onRetry?: () => void;
  /** 기록 아래에 붙는 것(작업 중 · 알림 한 줄) */
  children?: ReactNode;
  /** 기록 맨 끝의 카드: key 는 맨 앞 카드 id(바뀌면 새 카드), label 은 카드가 칸 밖일 때 낱말(「질문 1」) */
  ask?: { node: ReactNode; key: string; label: string } | null;
}) {
  const tr = useT();
  const [photo, setPhoto] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const keepFromBottom = useRef<number | null>(null);
  const lastTop = useRef(0);
  /** 이전 쪽을 붙이기 직전의 높이 · 보탬 없이 받은 쪽 수(IDLE_PAGES 에 닿으면 쉰다) */
  const heightWas = useRef(0);
  const idle = useRef(0);
  const [resting, setResting] = useState(false);
  const scrolledAt = useRef(0);
  const askRef = useRef<HTMLDivElement>(null);
  const [askHidden, setAskHidden] = useState(false);
  const [floating, setFloating] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  const [current, setCurrent] = useState<string | null>(null);
  /** 위로 올려 둔 동안 붙들 줄: 칸 맨 위에 걸린 조각과 그때의 높이 */
  const anchor = useRef<{ el: Element; top: number } | null>(null);
  /** 띠에서 고른 차례 — 손으로 굴리기 전까지는 그것이 지금 차례다(끝의 짧은 차례는 45% 선까지 올라오지 못한다) */
  const aimed = useRef<string | null>(null);
  /** 화면 위로 지나간 지시가 있나 */
  const [above, setAbove] = useState(false);
  /** 직전 지시를 찾는 중 · 받는 중인가 · 찾아서 붙이는 지시(null 은 기록 처음) */
  const [seeking, setSeeking] = useState(false);
  const seekRun = useRef<{ stop: boolean } | null>(null);
  const goal = useRef<{ id: string | null } | null>(null);
  const made = useRef<Turn[]>([]);
  const held = useRef<HeldKeys>({ of: new Map(), n: 0 });
  const [turns, keys] = useMemo(() => {
    const next = reuseTurns(made.current, toTurns(page?.items ?? []));
    const k = turnKeys(made.current, next, held.current);
    made.current = next;
    return [next, k] as const;
  }, [page]);
  /** 가운데 단계를 접지 않는 차례(열쇠): 이전 쪽이 접힌 단계 속으로만 들어가던 차례(O-112) */
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());

  // 마지막 차례의 형편
  const lastTurn = turns.at(-1);
  const closing = useClosing(!!doing?.working);
  const wait = waitOf(lastTurn, doing?.wait);
  const live = !!lastTurn && !wait && ((!!doing?.working && worksOn(lastTurn, doing.lastPromptAt)) || (closing && lastTurn.reply.at(-1)?.kind !== "text"));
  const strip = useMemo<StripItem[]>(
    () =>
      turns.map((x, i) => {
        const last = i === turns.length - 1;
        const r = reportOf(x, { live: last && live, last, wait: last && wait ? { kind: wait.kind, tool: wait.tool } : null });
        const w = stripWord(r);
        return { id: x.id, mark: stripMark(x, i), when: stripWhen(x, i, Date.now()), took: w.look !== "run" && r.ms ? tookText(r.ms) : "", text: stripText(x), ...w };
      }),
    [turns, live, wait?.kind, wait?.tool, tr],
  );

  useEffect(() => {
    stick.current = true;
    aimed.current = null;
  }, [stickSignal]);

  /** 칸 맨 위에 걸린 조각을 적어 둔다: 차례 → 그 안의 단계·결론 조각까지 내려가 찾는다 */
  const dropAnchor = () => {
    const el = scroller.current;
    const col = column.current;
    if (!el || !col) return;
    const line = el.getBoundingClientRect().top + 1;
    const at = (list: Iterable<Element>) => {
      for (const x of list) if (x.getBoundingClientRect().bottom > line) return x;
      return null;
    };
    const turn = at(col.querySelectorAll(":scope > .ccs-turn"));
    const spot = turn && (at(turn.querySelectorAll(".ccs-me, .ccs-work__head, .ccs-step, .ccs-gap, .ccs-answer > .ccs-prose > *, .ccs-files, .ccs-foot, .ccs-tail")) ?? turn);
    anchor.current = spot ? { el: spot, top: spot.getBoundingClientRect().top - line } : null;
  };
  /** 적어 둔 조각이 밀렸으면 밀린 만큼 굴려 제자리에 둔다 */
  const holdAnchor = () => {
    const el = scroller.current;
    const a = anchor.current;
    if (!el || !a?.el.isConnected) return;
    const moved = a.el.getBoundingClientRect().top - (el.getBoundingClientRect().top + 1) - a.top;
    if (Math.abs(moved) >= 1) {
      el.scrollTop += moved;
      lastTop.current = el.scrollTop;
    }
  };
  /** 화면 위로 지나간 가장 가까운 지시 */
  const passed = () => {
    const el = scroller.current;
    const col = column.current;
    if (!el || !col) return null;
    const tops = [...col.querySelectorAll<HTMLElement>(":scope > .ccs-turn")].filter((x) => x.querySelector(":scope > .ccs-me")).map((x) => ({ id: x.dataset.turn!, top: x.getBoundingClientRect().top }));
    const line = el.getBoundingClientRect().top + landing(col);
    const id = askAbove(tops, line);
    // 그 지시로 굴러가는 중에 또 눌렀으면 하나 더 앞으로
    return id !== null && id === aimed.current ? (tops[tops.findIndex((x) => x.id === id) - 1]?.id ?? null) : id;
  };
  /** 지금 보는 차례 · 바닥인가 · 카드를 띄울까 */
  const look = () => {
    const el = scroller.current;
    const col = column.current;
    if (!el || !col) return;
    const box = el.getBoundingClientRect();
    const list = col.querySelectorAll<HTMLElement>(":scope > .ccs-turn");
    // 칸의 45% 선을 지난 마지막 차례(차례는 위에서 아래로 놓이므로 반씩 좁힌다)
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (list[mid]!.getBoundingClientRect().top - box.top <= el.clientHeight * 0.45) lo = mid;
      else hi = mid - 1;
    }
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    setAtEnd(end);
    setAbove(passed() !== null);
    if (aimed.current && ![...list].some((x) => x.dataset.turn === aimed.current)) aimed.current = null;
    setCurrent(aimed.current ?? list[end ? list.length - 1 : lo]?.dataset.turn ?? null);
    const card = askRef.current;
    const tail = list[list.length - 1];
    setFloating(!!card && !!tail && card.offsetHeight <= el.clientHeight * 0.5 && tail.getBoundingClientRect().top - box.top < el.clientHeight - card.offsetHeight - 72);
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const to = goal.current;
    if (to && (to.id === null || turns.some((x) => x.id === to.id))) {
      goal.current = null;
      idle.current = 0;
      setResting(false);
      if (to.id) goTurn(to.id, true);
      else {
        stick.current = false;
        el.scrollTop = 0;
      }
      lastTop.current = el.scrollTop;
      dropAnchor();
    } else if (keepFromBottom.current !== null) {
      const fromBottom = keepFromBottom.current;
      el.scrollTop = el.scrollHeight - fromBottom;
      const first = keys[0];
      if (el.scrollHeight - heightWas.current < GREW_PX && turns[0]?.id === START && first && !unfolded.has(first)) {
        // 받은 것이 접힌 가운데 단계 속으로만 들어갔다: 그 단계를 펼쳐 이어 읽게 한다. 펼친 뒤 이 자리로 다시 와 길이를 잰다
        setUnfolded(new Set([...unfolded, first]));
        return;
      }
      keepFromBottom.current = null;
      idle.current = el.scrollHeight - heightWas.current >= GREW_PX ? 0 : idle.current + 1;
      setResting(idle.current >= IDLE_PAGES);
    } else if (stick.current) el.scrollTop = el.scrollHeight;
    else holdAnchor();
    look();
  }, [page, live, wait?.kind, unfolded]);

  // 사진이 늦게 그려지거나 도구 줄을 펼쳐 높이가 바뀌어도, 맨 아래를 보던 중이면 따라 내려간다
  useEffect(() => {
    const el = scroller.current;
    const col = column.current;
    if (!el || !col || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (keepFromBottom.current !== null) return;
      if (stick.current) el.scrollTop = el.scrollHeight;
      else holdAnchor();
      look();
    });
    ro.observe(col);
    // 대화 칸 자체가 줄어도(줄 위로 승인 지면이 오르거나 높이가 바뀜) 바닥 근처였으면 다시 바닥에 붙인다 — 무엇을 허락하는지 맥락이 보이게
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** 카드를 보인다: 칸에 들면 바닥까지(따라가기 유지), 칸보다 길면 카드 머리를 칸 위에 맞추고 따라가기를 끈다(바닥으로 끌려가지 않게) */
  const showAsk = () => {
    const el = scroller.current;
    const card = askRef.current;
    if (!el || !card) return;
    const bottom = el.scrollHeight - el.clientHeight;
    // 떠 있는 카드는 제자리가 아니라 칸 아래에 있다 — 칸에 드는 카드는 재지 않고 바닥으로
    const top = card.offsetHeight + 32 <= el.clientHeight ? bottom : askTop(el, card) - 16;
    if (top < bottom) {
      el.scrollTop = top;
      stick.current = false;
    } else {
      el.scrollTop = bottom;
      stick.current = true;
    }
    lastTop.current = el.scrollTop;
    setAskHidden(false);
  };

  /** 카드가 칸 밖인지 다시 잰다(굴림·기록·카드가 바뀔 때) */
  const measureAsk = () => {
    const el = scroller.current;
    const card = askRef.current;
    setAskHidden(!!el && !!card && askOutOfView(el.scrollTop, el.clientHeight, askTop(el, card)));
  };

  // 새 카드가 왔을 때(또는 기록을 처음 그렸을 때): 바닥을 보던 중이면 카드가 보이게. 위로 올려 둔 동안은 그대로
  const askKey = ask?.key ?? null;
  const ready = !!page;
  useLayoutEffect(() => {
    if (askKey && ready && stick.current) showAsk();
    else measureAsk();
  }, [askKey, ready]);
  // 띄웠다 내려놓으면 카드의 자리가 바뀌므로 다시 잰다
  useLayoutEffect(measureAsk, [page, floating]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) stick.current = true;
    else if (el.scrollTop < lastTop.current - 2) stick.current = false;
    scrolledAt.current = performance.now();
    if (el.scrollTop < lastTop.current - 2) wake();
    fill();
    lastTop.current = el.scrollTop;
    dropAnchor();
    look();
    if (askKey) measureAsk();
  };

  const older = () =>
    onOlder({
      settle: async () => {
        const until = performance.now() + SETTLE_MAX_MS;
        while (performance.now() - scrolledAt.current < SETTLE_MS && performance.now() < until) await new Promise((r) => setTimeout(r, SETTLE_MS / 2));
      },
      keep: () => {
        const el = scroller.current;
        keepFromBottom.current = el ? el.scrollHeight - el.scrollTop : null;
        heightWas.current = el?.scrollHeight ?? 0;
      },
    });
  /** 위쪽이 모자라면 이전 기록을 이어 받는다 */
  const fill = () => {
    const el = scroller.current;
    if (el && !seeking && el.clientHeight > 0 && page && page.start > 0 && !loadingOlder && !olderFailed && idle.current < IDLE_PAGES && nearTop(el.scrollTop, el.clientHeight)) older();
  };
  // 처음 열었을 때와 한 쪽을 붙인 뒤에도 모자라면 이어서
  useEffect(fill, [page?.start, loadingOlder, olderFailed, seeking]);

  /** 쉬는 동안 손으로 위로 올리면 한 쪽 더 받는다. 칸이 다 보이면 scroll 이 없어 바퀴·손가락·자판으로 안다 */
  const wake = () => {
    if (idle.current < IDLE_PAGES) return;
    idle.current = IDLE_PAGES - 1;
    setResting(false);
  };
  const pullUp = () => {
    if (idle.current < IDLE_PAGES || loadingOlder) return;
    wake();
    fill();
  };
  const touchY = useRef(0);

  const unaim = () => {
    aimed.current = null;
  };
  /** 띠에서 고른 차례로: 띠 아래에 차례 머리를 맞춘다. 첫 차례는 맨 위까지 */
  const goTurn = useCallback((id: string, now = false) => {
    const el = scroller.current;
    const list = [...(column.current?.querySelectorAll<HTMLElement>(":scope > .ccs-turn") ?? [])];
    const i = list.findIndex((x) => x.dataset.turn === id);
    if (!el || i < 0) return;
    const top = i === 0 ? 0 : list[i]!.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - landing(column.current!);
    stick.current = false;
    aimed.current = id;
    setCurrent(id);
    // 먼 차례는 바로 간다(수천 픽셀을 훑지 않게)
    el.scrollTo({ top, behavior: now || reduced() || Math.abs(el.scrollTop - top) > el.clientHeight * 6 ? "auto" : "smooth" });
  }, []);
  /** 「직전 지시」: 받아 둔 것에 있으면 바로, 없으면 찾는다. 찾는 중에 다시 누르면 그만둔다 */
  const goAsk = () => {
    if (seeking) {
      if (seekRun.current) seekRun.current.stop = true;
      seekRun.current = null;
      setSeeking(false);
      return;
    }
    const id = passed();
    if (id) goTurn(id);
    else if (page && page.start > 0 && onSeek) setSeeking(true);
  };
  useEffect(() => {
    // 저절로 받던 이전 쪽이 있으면 그것이 끝난 뒤에 — 그 안에 지시가 있었으면 더 받지 않는다
    if (!seeking || loadingOlder || seekRun.current) return;
    const id = passed();
    if (id || !page || page.start === 0 || !onSeek) {
      setSeeking(false);
      if (id) goTurn(id);
      return;
    }
    const run = { stop: false };
    seekRun.current = run;
    onSeek({
      stopped: () => run.stop,
      found: (x) => {
        goal.current = { id: x };
        // 그 차례는 다시 접는다: 수천 단계를 펼친 채 붙이면 화면이 굳는다
        const first = keys[0];
        if (first) setUnfolded((s) => new Set([...s].filter((k) => k !== first)));
      },
    })
      .catch(() => toast(tr("session.transcriptOlderFail"), { tone: "error" }))
      .finally(() => {
        if (seekRun.current !== run) return;
        seekRun.current = null;
        setSeeking(false);
      });
  }, [seeking, loadingOlder]);
  // 화면을 나가면 그만 받는다
  useEffect(() => () => void (seekRun.current && (seekRun.current.stop = true)), []);
  const goEnd = () => {
    const el = scroller.current;
    if (!el) return;
    aimed.current = null;
    // 가는 동안 새 글이 붙어도 끝까지 간다: 부드럽게 굴린 뒤 onScroll 이 바닥에서 따라가기를 켠다
    el.scrollTo({ top: el.scrollHeight, behavior: reduced() || el.scrollHeight - el.scrollTop > el.clientHeight * 6 ? "auto" : "smooth" });
  };

  return (
    <div className="ccs-logwrap">
      <div
        className="ccs-log"
        ref={scroller}
        onScroll={onScroll}
        onWheel={(e) => {
          unaim();
          if (e.deltaY < 0) pullUp();
        }}
        onTouchStart={(e) => {
          touchY.current = e.touches[0]?.clientY ?? 0;
        }}
        onTouchMove={(e) => {
          unaim();
          if ((e.touches[0]?.clientY ?? 0) > touchY.current + 24) pullUp();
        }}
        onPointerDown={unaim}
        onKeyDownCapture={(e) => {
          unaim();
          if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "Home") pullUp();
        }}
        role="log"
        aria-label={tr("session.transcriptAria")}
      >
        <div className="ccs-log__column" ref={column}>
          {missing ? null : problem ? (
            <div className="ccs-log__fail">
              <p className="t-lead ccs-log__fail-line">{tr("session.transcriptFail")}</p>
              <p className="t-caption ccs-log__fail-why">
                {problem}
                {onRetry && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <WordLink label={tr("session.transcriptRetry")} onClick={onRetry} />
                  </>
                )}
              </p>
            </div>
          ) : !page ? (
            <div className="ccs-log__loading" aria-busy="true" aria-label={tr("session.transcriptLoading")} />
          ) : turns.length === 0 ? (
            <div className="ccs-log__fail">
              <p className="t-lead ccs-log__fail-line">{tr("session.transcriptEmpty")}</p>
              <p className="t-caption ccs-log__fail-why">{tr("session.transcriptEmptyHint")}</p>
            </div>
          ) : (
            <>
              {(strip.length > 1 || page.start > 0 || turns[0]!.reply.length >= LONG_PARTS) && (
                <TurnStrip items={strip} current={current ?? strip.at(-1)!.id} onGo={goTurn} up={above || (page.start > 0 && !!onSeek) ? { seeking, go: goAsk } : null} />
              )}
              {page.start > 0 ? (
                <p className="ccs-older t-label">
                  {olderFailed ? (
                    <>
                      {tr("session.transcriptOlderFail")}
                      <span aria-hidden="true"> · </span>
                      <WordLink label={tr("session.transcriptRetry")} onClick={older} />
                    </>
                  ) : (
                    tr(resting ? "session.transcriptOlderPull" : "session.transcriptOlderLoading")
                  )}
                </p>
              ) : (
                <p className="ccs-log__start t-label">{tr("session.transcriptStart")}</p>
              )}
              {turns.map((x, i) => {
                const last = i === turns.length - 1;
                return (
                  <section key={keys[i]} className={`ccs-turn${last ? " ccs-turn--last" : ""}`} data-turn={x.id}>
                    {x.request && <RequestBubble request={x.request} at={x.at} onPhoto={setPhoto} />}
                    <ReplyBlock
                      turn={x}
                      last={last}
                      whole={unfolded.has(keys[i]!)}
                      askCard={last && askCard}
                      card={last && !!ask}
                      live={last && live}
                      waitKind={last ? wait?.kind : undefined}
                      waitTool={last ? wait?.tool : undefined}
                      now={last && (live || wait) ? (doing?.now ?? 0) : 0}
                      onRedo={onRedo}
                    />
                  </section>
                );
              })}
            </>
          )}
          {children}
          {ask && (
            <div className={`ccs-log__ask${floating ? " ccs-log__ask--float" : ""}`} ref={askRef}>
              {ask.node}
            </div>
          )}
        </div>
        {photo && (
          <div className="lightbox" role="dialog" aria-label={tr("session.transcriptPhoto")} onClick={() => setPhoto(null)}>
            <img src={photo} alt="" />
          </div>
        )}
      </div>
      {/* 바닥이 아닐 때만 칸 아래 작은 낱말 하나: 카드가 칸 밖이면 「질문 1 ↓」, 아니면 「맨 아래로 ↓」 */}
      {ask && askHidden ? (
        <CardsJump label={ask.label} onJump={showAsk} />
      ) : (
        !atEnd && !ask && turns.length > 0 && <JumpPill label={live ? tr("session.jumpRunning") : tr("session.jumpLatest")} seal={live} ariaLabel={tr("session.jumpLatestAria")} onJump={goEnd} />
      )}
    </div>
  );
}

/** 차례 머리를 맞출 자리: 칸 위에서 띠 높이 + 12 */
function landing(col: HTMLElement): number {
  return (col.querySelector<HTMLElement>(".ccs-strip")?.offsetHeight ?? 0) + 12;
}

/** 카드 머리의 기록 안 위치(px, scrollTop 과 같은 자) */
function askTop(el: HTMLElement, card: HTMLElement): number {
  return card.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
}

/** 카드가 칸 밖인가(순수): 카드 머리가 칸 아래 끝에서 48px 안쪽까지 오지 않았으면 밖. 카드는 늘 기록 맨 끝이라 위로 넘어가는 일은 없다 */
export function askOutOfView(scrollTop: number, clientHeight: number, cardTop: number): boolean {
  return cardTop > scrollTop + clientHeight - 48;
}

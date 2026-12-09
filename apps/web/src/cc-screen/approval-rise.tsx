// 승인·질문이 줄 위로 올라오는 지면 — docs/design.md §5.4 「세션 화면」.
// 세션에게 말하는 줄 바로 위로 --paper-raised 지면이 올라와 승인 한 건(approvals.tsx ApprovalCard compact)을 그린다:
// lead 명조 질문 → 명령 → 주 단추 「허락」 + 낱말 「거절 · 나중에 · 자세히」. 「자세히」는 같은 얼굴 아래에 caption 줄만 덧붙인다.
// 여럿이면 맨 앞 하나만, 나머지는 「다음 2」 한 줄.
//
// 폰(J2-4): 펼친 지면은 화면 아래 절반 가까이를 덮는다. 대화를 위로 굴리거나 대화가 아닌 보기(문서·정보·메모…)에 있으면
// 지면이 한 줄 「● Bash 허락을 기다려요 — 허락 · 보기」로 접혀 본문을 돌려준다. 그 줄을 누르거나 대화 맨 아래로 오면 다시 펼친다.
// 접힌 줄의 「허락」은 한 번에 누른다(위험 표시가 붙은 명령만 「한 번 더」). 질문·폴더 신뢰는 줄에서 답하지 않고 「답하기」로 펼친다.
// 넓은 화면은 접지 않는다(fold 를 넘기지 않으면 예전 꼴 그대로).
import { useEffect, useRef, useState, type RefObject } from "react";
import { ConflictError, type Approval } from "../api.ts";
import { WordLinks } from "../design/index.ts";
import { toast } from "../ui/index.ts";
import { ApprovalCard, collapsedLine, decideApproval, isCcTrust } from "../approvals.tsx";

/** 접기 조절(폰만): folded 면 한 줄, onFold(true/false)로 바꾼다 */
export type RiseFold = { folded: boolean; onFold: (folded: boolean) => void };

/** 줄 위 지면(기다리는 것이 없으면 그리지 않는다) */
export function ApprovalRise({ cards, onChange, fold }: { cards: Approval[]; onChange: (a: Approval) => void; fold?: RiseFold | undefined }) {
  const [showAll, setShowAll] = useState(false);
  // 접힘·펼침이 한 번이라도 바뀐 뒤에만 settle 움직임(처음 오를 때는 rise 하나)
  const lastFolded = useRef(fold?.folded);
  const [shifted, setShifted] = useState(false);
  useEffect(() => {
    if (lastFolded.current !== fold?.folded) setShifted(true);
    lastFolded.current = fold?.folded;
  }, [fold?.folded]);
  const pending = cards.filter((c) => c.status === "pending");
  if (!pending.length) return null;
  const cls = `ccs-rise${shifted ? " ccs-rise--shift" : ""}`;
  if (fold?.folded)
    return (
      <section className={`${cls} ccs-rise--folded`} aria-label="이 세션이 묻는 것" id="ccs-cards">
        <FoldLine a={pending[0]!} more={pending.length - 1} onChange={onChange} onOpen={() => fold.onFold(false)} />
      </section>
    );
  const shown = showAll ? pending : pending.slice(0, 1);
  return (
    <section className={cls} aria-label="이 세션이 묻는 것" id="ccs-cards">
      {shown.map((a) => (
        <div key={a.id} className="ccs-rise__card">
          {/* 폰: 「나중에」는 지면을 한 줄로 접는다(넓은 화면은 카드 스스로 접힘) */}
          <ApprovalCard approval={a} onChange={onChange} compact {...(fold ? { onLater: () => fold.onFold(true) } : {})} />
        </div>
      ))}
      {pending.length > 1 && !showAll && (
        <WordLinks className="ccs-rise__more" items={[{ label: `다음 ${pending.length - 1}`, onClick: () => setShowAll(true) }]} />
      )}
    </section>
  );
}

/** 접힌 줄에서 바로 답할 수 있나: Claude Code 권한·OTTO 승인은 「허락」, 질문(고를 것)·폴더 신뢰는 펼쳐서만 */
export function foldAnswerable(a: Approval): boolean {
  const p = a.payload as { questions?: unknown } | undefined;
  return !isCcTrust(a) && !(a.source === "cc" && Array.isArray(p?.questions));
}

/** 위험 표시(지우기 등)가 붙은 권한: 접힌 줄에서는 「허락」을 두 번 눌러야 한다(명령 전체가 보이지 않는 자리라서) */
const foldDanger = (a: Approval) => a.source === "cc" && Boolean((a.payload as { danger?: boolean } | undefined)?.danger);

/**
 * 접힌 줄에서 허락 한 번(POST /api/approvals/:id/approve). 답한 카드를 onChange 로 넘긴다.
 * 이미 다른 곳에서 답했으면(ConflictError) 그 카드를 넘기고, 못 했으면 알림 한 줄 + false.
 */
export async function approveFromLine(a: Approval, onChange: (a: Approval) => void, decide = decideApproval): Promise<boolean> {
  try {
    onChange(await decide(a.id, "approve"));
    return true;
  } catch (e) {
    if (e instanceof ConflictError && e.approval) {
      onChange(e.approval);
      return false;
    }
    toast("허락하지 못했어요", { tone: "error", body: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** 접힌 한 줄: 인주 점 · 무엇을 기다리나 · 엿보기(mono) — 허락 · 보기 */
/** 위험 권한을 접힌 줄에서 한 번 눌렀을 때 제목 자리에 보이는 까닭(펼친 지면의 경고와 같은 말) */
export const FOLD_DANGER_TEXT = "지우는 명령이 들어 있어요";

export function FoldLine({ a, more, onChange, onOpen, initialArmed = false }: { a: Approval; more: number; onChange: (a: Approval) => void; onOpen: () => void; initialArmed?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(initialArmed);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  const line = collapsedLine(a);
  const answerable = foldAnswerable(a);
  const approve = async () => {
    if (foldDanger(a) && !armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    await approveFromLine(a, onChange);
    setBusy(false);
    setArmed(false);
  };
  return (
    <div className={armed ? "ccs-fold ccs-fold--armed" : "ccs-fold"} data-approval-id={a.id}>
      <button type="button" className="ccs-fold__open" onClick={onOpen} aria-expanded="false" aria-label={`${line.title} — 펼치기`}>
        <span className="ccs-fold__dot" aria-hidden="true" />
        {armed ? <span className="ccs-fold__title ccs-fold__title--warn">{FOLD_DANGER_TEXT}</span> : <span className="ccs-fold__title">{line.title}</span>}
        {!armed && line.peek && <span className="ccs-fold__peek">{line.peek}</span>}
        {!armed && more > 0 && <span className="ccs-fold__count">외 {more}</span>}
      </button>
      {/* 까닭을 읽어 주는 칸: 늘 있어야 바뀐 글을 알린다 */}
      <span className="d-sr" aria-live="polite">
        {armed ? `${FOLD_DANGER_TEXT}. 한 번 더 누르면 허락해요.` : ""}
      </span>
      {!armed && (
        <span className="ccs-fold__dash" aria-hidden="true">
          —
        </span>
      )}
      {answerable ? (
        <WordLinks
          className="ccs-fold__acts"
          items={[
            { label: busy ? "허락하는 중" : armed ? "한 번 더" : "허락", seal: true, disabled: busy, onClick: () => void approve(), ariaLabel: armed ? "한 번 더 눌러 허락" : `${line.title} — 허락` },
            { label: "보기", onClick: onOpen },
          ]}
        />
      ) : (
        <WordLinks className="ccs-fold__acts" items={[{ label: "답하기", seal: true, onClick: onOpen }]} />
      )}
    </div>
  );
}

/** 굴림 한 번을 본 값: 이번 scrollTop · 바로 앞 scrollTop · 바닥까지 남은 거리 */
export type FoldScroll = { top: number; prevTop: number; gap: number };

/** 대화 맨 아래로 본다(px) */
export const FOLD_BOTTOM = 48;
/** 이만큼 위로 떨어져 있어야 위로 굴렸을 때 접는다(px) — 바닥 근처에서 흔들려도 접혔다 펴졌다 하지 않게 */
export const FOLD_AWAY = 120;

/**
 * 굴림 뒤 접힘(순수 함수).
 * 대화: 위로 굴리고 바닥에서 FOLD_AWAY 넘게 떨어졌으면 접고, 아래로(또는 제자리) 와서 바닥 FOLD_BOTTOM 안이면 편다.
 * 대화가 아닌 보기: 손으로 굴리면(4px 넘게) 접는다 — 펼쳐 둔 지면도 글을 읽기 시작하면 다시 한 줄로.
 */
export function foldAfterScroll(folded: boolean, view: "chat" | "other", s: FoldScroll): boolean {
  if (view === "other") return Math.abs(s.top - s.prevTop) > 4 ? true : folded;
  if (s.gap < FOLD_BOTTOM && s.top >= s.prevTop) return false;
  if (s.top < s.prevTop - 4 && s.gap > FOLD_AWAY) return true;
  return folded;
}

/** 보기를 바꿨을 때: 대화는 펼친 채(대화는 바닥에서 열린다), 다른 보기는 접힌 채 */
export const foldOnView = (view: "chat" | "other") => view !== "chat";

/** 펼침을 누른 직후 이 동안은 굴림을 보지 않는다(지면이 커지며 생긴 굴림이 곧바로 다시 접지 않게) */
const FOLD_GRACE_MS = 450;

/**
 * 폰 지면 접기 상태. host 안의 보기 칸(.ccs-pane)에서 일어난 굴림만 본다(지면 안·입력 줄의 굴림은 무시).
 * enabled 가 아니면(넓은 화면) undefined — ApprovalRise 는 예전처럼 늘 펼친다.
 */
export function useRiseFold(host: RefObject<HTMLElement | null>, view: "chat" | "other", enabled: boolean): RiseFold | undefined {
  const [folded, setFolded] = useState(() => foldOnView(view));
  const grace = useRef(0);
  useEffect(() => {
    setFolded(foldOnView(view));
  }, [view]);
  useEffect(() => {
    const el = host.current;
    if (!el || !enabled) return;
    const tops = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t || typeof t.closest !== "function" || !t.closest(".ccs-pane")) return;
      const prevTop = tops.get(t) ?? t.scrollTop;
      tops.set(t, t.scrollTop);
      if (performance.now() < grace.current) return;
      const s = { top: t.scrollTop, prevTop, gap: t.scrollHeight - t.scrollTop - t.clientHeight };
      setFolded((f) => foldAfterScroll(f, view, s));
    };
    el.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => el.removeEventListener("scroll", onScroll, { capture: true });
  }, [host, view, enabled]);
  if (!enabled) return undefined;
  return {
    folded,
    onFold: (f) => {
      if (!f) grace.current = performance.now() + FOLD_GRACE_MS;
      setFolded(f);
    },
  };
}

// 세션이 묻는 것(승인·질문·폴더 신뢰) — docs/design.md §5.4 「세션 화면」.
// 2026-12-11 사용자 「질문카드가 다른 영역에 떠서 스크롤 올려도 계속 떠 있어 세션 영역이 너무 좁다 — 세션 영역에 띄워, 스크롤 올리면 안 보이게」:
// 대화에서는 입력 줄 위 고정 지면을 걷고, 카드가 대화 기록의 맨 끝(마지막 차례 뒤) 한 항목으로 들어간다(ApprovalInline).
// 위로 굴리면 기록과 함께 밀려 올라가 사라지고, 그동안은 대화 칸 아래 작은 「질문 1 ↓」(CardsJump)만 남는다.
// 카드 얼굴은 그대로(approvals.tsx ApprovalCard compact): lead 명조 질문 → 명령 → 주 단추 「허락」 + 낱말 「거절 · 나중에 · 자세히」.
// 여럿이면 맨 앞 하나만, 나머지는 「다음 2」 한 줄. 「나중에」는 카드 스스로 한 줄로 접는다.
// 폰의 다른 보기(정보·문서…)는 맨 아래 한 줄(ApprovalDock → FoldLine)만 — 「답하기·보기」는 대화로 가서 카드를 보인다.
import { useEffect, useState } from "react";
import { ConflictError, type Approval } from "../api.ts";
import { WordLinks } from "../design/index.ts";
import { toast } from "../ui/index.ts";
import { t, useT } from "../i18n.ts";
import { ApprovalCard, collapsedLine, decideApproval, isCcTrust } from "../approvals.tsx";

const pendingOf = (cards: Approval[]) => cards.filter((c) => c.status === "pending");
const isQuestion = (a: Approval) => a.source === "cc" && Array.isArray((a.payload as { questions?: unknown } | undefined)?.questions);

/** 대화 기록 맨 끝의 카드(기다리는 것이 없으면 그리지 않는다) */
export function ApprovalInline({ cards, onChange }: { cards: Approval[]; onChange: (a: Approval) => void }) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const pending = pendingOf(cards);
  if (!pending.length) return null;
  const shown = showAll ? pending : pending.slice(0, 1);
  return (
    <section className="ccs-pend" aria-label={t("session.approvalRiseAsks")} id="ccs-cards">
      {shown.map((a) => (
        <div key={a.id} className="ccs-pend__card">
          <ApprovalCard approval={a} onChange={onChange} compact />
        </div>
      ))}
      {pending.length > 1 && !showAll && <WordLinks className="ccs-pend__more" items={[{ label: t("session.approvalRiseNext", { n: pending.length - 1 }), onClick: () => setShowAll(true) }]} />}
    </section>
  );
}

/** 카드가 칸 밖일 때 뜨는 작은 낱말의 글: 「질문 1」 · 「허락 2」 · 섞이면 「답할 것 3」. 기다리는 것이 없으면 null */
export function jumpLabel(cards: Approval[]): string | null {
  const pending = pendingOf(cards);
  if (!pending.length) return null;
  const n = pending.length;
  return pending.every(isQuestion) ? t("session.approvalRiseJumpQuestion", { n }) : pending.every((a) => !isQuestion(a) && !isCcTrust(a)) ? t("session.approvalRiseJumpAllow", { n }) : t("session.approvalRiseJumpMixed", { n });
}

/** 카드로 가는 작은 낱말(고정 지면 아님) — 누르면 기록을 카드까지 굴린다 */
export function CardsJump({ label, onJump }: { label: string; onJump: () => void }) {
  const t = useT();
  return <JumpPill label={label} seal ariaLabel={t("session.approvalRiseJumpAria", { label })} onJump={onJump} />;
}

/** 기록 칸 아래의 작은 알약: 낱말 + ↓. seal 이면 인주 점(기다림·도는 중) */
export function JumpPill({ label, seal = false, ariaLabel, onJump }: { label: string; seal?: boolean; ariaLabel: string; onJump: () => void }) {
  return (
    <button type="button" className="ccs-jump" onClick={onJump} aria-label={ariaLabel}>
      {seal && <span className="ccs-jump__dot" aria-hidden="true" />}
      {label}
      <span aria-hidden="true"> ↓</span>
    </button>
  );
}

/** 폰의 다른 보기 맨 아래 한 줄: 맨 앞 카드의 FoldLine. 「답하기·보기」는 onOpen(대화로 가서 카드를 보인다) */
export function ApprovalDock({ cards, onChange, onOpen }: { cards: Approval[]; onChange: (a: Approval) => void; onOpen: () => void }) {
  const t = useT();
  const pending = pendingOf(cards);
  if (!pending.length) return null;
  return (
    <section className="ccs-dockcard" aria-label={t("session.approvalRiseAsks")}>
      <FoldLine a={pending[0]!} more={pending.length - 1} onChange={onChange} onOpen={onOpen} />
    </section>
  );
}

/** 접힌 줄에서 바로 답할 수 있나: Claude Code 권한·OTTO 승인은 「허락」, 질문(고를 것)·폴더 신뢰는 펼쳐서만 */
export function foldAnswerable(a: Approval): boolean {
  return !isCcTrust(a) && !isQuestion(a);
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
    toast(t("session.approvalRiseApproveFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** 위험 권한을 접힌 줄에서 한 번 눌렀을 때 제목 자리에 보이는 까닭(펼친 지면의 경고와 같은 말) */
export const foldDangerText = () => t("session.approvalRiseDanger");

/** 접힌 한 줄: 인주 점 · 무엇을 기다리나 · 엿보기(mono) — 허락 · 보기 */
export function FoldLine({ a, more, onChange, onOpen, initialArmed = false }: { a: Approval; more: number; onChange: (a: Approval) => void; onOpen: () => void; initialArmed?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(initialArmed);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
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
      <button type="button" className="ccs-fold__open" onClick={onOpen} aria-expanded="false" aria-label={t("session.approvalRiseExpandAria", { title: line.title })}>
        <span className="ccs-fold__dot" aria-hidden="true" />
        {armed ? <span className="ccs-fold__title ccs-fold__title--warn">{foldDangerText()}</span> : <span className="ccs-fold__title">{line.title}</span>}
        {!armed && line.peek && <span className="ccs-fold__peek">{line.peek}</span>}
        {!armed && more > 0 && <span className="ccs-fold__count">{t("session.approvalRiseMore", { n: more })}</span>}
      </button>
      {/* 까닭을 읽어 주는 칸: 늘 있어야 바뀐 글을 알린다 */}
      <span className="d-sr" aria-live="polite">
        {armed ? t("session.approvalRiseDangerSr", { danger: foldDangerText() }) : ""}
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
            { label: busy ? t("session.approvalRiseApproving") : armed ? t("session.approvalRiseOnceMore") : t("session.approvalRiseApprove"), seal: true, disabled: busy, onClick: () => void approve(), ariaLabel: armed ? t("session.approvalRiseOnceMoreAria") : t("session.approvalRiseApproveAria", { title: line.title }) },
            { label: t("session.approvalRiseView"), onClick: onOpen },
          ]}
        />
      ) : (
        <WordLinks className="ccs-fold__acts" items={[{ label: t("session.approvalRiseAnswer"), seal: true, onClick: onOpen }]} />
      )}
    </div>
  );
}

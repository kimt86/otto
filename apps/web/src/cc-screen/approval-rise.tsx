// 승인·질문이 줄 위로 올라오는 지면 — docs/design.md §5.4 「세션 화면」.
// 세션에게 말하는 줄 바로 위로 --paper-raised 지면이 올라와 lead 명조로 묻는다. 권한 요청은 주 단추 「허락」 + 낱말 「거절」 + 「자세히」.
// 질문(선택지)·신뢰 질문은 같은 지면 안에 승인 카드(approvals.tsx ApprovalCard compact)를 그대로 펼친다 — 고르는 길이 길어서.
// 여럿이면 맨 앞 하나만 크게, 나머지는 「다음 2」 한 줄.
import { useState, type ReactNode } from "react";
import { ConflictError, type Approval } from "../api.ts";
import { Button, WordLink } from "../design/index.ts";
import { ApprovalCard, briefTitle, cardHead, decideApproval, isCcPermission, parseCcDetail } from "../approvals.tsx";

/** 정책의 위험 까닭을 사람 말로(「위험 패턴: \\brm…」 같은 정규식은 보이지 않는다) */
export function plainDanger(reason: string): string {
  if (/위험 패턴|\\b|[[\]*+]{2,}/.test(reason)) return /rm|삭제|지우/.test(reason) ? "지우는 명령이 들어 있어요. 되돌리기 어려워요." : "되돌리기 어려운 명령일 수 있어요.";
  return reason;
}

/** 권한 요청 한 장의 글(순수): 묻는 문장 · 무엇(명령) · 위험 까닭 */
export function riseText(a: Approval): { eyebrow: string; question: string; what: string; danger: string | null } {
  const h = cardHead(a);
  const p = parseCcDetail(a.detail);
  const tool = h.tool ?? p.fields["도구"] ?? null;
  const what = p.body.split("\n").slice(0, 6).join("\n").trim();
  return {
    eyebrow: p.dangerReason ? "확인 필요" : "허락할까요",
    question: tool ? `${tool} 를 실행해도 될까요?` : briefTitle(a).title,
    what,
    danger: p.dangerReason ? plainDanger(p.dangerReason) : null,
  };
}

function PermissionRise({ a, onChange, eyebrow }: { a: Approval; onChange: (a: Approval) => void; eyebrow?: ReactNode }) {
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const t = riseText(a);
  const act = async (kind: "approve" | "deny") => {
    setBusy(kind);
    setError(null);
    try {
      onChange(await decideApproval(a.id, kind));
    } catch (e) {
      if (e instanceof ConflictError && e.approval) onChange(e.approval);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  if (open) return <ApprovalCard approval={a} onChange={onChange} compact onLater={() => setOpen(false)} />;
  return (
    <div className="ccs-rise__card" data-kind="permission">
      <p className={`ccs-rise__eyebrow t-label${t.danger ? " t-seal" : ""}`}>{eyebrow ?? t.eyebrow}</p>
      <p className="ccs-rise__q t-lead">{t.question}</p>
      {t.what && <pre className="ccs-rise__what">{t.what}</pre>}
      {t.danger && <p className="ccs-rise__danger t-caption">{t.danger}</p>}
      {error && <p className="ccs-rise__danger t-caption">{error}</p>}
      <div className="ccs-rise__acts">
        <Button onClick={() => void act("approve")} busy={busy === "approve"} disabled={busy !== null}>
          허락
        </Button>
        <WordLink label="거절" onClick={() => void act("deny")} disabled={busy !== null} />
        <WordLink label="자세히" onClick={() => setOpen(true)} />
      </div>
    </div>
  );
}

/** 줄 위 지면(기다리는 것이 없으면 그리지 않는다) */
export function ApprovalRise({ cards, onChange }: { cards: Approval[]; onChange: (a: Approval) => void }) {
  const [showAll, setShowAll] = useState(false);
  const pending = cards.filter((c) => c.status === "pending");
  if (!pending.length) return null;
  const shown = showAll ? pending : pending.slice(0, 1);
  return (
    <section className="ccs-rise" aria-label="이 세션이 묻는 것" id="ccs-cards">
      {shown.map((a) =>
        isCcPermission(a) ? (
          <PermissionRise key={a.id} a={a} onChange={onChange} />
        ) : (
          <div key={a.id} className="ccs-rise__card" data-kind="card">
            <ApprovalCard approval={a} onChange={onChange} compact />
          </div>
        ),
      )}
      {pending.length > 1 && !showAll && (
        <p className="ccs-rise__more">
          <WordLink label={`다음 ${pending.length - 1}`} onClick={() => setShowAll(true)} />
        </p>
      )}
    </section>
  );
}

/** 승인 한 장(승인함 지면용): 권한 요청은 같은 지면 글(lead 질문 + 「허락」 + 「거절」), 그 밖은 승인 카드 */
export function RiseOne({ a, onChange, eyebrow }: { a: Approval; onChange: (a: Approval) => void; eyebrow?: ReactNode }) {
  return isCcPermission(a) ? (
    <PermissionRise a={a} onChange={onChange} {...(eyebrow !== undefined ? { eyebrow } : {})} />
  ) : (
    <div className="ccs-rise__card" data-kind="card">
      <ApprovalCard approval={a} onChange={onChange} compact />
    </div>
  );
}

// 승인·질문이 줄 위로 올라오는 지면 — docs/design.md §5.4 「세션 화면」.
// 세션에게 말하는 줄 바로 위로 --paper-raised 지면이 올라와 승인 한 건(approvals.tsx ApprovalCard compact)을 그린다:
// lead 명조 질문 → 명령 → 주 단추 「허락」 + 낱말 「거절 · 나중에 · 자세히」. 「자세히」는 같은 얼굴 아래에 caption 줄만 덧붙인다.
// 여럿이면 맨 앞 하나만, 나머지는 「다음 2」 한 줄.
import { useState } from "react";
import type { Approval } from "../api.ts";
import { WordLink } from "../design/index.ts";
import { ApprovalCard } from "../approvals.tsx";

/** 줄 위 지면(기다리는 것이 없으면 그리지 않는다) */
export function ApprovalRise({ cards, onChange }: { cards: Approval[]; onChange: (a: Approval) => void }) {
  const [showAll, setShowAll] = useState(false);
  const pending = cards.filter((c) => c.status === "pending");
  if (!pending.length) return null;
  const shown = showAll ? pending : pending.slice(0, 1);
  return (
    <section className="ccs-rise" aria-label="이 세션이 묻는 것" id="ccs-cards">
      {shown.map((a) => (
        <div key={a.id} className="ccs-rise__card">
          <ApprovalCard approval={a} onChange={onChange} compact />
        </div>
      ))}
      {pending.length > 1 && !showAll && (
        <p className="ccs-rise__more">
          <WordLink label={`다음 ${pending.length - 1}`} onClick={() => setShowAll(true)} />
        </p>
      )}
    </section>
  );
}

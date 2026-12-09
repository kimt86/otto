// 영수증 줄 — docs/design.md §3 Receipt·§5.6. OTTO 가 한 일은 문장 안이 아니라 그 아래 괘선 사이 한 줄:
//   「할 일 넣음 · 내일 15:00 치과 — 되돌리기」. 확인이 필요한 쓰기는 같은 꼴 + 「넣기 · 그만」. 대화 안에서는 계속 남는다.
//   되돌린 것은 글 위로 줄이 그어지고 「되돌림」, 못 한 것은 인주 눈썹 글 「확인 필요」.
import type { ReceiptView } from "./conversation-model.ts";
import { Icon } from "../design/icon.tsx";

export interface ReceiptActs {
  onUndo?: (runId: number) => void;
  onApprove?: (approvalId: string) => void;
  onDeny?: (approvalId: string) => void;
  /** 누르는 중인 영수증 key */
  busy?: string | null;
  /** 단추가 실패한 영수증(그 줄 아래 「확인 필요」 한 줄) */
  fail?: ReceiptFail | null;
}

export interface ReceiptFail {
  key: string;
  text: string;
}

/**
 * 「들은 것 화면 와이어 그리기 · 내일 10:00」 → 가운뎃점이 줄 끝·줄 머리에 홀로 남지 않게 「· 내일 10:00」을 한 덩이로.
 * 뒤쪽 짧은 조각(12자까지)은 통째로, 첫 조각·긴 조각은 점과 첫 낱말만 묶는다(앞 낱말 바로 뒤에 붙어 있게).
 */
export function DotJoined({ text, lead = false }: { text: string; lead?: boolean }) {
  const parts = text.split(" · ");
  return (
    <>
      {parts.map((p, i) => {
        if (i === 0 && !lead) return <span key={i}>{p}</span>;
        const sep = " ";
        if (i > 0 && p.length <= 12)
          return (
            <span key={i}>
              {sep}
              <span className="otto-nb">
                <span aria-hidden="true">·</span>
                {"\u00a0"}
                {p}
              </span>
            </span>
          );
        const sp = p.indexOf(" ");
        const head = sp > 0 ? p.slice(0, sp) : p;
        const rest = sp > 0 ? p.slice(sp) : "";
        return (
          <span key={i}>
            {sep}
            <span className="otto-nb">
              <span aria-hidden="true">·</span>
              {"\u00a0"}
              {head}
            </span>
            {rest}
          </span>
        );
      })}
    </>
  );
}

export function ReceiptLine({ r, acts = {} }: { r: ReceiptView; acts?: ReceiptActs }) {
  const busy = acts.busy === r.key;
  const off = r.state === "undone" || r.state === "denied";
  const fail = acts.fail?.key === r.key ? acts.fail.text : null;
  return (
    <>
      <div className="otto-receipt" data-state={r.state} data-receipt={r.key} aria-busy={busy || undefined}>
        <p className="otto-receipt__what">
          {r.state === "failed" && <span className="t-label otto-receipt__flag">확인 필요</span>}
          <span className={`otto-receipt__word${off ? " otto-receipt__word--off" : ""}`}>{r.what}</span>
          {r.where && (
            <span className={`otto-receipt__where${off ? " otto-receipt__word--off" : ""}`}>
              <DotJoined text={r.where} lead />
            </span>
          )}
        </p>
        <span className="otto-receipt__acts">
          {r.state === "done" && r.runId !== undefined && acts.onUndo && (
            <>
              <span className="otto-receipt__dash" aria-hidden="true">
                —
              </span>
              <button type="button" className="otto-receipt__act" disabled={busy} data-undo={r.runId} onClick={() => acts.onUndo?.(r.runId!)}>
                <Icon name="undo" size={14} />
                되돌리기
              </button>
            </>
          )}
          {r.state === "asked" && r.approvalId && (
            <>
              <button type="button" className="otto-receipt__act otto-receipt__act--seal" disabled={busy} data-approve={r.approvalId} onClick={() => acts.onApprove?.(r.approvalId!)}>
                넣기
              </button>
              <span className="otto-receipt__sep" aria-hidden="true">
                ·
              </span>
              <button type="button" className="otto-receipt__act" disabled={busy} data-deny={r.approvalId} onClick={() => acts.onDeny?.(r.approvalId!)}>
                그만
              </button>
            </>
          )}
          {r.state === "undone" && <span className="t-caption otto-receipt__note">되돌림</span>}
        </span>
      </div>
      {fail && (
        <p className="otto-receipt__fail" role="status">
          <span className="t-label">확인 필요</span>
          <span className="t-caption">{fail}</span>
        </p>
      )}
    </>
  );
}

/** 영수증 여럿(괘선 사이에 줄줄이) */
export function Receipts({ items, acts }: { items: ReceiptView[]; acts?: ReceiptActs }) {
  if (!items.length) return null;
  return (
    <div className="otto-receipts" aria-label="OTTO 가 한 일">
      {items.map((r) => (
        <ReceiptLine key={r.key} r={r} {...(acts ? { acts } : {})} />
      ))}
    </div>
  );
}

// 영수증 줄 — docs/design.md §3 Receipt·§5.6. OTTO 가 한 일은 문장 안이 아니라 그 아래 괘선 사이 한 줄:
//   「할 일 넣음 · 내일 15:00 치과 — 되돌리기」. 확인이 필요한 쓰기는 같은 꼴 + 「넣기 · 그만」. 대화 안에서는 계속 남는다.
//   되돌린 것은 글 위로 줄이 그어지고 「되돌림」, 못 한 것은 인주 눈썹 글 「확인 필요」.
import type { ReceiptView } from "./conversation-model.ts";
import { useT } from "../i18n.ts";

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
 * 「들은 것 화면 와이어 그리기 · 내일 10:00」 → [넣은 것, 시각 덩어리]. 괘선 사이 한 줄을 지키려고
 * 넣은 것만 말줄임으로 줄고 뒤 조각(시각·자리)은 줄지 않는 한 덩어리다(J1-6 다듬기).
 */
export function splitWhere(where: string): [string, string] {
  const parts = where.split(" · ");
  return [parts[0] ?? "", parts.slice(1).join(" · ")];
}

/** 영수증 한 줄의 글: 「할 일 넣음 · 점심 도시락 싸기 · 내일 08:00」 — 넣은 것만 말줄임, 시각은 한 덩어리 */
export function ReceiptWhat({ word, where, off = false, flag = false }: { word: string; where: string; off?: boolean; flag?: boolean }) {
  const t = useT();
  const [title, when] = splitWhere(where);
  const offCls = off ? " otto-receipt__word--off" : "";
  return (
    <p className="otto-receipt__what">
      {flag && <span className="t-label otto-receipt__flag">{t("otto.needsCheck")}</span>}
      <span className={`otto-receipt__word${offCls}`}>{word}</span>
      {title && (
        <span className={`otto-receipt__title${offCls}`} title={title}>
          {" "}
          <span className="otto-receipt__dot" aria-hidden="true">
            ·
          </span>{" "}
          {title}
        </span>
      )}
      {when && (
        <span className={`otto-receipt__when${offCls}`}>
          {" "}
          <span className="otto-receipt__dot" aria-hidden="true">
            ·
          </span>{" "}
          {when}
        </span>
      )}
    </p>
  );
}

export function ReceiptLine({ r, acts = {} }: { r: ReceiptView; acts?: ReceiptActs }) {
  const t = useT();
  const busy = acts.busy === r.key;
  const off = r.state === "undone" || r.state === "denied";
  const fail = acts.fail?.key === r.key ? acts.fail.text : null;
  return (
    <>
      <div className="otto-receipt" data-state={r.state} data-receipt={r.key} aria-busy={busy || undefined}>
        <ReceiptWhat word={r.what} where={r.where} off={off} flag={r.state === "failed"} />
        <span className="otto-receipt__acts">
          {r.state === "done" && r.runId !== undefined && acts.onUndo && (
            <>
              <span className="otto-receipt__dash" aria-hidden="true">
                —
              </span>
              <button type="button" className="otto-receipt__act" disabled={busy} data-undo={r.runId} onClick={() => acts.onUndo?.(r.runId!)}>
                {t("otto.undo")}
              </button>
            </>
          )}
          {r.state === "asked" && r.approvalId && (
            <>
              <button type="button" className="otto-receipt__act otto-receipt__act--seal" disabled={busy} data-approve={r.approvalId} onClick={() => acts.onApprove?.(r.approvalId!)}>
                {t("otto.approve")}
              </button>
              <span className="otto-receipt__sep" aria-hidden="true">
                ·
              </span>
              <button type="button" className="otto-receipt__act" disabled={busy} data-deny={r.approvalId} onClick={() => acts.onDeny?.(r.approvalId!)}>
                {t("otto.deny")}
              </button>
            </>
          )}
          {r.state === "undone" && <span className="t-caption otto-receipt__note">{t("otto.undone")}</span>}
        </span>
      </div>
      {fail && (
        <p className="otto-receipt__fail" role="status">
          <span className="t-label">{t("otto.needsCheck")}</span>
          <span className="t-caption">{fail}</span>
        </p>
      )}
    </>
  );
}

/** 영수증 여럿(괘선 사이에 줄줄이) */
export function Receipts({ items, acts }: { items: ReceiptView[]; acts?: ReceiptActs }) {
  const t = useT();
  if (!items.length) return null;
  return (
    <div className="otto-receipts" aria-label={t("otto.didThings")}>
      {items.map((r) => (
        <ReceiptLine key={r.key} r={r} {...(acts ? { acts } : {})} />
      ))}
    </div>
  );
}

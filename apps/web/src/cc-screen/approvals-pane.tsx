// 승인함 #/workshop/approvals — docs/design.md §3 부품으로 다시 짠 지면(J1-4 다듬기, 2026-12-09).
// 차례: 낱말 줄(CcNav) → 눈썹 「Claude Code」 · display 「승인함」 · 한 문장 →
//   장 「기다리는 것」(승인 한 건 = approvals.tsx ApprovalCard: Row + Lead + 「허락」 + 낱말. 답하면 그 자리에 영수증 한 줄)
//   → 장 「내가 정한 것」(내가 허락·거절한 것 — 감사 로그 approval.approved·denied)
//   → 장 「OTTO 가 대신 정한 것」(정책이 묻지 않고 허락한 도구와 전하지 못한 답 — cc.permission.auto_allowed·delivery_failed).
// 위험 표시가 붙은 것은 여기서 허락을 두 번 눌러야 한다(앞뒤 맥락 없이 누르는 곳). ?card=<id> 로 오면 그 건으로 스크롤하고 왼쪽 인주 선.
import { useEffect, useRef, useState } from "react";
import { api, AuthError, type Approval, type AuditEntry } from "../api.ts";
import { ApprovalCard, whenShort } from "../approvals.tsx";
import { Chapter, EmptyLine, Row, WordLink } from "../design/index.ts";
import { actParts } from "./approval-parts.ts";
import { t, useT } from "../i18n.ts";
import { CcNav } from "./toolbar.tsx";
import "../approvals.css";

/** 자동 판단 줄에 넣는 감사 로그 행동과 낱말(실패만 인주) */
export const AUTO_ACTIONS: Record<string, { label: string; check: boolean }> = {
  "cc.permission.auto_allowed": { get label() { return t("session.approvalsPaneAutoAllowed"); }, check: false },
  "cc.permission.delivery_failed": { get label() { return t("session.approvalsPaneDeliveryFailed"); }, check: true },
};
/** 내가 정한 것 */
export const MINE_ACTIONS: Record<string, string> = {
  get "approval.approved"() { return t("session.approvalsPaneApproved"); },
  get "approval.denied"() { return t("session.approvalsPaneDenied"); },
};
/** 감사 로그를 이만큼 받아 거른다(core 상한 500) — 오래된 판단은 빠진다 */
export const AUDIT_LIMIT = 500;

export const autoRows = (log: AuditEntry[]) => log.filter((e) => e.action in AUTO_ACTIONS);
export const mineRows = (log: AuditEntry[]) => log.filter((e) => e.action in MINE_ACTIONS);

const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v));

/** 주소 #/workshop/approvals?card=<id> 의 id(없으면 null) */
export function focusCardOf(hash: string): string | null {
  const i = hash.indexOf("?");
  return i < 0 ? null : new URLSearchParams(hash.slice(i + 1)).get("card") || null;
}

/** 내가 정한 것 한 줄: 감사 요약 「Claude Code 권한 · otto-ui · 기록 화면 시안: Bash rm -rf …」 → 누구 / 무엇 */
export function mineLine(e: AuditEntry): { who: string; tool: string | null; what: string; word: string } {
  const summary = str(e.detail.summary);
  const cc = /^Claude Code /.test(summary);
  const p = actParts({ source: cc ? "cc" : "agent", summary, payload: undefined, action: e.target });
  const text = p.text || summary || e.target;
  // Claude Code 권한은 「Bash rm -rf …」 — 도구 이름과 명령(mono)을 가른다
  const m = cc && p.kind === t("session.approvalPartsPermission") ? /^(\S+)\s+([\s\S]+)$/.exec(text) : null;
  return { who: (p.who || (cc ? "Claude Code" : "OTTO")).replace(" · ", " / "), tool: m ? m[1]! : null, what: m ? m[2]! : text, word: MINE_ACTIONS[e.action] ?? "" };
}

export function ApprovalsPane({ pending, now, refreshKey, onChange, onError, nav = false }: { pending: Approval[]; now: number; refreshKey: number; onChange: () => void; onError: (e: unknown) => void; /** 위에 코드 칸 낱말 줄을 그린다 */ nav?: boolean }) {
  const t = useT();
  const cards = pending.filter((a) => a.source === "cc" && a.status === "pending");
  const [log, setLog] = useState<AuditEntry[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  /** 이 화면에서 답한 건 — 그 자리에 영수증으로 남긴다 */
  const [done, setDone] = useState<Approval[]>([]);
  /** 처음 본 차례(답한 뒤에도 같은 자리) */
  const order = useRef<string[]>([]);
  for (const a of cards) if (!order.current.includes(a.id)) order.current.push(a.id);
  const byId = new Map<string, Approval>([...cards.map((a) => [a.id, a] as const), ...done.map((a) => [a.id, a] as const)]);
  const shown = order.current.map((id) => byId.get(id)).filter((a): a is Approval => !!a);
  const waiting = shown.filter((a) => a.status === "pending" && !done.some((d) => d.id === a.id)).length;

  // 주소가 바뀌면 App 이 다시 그리므로 여기서 읽으면 된다
  const focus = typeof location === "undefined" ? null : focusCardOf(location.hash);
  const focusShown = focus !== null && cards.some((a) => a.id === focus);
  useEffect(() => {
    if (!focusShown) return;
    const timer = setTimeout(() => document.querySelector(`[data-approval-id="${CSS.escape(focus!)}"]`)?.scrollIntoView({ block: "center" }), 60);
    return () => clearTimeout(timer);
  }, [focus, focusShown]);
  useEffect(() => {
    let alive = true;
    api
      .audit(AUDIT_LIMIT)
      .then((l) => {
        if (!alive) return;
        setLog(l);
        setProblem(null);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        else setProblem(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [refreshKey, again, onError]);

  const decide = (a: Approval) => {
    if (a.status !== "pending") setDone((d) => [...d.filter((x) => x.id !== a.id), a]);
    setAgain((n) => n + 1);
    onChange();
  };
  const auto = log ? autoRows(log) : [];
  const mine = log ? mineRows(log) : [];
  const failLine = (
    <p className="t-caption apx-fail">
      {t("session.approvalsPaneLogFail")} · <WordLink label={t("session.approvalsPaneRetry")} onClick={() => setAgain((n) => n + 1)} />
    </p>
  );

  return (
    <article className="apx" aria-label={t("session.approvalsPaneTitle")}>
      {nav && <CcNav pane="approvals" approvals={cards.length} />}
      <header className="apx-head">
        <p className="t-label apx-head__eyebrow">Claude Code</p>
        <h1 className="t-display apx-head__title">{t("session.approvalsPaneTitle")}</h1>
        <p className="t-body apx-head__sub">{t("session.approvalsPaneSub")}</p>
      </header>

      <Chapter title={waiting ? <span className="t-seal">{t("session.approvalsPaneWaitingN", { n: waiting })}</span> : t("session.approvalsPaneWaiting")} className="apx-ch">
        {shown.length > 0 && (
          <ul className="apx-list">
            {shown.map((a) => (
              <li key={a.id} className="apx-item">
                <ApprovalCard approval={byId.get(a.id)!} onChange={decide} confirmDanger focused={a.id === focus} />
              </li>
            ))}
          </ul>
        )}
        {waiting === 0 && <EmptyLine sentence={t("session.approvalsPaneEmpty")} sub={t("session.approvalsPaneEmptySub")} />}
      </Chapter>

      <Chapter title={t("session.approvalsPaneMine")} meta={t("session.approvalsPaneMineMeta")} className="apx-ch">
        {problem ? (
          failLine
        ) : log === null ? (
          <div className="apx-wait" aria-busy="true" />
        ) : mine.length === 0 ? (
          <p className="t-body apx-quiet">{t("session.approvalsPaneMineEmpty")}</p>
        ) : (
          <ul className="apx-rows">
            {mine.slice(0, 12).map((e) => {
              const m = mineLine(e);
              return (
                <Row key={e.id} as="li" lead={whenShort(e.ts, now)} sub={`${m.word} · ${m.who}`} muted={e.action === "approval.denied"}>
                  {m.tool ? (
                    <>
                      <span className="apx-tool">{m.tool}</span>
                      <span className="apx-what"> {m.what}</span>
                    </>
                  ) : (
                    m.what
                  )}
                </Row>
              );
            })}
          </ul>
        )}
      </Chapter>

      <Chapter title={t("session.approvalsPaneAuto")} meta={t("session.approvalsPaneAutoMeta")} className="apx-ch">
        {problem ? (
          failLine
        ) : log === null ? (
          <div className="apx-wait" aria-busy="true" />
        ) : auto.length === 0 ? (
          <p className="t-body apx-quiet">{t("session.approvalsPaneAutoEmpty")}</p>
        ) : (
          <ul className="apx-rows">
            {auto.slice(0, 40).map((e) => {
              const b = AUTO_ACTIONS[e.action]!;
              const what = str(e.detail.what) || str(e.detail.cwd) || str(e.detail.error);
              const tool = str(e.detail.tool) || e.target;
              return (
                <Row
                  key={e.id}
                  as="li"
                  lead={whenShort(e.ts, now)}
                  sub={[b.check ? null : b.label, str(e.detail.reason)].filter(Boolean).join(" · ") || undefined}
                  trail={b.check ? <span className="t-label t-seal">{b.label}</span> : undefined}
                >
                  <span className="apx-tool">{tool}</span>
                  {what && <span className="apx-what"> {what}</span>}
                </Row>
              );
            })}
          </ul>
        )}
      </Chapter>
    </article>
  );
}

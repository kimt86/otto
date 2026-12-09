// 승인함 — Claude Code 메뉴 안 칸(#/workshop/approvals, 설계서 §5.5·그림 11). 한눈에의 승인은 그대로 둔다(계획 D3).
// 위: 기다리는 Claude Code 권한·질문 카드(위험 표시는 두 번 눌러 허용 — 앞뒤 맥락 없이 누르는 곳이라 한눈에와 같게).
// ?card=<승인 id>(한눈에 신뢰 질문 줄 등에서 옴): 그 카드로 스크롤하고 강조 테두리.
// 아래: 「OTTO 가 대신 한 판단」 — 감사 로그(/api/audit, 최근 500줄)에서 cc.permission.auto_allowed·delivery_failed 만 골라 표로.
import { useEffect, useState } from "react";
import { api, AuthError, type Approval, type AuditEntry } from "../api.ts";
import { parseCcDetail } from "../approvals.tsx";
import { ago } from "../sessions.tsx";
import { Chapter, WordLink } from "../design/index.ts";
import { RiseOne } from "./approval-rise.tsx";
import { CcNav } from "./toolbar.tsx";
import "../approvals.css";

/** 자동 판단 줄에 넣는 감사 로그 행동과 상태 낱말(색 점 없음 — 실패만 인주 「확인 필요」 말투) */
export const AUTO_ACTIONS: Record<string, { label: string; check: boolean }> = {
  "cc.permission.auto_allowed": { label: "자동 허용", check: false },
  "cc.permission.delivery_failed": { label: "전달 실패", check: true },
};
/** 감사 로그를 이만큼 받아 거른다(core 상한 500) — 오래된 판단은 빠진다 */
export const AUDIT_LIMIT = 500;

export const autoRows = (log: AuditEntry[]) => log.filter((e) => e.action in AUTO_ACTIONS);

const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v));

/** 주소 #/workshop/approvals?card=<id> 의 카드 id(없으면 null) */
export function focusCardOf(hash: string): string | null {
  const i = hash.indexOf("?");
  return i < 0 ? null : new URLSearchParams(hash.slice(i + 1)).get("card") || null;
}

/** 승인 한 장 위 눈썹 글: 「otto-ui / 기록 화면 시안 · 9시간 남음」 */
function cardEyebrow(a: Approval, now: number): string {
  const p = (a.payload ?? {}) as { host?: string; sessionId?: string };
  const fields = parseCcDetail(a.detail).fields;
  const who = fields["세션"]?.replace(/\s*\([^)]*\)\s*$/, "").replace(" · ", " / ") ?? p.host ?? "";
  const left = a.expiresAt ? Date.parse(a.expiresAt) - now : 0;
  const leftWord = left > 3600_000 ? `${Math.floor(left / 3600_000)}시간 남음` : left > 60_000 ? `${Math.floor(left / 60_000)}분 남음` : "";
  return [who, leftWord].filter(Boolean).join(" · ");
}

export function ApprovalsPane({ pending, now, refreshKey, onChange, onError, nav = false }: { pending: Approval[]; now: number; refreshKey: number; onChange: () => void; onError: (e: unknown) => void; /** 위에 코드 칸 낱말 줄을 그린다 */ nav?: boolean }) {
  const cards = pending.filter((a) => a.source === "cc" && a.status === "pending");
  const [log, setLog] = useState<AuditEntry[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  // 주소가 바뀌면 App 이 다시 그리므로 여기서 읽으면 된다
  const focus = typeof location === "undefined" ? null : focusCardOf(location.hash);
  const focusShown = focus !== null && cards.some((a) => a.id === focus);
  useEffect(() => {
    if (!focusShown) return;
    const t = setTimeout(() => document.querySelector(`[data-approval-id="${CSS.escape(focus!)}"]`)?.scrollIntoView({ block: "center" }), 60);
    return () => clearTimeout(t);
  }, [focus, focusShown]);
  useEffect(() => {
    let alive = true;
    api
      .audit(AUDIT_LIMIT)
      .then((l) => {
        if (!alive) return;
        setLog(autoRows(l));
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

  return (
    <article className="apx" aria-label="승인함">
      {nav && <CcNav pane="approvals" approvals={cards.length} />}
      <header className="apx-head">
        <p className="t-label apx-head__eyebrow">Claude Code</p>
        <h1 className="t-display apx-head__title">승인함</h1>
        <p className="t-body apx-head__sub">세션이 묻는 것과 OTTO 가 대신 정한 것.</p>
      </header>

      <Chapter title={cards.length ? <span className="t-seal">기다리는 것 {cards.length}</span> : "기다리는 것"} className="apx-ch">
        {cards.length === 0 ? (
          <p className="t-lead apx-none">지금 기다리는 승인이 없어요.</p>
        ) : (
          <ul className="apx-cards">
            {cards.map((a) => (
              <li key={a.id} className={`apx-card${a.id === focus ? " apx-card--focus" : ""}`} data-approval-id={a.id}>
                <RiseOne a={a} onChange={() => onChange()} eyebrow={cardEyebrow(a, now)} />
              </li>
            ))}
          </ul>
        )}
      </Chapter>

      <Chapter title="OTTO 가 대신 정한 것" meta="정책이 묻지 않고 허락한 도구와 전하지 못한 답" className="apx-ch">
        {problem ? (
          <p className="t-caption apx-fail">
            기록을 아직 못 읽었어요 · <WordLink label="다시" onClick={() => setAgain((n) => n + 1)} />
          </p>
        ) : log === null ? (
          <div className="apx-wait" aria-busy="true" />
        ) : log.length === 0 ? (
          <p className="t-body apx-quiet">정책이 읽기 전용 도구·시험 명령을 대신 허락하면 여기에 남아요.</p>
        ) : (
          <ul className="apx-log">
            {log.slice(0, 40).map((e) => {
              const b = AUTO_ACTIONS[e.action]!;
              const what = str(e.detail.what) || str(e.detail.cwd) || str(e.detail.error);
              return (
                <li key={e.id} className="apx-log__row">
                  <span className="apx-log__top">
                    <span className="apx-log__tool t-body-strong">{str(e.detail.tool) || e.target}</span>
                    <span className={`apx-log__state t-label${b.check ? " t-seal" : ""}`}>{b.label}</span>
                  </span>
                  {what && <code className="apx-log__what">{what}</code>}
                  <span className="apx-log__meta t-caption">{[ago(e.ts, now), str(e.detail.reason)].filter(Boolean).join(" · ")}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Chapter>
    </article>
  );
}

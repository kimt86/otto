// 승인함 — Claude Code 메뉴 안 칸(#/workshop/approvals, 설계서 §5.5·그림 11). 한눈에의 승인은 그대로 둔다(계획 D3).
// 위: 기다리는 Claude Code 권한·질문 카드(위험 표시는 두 번 눌러 허용 — 앞뒤 맥락 없이 누르는 곳이라 한눈에와 같게).
// ?card=<승인 id>(한눈에 신뢰 질문 줄 등에서 옴): 그 카드로 스크롤하고 강조 테두리.
// 아래: 「OTTO 가 대신 한 판단」 — 감사 로그(/api/audit, 최근 500줄)에서 cc.permission.auto_allowed·delivery_failed 만 골라 표로.
import { useEffect, useState } from "react";
import { api, AuthError, type Approval, type AuditEntry } from "../api.ts";
import { ApprovalCard } from "../approvals.tsx";
import { ago } from "../sessions.tsx";
import { Badge, Card, Empty, SectionTitle, Skeleton, type Tone } from "../ui/index.ts";

/** 자동 판단 표에 넣는 감사 로그 행동과 배지 */
export const AUTO_ACTIONS: Record<string, { label: string; tone: Tone }> = {
  "cc.permission.auto_allowed": { label: "자동 허용", tone: "green" },
  "cc.permission.delivery_failed": { label: "전달 실패", tone: "red" },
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

export function ApprovalsPane({ pending, now, refreshKey, onChange, onError }: { pending: Approval[]; now: number; refreshKey: number; onChange: () => void; onError: (e: unknown) => void }) {
  const cards = pending.filter((a) => a.source === "cc" && a.status === "pending");
  const [log, setLog] = useState<AuditEntry[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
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
  }, [refreshKey, onError]);

  return (
    <div className="ccs-inbox">
      <div className="ccs-inbox__inner">
        <header className="ccs-board__head">
          <div className="ccs-board__titles">
            <h2 className="ccs-board__title">승인</h2>
            <p className="ccs-board__sub">Claude Code가 묻는 것과 OTTO 가 대신 판단한 것</p>
          </div>
        </header>

        <SectionTitle icon="approvals">대기 중 {cards.length}건</SectionTitle>
        {cards.length === 0 ? (
          <Card>
            <Empty icon="checkCircle" title="기다리는 승인이 없습니다">
              세션이 권한이나 답을 물으면 여기에 카드가 올라오고 알림이 갑니다.
            </Empty>
          </Card>
        ) : (
          <div className="ccs-inbox__cards">
            {cards.map((a) => (
              <ApprovalCard key={a.id} approval={a} onChange={onChange} confirmDanger focused={a.id === focus} />
            ))}
          </div>
        )}

        <div className="ccs-inbox__auto">
          <SectionTitle icon="sparkle">OTTO 가 대신 한 판단</SectionTitle>
        </div>
        <Card>
          {problem ? (
            <Empty icon="alert" title="기록을 불러오지 못했습니다">
              {problem}
            </Empty>
          ) : log === null ? (
            <div className="ccs-inbox__loading">
              <Skeleton height={120} />
            </div>
          ) : log.length === 0 ? (
            <Empty icon="sparkle" title="아직 없습니다">
              정책이 읽기 전용 도구·테스트 명령을 대신 허용하면 여기에 남습니다.
            </Empty>
          ) : (
            <div className="ccs-table-wrap">
              <table className="ccs-table">
                <thead>
                  <tr>
                    <th scope="col">시각</th>
                    <th scope="col">판단</th>
                    <th scope="col">대상</th>
                    <th scope="col">내용</th>
                    <th scope="col">근거</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((e) => {
                    const b = AUTO_ACTIONS[e.action]!;
                    const what = str(e.detail.what) || str(e.detail.cwd) || str(e.detail.error);
                    return (
                      <tr key={e.id}>
                        <td className="ccs-table__when" title={new Date(e.ts).toLocaleString("ko-KR")}>
                          {ago(e.ts, now)}
                        </td>
                        <td>
                          <Badge tone={b.tone}>{b.label}</Badge>
                        </td>
                        <td className="ccs-table__mono ccs-table__target" title={e.target}>
                          {e.target}
                        </td>
                        <td className="ccs-table__mono ccs-table__what" title={what}>
                          {[str(e.detail.tool), what].filter(Boolean).join("  ")}
                        </td>
                        <td className="ccs-table__reason">{str(e.detail.reason)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

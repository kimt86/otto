// 소식 맨 위 「바로 해야 할 것」 — 기다리는 것이 있을 때만 보인다. 계산은 news-feed.ts actionItems(App 이 가진 기다리는 승인·세션).
import { useEffect, useState } from "react";
import { api, ConflictError, type Approval, type CcSession } from "./api.ts";
import { actParts, approvalCardHash, trustRow } from "./cc-screen/approval-parts.ts";
import { actionItems, untilShort, type ActItem } from "./news-feed.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { SessionLabel, sessionHash, sessionKey } from "./sessions.tsx";
import { fullTime } from "./mo-parts.tsx";
import { Badge } from "./design/legacy/legacy-ui.tsx";
import { Button } from "./ui/button.tsx";
import { Icon, type IconName } from "./ui/icon.tsx";
import { toast } from "./ui/toast.tsx";

export function NewsWaiting({ pending, sessions, now, onApprovalChange }: { pending: Approval[]; sessions: CcSession[]; now: number; onApprovalChange: () => void }) {
  const acts = actionItems(pending, sessions);
  if (acts.length === 0) return null;
  const bySession = new Map(sessions.map((s) => [sessionKey(s), s]));
  return (
    <section className="news-wait" aria-labelledby="news-wait-title">
      <h2 className="news-wait__title" id="news-wait-title">
        <Icon name="alert" size={15} />
        바로 해야 할 것
        <span className="num news-wait__n">{acts.length}</span>
      </h2>
      <ul className="ui-card acts news-wait__list">
        {acts.map((it) => (
          <ActRow key={actKey(it)} it={it} bySession={bySession} now={now} onChange={onApprovalChange} />
        ))}
      </ul>
    </section>
  );
}

const actKey = (it: ActItem) => (it.kind === "approval" ? `a${it.a.id}` : `s${sessionKey(it.s)}`);

/** 줄 앞 종류 배지 */
const KIND_BADGE: Record<string, { tone: "amber" | "red" | "accent"; icon: IconName }> = {
  권한: { tone: "amber", icon: "shield" },
  "주의 권한": { tone: "red", icon: "alert" },
  질문: { tone: "accent", icon: "question" },
  승인: { tone: "amber", icon: "check" },
  막힘: { tone: "red", icon: "ban" },
  "응답 필요": { tone: "amber", icon: "sessions" },
};
function KindBadge({ kind }: { kind: string }) {
  const k = KIND_BADGE[kind] ?? { tone: "amber" as const, icon: "info" as const };
  return (
    <Badge tone={k.tone} icon={k.icon} className="act__kind">
      {kind}
    </Badge>
  );
}
const Go = () => <Icon name="chevronRight" size={16} className="act__go" />;

/**
 * 한 줄. 권한·OTTO 승인은 줄에서 허용/거절(위험은 4초 안 두 번), 질문·막힘·응답 필요는 누르면 그 자리로. 결과는 토스트.
 * 새 세션 폴더 신뢰 질문(claude_code.trust)은 줄에서 답하지 않는다(2026-10-26 C2) — 「살펴본 것」을 보지 않고 신뢰하지 않게,
 * 누르면 승인함의 그 카드로(스크롤·강조). 줄에는 「신뢰 질문 · <폴더 이름>」과 위험하면 경고만.
 */
function ActRow({ it, bySession, now, onChange }: { it: ActItem; bySession: Map<string, CcSession>; now: number; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  if (it.kind === "session") {
    const s = it.s;
    return (
      <li className="act">
        <a className="act__main" href={sessionHash(s)}>
          <KindBadge kind="응답 필요" />
          <span className="act__text">
            <SessionLabel s={s} wrap />
            {s.lastMessage && <span className="act__dim"> — {s.lastMessage.replace(/\s+/g, " ").slice(0, 80)}</span>}
          </span>
          <Go />
        </a>
      </li>
    );
  }

  const a = it.a;
  const trust = trustRow(a);
  if (trust) {
    return (
      <li className={`act act--wide${trust.warn ? " act--danger" : ""}`}>
        <a className="act__main" href={approvalCardHash(a.id)} title={trust.path || a.summary} aria-label={`신뢰 질문, ${trust.folder}${trust.warn ? `, 경고 ${trust.warn}` : ""} — 승인함에서 답하기`}>
          <KindBadge kind="승인" />
          {/* 폴더 이름이 경고에 밀려 잘리지 않게 경고는 아랫줄로 */}
          <span className="act__text act__text--trust">
            <span className="act__line">
              <b className="act__who">신뢰 질문, </b>
              {trust.folder}
            </span>
            {trust.warn && (
              <Badge tone="red" icon="alert" className="act__warn">
                {trust.warn}
              </Badge>
            )}
          </span>
          <span className="act__time num" title={`${fullTime(a.expiresAt)} 만료`}>
            <Icon name="clock" size={13} />
            {untilShort(a.expiresAt, now)}
          </span>
          <Go />
        </a>
      </li>
    );
  }
  const parts = actParts(a);
  const p = a.payload as { host?: string; sessionId?: string; questions?: { question: string }[] } | undefined;
  const session = p?.host && p.sessionId ? bySession.get(`${p.host}/${p.sessionId}`) : undefined;
  const who = session ? sessionDisplayName(session) : parts.who;
  const href = p?.host && p.sessionId ? sessionHash({ host: p.host, sessionId: p.sessionId }) : "#/settings/news";
  const verb = parts.kind === "권한" ? "허용" : "승인";
  const act = async (kind: "approve" | "deny") => {
    setBusy(true);
    try {
      const done = await (kind === "approve" ? api.approve(a.id) : api.deny(a.id));
      // 승인은 됐지만 실행이 실패한 경우(예: 계정 바꾸기 — 이유가 화면에 남아야 한다, 기준 S1)
      if (done.execStatus === "failed") {
        toast("승인했지만 실행하지 못했습니다", { body: done.execResult?.text ?? parts.text, tone: "error", key: `act:${a.id}` });
        onChange();
        return;
      }
      toast(kind === "approve" ? `${verb}했습니다` : "거절했습니다", { body: who ? `${who}, ${parts.text}` : parts.text, tone: kind === "approve" ? "success" : "info", key: `act:${a.id}` });
      onChange();
    } catch (e) {
      if (e instanceof ConflictError) onChange();
      toast(e instanceof ConflictError ? "이미 처리된 요청입니다" : "처리하지 못했습니다", {
        body: e instanceof Error ? e.message : String(e),
        tone: e instanceof ConflictError ? "warn" : "error",
        key: `act:${a.id}`,
      });
    } finally {
      setBusy(false);
    }
  };
  const text = parts.kind === "질문" ? `"${p?.questions?.[0]?.question ?? parts.text}"` : parts.text;
  return (
    <li className={`act act--wide ${parts.danger ? "act--danger" : ""}`}>
      <a className="act__main" href={href} title={a.summary}>
        <KindBadge kind={parts.danger ? "주의 권한" : parts.kind} />
        <span className="act__text">
          {session ? (
            <b className="act__who">
              <SessionLabel s={session} wrap />,{" "}
            </b>
          ) : (
            who && <b className="act__who">{who}, </b>
          )}
          {text}
        </span>
        {parts.kind === "질문" && <Go />}
      </a>
      {parts.kind !== "질문" && (
        <div className="act__side">
          <span className="act__time num" title={`${fullTime(a.expiresAt)} 만료`}>
            <Icon name="clock" size={13} />
            {untilShort(a.expiresAt, now)}
          </span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act("deny")}>
            거절
          </Button>
          <Button
            size="sm"
            variant={parts.danger ? "danger" : "primary"}
            busy={busy}
            onClick={() => {
              if (parts.danger && !armed) setArmed(true);
              else void act("approve");
            }}
          >
            {armed ? "한 번 더" : verb}
          </Button>
        </div>
      )}
    </li>
  );
}

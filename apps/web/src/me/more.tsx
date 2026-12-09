// 「계정·사용량」의 사용량 줄과 「고급」 묶음(승인 정책·감사 기록·버전)의 펼친 자리 — docs/design.md §5.7.
import { Fragment, useEffect, useState } from "react";
import type { AuditEntry, Settings } from "../api.ts";
import { WORKSHOP_USAGE_HASH } from "../nav.ts";
import type { RingModel } from "../usage.ts";
import { hardRefresh, LOCAL, sameBuild, serverBuild, updateAndReload, versionLabel, type Build } from "../version.ts";
import { WordLink, WordLinks } from "../design/words.tsx";
import { Pairs, RowSay } from "./setting-row.tsx";
import { auditActor, auditSorted, policyGroups, shortWhen } from "./me-model.ts";

/** 사용량: 창마다 label + 진척 선 + 큰 숫자 + 초기화 시각 */
export function UsagePanel({ usage }: { usage: RingModel }) {
  return (
    <div className="me-usage">
      {usage.windows.map((w) => (
        <div key={w.label} className="me-usage__win">
          <p className="me-usage__head">
            <span className="t-label">{w.label}</span>
            <span className={`me-usage__pct${w.stage === "stop" ? " t-seal" : ""}`}>{w.percent === null ? "—" : `${Math.round(w.percent)}%`}</span>
          </p>
          <span className="me-usage__track" role="progressbar" aria-label={`${w.label} 사용률`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={w.percent ?? 0}>
            <span className={`me-usage__fill${w.stage === "stop" ? " me-usage__fill--seal" : ""}`} style={{ transform: `scaleX(${Math.max(0, Math.min(100, w.percent ?? 0)) / 100})` }} />
          </span>
          <p className="t-caption">{w.resetAt ? `${w.resetAt} 초기화` : "초기화 시각을 아직 몰라요"}</p>
        </div>
      ))}
      <p className="t-caption">
        {usage.time}
        {usage.time ? " · " : ""}
        <a className="me-inline-link" href={WORKSHOP_USAGE_HASH}>
          날·프로젝트·세션별로 보기
        </a>
      </p>
    </div>
  );
}

/** 허락 받기: 묶음(일정·할 일·메일 …)마다 「모두 물음」 한 줄, 바로 하는 일이 있으면 그것만 따로 */
export function PolicyPanel({ settings }: { settings: Settings }) {
  const p = settings.policy;
  const groups = policyGroups(settings.actions);
  return (
    <div className="me-link">
      <RowSay>
        밖에 쓰는 일은 먼저 물어요. 묻는 카드는 {p.ttlHours}시간 뒤 닫혀요. 바로 할 일은 맥북의 <code className="me-code me-code--keep">config/policy.yaml</code> 에 적으면 바로 반영돼요.
      </RowSay>
      {p.error && <p className="t-caption"><span className="t-seal">확인 필요</span> 정책 파일 오류 — 직전 정책을 계속 써요: {p.error}</p>}
      {p.unknownAutoApprove.length > 0 && <p className="t-caption"><span className="t-seal">확인 필요</span> 정책 파일에 없는 행동: {p.unknownAutoApprove.join(", ")}</p>}
      {(p.ignoredAutoApprove?.length ?? 0) > 0 && <p className="t-caption">늘 묻는 일이라 바로 하지 않음: {p.ignoredAutoApprove!.join(", ")}</p>}
      {groups.length > 0 ? (
        <ul className="me-policy">
          {groups.map((g) => (
            <li key={g.label} className="me-policy__group">
              <span className="t-label me-policy__label">{g.label}</span>
              <span className="me-policy__lines">
                {g.auto.length > 0 && (
                  <span className="me-policy__line">
                    <span className="t-ui t-seal">바로 함</span>
                    <Names items={g.auto} />
                  </span>
                )}
                <span className="me-policy__line">
                  <span className="t-ui">{g.auto.length ? "나머지 물음" : "모두 물음"}</span>
                  {g.ask.length > 0 && <Names items={g.ask} />}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="t-caption">Google 을 이으면 쓰는 일이 여기에 보여요.</p>
      )}
    </div>
  );
}

/** 「만들기 · 바꾸기 · 지우기」 — 낱말 하나는 꺾이지 않고, 가운뎃점은 뒤 낱말에 붙는다 */
function Names({ items }: { items: string[] }) {
  return (
    <span className="t-caption me-policy__names">
      {items.map((n, i) => (
        <Fragment key={n}>
          {i > 0 && " "}
          <span className="me-policy__item">{n}</span>
        </Fragment>
      ))}
    </span>
  );
}

const AUDIT_ACTION: Record<string, string> = {
  "approval.proposed": "물음",
  "approval.approved": "허락",
  "approval.denied": "거절",
  "approval.expired": "물음 만료",
  "approval.auto_approved": "바로 허락",
  "action.executed": "실행",
  "action.failed": "하다 실패",
  "account.switch": "계정 바꿈",
  "account.sync": "계정 따라감",
  "memory.append": "기억 더함",
  "memory.write": "기억 고침",
  "memory.delete": "기억 지움",
  "google.connected": "Google 이음",
  "google.disconnected": "Google 끊음",
  "google.connect_failed": "Google 잇기 실패",
  "google.client_set": "OAuth 클라이언트 저장",
  "otto.shift": "교대",
  "otto.shift.manual": "교대(직접)",
  "cc.session.renamed": "세션 이름 바꿈",
  "cc.session.closed": "세션 닫음",
  "cc.interrupt.sent": "세션 멈춤",
  "cc.prompt.sent": "세션에 보냄",
  "cc.prompt.failed": "보내기 실패",
  "relay.connected": "맥 이어짐",
  "relay.disconnected": "맥 끊김",
  "relay.host_added": "맥 더함",
  "relay.host_revoked": "맥 뗌",
  "push.subscribed": "알림 켬",
  "push.unsubscribed": "알림 끔",
  "settings.rhythm": "리듬 바꿈",
  "mcp.call": "외부 도구가 읽음",
};

/** 한 줄 설명: 무엇을 했는지 사람 말로(날 원문 target 은 보이지 않는다) */
export function auditLine(e: AuditEntry): string {
  const d = e.detail ?? {};
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const result = d.result && typeof d.result === "object" ? String((d.result as { text?: unknown }).text ?? "") : "";
  if (e.action === "mcp.call") return `${s("tool")} · ${s("token")} · ${typeof d.count === "number" ? d.count : 0}개`;
  if (e.action.startsWith("mcp.token.")) return s("name");
  return s("summary") || result || (s("what") ? `${s("tool")} ${s("what")}`.trim() : "") || s("text") || s("error") || s("reason") || s("entry") || s("email") || "";
}

/** 「리듬 바꿈 — 아침 브리핑 07:30」 */
export function auditSay(e: AuditEntry): string {
  const what = AUDIT_ACTION[e.action] ?? (e.action.startsWith("mcp.token.") ? "MCP 토큰" : "한 일");
  const line = auditLine(e);
  return line ? `${what} — ${line}` : what;
}

/** OTTO 가 한 일 — 최근 먼저. 읽기는 부른 쪽(줄 값도 같은 목록에서 낸다) */
export function AuditPanel({ rows }: { rows: AuditEntry[] | null }) {
  if (!rows) return null;
  if (!rows.length) return <RowSay>OTTO 가 밖으로 한 일(허락·실행·연결)이 여기에 남아요.</RowSay>;
  return (
    <ol className="me-audit">
      {auditSorted(rows).map((e) => (
        <li key={e.id} className="me-audit__row">
          <span className="t-caption me-num">{shortWhen(e.ts)}</span>
          <span className="t-caption me-audit__who">{auditActor(e.actor)}</span>
          <span className="t-body me-audit__what">{auditSay(e)}</span>
        </li>
      ))}
    </ol>
  );
}

/** 버전: 이 화면·서버, 업데이트, 완전히 새로 받기(한 번 더 묻기) */
export function VersionPanel() {
  const [server, setServer] = useState<Build | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    void serverBuild().then(setServer);
  }, []);
  const stale = server ? !sameBuild(LOCAL, server) : false;
  return (
    <div className="me-link">
      <Pairs items={[["이 화면", versionLabel(LOCAL)], ["서버", server === undefined ? "" : server === null ? "아직 못 읽었어요" : versionLabel(server)]]} />
      {asking ? (
        <p className="me-ask t-ui">
          <span>저장해 둔 앱 파일을 지우고 다시 받을까요? 대화·설정은 그대로예요.</span>
          <WordLink
            label="새로 받기"
            seal
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void hardRefresh();
            }}
          />
          <WordLink label="그만" onClick={() => setAsking(false)} />
        </p>
      ) : (
        <WordLinks
          items={[
            {
              label: stale ? "업데이트" : "새로고침",
              seal: stale,
              disabled: busy,
              onClick: () => {
                setBusy(true);
                void updateAndReload(server);
              },
            },
            { label: "완전히 새로 받기", onClick: () => setAsking(true) },
          ]}
        />
      )}
      <p className="t-caption">화면이 이상하거나 업데이트가 안 될 때 「완전히 새로 받기」.</p>
    </div>
  );
}

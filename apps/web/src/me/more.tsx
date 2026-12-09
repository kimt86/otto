// 「계정·사용량」의 사용량 줄과 「고급」 묶음(승인 정책·감사 기록·버전)의 펼친 자리 — docs/design.md §5.7.
import { useEffect, useState } from "react";
import { api, type AuditEntry, type Settings } from "../api.ts";
import { WORKSHOP_USAGE_HASH } from "../nav.ts";
import type { RingModel } from "../usage.ts";
import { hardRefresh, LOCAL, sameBuild, serverBuild, updateAndReload, versionLabel, type Build } from "../version.ts";
import { WordLink, WordLinks } from "../design/words.tsx";
import { Pairs, RowSay } from "./setting-row.tsx";
import { shortWhen } from "./me-model.ts";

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

/** 승인 정책 */
export function PolicyPanel({ settings }: { settings: Settings }) {
  const writes = settings.actions.filter((a) => a.kind === "write");
  const p = settings.policy;
  return (
    <div className="me-link">
      <RowSay>
        밖에 쓰는 일은 먼저 물어요. 묻는 카드는 {p.ttlHours}시간 뒤 닫혀요. 바로 할 일은 맥북의 <code className="me-code">config/policy.yaml</code> 에 적으면 바로 반영돼요.
      </RowSay>
      {p.error && <p className="t-caption"><span className="t-seal">확인 필요</span> 정책 파일 오류 — 직전 정책을 계속 써요: {p.error}</p>}
      {p.unknownAutoApprove.length > 0 && <p className="t-caption"><span className="t-seal">확인 필요</span> 정책 파일에 없는 행동: {p.unknownAutoApprove.join(", ")}</p>}
      {(p.ignoredAutoApprove?.length ?? 0) > 0 && <p className="t-caption">늘 묻는 일이라 바로 하지 않음: {p.ignoredAutoApprove!.join(", ")}</p>}
      {writes.length > 0 ? (
        <ul className="me-sublist">
          {writes.map((a) => (
            <li key={a.id} className="me-subrow">
              <span className="me-subrow__name t-body">{a.label}</span>
              <span className={`t-ui ${a.mode === "auto" ? "t-seal" : "t-ink-3"}`}>{a.mode === "auto" ? "바로 함" : "물음"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="t-caption">Google 을 이으면 쓰는 일이 여기에 보여요.</p>
      )}
    </div>
  );
}

const ACTOR: Record<string, string> = { me: "나", agent: "OTTO", policy: "정책", timeout: "만료", core: "core", cc: "Claude Code", terminal: "터미널" };
const AUDIT_ACTION: Record<string, string> = {
  "approval.proposed": "물음",
  "approval.approved": "허락",
  "approval.denied": "거절",
  "approval.expired": "만료",
  "approval.auto_approved": "바로 허락",
  "action.executed": "실행",
  "action.failed": "실행 실패",
  "account.switch": "계정 바꿈",
  "memory.append": "기억 더함",
  "memory.write": "기억 고침",
  "memory.delete": "기억 지움",
  "google.connected": "Google 이음",
  "google.disconnected": "Google 끊음",
  "google.connect_failed": "Google 잇기 실패",
  "google.client_set": "OAuth 클라이언트 저장",
  "otto.shift": "OTTO 교대",
  "otto.shift.manual": "OTTO 교대(직접)",
  "cc.session.renamed": "세션 이름 바꿈",
  "cc.session.closed": "세션 닫음",
  "cc.interrupt.sent": "세션 멈춤",
  "cc.prompt.sent": "세션에 보냄",
  "cc.prompt.failed": "보내기 실패",
  "relay.connected": "relay 이어짐",
  "relay.disconnected": "relay 끊김",
  "relay.host_added": "호스트 더함",
  "relay.host_revoked": "호스트 뗌",
  "push.subscribed": "알림 켬",
  "push.unsubscribed": "알림 끔",
  "settings.rhythm": "리듬 바꿈",
};

export function auditLine(e: AuditEntry): string {
  const d = e.detail ?? {};
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const result = d.result && typeof d.result === "object" ? String((d.result as { text?: unknown }).text ?? "") : "";
  if (e.action === "mcp.call") return `${s("tool")} · ${s("token")} · ${typeof d.count === "number" ? d.count : 0}개`;
  if (e.action.startsWith("mcp.token.")) return s("name");
  return s("summary") || result || (s("what") ? `${s("tool")} ${s("what")}`.trim() : "") || s("text") || s("error") || s("reason") || s("entry") || s("email") || "";
}

/** 감사 기록 — 펼칠 때 최근 60줄을 읽는다 */
export function AuditPanel({ onError }: { onError: (e: unknown) => void }) {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  useEffect(() => {
    api.audit(60).then(setRows).catch(onError);
  }, [onError]);
  if (!rows) return null;
  if (!rows.length) return <RowSay>OTTO 가 밖으로 한 일(허락·실행·연결)이 여기에 남아요.</RowSay>;
  return (
    <ol className="me-audit">
      {rows.map((e) => (
        <li key={e.id} className="me-audit__row">
          <span className="t-caption me-num">{shortWhen(e.ts)}</span>
          <span className="t-ui">
            {ACTOR[e.actor] ?? e.actor} · {AUDIT_ACTION[e.action] ?? e.action}
          </span>
          <span className="t-caption me-audit__what">{auditLine(e) || e.target}</span>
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

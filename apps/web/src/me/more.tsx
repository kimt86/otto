// 「계정·사용량」의 사용량 줄과 「고급」 묶음(승인 정책·감사 기록·버전)의 펼친 자리 — docs/design.md §5.7.
import { Fragment, useEffect, useState } from "react";
import type { AuditEntry, Settings } from "../api.ts";
import { WORKSHOP_USAGE_HASH } from "../nav.ts";
import type { RingModel } from "../usage.ts";
import { hardRefresh, LOCAL, sameBuild, serverBuild, updateAndReload, versionLabel, type Build } from "../version.ts";
import { WordLink, WordLinks } from "../design/words.tsx";
import { Pairs, RowSay } from "./setting-row.tsx";
import { t, useT } from "../i18n.ts";
import { auditActor, auditSorted, policyGroups, shortWhen } from "./me-model.ts";

/** 사용량: 창마다 label + 진척 선 + 큰 숫자 + 초기화 시각 */
export function UsagePanel({ usage, breakdown = true }: { usage: RingModel; /** 날·프로젝트별 화면으로 가는 낱말 — Claude 것만 있다 */ breakdown?: boolean }) {
  const t = useT();
  return (
    <div className="me-usage">
      {usage.windows.map((w) => (
        <div key={w.label} className="me-usage__win">
          <p className="me-usage__head">
            <span className="t-label">{w.label}</span>
            <span className={`me-usage__pct${w.stage === "stop" ? " t-seal" : ""}`}>{w.percent === null ? "—" : `${Math.round(w.percent)}%`}</span>
          </p>
          <span className="me-usage__track" role="progressbar" aria-label={t("me.usageRate", { label: w.label })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={w.percent ?? 0}>
            <span className={`me-usage__fill${w.stage === "stop" ? " me-usage__fill--seal" : ""}`} style={{ transform: `scaleX(${Math.max(0, Math.min(100, w.percent ?? 0)) / 100})` }} />
          </span>
          <p className="t-caption">{w.resetAt ? t("me.resetAt", { at: w.resetAt }) : t("me.resetUnknown")}</p>
        </div>
      ))}
      <p className="t-caption">
        {usage.time}
        {breakdown && (
          <>
            {usage.time ? " · " : ""}
            <a className="me-inline-link" href={WORKSHOP_USAGE_HASH}>
              {t("me.usageBreakdown")}
            </a>
          </>
        )}
      </p>
    </div>
  );
}

/** 허락 받기: 묶음(일정·할 일·메일 …)마다 「모두 물음」 한 줄, 바로 하는 일이 있으면 그것만 따로 */
export function PolicyPanel({ settings }: { settings: Settings }) {
  const t = useT();
  const p = settings.policy;
  const groups = policyGroups(settings.actions);
  return (
    <div className="me-link">
      <RowSay>
        {t("me.policySay", { hours: p.ttlHours })}<code className="me-code me-code--keep">config/policy.yaml</code>{t("me.policySayAfter")}
      </RowSay>
      {p.error && <p className="t-caption"><span className="t-seal">{t("me.needsCheck")}</span> {t("me.policyFileError", { error: p.error })}</p>}
      {p.unknownAutoApprove.length > 0 && <p className="t-caption"><span className="t-seal">{t("me.needsCheck")}</span> {t("me.policyUnknown", { list: p.unknownAutoApprove.join(", ") })}</p>}
      {(p.ignoredAutoApprove?.length ?? 0) > 0 && <p className="t-caption">{t("me.policyIgnored", { list: p.ignoredAutoApprove!.join(", ") })}</p>}
      {groups.length > 0 ? (
        <ul className="me-policy">
          {groups.map((g) => (
            <li key={g.label} className="me-policy__group">
              <span className="t-label me-policy__label">{g.label}</span>
              <span className="me-policy__lines">
                {g.auto.length > 0 && (
                  <span className="me-policy__line">
                    <span className="t-ui t-seal">{t("me.policyDoNow")}</span>
                    <Names items={g.auto} />
                  </span>
                )}
                <span className="me-policy__line">
                  <span className="t-ui">{g.auto.length ? t("me.policyRestAsk") : t("me.policyAllAskShort")}</span>
                  {g.ask.length > 0 && <Names items={g.ask} />}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="t-caption">{t("me.policyEmpty")}</p>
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

type MeKey = Parameters<typeof t>[0];
const AUDIT_ACTION: Record<string, MeKey> = {
  "approval.proposed": "me.auditApprovalProposed",
  "approval.approved": "me.auditApprovalApproved",
  "approval.denied": "me.auditApprovalDenied",
  "approval.expired": "me.auditApprovalExpired",
  "approval.auto_approved": "me.auditApprovalAutoApproved",
  "action.executed": "me.auditActionExecuted",
  "action.failed": "me.auditActionFailed",
  "account.switch": "me.auditAccountSwitch",
  "account.sync": "me.auditAccountSync",
  "memory.append": "me.auditMemoryAppend",
  "memory.write": "me.auditMemoryWrite",
  "memory.delete": "me.auditMemoryDelete",
  "google.connected": "me.auditGoogleConnected",
  "google.disconnected": "me.auditGoogleDisconnected",
  "google.connect_failed": "me.auditGoogleConnectFailed",
  "google.client_set": "me.auditGoogleClientSet",
  "otto.shift": "me.auditOttoShift",
  "otto.shift.manual": "me.auditOttoShiftManual",
  "cc.session.renamed": "me.auditCcSessionRenamed",
  "cc.session.closed": "me.auditCcSessionClosed",
  "cc.interrupt.sent": "me.auditCcInterruptSent",
  "cc.prompt.sent": "me.auditCcPromptSent",
  "cc.prompt.failed": "me.auditCcPromptFailed",
  "relay.connected": "me.auditRelayConnected",
  "relay.disconnected": "me.auditRelayDisconnected",
  "relay.host_added": "me.auditRelayHostAdded",
  "relay.host_revoked": "me.auditRelayHostRevoked",
  "push.subscribed": "me.auditPushSubscribed",
  "push.unsubscribed": "me.auditPushUnsubscribed",
  "settings.rhythm": "me.auditSettingsRhythm",
  "mcp.call": "me.auditMcpCall",
};

/** 한 줄 설명: 무엇을 했는지 사람 말로(날 원문 target 은 보이지 않는다) */
export function auditLine(e: AuditEntry): string {
  const d = e.detail ?? {};
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const result = d.result && typeof d.result === "object" ? String((d.result as { text?: unknown }).text ?? "") : "";
  if (e.action === "mcp.call") return `${s("tool")} · ${s("token")} · ${t("me.auditCount", { count: typeof d.count === "number" ? d.count : 0 })}`;
  if (e.action.startsWith("mcp.token.")) return s("name");
  return s("summary") || result || (s("what") ? `${s("tool")} ${s("what")}`.trim() : "") || s("text") || s("error") || s("reason") || s("entry") || s("email") || "";
}

/** 「리듬 바꿈 — 아침 브리핑 07:30」 */
export function auditSay(e: AuditEntry): string {
  const key = AUDIT_ACTION[e.action];
  const what = key ? t(key as "me.auditOther") : e.action.startsWith("mcp.token.") ? t("me.auditMcpToken") : t("me.auditOther");
  const line = auditLine(e);
  return line ? `${what} — ${line}` : what;
}

/** OTTO 가 한 일 — 최근 먼저. 읽기는 부른 쪽(줄 값도 같은 목록에서 낸다) */
export function AuditPanel({ rows }: { rows: AuditEntry[] | null }) {
  const t = useT();
  if (!rows) return null;
  if (!rows.length) return <RowSay>{t("me.auditEmpty")}</RowSay>;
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
  const t = useT();
  const [server, setServer] = useState<Build | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    void serverBuild().then(setServer);
  }, []);
  const stale = server ? !sameBuild(LOCAL, server) : false;
  return (
    <div className="me-link">
      <Pairs items={[[t("me.thisScreen"), versionLabel(LOCAL)], [t("me.server"), server === undefined ? "" : server === null ? t("me.usageUnread") : versionLabel(server)]]} />
      {asking ? (
        <p className="me-ask t-ui">
          <span>{t("me.hardRefreshAsk")}</span>
          <WordLink
            label={t("me.hardRefreshShort")}
            seal
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void hardRefresh();
            }}
          />
          <WordLink label={t("me.cancel")} onClick={() => setAsking(false)} />
        </p>
      ) : (
        <WordLinks
          items={[
            {
              label: stale ? t("me.update") : t("me.reload"),
              seal: stale,
              disabled: busy,
              onClick: () => {
                setBusy(true);
                void updateAndReload(server);
              },
            },
            { label: t("me.hardRefresh"), onClick: () => setAsking(true) },
          ]}
        />
      )}
      <p className="t-caption">{t("me.hardRefreshNote")}</p>
    </div>
  );
}

// 설정(docs/settings-ia.md): 첫 화면(확인할 것·모든 설정)과 묶음별 칸 — 연결(Google·호스트)·OTTO(승인 정책)·알림·앱·기록(감사 로그).
// G2 묶음은 2026-10-28 없앴다 — 플러그인 설정은 안경 플러그인 앱에서만, G2 로 들어온 기록·기기 상태는 큰 메뉴 「G2」(#/g2, g2-view.tsx).
// 팀장 묶음도 10-28 팀장 체계 코드와 함께 없앴다. 그래서 첫 화면 「자주 쓰는 것」(G2 스위치·모든 팀장 멈춤)은 빈 칸이 되어 없앴다.
// 모양(리디자인 S2c): 묶음 제목 + 카드, Google 카드(단계 배지·권한을 사람 말로·할 수 없는 것·동의 기다리기), 위험 구역 카드,
// 결과 한마디는 토스트(예전 flash 줄 대신), 불러오는 동안 자리 상자.
import { AccountsPanel } from "./account-menu.tsx";
import { AppPanel } from "./app-panel.tsx";
import { Fold } from "./fold.tsx";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, AuthError, NotFoundError, type AuditEntry, type CcHost, type GoogleStatus, type PushState, type RhythmState, type Settings } from "./api.ts";
import { CAP_CHOICES, commitDraft, dropDraft, editDraft, fieldValue, nextLine, RHYTHM_FIELDS, RHYTHM_GROUP_LABEL, saveRhythmField, shownValue, type RhythmDrafts, type RhythmField } from "./rhythm.ts";
import { fullTime, None } from "./mo-parts.tsx";
import { SETTINGS_GROUPS, type MemoryPane, type SettingsGroup } from "./nav.ts";
import { attention, GROUP_ORDER, groupSummaries, type Attention } from "./settings-groups.ts";
import {
  autoWrites,
  cannotDo,
  googlePhase,
  OTTO_SCOPES,
  phaseBadge,
  scopeLabels,
  startWaiting,
  WAIT_LIMIT_MS,
  WAIT_POLL_MS,
  WAIT_TOAST,
  waitOutcome,
  type Waiting,
} from "./settings-google.ts";
import { MemoryView } from "./memory-view.tsx";
import { NewsPanel } from "./settings-news.tsx";
import { HealthIngestCard } from "./settings-health.tsx";
import { McpCard } from "./settings-mcp.tsx";
import { UsagePanel } from "./usage-panel.tsx";
import { Badge, Spinner } from "./design/legacy/legacy-ui.tsx";
import { Button, LinkButton } from "./ui/button.tsx";
import { SectionTitle } from "./design/legacy/legacy-ui.tsx";
import { Icon, type IconName } from "./ui/icon.tsx";
import { Banner, Callout, Empty, Skeleton } from "./ui/notice.tsx";
import { toast } from "./ui/toast.tsx";
import { updateAndReload } from "./version.ts";

const ACTOR: Record<string, string> = { me: "사용자", agent: "OTTO", policy: "정책", timeout: "만료", core: "core", cc: "Claude Code", terminal: "터미널" };

const AUDIT_ACTION: Record<string, string> = {
  "approval.proposed": "승인 요청",
  "approval.approved": "승인",
  "approval.denied": "거절",
  "approval.expired": "만료",
  "approval.auto_approved": "자동 승인",
  "action.executed": "실행됨",
  "action.failed": "실행 실패",
  "account.switch": "Claude 계정 바꾸기",
  "memory.append": "기억 추가",
  "memory.write": "기억 고침",
  "memory.delete": "기억 지움",
  "google.connected": "Google 연결",
  "google.disconnected": "Google 연결 끊음",
  "google.connect_failed": "Google 연결 실패",
  "google.client_set": "OAuth 클라이언트 저장",
  "approval.withdrawn": "닫힘",
  "action.deny_failed": "거절 전달 실패",
  "cc.permission.auto_allowed": "자동 허용",
  "cc.permission.delivered": "결정 전달",
  "cc.permission.delivery_failed": "결정 전달 실패",
  "otto.shift": "OTTO 교대",
  "otto.shift.manual": "OTTO 교대(직접)",
  "otto.line.created": "대화 하나로 합침",
  "cc.session.renamed": "세션 이름 바꿈",
  "cc.session.closed": "세션 닫음",
  "cc.interrupt.sent": "세션 멈춤",
  "cc.prompt.sent": "세션에 보냄",
  "cc.prompt.failed": "보내기 실패",
  "relay.connected": "relay 연결",
  "relay.disconnected": "relay 끊김",
  "relay.auth_failed": "relay 인증 실패",
  "relay.host_added": "호스트 추가",
  "relay.host_revoked": "호스트 해제",
  "cc.session.hidden": "목록에서 지움",
  "cc.session.hide_failed": "목록에서 못 지움",
  "cc.summary.requested": "AI 요약 요청",
  "cc.summary.joined": "AI 요약 요청",
  "cc.summary.done": "AI 요약",
  "push.subscribed": "알림 켬",
  "push.unsubscribed": "알림 끔",
  "push.subscription_removed": "알림 구독 정리",
  "settings.rhythm": "리듬 바꿈",
};

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "없음";

function auditLine(e: AuditEntry): string {
  const d = e.detail ?? {};
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const result = d.result && typeof d.result === "object" ? String((d.result as { text?: unknown }).text ?? "") : "";
  const what = s("what") ? `${s("tool")} ${s("what")}`.trim() : "";
  const behavior = s("behavior") === "allow" ? "허용" : s("behavior") === "deny" ? "거절" : "";
  // 외부 도구(MCP, 12-07): 도구·토큰 이름·개수만 남는다
  if (e.action === "mcp.call") return `${s("tool")} · ${s("token")} · ${typeof d.count === "number" ? d.count : 0}개${typeof d.calls === "number" ? ` (${d.calls}번)` : ""}`;
  if (e.action.startsWith("mcp.token.")) return s("name");
  return s("summary") || result || what || s("text") || s("error") || s("reason") || behavior || s("entry") || s("email") || "";
}

/** 결과 한마디(토스트) — 예전 화면 안 flash 줄 대신(리디자인 S2c) */
const ok = (title: string, body?: string) => toast(title, { tone: "success", ...(body ? { body } : {}) });
const fail = (title: string, e: unknown) => toast(title, { tone: "error", body: e instanceof Error ? e.message : String(e) });

/** 기억 화면 칸·펼칠 사실(#/settings/memory?pane=working&fact=3) */
export const memoryPane = (q: URLSearchParams): MemoryPane => (q.get("pane") === "working" || q.get("pane") === "log" ? (q.get("pane") as MemoryPane) : "facts");
export const memoryFactId = (q: URLSearchParams): number | null => {
  const n = Number(q.get("fact"));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * OTTO 리듬 칸(U30): 평일·주말 아침 브리핑·저녁 정리 시각, 조용 시간, 하루 권유 상한. 칸을 고치면 그 칸만 PUT /api/settings/rhythm,
 * 다시 열면 GET 으로 읽는다. 시각 칸은 치는 동안 로컬 초안에만 두고 칸을 떠날 때(onBlur) 한 번 저장한다(빈 값은 조용히 버림). 모델(칸 목록·조각·저장)은 rhythm.ts.
 */
export function RhythmCard() {
  const [state, setState] = useState<RhythmState | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api
      .rhythm()
      .then(setState)
      .catch(() => setFailed(true));
  }, []);
  const onSave = async (f: RhythmField, raw: string) => {
    if (!state) return;
    const r = await saveRhythmField(api, state.settings, f, raw);
    if (!r) return;
    if (r.ok) {
      setState(r.state);
      ok("리듬을 저장했습니다", nextLine(r.state));
    } else fail("리듬 저장 실패", r.error);
  };
  return <RhythmForm state={state} failed={failed} onSave={onSave} />;
}

/** 리듬 칸 그리기(상태는 부른 쪽) — 시험은 이것을 static 으로 그린다 */
export function RhythmForm({ state, failed = false, onSave }: { state: RhythmState | null; failed?: boolean; onSave: (f: RhythmField, raw: string) => void | Promise<void> }) {
  const [drafts, setDrafts] = useState<RhythmDrafts>({});
  const commit = async (f: RhythmField) => {
    await commitDraft(drafts, f, onSave);
    setDrafts((d) => dropDraft(d, f));
  };
  const groups = (["weekday", "weekend", "quiet", "cap"] as const).map((g) => ({ g, fields: RHYTHM_FIELDS.filter((f) => f.group === g) }));
  return (
    <section className="mo-sec" aria-labelledby="set-rhythm">
      <SectionTitle icon="clock" id="set-rhythm">
        리듬
      </SectionTitle>
      <div className="ui-card" data-slot="rhythm">
        <div className="ui-card__body mo-stack">
          <p className="mo-lead">아침 브리핑·저녁 정리 시각과 알림을 줄이는 때를 정합니다.</p>
          {!state ? (
            failed ? (
              <p className="hint">리듬 설정을 불러오지 못했습니다. 기본 시각(평일 07:30·21:30, 주말 09:00·21:30)으로 돕니다.</p>
            ) : (
              <Skeleton height={120} label="리듬 불러오는 중" />
            )
          ) : (
            <>
              {groups.map(({ g, fields }) => (
                <fieldset key={g} className="mo-stack" data-rhythm-group={g}>
                  <legend>
                    <b>{RHYTHM_GROUP_LABEL[g]}</b>
                  </legend>
                  {fields.map((f) => (
                    <label key={f.id} className="mo-field">
                      <span>{f.label}</span>
                      {f.kind === "time" ? (
                        <input
                          className="mo-input"
                          type="time"
                          name={f.id}
                          value={shownValue(state.settings, drafts, f.id)}
                          onChange={(e) => {
                            const v = e.target.value;
                            setDrafts((d) => editDraft(d, f.id, v));
                          }}
                          onBlur={() => void commit(f.id)}
                        />
                      ) : (
                        <select className="mo-input" name={f.id} value={fieldValue(state.settings, f.id)} onChange={(e) => void onSave(f.id, e.target.value)}>
                          {CAP_CHOICES.map((n) => (
                            <option key={n} value={String(n)}>
                              {n}개
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                  ))}
                </fieldset>
              ))}
              <p className="hint">조용 시간에 생긴 알림은 모았다가 끝나는 때 한꺼번에 보냅니다. 권유가 하루 상한을 넘으면 저녁 정리로 미룹니다. 내 차례·명령 결과는 세지 않습니다.</p>
              <p className="hint num">{nextLine(state)}</p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** 묶음 줄 아이콘 */
const GROUP_ICON: Record<SettingsGroup, IconName> = { connect: "link", account: "user", usage: "clock", memory: "bulb", news: "megaphone", otto: "chat", push: "bell", app: "monitor", log: "clock" };

/**
 * 설정(docs/settings-ia.md, 묶음은 docs/ui-redesign.md §3.5): #/settings 는 첫 화면 — 확인할 것(있을 때만)
 * → 모든 설정(묶음 5줄, 줄마다 상태 요약). #/settings/<묶음> 은 그 묶음 칸들(깊이 1 — ‹ 뒤로 → 첫 화면): 바로 보이는 것 → 접힘 → 위험 구역.
 * `?open=<칸>` 이면 그 접힘을 펼친 채 연다(예: #/settings/otto?open=actions).
 */
export function SettingsView({
  query,
  refreshKey,
  hosts: hostsIn,
  newBuild,
  onError,
}: {
  query: URLSearchParams;
  refreshKey: number;
  /** 줄 요약용 — 없으면 첫 화면이 직접 읽는다 */
  hosts?: CcHost[];
  newBuild: boolean;
  onError: (e: unknown) => void;
}) {
  const group = (query.get("section") as SettingsGroup | null) ?? null;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [hostsRead, setHostsRead] = useState<CcHost[]>([]);
  const hosts = hostsIn ?? hostsRead;
  const flash = query.get("google");
  const flashMessage = query.get("message");
  const open = query.get("open");

  const load = useCallback(
    () =>
      api
        .settings()
        .then((s) => {
          setSettings(s);
          setFailed(false);
          return s;
        })
        .catch((e: unknown) => {
          setFailed(true);
          onError(e);
          return null;
        }),
    [onError],
  );
  useEffect(() => {
    void load();
    if (group === "log") api.audit(60).then(setAudit).catch(onError);
    if (!group) {
      api.push().then(setPush).catch(() => {});
      api.ccHosts().then(setHostsRead).catch(() => {});
    }
  }, [refreshKey, onError, group, load]);

  if (!group) {
    return (
      <SettingsHome
        settings={settings}
        hosts={hosts}
        push={push}
        newBuild={newBuild}
      />
    );
  }

  const needSettings = group === "connect" || group === "otto";
  if (!settings && needSettings)
    return (
      <div className="page mo-set">
        <div className="column">
          {failed ? (
            <Empty
              icon="alert"
              title="설정을 불러오지 못했습니다"
              actions={
                <Button icon="refresh" onClick={() => void load()}>
                  다시 시도
                </Button>
              }
            />
          ) : (
            <div className="stack" role="status" aria-label="설정 불러오는 중">
              <Skeleton height={300} label="" />
              <Skeleton height={140} label="" />
            </div>
          )}
        </div>
      </div>
    );
  const writes = settings?.actions.filter((a) => a.kind === "write") ?? [];

  return (
    <div className="page mo-set">
      <div className="column">
        {group === "connect" && settings && (
          <ConnectGroup
            settings={settings}
            onSettings={setSettings}
            reload={load}
            flash={flash}
            flashMessage={flashMessage}
            refreshKey={refreshKey}
            onError={onError}
          />
        )}
        {group === "otto" && settings && (
          <>
            <RhythmCard />
            <section className="mo-sec" aria-labelledby="set-policy">
              <SectionTitle icon="shield" id="set-policy">
                승인 정책
              </SectionTitle>
              <div className="ui-card">
                <div className="ui-card__body mo-stack">
                  <p className="mo-lead">
                    외부에 쓰는 행동은 승인 후 실행합니다. 쓰기 행동 <b className="num">{writes.length}</b>개, 자동 실행{" "}
                    <b className="num">{writes.filter((a) => a.mode === "auto").length}</b>개, 승인 요청은 <span className="num">{settings.policy.ttlHours}</span>시간 뒤
                    만료됩니다.
                  </p>
                  {settings.policy.error && (
                    <Callout tone="red" icon="alert">
                      정책 파일 오류 — 직전 정책을 계속 씁니다: {settings.policy.error}
                    </Callout>
                  )}
                  {settings.policy.unknownAutoApprove.length > 0 && (
                    <Callout tone="red" icon="alert">
                      정책 파일에 없는 행동 ID: {settings.policy.unknownAutoApprove.join(", ")}
                    </Callout>
                  )}
                  {(settings.policy.ignoredAutoApprove?.length ?? 0) > 0 && (
                    <Callout icon="info">늘 승인을 받는 행동이라 자동 실행하지 않음: {settings.policy.ignoredAutoApprove!.join(", ")}</Callout>
                  )}
                </div>
              </div>
              <Fold id="actions" title="행동 목록" sum={`${writes.length}개`} open={open === "actions"}>
                <p className="hint">
                  자동 실행할 행동은 맥북의 <code>config/policy.yaml</code> 에 적으면 바로 반영됩니다.
                </p>
                {writes.length === 0 ? (
                  <None icon="info">등록된 쓰기 행동이 없습니다(Google 연결 전).</None>
                ) : (
                  <ul className="mo-kv">
                    {writes.map((a) => (
                      <li key={a.id}>
                        <span className="mo-kv__name">{a.label}</span>
                        <code className="mo-kv__code">{a.id}</code>
                        <Badge tone={a.mode === "auto" ? "green" : "gray"}>{a.mode === "auto" ? "자동 실행" : "승인 필요"}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </Fold>
            </section>
          </>
        )}
        {group === "account" && <AccountsPanel onError={onError} />}
        {group === "usage" && <UsagePanel onError={onError} />}
        {group === "memory" && <MemoryView pane={memoryPane(query)} factId={memoryFactId(query)} refreshKey={refreshKey} onError={onError} />}
        {group === "news" && <NewsPanel onError={onError} refreshKey={refreshKey} />}
        {group === "push" && <PushPanel onError={onError} />}
        {group === "app" && <AppPanel />}
        {group === "log" && (
          <section className="mo-sec" aria-labelledby="set-audit">
            <SectionTitle icon="clock" id="set-audit">
              감사 로그, 최근 60줄
            </SectionTitle>
            {audit === null ? (
              <Skeleton lines={8} height={22} label="감사 로그 불러오는 중" />
            ) : audit.length === 0 ? (
              <Empty icon="clock" title="기록이 없습니다">
                승인·실행·연결처럼 OTTO가 밖으로 한 일은 여기에 남습니다.
              </Empty>
            ) : (
              <ol className="ui-card audit">
                {audit.map((e) => (
                  <li key={e.id}>
                    <time className="num" dateTime={e.ts} title={fullTime(e.ts)}>
                      {fmt(e.ts)}
                    </time>
                    <span className="audit__who">{ACTOR[e.actor] ?? e.actor}</span>
                    <span className="audit__what">{AUDIT_ACTION[e.action] ?? e.action}</span>
                    <span className="audit__detail">{auditLine(e) || e.target}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function ClientForm({
  onSaved,
  onCancel,
  save = api.setGoogleClient,
  hint = "Google Cloud 콘솔의 OAuth 클라이언트(웹 애플리케이션) 값을 붙여 넣으세요. 맥북 키체인에만 저장됩니다.",
}: {
  onSaved: (st: NonNullable<Settings["google"]>) => void;
  onCancel: (() => void) | undefined;
  /** 저장 API(기본: Google 연결 클라이언트) */
  save?: (clientId: string, clientSecret: string) => Promise<GoogleStatus>;
  hint?: string;
}) {
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="mo-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setError(null);
        try {
          onSaved(await save(id.trim(), secret.trim()));
          setSecret("");
          ok("OAuth 클라이언트를 저장했습니다", "이제 Google 계정을 연결할 수 있습니다.");
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setSaving(false);
        }
      }}
    >
      <p className="hint">{hint}</p>
      <label className="mo-field">
        <span>클라이언트 ID</span>
        <input className="mo-input" value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" spellCheck={false} placeholder="….apps.googleusercontent.com" />
      </label>
      <label className="mo-field">
        <span>클라이언트 보안 비밀번호</span>
        <input className="mo-input" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      {error && (
        <p className="mo-form__error" role="alert">
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      <div className="mo-row-btns">
        <Button type="submit" variant="primary" icon="check" busy={saving} disabled={!id.trim() || !secret.trim()}>
          저장
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            취소
          </Button>
        )}
      </div>
    </form>
  );
}

/** 첫 화면(docs/settings-ia.md §3.1): 확인할 것(있을 때만) → 모든 설정(묶음 줄, 자주 여는 것부터) */
function SettingsHome({
  settings,
  hosts,
  push,
  newBuild,
}: {
  settings: Settings | null;
  hosts: CcHost[];
  push: PushState | null;
  newBuild: boolean;
}) {
  const [updating, setUpdating] = useState(false);
  const sum = groupSummaries({ settings, hosts, push, newBuild, now: Date.now() });
  const items = attention({ settings, newBuild });
  const label = Object.fromEntries(SETTINGS_GROUPS.map((x) => [x.id, x.label])) as Record<SettingsGroup, string>;

  const act = (x: Attention) => {
    if ("href" in x) return null;
    if (x.act === "connect")
      return (
        <LinkButton size="sm" variant="primary" icon="refresh" href={GOOGLE_CONNECT}>
          다시 연결
        </LinkButton>
      );
    return (
      <Button
        size="sm"
        variant="primary"
        icon="download"
        busy={updating}
        onClick={() => {
          setUpdating(true);
          void updateAndReload();
        }}
      >
        업데이트
      </Button>
    );
  };

  return (
    <div className="page mo-set">
      <div className="column">
        {items.length > 0 && (
          <section className="mo-sec" aria-labelledby="shome-attn">
            <SectionTitle icon="alert" id="shome-attn">
              확인할 것
            </SectionTitle>
            <ul className="ui-card ui-card--amber mo-rowlist">
              {items.map((x) => (
                <li key={x.id}>
                  {"href" in x ? (
                    <a className="mo-rowlist__row" href={x.href}>
                      <span className="mo-dot mo-dot--amber" aria-hidden="true" />
                      <span className="mo-rowlist__text">{x.text}</span>
                      <Icon name="chevronRight" size={16} className="mo-link__go" />
                    </a>
                  ) : (
                    <div className="mo-rowlist__row">
                      <span className="mo-dot mo-dot--amber" aria-hidden="true" />
                      <span className="mo-rowlist__text">{x.text}</span>
                      {act(x)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mo-sec" aria-labelledby="shome-all">
          <SectionTitle icon="gear" id="shome-all">
            모든 설정
          </SectionTitle>
          <ul className="ui-card mo-rowlist">
            {GROUP_ORDER.map((id) => (
              <li key={id}>
                <a className="mo-rowlist__row" href={`#/settings/${id}`}>
                  <Icon name={GROUP_ICON[id]} size={18} className="mo-rowlist__icon" />
                  <b className="mo-rowlist__label">{label[id]}</b>
                  <span className="mo-rowlist__sum">{sum[id].text}</span>
                  {sum[id].dot && <span className="mo-dot mo-dot--amber" role="img" aria-label="확인할 것 있음" />}
                  <Icon name="chevronRight" size={16} className="mo-link__go" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Google 연결 시작 주소(core: 302 → Google 동의 → /api/google/callback → /#/settings?google=…) */
const GOOGLE_CONNECT = "/api/google/connect";

/** 되돌리기 어려운 일 한 줄: 설명 + 버튼 → 한 번 더 확인(빨간 버튼 + 취소) */
function DangerRow({ title, text, button, confirm, onConfirm }: { title: string; text: string; button: string; confirm: string; onConfirm: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mo-danger__row">
      <div className="mo-danger__text">
        <b>{title}</b>
        <span>{asking ? confirm : text}</span>
      </div>
      <div className="mo-row-btns">
        {asking ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => setAsking(false)} disabled={busy}>
              취소
            </Button>
            <Button
              variant="danger"
              size="sm"
              busy={busy}
              onClick={() => {
                setBusy(true);
                void onConfirm().finally(() => {
                  setBusy(false);
                  setAsking(false);
                });
              }}
            >
              {button}
            </Button>
          </>
        ) : (
          <Button variant="danger-ghost" size="sm" onClick={() => setAsking(true)}>
            {button}
          </Button>
        )}
      </div>
    </div>
  );
}

/** 위험 구역: 빨간 테두리 카드 하나에 되돌리기 어려운 버튼을 모은다(설계서 §5.7 모양만) */
export function DangerZone({ children }: { children: ReactNode }) {
  return (
    <section className="mo-sec" aria-labelledby="danger-zone">
      <SectionTitle icon="alert" id="danger-zone">
        위험 구역
      </SectionTitle>
      <div className="ui-card ui-card--red mo-danger">{children}</div>
    </section>
  );
}

/**
 * Google 카드(설계서 §5.8 을 OTTO에 맞게): 머리(로고·이름·단계 배지) → 상태(연결 계정·오류·빠진 권한) → 권한 두 칸(쓰는 권한 / OTTO가 할 수 없는 것)
 * → 발(힌트 + 버튼). 연결은 새 창에서 동의하고, 이 화면은 4초마다 상태를 받아(10분까지) 끝나면 바로 바뀐다.
 * 새 창이 막혔거나 폰 앱이면 「동의 창 열기」·「이 창에서 열기」.
 */
export function GoogleCard({ settings, onSettings, reload }: { settings: Settings; onSettings: (s: Settings) => void; reload: () => Promise<Settings | null> }) {
  const g = settings.google;
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [editingClient, setEditingClient] = useState(false);
  const [checking, setChecking] = useState(false);
  const phase = googlePhase(g, waiting !== null);
  const badge = phaseBadge(phase, g);

  // 기다리는 동안: 새 상태가 오면(4초마다·창에 돌아올 때·실시간 알림) 끝났는지 본다
  useEffect(() => {
    if (!waiting) return;
    const out = waitOutcome(waiting, g, Date.now());
    if (!out) return;
    setWaiting(null);
    if (out === "gone") return;
    const t = WAIT_TOAST[out];
    toast(t.title, { tone: t.tone, body: out === "connected" ? (g?.email ?? "") : t.body });
  }, [g, waiting]);
  useEffect(() => {
    if (!waiting) return;
    const tick = () => {
      if (Date.now() - waiting.since >= WAIT_LIMIT_MS) {
        setWaiting(null);
        toast(WAIT_TOAST.timeout.title, { tone: "warn", body: WAIT_TOAST.timeout.body });
        return;
      }
      void reload();
    };
    const timer = setInterval(tick, WAIT_POLL_MS);
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [waiting, reload]);

  const connect = () => {
    const w = window.open(GOOGLE_CONNECT, "_blank");
    if (w) {
      try {
        w.opener = null;
      } catch {
        // 다른 출처로 넘어간 뒤면 못 바꾼다 — 괜찮다
      }
    }
    setWaiting(startWaiting(g, Date.now(), !w));
  };
  const recheck = async () => {
    setChecking(true);
    const s = await reload();
    setChecking(false);
    if (s?.google?.clientConfigured) ok("OAuth 클라이언트를 찾았습니다", "이제 Google 계정을 연결할 수 있습니다.");
    else if (s) toast("아직 등록되지 않았습니다", { tone: "warn", body: "OAuth 클라이언트를 저장한 뒤 다시 확인하세요." });
  };

  const scopes = g?.connected && g.scopes.length ? g.scopes : OTTO_SCOPES;
  const missing = g?.connected ? scopeLabels(g.missingScopes) : [];
  const cannot = cannotDo(settings.actions);
  const auto = autoWrites(settings.actions);

  const foot =
    phase === "unconfigured" ? (
      <>
        <span className="mo-foot__hint">OAuth 클라이언트를 저장하면 이 화면에서 연결할 수 있습니다</span>
        <Button size="sm" icon="refresh" busy={checking} onClick={() => void recheck()}>
          다시 확인
        </Button>
      </>
    ) : phase === "waiting" ? (
      <>
        <span className="mo-foot__hint">창을 닫았거나 다른 계정으로 들어갔다면 다시 시도하세요</span>
        <span className="mo-row-btns">
          <LinkButton size="sm" variant={waiting?.blocked ? "primary" : "secondary"} icon="external" href={GOOGLE_CONNECT} target="_blank" rel="noopener">
            {waiting?.blocked ? "동의 창 열기" : "창 다시 열기"}
          </LinkButton>
          <LinkButton size="sm" variant="ghost" href={GOOGLE_CONNECT}>
            이 창에서 열기
          </LinkButton>
          <Button size="sm" variant="ghost" onClick={() => setWaiting(null)}>
            취소
          </Button>
        </span>
      </>
    ) : phase === "connected" ? (
      <>
        <span className="mo-foot__hint">권한을 바꾸거나 로그인이 풀렸을 때 다시 연결합니다</span>
        <Button size="sm" icon="refresh" onClick={connect}>
          다시 연결
        </Button>
      </>
    ) : (
      <>
        <span className="mo-foot__hint">새 창에서 사용자 님 Google 계정으로 로그인합니다</span>
        <Button size="sm" variant="primary" icon={phase === "broken" ? "refresh" : "google"} onClick={connect}>
          {phase === "broken" ? "다시 연결" : "Google 계정 연결"}
        </Button>
      </>
    );

  const WHAT = "OTTO가 일정·할 일·메일·Drive 를 읽고, 쓰기는 승인 카드로 맡깁니다";
  const info = (
    <>
            <dl className="mo-dl">
              {g?.connected ? (
                <>
                  <dt>계정</dt>
                  <dd>
                    <Icon name="user" size={14} /> {g.email ?? "알 수 없음"}
                  </dd>
                  {g.connectedAt && (
                    <>
                      <dt>연결 시각</dt>
                      <dd className="num" title={fullTime(g.connectedAt)}>
                        {fmt(g.connectedAt)}
                      </dd>
                    </>
                  )}
                  <dt>마지막 성공</dt>
                  <dd className="num" title={g.lastOkAt ? fullTime(g.lastOkAt) : undefined}>
                    {fmt(g.lastOkAt)}
                  </dd>
                </>
              ) : (
                g?.connectedAt && (
                  <>
                    <dt>마지막 연결</dt>
                    <dd className="num" title={fullTime(g.connectedAt)}>
                      {fmt(g.connectedAt)}
                    </dd>
                  </>
                )
              )}
            </dl>
            {editingClient ? (
              <ClientForm
                onSaved={(st) => {
                  onSettings({ ...settings, google: st });
                  setEditingClient(false);
                }}
                onCancel={() => setEditingClient(false)}
              />
            ) : (
              <Button size="sm" variant="ghost" icon="key" className="mo-gcard__client" onClick={() => setEditingClient(true)}>
                OAuth 클라이언트 바꾸기
              </Button>
            )}
    </>
  );
  return (
    <article className={`mo-gcard mo-gcard--${phase}`} aria-labelledby="gcard-title">
      <div className="mo-gcard__head">
        <span className="mo-gcard__logo" aria-hidden="true">
          <Icon name="google" size={20} />
        </span>
        <div className="mo-gcard__titles">
          <h3 id="gcard-title">Google</h3>
          <p className={g?.connected ? "num" : undefined} title={g?.connected && g.lastOkAt ? fullTime(g.lastOkAt) : undefined}>
            {g?.connected ? `${g.email ?? "알 수 없음"}, 마지막 성공 ${fmt(g.lastOkAt)}` : WHAT}
          </p>
        </div>
        <span className={`mo-gcard__state mo-gcard__state--${badge.tone}`}>
          {phase === "waiting" ? <Spinner small /> : <span className={`mo-dot mo-dot--${badge.tone}`} aria-hidden="true" />}
          {badge.label}
        </span>
        <div className="mo-gcard__acts mo-foot">{foot}</div>
      </div>

      <div className="mo-gcard__status">
        {phase === "unconfigured" ? (
          <ClientForm onSaved={(st) => onSettings({ ...settings, google: st })} onCancel={undefined} />
        ) : phase === "waiting" ? (
          <Banner tone="accent" icon="google">
            <span className="mo-wait">
              <Spinner small label="기다리는 중" />
              브라우저에서 동의를 마치세요… (기다리는 중)
            </span>
            <span className="mo-wait__sub">
              {waiting?.blocked ? "새 창이 막혔습니다. 아래 「동의 창 열기」를 눌러 주세요." : "새 창에서 로그인하고 허용을 누르면 여기가 바로 바뀝니다."}
            </span>
          </Banner>
        ) : (
          <>
            {phase === "broken" && (
              <Callout tone="red" icon="alert">
                <b>{g?.connectedAt ? "Google 연결이 끊겼습니다" : "Google에 연결하지 못했습니다"}</b>
                {g?.needsReconnect && " — 토큰이 만료되었거나 취소되었습니다."}
                {g?.lastError && <span className="mo-callout__detail">{g.lastError}</span>}
              </Callout>
            )}
            {phase === "connected" && g?.lastError && (
              <Callout tone="amber" icon="alert">
                <b>최근 오류</b> <span className="mo-callout__detail">{g.lastError}</span>
              </Callout>
            )}
            {missing.length > 0 && (
              <Callout tone="amber" icon="key">
                <b>동의 화면에서 빠진 권한이 있습니다:</b> {missing.map((m) => m.text).join(", ")}. 다시 연결하면서 모두 체크하세요.
              </Callout>
            )}
          </>
        )}
      </div>

      {phase !== "unconfigured" && (
        <details className="mo-gcard__more" open={phase !== "connected" || editingClient ? true : undefined}>
          <summary>
            <Icon name="chevronDown" size={13} className="mo-gcard__chev" />
            권한과 자세히
          </summary>
          <div className="mo-gcard__status">
            {g?.connected && <p className="hint">{WHAT}</p>}
            {phase !== "waiting" && info}
          </div>
        <div className="mo-gcard__perms">
          <div className="mo-perm">
            <h4>{g?.connected ? "쓰는 권한" : "연결하면 허용할 권한"}</h4>
            <ul>
              {scopeLabels(scopes).map((s) => (
                <li key={s.text}>
                  <span className="mo-perm__icon mo-perm__icon--ok" aria-hidden="true">
                    <Icon name={s.icon} size={15} />
                  </span>
                  {s.raw ? <code>{s.text}</code> : s.text}
                </li>
              ))}
            </ul>
          </div>
          <div className="mo-perm">
            <h4>OTTO가 할 수 없는 것</h4>
            <ul>
              {cannot.map((t) => (
                <li key={t}>
                  <span className="mo-perm__icon" aria-hidden="true">
                    <Icon name="ban" size={15} />
                  </span>
                  {t}
                </li>
              ))}
              <li>
                <span className="mo-perm__icon" aria-hidden="true">
                  <Icon name="shield" size={15} />
                </span>
                승인 없이 쓰기{auto > 0 ? ` (자동 실행으로 정한 ${auto}개만 예외)` : ""}
              </li>
            </ul>
            <p className="hint">이런 일은 OTTO가 하지 않습니다. 필요하면 Google 에서 직접 하세요. 목록은 OTTO 승인 정책에서 옵니다.</p>
          </div>
        </div>
        </details>
      )}

    </article>
  );
}
/**
 * 연결 묶음(docs/settings-ia.md §3.3): Google 카드와 Claude Code 호스트 카드, 맨 아래 위험 구역(Google 연결 해제·호스트 해제).
 * 처음 설정(클라이언트 없음·호스트 없음)이면 그 칸이 바로 보이고, 막 받은 호스트 토큰도 바로(한 번만 보이는 값).
 */
function ConnectGroup({
  settings,
  onSettings,
  reload,
  flash,
  flashMessage,
  refreshKey,
  onError,
}: {
  settings: Settings;
  onSettings: (s: Settings) => void;
  reload: () => Promise<Settings | null>;
  flash: string | null;
  flashMessage: string | null;
  refreshKey: number;
  onError: (e: unknown) => void;
}) {
  const g = settings.google;
  const policyError = settings.ccPolicy?.error ?? null;
  const [hosts, setHosts] = useState<CcHost[] | null>(null);
  const [name, setName] = useState("macbook-pro");
  const [adding, setAdding] = useState(false);
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);

  useEffect(() => {
    api.ccHosts().then(setHosts).catch(onError);
  }, [refreshKey, onError]);

  // Google 동의를 마치고 돌아온 창(?google=connected|error): 결과를 토스트로 한 번, 주소는 묶음으로 되돌린다
  useEffect(() => {
    if (flash === "connected") ok("Google 을 연결했습니다");
    else if (flash === "error") toast("연결하지 못했습니다", { tone: "error", ...(flashMessage ? { body: flashMessage } : {}) });
    if (flash) history.replaceState(null, "", "#/settings/connect");
  }, [flash, flashMessage]);

  const add = async () => {
    setAdding(true);
    try {
      const r = await api.ccAddHost(name.trim());
      setIssued(r);
      ok("호스트를 추가했습니다", `${r.name} — 토큰은 이 화면에서 한 번만 보입니다.`);
      setHosts(await api.ccHosts());
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail("호스트를 추가하지 못했습니다", e);
    } finally {
      setAdding(false);
    }
  };

  const revoke = async (n: string) => {
    try {
      await api.ccRevokeHost(n);
      ok("호스트를 해제했습니다", n);
      if (issued?.name === n) setIssued(null);
      setHosts(await api.ccHosts());
    } catch (e) {
      fail("호스트를 해제하지 못했습니다", e);
    }
  };
  const disconnect = async () => {
    try {
      const st = await api.disconnectGoogle();
      onSettings({ ...settings, google: st });
      ok("Google 연결을 해제했습니다", "만든 일정·초안·파일은 Google 에 그대로 남습니다.");
    } catch (e) {
      fail("연결을 해제하지 못했습니다", e);
    }
  };

  const addForm = (
    <form
      className="mo-inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <label className="mo-field">
        <span>새 호스트 이름</span>
        <input className="mo-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <Button type="submit" variant="primary" icon="plus" busy={adding} disabled={!name.trim()}>
        호스트 추가
      </Button>
    </form>
  );
  const noHosts = hosts !== null && hosts.length === 0;
  const canDisconnect = !!g && (g.connected || g.needsReconnect);

  return (
    <>
      <section className="mo-sec" aria-labelledby="set-google">
        <SectionTitle icon="google" id="set-google">
          연결된 서비스
        </SectionTitle>
        {/* 띠 하나 + 연결마다 줄(12-04 6단위): 이름 · 「계정, 마지막 성공」 · 상태 점 · 동작. 권한·주소는 「권한과 자세히」 안 */}
        <div className="mo-conn">
          <GoogleCard settings={settings} onSettings={onSettings} reload={reload} />
          <McpCard refreshKey={refreshKey} onError={onError} />
          <HealthIngestCard refreshKey={refreshKey} onError={onError} />
        </div>
      </section>

      <section className="mo-sec" aria-labelledby="set-hosts">
        <SectionTitle icon="hosts" id="set-hosts">
          Claude Code 호스트
        </SectionTitle>
        <div className="ui-card">
          <div className="ui-card__body mo-stack">
            {policyError && (
              <Callout tone="red" icon="alert">
                정책 파일 오류 — 직전 정책을 계속 씁니다: {policyError}
              </Callout>
            )}
            {hosts === null ? (
              <Skeleton lines={2} height={22} label="호스트 불러오는 중" />
            ) : noHosts ? (
              <None icon="hosts">아직 호스트가 없습니다. 이름을 정하고 추가하면 설치 명령과 토큰이 나옵니다.</None>
            ) : (
              <ul className="mo-kv">
                {hosts.map((h) => (
                  <li key={h.name}>
                    <span className="mo-kv__name">
                      <Icon name="hosts" size={15} /> {h.name}
                    </span>
                    <span className="mo-kv__code num" title={h.lastConnectedAt ? `마지막 연결 ${fullTime(h.lastConnectedAt)}` : undefined}>
                      {h.connected ? `v${h.version ?? "?"}` : `마지막 연결 ${h.lastConnectedAt ? fmt(h.lastConnectedAt) : "아직 없음"}`}
                    </span>
                    <Badge tone={h.connected ? "green" : "gray"}>{h.connected ? "연결됨" : "끊김"}</Badge>
                  </li>
                ))}
              </ul>
            )}
            {issued && (
              <div className="issued">
                <p className="hint">
                  <strong>{issued.name}</strong> 토큰입니다. 이 화면을 떠나면 다시 볼 수 없습니다. 맥북프로 터미널에서 아래 명령을 실행하고, 토큰을 물으면 붙여 넣으세요.
                </p>
                <pre className="issued__cmd">pnpm relay:install {issued.name}</pre>
                <div className="mo-row-btns">
                  <code className="issued__token">{issued.token}</code>
                  <Button
                    size="sm"
                    variant="primary"
                    icon="copy"
                    onClick={() =>
                      void navigator.clipboard.writeText(issued.token).then(
                        () => ok("토큰을 복사했습니다"),
                        () => toast("복사하지 못했습니다", { tone: "error", body: "토큰을 길게 눌러 복사하세요." }),
                      )
                    }
                  >
                    토큰 복사
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setIssued(null)}>
                    다 했어요
                  </Button>
                </div>
              </div>
            )}
            {noHosts && !issued && addForm}
          </div>
          {!noHosts && hosts !== null && !issued && (
            <div className="ui-card__foot">
              <Fold id="add-host" title="호스트 추가" sum="토큰 발급">
                {addForm}
              </Fold>
            </div>
          )}
        </div>
        <p className="hint">
          세션 보드와 권한 요청 카드는 호스트의 otto-relay 가 보내 줍니다. 권한 요청 판단 규칙은 맥북의 <code>config/cc-policy.yaml</code> 에 있고, 저장하면 바로 반영됩니다.
        </p>
      </section>

      {(canDisconnect || (hosts?.length ?? 0) > 0) && (
        <DangerZone>
          {canDisconnect && (
            <DangerRow
              title="Google 연결 해제"
              text="OTTO가 일정·할 일·메일·Drive 를 더 이상 읽고 쓰지 못합니다."
              confirm="정말 해제할까요? 이미 만든 일정·초안·파일은 Google 에 그대로 남고, 다시 쓰려면 다시 연결하면 됩니다."
              button="연결 해제"
              onConfirm={disconnect}
            />
          )}
          {hosts?.map((h) => (
            <DangerRow
              key={h.name}
              title={`호스트 해제, ${h.name}`}
              text="이 호스트의 토큰을 지웁니다. 그 맥의 relay 는 다시 설치해야 붙습니다."
              confirm={`정말 ${h.name} 을(를) 해제할까요? 그 호스트의 세션·권한 요청이 OTTO에 오지 않습니다.`}
              button="해제"
              onConfirm={() => revoke(h.name)}
            />
          ))}
        </DangerZone>
      )}
    </>
  );
}

function urlBase64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Macintosh/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : "기기";
  const standalone = matchMedia("(display-mode: standalone)").matches;
  return `${device}${standalone ? " 홈 화면 앱" : " 브라우저"}`;
}

function PushPanel({ onError }: { onError: (e: unknown) => void }) {
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const [state, setState] = useState<PushState | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.push().then(setState).catch(onError);
  useEffect(() => {
    void load();
    if (supported) {
      void navigator.serviceWorker.ready
        .then((r) => r.pushManager.getSubscription())
        .then((sub) => setMine(sub?.endpoint ?? null))
        .catch(() => setMine(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail("알림 설정을 바꾸지 못했습니다", e);
    } finally {
      setBusy(false);
    }
  };

  const enable = () =>
    run(async () => {
      // iOS: 버튼을 누른 그 동작 안에서 바로 권한을 물어야 한다
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        toast("알림이 허용되지 않았습니다", { tone: "warn", body: "아이폰 설정 > 알림 > OTTO에서 켤 수 있습니다." });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(state!.publicKey) }));
      await api.pushSubscribe(sub.toJSON(), deviceLabel());
      setMine(sub.endpoint);
      ok("이 기기에서 알림을 켰습니다");
      await load();
    });

  const disable = () =>
    run(async () => {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api.pushUnsubscribe(sub.endpoint);
        await sub.unsubscribe();
      }
      setMine(null);
      ok("이 기기의 알림을 껐습니다");
      await load();
    });

  const test = () =>
    run(async () => {
      const r = await api.pushTest();
      if (r.sent > 0) ok("시험 알림을 보냈습니다", `기기 ${r.sent}대`);
      else toast("알림을 켠 기기가 없습니다", { tone: "warn" });
    });

  const on = Boolean(mine && state?.devices.some((d) => d.endpoint === mine));

  return (
    <section className="mo-sec" aria-labelledby="set-push">
      <SectionTitle icon="bell" id="set-push">
        알림
      </SectionTitle>
      <div className="ui-card">
        <div className="ui-card__body mo-stack">
          <p className="mo-lead">승인 요청(OTTO의 쓰기 행동, Claude Code 권한 요청)이 생기면 알립니다.</p>
          {!supported ? (
            <Callout icon="info">이 화면에서는 알림을 켤 수 없습니다. 아이폰은 Safari 에서 홈 화면에 추가한 OTTO 앱으로 열어야 켤 수 있습니다.</Callout>
          ) : (
            <div className="mo-row-btns">
              {on ? (
                <Button icon="bellOff" busy={busy} onClick={() => void disable()}>
                  이 기기 알림 끄기
                </Button>
              ) : (
                <Button variant="primary" icon="bell" busy={busy} disabled={!state} onClick={() => void enable()}>
                  이 기기 알림 켜기
                </Button>
              )}
            </div>
          )}
          {state ? (
            <label className="check">
              <input
                type="checkbox"
                checked={state.sessionDone}
                onChange={(e) =>
                  void api.pushPrefs(e.target.checked).then((r) => {
                    setState({ ...state, sessionDone: r.sessionDone });
                    ok(r.sessionDone ? "세션이 끝나면 알립니다" : "세션 끝 알림을 껐습니다");
                  }, onError)
                }
              />
              Claude Code 세션이 작업을 마치면 알림
            </label>
          ) : (
            <Skeleton height={22} width={260} label="알림 설정 불러오는 중" />
          )}
        </div>
        {state && state.devices.length > 0 && (
          <div className="ui-card__foot mo-foot">
            <span className="mo-foot__hint">
              알림을 켠 기기: {state.devices.map((d) => `${d.label || "기기"}${d.endpoint === mine ? "(이 기기)" : ""}`).join(", ")}
            </span>
            {supported && (
              <Button size="sm" variant="ghost" icon="bell" disabled={busy} onClick={() => void test()}>
                시험 알림 보내기
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

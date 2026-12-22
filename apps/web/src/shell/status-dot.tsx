// 상태 점과 폰 「전체 메뉴」 시트 — docs/design.md §4.1·§5.7.
// 상태 점(8px): 이어짐 ink-3 · 끊김 인주 빈 고리 · 다시 붙는 중 숨쉼. 폰 오른쪽 위. 넓은 화면은 왼쪽 단이 메뉴를 다 보이고, 끊겼을 때만 아래에 낱말이 선다(O-79).
// 누르면 「전체 메뉴」 시트: 알림함(O-32) · 도구(O-39) · 자료실(O-34) · 찾기 · 설정 · 계정 · 사용량 · 연결(+ 새 버전). 줄 = 이름 + 오른쪽 지금 값, 누르면 그 자리에서 펼침.
// 설정 전부(OTTO 가 아는 나·리듬·연결·모양·계정·고급)는 #/settings 의 「설정」 한 장(me/me.tsx). 이 시트는 들어가는 길이다.
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { AccountList, AccountNotice, useAccounts } from "../me/account-list.tsx";
import { switchNote } from "../accounts.ts";
import { connState, subscribeConn, type ConnState } from "../events.ts";
import { INBOX_HASH, PLAN_HASH, RECORDS_HASH, SETTINGS_HASH, TALK_HASH, TODAY_HASH, TOOLS_HASH, WORKSHOP_DRAFTS_HASH, WORKSHOP_USAGE_HASH } from "../nav.ts";
import { TOOLS } from "../tools/registry.ts";
import { usageRing, type RingModel } from "../usage.ts";
import { Sheet } from "../design/sheet.tsx";
import { geminiModel, useGemini, type GeminiModel } from "../gemini.tsx";
import { higgsModel, HiggsDetail, useHiggsfield, type HiggsModel } from "../higgsfield.tsx";
import { useUsageStatus } from "./use-usage.ts";
import { t, useT } from "../i18n.ts";

/** 연결 상태 낱말(색 점이 아니라 낱말 — §5.7) */
export const CONN_WORD: Record<ConnState, string> = { get open() { return t("shell.connOpen"); }, get connecting() { return t("shell.connConnecting"); }, get reconnecting() { return t("shell.connReconnecting"); } };

export function useConnState(): ConnState {
  return useSyncExternalStore(subscribeConn, connState, connState);
}

/** 상태 점 모양만(순수 — 시험이 그대로 그린다) */
export function StatusDotView({ state, alert = false, onClick, label }: { state: ConnState; alert?: boolean; onClick?: () => void; label?: string }) {
  useT();
  const name = label ?? `${t("shell.meDotOpen", { conn: CONN_WORD[state] })}${alert ? t("shell.needsCheck") : ""}`;
  return (
    <button type="button" className="shell-status" data-conn={state} data-alert={alert || undefined} onClick={onClick} aria-label={name} title={name} aria-haspopup="dialog">
      <span className="shell-status__dot" aria-hidden="true" />
    </button>
  );
}

export function StatusDot({ alert = false, onClick }: { alert?: boolean; onClick: () => void }) {
  return <StatusDotView state={useConnState()} alert={alert} onClick={onClick} />;
}

/** 사용량 한 줄 값: 「5시간 46% · 7일 71%」 */
export const usageValue = (m: RingModel): string => (m.windows.every((w) => w.percent === null) ? t("shell.usageUnread") : m.windows.map((w) => `${w.label} ${w.text}`).join(" · "));

type Open = "usage" | "account" | "higgs" | "gemini" | null;

/** 창마다 막대 한 줄(5시간·7일) — Claude 와 제미나이가 같이 쓴다 */
function UsageWindows({ usage }: { usage: RingModel }) {
  const t = useT();
  return (
    <>
      {usage.windows.map((w) => (
        <p key={w.label} className="shell-me__use">
          <span className="t-label">{w.label}</span>
          <span className="shell-me__track" aria-hidden="true">
            <span className="shell-me__fill" style={{ transform: `scaleX(${Math.max(0, Math.min(100, w.percent ?? 0)) / 100})` }} />
          </span>
          <span className="shell-me__pct">{w.text}</span>
          <span className="t-caption shell-me__reset">{w.resetAt ? t("shell.resetAt", { at: w.resetAt }) : t("shell.resetUnknown")}</span>
        </p>
      ))}
    </>
  );
}

/** 「전체 메뉴」 시트 속(순수에 가깝게 — 자료는 위에서 받는다) */
export function MeRows({
  conn,
  usage,
  higgs = null,
  gemini = null,
  accounts,
  newBuild,
  googleReconnect,
  inboxUnseen = 0,
  accountValue,
  open,
  onToggle,
  onSearch,
  onSettings,
  onUpdate,
  onInbox = () => (location.hash = INBOX_HASH),
  onLibrary = () => (location.hash = WORKSHOP_DRAFTS_HASH),
  onTools = () => (location.hash = TOOLS_HASH),
  onTalk = () => (location.hash = TALK_HASH),
  onGo = (hash) => (location.hash = hash),
  toolNames = TOOLS.map((t) => t.name).join(" · "),
}: {
  conn: ConnState;
  usage: RingModel;
  /** 힉스필드 크레딧(O-52) — 쓰지 않는 서버면 null, 줄 없음 */
  higgs?: HiggsModel | null;
  /** 제미나이 사용량(O-53) — 쓰지 않는 서버면 null */
  gemini?: GeminiModel | null;
  accounts: ReactNode | null;
  accountValue: string | null;
  newBuild: boolean;
  googleReconnect: boolean;
  /** 알림함에서 안 본 수(O-32) */
  inboxUnseen?: number;
  open: Open;
  onToggle: (o: Open) => void;
  onSearch: () => void;
  onSettings: () => void;
  onUpdate: () => void;
  /** 알림함 열기(O-32) */
  onInbox?: () => void;
  /** 자료실 열기(O-34) */
  onLibrary?: () => void;
  /** 도구 열기(O-39) */
  onTools?: () => void;
  /** 대화 한 장(O-77) */
  onTalk?: () => void;
  /** 오늘·계획·기록 열기(O-78) */
  onGo?: (hash: string) => void;
  /** 도구 줄 오른쪽 값(도구 이름들) */
  toolNames?: string;
}) {
  useT();
  return (
    <div className="shell-me">
      <ul className="shell-me__rows">
        {newBuild && (
          <li>
            <button type="button" className="shell-me__row shell-me__row--seal" onClick={onUpdate}>
              <span className="shell-me__name t-body">{t("shell.updateReady")}</span>
              <span className="shell-me__value t-ui">{t("shell.update")}</span>
            </button>
          </li>
        )}
        <li>
          <button type="button" className="shell-me__row" onClick={onTalk}>
            <span className="shell-me__name t-body">{t("shell.talk")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={() => onGo(TODAY_HASH)}>
            <span className="shell-me__name t-body">{t("shell.tabToday")}</span>
            <span className="shell-me__value">{t("shell.todaySub")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={() => onGo(PLAN_HASH)}>
            <span className="shell-me__name t-body">{t("shell.tabPlan")}</span>
            <span className="shell-me__value">{t("shell.planSub")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={() => onGo(RECORDS_HASH)}>
            <span className="shell-me__name t-body">{t("shell.tabRecords")}</span>
            <span className="shell-me__value">{t("shell.recordsSub")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onInbox}>
            <span className="shell-me__name t-body">{t("shell.inbox")}</span>
            <span className={`shell-me__value${inboxUnseen > 0 ? " shell-me__value--seal" : ""}`}>{inboxUnseen > 0 ? t("shell.newInbox", { count: inboxUnseen }) : t("shell.pastInbox")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onTools}>
            <span className="shell-me__name t-body">{t("shell.tools")}</span>
            <span className="shell-me__value">{toolNames || t("shell.toolsSub")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onLibrary}>
            <span className="shell-me__name t-body">{t("shell.library")}</span>
            <span className="shell-me__value">{t("shell.librarySub")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onSearch}>
            <span className="shell-me__name t-body">{t("shell.find")}</span>
            <span className="shell-me__value">{t("shell.findSub")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onSettings}>
            <span className="shell-me__name t-body">{t("shell.settings")}</span>
            <span className="shell-me__value">{t("shell.settingsSub")}</span>
          </button>
        </li>
        {accountValue !== null && (
          <li className={open === "account" ? "shell-me__open" : undefined}>
            {accounts !== null ? (
              <button type="button" className="shell-me__row" aria-expanded={open === "account"} onClick={() => onToggle(open === "account" ? null : "account")}>
                <span className="shell-me__name t-body">{t("shell.claudeAccounts")}</span>
                <span className="shell-me__value">{accountValue}</span>
              </button>
            ) : (
              <div className="shell-me__row" role="group" aria-label={t("shell.claudeAccountsLabel", { value: accountValue })}>
                <span className="shell-me__name t-body">{t("shell.claudeAccounts")}</span>
                <span className="shell-me__value">{accountValue}</span>
              </div>
            )}
            {open === "account" && accounts !== null && <div className="shell-me__detail">{accounts}</div>}
          </li>
        )}
        <li className={open === "usage" ? "shell-me__open" : undefined}>
          <button type="button" className="shell-me__row" aria-expanded={open === "usage"} onClick={() => onToggle(open === "usage" ? null : "usage")}>
            <span className="shell-me__name t-body">{t("shell.usage")}</span>
            <span className="shell-me__value">{usageValue(usage)}</span>
          </button>
          {open === "usage" && (
            <div className="shell-me__detail">
              <UsageWindows usage={usage} />
              <p className="t-caption shell-me__time">
                {usage.time}
                {usage.time ? " · " : ""}
                <a className="shell-me__link" href={WORKSHOP_USAGE_HASH}>
                  {t("shell.more")}
                </a>
              </p>
            </div>
          )}
        </li>
        {gemini && (
          <li className={open === "gemini" ? "shell-me__open" : undefined}>
            <button type="button" className="shell-me__row" aria-expanded={open === "gemini"} onClick={() => onToggle(open === "gemini" ? null : "gemini")}>
              <span className="shell-me__name t-body">
                {t("shell.gemini")}
                {gemini.reset && open !== "gemini" && <span className="t-caption shell-me__sub">{gemini.reset}</span>}
              </span>
              <span className={`shell-me__value${gemini.low ? " shell-me__value--seal" : ""}`}>{gemini.value}</span>
            </button>
            {open === "gemini" && (
              <div className="shell-me__detail">
                <UsageWindows usage={gemini.ring} />
                <p className="t-caption shell-me__time">{gemini.ring.time}</p>
              </div>
            )}
          </li>
        )}
        {higgs && (
          <li className={open === "higgs" ? "shell-me__open" : undefined}>
            <button type="button" className="shell-me__row" aria-expanded={open === "higgs"} onClick={() => onToggle(open === "higgs" ? null : "higgs")}>
              <span className="shell-me__name t-body">{t("shell.higgsfield")}</span>
              <span className={`shell-me__value${higgs.low ? " shell-me__value--seal" : ""}`}>{higgs.value}</span>
            </button>
            {open === "higgs" && (
              <div className="shell-me__detail">
                <HiggsDetail m={higgs} />
              </div>
            )}
          </li>
        )}
        <li>
          <div className="shell-me__row" role="group" aria-label={t("shell.connLabel", { conn: CONN_WORD[conn] })}>
            <span className="shell-me__name t-body">{t("shell.connection")}</span>
            <span className={`shell-me__value${conn === "open" ? " shell-me__value--ink" : conn === "reconnecting" ? " shell-me__value--seal" : ""}`}>{CONN_WORD[conn]}</span>
          </div>
        </li>
        {googleReconnect && (
          <li>
            <button type="button" className="shell-me__row" onClick={onSettings}>
              <span className="shell-me__name t-body">{t("shell.googleCalendar")}</span>
              <span className="shell-me__value shell-me__value--seal">{t("shell.reconnect")}</span>
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** 「전체 메뉴」 시트 — 열려 있을 때만 자료를 읽는다 */
export function MeSheet({
  open,
  onClose,
  now,
  usageKey,
  newBuild,
  googleReconnect,
  inboxUnseen = 0,
  onSearch,
  onUpdate,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  now: number;
  usageKey: number;
  newBuild: boolean;
  googleReconnect: boolean;
  inboxUnseen?: number;
  onSearch: () => void;
  onUpdate: () => void;
  onError: (e: unknown) => void;
}) {
  useT();
  return (
    <Sheet open={open} onClose={onClose} eyebrow="OTTO" title={t("shell.allMenu")} detent="half">
      {open && <MeBody now={now} usageKey={usageKey} newBuild={newBuild} googleReconnect={googleReconnect} inboxUnseen={inboxUnseen} onSearch={onSearch} onUpdate={onUpdate} onClose={onClose} onError={onError} />}
    </Sheet>
  );
}

function MeBody(p: { now: number; usageKey: number; newBuild: boolean; googleReconnect: boolean; inboxUnseen: number; onSearch: () => void; onUpdate: () => void; onClose: () => void; onError: (e: unknown) => void }) {
  const conn = useConnState();
  const { status, failed } = useUsageStatus(p.usageKey);
  const { state, switchTo } = useAccounts(p.onError);
  const higgs = useHiggsfield();
  const gemini = useGemini();
  const [open, setOpen] = useState<Open>(null);
  const many = !!state && state.accounts.length > 1;
  const cur = state?.accounts.find((a) => a.current);
  const accounts = many ? (
    <div>
      <AccountNotice state={state} />
      <AccountList state={state} switchTo={switchTo} compact />
      <p className="t-caption">{switchNote()}.</p>
    </div>
  ) : null;
  const go = (f: () => void) => () => {
    p.onClose();
    f();
  };
  return (
    <MeRows
      conn={conn}
      usage={usageRing(status, { now: p.now, failed })}
      higgs={higgsModel(higgs, p.now)}
      gemini={geminiModel(gemini, p.now)}
      accounts={accounts}
      accountValue={cur ? cur.email.split("@")[0]! : null}
      newBuild={p.newBuild}
      googleReconnect={p.googleReconnect}
      inboxUnseen={p.inboxUnseen}
      open={open}
      onToggle={setOpen}
      onSearch={go(p.onSearch)}
      onSettings={go(() => (location.hash = SETTINGS_HASH))}
      onInbox={go(() => (location.hash = INBOX_HASH))}
      onLibrary={go(() => (location.hash = WORKSHOP_DRAFTS_HASH))}
      onTools={go(() => (location.hash = TOOLS_HASH))}
      onTalk={go(() => (location.hash = TALK_HASH))}
      onGo={(hash) => go(() => (location.hash = hash))()}
      onUpdate={p.onUpdate}
    />
  );
}

/** 좁은 머리 안(세션 화면)에 끊겼을 때만 보이는 연결 낱말 — 이어져 있으면 아무것도 그리지 않는다 */
export function ConnWord() {
  useT();
  const conn = useConnState();
  if (conn === "open") return null;
  return (
    <span className={`shell-connword t-caption${conn === "reconnecting" ? " t-seal" : ""}`} role="status">
      {CONN_WORD[conn]}
    </span>
  );
}

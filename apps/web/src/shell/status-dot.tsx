// 상태 점과 「나와 OTTO」 시트 — docs/design.md §4.1·§5.7.
// 상태 점(8px): 이어짐 ink-3 · 끊김 인주 빈 고리 · 다시 붙는 중 숨쉼. 폰은 오른쪽 위, 넓은 화면은 목차 단 맨 아래.
// 누르면 「나와 OTTO」 시트: 알림함(O-32) · 도구(O-39) · 자료실(O-34) · 찾기 · 지난 대화 · 설정 · 계정 · 사용량 · 연결(+ 새 버전). 줄 = 이름 + 오른쪽 지금 값, 누르면 그 자리에서 펼침.
// 설정 전부(OTTO 가 아는 나·리듬·연결·모양·계정·고급)는 #/settings 의 「나와 OTTO」 한 장(me/me.tsx). 이 시트는 들어가는 길이다.
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { AccountList, AccountNotice, useAccounts } from "../me/account-list.tsx";
import { SWITCH_NOTE } from "../accounts.ts";
import { connState, subscribeConn, type ConnState } from "../events.ts";
import { INBOX_HASH, SETTINGS_HASH, TOOLS_HASH, WORKSHOP_DRAFTS_HASH, WORKSHOP_USAGE_HASH } from "../nav.ts";
import { TOOLS } from "../tools/registry.ts";
import { usageRing, type RingModel } from "../usage.ts";
import { Sheet } from "../design/sheet.tsx";
import { higgsModel, HiggsDetail, useHiggsfield, type HiggsModel } from "../higgsfield.tsx";
import { useUsageStatus } from "./use-usage.ts";
import { openKeySheet } from "./keys.ts";

/** 연결 상태 낱말(색 점이 아니라 낱말 — §5.7) */
export const CONN_WORD: Record<ConnState, string> = { open: "이어짐", connecting: "붙는 중", reconnecting: "끊김 · 다시 붙는 중" };

export function useConnState(): ConnState {
  return useSyncExternalStore(subscribeConn, connState, connState);
}

/** 상태 점 모양만(순수 — 시험이 그대로 그린다) */
export function StatusDotView({ state, alert = false, onClick, label }: { state: ConnState; alert?: boolean; onClick?: () => void; label?: string }) {
  const name = label ?? `나와 OTTO — ${CONN_WORD[state]}${alert ? ", 확인할 것 있음" : ""}`;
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
export const usageValue = (m: RingModel): string => (m.windows.every((w) => w.percent === null) ? "아직 못 읽었어요" : m.windows.map((w) => `${w.label} ${w.text}`).join(" · "));

type Open = "usage" | "account" | "higgs" | null;

/** 「나와 OTTO」 시트 속(순수에 가깝게 — 자료는 위에서 받는다) */
export function MeRows({
  conn,
  usage,
  higgs = null,
  accounts,
  keyLabel,
  newBuild,
  googleReconnect,
  inboxUnseen = 0,
  accountValue,
  open,
  onToggle,
  onSearch,
  onHistory,
  onSettings,
  onUpdate,
  onInbox = () => (location.hash = INBOX_HASH),
  onKeys = openKeySheet,
  onLibrary = () => (location.hash = WORKSHOP_DRAFTS_HASH),
  onTools = () => (location.hash = TOOLS_HASH),
  toolNames = TOOLS.map((t) => t.name).join(" · "),
}: {
  conn: ConnState;
  usage: RingModel;
  /** 힉스필드 크레딧(O-52) — 쓰지 않는 서버면 null, 줄 없음 */
  higgs?: HiggsModel | null;
  accounts: ReactNode | null;
  accountValue: string | null;
  keyLabel: string | null;
  newBuild: boolean;
  googleReconnect: boolean;
  /** 알림함에서 안 본 수(O-32) */
  inboxUnseen?: number;
  open: Open;
  onToggle: (o: Open) => void;
  onSearch: () => void;
  onHistory: () => void;
  onSettings: () => void;
  onUpdate: () => void;
  /** 알림함 열기(O-32) */
  onInbox?: () => void;
  /** 자료실 열기(O-34) */
  onLibrary?: () => void;
  /** 단축키 표 열기(O-38) */
  onKeys?: () => void;
  /** 도구 열기(O-39) */
  onTools?: () => void;
  /** 도구 줄 오른쪽 값(도구 이름들) */
  toolNames?: string;
}) {
  return (
    <div className="shell-me">
      <ul className="shell-me__rows">
        {newBuild && (
          <li>
            <button type="button" className="shell-me__row shell-me__row--seal" onClick={onUpdate}>
              <span className="shell-me__name t-body">새 버전이 있어요</span>
              <span className="shell-me__value t-ui">업데이트</span>
            </button>
          </li>
        )}
        <li>
          <button type="button" className="shell-me__row" onClick={onInbox}>
            <span className="shell-me__name t-body">알림함</span>
            <span className={`shell-me__value${inboxUnseen > 0 ? " shell-me__value--seal" : ""}`}>{inboxUnseen > 0 ? `새 알림 ${inboxUnseen}` : "지난 알림"}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onTools}>
            <span className="shell-me__name t-body">도구</span>
            <span className="shell-me__value">{toolNames || "OTTO 안 작은 앱"}</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onLibrary}>
            <span className="shell-me__name t-body">자료실</span>
            <span className="shell-me__value">세션이 올린 시안 · 그림 · 문서</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onSearch}>
            <span className="shell-me__name t-body">찾기</span>
            <span className="shell-me__value">{keyLabel ?? "대화 · 프로젝트 · 화면"}</span>
          </button>
        </li>
        {/* 단축키 표(O-38) — 키보드가 있는 넓은 화면에서만(찾기 열쇠 글이 있을 때) */}
        {keyLabel !== null && (
          <li>
            <button type="button" className="shell-me__row" onClick={onKeys}>
              <span className="shell-me__name t-body">단축키</span>
              <span className="shell-me__value">?</span>
            </button>
          </li>
        )}
        <li>
          <button type="button" className="shell-me__row" onClick={onHistory}>
            <span className="shell-me__name t-body">지난 대화</span>
            <span className="shell-me__value">열기</span>
          </button>
        </li>
        <li>
          <button type="button" className="shell-me__row" onClick={onSettings}>
            <span className="shell-me__name t-body">설정</span>
            <span className="shell-me__value">기억 · 리듬 · 연결 · 모양</span>
          </button>
        </li>
        {accountValue !== null && (
          <li className={open === "account" ? "shell-me__open" : undefined}>
            {accounts !== null ? (
              <button type="button" className="shell-me__row" aria-expanded={open === "account"} onClick={() => onToggle(open === "account" ? null : "account")}>
                <span className="shell-me__name t-body">Claude 계정</span>
                <span className="shell-me__value">{accountValue}</span>
              </button>
            ) : (
              <div className="shell-me__row" role="group" aria-label={`Claude 계정 ${accountValue}`}>
                <span className="shell-me__name t-body">Claude 계정</span>
                <span className="shell-me__value">{accountValue}</span>
              </div>
            )}
            {open === "account" && accounts !== null && <div className="shell-me__detail">{accounts}</div>}
          </li>
        )}
        <li className={open === "usage" ? "shell-me__open" : undefined}>
          <button type="button" className="shell-me__row" aria-expanded={open === "usage"} onClick={() => onToggle(open === "usage" ? null : "usage")}>
            <span className="shell-me__name t-body">사용량</span>
            <span className="shell-me__value">{usageValue(usage)}</span>
          </button>
          {open === "usage" && (
            <div className="shell-me__detail">
              {usage.windows.map((w) => (
                <p key={w.label} className="shell-me__use">
                  <span className="t-label">{w.label}</span>
                  <span className="shell-me__track" aria-hidden="true">
                    <span className="shell-me__fill" style={{ transform: `scaleX(${Math.max(0, Math.min(100, w.percent ?? 0)) / 100})` }} />
                  </span>
                  <span className="shell-me__pct">{w.text}</span>
                  <span className="t-caption shell-me__reset">{w.resetAt ? `${w.resetAt} 초기화` : "초기화 시각 모름"}</span>
                </p>
              ))}
              <p className="t-caption shell-me__time">
                {usage.time}
                {usage.time ? " · " : ""}
                <a className="shell-me__link" href={WORKSHOP_USAGE_HASH}>
                  자세히
                </a>
              </p>
            </div>
          )}
        </li>
        {higgs && (
          <li className={open === "higgs" ? "shell-me__open" : undefined}>
            <button type="button" className="shell-me__row" aria-expanded={open === "higgs"} onClick={() => onToggle(open === "higgs" ? null : "higgs")}>
              <span className="shell-me__name t-body">힉스필드</span>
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
          <div className="shell-me__row" role="group" aria-label={`연결 ${CONN_WORD[conn]}`}>
            <span className="shell-me__name t-body">연결</span>
            <span className={`shell-me__value${conn === "open" ? " shell-me__value--ink" : conn === "reconnecting" ? " shell-me__value--seal" : ""}`}>{CONN_WORD[conn]}</span>
          </div>
        </li>
        {googleReconnect && (
          <li>
            <button type="button" className="shell-me__row" onClick={onSettings}>
              <span className="shell-me__name t-body">Google 캘린더</span>
              <span className="shell-me__value shell-me__value--seal">다시 연결하기</span>
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** 「나와 OTTO」 시트 — 열려 있을 때만 자료를 읽는다 */
export function MeSheet({
  open,
  onClose,
  now,
  usageKey,
  keyLabel,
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
  keyLabel: string | null;
  newBuild: boolean;
  googleReconnect: boolean;
  inboxUnseen?: number;
  onSearch: () => void;
  onUpdate: () => void;
  onError: (e: unknown) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} eyebrow="OTTO" title="나와 OTTO" detent="half">
      {open && <MeBody now={now} usageKey={usageKey} keyLabel={keyLabel} newBuild={newBuild} googleReconnect={googleReconnect} inboxUnseen={inboxUnseen} onSearch={onSearch} onUpdate={onUpdate} onClose={onClose} onError={onError} />}
    </Sheet>
  );
}

function MeBody(p: { now: number; usageKey: number; keyLabel: string | null; newBuild: boolean; googleReconnect: boolean; inboxUnseen: number; onSearch: () => void; onUpdate: () => void; onClose: () => void; onError: (e: unknown) => void }) {
  const conn = useConnState();
  const { status, failed } = useUsageStatus(p.usageKey);
  const { state, switchTo } = useAccounts(p.onError);
  const higgs = useHiggsfield();
  const [open, setOpen] = useState<Open>(null);
  const many = !!state && state.accounts.length > 1;
  const cur = state?.accounts.find((a) => a.current);
  const accounts = many ? (
    <div>
      <AccountNotice state={state} />
      <AccountList state={state} switchTo={switchTo} compact />
      <p className="t-caption">{SWITCH_NOTE}.</p>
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
      accounts={accounts}
      accountValue={cur ? cur.email.split("@")[0]! : null}
      keyLabel={p.keyLabel}
      newBuild={p.newBuild}
      googleReconnect={p.googleReconnect}
      inboxUnseen={p.inboxUnseen}
      open={open}
      onToggle={setOpen}
      onSearch={go(p.onSearch)}
      onHistory={go(p.onSearch)}
      onSettings={go(() => (location.hash = SETTINGS_HASH))}
      onInbox={go(() => (location.hash = INBOX_HASH))}
      onLibrary={go(() => (location.hash = WORKSHOP_DRAFTS_HASH))}
      onTools={go(() => (location.hash = TOOLS_HASH))}
      onKeys={go(openKeySheet)}
      onUpdate={p.onUpdate}
    />
  );
}

/** 좁은 머리 안(세션 화면)에 끊겼을 때만 보이는 연결 낱말 — 이어져 있으면 아무것도 그리지 않는다 */
export function ConnWord() {
  const conn = useConnState();
  if (conn === "open") return null;
  return (
    <span className={`shell-connword t-caption${conn === "reconnecting" ? " t-seal" : ""}`} role="status">
      {CONN_WORD[conn]}
    </span>
  );
}

// 넓은 화면(≥900px) 왼쪽 아이콘 줄 — 모모 rail.tsx(리디자인 A ① R1)를 OTTO 탭 다섯으로 다시 짰다(docs/migration.md U17).
// 위부터 OTTO 표지(누르면 오늘) · 탭 다섯 「오늘 · 계획 · 기록 · 작업실 · 들은 것」(아이콘만 — 이름은 title·aria-label, 지금 탭 켜짐) · 찾기 돋보기(⌘K)
// · (빈 칸) · 계정 칸(지금 Claude 계정 표지 둘레 7일 사용률 고리 + 그 아래 「71% 7일」·「46% 5시간」 작은 글, 누르면 #/workshop/usage) · 연결 점 · 설정 톱니(새 버전·Google 다시 연결이면 점).
// 화면 규칙(모모 NOTES 23행): 아이콘 줄에는 상자를 더하지 않는다(테두리 상자·구분선·막대·이름 없이) — frame.test 가 지킨다. 숫자 배지는 아이콘 줄·폰 아래 탭에서만 센다.
// 배지: 오늘 = 내 차례 수(없으면 새 소식·승인 수), 작업실 = 답 기다림 수(없으면 오류 점 → 일하는 중 점), 들은 것 = 안경 끊김 점. 계산은 badges.ts spaceBadges.
// 폰은 이 줄 없이 화면마다 머리(App) + 아래 탭(tabbar.tsx).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AccountMenu } from "./account-menu.tsx";
import { RingMark } from "./ring-mark.tsx";
export { RingMark } from "./ring-mark.tsx";
import { ACCOUNT_EVENT, otherTitle } from "./accounts.ts";
import "./accounts.css";
import { api, type UsageStatus } from "./api.ts";
import type { SpaceBadges } from "./badges.ts";
import { ConnDot } from "./conn-dot.tsx";
import { SETTINGS_HASH, TABS, TODAY_HASH, WORKSHOP_USAGE_HASH, type Tab, type TabId } from "./nav.ts";
import { Icon, type IconName } from "./ui/icon.tsx";
import { creditsChip, usageRing, type RingModel } from "./usage.ts";

/** 탭 아이콘(아이콘 한 벌 — ui/icon.tsx). 폰 아래 탭도 같이 쓴다 */
export const TAB_ICON: Record<TabId, IconName> = { today: "home", plan: "calendar", records: "grid", workshop: "briefcase", heard: "glasses" };

/** OTTO 표지: 고리 둘(OTTO 의 두 O) — 바탕(색 테마의 주 색)은 .rail__logo 가 칠하고 고리는 그 위 글자색 */
export function OttoMark({ size = 22 }: { size?: number }) {
  return (
    <svg className="rail__mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2.4">
        <circle cx="8" cy="12" r="5" />
        <circle cx="16" cy="12" r="5" />
      </g>
    </svg>
  );
}

/** 탭 아이콘 위 표시(숫자 하나 또는 점 하나)와 이름 뒤에 붙일 글(title·aria-label) */
export function tabMark(tab: TabId, badges: SpaceBadges): { mark: ReactNode; note: string } {
  const count = (n: number, label: string, warn: boolean) => (
    <span className={`rail__count${warn ? " rail__count--warn" : ""}`} role="img" aria-label={label}>
      {n}
    </span>
  );
  const dot = (kind: "bad" | "busy" | "off", label: string) => <span className={`rail__dot rail__dot--${kind}`} role="img" aria-label={label} />;
  if (tab === "today" && badges.home) return { mark: count(badges.home.n, badges.home.label, badges.home.warn), note: badges.home.label };
  if (tab === "workshop") {
    if (badges.ccWaiting > 0) return { mark: count(badges.ccWaiting, `답 기다림 ${badges.ccWaiting}`, true), note: [`답 기다림 ${badges.ccWaiting}`, badges.ccWorking > 0 ? `${badges.ccWorking} 일하는 중` : ""].filter(Boolean).join(", ") };
    if (badges.ccError) return { mark: dot("bad", "오류 난 세션 있음"), note: "오류 난 세션 있음" };
    if (badges.ccWorking > 0) return { mark: dot("busy", `${badges.ccWorking} 일하는 중`), note: `${badges.ccWorking} 일하는 중` };
  }
  if (tab === "heard" && badges.g2Off) return { mark: dot("off", "안경 연결 끊김"), note: "안경 연결 끊김" };
  if (tab === "records" && badges.nanalog > 0) return { mark: count(badges.nanalog, `기록할 줄 ${badges.nanalog}개`, false), note: `기록할 줄 ${badges.nanalog}개` };
  return { mark: null, note: "" };
}

/**
 * 사용량 글(순수): 고리 아래 「71% 7일」·「46% 5시간」 한 줄씩 아주 작게 — 숫자는 단계 색. 모르면 「?」. 누르면 #/workshop/usage.
 * 2026-11-13 「바로바로 파악이 안 돼」 — 숫자는 마우스를 올리지 않아도 보인다.
 * 2026-11-14 「주변 분위기 봐라 심플하게」 → 시안 셋 중 「고리」: 상자·구분선·막대·이름 없이 다른 단추와 같은 폭으로.
 * 7일(고리가 가리키는 값)을 먼저 놓는다.
 * 2026-11-17 「사용량 언제 초기화되는지 이쁘게 잘 표시해줘」: 숫자 아래에 초기화 시각을 늘 보이고,
 * 마우스를 올리거나 키보드로 오면 오른쪽에 초기화 카드(칸마다 막대·초기화 시각, 기준 시각) — 브라우저 title 풍선 대신.
 * 11-18 「초기화까지 남은 시간 말고 초기화되는 시각」 — 남은 시간(↻ 2시간 13분)을 시각(↻ 12:01 · 목 13:48)으로 바꿈.
 */
export function UsageRingView({ windows, stage, title, time = "" }: { windows: RingModel["windows"]; stage: string; title: string; time?: string }) {
  const rows = [...windows].sort((a, b) => Number(b.label === "7일") - Number(a.label === "7일"));
  // 카드는 짧은 것(5시간)부터 — 먼저 풀리는 순서
  const card = [...windows].sort((a, b) => Number(a.label === "7일") - Number(b.label === "7일"));
  return (
    <a className={`rail__use rail__use--${stage}`} href={WORKSHOP_USAGE_HASH} aria-label={title}>
      {rows.map((w) => (
        <span key={w.label} className={`rail__use-item rail__use-item--${w.stage}`}>
          <span className={`rail__use-row rail__use-row--${w.stage}`}>
            <b className="rail__use-num">{w.text}</b>
            <span className="rail__use-label">{w.label}</span>
          </span>
          {w.short && (
            <span className="rail__use-reset" aria-hidden="true">
              <Icon name="refresh" size={9} />
              {w.short}
            </span>
          )}
        </span>
      ))}
      <span className="ruc" aria-hidden="true">
        <span className="ruc__title">구독 사용량 초기화</span>
        {card.map((w) => (
          <span key={w.label} className={`ruc__row ruc__row--${w.stage}`}>
            <span className="ruc__head">
              <span className="ruc__label">{w.label}</span>
              <b className="ruc__pct">{w.text}</b>
            </span>
            <svg className="ruc__bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <rect className="ruc__track" x="0" y="0" width="100" height="4" rx="2" />
              {w.percent !== null && <rect className="ruc__fill" x="0" y="0" width={Math.max(2, w.percent)} height="4" rx="2" />}
            </svg>
            {w.resetAt ? (
              <span className="ruc__when">
                <span className="ruc__at">{w.resetAt}</span>
                <span className="ruc__left">초기화</span>
              </span>
            ) : (
              <span className="ruc__when ruc__when--none">초기화 시각 모름</span>
            )}
          </span>
        ))}
        {time && <span className="ruc__time">{time}</span>}
      </span>
    </a>
  );
}

/**
 * 계정 칸: 지금 Claude 계정 표지(둘 이상일 때 — 누르면 계정 바꾸기) 둘레에 7일 사용률 고리, 그 아래 사용량 글.
 * 사용량은 Claude Code 5시간·7일(GET /api/usage). 1분마다(앞에 보일 때)·앱이 다시 앞으로 나올 때·사용량 소식(signal)·계정 바꿈마다 다시 읽는다.
 * 글은 usage.ts usageRing, 크레딧·다른 계정은 title 뒤에 붙인다. 계정이 하나면 고리만(누르면 사용량).
 */
/** 구독 사용량 읽기(아이콘 줄 계정 칸 · 폰 「더보기」 시트가 같이 쓴다) */
export function useUsageStatus(signal: number): { status: UsageStatus | null; failed: boolean } {
  const [status, setStatus] = useState<UsageStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      api
        .usage()
        .then((s) => {
          setStatus(s);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => void load(), [signal, load]);
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && void load();
    const t = setInterval(onVisible, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(ACCOUNT_EVENT, onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(ACCOUNT_EVENT, onVisible);
    };
  }, [load]);
  return { status, failed };
}

export function RailAccount({ now, signal, onError }: { now: number; signal: number; onError: (e: unknown) => void }) {
  const { status, failed } = useUsageStatus(signal);
  const m = usageRing(status, { now, failed });
  const cr = failed ? null : creditsChip(status);
  const others = !failed && status?.accounts && status.accounts.length > 1 ? status.accounts.filter((a) => !a.current).map(otherTitle) : [];
  const title = [m.title, cr ? `${cr.text} ${cr.limit}` : "", ...others].filter(Boolean).join(" — ");
  return (
    <div className="rail__acct" role="group" aria-label="Claude 계정과 구독 사용량">
      <AccountMenu
        compact
        onError={onError}
        ring={{ percent: m.percent, stage: m.stage }}
        single={
          <a className="rail__btn rail__ringbtn" href={WORKSHOP_USAGE_HASH} title={title} aria-label={title}>
            <RingMark percent={m.percent} stage={m.stage} />
          </a>
        }
      />
      <UsageRingView windows={m.windows} stage={m.stage} title={title} time={m.time} />
    </div>
  );
}

export function Rail({
  current,
  hashOf,
  onTab,
  badges,
  keyLabel,
  now,
  usageKey,
  onSearch,
  onError,
}: {
  current: Tab;
  /** 탭 링크가 갈 주소(nav.ts tabLinkHash — 다른 탭이면 거기서 마지막으로 보던 자리, 지금 탭이면 첫 화면·작업실은 목록). 없으면 탭 주소 */
  hashOf?: ((t: TabId) => string) | undefined;
  /** 탭 링크를 눌렀다 */
  onTab?: (() => void) | undefined;
  badges: SpaceBadges;
  /** ⌘K 또는 Ctrl+K(찾기 단추 title) */
  keyLabel: string;
  now: number;
  /** 사용량을 다시 읽게 하는 신호(사용량 소식) */
  usageKey: number;
  onSearch: () => void;
  onError: (e: unknown) => void;
}) {
  return (
    <nav className="rail" aria-label="탭">
      <a className="rail__logo" href={TODAY_HASH} aria-label="OTTO — 오늘" title="OTTO">
        <OttoMark />
      </a>
      {TABS.map((t) => {
        const on = current === t.tab;
        const { mark, note } = tabMark(t.tab, badges);
        return (
          <a key={t.tab} className={`rail__btn rail__space${on ? " rail__btn--on" : ""}`} href={hashOf ? hashOf(t.tab) : t.hash} onClick={onTab} title={note ? `${t.label} — ${note}` : t.label} aria-label={t.label} aria-current={on ? "page" : undefined}>
            <Icon name={TAB_ICON[t.tab]} size={20} />
            {mark}
          </a>
        );
      })}
      <button type="button" className="rail__btn rail__search" onClick={onSearch} title={`찾기 (${keyLabel})`} aria-label={`찾아 가기 (${keyLabel})`} aria-haspopup="dialog">
        <Icon name="search" size={19} />
      </button>
      <span className="rail__gap" />
      {/* 지금 계정 + 그 계정의 구독 사용량을 한 칸으로 — 맨 아래 연결 점 바로 위 */}
      <RailAccount now={now} signal={usageKey} onError={onError} />
      <ConnDot />
      <a className={`rail__btn rail__gear${current === "settings" ? " rail__btn--on" : ""}`} href={SETTINGS_HASH} aria-label="설정" title="설정" aria-current={current === "settings" ? "page" : undefined}>
        <Icon name="gear" size={20} />
        {badges.settingsDot && <span className="rail__dot rail__dot--set" role="img" aria-label="확인할 것 있음" />}
      </a>
    </nav>
  );
}

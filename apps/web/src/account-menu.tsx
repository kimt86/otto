// 계정 전환(2026-11-01, research/2026-11-01-계정-전환/기준.md C1·C5 — 시안 계정 메뉴·설정 계정):
// - 넓은 화면 머리줄 오른쪽 계정 단추(표지 A/B + 이름). 누르면 두 계정과 각 5시간·7일·크레딧 요약, 다른 계정을 고르면 「바꿀까요?」 한 번 뒤 전환.
// - 설정 › 계정(폰은 여기서 바꾼다): 같은 목록 + 계정마다 세션 로그인(claude-swap)·OTTO 열쇠(키체인 항목 유무만 — 값은 안 읽음)와 없는 것의 명령, 「지금 로그인을 등록」,
//   「다시 확인」, 7일이 다 차면 바꿀지 묻기 켜고 끄기.
// 바꾸면 core 가 claude-swap 으로 세션 로그인을 바꾸고 ~/.otto-relay/account 를 고친다(core accounts.ts, research/2026-11-03-계정-설정폴더/기준-swap.md).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RingMark } from "./ring-mark.tsx";
import "./accounts.css";
import { ACCOUNT_EVENT, accountMark, accountUsageLine, announceAccount, shortName, SWITCH_NOTE, weeklyFull } from "./accounts.ts";
import { api, AuthError, type AccountsState } from "./api.ts";
import { Button } from "./ui/button.tsx";
import { Badge } from "./design/legacy/legacy-ui.tsx";
import { SectionTitle } from "./design/legacy/legacy-ui.tsx";
import { Icon } from "./ui/icon.tsx";
import { Skeleton } from "./ui/notice.tsx";
import { toast } from "./ui/toast.tsx";

type Account = AccountsState["accounts"][number];

export function AccountMark({ i, small }: { i: number; small?: boolean }) {
  return (
    <span className={`acct-mark acct-mark--${i % 2}${small ? " acct-mark--sm" : ""}`} aria-hidden="true">
      {accountMark(i)}
    </span>
  );
}

/** 계정 목록 읽기·바꾸기 — 다른 곳에서 바꾸면(ACCOUNT_EVENT) 다시 읽는다 */
export function useAccounts(onError: (e: unknown) => void) {
  const [state, setState] = useState<AccountsState | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      api
        .accounts()
        .then((s) => {
          setState(s);
          setFailed(false);
        })
        .catch((e: unknown) => {
          if (e instanceof AuthError) onError(e);
          setFailed(true);
        }),
    [onError],
  );
  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener(ACCOUNT_EVENT, on);
    // 터미널에서 바꾼 것·카드로 바꾼 것·문제 알림도 머리줄에 따라오게(보이는 동안 1분마다)
    const onTick = () => document.visibilityState === "visible" && void load();
    const t = setInterval(onTick, 60_000);
    document.addEventListener("visibilitychange", onTick);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, on);
      clearInterval(t);
      document.removeEventListener("visibilitychange", onTick);
    };
  }, [load]);
  const switchTo = async (a: Account, i: number) => {
    try {
      setState(await api.switchAccount(a.id));
      announceAccount();
      toast(`${accountMark(i)} 계정(${shortName(a.email)})으로 바꿨습니다`, { tone: "success", body: "떠 있는 세션도 보통 다음 질문부터 따라옵니다" });
      return true;
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("계정을 바꾸지 못했습니다", { tone: "error", body: e instanceof Error ? e.message : String(e) });
      return false;
    }
  };
  return { state, setState, failed, load, switchTo };
}

/** 계정 목록(메뉴·설정 같이): 지금 계정은 「지금」, 다른 계정을 누르면 그 줄 안에서 「바꿀까요?」 */
export function AccountRows({ state, switchTo, compact }: { state: AccountsState; switchTo: (a: Account, i: number) => Promise<boolean>; compact?: boolean }) {
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <ul className={`acct-rows${compact ? " acct-rows--compact" : ""}`}>
      {state.accounts.map((a, i) => {
        const asking = ask === a.id;
        const line = a.problem ? `${a.problem} — 설정 › 계정, ${accountUsageLine(a)}` : !a.current && !a.swapReady ? `세션 로그인 없음 — 설정 › 계정에서 준비, ${accountUsageLine(a)}` : accountUsageLine(a);
        return (
          <li key={a.id} className={`acct-row${a.current ? " acct-row--on" : ""}`}>
            <button
              type="button"
              className="acct-row__main"
              disabled={a.current || busy || !a.swapReady}
              aria-expanded={a.current ? undefined : asking}
              onClick={() => setAsk(asking ? null : a.id)}
              aria-label={`${accountMark(i)} 계정 ${a.email}${a.current ? " — 지금 계정" : " — 이 계정으로 바꾸기"}, ${line}`}
            >
              <AccountMark i={i} />
              <span className="acct-row__text">
                <span className="acct-row__name">
                  {a.email}
                  {a.current && <Badge tone="accent">지금</Badge>}
                </span>
                <span className={`acct-row__usage${weeklyFull(a) ? " acct-row__usage--full" : ""}`}>{line}</span>
              </span>
            </button>
            {asking && (
              <div className="acct-row__ask" role="group" aria-label={`${accountMark(i)} 로 바꾸기 확인`}>
                <span>
                  <b>{accountMark(i)} 계정으로 바꿀까요?</b>
                  {!compact && ` ${SWITCH_NOTE}.`}
                </span>
                <span className="acct-row__ask-btns">
                  <Button
                    size="sm"
                    variant="primary"
                    busy={busy}
                    onClick={async () => {
                      setBusy(true);
                      const ok = await switchTo(a, i);
                      setBusy(false);
                      if (ok) setAsk(null);
                    }}
                  >
                    {accountMark(i)} 로 바꾸기
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => setAsk(null)}>
                    그대로
                  </Button>
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 넓은 화면 계정 단추 + 펼침. compact(2026-11-12 리디자인 A — 왼쪽 아이콘 줄 rail.tsx): 표지 글자만, 둘레에 7일 사용률 고리(11-14 「고리」 — 확인 필요는 점),
 * 펼침은 단추 오른쪽 아래로 열린다(accounts.css .fhead__acct--rail).
 */
export function AccountMenu({
  onError,
  compact = false,
  ring,
  single,
}: {
  onError: (e: unknown) => void;
  compact?: boolean;
  /** 아이콘 줄: 표지 둘레 고리(7일 사용률 · 단계) */
  ring?: { percent: number | null; stage: string } | undefined;
  /** 계정이 하나뿐일 때 단추 대신 그릴 것(아이콘 줄 — 고리만). 없으면 아무것도 안 그린다 */
  single?: ReactNode;
}) {
  const { state, load, switchTo } = useAccounts(onError);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    void load();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, load]);
  // 계정이 하나뿐이거나 옛 core(목록 없음)면 단추를 그리지 않는다
  if (!state || state.accounts.length < 2) return single ?? null;
  const i = Math.max(0, state.accounts.findIndex((a) => a.current));
  const cur = state.accounts[i]!;
  const warn = !!state.swapError || !!state.trouble || !!state.switchFailed || !!cur.problem;
  return (
    <div className={`fhead__acct${compact ? " fhead__acct--rail" : ""}`} ref={box}>
      <button
        type="button"
        className={`fhead__acct-btn${open ? " fhead__acct-btn--on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Claude 계정: ${accountMark(i)} ${cur.email} — 바꾸기`}
        title={`Claude 계정 ${cur.email}`}
        onClick={() => setOpen((o) => !o)}
      >
        {compact ? (
          <>
            {/* 아이콘 줄: 표지 둘레에 7일 사용률 고리(이름·상자 없이 — 11-14) */}
            {ring ? (
              <RingMark percent={ring.percent} stage={ring.stage}>
                <AccountMark i={i} small />
              </RingMark>
            ) : (
              <AccountMark i={i} small />
            )}
            {warn && <span className="fhead__acct-warn" role="img" aria-label="확인 필요" />}
          </>
        ) : (
          <>
            <AccountMark i={i} small />
            <span className="fhead__acct-name">{shortName(cur.email)}</span>
            {warn && <Badge tone="amber">확인 필요</Badge>}
            <Icon name="chevronDown" size={14} />
          </>
        )}
      </button>
      {open && (
        <div className="acct-pop" role="dialog" aria-label="Claude 계정">
          <p className="acct-pop__title">Claude 계정</p>
          <AccountNotice state={state} />
          <AccountRows state={state} switchTo={switchTo} compact />
          <p className="acct-pop__note">{SWITCH_NOTE}.</p>
          <a className="acct-pop__link" href="#/settings/account" onClick={() => setOpen(false)}>
            설정 › 계정
            <Icon name="chevronRight" size={14} />
          </a>
        </div>
      )}
    </div>
  );
}

/** 계정마다 사용자가 할 일(세션 로그인·OTTO 열쇠) — 명령만 보여 준다(값은 사용자가 넣음) */
export function AccountSetup({ a, swapBroken }: { a: Account; swapBroken?: boolean }) {
  const steps: { title: string; cmds: string[] }[] = [];
  // 도구 자체를 못 부르면 할 일은 설치 하나다(위 알림) — 로그인을 다시 하라고 하지 않는다
  if (!a.swapReady && !swapBroken)
    steps.push({
      title: `세션 로그인${a.problem ? ` — ${a.problem}` : ""}: 아무 세션에서 이 계정으로 로그인(첫 줄)한 뒤, 위 「지금 로그인을 등록」을 누르기(터미널이면 둘째 줄)`,
      cmds: ["/login", "cswap add"],
    });
  if (!a.hasKey)
    steps.push({
      title: "OTTO 열쇠 — 이 계정으로 열쇠를 만들고(첫 줄), 나온 열쇠를 키체인에 넣기(둘째 줄 — 물으면 붙여 넣기)",
      cmds: ["claude setup-token", `security add-generic-password -U -a "$USER" -s ${a.keychain} -w`],
    });
  return (
    <>
      <div className="acct-set__checks">
        <span>
          <Icon name={a.swapReady ? "check" : "x"} size={14} className={a.swapReady ? "acct-ok" : "acct-no"} /> 세션 로그인
        </span>
        <span>
          <Icon name={a.hasKey ? "check" : "x"} size={14} className={a.hasKey ? "acct-ok" : "acct-no"} /> OTTO 열쇠
        </span>
      </div>
      {steps.map((s, n) => (
        <div key={s.title} className="acct-set__step">
          <span>
            <b>{n + 1}</b> {s.title}
          </span>
          {s.cmds.map((c) => (
            <code key={c}>{c}</code>
          ))}
        </div>
      ))}
    </>
  );
}

/** claude-swap 을 못 부를 때·세션이 로그인 오류로 멈췄을 때 알림 */
export function AccountNotice({ state }: { state: AccountsState }) {
  return (
    <>
      {state.swapError && (
        <div className="acct-set__step" role="alert">
          <span>
            <b>!</b> 계정 전환 도구를 못 부릅니다: {state.swapError}. 세션은 마지막 로그인으로 계속 돕니다. 설치·복구 명령:
          </span>
          <code>uv tool install --force --python 3.13 claude-swap==0.29.0</code>
        </div>
      )}
      {state.switchFailed && (
        <div className="acct-set__step" role="alert">
          <span>
            <b>!</b> 계정을 바꾸지 못했습니다: {state.switchFailed.message}. 지금 계정은 그대로입니다.
          </span>
        </div>
      )}
      {state.trouble && (
        <div className="acct-set__step" role="alert">
          <span>
            <b>!</b> 세션이 로그인 문제로 멈췄습니다: {state.trouble.reason}. 다른 계정으로 바꾸거나, 이 계정으로 <code>/login</code> 한 뒤 「지금 로그인을 등록」을 누르세요.
          </span>
        </div>
      )}
    </>
  );
}

/** 설정 › 계정 */
export function AccountsPanel({ onError }: { onError: (e: unknown) => void }) {
  const { state, setState, failed, load, switchTo } = useAccounts(onError);
  const [checking, setChecking] = useState(false);
  const [registering, setRegistering] = useState(false);
  const recheck = async () => {
    setChecking(true);
    try {
      setState(await api.recheckAccounts());
      announceAccount();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("다시 확인하지 못했습니다", { tone: "error", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setChecking(false);
    }
  };
  const register = async () => {
    setRegistering(true);
    try {
      setState(await api.registerAccount());
      announceAccount();
      toast("지금 로그인을 등록했습니다", { tone: "success" });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("등록하지 못했습니다", { tone: "error", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setRegistering(false);
    }
  };
  const setAsk = async (on: boolean) => {
    try {
      setState(await api.setAccountAsk(on));
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("바꾸지 못했습니다", { tone: "error" });
    }
  };
  return (
    <section className="mo-sec acct-set" aria-labelledby="set-account">
      <SectionTitle
        icon="user"
        id="set-account"
        actions={
          <>
            <Button size="sm" busy={registering} onClick={() => void register()}>
              지금 로그인을 등록
            </Button>
            <Button size="sm" icon="refresh" busy={checking} onClick={() => void recheck()}>
              다시 확인
            </Button>
          </>
        }
      >
        Claude 계정
      </SectionTitle>
      <p className="mo-dim acct-set__lead">
        모든 Claude Code 세션과 OTTO 는 「지금 계정」의 사용량을 씁니다. {SWITCH_NOTE}. 세션 로그인은 claude-swap 이 맡고, OTTO 열쇠 값은 직접 넣으며 OTTO 는 보지 않습니다.
      </p>
      {!state ? (
        failed ? (
          <p className="mo-dim">
            계정 목록을 못 읽었습니다.{" "}
            <Button size="sm" onClick={() => void load()}>
              다시 시도
            </Button>
          </p>
        ) : (
          <Skeleton height={160} label="계정 불러오는 중" />
        )
      ) : (
        <>
          <AccountNotice state={state} />
          <AccountRows state={state} switchTo={switchTo} />
          {state.accounts.map((a, i) => (
            <div key={a.id} className="ui-card acct-set__card" aria-label={`${accountMark(i)} 계정 준비`}>
              <span className="acct-set__head">
                <AccountMark i={i} small />
                <b>{a.email}</b>
                {a.hasKey && a.swapReady ? <Badge tone="green">준비됨</Badge> : <Badge tone="amber">준비 {Number(!a.hasKey) + Number(!a.swapReady)}단계 남음</Badge>}
              </span>
              <AccountSetup a={a} swapBroken={!!state.swapError} />
            </div>
          ))}
          <label className="acct-set__toggle">
            <input type="checkbox" checked={state.askOnFull} onChange={(e) => void setAsk(e.target.checked)} />
            지금 계정의 7일이 다 차면 다른 계정으로 바꿀지 묻기(자동으로 바꾸지는 않음)
          </label>
        </>
      )}
    </section>
  );
}

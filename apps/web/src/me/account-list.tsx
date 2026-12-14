// Claude 계정 — 「나와 OTTO」 계정·사용량 묶음과 상태 점 시트가 같이 쓴다(docs/design.md §5.7).
// 계정 하나 = 줄 하나: 명조 표지 글자(A·B…) + 이메일 + caption 사용량. 지금 계정 끝에 label 「지금」.
// 다른 계정을 누르면 그 줄 안에서 「B 로 바꿀까요? — 바꾸기 · 그대로」. 바꾸면 core 가 claude-swap 으로 세션 로그인을 바꾼다.
// 준비(세션 로그인·OTTO 열쇠)가 빠진 계정은 줄을 펼쳐 할 명령만 보인다(값은 사용자가 넣는다).
import { useCallback, useEffect, useState } from "react";
import { ACCOUNT_EVENT, accountMark, accountUsageLine, announceAccount, shortName, switchNote, weeklyFull } from "../accounts.ts";
import { t, useT } from "../i18n.ts";
import { api, AuthError, type AccountsState } from "../api.ts";
import { WordLink, WordLinks } from "../design/words.tsx";
import { toast } from "../ui/toast.tsx";

type Account = AccountsState["accounts"][number];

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
    const onTick = () => document.visibilityState === "visible" && void load();
    const timer = setInterval(onTick, 60_000);
    document.addEventListener("visibilitychange", onTick);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, on);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onTick);
    };
  }, [load]);
  const switchTo = async (a: Account, i: number) => {
    try {
      setState(await api.switchAccount(a.id));
      announceAccount();
      toast(t("me.switchedTo", { mark: accountMark(i) }), { tone: "success", body: t("me.switchedBody", { name: shortName(a.email) }) });
      return true;
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(t("me.switchFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
      return false;
    }
  };
  return { state, setState, failed, load, switchTo };
}

/** 계정 줄들. compact 면 준비 명령 없이(상태 점 시트) */
export function AccountList({ state, switchTo, compact = false }: { state: AccountsState; switchTo: (a: Account, i: number) => Promise<boolean>; compact?: boolean }) {
  const t = useT();
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <ul className="me-accts">
      {state.accounts.map((a, i) => {
        const asking = ask === a.id;
        const ready = a.swapReady || a.current;
        const usage = a.problem ? `${a.problem} · ${accountUsageLine(a)}` : !ready ? t("me.noSessionLogin", { usage: accountUsageLine(a) }) : accountUsageLine(a);
        const mark = accountMark(i);
        return (
          <li key={a.id} className={`me-acct${a.current ? " me-acct--now" : ""}`}>
            <button
              type="button"
              className="me-acct__line"
              disabled={a.current || busy || !a.swapReady}
              aria-expanded={a.current ? undefined : asking}
              onClick={() => setAsk(asking ? null : a.id)}
              aria-label={t(a.current ? "me.accountNowLabel" : "me.accountSwitchLabel", { mark, email: a.email, usage })}
            >
              <span className="me-acct__mark" aria-hidden="true">
                {mark}
              </span>
              <span className="me-acct__text">
                <span className="me-acct__name t-body">{a.email}</span>
                <span className={`me-acct__usage t-caption${weeklyFull(a) ? " t-seal" : ""}`}>{usage}</span>
              </span>
              {a.current && <span className="t-label me-acct__now">{t("me.now")}</span>}
            </button>
            {asking && (
              <p className="me-ask t-ui" role="group" aria-label={t("me.confirmSwitchLabel", { mark })}>
                <span>{t("me.confirmSwitch", { mark })}</span>
                <WordLink
                  label={t("me.switch")}
                  seal
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const ok = await switchTo(a, i);
                    setBusy(false);
                    if (ok) setAsk(null);
                  }}
                />
                <WordLink label={t("me.keep")} onClick={() => setAsk(null)} />
              </p>
            )}
            {!compact && !(a.hasKey && a.swapReady) && <AccountPrep a={a} swapBroken={!!state.swapError} />}
          </li>
        );
      })}
    </ul>
  );
}

/** 계정마다 사용자가 할 일(세션 로그인·OTTO 열쇠) — 명령만(값은 사용자가 넣음) */
export function AccountPrep({ a, swapBroken }: { a: Account; swapBroken?: boolean }) {
  const t = useT();
  const steps: { title: string; cmds: string[] }[] = [];
  if (!a.swapReady && !swapBroken)
    steps.push({ title: t("me.prepLogin", { problem: a.problem ? ` — ${a.problem}` : "" }), cmds: ["/login", "cswap add"] });
  if (!a.hasKey)
    steps.push({ title: t("me.prepKey"), cmds: ["claude setup-token", `security add-generic-password -U -a "$USER" -s ${a.keychain} -w`] });
  if (!steps.length) return null;
  return (
    <ol className="me-prep">
      {steps.map((s) => (
        <li key={s.title} className="me-prep__step">
          <p className="t-caption">{s.title}</p>
          {s.cmds.map((c) => (
            <code key={c} className="me-code">
              {c}
            </code>
          ))}
        </li>
      ))}
    </ol>
  );
}

/** 도구 실패·전환 실패·세션 로그인 문제 — 인주 caption 한 줄씩(붉은 상자 없음) */
export function AccountNotice({ state }: { state: AccountsState }) {
  const t = useT();
  if (!state.swapError && !state.switchFailed && !state.trouble) return null;
  return (
    <div className="me-notes" role="alert">
      {state.swapError && (
        <p className="t-caption">
          <span className="t-seal">{t("me.needsCheck")}</span> {t("me.swapError", { error: state.swapError })}{" "}
          <code className="me-code">uv tool install --force --python 3.13 claude-swap==0.29.0</code>
        </p>
      )}
      {state.switchFailed && (
        <p className="t-caption">
          <span className="t-seal">{t("me.needsCheck")}</span> {t("me.switchFailedNote", { error: state.switchFailed.message })}
        </p>
      )}
      {state.trouble && (
        <p className="t-caption">
          <span className="t-seal">{t("me.needsCheck")}</span> {t("me.troubleNote", { reason: state.trouble.reason })}
        </p>
      )}
    </div>
  );
}

/** 계정 줄 펼침 전부(나와 OTTO) */
export function AccountsPanel({ onError }: { onError: (e: unknown) => void }) {
  const t = useT();
  const { state, setState, failed, load, switchTo } = useAccounts(onError);
  const [busy, setBusy] = useState<"check" | "register" | null>(null);
  const run = async (kind: "check" | "register") => {
    setBusy(kind);
    try {
      setState(kind === "check" ? await api.recheckAccounts() : await api.registerAccount());
      announceAccount();
      if (kind === "register") toast(t("me.registered"), { tone: "success" });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(kind === "check" ? t("me.recheckFailed") : t("me.registerFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };
  if (!state)
    return failed ? (
      <p className="t-caption">
        {t("me.accountsUnread")} · <WordLink label={t("me.retry")} onClick={() => void load()} />
      </p>
    ) : null;
  return (
    <div className="me-accounts">
      <AccountNotice state={state} />
      <AccountList state={state} switchTo={switchTo} />
      <p className="t-caption me-accounts__note">{switchNote()}.</p>
      <WordLinks
        items={[
          { label: busy === "register" ? t("me.registering") : t("me.register"), onClick: () => void run("register"), disabled: busy !== null },
          { label: busy === "check" ? t("me.checking") : t("me.recheck"), onClick: () => void run("check"), disabled: busy !== null },
        ]}
      />
      <button
        type="button"
        role="switch"
        aria-checked={state.askOnFull}
        className="me-switch t-ui"
        onClick={() =>
          void api.setAccountAsk(!state.askOnFull).then(setState, (e: unknown) => {
            if (e instanceof AuthError) onError(e);
            else toast(t("me.changeFailed"), { tone: "error" });
          })
        }
      >
        <span className="me-switch__text">{t("me.askOnFull")}</span>
        <span className="me-switch__word">{state.askOnFull ? t("me.ask") : t("me.dontAsk")}</span>
      </button>
    </div>
  );
}

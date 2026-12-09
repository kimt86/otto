// Claude 계정 — 「나와 OTTO」 계정·사용량 묶음과 상태 점 시트가 같이 쓴다(docs/design.md §5.7).
// 계정 하나 = 줄 하나: 명조 표지 글자(A·B…) + 이메일 + caption 사용량. 지금 계정 끝에 label 「지금」.
// 다른 계정을 누르면 그 줄 안에서 「B 로 바꿀까요? — 바꾸기 · 그대로」. 바꾸면 core 가 claude-swap 으로 세션 로그인을 바꾼다.
// 준비(세션 로그인·OTTO 열쇠)가 빠진 계정은 줄을 펼쳐 할 명령만 보인다(값은 사용자가 넣는다).
import { useCallback, useEffect, useState } from "react";
import { ACCOUNT_EVENT, accountMark, accountUsageLine, announceAccount, shortName, SWITCH_NOTE, weeklyFull } from "../accounts.ts";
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
      toast(`${accountMark(i)} 계정으로 바꿨어요`, { tone: "success", body: `${shortName(a.email)} — 떠 있는 세션도 보통 다음 질문부터 따라와요` });
      return true;
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("계정을 바꾸지 못했어요", { tone: "error", body: e instanceof Error ? e.message : String(e) });
      return false;
    }
  };
  return { state, setState, failed, load, switchTo };
}

/** 계정 줄들. compact 면 준비 명령 없이(상태 점 시트) */
export function AccountList({ state, switchTo, compact = false }: { state: AccountsState; switchTo: (a: Account, i: number) => Promise<boolean>; compact?: boolean }) {
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <ul className="me-accts">
      {state.accounts.map((a, i) => {
        const asking = ask === a.id;
        const ready = a.swapReady || a.current;
        const usage = a.problem ? `${a.problem} · ${accountUsageLine(a)}` : !ready ? `세션 로그인 없음 · ${accountUsageLine(a)}` : accountUsageLine(a);
        const mark = accountMark(i);
        return (
          <li key={a.id} className={`me-acct${a.current ? " me-acct--now" : ""}`}>
            <button
              type="button"
              className="me-acct__line"
              disabled={a.current || busy || !a.swapReady}
              aria-expanded={a.current ? undefined : asking}
              onClick={() => setAsk(asking ? null : a.id)}
              aria-label={`${mark} 계정 ${a.email}${a.current ? " — 지금 계정" : " — 이 계정으로 바꾸기"}, ${usage}`}
            >
              <span className="me-acct__mark" aria-hidden="true">
                {mark}
              </span>
              <span className="me-acct__text">
                <span className="me-acct__name t-body">{a.email}</span>
                <span className={`me-acct__usage t-caption${weeklyFull(a) ? " t-seal" : ""}`}>{usage}</span>
              </span>
              {a.current && <span className="t-label me-acct__now">지금</span>}
            </button>
            {asking && (
              <p className="me-ask t-ui" role="group" aria-label={`${mark} 로 바꾸기 확인`}>
                <span>{mark} 계정으로 바꿀까요?</span>
                <WordLink
                  label="바꾸기"
                  seal
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const ok = await switchTo(a, i);
                    setBusy(false);
                    if (ok) setAsk(null);
                  }}
                />
                <WordLink label="그대로" onClick={() => setAsk(null)} />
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
  const steps: { title: string; cmds: string[] }[] = [];
  if (!a.swapReady && !swapBroken)
    steps.push({ title: `세션 로그인${a.problem ? ` — ${a.problem}` : ""}: 아무 세션에서 이 계정으로 로그인한 뒤 「지금 로그인을 등록」`, cmds: ["/login", "cswap add"] });
  if (!a.hasKey)
    steps.push({ title: "OTTO 열쇠: 이 계정으로 열쇠를 만들고 키체인에 넣기(물으면 붙여 넣기)", cmds: ["claude setup-token", `security add-generic-password -U -a "$USER" -s ${a.keychain} -w`] });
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
  if (!state.swapError && !state.switchFailed && !state.trouble) return null;
  return (
    <div className="me-notes" role="alert">
      {state.swapError && (
        <p className="t-caption">
          <span className="t-seal">확인 필요</span> 계정 전환 도구를 못 불러요: {state.swapError}. 세션은 마지막 로그인으로 계속 돌아요. 고치는 명령{" "}
          <code className="me-code">uv tool install --force --python 3.13 claude-swap==0.29.0</code>
        </p>
      )}
      {state.switchFailed && (
        <p className="t-caption">
          <span className="t-seal">확인 필요</span> 계정을 바꾸지 못했어요: {state.switchFailed.message}. 지금 계정은 그대로예요.
        </p>
      )}
      {state.trouble && (
        <p className="t-caption">
          <span className="t-seal">확인 필요</span> 세션이 로그인 문제로 멈췄어요: {state.trouble.reason}. 다른 계정으로 바꾸거나, 이 계정으로 /login 한 뒤 「지금 로그인을 등록」.
        </p>
      )}
    </div>
  );
}

/** 계정 줄 펼침 전부(나와 OTTO) */
export function AccountsPanel({ onError }: { onError: (e: unknown) => void }) {
  const { state, setState, failed, load, switchTo } = useAccounts(onError);
  const [busy, setBusy] = useState<"check" | "register" | null>(null);
  const run = async (kind: "check" | "register") => {
    setBusy(kind);
    try {
      setState(kind === "check" ? await api.recheckAccounts() : await api.registerAccount());
      announceAccount();
      if (kind === "register") toast("지금 로그인을 등록했어요", { tone: "success" });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(kind === "check" ? "다시 확인하지 못했어요" : "등록하지 못했어요", { tone: "error", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };
  if (!state)
    return failed ? (
      <p className="t-caption">
        계정 목록을 아직 못 읽었어요 · <WordLink label="다시" onClick={() => void load()} />
      </p>
    ) : null;
  return (
    <div className="me-accounts">
      <AccountNotice state={state} />
      <AccountList state={state} switchTo={switchTo} />
      <p className="t-caption me-accounts__note">{SWITCH_NOTE}.</p>
      <WordLinks
        items={[
          { label: busy === "register" ? "등록하는 중…" : "지금 로그인을 등록", onClick: () => void run("register"), disabled: busy !== null },
          { label: busy === "check" ? "확인하는 중…" : "다시 확인", onClick: () => void run("check"), disabled: busy !== null },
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
            else toast("바꾸지 못했어요", { tone: "error" });
          })
        }
      >
        <span className="me-switch__text">7일이 다 차면 다른 계정으로 바꿀지 묻기</span>
        <span className="me-switch__word">{state.askOnFull ? "묻기" : "안 묻기"}</span>
      </button>
    </div>
  );
}

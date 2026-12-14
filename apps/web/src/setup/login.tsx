// 자체 로그인 화면(O-51 ②-1) — 문 한 장 꼴(docs/design.md §5.7): 워드마크 + display 한 문장 + 행동 하나.
// 행동 = 비밀번호 칸 + 「들어가기」. 둘째 = 낱말 「패스키로」. 틀리면 caption 한 줄(붉은 상자 없음). 너무 많이 틀리면 기다릴 시간.
// 비밀번호 잊음은 메일이 아니라 서버 명령(pnpm otto:reset-password) — 그 한 줄만 알린다.
import { useState } from "react";
import { Wordmark } from "../design/otto-dot.tsx";
import { Field } from "../design/field.tsx";
import { Button, WordLink } from "../design/words.tsx";
import { useT } from "../i18n.ts";
import { loginWithPasskey, passkeySupported } from "./passkey.ts";
import { setupApi, waitWord, type AuthState } from "./setup-api.ts";
import "../ui/quiet.css";
import "./setup.css";

export function LoginScreen({ state, onIn }: { state: AuthState; onIn: () => void }) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<string | null>(null);
  const go = async () => {
    if (!pw || busy) return;
    setBusy(true);
    setSay(null);
    const r = await setupApi.login(pw);
    setBusy(false);
    if (r.ok) {
      setPw("");
      onIn();
      return;
    }
    setSay(r.status === 429 && r.retryAfterMs ? t("setup.tooMany", { wait: waitWord(r.retryAfterMs) }) : r.message);
  };
  const passkey = async () => {
    setBusy(true);
    setSay(null);
    const r = await loginWithPasskey();
    setBusy(false);
    if (r.ok) onIn();
    else if (!r.cancelled) setSay(r.message);
  };
  const canPasskey = state.passkeyReady && passkeySupported();
  return (
    <div className="gate gate--cover setup-login" role="dialog" aria-modal="true" aria-label={t("setup.loginLabel")}>
      <form
        className="gate__inner"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <p className="gate__mark">
          <Wordmark />
        </p>
        <h1 className="t-display gate__sentence">{t("setup.loginTitle")}</h1>
        <div className="setup-login__field">
          <Field label={t("setup.password")} type="password" value={pw} onChange={setPw} onSubmit={() => void go()} autoFocus />
        </div>
        {say && (
          <p className="t-caption setup-say" role="alert">
            {say}
          </p>
        )}
        <div className="gate__acts">
          <Button type="submit" busy={busy} disabled={!pw}>
            {t("setup.loginGo")}
          </Button>
          {canPasskey && <WordLink label={t("setup.loginPasskey")} onClick={() => void passkey()} disabled={busy} />}
        </div>
        <p className="t-caption setup-login__forgot">
          {t("setup.loginForgotBefore")}
          <code className="setup-code">pnpm otto:reset-password</code>
          {t("setup.loginForgotAfter")}
        </p>
      </form>
    </div>
  );
}

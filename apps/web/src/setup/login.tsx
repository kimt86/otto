// 자체 로그인 화면(O-51 ②-1) — 문 한 장 꼴(docs/design.md §5.7): 워드마크 + display 한 문장 + 행동 하나.
// 행동 = 비밀번호 칸 + 「들어가기」. 둘째 = 낱말 「패스키로」. 틀리면 caption 한 줄(붉은 상자 없음). 너무 많이 틀리면 기다릴 시간.
// 비밀번호 잊음은 메일이 아니라 서버 명령(pnpm otto:reset-password) — 그 한 줄만 알린다.
import { useState } from "react";
import { Wordmark } from "../design/otto-dot.tsx";
import { Field } from "../design/field.tsx";
import { Button, WordLink } from "../design/words.tsx";
import { loginWithPasskey, passkeySupported } from "./passkey.ts";
import { setupApi, waitWord, type AuthState } from "./setup-api.ts";
import "../ui/quiet.css";
import "./setup.css";

export function LoginScreen({ state, onIn }: { state: AuthState; onIn: () => void }) {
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
    setSay(r.status === 429 && r.retryAfterMs ? `너무 많이 틀렸어요. ${waitWord(r.retryAfterMs)} 뒤에 다시 해 주세요.` : r.message);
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
    <div className="gate gate--cover setup-login" role="dialog" aria-modal="true" aria-label="OTTO 에 들어가기">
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
        <h1 className="t-display gate__sentence">들어가려면 비밀번호를 적어 주세요.</h1>
        <div className="setup-login__field">
          <Field label="비밀번호" type="password" value={pw} onChange={setPw} onSubmit={() => void go()} autoFocus />
        </div>
        {say && (
          <p className="t-caption setup-say" role="alert">
            {say}
          </p>
        )}
        <div className="gate__acts">
          <Button type="submit" busy={busy} disabled={!pw}>
            들어가기
          </Button>
          {canPasskey && <WordLink label="패스키로" onClick={() => void passkey()} disabled={busy} />}
        </div>
        <p className="t-caption setup-login__forgot">
          비밀번호를 잊었으면 OTTO 서버에서 <code className="setup-code">pnpm otto:reset-password</code> 를 실행해요.
        </p>
      </form>
    </div>
  );
}

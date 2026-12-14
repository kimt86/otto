// 「나와 OTTO › 나·처음 설정」 줄의 펼친 자리(O-51 ②-1): 이름·언어·시간대·로그인 길 + 처음 설정 다시 보기.
// 자체 로그인(builtin)이면 패스키 더하기·비밀번호 바꾸기·로그아웃도 여기. 있는 부품(Pairs·Field·WordLinks·RowSay)만 쓴다.
import { useState } from "react";
import { Field } from "../design/field.tsx";
import { WordLink, WordLinks } from "../design/words.tsx";
import { Pairs, RowSay } from "../me/setting-row.tsx";
import { t as tt, useT } from "../i18n.ts";
import { toast } from "../ui/toast.tsx";
import { setupApi, type SetupStatus } from "./setup-api.ts";

const MODE_KEY = { access: "setup.modeAccess", builtin: "setup.modeBuiltin", off: "setup.modeOff" } as const;
const LANG_KEY = { ko: "setup.langKo", en: "setup.langEn" } as const;

/** 줄 오른쪽 값: 「가짜민준 · Asia/Seoul」 */
export const setupRowValue = (s: SetupStatus | null): string => (s ? `${s.owner.name} · ${s.owner.timeZone}` : "");

export function SetupRowPanel({ status, reload }: { status: SetupStatus; reload: () => void }) {
  const t = useT();
  const builtin = status.auth.mode === "builtin";
  return (
    <div className="me-link">
      <Pairs
        items={[
          [t("setup.rowName"), status.owner.name],
          [t("setup.rowLanguage"), t(LANG_KEY[status.owner.language])],
          [t("setup.rowTimeZone"), status.owner.timeZone],
          [t("setup.rowLogin"), t(MODE_KEY[status.auth.mode])],
        ]}
      />
      {status.restartNeeded && <p className="t-caption"><span className="t-seal">{t("setup.restartTag")}</span>{t("setup.restartNote")}</p>}
      <WordLink label={t("setup.reopenSetup")} href="#/setup" seal />
      {builtin && <LoginControls reload={reload} />}
    </div>
  );
}

function LoginControls({ reload }: { reload: () => void }) {
  const t = useT();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const passkey = async () => {
    const { addPasskey, deviceLabel } = await import("./passkey.ts");
    const r = await addPasskey(deviceLabel());
    if (r.ok) toast(tt("setup.passkeyAdded"), { tone: "success", body: deviceLabel() });
    else if (!r.cancelled) toast(tt("setup.passkeyAddFailed"), { tone: "error", body: r.message });
    reload();
  };
  const change = async () => {
    setBusy(true);
    const r = await setupApi.password(next, cur || undefined);
    setBusy(false);
    setCur("");
    setNext("");
    if (r.ok) toast(tt("setup.passwordChanged"), { tone: "success", body: tt("setup.passwordChangedBody") });
    else toast(tt("setup.passwordChangeFailed"), { tone: "error", body: r.message });
  };
  const out = async (all: boolean) => {
    await (all ? setupApi.logoutAll() : setupApi.logout());
    location.reload();
  };
  return (
    <>
      <RowSay>{t("setup.loginControls")}</RowSay>
      <WordLinks
        items={[
          { label: t("setup.addPasskeyHere"), onClick: () => void passkey() },
          { label: t("setup.logout"), onClick: () => void out(false) },
          { label: t("setup.logoutAll"), onClick: () => void out(true) },
        ]}
      />
      <form
        className="me-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (next) void change();
        }}
      >
        <Field label={t("setup.currentPassword")} type="password" value={cur} onChange={setCur} note={t("setup.currentPasswordNote")} />
        <Field label={t("setup.newPassword")} type="password" value={next} onChange={setNext} note={t("setup.newPasswordNote")} />
        <WordLink label={busy ? t("setup.changing") : t("setup.changePassword")} onClick={() => void change()} disabled={busy || !next} />
      </form>
    </>
  );
}

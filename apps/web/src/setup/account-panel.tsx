// 「나와 OTTO › 나·처음 설정」 줄의 펼친 자리(O-51 ②-1): 이름·언어·시간대·로그인 길 + 처음 설정 다시 보기.
// 자체 로그인(builtin)이면 패스키 더하기·비밀번호 바꾸기·로그아웃도 여기. 있는 부품(Pairs·Field·WordLinks·RowSay)만 쓴다.
import { useState } from "react";
import { Field } from "../design/field.tsx";
import { WordLink, WordLinks } from "../design/words.tsx";
import { Pairs, RowSay } from "../me/setting-row.tsx";
import { toast } from "../ui/toast.tsx";
import { setupApi, type SetupStatus } from "./setup-api.ts";

const MODE_WORD = { access: "Cloudflare Access", builtin: "OTTO 로그인(비밀번호·패스키)", off: "시험(로그인 없음)" } as const;
const LANG_WORD = { ko: "한국어", en: "English(화면은 다음 판)" } as const;

/** 줄 오른쪽 값: 「가짜민준 · Asia/Seoul」 */
export const setupRowValue = (s: SetupStatus | null): string => (s ? `${s.owner.name} · ${s.owner.timeZone}` : "");

export function SetupRowPanel({ status, reload }: { status: SetupStatus; reload: () => void }) {
  const builtin = status.auth.mode === "builtin";
  return (
    <div className="me-link">
      <Pairs
        items={[
          ["이름", status.owner.name],
          ["언어", LANG_WORD[status.owner.language]],
          ["시간대", status.owner.timeZone],
          ["로그인", MODE_WORD[status.auth.mode]],
        ]}
      />
      {status.restartNeeded && <p className="t-caption"><span className="t-seal">다시 켜기</span> 두뇌·열쇠를 바꿨어요. OTTO 서버를 한 번 다시 켜면 모든 기능이 그 값을 써요.</p>}
      <WordLink label="처음 설정 다시 보기" href="#/setup" seal />
      {builtin && <LoginControls reload={reload} />}
    </div>
  );
}

function LoginControls({ reload }: { reload: () => void }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const passkey = async () => {
    const { addPasskey, deviceLabel } = await import("./passkey.ts");
    const r = await addPasskey(deviceLabel());
    if (r.ok) toast("패스키를 더했어요", { tone: "success", body: deviceLabel() });
    else if (!r.cancelled) toast("패스키를 더하지 못했어요", { tone: "error", body: r.message });
    reload();
  };
  const change = async () => {
    setBusy(true);
    const r = await setupApi.password(next, cur || undefined);
    setBusy(false);
    setCur("");
    setNext("");
    if (r.ok) toast("비밀번호를 바꿨어요", { tone: "success", body: "다른 기기는 다시 로그인해야 해요" });
    else toast("비밀번호를 바꾸지 못했어요", { tone: "error", body: r.message });
  };
  const out = async (all: boolean) => {
    await (all ? setupApi.logoutAll() : setupApi.logout());
    location.reload();
  };
  return (
    <>
      <RowSay>들어오는 길을 고쳐요.</RowSay>
      <WordLinks
        items={[
          { label: "이 기기에 패스키 더하기", onClick: () => void passkey() },
          { label: "로그아웃", onClick: () => void out(false) },
          { label: "모든 기기에서 로그아웃", onClick: () => void out(true) },
        ]}
      />
      <form
        className="me-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (next) void change();
        }}
      >
        <Field label="지금 비밀번호" type="password" value={cur} onChange={setCur} note="비밀번호 없이 패스키만 썼으면 비워 둬요" />
        <Field label="새 비밀번호" type="password" value={next} onChange={setNext} note="10자 이상" />
        <WordLink label={busy ? "바꾸는 중…" : "비밀번호 바꾸기"} onClick={() => void change()} disabled={busy || !next} />
      </form>
    </>
  );
}

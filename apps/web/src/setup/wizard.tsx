// 첫 실행 마법사(O-51 ②-1) — 주인 만들기 → 언어·시간대 → 두뇌 → Google → 받아쓰기 → 작업실.
// 자체 로그인(builtin)에서 주인이 없거나 마법사를 마치지 않았으면 앱 대신 뜨고, 「나와 OTTO › 나·처음 설정」에서 다시 연다(#/setup).
// 꼴은 문 한 장(docs/design.md §5.7)을 늘린 지면: 워드마크 + 걸음 낱말 줄 + display 한 문장 + 설명 + 그 걸음의 칸 + 주 단추 하나(「다음」) + 낱말(「뒤로」).
// 두뇌·Google·작업실 걸음은 「나와 OTTO」의 펼친 자리(BrainPanel·GooglePanel·HostsPanel)를 그대로 쓴다 — 새 꼴을 만들지 않는다.
// 열쇠·비밀번호는 보내기만 하고 칸을 비운다. core 는 값을 돌려주지 않는다(있음/없음만).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, AuthError, type BrainStatus, type CcHost, type Settings } from "../api.ts";
import { Wordmark } from "../design/otto-dot.tsx";
import { Field } from "../design/field.tsx";
import { Button, WordLink, WordLinks } from "../design/words.tsx";
import { BrainPanel } from "../me/brain-panel.tsx";
import { GooglePanel, HostsPanel } from "../me/links.tsx";
import { ChoiceRow } from "../me/me.tsx";
import { toast, ToastHost } from "../ui/toast.tsx";
import { addPasskey, deviceLabel, passkeySupported } from "./passkey.ts";
import { COMMON_TIME_ZONES, deviceTimeZone, ownerFormProblem, SETUP_STEPS, setupApi, stepsFor, type AuthState, type OwnerLanguage, type SetupStatus, type SetupStepId } from "./setup-api.ts";
import "../me/me.css";
import "./setup.css";

const STEP_WORD = Object.fromEntries(SETUP_STEPS.map((s) => [s.id, s.word])) as Record<SetupStepId, string>;

export function SetupWizard({ state, onDone, onClose, standalone = true }: { state: AuthState; onDone: () => void; onClose?: () => void; standalone?: boolean }) {
  const needOwner = state.mode === "builtin" && !state.owner;
  const [steps] = useState(() => stepsFor(needOwner));
  const [at, setAt] = useState(0);
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [finished, setFinished] = useState(false);
  const step = steps[at]!;

  const loadStatus = useCallback(async () => {
    const r = await setupApi.status();
    if (r.ok) setStatus(r.value);
    return r.ok ? r.value : null;
  }, []);
  useEffect(() => {
    if (!needOwner) void loadStatus();
  }, [needOwner, loadStatus]);

  const next = () => setAt((i) => Math.min(i + 1, steps.length - 1));
  const back = () => setAt((i) => Math.max(i - 1, needOwner ? 1 : 0));
  const finish = async () => {
    const r = await setupApi.done();
    if (!r.ok) return toast("마치지 못했어요", { tone: "error", body: r.message });
    const s = await loadStatus();
    if (s?.restartNeeded) setFinished(true);
    else onDone();
  };

  return (
    <div className="setup" role="dialog" aria-modal="true" aria-label="OTTO 처음 설정">
      {standalone && <ToastHost />}
      <div className="setup__inner">
        <header className="setup__head">
          <Wordmark />
          {onClose && !needOwner && <WordLink label="닫기" onClick={onClose} />}
        </header>
        {finished ? (
          <Finished onOpen={onDone} />
        ) : (
          <>
            <ol className="setup__steps" aria-label="걸음">
              {steps.map((id, i) => (
                <li key={id} className={`setup__step t-ui${i === at ? " setup__step--now" : ""}${i < at ? " setup__step--done" : ""}`} aria-current={i === at ? "step" : undefined}>
                  {STEP_WORD[id]}
                </li>
              ))}
            </ol>
            <p className="t-label setup__count">
              {at + 1} / {steps.length}
            </p>
            {step === "owner" && (
              <OwnerStep
                state={state}
                onMade={async () => {
                  await loadStatus();
                  next();
                }}
              />
            )}
            {step === "me" && <MeStep status={status} onSaved={(s) => setStatus(s)} acts={(save) => <Acts first={at === (needOwner ? 1 : 0)} onBack={back} onNext={async () => (await save()) && next()} />} />}
            {step === "brain" && <BrainStep status={status} reload={loadStatus} acts={<Acts first={false} onBack={back} onNext={next} />} />}
            {step === "google" && <GoogleStep acts={<Acts first={false} onBack={back} onNext={next} />} />}
            {step === "speech" && <SpeechStep status={status} reload={loadStatus} acts={<Acts first={false} onBack={back} onNext={next} />} />}
            {step === "relay" && <RelayStep status={status} acts={<Acts first={false} last onBack={back} onNext={() => void finish()} />} />}
          </>
        )}
      </div>
    </div>
  );
}

function Acts({ first, last = false, onBack, onNext, busy = false, nextLabel }: { first: boolean; last?: boolean; onBack: () => void; onNext: () => void; busy?: boolean; nextLabel?: string }) {
  return (
    <div className="setup__acts">
      <Button onClick={onNext} busy={busy}>
        {nextLabel ?? (last ? "마치기" : "다음")}
      </Button>
      {!first && <WordLink label="뒤로" onClick={onBack} />}
    </div>
  );
}

function Head({ sentence, sub }: { sentence: string; sub?: ReactNode }) {
  return (
    <>
      <h1 className="t-display setup__title">{sentence}</h1>
      {sub !== undefined && <p className="t-body setup__sub">{sub}</p>}
    </>
  );
}

const onPanelError = (e: unknown) => {
  if (e instanceof AuthError) location.reload();
  else toast("하지 못했어요", { tone: "error", body: e instanceof Error ? e.message : String(e) });
};

// ── 1. 주인 만들기 ─────────────────────────────

function OwnerStep({ state, onMade }: { state: AuthState; onMade: () => void }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [code, setCode] = useState("");
  const [passkeyOnly, setPasskeyOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<string | null>(null);
  // 주인을 만들었는데 패스키가 안 됐을 때: 비밀번호를 정해야 다음으로
  const [needPassword, setNeedPassword] = useState(false);
  const canPasskey = !!state.passkeyReady && passkeySupported();
  const problem = ownerFormProblem({ name, password, again, passkeyOnly: passkeyOnly && !needPassword, code, codeNeeded: state.setupCodeNeeded });

  const make = async () => {
    if (problem || busy) return setSay(problem);
    setBusy(true);
    setSay(null);
    if (needPassword) {
      const r = await setupApi.password(password);
      setBusy(false);
      if (!r.ok) return setSay(r.message);
      return onMade();
    }
    const r = await setupApi.setup({ name: name.trim(), ...(passkeyOnly ? {} : { password }), ...(state.setupCodeNeeded ? { code } : {}) });
    if (!r.ok) {
      setBusy(false);
      return setSay(r.message);
    }
    setPassword("");
    setAgain("");
    if (passkeyOnly) {
      const p = await addPasskey(deviceLabel());
      setBusy(false);
      if (!p.ok) {
        setNeedPassword(true);
        setPasskeyOnly(false);
        return setSay(`${p.message} — 대신 비밀번호를 정해 주세요.`);
      }
    } else setBusy(false);
    onMade();
  };

  return (
    <form
      className="setup__form"
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <Head
        sentence={needPassword ? "들어올 비밀번호를 정해 주세요." : "이 OTTO 의 주인을 만들어요."}
        sub={needPassword ? "패스키 없이도 들어올 수 있게요. 10자 이상이면 돼요." : "OTTO 는 한 사람을 위한 비서예요. 이 서버에는 주인 한 사람만 있어요."}
      />
      <div className="setup__fields">
        {!needPassword && <Field label="OTTO 가 부를 이름" value={name} onChange={setName} autoFocus />}
        {state.setupCodeNeeded && !needPassword && <Field label="설정 코드" value={code} onChange={setCode} note="서버의 data/setup-code.txt 에 있어요. 이 맥에서 localhost 로 열면 필요 없어요." />}
        {!(passkeyOnly && !needPassword) && (
          <>
            <Field label="비밀번호" type="password" value={password} onChange={setPassword} note="10자 이상. 잊으면 서버에서 pnpm otto:reset-password 로 다시 정해요." />
            <Field label="한 번 더" type="password" value={again} onChange={setAgain} />
          </>
        )}
        {passkeyOnly && !needPassword && <p className="t-caption">만들기를 누르면 이 기기({deviceLabel()})에 패스키를 만들어요. 지문·얼굴·기기 암호로 들어와요.</p>}
      </div>
      {say && (
        <p className="t-caption setup-say" role="alert">
          {say}
        </p>
      )}
      <div className="setup__acts">
        <Button type="submit" busy={busy}>
          {needPassword ? "정하기" : "만들기"}
        </Button>
        {canPasskey && !needPassword && <WordLink label={passkeyOnly ? "비밀번호로 만들기" : "비밀번호 없이 패스키로"} onClick={() => setPasskeyOnly((v) => !v)} />}
      </div>
    </form>
  );
}

// ── 2. 언어·시간대 ─────────────────────────────

function MeStep({ status, onSaved, acts }: { status: SetupStatus | null; onSaved: (s: SetupStatus) => void; acts: (save: () => Promise<boolean>) => ReactNode }) {
  const [name, setName] = useState(status?.owner.name ?? "");
  const [lang, setLang] = useState<OwnerLanguage>(status?.owner.language ?? "ko");
  const [tz, setTz] = useState(status?.owner.timeZone ?? "Asia/Seoul");
  const [say, setSay] = useState<string | null>(null);
  useEffect(() => {
    if (!status) return;
    setName(status.owner.name);
    setLang(status.owner.language);
    setTz(status.owner.timeZone);
  }, [status]);
  const here = deviceTimeZone();
  const zones = [...new Set([...(here ? [here] : []), ...COMMON_TIME_ZONES])];
  const save = async (): Promise<boolean> => {
    setSay(null);
    const r = await setupApi.owner({ name: name.trim(), language: lang, timeZone: tz.trim() });
    if (!r.ok) {
      setSay(r.message);
      return false;
    }
    if (status) onSaved({ ...status, owner: { ...status.owner, ...r.value } });
    return true;
  };
  return (
    <div className="setup__form">
      <Head sentence="어떻게 부르고, 어느 시간에 맞출까요?" sub="하루가 바뀌는 때·알림 시각·일정 시각이 이 시간대를 따라요." />
      <div className="setup__fields">
        <Field label="OTTO 가 부를 이름" value={name} onChange={setName} />
        <div className="setup__choice">
          <p className="t-label">언어</p>
          <ChoiceRow
            label="언어"
            value={lang}
            items={[
              { id: "ko", label: "한국어" },
              { id: "en", label: "English" },
            ]}
            onPick={(v) => setLang(v as OwnerLanguage)}
          />
          {lang === "en" && <p className="t-caption">영어 화면은 다음 판에서 와요. 지금은 고른 언어만 저장해 두고, 화면과 OTTO 의 말은 한국어예요.</p>}
        </div>
        <div className="setup__choice">
          <Field label="시간대" value={tz} onChange={setTz} note="IANA 이름(예: Asia/Seoul, Europe/Berlin)" />
          <WordLinks items={zones.map((z) => ({ label: z === here ? `이 기기 · ${z}` : z, onClick: () => setTz(z), current: z === tz }))} className="setup__zones" />
        </div>
      </div>
      {say && (
        <p className="t-caption setup-say" role="alert">
          {say}
        </p>
      )}
      {acts(save)}
    </div>
  );
}

// ── 3. 두뇌 ─────────────────────────────

function BrainStep({ status, reload, acts }: { status: SetupStatus | null; reload: () => Promise<SetupStatus | null>; acts: ReactNode }) {
  const [brain, setBrain] = useState<BrainStatus | null | undefined>(undefined);
  const load = useCallback(() => {
    api
      .brain()
      .then(setBrain)
      .catch(() => setBrain(null));
    void reload();
  }, [reload]);
  useEffect(load, [load]);
  const usesClaude = !!brain && Object.values(brain.selection).some((s) => s.provider === "claude-sdk");
  return (
    <div className="setup__form">
      <Head
        sentence="OTTO 가 생각할 때 쓸 모델을 골라요."
        sub="Claude 는 claude setup-token 으로 받은 토큰을, Grok·ChatGPT·OpenRouter 는 그 회사 열쇠를 넣어요. 이 서버에 깔린 CLI(claude·opencode)는 열쇠 없이 그 구독으로 돌아요."
      />
      {status && <ReadyLine brain={status.brain} />}
      <div className="setup__panel">
        {brain === undefined && <p className="t-caption">불러오는 중…</p>}
        {brain === null && <p className="t-caption">두뇌 설정을 읽지 못했어요.</p>}
        {brain && <BrainPanel status={brain} reload={load} onError={onPanelError} />}
      </div>
      {usesClaude && status && <SecretField id="claude" label="Claude 토큰" status={status} reload={reload} note="claude setup-token 이 준 긴 토큰. Claude 계정이 여럿이면 「나와 OTTO › Claude 계정」에서." />}
      {acts}
    </div>
  );
}

function ReadyLine({ brain }: { brain: SetupStatus["brain"] }) {
  const w = (ok: boolean) => (ok ? <span className="t-ink">준비됨</span> : <span className="t-seal">아직</span>);
  return (
    <p className="t-ui setup__ready">
      비서 대화 {w(brain.chat)} · 한 번 묻기(요약·분류·번역) {w(brain.light)}
    </p>
  );
}

// ── 4. Google ─────────────────────────────

function GoogleStep({ acts }: { acts: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null | undefined>(undefined);
  const reload = useCallback(
    () =>
      api
        .settings()
        .then((s) => (setSettings(s), s))
        .catch((e: unknown) => {
          onPanelError(e);
          setSettings(null);
          return null;
        }),
    [],
  );
  useEffect(() => void reload(), [reload]);
  return (
    <div className="setup__form">
      <Head
        sentence="Google 캘린더·메일·할 일을 이어요."
        sub={
          <>
            Google Cloud 콘솔에서 OAuth 클라이언트(웹 애플리케이션)를 만들고, 승인된 리디렉션 URI 에 <code className="setup-code">{`${location.origin}/api/google/callback`}</code> 을 넣어요. 받은 클라이언트 ID·보안 비밀을 아래에 넣고 「연결하기」를 누르면 Google 동의 화면으로 가요. 나중에 해도 돼요.
          </>
        }
      />
      <div className="setup__panel">
        {settings === undefined && <p className="t-caption">불러오는 중…</p>}
        {settings === null && <p className="t-caption">Google 상태를 읽지 못했어요.</p>}
        {settings && <GooglePanel settings={settings} onSettings={setSettings} reload={reload} flash={null} />}
      </div>
      {acts}
    </div>
  );
}

// ── 5. 받아쓰기 ─────────────────────────────

function SpeechStep({ status, reload, acts }: { status: SetupStatus | null; reload: () => Promise<SetupStatus | null>; acts: ReactNode }) {
  return (
    <div className="setup__form">
      <Head sentence="받아쓰기 키를 넣어요(없어도 돼요)." sub="Soniox 키가 있으면 입력칸 마이크와 안경 받아쓰기가 실시간으로 돼요. soniox.com 에서 받아요." />
      {status ? <SecretField id="soniox" label="Soniox 키" status={status} reload={reload} /> : <p className="t-caption">불러오는 중…</p>}
      {acts}
    </div>
  );
}

function SecretField({ id, label, status, reload, note }: { id: "soniox" | "claude"; label: string; status: SetupStatus; reload: () => Promise<SetupStatus | null>; note?: string }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const s = status.secrets[id];
  const put = async () => {
    setBusy(true);
    const r = await setupApi.setSecret(id, value);
    setBusy(false);
    setValue("");
    if (!r.ok) return toast(`${label}를 넣지 못했어요`, { tone: "error", body: r.message });
    toast(`${label}를 넣었어요`, { tone: "success" });
    void reload();
  };
  const del = async () => {
    const r = await setupApi.deleteSecret(id);
    if (!r.ok) return toast(`${label}를 지우지 못했어요`, { tone: "error", body: r.message });
    void reload();
  };
  if (s.fromEnv) return <p className="t-caption setup__secret">{label} — 이 서버의 환경 변수로 들어와 있어요. 바꾸려면 서버 설정에서 바꿔요.</p>;
  return (
    <form
      className="me-form me-form--inline setup__secret"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) void put();
      }}
    >
      <Field label={`${label} — ${s.set ? "넣어 둠" : "없음"}`} type="password" value={value} onChange={setValue} note={note} />
      <WordLinks items={[{ label: busy ? "넣는 중…" : "넣기", onClick: () => void put(), disabled: busy || !value.trim() }, ...(s.set ? [{ label: "지우기", onClick: () => void del() }] : [])]} />
    </form>
  );
}

// ── 6. 작업실(relay) ─────────────────────────────

function RelayStep({ status, acts }: { status: SetupStatus | null; acts: ReactNode }) {
  const [hosts, setHosts] = useState<CcHost[] | null>(null);
  const load = useCallback(() => void api.ccHosts().then(setHosts).catch(() => setHosts([])), []);
  useEffect(load, [load]);
  return (
    <div className="setup__form">
      <Head
        sentence="코딩 세션을 작업실에 이어요(없어도 돼요)."
        sub={
          <>
            OTTO 서버와 같은 맥에 otto-relay 를 깔면 그 맥의 Claude Code 세션이 작업실에 보여요. 아래에서 호스트를 더해 토큰을 받고, 그 맥의 OTTO 폴더에서 <code className="setup-code">{status?.relayCommand ?? "pnpm relay:install <호스트 이름> --load"}</code> 을 실행해 토큰을 붙여 넣어요.
          </>
        }
      />
      <div className="setup__panel">{hosts ? <HostsPanel hosts={hosts} policyError={null} reload={load} onError={onPanelError} /> : <p className="t-caption">불러오는 중…</p>}</div>
      {acts}
    </div>
  );
}

function Finished({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="setup__form">
      <Head sentence="다 됐어요." sub="두뇌나 열쇠를 처음 넣었으면 OTTO 서버를 한 번 다시 켜야 작업 기억·대화 정리·받아쓰기 같은 일이 켜져요. 설정은 「나와 OTTO › 나·처음 설정」에서 다시 볼 수 있어요." />
      <div className="setup__acts">
        <Button onClick={onOpen}>OTTO 열기</Button>
      </div>
    </div>
  );
}

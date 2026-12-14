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
import { switchLanguage, t as tt, useT } from "../i18n.ts";
import { toast, ToastHost } from "../ui/toast.tsx";
import { addPasskey, deviceLabel, passkeySupported } from "./passkey.ts";
import { COMMON_TIME_ZONES, deviceTimeZone, ownerFormProblem, SETUP_STEPS, setupApi, stepsFor, type AuthState, type OwnerLanguage, type SetupStatus, type SetupStepId } from "./setup-api.ts";
import "../me/me.css";
import "./setup.css";

const stepWord = (id: SetupStepId): string => SETUP_STEPS.find((s) => s.id === id)!.word;

export function SetupWizard({ state, onDone, onClose, standalone = true }: { state: AuthState; onDone: () => void; onClose?: () => void; standalone?: boolean }) {
  const t = useT();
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
    if (!r.ok) return toast(tt("setup.finishFailed"), { tone: "error", body: r.message });
    const s = await loadStatus();
    if (s?.restartNeeded) setFinished(true);
    else onDone();
  };

  return (
    <div className="setup" role="dialog" aria-modal="true" aria-label={t("setup.dialogLabel")}>
      {standalone && <ToastHost />}
      <div className="setup__inner">
        <header className="setup__head">
          <Wordmark />
          {onClose && !needOwner && <WordLink label={t("setup.close")} onClick={onClose} />}
        </header>
        {finished ? (
          <Finished onOpen={onDone} />
        ) : (
          <>
            <ol className="setup__steps" aria-label={t("setup.stepsLabel")}>
              {steps.map((id, i) => (
                <li key={id} className={`setup__step t-ui${i === at ? " setup__step--now" : ""}${i < at ? " setup__step--done" : ""}`} aria-current={i === at ? "step" : undefined}>
                  {stepWord(id)}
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
  const t = useT();
  return (
    <div className="setup__acts">
      <Button onClick={onNext} busy={busy}>
        {nextLabel ?? (last ? t("setup.finish") : t("setup.next"))}
      </Button>
      {!first && <WordLink label={t("setup.back")} onClick={onBack} />}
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
  else toast(tt("setup.actionFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
};

// ── 1. 주인 만들기 ─────────────────────────────

function OwnerStep({ state, onMade }: { state: AuthState; onMade: () => void }) {
  const t = useT();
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
        return setSay(t("setup.passkeyFailedUsePassword", { message: p.message }));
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
        sentence={needPassword ? t("setup.ownerPasswordTitle") : t("setup.ownerTitle")}
        sub={needPassword ? t("setup.ownerPasswordSub") : t("setup.ownerSub")}
      />
      <div className="setup__fields">
        {!needPassword && <Field label={t("setup.ownerName")} value={name} onChange={setName} autoFocus />}
        {state.setupCodeNeeded && !needPassword && <Field label={t("setup.setupCode")} value={code} onChange={setCode} note={t("setup.setupCodeNote")} />}
        {!(passkeyOnly && !needPassword) && (
          <>
            <Field label={t("setup.password")} type="password" value={password} onChange={setPassword} note={t("setup.passwordNote")} />
            <Field label={t("setup.passwordAgain")} type="password" value={again} onChange={setAgain} />
          </>
        )}
        {passkeyOnly && !needPassword && <p className="t-caption">{t("setup.passkeyOnlyNote", { device: deviceLabel() })}</p>}
      </div>
      {say && (
        <p className="t-caption setup-say" role="alert">
          {say}
        </p>
      )}
      <div className="setup__acts">
        <Button type="submit" busy={busy}>
          {needPassword ? t("setup.set") : t("setup.create")}
        </Button>
        {canPasskey && !needPassword && <WordLink label={passkeyOnly ? t("setup.createWithPassword") : t("setup.createWithPasskey")} onClick={() => setPasskeyOnly((v) => !v)} />}
      </div>
    </form>
  );
}

// ── 2. 언어·시간대 ─────────────────────────────

function MeStep({ status, onSaved, acts }: { status: SetupStatus | null; onSaved: (s: SetupStatus) => void; acts: (save: () => Promise<boolean>) => ReactNode }) {
  const t = useT();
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
      <Head sentence={t("setup.meTitle")} sub={t("setup.meSub")} />
      <div className="setup__fields">
        <Field label={t("setup.ownerName")} value={name} onChange={setName} />
        <div className="setup__choice">
          <p className="t-label">{t("setup.language")}</p>
          <ChoiceRow
            label={t("setup.language")}
            value={lang}
            items={[
              { id: "ko", label: t("setup.langKo") },
              { id: "en", label: t("setup.langEn") },
            ]}
            onPick={(v) => {
              // 고르는 대로 이 화면부터 그 언어로(저장은 「다음」에서)
              setLang(v as OwnerLanguage);
              void switchLanguage(v as OwnerLanguage);
            }}
          />
        </div>
        <div className="setup__choice">
          <Field label={t("setup.timeZone")} value={tz} onChange={setTz} note={t("setup.timeZoneNote")} />
          <WordLinks items={zones.map((z) => ({ label: z === here ? t("setup.thisDevice", { zone: z }) : z, onClick: () => setTz(z), current: z === tz }))} className="setup__zones" />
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
  const t = useT();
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
        sentence={t("setup.brainTitle")}
        sub={t("setup.brainSub")}
      />
      {status && <ReadyLine brain={status.brain} />}
      <div className="setup__panel">
        {brain === undefined && <p className="t-caption">{t("setup.loading")}</p>}
        {brain === null && <p className="t-caption">{t("setup.brainReadFailed")}</p>}
        {brain && <BrainPanel status={brain} reload={load} onError={onPanelError} />}
      </div>
      {usesClaude && status && <SecretField id="claude" label={t("setup.claudeToken")} status={status} reload={reload} note={t("setup.claudeTokenNote")} />}
      {acts}
    </div>
  );
}

function ReadyLine({ brain }: { brain: SetupStatus["brain"] }) {
  const t = useT();
  const w = (ok: boolean) => (ok ? <span className="t-ink">{t("setup.ready")}</span> : <span className="t-seal">{t("setup.notYet")}</span>);
  return (
    <p className="t-ui setup__ready">
      {t("setup.readyChat")} {w(brain.chat)} · {t("setup.readyLight")} {w(brain.light)}
    </p>
  );
}

// ── 4. Google ─────────────────────────────

function GoogleStep({ acts }: { acts: ReactNode }) {
  const t = useT();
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
        sentence={t("setup.googleTitle")}
        sub={
          <>
            {t("setup.googleSubBefore")}
            <code className="setup-code">{`${location.origin}/api/google/callback`}</code>
            {t("setup.googleSubAfter")}
          </>
        }
      />
      <div className="setup__panel">
        {settings === undefined && <p className="t-caption">{t("setup.loading")}</p>}
        {settings === null && <p className="t-caption">{t("setup.googleReadFailed")}</p>}
        {settings && <GooglePanel settings={settings} onSettings={setSettings} reload={reload} flash={null} />}
      </div>
      {acts}
    </div>
  );
}

// ── 5. 받아쓰기 ─────────────────────────────

function SpeechStep({ status, reload, acts }: { status: SetupStatus | null; reload: () => Promise<SetupStatus | null>; acts: ReactNode }) {
  const t = useT();
  return (
    <div className="setup__form">
      <Head sentence={t("setup.speechTitle")} sub={t("setup.speechSub")} />
      {status ? <SecretField id="soniox" label={t("setup.sonioxKey")} status={status} reload={reload} /> : <p className="t-caption">{t("setup.loading")}</p>}
      {acts}
    </div>
  );
}

function SecretField({ id, label, status, reload, note }: { id: "soniox" | "claude"; label: string; status: SetupStatus; reload: () => Promise<SetupStatus | null>; note?: string }) {
  const t = useT();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const s = status.secrets[id];
  const put = async () => {
    setBusy(true);
    const r = await setupApi.setSecret(id, value);
    setBusy(false);
    setValue("");
    if (!r.ok) return toast(tt("setup.secretPutFailed", { label }), { tone: "error", body: r.message });
    toast(tt("setup.secretPut", { label }), { tone: "success" });
    void reload();
  };
  const del = async () => {
    const r = await setupApi.deleteSecret(id);
    if (!r.ok) return toast(tt("setup.secretDeleteFailed", { label }), { tone: "error", body: r.message });
    void reload();
  };
  if (s.fromEnv) return <p className="t-caption setup__secret">{t("setup.secretFromEnv", { label })}</p>;
  return (
    <form
      className="me-form me-form--inline setup__secret"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) void put();
      }}
    >
      <Field label={`${label} — ${s.set ? t("setup.secretSet") : t("setup.secretNone")}`} type="password" value={value} onChange={setValue} note={note} />
      <WordLinks items={[{ label: busy ? t("setup.putting") : t("setup.put"), onClick: () => void put(), disabled: busy || !value.trim() }, ...(s.set ? [{ label: t("setup.remove"), onClick: () => void del() }] : [])]} />
    </form>
  );
}

// ── 6. 작업실(relay) ─────────────────────────────

function RelayStep({ status, acts }: { status: SetupStatus | null; acts: ReactNode }) {
  const t = useT();
  const [hosts, setHosts] = useState<CcHost[] | null>(null);
  const load = useCallback(() => void api.ccHosts().then(setHosts).catch(() => setHosts([])), []);
  useEffect(load, [load]);
  return (
    <div className="setup__form">
      <Head
        sentence={t("setup.relayTitle")}
        sub={
          <>
            {t("setup.relaySubBefore")}
            <code className="setup-code">{status?.relayCommand ?? t("setup.relayCommandFallback")}</code>
            {t("setup.relaySubAfter")}
          </>
        }
      />
      <div className="setup__panel">{hosts ? <HostsPanel hosts={hosts} policyError={null} reload={load} onError={onPanelError} /> : <p className="t-caption">{t("setup.loading")}</p>}</div>
      {acts}
    </div>
  );
}

function Finished({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  return (
    <div className="setup__form">
      <Head sentence={t("setup.doneTitle")} sub={t("setup.doneSub")} />
      <div className="setup__acts">
        <Button onClick={onOpen}>{t("setup.openOtto")}</Button>
      </div>
    </div>
  );
}

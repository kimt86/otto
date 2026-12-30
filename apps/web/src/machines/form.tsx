// 기기 넣기·고치기 양식. 테일넷의 맥과 ~/.ssh/config 의 Host 는 골라 넣는다. 열쇠는 경로만 고르고, 비밀번호 칸은 없다.
import { useId, useState } from "react";
import type { MachineField, MachineSources, MachineView } from "@otto/shared/machines";
import { Button, Field, LensRail, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { machinesApi, type SaveError } from "./api.ts";
import { emptyForm, formOf, groupNames, inputOf, machineHash, pickConfig, pickTailnet, type MachineForm } from "./model.ts";

/** 골라 넣을 것을 처음에 보이는 수 */
const PICKS = 6;
const OTHER = "\0";

function Choice({ label, value, options, onChange, note }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; note?: string | undefined }) {
  const id = useId();
  return (
    <div className="d-field">
      <label className="t-label d-field__label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="d-field__input mc-select t-body" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {note && <p className="t-caption d-field__note">{note}</p>}
    </div>
  );
}

function Picks({ title, items, onPick }: { title: string; items: { key: string; label: string; sub: string }[]; onPick: (key: string) => void }) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, PICKS);
  return (
    <div className="mc-picks">
      <p className="t-label">{title}</p>
      <ul className="mc-picks__list">
        {shown.map((x) => (
          <li key={x.key}>
            <button type="button" className="mc-pick" onClick={() => onPick(x.key)}>
              <span className="t-ui mc-pick__name">{x.label}</span>
              <span className="t-caption mc-pick__sub">{x.sub}</span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > shown.length && <WordLink label={t("workshop.mcPickMore", { n: items.length - shown.length })} onClick={() => setAll(true)} />}
    </div>
  );
}

export function MachineFormView({ machine, all, sources, from = null, onSaved, onCancel, onError }: { machine: MachineView | null; all: readonly MachineView[]; sources: MachineSources; from?: string | null; onSaved: (id: string) => void; onCancel?: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [f, setF] = useState<MachineForm>(() => {
    if (machine) return formOf(machine);
    const mac = from ? sources.tailnet.find((x) => x.id === from) : undefined;
    return mac ? pickTailnet(emptyForm(sources.keys), mac) : emptyForm(sources.keys);
  });
  const [typing, setTyping] = useState(() => f.key !== "" && !sources.keys.some((k) => k.path === f.key));
  const [bad, setBad] = useState<SaveError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (x: Partial<MachineForm>) => {
    setF((v) => ({ ...v, ...x }));
    setBad(null);
  };
  const note = (k: MachineField) => (bad?.error === "bad_field" && bad.field === k ? <span className="mc-bad" role="alert">{t(`workshop.mcBad_${k}`)}</span> : undefined);
  const noted = (k: MachineField) => {
    const n = note(k);
    return n ? { note: n } : {};
  };
  const save = () => {
    if (busy) return;
    setBusy(true);
    machinesApi.save(machine?.id ?? null, inputOf(f)).then(
      (r) => {
        setBusy(false);
        if (r.ok) onSaved(r.id);
        else setBad(r);
      },
      (e: unknown) => {
        setBusy(false);
        onError(e);
      },
    );
  };
  const config = f.way === "config";
  const aliases = sources.config.filter((c) => !c.taken || c.alias === f.alias);
  const jumps = all.filter((m) => !m.self && m.id !== machine?.id && m.auth.kind !== "config");
  const groups = groupNames(all).filter((g) => g !== f.group);
  const whole = !bad || bad.error === "bad_field" ? null : bad.error === "exists" ? t("workshop.mcExists") : bad.error === "installed" ? t("workshop.mcInstalledLock") : bad.error === "full" ? t("workshop.mcFull") : t("workshop.mcSaveFailed");
  return (
    <form
      className="mc-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {!machine && (
        <>
          <Picks title={t("workshop.mcPickTailnet")} items={sources.tailnet.map((x) => ({ key: x.id, label: x.name, sub: x.address }))} onPick={(k) => (setF(pickTailnet(f, sources.tailnet.find((x) => x.id === k)!)), setBad(null))} />
          <Picks title={t("workshop.mcPickConfig")} items={sources.config.filter((c) => !c.taken).map((x) => ({ key: x.alias, label: x.alias, sub: x.address }))} onPick={(k) => (setF(pickConfig(f, sources.config.find((x) => x.alias === k)!)), setBad(null))} />
        </>
      )}
      <div className="mc-fields">
        <Field label={t("workshop.mcName")} value={f.name} onChange={(name) => set({ name })} {...noted("name")} />
        {/* ssh 설정으로 들어가면 주소·계정은 그 Host 의 것이라 보이기만 한다 */}
        <div className="mc-pair">
          <Field label={t("workshop.mcAddress")} value={f.address} disabled={config} onChange={(address) => set({ address })} {...noted("address")} />
          <Field label={t("workshop.mcPort")} value={f.port} disabled={config} inputMode="numeric" onChange={(port) => set({ port })} {...noted("port")} />
        </div>
        <Field label={t("workshop.mcUser")} value={f.user} disabled={config} onChange={(user) => set({ user })} {...noted("user")} />
        <div className="mc-ways">
          <p className="t-label">{t("workshop.mcAuth")}</p>
          <LensRail
            label={t("workshop.mcAuth")}
            value={f.way}
            items={[
              { id: "key", label: t("workshop.mcAuthKey") },
              { id: "agent", label: t("workshop.mcAuthAgent") },
              { id: "config", label: t("workshop.mcAuthConfig") },
            ]}
            onChange={(way) => {
              const first = sources.config.find((c) => c.alias === f.alias) ?? aliases[0];
              if (way === "config" && first) setF({ ...pickConfig(f, first), name: f.name && !sources.tailnet.some((x) => x.name === f.name) ? f.name : first.alias });
              else setF({ ...f, way, key: f.key || (sources.keys[0]?.path ?? "") });
              setBad(null);
            }}
          />
        </div>
        {config &&
          (aliases.length ? (
            <Choice label={t("workshop.mcAlias")} value={f.alias} options={aliases.map((c) => ({ value: c.alias, label: c.alias === c.address ? c.alias : `${c.alias} — ${c.address}` }))} onChange={(k) => set({ ...pickConfig(f, sources.config.find((c) => c.alias === k)!), name: f.name && f.name !== f.alias ? f.name : k })} note={bad?.field === "alias" ? t("workshop.mcBad_alias") : undefined} />
          ) : (
            <p className="t-ui mc-dim">{t("workshop.mcAliasNone")}</p>
          ))}
        {f.way === "key" && (
          <>
            {sources.keys.length > 0 && (
              <Choice
                label={t("workshop.mcKey")}
                value={typing ? OTHER : f.key}
                options={[...sources.keys.map((k) => ({ value: k.path, label: `${k.path} (${k.type})` })), { value: OTHER, label: t("workshop.mcKeyOther") }]}
                onChange={(v) => {
                  setTyping(v === OTHER);
                  set({ key: v === OTHER ? "" : v });
                }}
              />
            )}
            {(typing || sources.keys.length === 0) && <Field label={t("workshop.mcKeyPath")} value={f.key} onChange={(key) => set({ key })} {...noted("key")} />}
          </>
        )}
        <div>
          <Field label={t("workshop.mcGroup")} value={f.group} onChange={(group) => set({ group })} {...noted("group")} />
          {groups.length > 0 && (
            <p className="d-words mc-groups">
              {groups.slice(0, 8).map((g) => (
                <WordLink key={g} label={g} suggested onClick={() => set({ group: g })} />
              ))}
            </p>
          )}
        </div>
        {!config && jumps.length > 0 && <Choice label={t("workshop.mcJump")} value={f.jump} options={[{ value: "", label: t("workshop.mcJumpNone") }, ...jumps.map((m) => ({ value: m.id, label: m.name }))]} onChange={(jump) => set({ jump })} note={bad?.field === "jump" ? t("workshop.mcBad_jump") : undefined} />}
      </div>
      {whole && (
        <p className="t-ui mc-bad" role="alert">
          {whole} {bad?.error === "exists" && bad.id && <WordLink label={t("workshop.mcExistsOpen")} href={machineHash(bad.id)} />}
        </p>
      )}
      <div className="mc-acts">
        <Button type="submit" busy={busy} disabled={config && !f.alias}>
          {machine ? t("workshop.mcSave") : t("workshop.mcSaveTry")}
        </Button>
        {onCancel && <WordLink label={t("workshop.mcCancel")} onClick={onCancel} />}
      </div>
    </form>
  );
}

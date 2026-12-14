// 「두뇌」 줄의 펼친 자리(O-51 ①) — 역할(비서 대화·한 번 묻기)마다 모델 제공자를 고른다. 있는 부품(ChoiceRow·Field·WordLink·RowSay)만 쓴다.
// 열쇠는 입력칸에서 보내기만 하고 화면·상태에 남기지 않는다(보낸 뒤 칸을 비움). core 는 열쇠 값을 돌려주지 않는다(있음/없음만).
// 첫 실행 마법사·더 나은 모양은 ②(앱 안 설정)에서 — docs/open-items.md O-51 ①.
import { useEffect, useState } from "react";
import { api, AuthError, type BrainRoleId, type BrainSelection, type BrainStatus } from "../api.ts";
import { Field } from "../design/field.tsx";
import { WordLink } from "../design/words.tsx";
import { t as tt, useT } from "../i18n.ts";
import { toast } from "../ui/toast.tsx";
import { ChoiceRow } from "./me.tsx";
import { brainDraftError, brainSelectionOf, type BrainDraft } from "./me-model.ts";
import { RowSay } from "./setting-row.tsx";

const PROVIDER_KEY = { "claude-sdk": "me.providerClaude", "openai-compatible": "me.providerOpenAi", cli: "me.providerCli" } as const satisfies Record<BrainSelection["provider"], string>;
const providerWord = (p: BrainSelection["provider"]): string => tt(PROVIDER_KEY[p]);

export function BrainPanel({ status, reload, onError }: { status: BrainStatus; reload: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  return (
    <div className="me-link">
      <RowSay>{t("me.brainIntro")}</RowSay>
      {status.roles.map((r) => (
        <RoleBlock key={r.id} role={r.id} label={r.label} status={status} reload={reload} onError={onError} />
      ))}
      {status.notes.map((n) => (
        <p key={n} className="t-caption">
          {n}
        </p>
      ))}
    </div>
  );
}

function RoleBlock({ role, label, status, reload, onError }: { role: BrainRoleId; label: string; status: BrainStatus; reload: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [d, setD] = useState<BrainDraft>(() => draftOf(status.selection[role]));
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setD(draftOf(status.selection[role])), [status, role]);
  const set = (p: Partial<BrainDraft>) => setD((x) => ({ ...x, ...p }));
  const openai = status.presets["openai-compatible"];
  const cli = status.presets.cli;
  const preset = d.provider === "openai-compatible" ? openai.find((p) => p.id === d.preset) : undefined;
  const err = brainDraftError(d);
  const fail = (title: string, e: unknown) => (e instanceof AuthError ? onError(e) : toast(title, { tone: "error", body: e instanceof Error ? e.message : String(e) }));
  const save = async () => {
    setBusy(true);
    try {
      await api.brainUpdate({ [role]: brainSelectionOf(d) });
      toast(tt("me.brainChanged"), { tone: "success", body: `${label} — ${providerWord(d.provider)}` });
      reload();
    } catch (e) {
      fail(tt("me.brainChangeFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  const putKey = async () => {
    if (!preset) return;
    setBusy(true);
    try {
      await api.brainSetKey(preset.id, key);
      setKey("");
      toast(tt("me.keyPut"), { tone: "success", body: preset.label });
      reload();
    } catch (e) {
      fail(tt("me.keyPutFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="me-form" role="group" aria-label={label}>
      <p className="t-label">{label}</p>
      <ChoiceRow label={t("me.providerOf", { role: label })} value={d.provider} items={status.providers.map((p) => ({ id: p.id, label: providerWord(p.id) }))} onPick={(v) => set({ provider: v as BrainSelection["provider"], preset: "" })} />
      {d.provider === "openai-compatible" && (
        <>
          <ChoiceRow label={t("me.company")} value={d.preset} items={openai.map((p) => ({ id: p.id, label: p.label }))} onPick={(v) => set({ preset: v })} />
          {d.preset === "custom" && <Field label={t("me.customUrl")} value={d.baseUrl} onChange={(v) => set({ baseUrl: v })} note={t("me.customUrlNote")} />}
          <Field label={t("me.model")} value={d.model} onChange={(v) => set({ model: v })} note={preset?.modelExample ? t("me.modelExample", { example: preset.modelExample }) : undefined} />
          {preset && (
            <form
              className="me-form me-form--inline"
              onSubmit={(e) => {
                e.preventDefault();
                void putKey();
              }}
            >
              <Field label={t("me.keyLabel", { state: preset.keySet ? t("me.keySet") : t("me.keyNone") })} type="password" value={key} onChange={setKey} />
              <WordLink label={t("me.putKey")} onClick={() => void putKey()} disabled={busy || !key.trim()} />
            </form>
          )}
        </>
      )}
      {d.provider === "cli" && (
        <>
          <ChoiceRow label={t("me.cli")} value={d.preset} items={cli.map((p) => ({ id: p.id, label: p.id === "custom" || p.installed ? p.label : t("me.notInstalled", { label: p.label }) }))} onPick={(v) => set({ preset: v })} />
          {d.preset === "custom" && <Field label={t("me.command")} value={d.command} onChange={(v) => set({ command: v })} note={t("me.commandNote")} />}
          <Field label={t("me.modelOptional")} value={d.model} onChange={(v) => set({ model: v })} />
          {cli.find((p) => p.id === d.preset) && <p className="t-caption">{cli.find((p) => p.id === d.preset)!.note}</p>}
        </>
      )}
      {err && <p className="t-caption">{err}</p>}
      <WordLink label={busy ? t("me.saving") : t("me.useThis")} seal onClick={() => void save()} disabled={busy || !!err} />
    </div>
  );
}

function draftOf(s: BrainSelection): BrainDraft {
  return { provider: s.provider, preset: s.preset ?? "", model: s.model ?? "", baseUrl: s.baseUrl ?? "", command: (s.command ?? []).join(" ") };
}

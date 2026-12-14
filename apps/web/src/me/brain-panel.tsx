// 「두뇌」 줄의 펼친 자리(O-51 ①) — 역할(비서 대화·한 번 묻기)마다 모델 제공자를 고른다. 있는 부품(ChoiceRow·Field·WordLink·RowSay)만 쓴다.
// 열쇠는 입력칸에서 보내기만 하고 화면·상태에 남기지 않는다(보낸 뒤 칸을 비움). core 는 열쇠 값을 돌려주지 않는다(있음/없음만).
// 첫 실행 마법사·더 나은 모양은 ②(앱 안 설정)에서 — docs/open-items.md O-51 ①.
import { useEffect, useState } from "react";
import { api, AuthError, type BrainRoleId, type BrainSelection, type BrainStatus } from "../api.ts";
import { Field } from "../design/field.tsx";
import { WordLink } from "../design/words.tsx";
import { toast } from "../ui/toast.tsx";
import { ChoiceRow } from "./me.tsx";
import { brainDraftError, brainSelectionOf, type BrainDraft } from "./me-model.ts";
import { RowSay } from "./setting-row.tsx";

const PROVIDER_WORD: Record<BrainSelection["provider"], string> = { "claude-sdk": "Claude(지금)", "openai-compatible": "OpenAI 호환", cli: "CLI 에이전트" };

export function BrainPanel({ status, reload, onError }: { status: BrainStatus; reload: () => void; onError: (e: unknown) => void }) {
  return (
    <div className="me-link">
      <RowSay>OTTO 가 생각할 때 쓰는 모델이에요. 비서 대화와 한 번 묻기(요약·분류·번역)를 따로 고를 수 있어요.</RowSay>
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
      toast("두뇌를 바꿨어요", { tone: "success", body: `${label} — ${PROVIDER_WORD[d.provider]}` });
      reload();
    } catch (e) {
      fail("두뇌를 바꾸지 못했어요", e);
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
      toast("열쇠를 넣었어요", { tone: "success", body: preset.label });
      reload();
    } catch (e) {
      fail("열쇠를 넣지 못했어요", e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="me-form" role="group" aria-label={label}>
      <p className="t-label">{label}</p>
      <ChoiceRow label={`${label} 제공자`} value={d.provider} items={status.providers.map((p) => ({ id: p.id, label: PROVIDER_WORD[p.id] }))} onPick={(v) => set({ provider: v as BrainSelection["provider"], preset: "" })} />
      {d.provider === "openai-compatible" && (
        <>
          <ChoiceRow label="회사" value={d.preset} items={openai.map((p) => ({ id: p.id, label: p.label }))} onPick={(v) => set({ preset: v })} />
          {d.preset === "custom" && <Field label="주소(…/v1)" value={d.baseUrl} onChange={(v) => set({ baseUrl: v })} note="https:// 이거나 이 맥의 http://127.0.0.1" />}
          <Field label="모델" value={d.model} onChange={(v) => set({ model: v })} note={preset?.modelExample ? `예: ${preset.modelExample}(그 회사 문서에서 이름 확인)` : undefined} />
          {preset && (
            <form
              className="me-form me-form--inline"
              onSubmit={(e) => {
                e.preventDefault();
                void putKey();
              }}
            >
              <Field label={`열쇠 — ${preset.keySet ? "넣어 둠" : "없음"}`} type="password" value={key} onChange={setKey} />
              <WordLink label="열쇠 넣기" onClick={() => void putKey()} disabled={busy || !key.trim()} />
            </form>
          )}
        </>
      )}
      {d.provider === "cli" && (
        <>
          <ChoiceRow label="CLI" value={d.preset} items={cli.map((p) => ({ id: p.id, label: p.id === "custom" || p.installed ? p.label : `${p.label} — 설치 안 됨` }))} onPick={(v) => set({ preset: v })} />
          {d.preset === "custom" && <Field label="명령(빈칸으로 나눔)" value={d.command} onChange={(v) => set({ command: v })} note="지시와 묻는 글은 표준입력으로 넘어가요" />}
          <Field label="모델(비우면 그 CLI 기본)" value={d.model} onChange={(v) => set({ model: v })} />
          {cli.find((p) => p.id === d.preset) && <p className="t-caption">{cli.find((p) => p.id === d.preset)!.note}</p>}
        </>
      )}
      {err && <p className="t-caption">{err}</p>}
      <WordLink label={busy ? "저장하는 중…" : "이대로 쓰기"} seal onClick={() => void save()} disabled={busy || !!err} />
    </div>
  );
}

function draftOf(s: BrainSelection): BrainDraft {
  return { provider: s.provider, preset: s.preset ?? "", model: s.model ?? "", baseUrl: s.baseUrl ?? "", command: (s.command ?? []).join(" ") };
}

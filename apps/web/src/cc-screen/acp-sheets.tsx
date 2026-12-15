// ACP 세션(O-58 — Antigravity 등)의 모델·모드 시트. Claude 세션 시트(model-sheet·mode-sheet)와 같은 그릇(Sheet · ChoiceBody · MenuLine)에
// 그 에이전트가 session/new 에서 알린 목록을 그대로 줄로 놓는다. 고르면 core 가 relay 의 ACP 호스트로 session/set_model·set_mode 를 보낸다.
import { useEffect, useState } from "react";
import { agentSpec } from "@otto/shared/agents";
import { api, AuthError, type CcSession } from "../api.ts";
import { toast } from "../ui/index.ts";
import { Sheet } from "../design/index.ts";
import { ChoiceBody, MenuLine } from "./session-sheets.tsx";
import { modelBlock } from "./model-sheet.tsx";
import { modeBlock } from "./mode-sheet.tsx";
import { useT } from "../i18n.ts";

const agentName = (s: CcSession) => agentSpec(s.agent)?.short ?? s.agent ?? "";

/** 지금 모드 이름(모르면 id) */
export function acpModeName(s: Pick<CcSession, "acp">): string | null {
  const id = s.acp?.modeId;
  if (!id) return null;
  return s.acp?.modes.find((m) => m.id === id)?.name ?? id;
}

/** 모델 시트 안(시험이 그대로 그린다) */
export function AcpModelChoices({ s, busy = null, problem = null, onPick }: { s: CcSession; busy?: string | null; problem?: string | null; onPick: (id: string) => void }) {
  const t = useT();
  const block = modelBlock(s);
  const cur = s.acp?.modelId ?? null;
  return (
    <ChoiceBody label={t("session.modelSheetLabel")} note={t("session.acpModelNote", { agent: agentName(s) })} block={block} problem={problem} more={t("session.acpModelMore")}>
      {(s.acp?.models ?? []).map((m) => (
        <MenuLine key={m.id} label={m.name} current={m.id === cur} aside={busy === m.id ? t("session.modelSheetChanging") : undefined} disabled={!!block || !!busy || m.id === cur} onClick={() => onPick(m.id)} />
      ))}
    </ChoiceBody>
  );
}

export function AcpModelSheet({ open, s, onClose, onChanged, onError }: { open: boolean; s: CcSession; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) setProblem(null);
  }, [open]);
  const pick = async (id: string) => {
    if (busy || modelBlock(s)) return;
    setBusy(id);
    setProblem(null);
    try {
      const r = await api.ccAcpModel(s.host, s.sessionId, id);
      onClose();
      onChanged();
      toast(r.changed ? t("session.modelSheetChanged", { model: r.model }) : t("session.modelSheetAlready", { model: r.model }), { tone: "success", body: t("session.acpModelToastBody"), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={t("session.modelSheetEyebrow")} title={s.model ?? t("session.modelSheetTitle")} halfAt={0.68} within>
      <AcpModelChoices s={s} busy={busy} problem={problem} onPick={(id) => void pick(id)} />
    </Sheet>
  );
}

/** 모드 시트 안 */
export function AcpModeChoices({ s, busy = null, problem = null, onPick }: { s: CcSession; busy?: string | null; problem?: string | null; onPick: (id: string) => void }) {
  const t = useT();
  const block = modeBlock(s);
  const cur = s.acp?.modeId ?? null;
  return (
    <ChoiceBody label={t("session.acpModeLabel")} note={t("session.acpModeNote", { agent: agentName(s) })} block={block} problem={problem} more={t("session.acpModeMore")}>
      {(s.acp?.modes ?? []).map((m) => (
        <MenuLine key={m.id} label={m.name} hint={m.description} current={m.id === cur} aside={busy === m.id ? t("session.modeSheetChanging") : undefined} disabled={!!block || !!busy || m.id === cur} onClick={() => onPick(m.id)} />
      ))}
    </ChoiceBody>
  );
}

export function AcpModeSheet({ open, s, onClose, onChanged, onError }: { open: boolean; s: CcSession; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) setProblem(null);
  }, [open]);
  const pick = async (id: string) => {
    if (busy || modeBlock(s)) return;
    setBusy(id);
    setProblem(null);
    try {
      const r = await api.ccAcpMode(s.host, s.sessionId, id);
      const name = s.acp?.modes.find((m) => m.id === r.mode)?.name ?? r.mode;
      onClose();
      onChanged();
      toast(r.changed ? t("session.acpModeChanged", { mode: name }) : t("session.acpModeAlready", { mode: name }), { tone: "success", timeout: 3000 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={t("session.acpModeEyebrow")} title={acpModeName(s) ?? t("session.acpModeLabel")} halfAt={0.76} within>
      <AcpModeChoices s={s} busy={busy} problem={problem} onPick={(id) => void pick(id)} />
    </Sheet>
  );
}

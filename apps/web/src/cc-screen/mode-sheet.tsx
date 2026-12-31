// 코드 세션 권한 모드(2026-11-10 「세션의 오토모드 설정 기능 넣어줘.. 가끔 오토모드가 꺼지는 것 같아. 켜고 싶어」):
// 세션 머리 메타 줄에 지금 모드(화면 상태 줄 — 화면 읽기 live.mode, 5초마다·일할 땐 1.5초마다). auto 가 아니면 눈에 띄게(노랑) 「auto 꺼짐」.
// 누르면 이 시트 — 자동(auto)·수동·편집 자동 허용·계획. core POST /api/cc/sessions/:host/:id/mode → relay 가 Shift+Tab 을 그 모드가 될 때까지(@otto/shared cc-mode.ts).
// 「auto 인데도 묻는 때」 안내: 11-10 기록 조사(research/2026-11-10-auto-모드) — OTTO Bash 권한 카드가 auto 상태에서도 왔다(내장 안전 검사 등).
import { useEffect, useState } from "react";
import { SETTABLE_MODES, type PermissionMode, type SettableMode } from "@otto/shared/cc-mode";
import { api, AuthError, ConflictError, type CcSession } from "../api.ts";
import { toast } from "../ui/index.ts";
import { Sheet } from "../design/index.ts";
import { ChoiceBody, MenuLine } from "./session-sheets.tsx";
import { t, useT } from "../i18n.ts";

const MODE_HINT: Record<SettableMode, string> = {
  get auto() { return t("session.modeSheetHintAuto"); },
  get default() { return t("session.modeSheetHintDefault"); },
  get acceptEdits() { return t("session.modeSheetHintAcceptEdits"); },
  get plan() { return t("session.modeSheetHintPlan"); },
};

/** 모드 화면 이름(지금 언어) — 한국어는 @otto/shared cc-mode 의 화면 이름과 같은 글 */
export const modeName = (m: PermissionMode): string => t(`session.modeName_${m}`);

/** 머리에 보일 짧은 글: auto 면 「auto」, 아니면 「수동 · auto 꺼짐」 처럼 */
export function modeChipText(mode: PermissionMode): string {
  return mode === "auto" ? "auto" : t("session.modeSheetChipOff", { mode: modeName(mode) });
}

/** 지금 못 바꾸는 까닭(바꿀 수 있으면 null) — core setMode 와 같은 규칙(일하는 중에는 된다) + relay 끊김 */
export function modeBlock(s: Pick<CcSession, "state" | "viaHerdr" | "hostConnected"> & { agent?: string | undefined }): string | null {
  if (s.state === "ended") return t("session.modeSheetBlockEnded");
  if (!s.viaHerdr && !s.agent) return t("session.modeSheetBlockHerdr");
  if (!s.hostConnected) return t("session.modeSheetBlockRelay");
  if (s.state === "needs_attention") return t("session.modeSheetBlockAttention");
  return null;
}

export function ModeSheet({
  open,
  s,
  mode,
  onClose,
  onChanged,
  onError,
}: {
  open: boolean;
  s: CcSession;
  /** 화면 상태 줄에서 읽은 지금 모드(못 읽었으면 null) */
  mode: PermissionMode | null;
  onClose: () => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState<SettableMode | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** 이 세션에서는 다시 열어야 계획 모드로 갈 수 있다 */
  const [reopen, setReopen] = useState(false);
  useEffect(() => {
    if (!open) return;
    setProblem(null);
    setReopen(false);
  }, [open]);
  const block = modeBlock(s);
  const pick = async (m: SettableMode, again = false) => {
    if (busy || block) return;
    setBusy(m);
    setProblem(null);
    setReopen(false);
    try {
      const r = again ? await api.ccRestart(s.host, s.sessionId, "plan").then((x) => ({ mode: x.mode as PermissionMode | undefined, changed: true, note: x.note })) : await api.ccMode(s.host, s.sessionId, m);
      if (r.mode !== m) {
        setProblem(("note" in r && r.note) || t("session.modeSheetReopenOther"));
        return onChanged();
      }
      onClose();
      onChanged();
      toast(r.changed ? t("session.modeSheetChanged", { mode: modeName(r.mode) }) : t("session.modeSheetAlready", { mode: modeName(r.mode) }), { tone: "success", timeout: 3000 });
    } catch (e) {
      if (e instanceof ConflictError) setReopen(e.body.reopen === true);
      if (e instanceof AuthError) onError(e);
      else if (e instanceof ConflictError || e instanceof Error) setProblem(e.message);
      else setProblem(String(e));
      onChanged();
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={t("session.modeSheetEyebrow")} title={mode ? modeName(mode) : t("session.modeSheetLabel")} halfAt={0.76} within>
      <ModeChoices s={s} mode={mode} busy={busy} problem={problem} onPick={(m) => void pick(m)} onReopen={reopen ? () => void pick("plan", true) : undefined} />
    </Sheet>
  );
}

/** 권한 모드 시트 안(시험이 그대로 그린다): 넷, 지금 모드 줄은 「지금」으로 막힌다 */
export function ModeChoices({ s, mode, busy = null, problem = null, onPick, onReopen }: { s: CcSession; mode: PermissionMode | null; busy?: SettableMode | null; problem?: string | null; onPick: (m: SettableMode) => void; onReopen?: (() => void) | undefined }) {
  const t = useT();
  const block = modeBlock(s);
  return (
    <ChoiceBody
      label={t("session.modeSheetLabel")}
      note={mode ? t("session.modeSheetNote") : t("session.modeSheetNoteUnknown")}
      block={block}
      problem={problem}
      more={t("session.modeSheetMore")}
    >
      {SETTABLE_MODES.map((m) => (
        <MenuLine key={m} label={modeName(m)} hint={MODE_HINT[m]} current={mode === m} aside={busy === m ? t("session.modeSheetChanging") : undefined} disabled={!!block || !!busy || mode === m} onClick={() => onPick(m)} />
      ))}
      {onReopen && <MenuLine label={t("session.modeSheetReopen")} hint={t("session.modeSheetReopenHint")} disabled={!!block || !!busy} onClick={onReopen} />}
    </ChoiceBody>
  );
}

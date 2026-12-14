// 코드 세션 effort 바꾸기(2026-11-12 「세션 별로 effort 설정도 할 수 있게」): 세션 머리 메타 줄의 지금 effort 글자 → 이 시트.
// 그 세션만(그 모델의 기본값·새 세션은 그대로). core POST /api/cc/sessions/:host/:id/effort → relay 가 /effort 슬라이더에서 고르고 s(@otto/shared cc-effort.ts).
// 못 바꾸는 때는 모델과 같다(modelBlock — 일하는 중·답 기다림·보기 전용·relay 끊김).
import { useEffect, useState } from "react";
import { EFFORT_LABEL, EFFORT_LEVELS, type EffortLevel } from "@otto/shared/cc-effort";
import { api, AuthError, type CcSession } from "../api.ts";
import { toast } from "../ui/index.ts";
import { Sheet } from "../design/index.ts";
import { ChoiceBody, MenuLine } from "./session-sheets.tsx";
import { modelBlock } from "./model-sheet.tsx";
import { useT } from "../i18n.ts";

export function EffortSheet({ open, s, onClose, onChanged, onError }: { open: boolean; s: CcSession; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [busy, setBusy] = useState<EffortLevel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) setProblem(null);
  }, [open]);
  const block = effortBlock(s);
  const pick = async (l: EffortLevel) => {
    if (busy || block) return;
    setBusy(l);
    setProblem(null);
    try {
      const r = await api.ccEffort(s.host, s.sessionId, l);
      onClose();
      onChanged();
      toast(r.changed ? t("session.effortSheetChanged", { level: r.level }) : t("session.effortSheetAlready", { level: r.level }), { tone: "success", body: t("session.effortSheetToastBody"), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={s.model ? t("session.effortSheetEyebrowModel", { model: s.model }) : t("session.effortSheetEyebrow")} title={s.effort ?? "effort"} halfAt={0.8} within>
      <EffortChoices s={s} busy={busy} problem={problem} onPick={(l) => void pick(l)} />
    </Sheet>
  );
}

/** 지금 못 바꾸는 까닭 — 모델과 같은 규칙(일하는 중·답 기다림·보기 전용·relay 끊김) */
export function effortBlock(s: CcSession): string | null {
  return modelBlock(s);
}

/** effort 시트 안(시험이 그대로 그린다): 다섯 단계, 지금 단계 줄은 「지금」으로 막힌다 */
export function EffortChoices({ s, busy = null, problem = null, onPick }: { s: CcSession; busy?: EffortLevel | null; problem?: string | null; onPick: (l: EffortLevel) => void }) {
  const t = useT();
  const block = effortBlock(s);
  const now = s.effort ?? null;
  return (
    <ChoiceBody label="effort" note={t("session.effortSheetNote")} block={block} problem={problem} more={t("session.effortSheetMore")}>
      {EFFORT_LEVELS.map((l) => (
        <MenuLine key={l} label={EFFORT_LABEL[l]} hint={t(`session.effortHint_${l}`)} current={now === l} aside={busy === l ? t("session.effortSheetChanging") : undefined} disabled={!!block || !!busy || now === l} onClick={() => onPick(l)} />
      ))}
    </ChoiceBody>
  );
}

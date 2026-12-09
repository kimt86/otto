// 코드 세션 effort 바꾸기(2026-11-12 「세션 별로 effort 설정도 할 수 있게」): 세션 머리 메타 줄의 지금 effort 글자 → 이 시트.
// 그 세션만(그 모델의 기본값·새 세션은 그대로). core POST /api/cc/sessions/:host/:id/effort → relay 가 /effort 슬라이더에서 고르고 s(@otto/shared cc-effort.ts).
// 못 바꾸는 때는 모델과 같다(modelBlock — 일하는 중·답 기다림·보기 전용·opencode·relay 끊김).
import { useEffect, useState } from "react";
import { EFFORT_HINT, EFFORT_LABEL, EFFORT_LEVELS, type EffortLevel } from "@otto/shared/cc-effort";
import { api, AuthError, type CcSession } from "../api.ts";
import { toast } from "../ui/index.ts";
import { Sheet } from "../design/index.ts";
import { ChoiceBody, MenuLine } from "./session-sheets.tsx";
import { modelBlock } from "./model-sheet.tsx";

export function EffortSheet({ open, s, ocOn, onClose, onChanged, onError }: { open: boolean; s: CcSession; ocOn: boolean; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState<EffortLevel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) setProblem(null);
  }, [open]);
  const block = effortBlock(s, ocOn);
  const pick = async (l: EffortLevel) => {
    if (busy || block) return;
    setBusy(l);
    setProblem(null);
    try {
      const r = await api.ccEffort(s.host, s.sessionId, l);
      onClose();
      onChanged();
      toast(r.changed ? `effort 를 ${r.level} 로 바꿨습니다` : `이미 ${r.level} 입니다`, { tone: "success", body: "이 세션만 — 새 세션·모델 기본값은 그대로입니다.", timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={s.model ? `이 세션의 effort · ${s.model}` : "이 세션의 effort"} title={s.effort ?? "effort"} halfAt={0.8} within>
      <EffortChoices s={s} ocOn={ocOn} busy={busy} problem={problem} onPick={(l) => void pick(l)} />
    </Sheet>
  );
}

/** 지금 못 바꾸는 까닭 — 모델과 같은 규칙(일하는 중·답 기다림·보기 전용·opencode·relay 끊김) */
export function effortBlock(s: CcSession, ocOn: boolean): string | null {
  return modelBlock(s, ocOn)?.replace("모델을", "effort 를") ?? null;
}

/** effort 시트 안(시험이 그대로 그린다): 다섯 단계, 지금 단계 줄은 「지금」으로 막힌다 */
export function EffortChoices({ s, ocOn, busy = null, problem = null, onPick }: { s: CcSession; ocOn: boolean; busy?: EffortLevel | null; problem?: string | null; onPick: (l: EffortLevel) => void }) {
  const block = effortBlock(s, ocOn);
  const now = s.effort ?? null;
  return (
    <ChoiceBody label="effort" note="이 세션만 바뀌어요. 새 세션·모델 기본값은 그대로예요." block={block} problem={problem} more="높을수록 더 깊게 생각하고 토큰을 더 써요. 다음에 보내는 글부터 적용돼요.">
      {EFFORT_LEVELS.map((l) => (
        <MenuLine key={l} label={EFFORT_LABEL[l]} hint={EFFORT_HINT[l]} current={now === l} aside={busy === l ? "바꾸는 중" : undefined} disabled={!!block || !!busy || now === l} onClick={() => onPick(l)} />
      ))}
    </ChoiceBody>
  );
}

// 코드 세션 effort 바꾸기(2026-11-12 「세션 별로 effort 설정도 할 수 있게」): 세션 머리 메타 줄의 지금 effort 글자 → 이 시트.
// 그 세션만(그 모델의 기본값·새 세션은 그대로). core POST /api/cc/sessions/:host/:id/effort → relay 가 /effort 슬라이더에서 고르고 s(@otto/shared cc-effort.ts).
// 못 바꾸는 때는 모델과 같다(modelBlock — 일하는 중·답 기다림·보기 전용·opencode·relay 끊김).
import { useEffect, useState } from "react";
import { EFFORT_HINT, EFFORT_LABEL, EFFORT_LEVELS, type EffortLevel } from "@otto/shared/cc-effort";
import { api, AuthError, type CcSession } from "../api.ts";
import { Button, Callout, Icon, Sheet, SheetItem, toast } from "../ui/index.ts";
import { modelBlock } from "./model-sheet.tsx";

export function EffortSheet({ open, s, ocOn, onClose, onChanged, onError }: { open: boolean; s: CcSession; ocOn: boolean; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState<EffortLevel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) setProblem(null);
  }, [open]);
  const block = modelBlock(s, ocOn)?.replace("모델을", "effort 를") ?? null;
  const now = s.effort ?? null;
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
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title="effort 바꾸기"
      subtitle={`지금 ${now ?? "모름"}${s.model ? `, ${s.model}` : ""}, 이 세션만 바뀝니다(새 세션 기본값은 그대로).`}
      footer={
        <Button variant="ghost" onClick={onClose} disabled={!!busy}>
          닫기
        </Button>
      }
    >
      {block ? (
        <Callout tone="amber" icon="alert">
          {block}
        </Callout>
      ) : (
        <Callout icon="info">높을수록 더 깊게 생각하고 토큰을 더 씁니다. 다음에 보내는 글부터 적용됩니다.</Callout>
      )}
      <div className="ccs-model-list" role="group" aria-label="effort">
        {EFFORT_LEVELS.map((l) => (
          <SheetItem
            key={l}
            {...(now === l ? { icon: "check" as const } : busy === l ? { icon: "refresh" as const } : {})}
            label={now === l ? `${EFFORT_LABEL[l]}, 지금` : busy === l ? `${EFFORT_LABEL[l]}, 바꾸는 중…` : EFFORT_LABEL[l]}
            hint={EFFORT_HINT[l]}
            disabled={!!block || !!busy || now === l}
            onClick={() => void pick(l)}
          />
        ))}
      </div>
      {problem && (
        <p className="ccs-field__hint ccs-field__hint--bad" role="alert">
          {problem}
        </p>
      )}
    </Sheet>
  );
}

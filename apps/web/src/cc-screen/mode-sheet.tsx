// 코드 세션 권한 모드(2026-11-10 「세션의 오토모드 설정 기능 넣어줘.. 가끔 오토모드가 꺼지는 것 같아. 켜고 싶어」):
// 세션 머리 메타 줄에 지금 모드(화면 상태 줄 — 화면 읽기 live.mode, 5초마다·일할 땐 1.5초마다). auto 가 아니면 눈에 띄게(노랑) 「auto 꺼짐」.
// 누르면 이 시트 — 자동(auto)·수동·편집 자동 허용·계획. core POST /api/cc/sessions/:host/:id/mode → relay 가 Shift+Tab 을 그 모드가 될 때까지(@otto/shared cc-mode.ts).
// 「auto 인데도 묻는 때」 안내: 11-10 기록 조사(research/2026-11-10-auto-모드) — OTTO Bash 권한 카드가 auto 상태에서도 왔다(내장 안전 검사 등).
import { useEffect, useState } from "react";
import { MODE_LABEL, SETTABLE_MODES, type PermissionMode, type SettableMode } from "@otto/shared/cc-mode";
import { api, AuthError, ConflictError, type CcSession } from "../api.ts";
import { Button, Callout, Icon, Sheet, SheetItem, toast } from "../ui/index.ts";

const MODE_HINT: Record<SettableMode, string> = {
  auto: "안전 분류기가 보고 알아서 진행 — 위험한 것만 막거나 묻는다",
  default: "도구마다 묻는다(Claude Code 의 manual)",
  acceptEdits: "파일 고치기는 묻지 않고, 명령은 묻는다",
  plan: "고치지 않고 계획만 세운다",
};

/** 머리에 보일 짧은 글: auto 면 「auto」, 아니면 「수동 · auto 꺼짐」 처럼 */
export function modeChipText(mode: PermissionMode): string {
  return mode === "auto" ? "auto" : `${MODE_LABEL[mode]}(auto 꺼짐)`;
}

/** 지금 못 바꾸는 까닭(바꿀 수 있으면 null) — core setMode 와 같은 규칙(일하는 중에는 된다) + opencode·relay 끊김 */
export function modeBlock(s: Pick<CcSession, "state" | "viaHerdr" | "hostConnected">, ocOn: boolean): string | null {
  if (s.state === "ended") return "끝난 세션입니다.";
  if (ocOn) return "opencode 로 이어 하는 중이라 Claude Code 모드를 바꿀 수 없습니다.";
  if (!s.viaHerdr) return "herdr 밖에서 도는 세션이라 바꿀 수 없습니다(보기 전용).";
  if (!s.hostConnected) return "relay 연결이 끊겨 지금은 바꿀 수 없습니다.";
  if (s.state === "needs_attention") return "권한·질문에 답을 기다리는 중이라 지금은 바꿀 수 없습니다. 먼저 답하세요.";
  return null;
}

export function ModeSheet({
  open,
  s,
  mode,
  ocOn,
  onClose,
  onChanged,
  onError,
}: {
  open: boolean;
  s: CcSession;
  /** 화면 상태 줄에서 읽은 지금 모드(못 읽었으면 null) */
  mode: PermissionMode | null;
  ocOn: boolean;
  onClose: () => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const [busy, setBusy] = useState<SettableMode | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) setProblem(null);
  }, [open]);
  const block = modeBlock(s, ocOn);
  const pick = async (m: SettableMode) => {
    if (busy || block) return;
    setBusy(m);
    setProblem(null);
    try {
      const r = await api.ccMode(s.host, s.sessionId, m);
      onClose();
      onChanged();
      toast(r.changed ? `권한 모드를 ${MODE_LABEL[r.mode]}(으)로 바꿨습니다` : `이미 ${MODE_LABEL[r.mode]} 입니다`, { tone: "success", timeout: 3000 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else if (e instanceof ConflictError || e instanceof Error) setProblem(e.message);
      else setProblem(String(e));
      onChanged();
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title="권한 모드"
      subtitle={`지금 ${mode ? MODE_LABEL[mode] : "모름(화면을 아직 못 읽음)"}, 이 세션만 — 세션에 Shift+Tab 을 보내 바꿉니다.`}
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
        <Callout icon="info">
          auto 인데도 물을 때가 있습니다: Claude Code 의 내장 안전 검사(큰 지우기 등 사람만 승인)와, 안전 분류기가 연속 3번·한 세션 20번 막으면 잠시 묻기로 바뀌는 때(그때 승인하면 auto 로 돌아옴). 이럴 땐 모드는 그대로 auto 입니다.
        </Callout>
      )}
      <div className="ccs-model-list" role="group" aria-label="권한 모드">
        {SETTABLE_MODES.map((m) => (
          <SheetItem
            key={m}
            {...(mode === m ? { icon: "check" as const } : busy === m ? { icon: "refresh" as const } : {})}
            label={mode === m ? `${MODE_LABEL[m]}, 지금` : busy === m ? `${MODE_LABEL[m]}, 바꾸는 중…` : MODE_LABEL[m]}
            hint={MODE_HINT[m]}
            disabled={!!block || !!busy || mode === m}
            onClick={() => void pick(m)}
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

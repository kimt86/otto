// 말로 조작 켜기·끄기 단추(O-43 · O-46): 앱 전체를 조작하는 기능이라 어느 화면에서도 보이는 한 자리에 둔다.
//   넓은·중간 화면: 목차 단 맨 아래 묶음(「나와 OTTO」 줄 오른쪽) — 세션 화면에서도 목차 단은 늘 보인다.
//   폰(O-46): 늘 보이는 데스크 OTTO 줄 안 마이크 왼쪽(점만, 44×44 — compact). 데스크가 없는 세션 화면은 작성기 아래 「세션에게 ⇄ OTTO 에게」 줄 오른쪽 끝.
//   (옛 자리 — 오른쪽 위 상태 점 옆 fixed 알약 — 는 본문 글을 덮어서 걷었다.)
// 꼴: 아이콘이 아니라 점 + 낱말(design.md §2.6 — 아이콘 열넷 밖은 낱말). 받아쓰기 마이크(OTTO 줄·세션 줄)와 헷갈리지 않게.
//   꺼짐: ink-3 빈 고리 + 「말로 조작」. 켜짐: 인주 점(숨쉼) + 인주 「듣는 중」. compact 는 낱말 없이 고리·점만(이름은 aria-label).
// 말로 조작을 못 쓰는 브라우저(voiceMode.supported 거짓)에서는 그리지 않는다. 단축키 V(shell/keys.ts).
import { useSyncExternalStore } from "react";
import { toast } from "../ui/toast.tsx";
import { voiceMode, type VoicePhase } from "./voice-mode.ts";
import { t as tr, useT } from "../i18n.ts";
import { toggleVoiceMode } from "./voice-slip.tsx";

/** 단추 낱말·이름(순수) */
export function voiceToggleText(phase: VoicePhase): { word: string; label: string; on: boolean } {
  const on = phase !== "off";
  return {
    on,
    word: on ? (phase === "starting" ? tr("voice.toggleStarting") : tr("voice.toggleListening")) : tr("voice.toggleWord"),
    label: on ? tr("voice.toggleOff") : tr("voice.toggleOnLong"),
  };
}

/** 어디서나 켜고 끈다(단추·단축키). 못 쓰는 브라우저면 false */
export function toggleVoiceAnywhere(): boolean {
  if (!voiceMode.supported) return false;
  toggleVoiceMode((m) => toast(m));
  return true;
}

/** 모양만(시험이 그대로 그린다) */
export function VoiceToggleView({ phase, onToggle, keyHint = false, compact = false }: { phase: VoicePhase; onToggle: () => void; keyHint?: boolean; compact?: boolean }) {
  const t = voiceToggleText(phase);
  useT();
  const title = keyHint ? `${t.on ? tr("voice.toggleOff") : tr("voice.toggleOn")} (V)` : t.label;
  return (
    <button
      type="button"
      className={`voice-toggle${compact ? " voice-toggle--dot" : ""}${t.on ? " voice-toggle--on" : ""}`}
      data-phase={phase}
      aria-pressed={t.on}
      aria-label={t.label}
      title={title}
      disabled={phase === "stopping"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onToggle}
    >
      <span className="voice-toggle__dot" aria-hidden="true" />
      {!compact && <span className="voice-toggle__word">{t.word}</span>}
    </button>
  );
}

/** 지금 단계(데스크 자리표시가 「말로 조작 듣는 중」으로 바뀌는 데 쓴다) */
export function useVoicePhase(): VoicePhase {
  return useSyncExternalStore(voiceMode.subscribe, voiceMode.get, voiceMode.get).phase;
}

export function VoiceToggle({ keyHint = false, compact = false }: { keyHint?: boolean; compact?: boolean }) {
  const phase = useVoicePhase();
  if (!voiceMode.supported) return null;
  return <VoiceToggleView phase={phase} keyHint={keyHint} compact={compact} onToggle={() => void toggleVoiceAnywhere()} />;
}

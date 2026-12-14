// 음성 조작 모드 쪽지(O-37): 켜 둔 동안 화면에 떠 있다 — 인주 점(숨쉼) · 「말로 조작」 · 지금 들리는 말 또는 마지막 마디 · 「끄기」.
// 틀(App)을 건드리지 않게 처음 켤 때 .shell 안(없으면 body)에 제 뿌리를 만든다 — .shell 의 꼴(data-layout)·데스크 높이(--desk-h)를 따른다.
import { useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { api } from "../api.ts";
import { Icon } from "../design/icon.tsx";
import { sendLine } from "../shell/line-events.ts";
import { domEnv, handleUtterance } from "./act.ts";
import { voiceMode, type VoiceState } from "./voice-mode.ts";
import { t as tr, useT } from "../i18n.ts";
import "./voice.css";

/** 쪽지의 둘째 줄(순수): 말하는 중이면 그 글, 아니면 마지막 마디(한 일이 있으면 「→ 한 일」) */
export function slipLine(s: VoiceState): { text: string; kind: "live" | "heard" | "hint" } {
  if (s.live) return { text: s.live, kind: "live" };
  const last = s.recent[0];
  if (last) return { text: last.did ? `「${last.text}」 → ${last.did}` : `「${last.text}」`, kind: "heard" };
  return { text: s.phase === "starting" ? tr("voice.slipStarting") : tr("voice.slipHint"), kind: "hint" };
}

export function VoiceSlipView({ state, onStop }: { state: VoiceState; onStop: () => void }) {
  const t = useT();
  if (state.phase === "off") return null;
  const line = slipLine(state);
  return (
    <div className="voice-slip" role="status" aria-live="polite" data-phase={state.phase}>
      <span className="voice-slip__dot" aria-hidden="true" />
      <span className="voice-slip__text">
        <span className="t-ui voice-slip__title">{t("voice.slipTitle")}</span>
        <span className={`t-caption voice-slip__line voice-slip__line--${line.kind}`}>{line.text}</span>
      </span>
      <button type="button" className="voice-slip__stop" onClick={onStop} disabled={state.phase === "stopping"} aria-label={t("voice.toggleOff")} title={t("voice.slipOff")}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

function VoiceSlip() {
  const s = useSyncExternalStore(voiceMode.subscribe, voiceMode.get, voiceMode.get);
  return <VoiceSlipView state={s} onStop={() => voiceMode.stop()} />;
}

let root: Root | null = null;
let host: HTMLElement | null = null;

/** 쪽지 뿌리를 .shell 안에 둔다(틀이 다시 그려져 .shell 이 바뀌었으면 옮긴다) */
export function mountVoiceSlip(): void {
  const parent = document.querySelector<HTMLElement>(".shell") ?? document.body;
  if (host && host.parentElement === parent) return;
  if (!host) {
    host = document.createElement("div");
    host.className = "voice-slip-host";
  }
  parent.appendChild(host);
  if (!root) {
    root = createRoot(host);
    root.render(<VoiceSlip />);
  }
}

/** 모드를 켜고 쪽지를 띄운다 — 단추가 부른다. 말 한 마디는 act.ts 가 화면에 한다(V2) */
export function toggleVoiceMode(onError: (m: string) => void): void {
  mountVoiceSlip();
  const env = domEnv(() => voiceMode.stop(), api.voiceInterpret, (text) => sendLine(text));
  voiceMode.setHandler((text) => handleUtterance(text, env));
  const was = voiceMode.get().phase;
  voiceMode.toggle(onError);
  // 켤 때 core 의 열어 둔 모델 세션을 미리 띄운다(첫 물음이 프로세스 시작을 기다리지 않게 — V4)
  if (was === "off") void api.voiceWarm().catch(() => {});
}

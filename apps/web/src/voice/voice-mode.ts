// 음성 조작 모드(O-37, 2026-12-11 사용자 「음성으로만 오토를 조작할 수 있어」): 켜 둔 동안 이 기기 마이크로 계속 듣고, 말 한 마디씩 받는다.
//   - 듣기는 받아쓰기(dictate.ts)의 계속 듣기(keep)를 쓴다 — core 가 Soniox 말끝마다 { t: "utterance" } 를 보낸다.
//   - VOICE_IDLE_MS 동안 새 말이 없으면 저절로 끈다(Soniox 는 연결 길이로 과금).
//   - 받아쓰기는 한 번에 하나라서, 입력창 마이크를 누르면 이 모드는 꺼진다.
//   - 말로 답하지 않는다. 들은 말과 한 일을 떠 있는 쪽지(voice-slip.tsx)에 보여 준다.
//   - V1 은 듣기·보여 주기까지. 말을 화면 조작으로 바꾸는 것은 handler(V2~)가 맡는다.
import { dictation, type DictState } from "../dictate.ts";
import { micSupported } from "../phone-mic.ts";
import { t } from "../i18n.ts";

export const VOICE_OWNER = "voice-mode";
/** 이만큼 새 말이 없으면 끈다 */
export const VOICE_IDLE_MS = 3 * 60_000;
/** 쪽지에 남기는 최근 마디 수 */
export const RECENT_MAX = 3;

export type VoicePhase = "off" | "starting" | "listening" | "stopping";

export interface Heard {
  /** 마디 번호(한 일을 붙일 곳) */
  id: number;
  text: string;
  at: number;
  /** 한 일(V2~ handler 가 채움). 없으면 「들음」만 */
  did?: string;
}

export interface VoiceState {
  phase: VoicePhase;
  /** 지금 말하는 중인 글(아직 마디가 끝나지 않은 것) */
  live: string;
  /** 최근 마디(새것이 앞) */
  recent: Heard[];
  /** 마지막으로 꺼진 까닭(쪽지·알림용) */
  ended: "idle" | "error" | "user" | null;
}

/** 말 한 마디를 받아 한 일을 돌려준다(V2~). null 이면 한 일 없음 */
export type VoiceHandler = (text: string) => string | null | Promise<string | null>;

/** 받아쓰기 상태 → 모드 단계(순수) */
export function phaseOf(d: DictState): VoicePhase {
  if (d.kind === "off" || d.owner !== VOICE_OWNER) return "off";
  return d.kind === "starting" ? "starting" : d.kind === "on" ? "listening" : "stopping";
}

/**
 * 지금 말하는 중인 글(순수): 받아쓴 확정 글(final) 가운데 이미 마디로 받은 앞부분(cut)을 빼고 비확정 글을 잇는다.
 * 새 연결로 다시 붙으면 final 이 처음부터라 cut 보다 짧다 — 그때는 cut 을 0 으로 본다.
 */
export function liveText(final: string, partial: string, cut: number): { live: string; cut: number } {
  const c = final.length < cut ? 0 : cut;
  return { live: (final.slice(c) + partial).trim(), cut: c };
}

/** 최근 마디 목록에 하나를 앞에 넣는다(순수) */
export function pushRecent(list: Heard[], h: Heard): Heard[] {
  return [h, ...list].slice(0, RECENT_MAX);
}

type Listener = (s: VoiceState) => void;

class VoiceMode {
  private state: VoiceState = { phase: "off", live: "", recent: [], ended: null };
  private readonly listeners = new Set<Listener>();
  private handler: VoiceHandler | null = null;
  private final = "";
  private cut = 0;
  private endReason: VoiceState["ended"] = null;
  private seq = 0;

  constructor() {
    dictation.subscribe((d) => {
      const phase = phaseOf(d);
      if (phase === this.state.phase) return;
      if (phase === "off") this.set({ phase, live: "", ended: this.endReason ?? "user" });
      else this.set({ phase });
    });
  }

  get = (): VoiceState => this.state;
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private set(p: Partial<VoiceState>) {
    this.state = { ...this.state, ...p };
    for (const fn of this.listeners) fn(this.state);
  }

  get supported(): boolean {
    return micSupported();
  }

  /** 말 한 마디를 화면 조작으로 바꿀 것(V2~) */
  setHandler(h: VoiceHandler | null): void {
    this.handler = h;
  }

  start(onError?: (m: string) => void): void {
    if (this.state.phase !== "off") return;
    this.final = "";
    this.cut = 0;
    this.endReason = null;
    this.set({ live: "", recent: [], ended: null });
    void dictation.start(
      VOICE_OWNER,
      {
        onText: (final, partial) => {
          this.final = final;
          const r = liveText(final, partial, this.cut);
          this.cut = r.cut;
          if (r.live !== this.state.live) this.set({ live: r.live });
        },
        onUtterance: (text) => {
          this.cut = this.final.length;
          const id = ++this.seq;
          this.set({ live: "", recent: pushRecent(this.state.recent, { id, text, at: Date.now() }) });
          void this.handle(id, text);
        },
        onIdle: () => {
          this.endReason = "idle";
        },
        onError: (m) => {
          this.endReason = "error";
          onError?.(m);
        },
      },
      { keep: true, idleMs: VOICE_IDLE_MS },
    );
  }

  stop(): void {
    if (this.state.phase === "off") return;
    this.endReason = "user";
    dictation.stop();
  }

  toggle(onError?: (m: string) => void): void {
    if (this.state.phase === "off") this.start(onError);
    else this.stop();
  }

  /** 그 마디에 한 일을 붙인다 */
  private setDid(id: number, did: string) {
    this.set({ recent: this.state.recent.map((r) => (r.id === id ? { ...r, did } : r)) });
  }

  private async handle(id: number, text: string) {
    const h = this.handler;
    if (!h) return;
    let did: string | null = null;
    try {
      const r = h(text);
      // 모델에 묻는 동안(1~3초) 「알아보는 중」
      if (r instanceof Promise) this.setDid(id, t("voice.thinking"));
      did = await r;
    } catch {
      did = t("voice.notUnderstood");
    }
    if (did) this.setDid(id, did);
  }
}

export const voiceMode = new VoiceMode();

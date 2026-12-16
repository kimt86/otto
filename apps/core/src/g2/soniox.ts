// Soniox 실시간 받아쓰기(클라우드) — 상시 청취의 전사 1순위(사용자 2026-10-19, Omi 참고 설계 ②). 사양은 Soniox 공식 문서로 확인:
//   wss://stt-rt.soniox.com/transcribe-websocket, 연결 때 "Authorization: Bearer <키>"(설정 메시지의 api_key 는 2027-01-15 부터 401 — 넣지 않는다),
//   첫 메시지 = 설정 JSON, 그 뒤 소리(바이너리, pcm_s16le 16kHz 모노), 끝은 빈 프레임(""), {"type":"keepalive"} 는 20초 안에 한 번,
//   {"type":"finalize"} → <fin> 토큰. 말끝 알아채기(enable_endpoint_detection) → <end> 토큰. 응답 = {tokens:[{text,start_ms,end_ms,is_final,
//   speaker,language,confidence}], finished, error_code, error_message}.
//   요금은 "스트림 길이 전체" — 조용할 땐 연결을 닫는다(sonioxline.ts). language_hints 는 소문자 두 글자만(모르는 값이면 연결 뒤 400 — Omi 기록).
// 영→한 번역(2026-10-26 사용자 "추천대로", research/2026-10-26-soniox-번역/계획.md S-D1): 설정에 translation(한 방향, target ko)을 더하면
//   같은 응답에 번역 토큰(translation_status "translation")이 섞여 온다. 번역 토큰엔 시각이 없고 원문과 1:1 이 아니다.
//   실험 E(10-26): 번역 토큰은 모두 확정으로 왔고, 원문 확정 마디 바로 뒤·그 문장의 <end> 앞에 왔다(번역이 있는 71문장 모두).
//   → 원문 자막에서는 빼고(글자 하나도 안 섞이게), <end> 사이 번역 토큰을 그 문장의 번역으로 묶는다(TokenAssembler).
import { WebSocket } from "ws";

export const SONIOX_URL = "wss://stt-rt.soniox.com/transcribe-websocket";
/** 실시간 모델(2026-12-16 v5 → v6: v5 는 2027-02-01 종료, 설정·응답 모양은 같다) */
export const SONIOX_RT_MODEL = "stt-rt-v6";

export interface SonioxToken {
  text: string;
  start_ms?: number;
  end_ms?: number;
  is_final: boolean;
  speaker?: string;
  language?: string;
  confidence?: number;
  /** 번역을 켠 연결만: none(번역 안 함) / original(번역할 말한 글) / translation(번역문 — 시각 없음) */
  translation_status?: "none" | "original" | "translation";
  /** 번역 토큰의 원래 언어 */
  source_language?: string;
}

/** 번역문 토큰인가(원문 자막에 넣지 않는다) */
export const isTranslationToken = (t: SonioxToken) => t.translation_status === "translation";

export interface SonioxError {
  code?: number | undefined;
  message: string;
}

export interface SonioxStreamOptions {
  apiKey: string;
  model?: string;
  languageHints?: string[];
  diarization?: boolean;
  /** 한 방향 번역 대상 언어(예: "ko") — 없으면 번역을 켜지 않는다(연결을 열 때 정해진다) */
  translateTo?: string;
  url?: string;
  onTokens: (tokens: SonioxToken[]) => void;
  onError: (e: SonioxError) => void;
  /** 서버가 끝냄(finished) 또는 연결이 닫힘. code: WebSocket 닫힘 번호(소켓이 닫혀서 끝났을 때만) */
  onClose: (code?: number) => void;
  /** 시험용 */
  makeWs?: (url: string, headers: Record<string, string>) => WebSocket;
}

/** Soniox 연결 하나(한 번의 말 덩어리 ~ 몇 분). 열고, 소리 보내고, 끝낸다. */
export class SonioxStream {
  private ws: WebSocket | null = null;
  private closed = false;
  private readonly o: SonioxStreamOptions;

  constructor(o: SonioxStreamOptions) {
    this.o = o;
  }

  /** 연결하고 설정을 보낸다 — 열리면 resolve */
  open(): Promise<void> {
    const headers = { Authorization: `Bearer ${this.o.apiKey}` };
    const url = this.o.url ?? SONIOX_URL;
    const ws = this.o.makeWs ? this.o.makeWs(url, headers) : new WebSocket(url, { headers });
    this.ws = ws;
    return new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Soniox 연결 시간 초과")), 10_000); // i18n-ignore — 서버 기록
      ws.on("open", () => {
        clearTimeout(t);
        ws.send(
          JSON.stringify({
            model: this.o.model ?? SONIOX_RT_MODEL,
            audio_format: "pcm_s16le",
            sample_rate: 16_000,
            num_channels: 1,
            language_hints: this.o.languageHints ?? LANGUAGE_HINTS,
            enable_language_identification: true,
            enable_speaker_diarization: this.o.diarization ?? true,
            enable_endpoint_detection: true,
            ...(this.o.translateTo ? { translation: { type: "one_way", target_language: this.o.translateTo } } : {}),
          }),
        );
        resolve();
      });
      ws.on("error", (e: Error) => {
        clearTimeout(t);
        this.o.onError({ message: e.message });
        reject(e);
      });
    }).then(() => {
      ws.on("message", (d: Buffer) => {
        let m: { tokens?: SonioxToken[]; finished?: boolean; error_code?: number; error_message?: string };
        try {
          m = JSON.parse(String(d));
        } catch {
          return;
        }
        if (m.error_code !== undefined || m.error_message) this.o.onError({ code: m.error_code, message: m.error_message ?? "Soniox 오류" }); // i18n-ignore — 서버 기록
        if (m.tokens?.length) this.o.onTokens(m.tokens);
        if (m.finished) this.close();
      });
      ws.on("close", (code: number) => this.close(code));
    });
  }

  get isOpen(): boolean {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN && !this.closed;
  }

  /** s16le 소리 */
  send(pcm: Buffer): void {
    if (this.isOpen) this.ws!.send(pcm);
  }

  finalize(): void {
    if (this.isOpen) this.ws!.send(JSON.stringify({ type: "finalize" }));
  }

  keepalive(): void {
    if (this.isOpen) this.ws!.send(JSON.stringify({ type: "keepalive" }));
  }

  /** 소리 끝 — 서버가 남은 걸 확정하고 finished 로 닫는다 */
  end(): void {
    if (this.isOpen) this.ws!.send("");
  }

  close(code?: number): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws?.close();
    } catch {
      // 이미 닫힘
    }
    this.o.onClose(code);
  }
}

/** 끝난 문장 하나: 원문 토큰(번역 토큰은 뺌)과 그 문장에 붙은 Soniox 번역문 */
export interface Sentence {
  tokens: SonioxToken[];
  /** Soniox 번역문(번역을 안 켰거나 번역 안 한 말이면 "") */
  ko: string;
}

/**
 * 토큰 → 문장. 확정 토큰은 쌓고, 확정 안 된 토큰은 응답마다 새로 온 것으로 바꾼다(Soniox 는 응답마다 지금의 비확정 토큰 전부를 보낸다).
 * <end>(말끝)·<fin>(finalize 완료)에서 한 문장 확정. 말하는 사람이 바뀌어도 문장을 나눈다(자막 줄바꿈·화자별 저장 — 사용자 2026-10-19).
 * 번역 토큰은 원문과 따로 쌓아 지금 문장의 번역으로 붙인다 — 원문 쪽(문장 나누기·글·시각)은 번역을 켜기 전과 똑같다.
 * 붙일 문장이 없는 번역 토큰(문장 끝 뒤에 옴, 화자가 바뀌어 먼저 끝낸 문장의 것)은 다른 문장에 잘못 붙이지 않게 버리고 센다(dropped).
 */
export class TokenAssembler {
  private final: SonioxToken[] = [];
  private pending: SonioxToken[] = [];
  private finalKo: SonioxToken[] = [];
  private pendingKo: SonioxToken[] = [];
  /** 말하는 사람이 바뀌어 먼저 끝낸 문장의 화자(다음 말끝까지) */
  private splitSpeaker: string | undefined;
  /** 붙일 문장이 없어 버린 번역 글자 수(읽으면 0 으로) */
  private droppedChars = 0;

  /** 응답 하나 반영. 끝난 문장들(확정)을 돌려준다 */
  push(tokens: SonioxToken[]): Sentence[] {
    const done: Sentence[] = [];
    this.pending = [];
    this.pendingKo = [];
    for (const t of tokens) {
      if (isTranslationToken(t)) {
        this.translationToken(t);
        continue;
      }
      if (t.text === "<end>" || t.text === "<fin>") {
        if (this.final.length) done.push(this.close());
        else this.drop(this.finalKo);
        this.final = [];
        this.finalKo = [];
        this.splitSpeaker = undefined;
        continue;
      }
      if (t.is_final) {
        const prev = this.final.findLast((f) => f.speaker);
        if (prev && t.speaker && t.speaker !== prev.speaker) {
          done.push(this.close());
          this.final = [];
          this.finalKo = [];
          this.splitSpeaker = prev.speaker;
        }
        this.final.push(t);
      } else this.pending.push(t);
    }
    return done;
  }

  private translationToken(t: SonioxToken): void {
    const speaker = this.final.findLast((f) => f.speaker)?.speaker;
    // 붙일 원문이 아직 없거나, 화자가 바뀌어 먼저 끝낸 문장 사람의 번역이면 지금 문장의 번역이 아니다
    const stray = !this.final.length || (!!t.speaker && t.speaker === this.splitSpeaker && t.speaker !== speaker);
    if (stray) {
      if (t.is_final) this.droppedChars += t.text.length;
      return;
    }
    if (t.is_final) this.finalKo.push(t);
    else this.pendingKo.push(t);
  }

  private drop(ts: SonioxToken[]): void {
    for (const t of ts) this.droppedChars += t.text.length;
  }

  private close(): Sentence {
    return { tokens: this.final, ko: tokensText(this.finalKo) };
  }

  /** 아직 안 끝난 문장(확정 + 비확정) — 원문만 */
  get current(): SonioxToken[] {
    return [...this.final, ...this.pending];
  }

  /** 아직 안 끝난 문장의 번역(확정 + 비확정) */
  get currentKo(): string {
    return tokensText([...this.finalKo, ...this.pendingKo]);
  }

  /** 붙일 문장이 없어 버린 번역 글자 수(읽으면 0) */
  takeDropped(): number {
    const n = this.droppedChars;
    this.droppedChars = 0;
    return n;
  }

  /** 연결이 끊김: 쌓인 확정 토큰을 문장으로 */
  drain(): Sentence | null {
    const s = this.final.length ? this.close() : null;
    if (!s) this.drop(this.finalKo);
    this.final = [];
    this.pending = [];
    this.finalKo = [];
    this.pendingKo = [];
    this.splitSpeaker = undefined;
    return s;
  }
}

export const tokensText = (ts: SonioxToken[]) =>
  ts
    .map((t) => t.text)
    .join("")
    .trim();

/** 말하는 사람이 바뀌는 곳에서 줄을 바꾼 글(중간 자막 — 확정 전엔 한 문장에 여러 사람이 섞일 수 있다) */
export function speakerText(ts: SonioxToken[]): string {
  let out = "";
  let who: string | undefined;
  for (const t of ts) {
    if (t.speaker && who && t.speaker !== who) out = `${out.trimEnd()}\n${t.text.trimStart()}`;
    else out += t.text;
    if (t.speaker) who = t.speaker;
  }
  return out.trim();
}

/** 문장에서 가장 많이 말한 사람(화자 분리 결과) */
/**
 * Soniox 언어 힌트 기본값(연결에 languageHints 가 없을 때). 11-05 ko·en·ja(사용자 「일본어가 번역을 안 하더라」) →
 * 11-06 플러그인 설정에서 고름(languages.ts, 기본 ko·en — service.langs() 를 main.ts 가 연결마다 넘긴다). 힌트는 제한이 아니라 치우침.
 */
export const LANGUAGE_HINTS = ["ko", "en"];

export function mainSpeaker(ts: SonioxToken[]): string | undefined {
  const n = new Map<string, number>();
  for (const t of ts) if (t.speaker) n.set(t.speaker, (n.get(t.speaker) ?? 0) + t.text.length);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

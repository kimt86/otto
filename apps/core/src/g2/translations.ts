// 자막 → 번역 순서 맞추기(2026-10-26 Soniox 번역으로 — research/2026-10-26-soniox-번역/계획.md S-D1~S-D5).
//   - Soniox 자막: 번역은 Soniox 가 같은 연결로 준다(sonioxline.ts SonioxDraft — 자막과 따로 옴).
//       말하는 중 → "partial"(지금까지의 Soniox 번역), 문장 확정 → "quick"(그 문장의 Soniox 번역)을 먼저 보내고,
//       haiku 다듬기 → 코드 검사(checkTranslation)를 지나면 그것, 떨어지면 Soniox 번역을 "polished"(마지막)로.
//       Soniox 가 번역 토큰을 준 문장은 언어를 따지지 않는다(한국어 말 속 영어 문장도 옮김 — S-D2).
//       번역 토큰이 없는 문장은 한국어 말이므로 번역하지 않는다. 다만 영어 문장(isEnglish)인데 번역이 안 왔으면 haiku 가 대신 옮긴다.
//   - 다른 받아쓰기(Soniox 가 끊겨 Qwen3·whisper 로 넘어감 — S-D5): 확정 영어 문장만 haiku 가 직접 번역한다.
//       같은 장치(묻는 글·코드 검사) 아래에서 하고, 떨어지면 번역을 띄우지 않는다. 말하는 중 번역은 없다.
//   EXAONE(로컬 llama-server)은 부르지 않는다(S-D3).
// Translation 모양({id, at, ko, stage})은 그대로 — 플러그인은 바꾸지 않는다.
import type { Caption } from "./captions.ts";
import type { SonioxDraft } from "./sonioxline.ts";
import { checkTranslation, translatePrompt, type GuardReason } from "./translate.ts";
import { maskNumbers } from "../mask.ts";

/** 번역 켬/끔 설정 열쇠(kv). 값 "off" 만 끔 — 없으면 켬(frame 들은 것 회의 2: 번역은 항상 켬이 기본) */
export const TRANSLATE_KEY = "g2.translate";

/** 번역을 켰는가: 번역 엔진이 있고 설정이 "off" 가 아니면 켬(기본 켬). 설정 열쇠는 모모와 같아 이어받은 값이 그대로 읽힌다 */
export function translateEnabled(kv: string | null | undefined, available = true): boolean {
  return available && kv !== "off";
}

export interface Translation {
  /** 자막 번호(같은 말 덩어리) */
  id: number;
  at: string;
  ko: string;
  /** partial: 말하는 중 / quick: 확정 문장의 바로 번역 / polished: 다듬은 번역(마지막) */
  stage: "partial" | "quick" | "polished";
}

export interface TranslateEngines {
  /** haiku 한 번: 묻는 글(translatePrompt) → 모델 출력 그대로. 없으면 다듬기·대신 번역 없이 Soniox 번역만 */
  ask?: (prompt: string) => Promise<string>;
}

/** 코드 검사에서 떨어진 다듬기·대신 번역(기록용 — 글은 남기지 않고 길이·까닭만. 원문은 같은 자막 번호로 transcript 에 있다) */
export interface TranslateReject {
  id: number;
  at: string;
  mode: "polish" | "direct";
  reason: GuardReason;
  srcChars: number;
  draftChars: number;
  outChars: number;
}

/** 영어 문장인가: 한글이 없고, 글자의 대부분이 로마자 */
export function isEnglish(text: string): boolean {
  if (/[가-힣]/.test(text)) return false;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  return latin >= 3 && latin / Math.max(1, letters) > 0.8;
}

const ok = (t: string) => /[가-힣]/.test(t);
/** 띄울 글이 있나(글자·숫자가 하나라도 — 한글 없는 Soniox 번역 "T-u-m." 도) */
const shown = (t: string) => /[\p{L}\p{N}]/u.test(t);

/** Soniox 자막줄이 낸 자막인가(연결 번호가 있는 건 Soniox 자막뿐 — sonioxline.ts) */
const fromSoniox = (c: Caption) => c.stream !== undefined;

class Line {
  private readonly engines: TranslateEngines;
  private readonly emit: (t: Translation) => void;
  private readonly reject: ((r: TranslateReject) => void) | undefined;

  constructor(engines: TranslateEngines, emit: (t: Translation) => void, reject?: (r: TranslateReject) => void) {
    this.engines = engines;
    this.emit = emit;
    this.reject = reject;
  }

  /** 자막 — Soniox 자막의 번역은 soniox() 로 따로 온다. 여기선 다른 받아쓰기의 확정 영어 문장만 */
  handle(c: Caption): void {
    if (fromSoniox(c)) return;
    if (!c.final || !c.text || !isEnglish(c.text)) return;
    void this.direct(c.id, c.at, c.text);
  }

  /** Soniox 번역문 */
  soniox(d: SonioxDraft): void {
    if (!d.final) {
      if (shown(d.ko)) this.emit({ id: d.id, at: d.at, ko: d.ko, stage: "partial" });
      return;
    }
    if (ok(d.ko)) {
      this.emit({ id: d.id, at: d.at, ko: d.ko, stage: "quick" });
      void this.polish(d.id, d.at, d.text, d.ko);
    } else if (shown(d.ko)) {
      // 한글 없는 Soniox 번역(철자 "T-u-m." 을 그대로 둠 — 실험 E b2, 판정 「①이 나음」)도 그대로 띄운다(계획.md 「측정 SM 뒤」 3).
      // 다듬기는 하지 않는다 — 검사가 한글 없는 글을 늘 버리므로(no_korean) 부르면 haiku 한 번과 버림 기록만 남는다
      this.emit({ id: d.id, at: d.at, ko: d.ko, stage: "quick" });
      this.emit({ id: d.id, at: d.at, ko: d.ko, stage: "polished" });
    } else if (isEnglish(d.text)) void this.direct(d.id, d.at, d.text);
  }

  /** 다듬기: 검사를 지나면 다듬은 것, 아니면 Soniox 번역을 마지막으로 */
  private async polish(id: number, at: string, text: string, draft: string): Promise<void> {
    let last = draft;
    // 카드번호·주민번호가 든 문장은 모델에 다듬기를 맡기지 않는다(화면의 번역은 Soniox 것 그대로)
    if (this.engines.ask && maskNumbers(text) === text && maskNumbers(draft) === draft) {
      const raw = await this.engines.ask(translatePrompt(text, draft)).catch(() => "");
      const r = checkTranslation(raw, text, draft);
      if (r.ok) last = r.ko;
      else this.reject?.({ id, at, mode: "polish", reason: r.reason, srcChars: text.length, draftChars: draft.length, outChars: raw.length });
    }
    this.emit({ id, at, ko: last, stage: "polished" });
  }

  /** 대신 번역(haiku 직접): 검사를 지나야만 띄운다 */
  private async direct(id: number, at: string, raw0: string): Promise<void> {
    if (!this.engines.ask) return;
    const text = maskNumbers(raw0);
    const raw = await this.engines.ask(translatePrompt(text)).catch(() => "");
    const r = checkTranslation(raw, text);
    if (r.ok) this.emit({ id, at, ko: r.ko, stage: "polished" });
    else this.reject?.({ id, at, mode: "direct", reason: r.reason, srcChars: text.length, draftChars: 0, outChars: raw.length });
  }
}

/** 기기별 번역 줄 */
export class Translations {
  private readonly lines = new Map<string, Line>();
  private readonly engines: TranslateEngines;
  private readonly emit: (deviceId: string, t: Translation) => void;
  private readonly reject: ((deviceId: string, r: TranslateReject) => void) | undefined;

  constructor(engines: TranslateEngines, emit: (deviceId: string, t: Translation) => void, opts: { reject?: (deviceId: string, r: TranslateReject) => void } = {}) {
    this.engines = engines;
    this.emit = emit;
    this.reject = opts.reject;
  }

  private line(deviceId: string): Line {
    let l = this.lines.get(deviceId);
    if (!l) {
      const reject = this.reject;
      l = new Line(this.engines, (t) => this.emit(deviceId, t), reject ? (r) => reject(deviceId, r) : undefined);
      this.lines.set(deviceId, l);
    }
    return l;
  }

  handle(deviceId: string, c: Caption): void {
    this.line(deviceId).handle(c);
  }

  soniox(deviceId: string, d: SonioxDraft): void {
    this.line(deviceId).soniox(d);
  }
}

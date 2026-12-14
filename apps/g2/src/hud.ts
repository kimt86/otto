// 글라스 글 도우미: 연결 상태 한 토막, 칸 줄 수에 맞추기(글라스 글자 폭은 pretext 로 잰다).
// 0.2.0~ 그림(시계·날씨·배터리·전구)과 상태 줄은 버렸다(screen.ts — 고정 화면, 글 칸만). 자막 이어 붙이기는 0.2.8 에 0.1.26 것을 되살렸다.
import { measureTextWrap, getTextWidth } from "@evenrealities/pretext";
import { t } from "./i18n.ts";
import type { NowWeather, RainSpell } from "./screen.ts";

/** core 가 30초마다 바뀔 때 보내는 묶음(core g2/hud.ts Hud) 중 쓰는 것 — 옛 core 는 rain 이 없다. 옛 core 의 dust(미세먼지)는 0.3.3~ 안 쓴다 */
export interface Hud {
  rain?: RainSpell | null;
  /** 지금 날씨·오늘 최저/최고(core Weather) */
  weather?: NowWeather | null;
}

export interface Conn {
  link: "pair" | "connecting" | "ready" | "down";
  micOn: boolean;
  /** 마지막 왕복 시간(ms) */
  rttMs: number | null;
  /** 마지막 pong 뒤 지난 시간(ms) — 답이 끊겼는지 */
  pongAgeMs: number | null;
  /** 연결이 끊긴 동안 폰에 모아 둔 소리(ms) */
  bufferedMs: number;
  /** 마이크를 켠 뒤 글라스 소리가 마지막으로 들어온 뒤 지난 시간(ms) — 없으면 null */
  audioAgeMs: number | null;
  newer: boolean;
}

/**
 * 연결 상태 한 토막(짧게 — 2026-10-27 사용자): 좋으면 「●」 하나, 아니면 기호 + 두세 글자(◐ 느림·답 없음·소리 없음, ○ 끊김·연결 중).
 * 마이크 멈춤·벗음·케이스는 가운데 안내로 보이니 여기선 뺀다. 글라스 글꼴에 있는 기호만(✓✕☂ 는 없다 — pretext 로 확인).
 */
export function connText(c: Conn): string {
  if (c.link === "pair") return t("g2Hud.connPair");
  if (c.link === "connecting") return t("g2Hud.connConnecting");
  if (c.link === "down") return t("g2Hud.connDown");
  let s: string;
  if (c.pongAgeMs !== null && c.pongAgeMs > 25_000) s = t("g2Hud.connNoReply");
  else if (c.rttMs !== null && c.rttMs >= 800) s = t("g2Hud.connSlow");
  else if (c.micOn && c.audioAgeMs !== null && c.audioAgeMs > 5000) s = t("g2Hud.connNoAudio");
  else s = "●";
  if (c.newer) s += t("g2Hud.connNewer");
  return s;
}

/**
 * 띄어쓰기에서만 줄을 바꾼다고 칠 때의 줄 수. pretext 는 한글을 아무 데서나 끊는다고 세는데, 글라스에서 자막이 순간적으로
 * 한 줄 늘곤 했다(2026-10-19 사용자 "순간적으로 4줄") — 긴 어절이 통째로 다음 줄로 넘어가는 경우로 보고 둘 중 많은 쪽으로 센다.
 */
export function wordWrapLines(text: string, width: number): number {
  let n = 0;
  for (const para of text.split("\n")) {
    n++;
    let cur = 0;
    const space = getTextWidth(" ");
    for (const word of para.split(" ").filter(Boolean)) {
      const w = getTextWidth(word);
      if (w > width) {
        // 한 어절이 한 줄보다 길면 어쩔 수 없이 끊긴다
        if (cur > 0) n++;
        n += Math.ceil(w / width) - 1;
        cur = w % width;
        continue;
      }
      if (cur === 0) cur = w;
      else if (cur + space + w <= width) cur += space + w;
      else {
        n++;
        cur = w;
      }
    }
  }
  return n;
}

const lineCount = (t: string, width: number) => Math.max(measureTextWrap(t, width).lineCount, wordWrapLines(t, width));

/** 칸 줄 수에 맞춘다: 넘치면 앞을 잘라 최신 글이 보이게 */
export function fitLines(text: string, lines: number, width: number): string {
  if (lineCount(text, width) <= lines) return text;
  // 앞에서 몇 글자를 버릴지 이분 탐색
  let lo = 1;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lineCount(`…${text.slice(mid)}`, width) <= lines) hi = mid;
    else lo = mid + 1;
  }
  return `…${text.slice(lo).trimStart()}`;
}

/**
 * 자막 이어 붙이기(0.1.26 그대로 되살림, 0.2.8): 말하는 사람이 바뀌거나(화자 번호) 조용해서 연결이 새로 열렸으면(화자 번호가 새로 매겨진다)
 * 줄을 바꾸고, 아니면 띄어 쓴다(사용자 2026-10-19: "발화자가 다르면 줄바꿈"). 화자를 모르는 자막(맥북 받아쓰기)은 띄어 쓴다.
 */
export function joinCaptions(items: { text: string; speaker?: string | undefined; stream?: number | undefined }[], speakerBreak = true): string {
  let out = "";
  let prev: (typeof items)[number] | null = null;
  for (const c of items) {
    const t = c.text.trim();
    if (!t) continue;
    if (prev === null) out = t;
    else out += (speakerBreak && captionBreak(prev, c) ? "\n" : " ") + t;
    prev = c;
  }
  return out;
}

type Who = { speaker?: string | undefined; stream?: number | undefined };
/** 앞 자막 다음에 줄을 바꾸나(joinCaptions 규칙): 연결(stream)이 바뀌었거나 화자 번호가 바뀜. 모르는 쪽이 있으면 안 바꾼다 */
export function captionBreak(prev: Who, c: Who): boolean {
  const otherStream = prev.stream !== undefined && c.stream !== undefined && prev.stream !== c.stream;
  const otherSpeaker = !!prev.speaker && !!c.speaker && prev.speaker !== c.speaker;
  return otherStream || otherSpeaker;
}

/** 연결 상태가 좋을 때의 모양(●) — 빈 화면에선 이때 숨긴다 */
export const connHealthy = (conn: string) => conn === "●";

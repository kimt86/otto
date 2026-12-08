// 터미널 키 바이트(순수 함수). 키 줄 버튼과 Ctrl 조합에 쓴다.

/** Ctrl 을 누른 채 친 글자 → 제어 문자(Ctrl+C → \x03). 영문자·[ \ ] ^ _ 만. */
export function withCtrl(data: string): string {
  if (data.length !== 1) return data;
  const c = data.toUpperCase().charCodeAt(0);
  return c >= 0x40 && c <= 0x5f ? String.fromCharCode(c - 0x40) : data;
}

/** 키 버튼 → 터미널에 보낼 바이트 */
export const KEYS = {
  esc: "\x1b",
  tab: "\t",
  shiftTab: "\x1b[Z",
  ctrlC: "\x03",
  up: "\x1b[A",
  down: "\x1b[B",
  right: "\x1b[C",
  left: "\x1b[D",
  enter: "\r",
  backspace: "\x7f",
} as const;

// 터미널 크기 셈(순수 함수). xterm 의 크기는 늘 서버가 알려 준 값이고, 여기서는 이 화면에 들어갈 크기와 큰 화면을 줄일 글자 크기만 센다.
import type { TermSize } from "./socket.ts";

export const FONT_MIN = 9;
export const FONT_MAX = 22;
/** 다른 화면이 정한 큰 크기를 줄여 보일 때의 가장 작은 글자. 이보다 작으면 읽을 수 없다 — 넘치는 것은 밀어서 본다 */
export const READ_MIN = 11;
/** xterm 오른쪽 스크롤 막대 자리 */
export const BAR = 14;

export interface Cell {
  width: number;
  height: number;
}

/** 이 칸에 들어가는 크기. 칸이 아직 없으면(숨김) null */
export function fitSize(box: { width: number; height: number }, cell: Cell): TermSize | null {
  if (!(box.width > BAR && box.height > 0 && cell.width > 0 && cell.height > 0)) return null;
  const cols = Math.floor((box.width - BAR) / cell.width);
  const rows = Math.floor(box.height / cell.height);
  return { cols: Math.max(20, Math.min(500, cols)), rows: Math.max(5, Math.min(300, rows)) };
}

/** 다른 화면이 정한 크기를 이 칸에 다 보이려면 글자를 얼마로 하나(READ_MIN 아래로는 줄이지 않고, 넘치면 밀어서 본다. 사람이 더 작게 고른 글자는 그대로). cell 은 글자 크기 font 일 때의 칸 */
export function shrinkFont(box: { width: number; height: number }, cell: Cell, font: number, size: TermSize): number {
  const by = Math.min((box.width - BAR) / (size.cols * cell.width), box.height / (size.rows * cell.height));
  if (!(by < 1)) return font;
  return Math.max(Math.min(READ_MIN, font), Math.floor(font * by * 2) / 2);
}

export const sameSize = (a: TermSize | null, b: TermSize | null): boolean => !!a && !!b && a.cols === b.cols && a.rows === b.rows;

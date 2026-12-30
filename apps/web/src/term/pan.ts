// 넘치는 터미널을 미는 셈(순수 함수). 한 번 민 것은 가로나 세로 하나로만 간다 — 비스듬히 밀어도 둘이 섞이지 않는다.
// 세로는 두 겹이다: 화면(칸보다 큰 터미널의 아래·위)과 지난 줄. 올릴 때는 화면을 끝까지 올린 뒤 지난 줄, 내릴 때는 지난 줄을 다 내린 뒤 화면.

export type Axis = "x" | "y";

/** 손가락이 이만큼은 움직여야 방향을 정한다(px) */
export const LOCK_PX = 8;
export function axisOf(dx: number, dy: number, min = LOCK_PX): Axis | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < min) return null;
  return Math.abs(dx) > Math.abs(dy) ? "x" : "y";
}

/** 세로로 dy(아래로 +)만큼 민다. top/max = 화면을 민 자리와 끝, below = 지난 줄에서 맨 아래까지 남은 px. 돌려주는 것은 저마다 옮길 px */
export function splitY(dy: number, top: number, max: number, below: number): { screen: number; history: number } {
  if (dy < 0) {
    const screen = Math.max(dy, -top);
    return { screen, history: dy - screen };
  }
  const history = Math.min(dy, below);
  return { screen: Math.min(dy - history, Math.max(0, max - top)), history };
}

/** 커서가 보이는 가로 자리. 왼쪽 끝에서 보이면 왼쪽 끝에 붙는다 */
export function followX(cursor: number, cell: number, left: number, width: number): number {
  const at = cursor * cell;
  const room = Math.min(cell * 4, width / 4);
  if (at + room <= width) return 0;
  if (at < left + room) return Math.max(0, at - room);
  if (at + room > left + width) return at + room - width;
  return left;
}

// 사이를 재는 시계. Date.now 는 시계를 맞추면 뒤로 가기도 한다 — 그러면 「8ms 뒤」가 「30초 8ms 뒤」가 되어 화면이 멈춘다.
// 사이는 모두 이것으로 재고, Date.now 는 남에게 보이는 시각에만 쓴다.
export const mono = (): number => performance.now();
/** 기다릴 시간을 [0, max] 로 자른다 */
export const within = (ms: number, max: number): number => Math.min(max, Math.max(0, ms));
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

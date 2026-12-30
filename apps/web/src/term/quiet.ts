// 터미널이 되묻는 말에 이 화면은 답하지 않는다(O-120). 답은 지킴이가 한 번만 한다 — 화면이 여럿이면 답도 여럿이 되어 프로그램에 헛글자가 들어간다.
// 지킴이가 물음을 빼고 보내지만, 새는 것이 있어도 여기서 한 번 더 막는다. 클립보드에 쓰는 말(OSC 52)도 받지 않는다 — 원격 프로그램이 이 컴퓨터의 클립보드를 바꾸지 못하게.
import type { IFunctionIdentifier, Terminal } from "@xterm/xterm";

const CSI: IFunctionIdentifier[] = [
  { final: "c" }, // DA1
  { prefix: ">", final: "c" }, // DA2
  { prefix: "=", final: "c" }, // DA3
  { final: "n" }, // DSR
  { prefix: "?", final: "n" }, // DECDSR
  { intermediates: "$", final: "p" }, // DECRQM(ANSI)
  { prefix: "?", intermediates: "$", final: "p" }, // DECRQM(DEC)
  { prefix: ">", final: "q" }, // XTVERSION
];

/** 색을 묻는 OSC — 묻는 것만 삼키고, 색을 정하는 것은 xterm 이 하게 둔다 */
const OSC_COLOR = [4, 10, 11, 12];

export function quiet(t: Pick<Terminal, "parser">): void {
  for (const id of CSI) t.parser.registerCsiHandler(id, () => true);
  t.parser.registerDcsHandler({ intermediates: "$", final: "q" }, () => true); // DECRQSS
  for (const n of OSC_COLOR) t.parser.registerOscHandler(n, (data) => data.split(";").includes("?"));
  t.parser.registerOscHandler(52, () => true);
}

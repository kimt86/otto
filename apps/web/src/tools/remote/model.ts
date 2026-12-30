// 원격 접속(O-115) — 단축키 묶음과 화면 틀(호스트가 내는 화면)과 주고받는 말.
import type { RemoteMachine } from "../../api.ts";
import { TOOLS_HASH, toolHash } from "../../nav.ts";
import { t } from "../../i18n.ts";

export const REMOTE_ID = "remote";
export const remoteHash = `${TOOLS_HASH}/${REMOTE_ID}`;
export type RemoteView = "screen" | "ssh";
export const machineHash = (id: string, view: RemoteView) => toolHash(REMOTE_ID, id, view);

/** #/tools/remote/<맥>/<screen|ssh> */
export function viewOfPath(path: string[]): { id: string; view: RemoteView } | null {
  const [id, view] = path;
  return id && (view === "screen" || view === "ssh") ? { id, view } : null;
}

export interface RemoteKey {
  label: string;
  name: string;
  codes: string[];
}

/** 이 기기의 맥이 먼저 가로채서 웹 화면에 닿지 않는 단축키. 이름은 그릴 때 읽는다(언어가 바뀐다) */
export const remoteKeys = (): RemoteKey[] => [
  { label: "⌘Tab", name: t("tools.rmKeySwitch"), codes: ["MetaLeft", "Tab"] },
  { label: "⌘Space", name: t("tools.rmKeySearch"), codes: ["MetaLeft", "Space"] },
  { label: "⌃Space", name: t("tools.rmKeyLang"), codes: ["ControlLeft", "Space"] },
  { label: "⌃↑", name: t("tools.rmKeySpaces"), codes: ["ControlLeft", "ArrowUp"] },
  { label: "⌘`", name: t("tools.rmKeyWindow"), codes: ["MetaLeft", "Backquote"] },
  { label: "⌘W", name: t("tools.rmKeyClose"), codes: ["MetaLeft", "KeyW"] },
  { label: "⌘Q", name: t("tools.rmKeyQuit"), codes: ["MetaLeft", "KeyQ"] },
  { label: "⌘⇧5", name: t("tools.rmKeyShot"), codes: ["MetaLeft", "ShiftLeft", "Digit5"] },
];

export type ToFrame = { type: "keys"; codes: string[] } | { type: "focus" } | { type: "rightOption"; on: boolean };
export const toFrame = (m: ToFrame) => ({ otto: "remote", ...m });

/** 틀이 보낸 말 → 이어졌는지. 다른 출처·다른 창·모르는 꼴이면 null */
export function connectedFrom(e: { origin: string; source: unknown; data: unknown }, frame: unknown, screenUrl: string): boolean | null {
  if (!frame || e.source !== frame || e.origin !== screenUrl) return null;
  const d = e.data as { otto?: unknown; type?: unknown; connected?: unknown } | null;
  return d && typeof d === "object" && d.otto === "remote" && d.type === "state" && typeof d.connected === "boolean" ? d.connected : null;
}

export const machineState = (m: RemoteMachine): string => (!m.online ? t("tools.rmOff") : m.blocked ? t("tools.rmMcBlocked") : m.screen ? t("tools.rmReady") : m.screenUrl === null ? t("tools.rmMcOn") : t("tools.rmNoHost"));

export const factText = (ms: RemoteMachine[]): string =>
  ms.length ? t("tools.rmFact", { on: ms.filter((m) => m.online).length, screen: ms.filter((m) => m.screen).length }) : t("tools.rmNone");

const OPTION_KEY = "otto.remote.rightOption";
export function loadRightOption(): boolean {
  try {
    return localStorage.getItem(OPTION_KEY) !== "0";
  } catch {
    return true;
  }
}
export function saveRightOption(on: boolean): void {
  try {
    localStorage.setItem(OPTION_KEY, on ? "1" : "0");
  } catch {
    // 저장소를 못 쓰는 환경
  }
}

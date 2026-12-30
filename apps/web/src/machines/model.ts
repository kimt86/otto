// 기기(O-120) 화면의 셈 — 주소, 상태 낱말, 묶음, 찾기, 넣기 양식.
import { MACHINE_ID, MACHINE_SELF, type InstallFail, type InstallReason, type MachineFail, type MachineInput, type MachineReason, type MachineSources, type MachineState, type MachineView } from "@otto/shared/machines";
import type { CcSession } from "../api.ts";
import { t } from "../i18n.ts";
import { WORKSHOP_MACHINES_HASH } from "../nav.ts";

export type MachinesView = { kind: "list" } | { kind: "new"; from: string | null } | { kind: "detail" | "edit" | "ssh"; id: string } | { kind: "unknown" };

/** #/workshop/machines(/new(/<테일넷 이름>) · /<id>(/edit · /ssh)). path 는 machines 뒤의 조각 */
export function machinesView(path: readonly string[]): MachinesView {
  const [a, b] = path;
  if (!a) return { kind: "list" };
  if (a === "new" && path.length <= 2) return { kind: "new", from: b ?? null };
  if (a !== MACHINE_SELF && !MACHINE_ID.test(a)) return { kind: "unknown" };
  if (path.length === 1) return { kind: "detail", id: a };
  if (path.length === 2 && (b === "ssh" || (b === "edit" && a !== MACHINE_SELF))) return { kind: b, id: a };
  return { kind: "unknown" };
}
export const machineHash = (id: string, what?: "edit" | "ssh"): string => `${WORKSHOP_MACHINES_HASH}/${encodeURIComponent(id)}${what ? `/${what}` : ""}`;
export const newMachineHash = (tailnet?: string): string => `${WORKSHOP_MACHINES_HASH}/new${tailnet ? `/${encodeURIComponent(tailnet)}` : ""}`;

const STATE = { connected: "workshop.mcStConnected", connecting: "workshop.mcStConnecting", away: "workshop.mcStAway", blocked: "workshop.mcStBlocked", ready: "workshop.mcStReady", unchecked: "workshop.mcStUnchecked" } as const satisfies Record<MachineState, string>;
export const stateWord = (s: MachineState): string => t(STATE[s]);

const why = (r: MachineReason): string => t(`workshop.mcWhy_${r}`);
/** 막힌 까닭 한 줄. 경유에서 막혔으면 어느 기기인지도 */
export function failText(f: MachineFail, all: readonly Pick<MachineView, "id" | "name">[]): string {
  if (f.reason === "jump_failed" && f.via) return t("workshop.mcWhyVia", { name: all.find((m) => m.id === f.via)?.name ?? "?", why: why(f.viaReason ?? "other") });
  return f.reason === "other" && f.detail ? `${why("other")} ${f.detail}` : why(f.reason);
}
const inst = (r: InstallReason): string => t(`workshop.mcIw_${r}`);
/** 설치가 막힌 까닭과 할 일 */
export const blockText = inst;
/** 설치·올리기·지우기가 멈춘 까닭 */
export function installFailText(f: InstallFail, all: readonly Pick<MachineView, "id" | "name">[]): string {
  if (f.reason === "ssh" && f.ssh) return failText(f.ssh, all);
  if (f.reason === "sessions") return f.detail ? t("workshop.mcILive", { n: f.detail }) : t("workshop.mcILiveUnknown");
  return inst(f.reason);
}
/** 그 기기에서 사용자가 직접 칠 한 줄 */
export const blockCommand = (r: InstallReason): string | null => (r === "linger" ? "sudo loginctl enable-linger $USER" : r === "build_tools" ? "sudo apt install -y build-essential python3 npm" : r === "node_missing" || r === "node_old" ? "node --version" : null);

/** 이 까닭이면 열쇠를 등록하는 한 줄을 보인다 */
export const wantsKey = (f: MachineFail | null): boolean => f?.reason === "auth_denied";

/** 줄을 누르면 바로 셸로 가도 되는가. 막힌 기기는 까닭부터 보인다 */
export const opensShell = (m: Pick<MachineView, "state">): boolean => m.state !== "blocked";

/** 「계정@주소:포트」. 22 는 쓰지 않는다 */
export function doorText(m: Pick<MachineView, "address" | "port" | "user" | "auth">): string {
  if (m.auth.kind === "config") return `ssh ${m.auth.alias}`;
  return `${m.user}@${m.address.includes(":") ? `[${m.address}]` : m.address}${m.port === 22 ? "" : `:${m.port}`}`;
}

/** 그 기기에서 살아 있는 세션 수 */
export const sessionCount = (m: Pick<MachineView, "hosts">, sessions: readonly Pick<CcSession, "host" | "state">[]): number => sessions.filter((s) => s.state !== "ended" && m.hosts.includes(s.host)).length;

export interface MachineGroup {
  name: string;
  machines: MachineView[];
}
/** 이 맥이 맨 앞(묶음 이름 없음), 그다음 묶음마다. 묶지 않은 것은 끝에 */
export function groupMachines(all: readonly MachineView[], query = ""): { self: MachineView | null; groups: MachineGroup[] } {
  const q = query.trim().toLowerCase().normalize("NFC");
  const hit = all.filter((m) => !q || `${m.name} ${m.address} ${m.user} ${m.group} ${m.auth.kind === "config" ? m.auth.alias : ""}`.toLowerCase().normalize("NFC").includes(q));
  const by = new Map<string, MachineView[]>();
  for (const m of hit) if (!m.self) by.set(m.group, [...(by.get(m.group) ?? []), m]);
  const groups = [...by].map(([name, machines]) => ({ name, machines })).sort((a, b) => (a.name === "" ? 1 : b.name === "" ? -1 : a.name.localeCompare(b.name)));
  return { self: hit.find((m) => m.self) ?? null, groups };
}
export const groupNames = (all: readonly MachineView[]): string[] => [...new Set(all.map((m) => m.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));

/** 양식의 값. 포트는 치는 동안 글이다 */
export interface MachineForm {
  name: string;
  address: string;
  port: string;
  user: string;
  way: MachineInput["auth"]["kind"];
  /** 열쇠 파일 경로 */
  key: string;
  alias: string;
  group: string;
  jump: string;
}
export const emptyForm = (keys: MachineSources["keys"] = []): MachineForm => ({ name: "", address: "", port: "22", user: "", way: "key", key: keys[0]?.path ?? "", alias: "", group: "", jump: "" });
export const formOf = (m: MachineView): MachineForm => ({
  name: m.name,
  address: m.address,
  port: String(m.port),
  user: m.user,
  way: m.auth.kind,
  key: m.auth.kind === "key" ? m.auth.path : "",
  alias: m.auth.kind === "config" ? m.auth.alias : "",
  group: m.group,
  jump: m.jump ?? "",
});
export const pickTailnet = (f: MachineForm, x: MachineSources["tailnet"][number]): MachineForm => ({ ...f, name: x.name, address: x.address, port: "22", user: x.user, way: f.way === "config" ? "key" : f.way });
export const pickConfig = (f: MachineForm, x: MachineSources["config"][number]): MachineForm => ({ ...f, name: x.alias, address: x.address, port: String(x.port), user: x.user, way: "config", alias: x.alias, jump: "" });

export const inputOf = (f: MachineForm): MachineInput => ({
  name: f.name.trim(),
  address: f.address.trim(),
  port: /^\d+$/.test(f.port.trim()) ? Number(f.port.trim()) : 0,
  user: f.user.trim(),
  auth: f.way === "key" ? { kind: "key", path: f.key.trim() } : f.way === "config" ? { kind: "config", alias: f.alias } : { kind: "agent" },
  group: f.group.trim(),
  jump: f.way === "config" || !f.jump ? null : f.jump,
});

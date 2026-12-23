// 탭이 가리키는 화면과 탭의 묶음(O-85, 순수 함수).
//   screenKey — 같은 화면인가: 세션은 대화든 파일이든 하나, 가계부는 어느 달이든 하나. 이미 열린 화면은 새로 열지 않고 그 탭으로 간다(tab-nav.ts).
//   arrangeTabs — 같은 묶음을 붙여 세운다: 보통 화면 · 대시보드와 문서 · 프로젝트마다. 묶음의 차례는 처음 나온 탭의 차례라서 사용자가 옮길 수 있다.
//   저장하는 차례는 그대로 두고 그릴 때 세운다 — 세션이 어느 프로젝트인지는 나중에 읽히고 바뀌기도 한다.
import type { CcSession } from "../api.ts";
import { parseHash } from "../nav.ts";
import { sessionKey } from "../sessions.tsx";
import type { TabItem } from "./tabs.ts";
import { targetKey, targetOf, vaultView } from "./view-target.ts";

/** 주소 → 화면 하나를 가리키는 열쇠 */
export function screenKey(hash: string): string {
  const r = parseHash(hash).route;
  if (r.view === "session") return `session:${r.host}/${r.sessionId}`;
  if (vaultView(r)) return "vault";
  const target = targetOf(r);
  if (target) return targetKey(target);
  if (r.view === "tools") return `tools:${r.path[0] ?? ""}`;
  if (r.view !== "tab") return r.view;
  const sub = r.tab === "workshop" && r.path[0] !== "projects" ? (r.path[0] ?? "") : "";
  return `${r.tab}:${sub}`;
}

export interface TabGroup {
  key: string;
  /** 줄에 적을 이름(프로젝트·워크스페이스). 보통 화면과 대시보드 묶음은 없다 */
  label: string;
  /** 묶음 맨 앞에 서는 탭(프로젝트 화면) */
  lead: boolean;
}
export interface GroupData {
  sessions: readonly CcSession[];
  projects: readonly { id: string; name: string; sessions: readonly { host: string; sessionId: string }[] }[];
}

export function groupOf(hash: string, d: GroupData): TabGroup {
  const r = parseHash(hash).route;
  if (r.view === "session") {
    const key = `${r.host}/${r.sessionId}`;
    const p = d.projects.find((x) => x.sessions.some((s) => `${s.host}/${s.sessionId}` === key));
    if (p) return { key: `project:${p.id}`, label: p.name, lead: false };
    const w = d.sessions.find((x) => sessionKey(x) === key)?.workspace;
    return w ? { key: `workspace:${r.host}/${w}`, label: w, lead: false } : { key: `session:${key}`, label: "", lead: false };
  }
  const target = targetOf(r);
  if (target?.kind === "project") return { key: `project:${target.id}`, label: d.projects.find((x) => x.id === target.id)?.name ?? "", lead: true };
  const kept = vaultView(r) || (target && ["record", "page", "doc", "board"].includes(target.kind));
  return { key: kept ? "kept" : "screens", label: "", lead: false };
}

/** 같은 묶음끼리 붙인다. 묶음 안은 받은 차례(프로젝트 화면만 맨 앞) */
export function arrangeTabs<T extends Pick<TabItem, "hash">>(tabs: readonly T[], d: GroupData): T[] {
  const groups = new Map<string, { lead: T[]; rest: T[] }>();
  for (const x of tabs) {
    const g = groupOf(x.hash, d);
    if (!groups.has(g.key)) groups.set(g.key, { lead: [], rest: [] });
    groups.get(g.key)![g.lead ? "lead" : "rest"].push(x);
  }
  return [...groups.values()].flatMap((g) => [...g.lead, ...g.rest]);
}

/**
 * 탭을 to 자리에 놓는다. 제 묶음 안이면 그 탭만 옮기고, 밖이면 묶음이 통째로 그 자리의 묶음 앞(왼쪽으로 끌 때)·뒤(오른쪽)로 간다.
 * ids 는 묶어 세운 차례, keys 는 그 묶음 열쇠.
 */
export function placeTab(ids: readonly string[], keys: readonly string[], id: string, to: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0 || from === to || to < 0 || to >= ids.length) return [...ids];
  const mine = keys[from]!;
  if (keys[to] === mine) {
    const out = ids.filter((x) => x !== id);
    out.splice(to, 0, id);
    return out;
  }
  const block = ids.filter((_, i) => keys[i] === mine);
  const rest = ids.flatMap((x, i) => (keys[i] === mine ? [] : [{ x, key: keys[i]! }]));
  const at = to < from ? rest.findIndex((r) => r.key === keys[to]) : rest.findLastIndex((r) => r.key === keys[to]) + 1;
  const out = rest.map((r) => r.x);
  out.splice(at, 0, ...block);
  return out;
}

/** 줄에 그릴 묶음의 머리: 탭마다 「앞에 선을 긋나 · 이름을 적나」. 혼자인 탭끼리는 선이 없고, 프로젝트 화면이 있으면 그 탭이 이름이라 따로 적지 않는다 */
export function groupHeads(groups: readonly TabGroup[]): { rule: boolean; label: string }[] {
  const size = (key: string) => groups.filter((g) => g.key === key).length;
  return groups.map((g, i) => {
    const before = groups[i - 1];
    if (before?.key === g.key) return { rule: false, label: "" };
    const n = size(g.key);
    return { rule: !!before && (n > 1 || size(before.key) > 1), label: n > 1 && !g.lead ? g.label : "" };
  });
}

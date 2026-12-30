// 탭이 가리키는 화면과 탭의 묶음(O-85, 순수 함수).
//   screenKey — 같은 화면인가: 세션은 대화든 파일이든 하나, 가계부는 어느 달이든 하나. 이미 열린 화면은 새로 열지 않고 그 탭으로 간다(tab-nav.ts).
//   arrangeTabs — 같은 묶음을 붙여 세운다: 보통 화면 · 대시보드와 문서 · 프로젝트마다. 묶음의 차례는 처음 나온 탭의 차례라서 사용자가 옮길 수 있다.
//   저장하는 차례는 그대로 두고 그릴 때 세운다 — 세션이 어느 프로젝트인지는 나중에 읽히고 바뀌기도 한다.
import type { CcSession } from "../api.ts";
import { parseHash, TALK_HASH } from "../nav.ts";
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
  // 터미널·에이전트 칸은 칸마다 다른 화면이다
  if (r.tab === "workshop" && (r.path[0] === "term" || r.path[0] === "agent") && r.path[2]) return `term:${r.path[1]}/${r.path[2]}`;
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

/** 색실의 색(tabs.css 의 data-hue). 인주·솔·파랑은 상태의 색이라 쓰지 않는다 */
export const HUES = 4;

/** 줄에 그릴 꼴: hue 는 탭이 둘 이상인 프로젝트·워크스페이스 묶음의 색실(하나뿐이면 null), edge 는 묶음의 처음·끝, gap 은 앞을 띄우는 자리 */
export interface GroupShape {
  hue: number | null;
  edge: "first" | "mid" | "last" | null;
  gap: boolean;
}
export function groupShapes(groups: readonly TabGroup[]): GroupShape[] {
  const size = new Map<string, number>();
  for (const g of groups) size.set(g.key, (size.get(g.key) ?? 0) + 1);
  const many = (g: TabGroup | undefined) => !!g?.label && size.get(g.key)! > 1;
  // 색은 묶음 이름이 정한다 — 탭을 옮겨도 그대로다. 겹치면 다음 빈 색, 넷이 다 찼으면 제 색을 다시 쓴다
  const hues = new Map<string, number>();
  const used = new Set<number>();
  for (const key of [...size.keys()].filter((k) => many(groups.find((g) => g.key === k))).sort()) {
    const own = [...key].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 7) % HUES;
    const free = Array.from({ length: HUES }, (_, i) => (own + i) % HUES).find((h) => !used.has(h)) ?? own;
    used.add(free);
    hues.set(key, free);
  }
  // 탭 하나짜리 프로젝트·세션끼리는 띄우지 않는다
  const lone = (g: TabGroup) => !many(g) && g.key !== "screens" && g.key !== "kept";
  return groups.map((g, i) => {
    const before = groups[i - 1];
    const first = before?.key !== g.key;
    const last = groups[i + 1]?.key !== g.key;
    return {
      hue: hues.get(g.key) ?? null,
      edge: !many(g) ? null : first ? "first" : last ? "last" : "mid",
      gap: first && !!before && !(lone(g) && lone(before)),
    };
  });
}

/** 탭 이름을 묶음 이름과 나머지로 가른 것. hide 면 묶음 이름은 화면 읽기에만 남긴다 */
export interface NameParts {
  head: string;
  rest: string;
  hide: boolean;
}
/** 색실 묶음에서 되풀이되는 묶음 이름을 줄인다: 「pocoling-app · pocoling-lab」 → 「pocoling-app · lab」. 묶음 이름은 처음 한 번만 보인다 */
export function shortNames(names: readonly string[], groups: readonly TabGroup[], shapes: readonly GroupShape[]): NameParts[] {
  const shown = new Set<string>();
  return names.map((name, i) => {
    const { key, label } = groups[i]!;
    const whole = { head: "", rest: name, hide: false };
    if (shapes[i]!.hue === null) return whole;
    const same = name.toLowerCase().startsWith(label.toLowerCase());
    const cut = same ? /^[-_/:·\s]+(?=\S)/.exec(name.slice(label.length)) : null;
    if (same && (cut || name.length === label.length)) {
      const hide = shown.has(key);
      shown.add(key);
      if (cut) {
        const at = label.length + cut[0].length;
        return { head: name.slice(0, at), rest: name.slice(at), hide };
      }
    }
    return whole;
  });
}

/**
 * 저절로 닫을 겹친 탭(순수). 화면마다 하나만 남긴다 — 켜진 탭, 없으면 앞의 것.
 * pair 면 OTTO 탭을 켜 둔 동안 하나 더 남긴다: `+` 는 새 OTTO 탭을 열고 거기서 다른 화면으로 가는 길이라, 옮겨 간 뒤에 닫는다.
 */
export function extraTabs(tabs: readonly Pick<TabItem, "id" | "hash">[], active: string, pair: boolean): string[] {
  const on = tabs.find((x) => x.id === active);
  if (!on) return [];
  const kept = new Set(pair && on.hash === TALK_HASH ? [] : [screenKey(on.hash)]);
  return tabs.flatMap((x) => {
    if (x === on) return [];
    const key = screenKey(x.hash);
    if (kept.has(key)) return [x.id];
    kept.add(key);
    return [];
  });
}

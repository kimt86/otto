// 위쪽 탭(O-79 「브라우저 탭처럼」) — 탭 하나 = 번호 + 그 탭이 지금 보여 주는 주소. 목록은 core(kv otto.tabs)에 있어 기기·창이 같이 쓰고,
// 어느 탭이 켜졌는지는 창마다 다르다(sessionStorage, 새 창은 localStorage 의 마지막 것부터).
//   쓰기는 화면에 먼저 그리고 차례로 보낸다. 보내는 동안 온 목록은 버리고, 다 보낸 뒤의 목록을 쓴다 — 빠르게 눌러도 탭이 되돌아가지 않게.
//   화면과 이어 주는 일(주소가 바뀌면 켜진 탭에 적기 · 고르기 · 닫힌 뒤 옆 탭)은 tab-nav.ts.
import { useSyncExternalStore } from "react";
import { call } from "../api.ts";
import { t } from "../i18n.ts";
import { parseHash } from "../nav.ts";
import { rememberName, targetOf, vaultView } from "./view-target.ts";

export interface TabItem {
  id: string;
  hash: string;
  title: string;
  by: "me" | "otto";
  at: string;
  /** 프로젝트·주제 쪽·문서의 지금 이름(core 가 푼 것) */
  name: string | null;
}
type Got = { tabs: TabItem[] };
const post = (url: string, body: unknown) => call<Got>(url, { method: "POST", body: JSON.stringify(body) });

/** 기록 렌즈 이름(대화의 「무엇을 보며」에도 쓴다) */
const RECORD_NAME: Record<string, () => string> = {
  shelf: () => t("shell.tabRecords"),
  all: () => t("shell.recByDay"),
  topics: () => t("shell.recByTopic"),
  money: () => t("shell.recMoney"),
  body: () => t("shell.recBody"),
  food: () => t("shell.recFood"),
  words: () => t("shell.recWords"),
  read: () => t("shell.recRead"),
  place: () => t("shell.recPlace"),
  photo: () => t("shell.recPhoto"),
  vault: () => t("shell.recVault"),
};
export const recordName = (ref: string): string => RECORD_NAME[ref]?.() ?? t("shell.recCustom");

/** 탭에 적을 주소: 비밀 보관함은 첫 화면까지만(항목 번호를 보내지 않는다) */
export const storedHash = (hash: string): string => (vaultView(parseHash(hash).route) ? "#/records/vault" : hash);

/** 차례 하나 옮기기(순수) */
export function moveKey(keys: readonly string[], key: string, by: -1 | 1): string[] {
  const i = keys.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= keys.length) return [...keys];
  const out = [...keys];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}
/** 끌어다 놓기: from 을 to 자리로(순수) */
export function dropKey(keys: readonly string[], from: string, to: string): string[] {
  const j = keys.indexOf(to);
  if (from === to || j < 0 || !keys.includes(from)) return [...keys];
  const rest = keys.filter((k) => k !== from);
  rest.splice(j, 0, from);
  return rest;
}
/** 끄는 탭이 설 자리(순수). at: 끌기 전 칸들의 왼쪽·폭, i: 끄는 칸, dx: 끈 거리. 앞쪽 가장자리가 옆 탭의 가운데를 넘으면 자리를 바꾼다 */
export function dragIndex(at: readonly { left: number; width: number }[], i: number, dx: number): number {
  const me = at[i]!;
  let to = i;
  for (const [j, x] of at.entries()) {
    const mid = x.left + x.width / 2;
    if (j > i && me.left + me.width + dx > mid) to = Math.max(to, j);
    if (j < i && me.left + dx < mid) to = Math.min(to, j);
  }
  return to;
}
/** 켜진 탭이 닫혔을 때 켤 탭: 오른쪽 옆, 없으면 왼쪽 옆(순수). before 는 닫히기 전 차례 */
export function neighborTab(before: readonly string[], left: readonly string[], gone: string): string | null {
  const i = before.indexOf(gone);
  if (i < 0) return left[0] ?? null;
  return before.slice(i + 1).find((k) => left.includes(k)) ?? before.slice(0, i).findLast((k) => left.includes(k)) ?? null;
}

// ── 저장소 ─────────────────────────────

interface Store {
  /** 아직 한 번도 못 읽었으면 null */
  tabs: TabItem[] | null;
  active: string | null;
}
const ACTIVE_KEY = "otto.activeTab";
const readActive = (): string | null => {
  try {
    return sessionStorage.getItem(ACTIVE_KEY) ?? localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
};
let state: Store = { tabs: null, active: readActive() };
const subs = new Set<() => void>();
function put(next: Partial<Store>): void {
  state = { ...state, ...next };
  for (const x of next.tabs ?? []) {
    const target = x.name ? targetOf(parseHash(x.hash).route) : null;
    if (target) rememberName(target.kind, target.id, x.name!);
  }
  for (const f of subs) f();
}
export const tabStore = (): Store => state;
export function setActiveTab(id: string): void {
  try {
    sessionStorage.setItem(ACTIVE_KEY, id);
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    // 막힌 저장소 — 이번 실행 동안만
  }
  if (state.active !== id) put({ active: id });
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const useTabStore = (): Store => useSyncExternalStore(subscribe, tabStore, tabStore);

let sending = 0;
let round = 0;
let chain: Promise<unknown> = Promise.resolve();
export async function refreshTabs(): Promise<void> {
  if (sending) return;
  const mine = ++round;
  try {
    const r = await call<Got>("/api/tabs");
    if (!sending && mine === round) put({ tabs: r.tabs });
  } catch {
    // 끊김 — 다시 이어지면 읽는다
  }
}
/** 화면에 먼저 그리고 차례로 보낸다. 하나라도 실패하면 다 보낸 뒤 되읽고, 부른 쪽에 알린다 */
function send(local: TabItem[], run: () => Promise<Got>): Promise<void> {
  sending++;
  round++;
  put({ tabs: local });
  const mine = chain.then(run);
  chain = mine.then(
    (r) => {
      if (--sending === 0) put({ tabs: r.tabs });
    },
    () => {
      if (--sending === 0) return refreshTabs();
    },
  );
  return mine.then(() => {});
}

const list = () => state.tabs ?? [];
const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");

/** 새 탭(보던 화면은 그대로). after: 그 탭 바로 오른쪽 */
export function openTab(hash: string, o: { title?: string; after?: string | null } = {}): { id: string; done: Promise<void> } {
  const row: TabItem = { id: newId(), hash: storedHash(hash), title: o.title ?? "", by: "me", at: "", name: null };
  const next = [...list()];
  const i = next.findIndex((x) => x.id === o.after);
  next.splice(i < 0 ? next.length : i + 1, 0, row);
  return { id: row.id, done: send(next, () => post("/api/tabs", { id: row.id, hash: row.hash, title: row.title, after: o.after ?? null })) };
}
/** 그 탭이 보여 주는 화면이 바뀌었다 */
export function goTab(id: string, hash: string, title: string): Promise<void> {
  const h = storedHash(hash);
  return send(
    list().map((x) => (x.id === id ? { ...x, hash: h, title, name: x.hash === h ? x.name : null } : x)),
    () => post(`/api/tabs/${encodeURIComponent(id)}/go`, { hash: h, title }),
  );
}
export const closeTab = (id: string): Promise<void> => send(list().filter((x) => x.id !== id), () => call<Got>(`/api/tabs/${encodeURIComponent(id)}`, { method: "DELETE" }));
export function orderTabs(ids: string[]): Promise<void> {
  const by = new Map(list().map((x) => [x.id, x]));
  return send(ids.flatMap((k) => by.get(k) ?? []), () => post("/api/tabs/order", { ids }));
}

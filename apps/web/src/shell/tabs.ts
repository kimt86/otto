// 위쪽 탭(O-76)의 자료와 계산 — core GET·POST·DELETE /api/tabs. 목록은 하나(모듈 저장소)라 탭 줄·더하기 시트·문서의 「탭에 두기」가 같은 것을 본다.
// 바뀜은 SSE tabs.updated 로 온다(App → refreshTabs). 규칙(누가 닫을 수 있나 등)은 core screen/tabs.ts 가 정한다.
import { useSyncExternalStore } from "react";
import { call } from "../api.ts";
import { askingOf, type AskKinds, type AskTarget } from "../asking-model.ts";
import { t } from "../i18n.ts";
import { hashOfTarget, rememberName, type TargetKind } from "./view-target.ts";

export interface TabItem {
  key: string;
  kind: TargetKind;
  ref: string;
  by: "me" | "otto" | "auto";
  why: string;
  at: string;
  name: string | null;
}

export const tabsApi = {
  list: () => call<{ tabs: TabItem[] }>("/api/tabs"),
  add: (kind: TargetKind, ref: string) => call<{ key: string; tabs: TabItem[] }>("/api/tabs", { method: "POST", body: JSON.stringify({ kind, ref }) }),
  close: (key: string) => call<{ tabs: TabItem[] }>(`/api/tabs/${encodeURIComponent(key)}`, { method: "DELETE" }),
  order: (keys: string[]) => call<{ tabs: TabItem[] }>("/api/tabs/order", { method: "POST", body: JSON.stringify({ keys }) }),
};

/** 기록 탭·왼쪽 단 이름(화면 낱말) */
const RECORD_NAME: Record<string, () => string> = {
  all: () => t("shell.recByDate"),
  topics: () => t("shell.recByTopic"),
  money: () => t("shell.recMoney"),
  body: () => t("shell.recBody"),
  food: () => t("shell.recFood"),
  words: () => t("shell.recWords"),
  read: () => t("shell.recRead"),
  place: () => t("shell.recPlace"),
  photo: () => t("shell.recPhoto"),
};
export const RECORD_REFS = Object.keys(RECORD_NAME);
export const recordName = (ref: string): string => RECORD_NAME[ref]?.() ?? t("shell.recCustom");

export function tabName(x: Pick<TabItem, "kind" | "ref" | "name">): string {
  if (x.kind === "today") return t("shell.tabToday");
  if (x.kind === "plan") return t("shell.tabPlan");
  if (x.kind === "record") return recordName(x.ref);
  return x.name ?? x.ref;
}
export const tabHref = (x: Pick<TabItem, "kind" | "ref">): string => hashOfTarget(x.kind, x.ref);

/** 까닭 한 줄: 저절로 올린 것은 화면 언어로, OTTO 가 올린 것은 OTTO 가 쓴 말 그대로 */
export const tabWhy = (x: Pick<TabItem, "by" | "why">): string => (x.by === "me" ? "" : x.by === "auto" ? t("shell.tabAutoWhy") : x.why);

/** 기다리는 질문·승인 수: 프로젝트의 세션마다 하나(순수) */
export const waitingIn = (sessions: readonly AskTarget[], kinds: AskKinds): number => sessions.filter((s) => askingOf(s, kinds)).length;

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

// ── 저장소 ─────────────────────────────

const EMPTY: TabItem[] = [];
let tabs: TabItem[] = EMPTY;
const subs = new Set<() => void>();
export function setTabs(next: TabItem[]): void {
  tabs = next;
  for (const x of next) if (x.name) rememberName(x.kind, x.ref, x.name);
  for (const f of subs) f();
}
export const refreshTabs = (): Promise<void> => tabsApi.list().then((r) => setTabs(r.tabs), () => {});
export async function addTab(kind: TargetKind, ref: string): Promise<void> {
  setTabs((await tabsApi.add(kind, ref)).tabs);
}
/** 바로 빼고 보낸다(실패하면 되읽는다) */
export async function closeTab(key: string): Promise<void> {
  setTabs(tabs.filter((x) => x.key !== key));
  try {
    setTabs((await tabsApi.close(key)).tabs);
  } catch (e) {
    await refreshTabs();
    throw e;
  }
}
export async function orderTabs(keys: string[]): Promise<void> {
  const by = new Map(tabs.map((x) => [x.key, x]));
  setTabs(keys.flatMap((k) => by.get(k) ?? []));
  try {
    setTabs((await tabsApi.order(keys)).tabs);
  } catch (e) {
    await refreshTabs();
    throw e;
  }
}
export const useTabs = (): TabItem[] =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => tabs,
    () => tabs,
  );

// ── 최근에 본 것(더하기 시트의 「최근」) ─────────────────────────────

export const TAB_RECENT_KEY = "otto.tabRecent";
type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
export function recentTargets(s: Store | null = store()): string[] {
  try {
    const v = JSON.parse(s?.getItem(TAB_RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}
export function pushTarget(key: string, s: Store | null = store()): void {
  try {
    s?.setItem(TAB_RECENT_KEY, JSON.stringify([key, ...recentTargets(s).filter((x) => x !== key)].slice(0, 12)));
  } catch {
    // 막힌 저장소
  }
}

// 위쪽 탭(O-77 「하나의 OTTO」) — kv 한 열쇠에 탭 목록과 「사용자가 닫은 탭」을 둔다. DB 표는 없다.
//   - 탭: 누가 올렸나(me 사용자 · otto 도구 · auto 코드가 고른 가장 활발한 프로젝트), 까닭 한 줄, 올린 시각.
//   - 이름은 저장하지 않는다. 읽을 때 대상에서 풀고(프로젝트 이름 바뀜·쪽 합침), 없어진 대상은 빼고 준다.
//   - 규칙: OTTO·코드는 사용자가 더한 탭을 못 닫는다. 사용자가 닫은 탭은 REVIVE_MS 동안 스스로 되살리지 못한다
//     (사용자가 닫은 뒤에 대화에서 달라고 하면 된다 — 도구가 그 말의 시각을 확인한다). OTTO 가 올린 탭은 OTTO_MAX 개까지.
//   - 비밀 보관함은 탭이 될 수 없다.
import type { EventBus } from "../events/bus.ts";

export const TAB_KINDS = ["project", "record", "page", "doc", "today", "plan"] as const;
export type TabKind = (typeof TAB_KINDS)[number];
export type TabBy = "me" | "otto" | "auto";

export interface TabRow {
  key: string;
  kind: TabKind;
  ref: string;
  by: TabBy;
  why: string;
  at: string;
}
export interface TabView extends TabRow {
  /** 대상 이름. 기록·오늘·계획은 null — 화면이 제 낱말로 그린다 */
  name: string | null;
}
interface TabState {
  tabs: TabRow[];
  closed: { key: string; at: string }[];
}

export const TABS_KEY = "otto.tabs";
export const TABS_EVENT = "tabs.updated";
/** OTTO(도구·코드)가 올려 둘 수 있는 탭 수 */
export const OTTO_MAX = 4;
/** 탭 모두 */
export const TABS_MAX = 24;
/** 사용자가 닫은 탭을 OTTO 가 스스로 되살리지 못하는 동안 */
export const REVIVE_MS = 7 * 86_400_000;
/** 저절로 올린 프로젝트를 다른 것으로 바꾸기 전에 기다리는 조용함 */
export const AUTO_QUIET_MS = 6 * 3600_000;
/** 이 안에 움직인 프로젝트만 저절로 올린다 */
export const AUTO_FRESH_MS = 3 * 3600_000;
export const WHY_MAX = 80;

/** 기록 탭이 가리킬 수 있는 곳: 날짜로 보기(all) · 주제로 보기(topics) · 렌즈 · 내가 만든 기록 앱. 비밀 보관함은 없다 */
export const RECORD_REFS: Readonly<Record<string, string>> = {
  all: "날짜로 보기", // i18n-ignore — 모델이 읽는 이름(화면은 웹이 제 낱말로)
  topics: "주제로 보기", // i18n-ignore
  money: "가계부", // i18n-ignore
  body: "운동", // i18n-ignore
  food: "식사", // i18n-ignore
  words: "일기", // i18n-ignore
  read: "독서", // i18n-ignore
  place: "여행", // i18n-ignore
  photo: "사진", // i18n-ignore
};
const CUSTOM_REF = /^custom-\d{1,9}$/;
export const recordRefOk = (ref: string) => Object.hasOwn(RECORD_REFS, ref) || CUSTOM_REF.test(ref);

export type TabErrorCode = "bad_target" | "not_found" | "full" | "otto_full" | "closed_by_user" | "not_yours" | "vault";
export class TabError extends Error {
  readonly code: TabErrorCode;
  constructor(code: TabErrorCode) {
    super(code);
    this.code = code;
  }
}

/** 대상 이름 풀기. undefined 면 없는 대상 */
export interface TabNames {
  project(id: string): string | undefined;
  page(id: string): string | undefined;
  doc(id: string): string | undefined;
}

export const tabKey = (kind: TabKind, ref: string) => `${kind}:${ref}`;
/** 한 줄로 다듬기(꺾쇠·줄바꿈 없이) */
export const oneLine = (s: string, n: number) => s.replace(/[<>\r\n\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

export interface TabsDeps {
  repo: { getKv(k: string): string | undefined; setKv(k: string, v: string): void };
  bus: Pick<EventBus, "publish">;
  names: TabNames;
  now?: () => number;
}

export interface AutoCandidate {
  id: string;
  lastAt: number | null;
  /** 지금 움직이거나 답을 기다리는 세션 수 */
  busy: number;
}

export class TabStore {
  private readonly d: TabsDeps;
  constructor(d: TabsDeps) {
    this.d = d;
  }
  private now(): number {
    return this.d.now?.() ?? Date.now();
  }

  private read(): TabState {
    try {
      const v = JSON.parse(this.d.repo.getKv(TABS_KEY) ?? "null") as Partial<TabState> | null;
      const tabs = (Array.isArray(v?.tabs) ? v.tabs : []).filter((t) => t && TAB_KINDS.includes(t.kind) && typeof t.ref === "string" && t.key === tabKey(t.kind, t.ref));
      const closed = (Array.isArray(v?.closed) ? v.closed : []).filter((c) => c && typeof c.key === "string" && typeof c.at === "string");
      return { tabs, closed };
    } catch {
      return { tabs: [], closed: [] };
    }
  }

  private write(s: TabState, why: string, key: string | null, by: TabBy): void {
    const cut = this.now() - REVIVE_MS;
    const closed = s.closed.filter((c) => Date.parse(c.at) > cut).slice(-100);
    this.d.repo.setKv(TABS_KEY, JSON.stringify({ tabs: s.tabs, closed }));
    this.d.bus.publish(TABS_EVENT, { why, key, by });
  }

  /** 종류와 대상을 확인해 바른 열쇠로. 없는 대상·보관함은 던진다 */
  private target(kind: TabKind, ref: string): { key: string; ref: string } {
    if (/vault/i.test(ref)) throw new TabError("vault");
    if (kind === "today" || kind === "plan") return { key: tabKey(kind, kind), ref: kind };
    if (kind === "record") {
      if (!recordRefOk(ref)) throw new TabError("bad_target");
      return { key: tabKey(kind, ref), ref };
    }
    if (this.nameOf(kind, ref) === undefined) throw new TabError("not_found");
    return { key: tabKey(kind, ref), ref };
  }

  private nameOf(kind: TabKind, ref: string): string | null | undefined {
    if (kind === "project") return this.d.names.project(ref);
    if (kind === "page") return this.d.names.page(ref);
    if (kind === "doc") return this.d.names.doc(ref);
    return null;
  }

  /** 보일 탭(없어진 대상은 뺀다) */
  list(): TabView[] {
    return this.read().tabs.flatMap((t) => {
      const name = this.nameOf(t.kind, t.ref);
      return name === undefined ? [] : [{ ...t, name }];
    });
  }

  /** 사용자가 이 탭을 닫은 시각(되살리지 못하는 동안만) */
  closedAt(kind: TabKind, ref: string): string | null {
    const key = tabKey(kind, kind === "today" || kind === "plan" ? kind : ref);
    const c = this.read().closed.find((x) => x.key === key);
    return c && Date.parse(c.at) > this.now() - REVIVE_MS ? c.at : null;
  }

  /** 사용자가 더한다. OTTO 가 올린 탭을 다시 더하면 사용자 것이 된다 */
  addByUser(kind: TabKind, ref: string): string {
    const t = this.target(kind, ref);
    const s = this.read();
    const had = s.tabs.find((x) => x.key === t.key);
    if (!had && this.list().length >= TABS_MAX) throw new TabError("full");
    const row: TabRow = { key: t.key, kind, ref: t.ref, by: "me", why: "", at: had?.at ?? this.iso() };
    s.tabs = had ? s.tabs.map((x) => (x.key === t.key ? row : x)) : [...s.tabs, row];
    s.closed = s.closed.filter((c) => c.key !== t.key);
    this.write(s, "open", t.key, "me");
    return t.key;
  }

  /** 사용자가 닫는다. 닫은 것을 적어 OTTO 가 바로 되살리지 못하게 한다 */
  closeByUser(key: string): boolean {
    const s = this.read();
    if (!s.tabs.some((x) => x.key === key)) return false;
    s.tabs = s.tabs.filter((x) => x.key !== key);
    s.closed = [...s.closed.filter((c) => c.key !== key), { key, at: this.iso() }];
    this.write(s, "close", key, "me");
    return true;
  }

  /** 사용자가 순서를 바꾼다. 모르는 열쇠는 버리고 빠진 탭은 뒤에 붙인다(다른 기기에서 막 올라온 탭) */
  order(keys: readonly string[]): void {
    const s = this.read();
    const by = new Map(s.tabs.map((x) => [x.key, x]));
    const picked = [...new Set(keys)].flatMap((k) => by.get(k) ?? []);
    s.tabs = [...picked, ...s.tabs.filter((x) => !picked.includes(x))];
    this.write(s, "order", null, "me");
  }

  /** 사용자가 닫은 탭인지 본다. asked: 사용자가 달라고 한 말의 시각 — 닫은 뒤의 말일 때만 연다 */
  private checkClosed(kind: TabKind, ref: string, askedAt: string | null): void {
    const at = this.closedAt(kind, ref);
    if (at && !(askedAt && Date.parse(askedAt) > Date.parse(at))) throw new TabError("closed_by_user");
  }

  /** OTTO 가 도구로 올린다. 이미 있으면 까닭만 고친다(사용자 탭은 그대로) */
  openByOtto(kind: TabKind, ref: string, why: string, o: { askedAt?: string | null } = {}): { key: string; already: boolean } {
    const t = this.target(kind, ref);
    this.checkClosed(kind, t.ref, o.askedAt ?? null);
    const s = this.read();
    const line = oneLine(why, WHY_MAX);
    const had = s.tabs.find((x) => x.key === t.key);
    if (had) {
      if (had.by !== "me" && line && (had.why !== line || had.by !== "otto")) {
        s.tabs = s.tabs.map((x) => (x.key === t.key ? { ...x, by: "otto", why: line } : x));
        this.write(s, "why", t.key, "otto");
      }
      return { key: t.key, already: true };
    }
    const shown = this.list();
    if (shown.filter((x) => x.by !== "me").length >= OTTO_MAX) throw new TabError("otto_full");
    if (shown.length >= TABS_MAX) throw new TabError("full");
    s.tabs = [...s.tabs, { key: t.key, kind, ref: t.ref, by: "otto", why: line, at: this.iso() }];
    s.closed = s.closed.filter((c) => c.key !== t.key);
    this.write(s, "open", t.key, "otto");
    return { key: t.key, already: false };
  }

  /** OTTO 가 닫는다 — 제가(또는 코드가) 올린 것만 */
  closeByOtto(key: string): void {
    const s = this.read();
    const had = s.tabs.find((x) => x.key === key);
    if (!had) throw new TabError("not_found");
    if (had.by === "me") throw new TabError("not_yours");
    s.tabs = s.tabs.filter((x) => x.key !== key);
    this.write(s, "close", key, "otto");
  }

  /**
   * 모델 없이: 지금 가장 활발한 프로젝트 하나를 올린다(자리 하나). 바꾼 열쇠나 null.
   *  - 1등이 사용자가 닫은 것이거나 이미 탭이면 그대로 둔다(2등을 대신 올리지 않는다).
   *  - 지금 저절로 올린 탭이 AUTO_QUIET_MS 넘게 조용할 때만 바꾼다 — 탭이 자꾸 바뀌지 않게.
   */
  auto(cands: readonly AutoCandidate[], why: string): string | null {
    const now = this.now();
    const top = [...cands].filter((c) => c.busy > 0 && c.lastAt !== null && now - c.lastAt <= AUTO_FRESH_MS).sort((a, b) => b.lastAt! - a.lastAt!)[0];
    if (!top) return null;
    const s = this.read();
    const key = tabKey("project", top.id);
    if (s.tabs.some((x) => x.key === key) || this.closedAt("project", top.id) || this.nameOf("project", top.id) === undefined) return null;
    const cur = s.tabs.find((x) => x.by === "auto");
    if (cur) {
      const last = cands.find((c) => c.id === cur.ref)?.lastAt ?? null;
      if (last !== null && now - last < AUTO_QUIET_MS) return null;
    }
    const shown = this.list();
    if (!cur && (shown.filter((x) => x.by !== "me").length >= OTTO_MAX || shown.length >= TABS_MAX)) return null;
    const row: TabRow = { key, kind: "project", ref: top.id, by: "auto", why: oneLine(why, WHY_MAX), at: this.iso() };
    s.tabs = cur ? s.tabs.map((x) => (x === cur ? row : x)) : [...s.tabs, row];
    this.write(s, "open", key, "auto");
    return key;
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }
}

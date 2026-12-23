// 위쪽 탭(O-77 → O-79 「브라우저 탭처럼」) — kv 한 열쇠에 탭 목록을 둔다. DB 표는 없다.
//   - 탭 하나 = 번호(id) + 지금 그 탭이 보여 주는 주소(hash) + 제목. 어느 화면이든 탭이 되고, 탭 안에서 옮겨 다니면 주소가 바뀐다.
//   - 어느 탭이 켜졌는지는 여기 없다 — 창마다 다르므로 웹이 제 창에 적는다.
//   - 사용자가 열고 닫고 고른다. OTTO 는 시킬 때만 도구로 열고 닫는다(tools.ts 가 「방금 한 말」이 있는지 본다). 저절로 올리는 탭은 없다.
//   - 비밀 보관함은 첫 화면 주소까지만 적는다(항목 번호·이름은 웹이 보내도 버린다).
import type { EventBus } from "../events/bus.ts";

export interface TabRow {
  id: string;
  hash: string;
  /** 웹이 그 화면에서 읽은 제목(모르면 빈 글) */
  title: string;
  by: "me" | "otto";
  at: string;
}
export interface TabView extends TabRow {
  /** 프로젝트·주제 쪽·문서의 지금 이름. 다른 화면은 null — 웹이 제 낱말로 그린다 */
  name: string | null;
}

export const TABS_KEY = "otto.tabs";
export const TABS_EVENT = "tabs.updated";
export const TABS_MAX = 24;
export const HASH_MAX = 700;
export const TITLE_MAX = 120;
export const TAB_ID_RE = /^[\w:.-]{1,160}$/;

/** 기록 화면이 가리키는 곳: 모아 보기(shelf) · 날마다(all) · 주제로(topics) · 렌즈 · 내가 만든 기록 앱. 비밀 보관함은 없다 */
export const RECORD_REFS: Readonly<Record<string, string>> = {
  shelf: "대시보드", // i18n-ignore — 모아 보기
  all: "날마다 기록", // i18n-ignore — 모델이 읽는 이름(화면은 웹이 제 낱말로)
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

/** 이름 있는 화면 → 주소(웹 nav.ts 와 같은 주소 — tabs.test 가 웹 쪽에서 맞춰 본다) */
export const PLACE_HASH: Readonly<Record<string, string>> = {
  otto: "#/otto",
  today: "#/today",
  plan: "#/plan",
  errands: "#/errands",
  workshop: "#/workshop",
  heard: "#/heard",
  tools: "#/tools",
  library: "#/workshop/drafts",
  inbox: "#/inbox",
  settings: "#/settings",
};

/** OTTO 도구가 부르는 대상의 종류 */
export const TARGET_KINDS = ["place", "record", "project", "page", "doc", "board", "session"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

export type TabErrorCode = "bad_target" | "not_found" | "full" | "vault";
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
  /** 대시보드(O-81) */
  board(id: string): string | undefined;
}

/** 한 줄로 다듬기(꺾쇠·줄바꿈 없이) */
export const oneLine = (s: string, n: number) => s.replace(/[<>\r\n\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

const VAULT_HASH = "#/records/vault";
const plain = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
export const isVaultHash = (hash: string) => /^#\/+records\/+vault/i.test(plain(hash));

/** 받은 주소를 다듬는다. 앱 안 주소가 아니면 null. 비밀 보관함은 첫 화면까지만 */
export function cleanHash(raw: string): string | null {
  const h = raw.trim();
  if (h.length > HASH_MAX || !/^#\/[^\s<>"'`]+$/.test(h)) return null;
  return isVaultHash(h) ? VAULT_HASH : h;
}

/** 옛 꼴(O-77 kind·ref) → 주소. 모르는 것은 null */
function oldHash(kind: unknown, ref: string): string | null {
  if (kind === "project") return `#/workshop/projects/${encodeURIComponent(ref)}`;
  if (kind === "page") return `#/pages/${ref}`;
  if (kind === "doc") return `#/doc/${ref}`;
  if (kind === "board") return `#/board/${ref}`;
  if (kind === "today" || kind === "plan") return `#/${kind}`;
  if (kind === "record") return recordHash(ref);
  return null;
}
const recordHash = (ref: string) => (ref === "shelf" ? "#/records" : ref === "all" ? "#/records/all/day" : ref === "topics" ? "#/pages" : `#/records/${ref}`);

export interface TabsDeps {
  repo: { getKv(k: string): string | undefined; setKv(k: string, v: string): void };
  bus: Pick<EventBus, "publish">;
  names: TabNames;
  now?: () => number;
}

export class TabStore {
  private readonly d: TabsDeps;
  constructor(d: TabsDeps) {
    this.d = d;
  }

  private read(): TabRow[] {
    let rows: unknown;
    try {
      rows = (JSON.parse(this.d.repo.getKv(TABS_KEY) ?? "null") as { tabs?: unknown } | null)?.tabs;
    } catch {
      return [];
    }
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((r: Record<string, unknown> | null): TabRow[] => {
      if (!r) return [];
      const at = typeof r.at === "string" ? r.at : "";
      const by = r.by === "otto" ? "otto" : "me";
      if (typeof r.id === "string" && typeof r.hash === "string") {
        const hash = cleanHash(r.hash);
        return hash && TAB_ID_RE.test(r.id) ? [{ id: r.id, hash, title: typeof r.title === "string" ? r.title : "", by, at }] : [];
      }
      // O-77 꼴: 저절로 올린 탭은 버리고 나머지는 그 화면을 보던 탭으로 옮긴다(다음에 쓸 때 새 꼴로 적힌다)
      if (typeof r.key !== "string" || !TAB_ID_RE.test(r.key) || typeof r.ref !== "string" || r.by === "auto") return [];
      const hash = cleanHash(oldHash(r.kind, r.ref) ?? "");
      return hash ? [{ id: r.key, hash, title: "", by, at }] : [];
    });
  }

  private write(tabs: TabRow[], why: string, id: string | null): void {
    this.d.repo.setKv(TABS_KEY, JSON.stringify({ tabs }));
    this.d.bus.publish(TABS_EVENT, { why, id });
  }

  private nameOf(hash: string): string | undefined {
    const m = /^#\/(workshop\/projects|pages|doc|board)\/([^/?]+)/.exec(hash);
    if (!m) return undefined;
    const id = plain(m[2]!);
    return m[1] === "pages" ? this.d.names.page(id) : m[1] === "doc" ? this.d.names.doc(id) : m[1] === "board" ? this.d.names.board(id) : this.d.names.project(id);
  }

  list(): TabView[] {
    return this.read().map((x) => ({ ...x, name: this.nameOf(x.hash) ?? null }));
  }

  private row(id: string, hash: string, title: string, by: TabRow["by"]): TabRow {
    const h = cleanHash(hash);
    if (!h || !TAB_ID_RE.test(id)) throw new TabError("bad_target");
    return { id, hash: h, title: isVaultHash(h) ? "" : oneLine(title, TITLE_MAX), by, at: new Date(this.d.now?.() ?? Date.now()).toISOString() };
  }

  /** 새 탭. after 가 있으면 그 탭 바로 오른쪽, 없으면 맨 뒤. 같은 번호가 이미 있으면 그대로(다시 보낸 요청) */
  open(o: { id: string; hash: string; title?: string; after?: string | null | undefined; by?: TabRow["by"] }): void {
    const row = this.row(o.id, o.hash, o.title ?? "", o.by ?? "me");
    const tabs = this.read();
    if (tabs.some((x) => x.id === o.id)) return;
    if (tabs.length >= TABS_MAX) throw new TabError("full");
    const i = tabs.findIndex((x) => x.id === o.after);
    tabs.splice(i < 0 ? tabs.length : i + 1, 0, row);
    this.write(tabs, "open", row.id);
  }

  /** 그 탭 안에서 다른 화면으로 갔다 */
  go(id: string, hash: string, title = ""): void {
    const tabs = this.read();
    const had = tabs.find((x) => x.id === id);
    if (!had) throw new TabError("not_found");
    const next = this.row(id, hash, title, had.by);
    if (next.hash === had.hash && next.title === had.title) return;
    this.write(tabs.map((x) => (x === had ? { ...next, at: had.at } : x)), "go", id);
  }

  /** 이미 열린 탭을 보여 달라고 알린다 — 목록은 그대로, 열려 있는 웹 창이 그 탭으로 간다(O-85) */
  show(id: string): void {
    this.d.bus.publish(TABS_EVENT, { why: "show", id });
  }

  close(id: string): void {
    const tabs = this.read();
    if (!tabs.some((x) => x.id === id)) throw new TabError("not_found");
    this.write(tabs.filter((x) => x.id !== id), "close", id);
  }

  /** 차례 바꾸기. 모르는 번호는 버리고 빠진 탭은 뒤에 붙인다(다른 기기에서 막 연 탭) */
  order(ids: readonly string[]): void {
    const tabs = this.read();
    const by = new Map(tabs.map((x) => [x.id, x]));
    const picked = [...new Set(ids)].flatMap((k) => by.get(k) ?? []);
    this.write([...picked, ...tabs.filter((x) => !picked.includes(x))], "order", null);
  }

  /** 도구가 부른 대상 → 주소. 없는 대상·보관함은 던진다 */
  hashOf(kind: TargetKind, ref: string): string {
    if (kind === "place" || kind === "record") {
      if (/vault/i.test(ref)) throw new TabError("vault");
      if (kind === "record" && (Object.hasOwn(RECORD_REFS, ref) || CUSTOM_REF.test(ref))) return recordHash(ref);
      if (kind === "place" && Object.hasOwn(PLACE_HASH, ref)) return PLACE_HASH[ref]!;
      throw new TabError("bad_target");
    }
    if (kind === "session") {
      const m = /^([^/\s]+)\/([^/\s]+)$/.exec(ref);
      if (!m) throw new TabError("bad_target");
      return `#/workshop/session/${encodeURIComponent(m[1]!)}/${encodeURIComponent(m[2]!)}`;
    }
    if (this.d.names[kind](ref) === undefined) throw new TabError("not_found");
    return oldHash(kind, ref)!;
  }
}

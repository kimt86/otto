// 대시보드 저장소(O-81) — data/otto-boards/<id>.json 한 파일에 하나. DB 표 없음. 숫자는 담지 않는다(정의와 고른 것만).
// 판은 고치지 않고 쌓는다(문서 O-77 과 같은 규칙). 모아 보기의 차례와 연 횟수는 kv 한 열쇠에.
import { cleanState, type BoardSpec, type BoardState } from "@otto/shared/board";
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { oneLine } from "../screen/tabs.ts";

export const BOARDS_DIR = "otto-boards";
export const BOARD_ID_RE = /^[a-z0-9]{10}$/;
export const BOARD_TITLE_MAX = 40;
export const BOARD_NOTE_MAX = 120;
export const BOARD_VERSIONS_MAX = 30;

export interface BoardVersion {
  n: number;
  at: string;
  note: string | null;
  spec: BoardSpec;
}
export interface Board {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** 모아 보기에 두었나 */
  kept: boolean;
  versions: BoardVersion[];
  state: BoardState;
}
export const specOf = (b: Board): BoardSpec => b.versions.at(-1)!.spec;

export class BoardStore {
  readonly dir: string;
  private readonly now: () => number;
  constructor(dir: string, now: () => number = Date.now) {
    this.dir = dir;
    this.now = now;
  }
  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  get(id: string): Board | null {
    if (!BOARD_ID_RE.test(id)) return null;
    const p = path.join(this.dir, `${id}.json`);
    try {
      if (!lstatSync(p).isFile()) return null;
      const b = JSON.parse(readFileSync(p, "utf8")) as Board;
      return b.id === id && typeof b.title === "string" && Array.isArray(b.versions) && b.versions.length ? { ...b, kept: b.kept === true, state: cleanState(b.state) } : null;
    } catch {
      return null;
    }
  }

  /** 최근에 고친 것부터 */
  list(): Board[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .flatMap((f) => (f.endsWith(".json") ? (this.get(f.slice(0, -5)) ?? []) : []))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  }

  /** 다 쓴 뒤 이름을 바꿔 넣는다(반쯤 쓴 파일이 보이지 않게) */
  private put(b: Board): Board {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const p = path.join(this.dir, `${b.id}.json`);
    const tmp = `${p}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(tmp, JSON.stringify(b, null, 1), { mode: 0o600 });
    renameSync(tmp, p);
    return b;
  }

  create(title: string, spec: BoardSpec): Board {
    const at = this.iso();
    const id = Array.from(randomBytes(10), (b) => (b % 36).toString(36)).join("");
    return this.put({ id, title: oneLine(title, BOARD_TITLE_MAX), createdAt: at, updatedAt: at, kept: false, versions: [{ n: 1, at, note: null, spec }], state: {} });
  }

  /** 새 판. 부품이 바뀌면 부품 번호로 적어 둔 기준은 버린다 */
  update(id: string, o: { spec?: BoardSpec | undefined; title?: string | undefined; note?: string | undefined }): Board | null {
    const b = this.get(id);
    if (!b) return null;
    const at = this.iso();
    const title = (o.title && oneLine(o.title, BOARD_TITLE_MAX)) || b.title;
    if (!o.spec) return this.put({ ...b, title, updatedAt: at });
    const { at: _at, span: _span, ...state } = b.state;
    const versions = [...b.versions, { n: b.versions.at(-1)!.n + 1, at, note: o.note ? oneLine(o.note, BOARD_NOTE_MAX) || null : null, spec: o.spec }].slice(-BOARD_VERSIONS_MAX);
    return this.put({ ...b, title, updatedAt: at, versions, state });
  }

  /** 옛 판을 새 판으로 베낀다 */
  restore(id: string, n: number, note: string): Board | null {
    const v = this.get(id)?.versions.find((x) => x.n === n);
    return v ? this.update(id, { spec: v.spec, note }) : null;
  }

  keep(id: string, kept: boolean): Board | null {
    const b = this.get(id);
    return b ? this.put({ ...b, kept }) : null;
  }

  setState(id: string, state: unknown): Board | null {
    const b = this.get(id);
    return b ? this.put({ ...b, state: cleanState(state) }) : null;
  }
}

// ── 모아 보기의 차례 ─────────────────────────────

export const SHELF_KEY = "otto.shelf";
export const SHELF_ITEM_RE = /^(lens:[a-z0-9-]{1,40}|board:[a-z0-9]{10})$/;
/** 연 횟수는 두 주마다 반으로 준다 — 예전에 많이 본 것이 계속 앞에 서지 않게 */
const HALF_LIFE = 14 * 86_400_000;
/** 이 안에 다시 연 것은 한 번으로(탭을 오가며 왔다 갔다 하는 것) */
const SAME_VISIT = 10 * 60_000;

interface Opens {
  s: number;
  at: number;
}
interface ShelfKv {
  /** 사용자가 끌어서 정한 차례. 없으면 자주 본 순서 */
  order: string[] | null;
  opens: Record<string, Opens>;
}

export class ShelfOrder {
  private readonly repo: { getKv(k: string): string | undefined; setKv(k: string, v: string): void };
  private readonly now: () => number;
  constructor(repo: ShelfOrder["repo"], now: () => number = Date.now) {
    this.repo = repo;
    this.now = now;
  }
  private read(): ShelfKv {
    try {
      const v = JSON.parse(this.repo.getKv(SHELF_KEY) ?? "{}") as Partial<ShelfKv>;
      return { order: Array.isArray(v.order) ? v.order.filter((x) => typeof x === "string") : null, opens: v.opens && typeof v.opens === "object" ? v.opens : {} };
    } catch {
      return { order: null, opens: {} };
    }
  }
  private write(v: ShelfKv): void {
    this.repo.setKv(SHELF_KEY, JSON.stringify(v));
  }
  score(key: string): number {
    const o = this.read().opens[key];
    return o ? o.s * 0.5 ** ((this.now() - o.at) / HALF_LIFE) : 0;
  }
  /** 열었다. 세었으면 true */
  open(key: string): boolean {
    const v = this.read();
    const o = v.opens[key];
    const now = this.now();
    if (o && now - o.at < SAME_VISIT) return false;
    v.opens[key] = { s: (o ? o.s * 0.5 ** ((now - o.at) / HALF_LIFE) : 0) + 1, at: now };
    this.write(v);
    return true;
  }
  get fixed(): boolean {
    return this.read().order !== null;
  }
  set(order: readonly string[] | null): void {
    this.write({ ...this.read(), order: order && [...new Set(order)].filter((k) => SHELF_ITEM_RE.test(k)).slice(0, 200) });
  }
  /** 자주 본 순서(같으면 최근 기록이 있는 것) — 사용자가 정한 차례가 있으면 그대로 두고, 새것은 맨 앞에 */
  sort<T extends { key: string; last: string | null }>(items: readonly T[]): T[] {
    const v = this.read();
    if (v.order) {
      const at = new Map(v.order.map((k, i) => [k, i]));
      return [...items].sort((a, b) => (at.get(a.key) ?? -1) - (at.get(b.key) ?? -1));
    }
    const sc = new Map(items.map((x) => [x.key, this.score(x.key)]));
    return [...items].sort((a, b) => sc.get(b.key)! - sc.get(a.key)! || ((a.last ?? "") < (b.last ?? "") ? 1 : (a.last ?? "") > (b.last ?? "") ? -1 : 0));
  }
}

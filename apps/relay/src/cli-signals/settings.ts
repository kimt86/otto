// CLI 설정에 신호를 넣고 빼고 확인하기(O-120 §5). 사용자가 허락한 뒤에만 부른다 — 이 파일은 묻지 않는다. 화면은 planSignals 로 무엇이 바뀌는지 먼저 보인다.
// 지키는 것: 원래 글자와 주석 · 사용자의 hook · 두 번 넣지 않기 · 우리 것만 빼기 · 깨진 파일은 고치지 않고 거절 · 고치기 전 백업 ·
//   고친 결과를 다시 읽어 「원래 + 우리 것」과 같은 뜻인지 본 뒤에만 쓴다.
// 넣은 기록(<stateDir>/cli-signals/<cli>.json)이 있고 그 뒤로 파일이 그대로면 뺄 때 원래 바이트로 되돌린다. 그사이 고쳐졌으면 우리 것만 골라 뺀다.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isObj } from "./common.ts";
import { addJson, EditError, jsonTree, removeJson, valueOf } from "./edit-json.ts";
import { addToml, at, removeToml, same, tomlValue } from "./edit-toml.ts";
import type { OwnFile, SharedFile, SignalAdapter, SignalCli, SignalEnv } from "./types.ts";

export interface SettingsEnv extends SignalEnv {
  /** relay 폴더(백업과 기록을 둔다) */
  stateDir: string;
  now: () => Date;
}

/**
 * broken 파일을 읽을 수 없음 · conflict 넣을 자리에 다른 모양이 있음 · changed 우리 파일인데 사용자가 고쳤음(지우지 않는다) ·
 * raced 고치는 사이에 다른 프로그램이 파일을 바꿈(다시 하면 된다)
 */
export type SignalErrorCode = "broken" | "conflict" | "changed" | "raced";

export class SignalSettingsError extends Error {
  readonly code: SignalErrorCode;
  readonly file: string;
  constructor(code: SignalErrorCode, file: string) {
    super(`${code}: ${file}`);
    this.code = code;
    this.file = file;
  }
}

/** 파일 하나가 어떻게 바뀌나. null 은 「파일 없음」 */
export interface FileChange {
  file: string;
  before: string | null;
  after: string | null;
}

/** on 지금 포트로 다 넣어져 있음 · partial 일부만 있거나 옛 포트임(다시 넣으면 된다) · off 없음 · broken 읽을 수 없어 모름 */
export type SignalStatus = { state: "on" | "partial" | "off" | "broken"; files: string[] };

interface Receipt {
  file: string;
  /** 우리가 만든 파일인가 */
  created: boolean;
  /** 우리가 만든 폴더들(바깥부터) */
  dirs: string[];
  /** 넣은 뒤 파일의 sha256 */
  after: string;
  /** 넣기 전 원래 글의 사본(만든 파일이면 null) */
  original: string | null;
  /** 원래부터 있던 윗칸 — 비어도 지우지 않는다 */
  had: string[];
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const read = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
};

const dirOf = (e: SettingsEnv) => path.join(e.stateDir, "cli-signals");
const receiptFile = (e: SettingsEnv, cli: SignalCli) => path.join(dirOf(e), `${cli}.json`);

function receipts(e: SettingsEnv, cli: SignalCli): Receipt[] {
  try {
    const list = JSON.parse(read(receiptFile(e, cli)) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as Receipt[]) : [];
  } catch {
    return []; // 기록이 깨졌으면 없는 것으로 — 우리 것만 골라 빼는 길이 남아 있다
  }
}

/** 우리 파일의 글이 포트만 다른가 */
const portless = (s: string) => s.replaceAll(/http:\/\/127\.0\.0\.1:\d{1,5}\//g, "http://127.0.0.1:0/");

function guard<T>(file: string, f: () => T): T {
  try {
    return f();
  } catch (err) {
    if (err instanceof EditError) throw new SignalSettingsError(err.code, file);
    throw err;
  }
}

const parseShared = (f: SharedFile, text: string): unknown => (f.kind === "toml" ? tomlValue(text) : valueOf(jsonTree(text, !!f.strict)));

/** 우리 것을 모두 뺀 글(없으면 그대로) */
function stripShared(f: SharedFile, text: string, keep: ReadonlySet<string>): string {
  const out = f.kind === "toml" ? removeToml(text, f.entries, f.ours) : f.entries.reduce((t, en) => removeJson(t, en.path, en.as, f.ours, !!f.strict, keep), text);
  if (out === text) return text;
  // 뺀 결과가 「원래에서 우리 것만 없앤 것」과 같은 뜻인가. 비게 된 묶음은 있으나 없으나 같다고 본다
  const want = parseShared(f, text);
  for (const en of f.entries) {
    const parent = at(want, en.path.slice(0, -1));
    const key = en.path.at(-1)!;
    if (!isObj(parent)) continue;
    if (en.as === "key") {
      if (f.ours(parent[key])) delete parent[key];
    } else if (Array.isArray(parent[key])) parent[key] = (parent[key] as unknown[]).filter((v) => !f.ours(v));
  }
  if (!same(squash(parseShared(f, out)), squash(want)) || countOurs(f, out)) throw new EditError("conflict", "verify");
  return out;
}

/** 빈 배열·빈 객체를 없앤 값(견주기용) */
function squash(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(squash);
  if (!isObj(v) || v instanceof Date) return v;
  return Object.fromEntries(
    Object.entries(v)
      .map(([k, x]) => [k, squash(x)] as const)
      .filter(([, x]) => !(Array.isArray(x) && x.length === 0) && !(isObj(x) && !(x instanceof Date) && Object.keys(x).length === 0)),
  );
}

function countOurs(f: SharedFile, text: string): number {
  const v = parseShared(f, text);
  return f.entries.reduce((n, en) => {
    const x = at(v, en.path);
    return n + (en.as === "key" ? Number(f.ours(x)) : Array.isArray(x) ? x.filter(f.ours).length : 0);
  }, 0);
}

/** 지금 것 그대로 다 들어 있나(하나씩만) */
function exact(f: SharedFile, text: string): boolean {
  const v = parseShared(f, text);
  return f.entries.every((en) => {
    const x = at(v, en.path);
    if (en.as === "key") return same(x, en.value);
    const mine = Array.isArray(x) ? x.filter(f.ours) : [];
    return mine.length === 1 && same(mine[0], en.value);
  });
}

function addShared(f: SharedFile, base: string): string {
  const out = f.kind === "toml" ? addToml(base, f.entries) : f.entries.reduce((t, en) => addJson(t, en.path, en.value, en.as, !!f.strict), base);
  if (!exact(f, out) || !same(squash(parseShared(f, stripShared(f, out, new Set()))), squash(parseShared(f, base)))) throw new EditError("conflict", "verify");
  return out;
}

const fresh = (f: SharedFile) => (f.kind === "toml" ? "" : `${JSON.stringify(f.seed ?? {}, null, 2)}\n`);
const blank = (f: SharedFile, text: string) => f.kind === "json" && text.trim() === "";

/** 이 파일에서 우리 것을 뺀 원래 모습. 넣은 뒤 그대로면 보관해 둔 원래 바이트를 쓴다 */
function originalOf(f: SharedFile | OwnFile, text: string | null, r: Receipt | undefined): string | null {
  if (text === null) return null;
  const untouched = !!r && r.after === sha(text);
  if (untouched && r.created) return null;
  if (untouched && r.original) {
    const o = read(r.original);
    if (o !== null) return o;
  }
  if (f.kind === "own") {
    if (portless(text) === portless(f.text)) return null;
    throw new SignalSettingsError("changed", f.file);
  }
  if (blank(f, text)) return text;
  return guard(f.file, () => {
    const out = stripShared(f, text, new Set(r?.had ?? []));
    // 우리가 만든 파일이고 우리 것만 있었으면 파일도 지운다
    return r?.created && out !== text && same(squash(parseShared(f, out)), squash(parseShared(f, fresh(f)))) ? null : out;
  });
}

type Step = FileChange & { spec: SharedFile | OwnFile; original: string | null; receipt: Receipt | undefined };

/** 넣거나 뺄 때 볼 파일들. 뺄 때는 전에 넣은 자리(기록)와 지금 자리가 다를 수 있어 둘 다 본다 */
function specs(a: SignalAdapter, e: SettingsEnv, rs: Receipt[]): (SharedFile | OwnFile)[] {
  const now = a.files(e, read);
  if (a.cli !== "codex") return [...now];
  // codex 는 hooks.json 과 config.toml 가운데 하나를 고른다 → 전에 넣은 쪽이 따로 있으면 그쪽도
  const both = [a.files(e, () => null)[0]!, a.files(e, (f) => (f.endsWith("config.toml") ? "[hooks]\nx = 1\n" : null))[0]!];
  return [...now, ...both.filter((b) => !now.some((n) => n.file === b.file) && (rs.some((r) => r.file === b.file) || hasOurs(b)))];
}

function hasOurs(f: SharedFile | OwnFile): boolean {
  const text = read(f.file);
  if (text === null || f.kind === "own") return false;
  try {
    return countOurs(f, text) > 0;
  } catch {
    return false;
  }
}

function plan(a: SignalAdapter, e: SettingsEnv, on: boolean): Step[] {
  const rs = receipts(e, a.cli);
  // 이미 우리 것이 있는 파일이 있으면 거기를 그대로 쓴다(자리를 옮겨 다니지 않게)
  const all = specs(a, e, rs);
  const home = on ? (all.find(hasOurs) ?? all[0]!) : null;
  return all.map((spec) => {
    const before = read(spec.file);
    const receipt = rs.find((r) => r.file === spec.file);
    if (on && spec.kind === "own" && before !== null && portless(before) !== portless(spec.text) && receipt?.after !== sha(before)) throw new SignalSettingsError("changed", spec.file);
    const original = originalOf(spec, before, receipt);
    if (!on || spec !== home) return { spec, file: spec.file, before, after: original, original, receipt };
    if (spec.kind === "own") return { spec, file: spec.file, before, after: spec.text, original, receipt };
    // 이미 지금 것으로 다 들어 있으면 손대지 않는다
    if (before !== null && !blank(spec, before) && guard(spec.file, () => exact(spec, before))) return { spec, file: spec.file, before, after: before, original, receipt };
    const base = original === null || blank(spec, original) ? fresh(spec) : original;
    return { spec, file: spec.file, before, after: guard(spec.file, () => addShared(spec, base)), original, receipt };
  });
}

const changes = (steps: Step[]): FileChange[] => steps.filter((s) => s.before !== s.after).map(({ file, before, after }) => ({ file, before, after }));

/** 넣거나(on) 빼면(off) 바뀔 파일들. 아무것도 쓰지 않는다 — 사용자에게 보이고 허락받는 데 쓴다 */
export function planSignals(a: SignalAdapter, e: SettingsEnv, on: boolean): FileChange[] {
  return changes(plan(a, e, on));
}

export function signalStatus(a: SignalAdapter, e: SettingsEnv): SignalStatus {
  const found: string[] = [];
  let full = false;
  try {
    for (const f of specs(a, e, receipts(e, a.cli))) {
      const text = read(f.file);
      if (text === null) continue;
      if (f.kind === "own") {
        if (portless(text) !== portless(f.text)) continue;
        found.push(f.file);
        full ||= text === f.text;
      } else if (!blank(f, text) && guard(f.file, () => countOurs(f, text))) {
        found.push(f.file);
        full ||= exact(f, text);
      }
    }
  } catch (err) {
    if (err instanceof SignalSettingsError) return { state: "broken", files: [err.file] };
    throw err;
  }
  return { state: !found.length ? "off" : full && found.length === 1 ? "on" : "partial", files: found };
}

/** 없는 폴더를 만들고, 만든 것을 바깥부터 돌려준다 */
function makeDirs(dir: string): string[] {
  const made: string[] = [];
  for (let d = dir; !existsSync(d); d = path.dirname(d)) made.unshift(d);
  mkdirSync(dir, { recursive: true });
  return made;
}

/** 옆에 써 두고 바꿔 넣는다. 심볼릭 링크(dotfiles)는 링크를 두고 가리키는 파일을 고친다. 권한은 그대로 */
function writeOver(file: string, text: string, before: string | null): void {
  const real = before === null ? file : realpathSync(file);
  const mode = before === null ? 0o600 : statSync(real).mode & 0o777;
  const tmp = path.join(path.dirname(real), `.${path.basename(real)}.otto-${process.pid}`);
  try {
    writeFileSync(tmp, text, { mode, flag: "wx" });
    chmodSync(tmp, mode);
    if (read(file) !== before) throw new SignalSettingsError("raced", file);
    renameSync(tmp, real);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function saveReceipts(e: SettingsEnv, cli: SignalCli, rs: Receipt[]): void {
  mkdirSync(dirOf(e), { recursive: true, mode: 0o700 });
  if (rs.length) writeFileSync(receiptFile(e, cli), `${JSON.stringify(rs, null, 2)}\n`, { mode: 0o600 });
  else rmSync(receiptFile(e, cli), { force: true });
}

/** 백업. 설정에는 비밀이 있을 수 있어 0600. 지우지 않는다(사용자가 되돌릴 수 있게) */
function backup(e: SettingsEnv, cli: SignalCli, file: string, text: string, kind: "before" | "original"): string {
  const dir = path.join(dirOf(e), "backup");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = e.now().toISOString().replaceAll(/[:.]/g, "-");
  for (let i = 0; ; i++) {
    const to = path.join(dir, `${cli}-${stamp}${i ? `-${i}` : ""}-${kind}-${path.basename(file)}`);
    try {
      writeFileSync(to, text, { mode: 0o600, flag: "wx" });
      return to;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

/** 넣는다. 이미 지금 것이 들어 있으면 아무것도 쓰지 않는다. 돌려주는 것은 바뀐 파일들 */
export function installSignals(a: SignalAdapter, e: SettingsEnv): FileChange[] {
  return apply(a, e, true);
}

/** 우리 것만 뺀다. 넣은 적이 없으면 아무것도 쓰지 않는다 */
export function removeSignals(a: SignalAdapter, e: SettingsEnv): FileChange[] {
  return apply(a, e, false);
}

function apply(a: SignalAdapter, e: SettingsEnv, on: boolean): FileChange[] {
  // 모두 계산이 된 뒤에 쓰기 시작한다(하나가 깨졌으면 아무것도 쓰지 않는다)
  const steps = plan(a, e, on);
  const next: Receipt[] = [];
  for (const s of steps) {
    if (s.before === s.after) {
      if (on && s.receipt) next.push(s.receipt);
      continue;
    }
    if (s.before !== null) backup(e, a.cli, s.file, s.before, "before");
    if (s.after === null) {
      if (read(s.file) !== s.before) throw new SignalSettingsError("raced", s.file);
      rmSync(s.file);
      // 우리가 만든 폴더만, 비었을 때만
      for (const d of [...(s.receipt?.dirs ?? [])].reverse()) {
        try {
          rmdirSync(d);
        } catch {
          break;
        }
      }
      continue;
    }
    const dirs = makeDirs(path.dirname(s.file));
    writeOver(s.file, s.after, s.before);
    if (s.after === s.original) continue; // 뺀 것
    const had = s.spec.kind === "own" || s.original === null || blank(s.spec, s.original) ? [] : boxesIn(s.spec, s.original);
    next.push({
      file: s.file,
      created: s.original === null,
      dirs: dirs.length ? dirs : (s.receipt?.dirs ?? []),
      after: sha(s.after),
      original: s.original === null ? null : backup(e, a.cli, s.file, s.original, "original"),
      had,
    });
  }
  if (next.length || receipts(e, a.cli).length) saveReceipts(e, a.cli, next);
  return changes(steps);
}

/** 원래 글에 이미 있던 윗칸들 */
function boxesIn(f: SharedFile, text: string): string[] {
  const v = parseShared(f, text);
  const all = f.entries.flatMap((en) => en.path.map((_, i) => en.path.slice(0, i + 1)));
  return [...new Set(all.filter((p) => at(v, p) !== undefined).map((p) => p.join(".")))];
}

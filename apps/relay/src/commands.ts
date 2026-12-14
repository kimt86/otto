// 슬래시 명령·스킬 목록 읽기(2차 B, caps cc.commands): core 의 commands 명령 → 장비의 ~/.claude 와 세션 폴더→레포 뿌리의 .claude 를 읽기만 해서
// 이름·설명·인자 안내(CmdItem)만 돌려준다. 파일 본문은 돌려주지도 기록하지도 않는다. 내장 명령은 core 가 앞에 붙인다(여기선 겹침만 거른다).
//
// 읽는 곳과 순서(원문 4.2절 — 이름이 겹치면 앞의 것이 남는다):
//   사용자 스킬  ~/.claude/skills/<폴더>/SKILL.md                    → /<frontmatter name 또는 폴더>
//   동기화 스킬  ~/.claude/skills/synced/<묶음>/<폴더>/SKILL.md      → /anthropic-skills:<manifest 의 name 또는 폴더>
//   프로젝트 스킬 <세션 폴더…레포 뿌리>/.claude/skills/<폴더>/SKILL.md (가까운 폴더부터 20단계)
//   사용자 명령  ~/.claude/commands/**/*.md                          → a/b/c.md 는 /a:b:c, SKILL.md 가 있는 폴더는 그 하나만(/a:b)
//   프로젝트 명령 <세션 폴더…레포 뿌리>/.claude/commands/**/*.md
// 읽기 규칙(원문 4.3절):
//   - commands·skills 폴더의 실제 경로(링크를 따라간 뒤)는 그 뿌리(~/.claude 또는 레포) 안, 파일의 실제 경로는 그 commands·skills 폴더 안이어야 한다.
//   - 폴더 링크는 따라 내려가지 않는다. node_modules·점 이름은 건너뛴다. 폴더 하나에서 3000항목, commands 하위 폴더 5단계, 전체 300개(내장 포함).
//   - 일반 파일만 O_NOFOLLOW|O_NONBLOCK 로 연다(FIFO 에서 멈추지 않음). 앞 64KB 만 읽고, UTF-8 이 아니거나 NUL 이 있으면 건너뛴다.
//   - frontmatter 의 name·description·argument-hint 만 쓰고, user-invocable: false 는 뺀다. 이름 조각이 규칙에 어긋나면 뺀다.
// 플러그인 명령은 넣지 않는다(원문대로 — 구조를 확인하기 전).
import { constants, type Dirent } from "node:fs";
import { lstat, open, opendir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  BUILTIN_COMMANDS,
  CMD_FILE_MAX_BYTES,
  CMD_MANIFEST_MAX_BYTES,
  CMD_NAME_PART_RE,
  CmdItemSchema,
  commandMeta,
  commandName,
  MAX_CMD_DEPTH,
  MAX_CMD_DIR_ENTRIES,
  MAX_CMD_ITEMS,
  MAX_CMD_PROJECT_LEVELS,
  SYNCED_SKILL_PREFIX,
  utf8CutEnd,
  type CmdItem,
} from "@otto/shared";
import { t as tr } from "./i18n.ts";

export interface CommandScanOptions {
  /** 사용자 Claude Code 폴더(기본 ~/.claude). 시험은 임시 폴더로 */
  claudeDir?: string;
  /** 돌려줄 장비 항목 수(기본 전체 상한 − 내장 수) */
  limit?: number;
}

export type CommandsResult = { ok: true; items: CmdItem[] } | { ok: false; error: string };

const inside = (child: string, parent: string) => child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
const skipName = (n: string) => n.startsWith(".") || n === "node_modules";

/** 폴더 하나의 항목(앞 3000개, 점 이름·node_modules 빼고, 이름 순) */
async function entries(dir: string): Promise<Dirent[]> {
  const out: Dirent[] = [];
  let d;
  try {
    d = await opendir(dir);
  } catch {
    return out;
  }
  let seen = 0;
  try {
    for await (const e of d) {
      if (++seen > MAX_CMD_DIR_ENTRIES) break;
      if (!skipName(e.name)) out.push(e);
    }
  } catch {
    // 읽는 도중 사라짐 등 — 읽은 데까지만
  } finally {
    await d.close().catch(() => {});
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** dir 의 실제 경로가 root 안이고 폴더면 그 실제 경로, 아니면 null */
async function safeDir(root: string, dir: string): Promise<string | null> {
  try {
    const real = await realpath(dir);
    if (!inside(real, root)) return null;
    return (await stat(real)).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/** 링크가 아닌 진짜 폴더인가(폴더 링크는 따라 내려가지 않는다) */
async function plainDir(p: string): Promise<boolean> {
  try {
    return (await lstat(p)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 파일 앞 max 바이트를 글로. 실제 경로가 within 안이어야 하고, 일반 파일이어야 하고(O_NOFOLLOW|O_NONBLOCK — FIFO 에서 멈추지 않음),
 * NUL 이 없고 UTF-8 이어야 한다. 아니면 null. whole: max 보다 크면 null(잘린 manifest 는 쓰지 않는다)
 */
export async function readSmallText(file: string, within: string, max = CMD_FILE_MAX_BYTES, whole = false): Promise<string | null> {
  let real: string;
  try {
    real = await realpath(file);
  } catch {
    return null;
  }
  if (!inside(real, within)) return null;
  let fh;
  try {
    fh = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return null;
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) return null;
    if (whole && st.size > max) return null;
    const want = Math.min(st.size, max);
    const buf = Buffer.alloc(want);
    let got = 0;
    while (got < want) {
      const { bytesRead } = await fh.read(buf, got, want - got, got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    if (buf.subarray(0, got).includes(0)) return null;
    const end = st.size > max ? utf8CutEnd(buf, got) : got;
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, end));
    } catch {
      return null;
    }
  } catch {
    return null;
  } finally {
    await fh.close().catch(() => {});
  }
}

/** 세션 폴더의 레포 뿌리: 위로 올라가며 .git 이 있는 첫 폴더(git 최상위), 없으면 세션 폴더 자체 */
export async function repoRoot(realCwd: string): Promise<string> {
  for (let d = realCwd; ; ) {
    try {
      await lstat(path.join(d, ".git"));
      return d;
    } catch {
      // 위로
    }
    const up = path.dirname(d);
    if (up === d) return realCwd;
    d = up;
  }
}

class Collector {
  readonly items: CmdItem[] = [];
  private readonly seen = new Set<string>(BUILTIN_COMMANDS.map((b) => b.name));
  private readonly limit: number;
  constructor(limit: number) {
    this.limit = limit;
  }
  get full() {
    return this.items.length >= this.limit;
  }
  has(name: string) {
    return this.seen.has(name);
  }
  add(it: CmdItem) {
    if (this.full || this.seen.has(it.name) || !CmdItemSchema.safeParse(it).success) return;
    this.seen.add(it.name);
    this.items.push(it);
  }
}

/** <skills>/<폴더>/SKILL.md 들 */
async function scanSkills(c: Collector, root: string, skillsDir: string, source: "user" | "project", skipSynced: boolean) {
  const dir = await safeDir(root, skillsDir);
  if (!dir) return;
  for (const e of await entries(dir)) {
    if (c.full) return;
    if (!e.isDirectory() || (skipSynced && e.name === "synced")) continue;
    const text = await readSmallText(path.join(dir, e.name, "SKILL.md"), dir);
    if (text === null) continue;
    const meta = commandMeta(text);
    if (!meta.invocable) continue;
    const name = commandName([meta.name && CMD_NAME_PART_RE.test(meta.name) ? meta.name : e.name]);
    if (name) c.add({ name, description: meta.description, argumentHint: meta.argumentHint, source, kind: "skill" });
  }
}

/** manifest.json 의 skillId → name(없거나 깨졌거나 256KB 넘으면 null) */
async function manifestNames(file: string, within: string): Promise<Map<string, string> | null> {
  const text = await readSmallText(file, within, CMD_MANIFEST_MAX_BYTES, true);
  if (text === null) return null;
  try {
    const j = JSON.parse(text) as { skills?: unknown };
    if (!Array.isArray(j.skills)) return null;
    const m = new Map<string, string>();
    for (const s of j.skills as unknown[]) {
      if (s && typeof s === "object" && typeof (s as { skillId?: unknown }).skillId === "string" && typeof (s as { name?: unknown }).name === "string") {
        const { skillId, name } = s as { skillId: string; name: string };
        if (!m.has(skillId)) m.set(skillId, name);
      }
    }
    return m;
  } catch {
    return null;
  }
}

/** ~/.claude/skills/synced/<묶음>/<폴더>/SKILL.md */
async function scanSynced(c: Collector, root: string, skillsDir: string) {
  const dir = await safeDir(root, skillsDir);
  if (!dir) return;
  const synced = path.join(dir, "synced");
  if (!(await plainDir(synced))) return;
  for (const b of await entries(synced)) {
    if (c.full) return;
    if (!b.isDirectory()) continue;
    const bundle = path.join(synced, b.name);
    const names = await manifestNames(path.join(bundle, "manifest.json"), dir);
    for (const e of await entries(bundle)) {
      if (c.full) return;
      if (!e.isDirectory()) continue;
      const text = await readSmallText(path.join(bundle, e.name, "SKILL.md"), dir);
      if (text === null) continue;
      const meta = commandMeta(text);
      if (!meta.invocable) continue;
      const fromManifest = names?.get(e.name);
      const name = commandName([SYNCED_SKILL_PREFIX, fromManifest && CMD_NAME_PART_RE.test(fromManifest) ? fromManifest : e.name]);
      if (name) c.add({ name, description: meta.description, argumentHint: meta.argumentHint, source: "user", kind: "skill" });
    }
  }
}

/** <commands>/**\/*.md — 하위 폴더는 `:` 로 잇는다. SKILL.md 가 있는 하위 폴더는 그 하나만 명령(폴더 경로 이름) */
async function scanCommands(c: Collector, root: string, cmdDir: string, source: "user" | "project") {
  const dir = await safeDir(root, cmdDir);
  if (!dir) return;
  const walk = async (folder: string, parts: string[], depth: number): Promise<void> => {
    const list = await entries(folder);
    if (depth > 0 && list.some((e) => e.name === "SKILL.md" && (e.isFile() || e.isSymbolicLink()))) {
      const name = commandName(parts);
      if (!name || c.has(name)) return;
      const text = await readSmallText(path.join(folder, "SKILL.md"), dir);
      if (text === null) return;
      const meta = commandMeta(text);
      if (meta.invocable) c.add({ name, description: meta.description, argumentHint: meta.argumentHint, source, kind: "skill" });
      return;
    }
    for (const e of list) {
      if (c.full) return;
      if (!(e.isFile() || e.isSymbolicLink()) || !e.name.endsWith(".md") || e.name === "SKILL.md") continue;
      const name = commandName([...parts, e.name.slice(0, -3)]);
      if (!name || c.has(name)) continue;
      const text = await readSmallText(path.join(folder, e.name), dir);
      if (text === null) continue;
      const meta = commandMeta(text);
      // 명령의 frontmatter name 은 쓰지 않는다(Claude Code 도 쓰지 않음)
      if (meta.invocable) c.add({ name, description: meta.description, argumentHint: meta.argumentHint, source, kind: "command" });
    }
    if (depth >= MAX_CMD_DEPTH) return;
    for (const e of list) {
      if (c.full) return;
      // 폴더 링크(isSymbolicLink)는 isDirectory 가 아니라 따라가지 않는다. 이름이 규칙에 어긋난 폴더는 그 안이 모두 부를 수 없다
      if (!e.isDirectory() || !CMD_NAME_PART_RE.test(e.name)) continue;
      await walk(path.join(folder, e.name), [...parts, e.name], depth + 1);
    }
  };
  await walk(dir, [], 0);
}

/** 세션 폴더(cwd, core 가 아는 값) 기준 장비 명령·스킬 목록(내장 제외) */
export async function listCommands(cwd: string, o: CommandScanOptions = {}): Promise<CommandsResult> {
  if (!path.isAbsolute(cwd)) return { ok: false, error: tr("relay.cwdNotAbsolute") };
  let realCwd: string;
  try {
    realCwd = await realpath(cwd);
    if (!(await stat(realCwd)).isDirectory()) return { ok: false, error: tr("relay.cwdNotDir") };
  } catch {
    return { ok: false, error: tr("relay.cwdMissing") };
  }
  const c = new Collector(o.limit ?? MAX_CMD_ITEMS - BUILTIN_COMMANDS.length);
  const claudeDir = o.claudeDir ?? path.join(os.homedir(), ".claude");
  const userRoot = await realpath(claudeDir).catch(() => null);
  const repo = await repoRoot(realCwd);
  // 세션 폴더에서 레포 뿌리까지(가까운 폴더부터, 20단계)
  const levels: string[] = [];
  for (let d = realCwd; levels.length < MAX_CMD_PROJECT_LEVELS; d = path.dirname(d)) {
    levels.push(d);
    if (d === repo || path.dirname(d) === d) break;
  }
  if (userRoot) {
    await scanSkills(c, userRoot, path.join(userRoot, "skills"), "user", true);
    await scanSynced(c, userRoot, path.join(userRoot, "skills"));
  }
  for (const d of levels) await scanSkills(c, repo, path.join(d, ".claude", "skills"), "project", false);
  if (userRoot) await scanCommands(c, userRoot, path.join(userRoot, "commands"), "user");
  for (const d of levels) await scanCommands(c, repo, path.join(d, ".claude", "commands"), "project");
  return { ok: true, items: c.items };
}

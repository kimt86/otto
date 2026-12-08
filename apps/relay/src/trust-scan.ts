// 신뢰 질문 카드의 「살펴본 것」(research/2026-10-26-신뢰카드/계획.md 3): 그 폴더(와 git 최상위)에
// Claude Code 가 신뢰한 뒤 스스로 실행할 수 있는 것이 있는지와 크기·개수만 본다. 본문은 core 로 보내지 않는다.
//  - .claude/settings.json · settings.local.json: 있는지·크기, hooks 가 들어 있는지
//  - .mcp.json: MCP 서버 수
//  - .claude/commands·agents(.md 파일 수), .claude/skills(스킬 폴더 수)
//  - CLAUDE.md: 있는지·크기
// git 을 부르지 않는다(.git 이 있는 가장 가까운 위 폴더를 최상위로 본다). 읽기만 한다.
import { lstatSync, readdirSync, readFileSync, statSync, type Dirent } from "node:fs";
import path from "node:path";
import { TRUST_COUNT_MAX, TRUST_SETTINGS_FILES, type TrustSpot } from "@otto/shared";

/** 이보다 큰 설정 파일은 읽지 않는다(읽지 못함으로) */
const MAX_JSON_BYTES = 1024 * 1024;
/** 명령·에이전트 폴더를 이 깊이까지만 센다 */
const MAX_DEPTH = 6;

function fileSize(p: string): number | null {
  try {
    const s = statSync(p);
    return s.isFile() ? s.size : null;
  } catch {
    return null;
  }
}

/** JSON 파일 읽기: 없으면 undefined, 읽지 못하면(깨짐·너무 큼) null */
function readJson(p: string, size: number): unknown {
  if (size > MAX_JSON_BYTES) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as unknown;
  } catch {
    return null;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** .md 파일 수(하위 폴더 포함, 심볼릭 링크 폴더는 따라가지 않음) */
function countMd(dir: string, depth = 0): number {
  if (depth > MAX_DEPTH) return 0;
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let n = 0;
  for (const e of entries) {
    if (n >= TRUST_COUNT_MAX) break;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += countMd(p, depth + 1);
    else if (/\.md$/i.test(e.name) && fileSize(p) !== null) n++;
  }
  return Math.min(n, TRUST_COUNT_MAX);
}

/** 스킬 폴더 수(.claude/skills/<이름>/SKILL.md) */
function countSkills(dir: string): number {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let n = 0;
  for (const e of entries) {
    if (n >= TRUST_COUNT_MAX) break;
    const p = path.join(dir, e.name);
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) {
      try {
        isDir = statSync(p).isDirectory();
      } catch {
        isDir = false;
      }
    }
    if (isDir && fileSize(path.join(p, "SKILL.md")) !== null) n++;
  }
  return n;
}

/** 한 폴더 살펴보기 */
export function scanSpot(dir: string): TrustSpot {
  const claude = path.join(dir, ".claude");
  const settings: TrustSpot["settings"] = [];
  const hooks: TrustSpot["hooks"] = [];
  const unreadable: string[] = [];
  for (const name of TRUST_SETTINGS_FILES) {
    const p = path.join(claude, name);
    const size = fileSize(p);
    if (size === null) continue;
    settings.push({ name, bytes: size });
    const j = readJson(p, size);
    if (j === null) unreadable.push(`.claude/${name}`);
    else if (isObj(j) && isObj(j.hooks) && Object.keys(j.hooks).length > 0) hooks.push(name);
  }
  let mcpServers: number | null = null;
  const mcp = path.join(dir, ".mcp.json");
  const mcpSize = fileSize(mcp);
  if (mcpSize !== null) {
    const j = readJson(mcp, mcpSize);
    if (j === null) {
      unreadable.push(".mcp.json");
      mcpServers = 0;
    } else mcpServers = Math.min(isObj(j) && isObj(j.mcpServers) ? Object.keys(j.mcpServers).length : 0, TRUST_COUNT_MAX);
  }
  return {
    dir,
    settings,
    hooks,
    mcpServers,
    unreadable,
    commands: countMd(path.join(claude, "commands")),
    agents: countMd(path.join(claude, "agents")),
    skills: countSkills(path.join(claude, "skills")),
    claudeMd: fileSize(path.join(dir, "CLAUDE.md")),
  };
}

/** .git(폴더 또는 worktree 의 파일)이 있는 가장 가까운 폴더(자기 포함). 없으면 null */
export function gitTop(dir: string): string | null {
  for (let d = dir; ; d = path.dirname(d)) {
    try {
      lstatSync(path.join(d, ".git"));
      return d;
    } catch {
      // 위로
    }
    if (path.dirname(d) === d) return null;
  }
}

/** 그 폴더, 그리고 다르면 git 최상위 */
export function scanTrust(dir: string): TrustSpot[] {
  const top = gitTop(dir);
  return top && top !== dir ? [scanSpot(dir), scanSpot(top)] : [scanSpot(dir)];
}

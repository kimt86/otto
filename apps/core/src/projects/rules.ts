// 프로젝트 규칙(순수 함수) — 모모 core projects.ts·웹 glance.ts projectRoot 규칙을 OTTO 프로젝트 1급(U20)으로 옮긴 것.
// 프로젝트 = herdr 워크스페이스(세션의 workspace), 없으면 저장소 폴더. herdr 밖에서 돌다 끝난 세션(done·ended)은 넣지 않는다.
// 모모는 이 묶음을 부를 때마다 계산했고, OTTO 는 이것으로 DB 의 projects 를 만들고 잇는다(projects/service.ts).
import type { CcSession } from "@otto/connector-claude-code";

/** 프로젝트 계산에 쓰는 세션(CcService.sessions() 의 모양) */
export type ProjSession = CcSession & { workspace: string | null };

/** 진행 한 줄 글자 수 */
export const DOING_CHARS = 200;
/** 보고판에서 접어 보이는 조용함(승인 기다리는 세션이 없을 때) */
export const QUIET_MS = 24 * 3600_000;
/** 끝남으로 세는 시간 */
export const DONE_MS = 24 * 3600_000;
/** 「30일 조용」 목록에 넣는 조용함 */
export const QUIET_LONG_MS = 30 * 24 * 3600_000;

/**
 * 저장소 안 작업 폴더 꼬리. 모모 팀원 작업 폴더(/.momo-worktrees/…)와 Claude Code worktree(/.claude/worktrees/…)는
 * 같은 저장소로 본다(docs/open-items.md U20).
 */
const WORKTREE_MARKS = ["/.momo-worktrees", "/.claude/worktrees"];

const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
export const ms = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** 세션 폴더 → 저장소 폴더: 작업 폴더 꼬리(…/.momo-worktrees/<브랜치>, …/.claude/worktrees/<이름>)는 뗀다 */
export function projectRoot(cwd: string | null | undefined): string | null {
  if (!cwd) return null;
  let p = trim(cwd);
  for (const mark of WORKTREE_MARKS) {
    const at = p.indexOf(`${mark}/`);
    if (at >= 0) p = p.slice(0, at);
    else if (p.endsWith(mark)) p = p.slice(0, -mark.length);
  }
  return p || null;
}

/**
 * 세션의 저장소 맨 위 폴더(F2-4 — relay caps cc.repoRoot 가 알려 준 git 맨 위 폴더, 작업 폴더 꼬리 뗌). 프로젝트를 cwd 대신 이 폴더로 만든다.
 * 없거나 절대 경로가 아니거나 얕은 폴더(isShallowDir — 홈 자체가 저장소인 dotfiles 등)면 null(그때는 예전처럼 projectRoot(cwd)).
 */
export function repoTop(s: { repoRoot?: string | undefined }): string | null {
  const t = projectRoot(s.repoRoot);
  return t && t.startsWith("/") && !isShallowDir(t) ? t : null;
}

/**
 * 다른 기기의 프로젝트에 붙일 수 있는 저장소 맨 위 폴더: repoTop 에 더해 홈 바로 아래에 clone 한 저장소(~/저장소)도. 홈 자체와 그 위는 아니다.
 * 이런 폴더로 프로젝트를 새로 만들지는 않는다(service.ts observe) — 원격 주소가 같은 프로젝트가 있을 때 그 줄로만 붙는다.
 */
export function gitTop(s: { repoRoot?: string | undefined }): string | null {
  const t = projectRoot(s.repoRoot);
  return t && t.startsWith("/") && (!isShallowDir(t) || homeSpare(t) === 1) ? t : null;
}

/** path 가 root 와 같거나 그 아래인가 */
export function underPath(path: string, root: string): boolean {
  if (!root) return false;
  const r = trim(root);
  return path === r || path.startsWith(r === "/" ? "/" : `${r}/`);
}

/**
 * 얕은 폴더인가: 맨 위(/)·한 칸(/Users 등)·홈(/Users/<이름>, /home/<이름>, /root, /var/root)·홈 바로 아래(~/Projects 등).
 * 새 pane·터미널의 흔한 기본 폴더라, 이런 저장소 줄이 아래 폴더를 잇게 하면 그 아래 저장소를 모두 삼킨다(U20 고침).
 * 얕은 줄은 정확히 같은 폴더만 잇고, 워크스페이스 세션의 얕은 폴더는 줄로 붙이지 않는다(projects/service.ts pathRow·observe).
 * 다른 호스트의 홈은 모르므로 경로 모양으로만 본다.
 */
export function isShallowDir(dir: string): boolean {
  if (trim(dir).split("/").filter(Boolean).length <= 1) return true;
  const n = homeSpare(dir);
  return n !== null && n <= 1;
}

/** 홈에서 몇 칸 아래인가(홈 0, 홈 바로 아래 1, 홈보다 위면 음수). 홈 밖의 경로면 null */
function homeSpare(dir: string): number | null {
  const parts = trim(dir).split("/").filter(Boolean);
  const homeDepth = parts[0] === "Users" || parts[0] === "home" ? 2 : parts[0] === "root" ? 1 : parts[0] === "var" && parts[1] === "root" ? 2 : null;
  return homeDepth === null ? null : parts.length - homeDepth;
}

/**
 * 세션의 마지막 활동 시각. updatedAt 은 herdr 스냅숏(1분마다)에도 바뀌어 쉬는 세션도 늘 최근이 되므로 쓰지 않는다 —
 * 상태가 바뀐 때·마지막 요청·마지막 답·시작·끝난 때 중 가장 늦은 것.
 */
export function activityAt(s: Pick<CcSession, "stateAt" | "lastPromptAt" | "lastMessageAt" | "startedAt" | "endedAt">): number | null {
  const all = [s.stateAt, s.lastPromptAt, s.lastMessageAt, s.startedAt, s.endedAt].map(ms).filter((x): x is number => x !== null);
  return all.length ? Math.max(...all) : null;
}

/**
 * 프로젝트에 넣는 세션인가. herdr 밖에서 돌다 끝난 세션(done·ended)은 뺀다(모모 2026-10-23 결정 — 헤드리스 `claude -p` 자동 실행이
 * 하루 수백 개 쌓여 한 묶음을 부풀림). herdr 밖이라도 살아 있는 세션은 그대로 센다.
 */
// ACP 세션(O-58 — agent 칸)은 herdr 밖이지만 사용자가 띄운 대화형 세션이라 끝나도 프로젝트에 넣는다(헤드리스 자동 실행이 아니다)
export const inProjects = (s: Pick<CcSession, "viaHerdr" | "state"> & { agent?: string | undefined }): boolean => s.viaHerdr || !!s.agent || (s.state !== "done" && s.state !== "ended");

const clip = (s: string) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > DOING_CHARS ? `${one.slice(0, DOING_CHARS - 1)}…` : one;
};
export const clipDoing = clip;

/** CURRENT.md 「## 진행 중」 칸의 첫 `- ` 항목 한 줄(DOING_CHARS 자 안). 칸·항목이 없으면 null */
export function doingFromDoc(text: string): string | null {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+진행\s*중\s*$/.test(l.trim()));
  if (start < 0) return null;
  for (const l of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(l.trim())) break;
    const m = /^[-*]\s+(.*)$/.exec(l.trim());
    if (m && m[1]!.trim()) return clip(m[1]!.trim());
  }
  return null;
}

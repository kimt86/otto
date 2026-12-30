// 웹에서 새 Claude Code 세션 띄우기: herdr 새 탭(그 폴더) → agent.start(claude) → (있으면) 첫 요청.
// 처음 여는 폴더의 "이 폴더를 믿습니까?"는 사용자가 승인 카드로 답한다(2026-10-26 사용자 결정 — research/2026-10-26-신뢰카드/계획.md).
// OTTO(에이전트·자동 승인)는 여전히 답하지 않는다(2026-10-19 결정 중 그 부분은 그대로).
//  - 미리 신뢰 기록(~/.claude.json)으로 거절하지 않는다. 신뢰 질문이 뜨면 아무 키도 누르지 않고 탭을 둔 채 「신뢰 질문 대기」를 돌려준다
//    (살펴본 것 — trust-scan.ts — 만, 화면 원문은 보내지 않음). 사용자가 카드로 답하면 answerTrust: 화면을 다시 보고 수락 키 하나 / 키 없이 탭 닫기.
//    10분(TRUST_WAIT_MS) 안에 답이 없으면 화면이 그대로일 때 탭을 닫는다(옛 core 와 섞여 돌 때도 같다).
//  - 신뢰 기록은 고를 폴더 목록(folders)에만 쓴다: ~/.claude.json 의 projects[<경로>].hasTrustDialogAccepted. 신뢰한 폴더의 하위 폴더도 묻지 않는다
//    (~/Projects 만 true 인데 ~/Projects/momo 는 false 인 채로 질문 없이 열림 — 2026-10-19 실측, 2026-10-26 soom 도 같음). isTrusted 참고.
//  - herdr agent.start 는 바로(launch_pending) 돌아오고, 그 사이 agent.prompt 는 "not an active named agent" 로 거절된다.
//    신뢰 질문이 떠 있어도 interactive_ready 가 된다 → 화면의 입력칸과 herdr 의 준비(agent.get: launch_pending 없음 + interactive_ready)를 둘 다 본다
//    (2026-10-19 실측: 시작 뒤 약 3.4초).
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isTrustScreen, MAX_FOLDERS, sameTrustPath, trustAcceptKeys, TRUST_WAIT_MS, trustScreenPath, type CoreToRelay, type RelayToCore, type SessionFolder, type TrustAsk } from "@otto/shared";
import { claudeMissing } from "./claude-args.ts";
import { attachedInInput, type PromptSender } from "./prompt.ts";
import { scanTrust } from "./trust-scan.ts";
import { t as tr } from "./i18n.ts";

export class StartError extends Error {}

/** ~/.claude.json 의 신뢰한 폴더들 */
export function trustedRoots(claudeJson: unknown): string[] {
  const projects = (claudeJson as { projects?: Record<string, { hasTrustDialogAccepted?: unknown }> } | null)?.projects;
  if (!projects || typeof projects !== "object") return [];
  return Object.entries(projects)
    .filter(([p, v]) => path.isAbsolute(p) && v?.hasTrustDialogAccepted === true)
    .map(([p]) => p);
}

/** 끝의 / 를 뗀다(루트 "/" 는 그대로) */
const trimSlash = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") || "/" : p);

/** child 가 parent 의 하위 폴더인가(경로 조각 단위 — /a/Projects-old 는 /a/Projects 아래가 아니다) */
const isUnder = (child: string, parent: string) => child !== parent && child.startsWith(parent === "/" ? "/" : `${parent}/`);

/**
 * 그 폴더를 신뢰했나: 그 폴더 자체나 위 폴더 중 하나가 신뢰돼 있으면 된다.
 *  - 까닭: Claude Code 2.1.310 은 cwd 에서 위로 올라가며 조상 폴더의 hasTrustDialogAccepted 를 찾는다
 *    (바이너리 읽기 — research/2026-10-26-soom-보기전용/K-claude-신뢰코드.txt). 2026-10-26 사용자 관찰: ~/Projects 만 true 이고
 *    ~/Projects/soom 은 false(이미 git 저장소)인데 신뢰 질문 없이 떴다. 예전 규칙(그 폴더 자체만, 2026-10-20 실측)은
 *    Claude Code 가 묻지 않는 폴더를 거절했다.
 *  - Claude Code 가 그래도 물을 수 있는 경우가 있다(저장소 뿌리에서 거슬러 오르기를 멈추는 것으로 보임 — 가설). 그때는 사용자가 카드로 답한다
 *    (2026-10-26 신뢰카드). 이 판단은 이제 고를 폴더 목록에만 쓰고, start() 는 미리 거절하지 않는다.
 *  - 홈의 조상(/, /Users)에 붙은 신뢰는 하위 폴더로 이어 주지 않는다 — 한 번의 실수로 모든 폴더가 열리지 않게. 그 폴더 자체면 된다.
 *  - 팀원 worktree(<저장소>/.momo-worktrees/*)는 저장소 아래라 저절로 들어간다.
 */
export function isTrusted(dir: string, roots: string[], home: string = os.homedir()): boolean {
  const d = trimSlash(dir);
  const h = trimSlash(home);
  return roots.some((raw) => {
    const r = trimSlash(raw);
    if (d === r) return true;
    if (isUnder(h, r)) return false;
    return isUnder(d, r);
  });
}

/** 임시 폴더(시험용 등)는 목록에 띄우지 않는다(직접 쓰면 신뢰한 곳이면 된다) */
const isTemp = (p: string) => /^\/(private\/)?(tmp|var\/folders)\//.test(p);

/**
 * 고를 수 있는 폴더: 최근 세션 폴더(신뢰한 것만) → 신뢰한 폴더(가나다순). 겹치면 한 번만.
 * 신뢰한 폴더의 하위 폴더를 훑어 넣지는 않는다(최근 세션 폴더는 위 폴더 신뢰로도 들어간다 — isTrusted). listDirs 는 예전 호출 모양을 위해 남김(쓰지 않음).
 */
export function folderChoices(roots: string[], recent: string[], _listDirs: (p: string) => string[], isDir: (p: string) => boolean): SessionFolder[] {
  const out: SessionFolder[] = [];
  const seen = new Set<string>();
  const add = (p: string, isRecent: boolean) => {
    if (seen.has(p) || out.length >= MAX_FOLDERS) return;
    seen.add(p);
    out.push({ path: p, recent: isRecent });
  };
  // 팀원 worktree 작업 폴더는 팀장이 만들고 치운다 — 고를 폴더에 넣지 않는다
  for (const p of recent) if (isTrusted(p, roots) && !isTemp(p) && !p.includes(`/${WORKTREES_DIR}/`) && isDir(p)) add(p, true);
  const rest: string[] = [];
  for (const r of roots) {
    if (isTemp(r) || !isDir(r)) continue;
    rest.push(r);
  }
  for (const p of rest.sort((a, b) => a.localeCompare(b))) add(p, false);
  return out;
}

/**
 * herdr agent 이름: 소문자로 시작, 소문자·숫자·-·_ 만, 1~32자(어기면 invalid_agent_name).
 * 폴더 이름을 맞춰 쓴다(2026-10-20: "Projects" 폴더에서 새 세션이 이 오류로 실패). 탭 이름은 폴더 이름 그대로.
 */
export function agentName(folder: string): string {
  const s = folder
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 32)
    .replace(/-+$/, "");
  return s || "claude";
}

/** 팀원 세션의 worktree 작업 폴더(저장소 안, git 은 무시) */
export const WORKTREES_DIR = ".momo-worktrees";

/** 저장소의 .git/info/exclude 에 .momo-worktrees/ 를 넣는다(그 저장소에만, 커밋되지 않음) */
export function excludeWorktrees(repo: string): void {
  const gitDir = path.join(repo, ".git");
  try {
    if (!statSync(gitDir).isDirectory()) return; // 이미 worktree 안이면 그대로
    const file = path.join(gitDir, "info", "exclude");
    mkdirSync(path.dirname(file), { recursive: true });
    let cur = "";
    try {
      cur = readFileSync(file, "utf8");
    } catch {
      // 처음
    }
    if (!cur.split("\n").some((l) => l.trim() === `${WORKTREES_DIR}/`)) appendFileSync(file, `${cur && !cur.endsWith("\n") ? "\n" : ""}${WORKTREES_DIR}/\n`);
  } catch {
    // git 저장소가 아니면 herdr 가 실패를 알려 준다
  }
}

/**
 * 다른 에이전트 화면이 고르기·확인 창인가(O-55 — 첫 요청을 그 창에 넣지 않으려고). 넓게 잡는다: 놓치면 글이 창으로 가고, 잘못 잡으면 첫 요청을
 * 안 보내고 메모만 남길 뿐이다. agy 신뢰 창 「Do you trust the contents of this project? … ↑/↓ Navigate · enter Confirm」(2026-12-15 실측).
 */
export function agentAsks(screen: string): boolean {
  return /Do you trust|↑\/↓|\(y\/n\)|\[y\/n\]|enter (to )?confirm|Press enter to continue/i.test(screen);
}

export type StartScreen = "trust" | "ready" | "starting" | "missing";

/** 막 띄운 Claude Code 화면: 신뢰 질문 / 입력칸이 뜸 / claude 명령이 없음 / 아직 */
export function startScreen(screen: string): StartScreen {
  if (isTrustScreen(screen)) return "trust";
  if (attachedInInput(screen) !== null) return "ready";
  return claudeMissing(screen) ? "missing" : "starting";
}

export interface StartHerdr {
  /** 지킴이에서 칸을 열고 바로 띄운다. null 이면 지킴이가 없다 — 아래 herdr 길로 */
  openAgent?(o: { cwd: string; agent: string; label: string; key?: string | undefined; workspace?: string | undefined }): Promise<{ pane: string } | null>;
  /** 띄우고 이름·첫 요청을 넣는 동안 그 칸의 사람 입력을 막는다. 돌려준 함수로 푼다 */
  hold?(pane: string): () => void;
  /** 그 폴더의 워크스페이스에 새 탭. 맞는 워크스페이스가 없어 새로 열었으면 newWorkspace */
  createTab(cwd: string, label: string): Promise<{ tabId: string; pane: string; newWorkspace?: string }>;
  startClaude(pane: string, name: string): Promise<void>;
  /** Claude 가 아닌 에이전트(O-55) — herdr 가 준비될 때까지 기다렸다 돌아온다 */
  startAgent?(pane: string, name: string, kind: string): Promise<void>;
  /** 칸의 에이전트·준비·상태(O-55 — herdr agent.get) */
  agentState?(pane: string): Promise<{ agent: string | null; ready: boolean; status: string }>;
  /** herdr agent.prompt(글 + Enter, O-55) */
  prompt?(pane: string, text: string): Promise<void>;
  closeTab(tabId: string): Promise<void>;
  closeWorkspace(workspaceId: string): Promise<void>;
  createWorktree(repo: string, branch: string, base: string | undefined, path: string, label: string): Promise<{ workspace: string; pane: string }>;
  removeWorktree(workspace: string): Promise<void>;
  readVisible(pane: string): Promise<string>;
  /** herdr 가 그 pane 의 Claude Code 에 프롬프트를 받을 준비가 됐나 */
  agentReady(pane: string): Promise<boolean>;
  /** 키 누르기(신뢰 질문 수락 키 하나만 쓴다) */
  sendKeys(pane: string, keys: string[]): Promise<void>;
}

export interface StartTiming {
  /** 입력칸이 뜨기를 기다리는 최대 시간 */
  readyTimeoutMs: number;
  pollMs: number;
  /** 신뢰 질문에 사용자의 답을 기다리는 시간(넘으면 탭을 닫는다). 기본 10분 */
  trustWaitMs?: number;
  /** 다른 에이전트가 준비된 뒤 묻는 창이 뜨는지 더 지켜보는 시간(O-55, 기본 1.5초) */
  settleMs?: number;
}

/** 띄운 결과: pane(과 메모·worktree) 또는 신뢰 질문 대기 */
export type StartOutcome = { pane: string; note?: string; workspace?: string; worktreePath?: string } | { trust: TrustAsk };

/** 신뢰 답 결과. accepted 면 세션이 뜬 것(note·workspace·worktreePath 는 start 와 같은 뜻) */
export type TrustAnswer =
  | { outcome: "accepted"; pane: string; note?: string; workspace?: string; worktreePath?: string }
  | { outcome: "declined" | "mismatch" | "gone"; pane?: string };

/** 신뢰 질문 대기 하나(relay 메모리에만 — relay 가 다시 켜지면 잊는다) */
interface PendingTrust {
  pane: string;
  /** 화면에 보일 수 있는 이 폴더 경로들(실제 경로, 적은 경로) */
  paths: string[];
  close: () => Promise<void>;
  extra: { workspace?: string; worktreePath?: string };
  name: string | undefined;
  prompt: string | undefined;
  timer: NodeJS.Timeout;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class SessionStarter {
  private readonly herdr: StartHerdr;
  private readonly prompts: Pick<PromptSender, "send">;
  private readonly readClaudeJson: () => unknown;
  private readonly timing: StartTiming;
  private readonly log: (m: string) => void;
  private readonly trusts = new Map<string, PendingTrust>();

  constructor(
    herdr: StartHerdr,
    prompts: Pick<PromptSender, "send">,
    readClaudeJson: () => unknown = () => JSON.parse(readFileSync(path.join(os.homedir(), ".claude.json"), "utf8")),
    timing: StartTiming = { readyTimeoutMs: 20_000, pollMs: 400 },
    log: (m: string) => void = () => {},
  ) {
    this.herdr = herdr;
    this.prompts = prompts;
    this.readClaudeJson = readClaudeJson;
    this.timing = timing;
    this.log = log;
  }

  private roots(): string[] {
    try {
      return trustedRoots(this.readClaudeJson());
    } catch {
      return [];
    }
  }

  folders(recent: string[]): SessionFolder[] {
    return folderChoices(this.roots(), recent, listDirs, isDir);
  }

  /** 기다리는 신뢰 질문 수(시험·로그용) */
  get pendingTrusts(): number {
    return this.trusts.size;
  }

  /**
   * 띄운 pane 과 메모(첫 요청을 못 보냈을 때 등)를 돌려준다. 이름이 있으면 첫 요청 전에 /rename 으로 붙인다.
   * 미리 신뢰 기록(~/.claude.json)으로 거절하지 않는다(2026-10-26 신뢰카드). 신뢰 질문이 뜨면 아무 키도 누르지 않고 탭을 둔 채
   * { trust } 를 돌려준다 — 사용자가 카드로 답하면 answerTrust 가 잇는다. trustWaitMs 안에 답이 없으면 탭을 닫는다.
   */
  async start(cwd: string, prompt?: string, name?: string, worktree?: { branch: string; base?: string | undefined }, agent?: string, key?: string): Promise<StartOutcome> {
    const written = cwd;
    if (cwd === "~" || cwd.startsWith("~/")) cwd = path.join(os.homedir(), cwd.slice(1));
    let dir: string;
    try {
      dir = realpathSync(cwd);
    } catch {
      throw new StartError(tr("relay.startNoFolder"));
    }
    if (!isDir(dir)) throw new StartError(tr("relay.notFolder"));

    const label = path.basename(dir) || dir;
    // worktree: 저장소 안 .momo-worktrees/<브랜치> 에 새 작업 폴더(worktree 는 저장소의 신뢰를 이어받는다), git 이 그 폴더를 무시하게
    let opened: { pane: string; close: () => Promise<void>; extra: { workspace?: string; worktreePath?: string }; runDir: string; launched?: boolean };
    const kind = agent || "claude";
    if (worktree) {
      const wt = path.join(dir, WORKTREES_DIR, worktree.branch.replace(/[/]/g, "-"));
      excludeWorktrees(dir);
      const r = await this.herdr.createWorktree(dir, worktree.branch, worktree.base, wt, name?.trim() || worktree.branch);
      // 띄우다 실패하면 작업 폴더를 치우고, 아무 일도 안 한 새 브랜치(-d 는 합쳐진 것만 지운다)도 지워 같은 이름으로 다시 띄울 수 있게
      const close = async () => {
        await this.herdr.removeWorktree(r.workspace);
        await new Promise<void>((res) => execFile("git", ["-C", dir, "branch", "-d", worktree.branch], () => res()));
      };
      opened = { pane: r.pane, close, extra: { workspace: r.workspace, worktreePath: wt }, runDir: wt };
      // 지킴이가 있으면 작업 폴더만 만들어졌다(칸 없음) — 거기서 연다
      if (!r.pane) {
        const label = name?.trim() || worktree.branch;
        const k = await Promise.resolve(this.herdr.openAgent?.({ cwd: wt, agent: kind, label, key, workspace: label })).catch(async (e: unknown) => {
          await close().catch(() => {});
          throw new StartError(tr("relay.startFailed", { error: errText(e) }));
        });
        if (!k) {
          await close().catch(() => {});
          throw new StartError(tr("relay.startFailed", { error: tr("relay.keeperDown") }));
        }
        opened = { ...opened, pane: k.pane, launched: true };
      }
    } else if (this.herdr.openAgent) {
      const k = await this.herdr.openAgent({ cwd: dir, agent: kind, label: name?.trim() || label, key }).catch((e: unknown) => {
        throw new StartError(tr("relay.startFailed", { error: errText(e) }));
      });
      opened = k ? { pane: k.pane, close: () => this.herdr.closeTab(k.pane), extra: {}, runDir: dir, launched: true } : await this.openTab(dir, label);
    } else opened = await this.openTab(dir, label);
    const release = this.herdr.hold?.(opened.pane);
    try {
      return await this.launch(opened, { kind, label, name, prompt, paths: worktree ? [opened.runDir] : [dir, cwd, written] });
    } finally {
      release?.();
    }
  }

  /** herdr 새 탭 */
  private async openTab(dir: string, label: string) {
    const t = await this.herdr.createTab(dir, label);
    const close = t.newWorkspace ? () => this.herdr.closeWorkspace(t.newWorkspace!) : () => this.herdr.closeTab(t.tabId);
    return { pane: t.pane, close, extra: {}, runDir: dir };
  }

  private async launch(
    opened: { pane: string; close: () => Promise<void>; extra: { workspace?: string; worktreePath?: string }; runDir: string; launched?: boolean },
    o: { kind: string; label: string; name: string | undefined; prompt: string | undefined; paths: string[] },
  ): Promise<StartOutcome> {
    const { name, prompt, label } = o;
    const { pane } = opened;
    // Claude 가 아닌 에이전트(O-55): Claude 전용 단계(신뢰 카드·/rename·입력칸 기다림)는 건너뛴다
    if (o.kind !== "claude") return this.startOther(opened, o.kind, name?.trim() || label, prompt);
    try {
      if (!opened.launched) await this.startUnique(pane, agentName(name?.trim() || label));
      const screen = await this.waitScreen(pane);
      if (screen === "trust") return { trust: this.holdTrust(opened, o.paths, name, prompt) };
      // 셸이 claude 를 못 찾음(지우는 중·업데이트 중): 셸만 남은 칸을 두지 않고 까닭을 말한다
      if (screen === "missing") {
        await opened.close().catch(() => {});
        throw new StartError(tr("relay.startNoClaude"));
      }
      return { pane, ...opened.extra, ...(await this.finish(pane, screen, name, prompt)) };
    } catch (e) {
      if (e instanceof StartError) throw e;
      // 띄우다 실패하면 빈 탭·작업 폴더를 남기지 않는다
      await opened.close().catch(() => {});
      throw new StartError(tr("relay.startFailed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }

  /**
   * 다른 에이전트 띄우기(O-55): herdr agent.start --kind → (첫 요청이 있고 질문 창이 아니면) agent.prompt.
   * 처음 여는 폴더에서 에이전트가 묻는 창(agy 의 「Do you trust …」 등 — herdr 상태 blocked)은 OTTO 가 답하지 않는다: 첫 요청을 보내지 않고
   * 메모로 알려, 사용자가 화면 보기에서 키로 답한다. 띄우다 실패하면 탭을 닫는다.
   */
  private async startOther(opened: { pane: string; close: () => Promise<void>; extra: { workspace?: string; worktreePath?: string }; launched?: boolean }, kind: string, label: string, prompt: string | undefined): Promise<StartOutcome> {
    const { pane } = opened;
    if (!opened.launched && !this.herdr.startAgent) throw new StartError(tr("relay.startFailed", { error: "startAgent" }));
    try {
      if (!opened.launched) await this.startUnique(pane, agentName(label), kind);
    } catch (e) {
      await opened.close().catch(() => {});
      throw new StartError(tr("relay.startFailed", { error: e instanceof Error ? e.message : String(e) }));
    }
    this.log(`새 ${kind} 세션 ${pane}`);
    // herdr 가 그 에이전트를 알아보고 입력을 받을 준비가 될 때까지(최대 readyTimeoutMs). 늦으면 첫 요청은 보내지 않고 메모
    const until = Date.now() + this.timing.readyTimeoutMs;
    let info: { agent: string | null; ready: boolean; status: string } | null = null;
    for (;;) {
      info = (await this.herdr.agentState?.(pane).catch(() => null)) ?? null;
      if ((info?.agent === kind && info.ready) || Date.now() >= until) break;
      await sleep(this.timing.pollMs);
    }
    const ready = info?.agent === kind && info.ready;
    // 준비된 직후엔 idle 이었다가 곧 묻는 창(blocked)으로 바뀌었다(2026-12-15 agy 실측) — 잠깐 더 보고, 화면에 고르기 창 꼴이 있어도 묻는 것으로 친다
    let asking = false;
    if (ready) {
      const settle = Date.now() + (this.timing.settleMs ?? 1500);
      for (;;) {
        const st = (await this.herdr.agentState?.(pane).catch(() => null)) ?? info;
        const screen = await this.herdr.readVisible(pane).catch(() => "");
        if (st?.status === "blocked" || agentAsks(screen)) {
          asking = true;
          break;
        }
        if (Date.now() >= settle) break;
        await sleep(this.timing.pollMs);
      }
    }
    if (!ready) return { pane, ...opened.extra, ...(prompt?.trim() ? { note: tr("relay.latePrompt") } : {}) };
    if (!prompt?.trim()) return { pane, ...opened.extra, ...(asking ? { note: tr("relay.agentAsking") } : {}) };
    if (asking || !this.herdr.prompt) return { pane, ...opened.extra, note: tr("relay.agentAskingPrompt") };
    try {
      await this.herdr.prompt(pane, prompt);
      return { pane, ...opened.extra };
    } catch {
      return { pane, ...opened.extra, note: tr("relay.latePrompt") };
    }
  }

  /** 신뢰 질문 대기를 만든다: 살펴본 것(파일이 있는지·크기·개수)을 모으고, 기다릴 시간이 다 되면 탭을 닫는다 */
  private holdTrust(opened: { pane: string; close: () => Promise<void>; extra: { workspace?: string; worktreePath?: string }; runDir: string }, paths: string[], name: string | undefined, prompt: string | undefined): TrustAsk {
    const id = randomBytes(12).toString("base64url");
    const waitMs = this.timing.trustWaitMs ?? TRUST_WAIT_MS;
    const timer = setTimeout(() => void this.expireTrust(id), waitMs);
    timer.unref?.();
    this.trusts.set(id, { pane: opened.pane, paths: [...new Set(paths)], close: opened.close, extra: opened.extra, name, prompt, timer });
    this.log(`신뢰 질문 대기 ${opened.pane} ${opened.runDir} — ${Math.round(waitMs / 1000)}초 안에 답이 없으면 탭을 닫음`);
    return { id, cwd: opened.runDir, pane: opened.pane, expiresAt: new Date(Date.now() + waitMs).toISOString(), spots: scanTrust(opened.runDir) };
  }

  /** 그 pane 이 아직 이 대기의 신뢰 질문인가(신뢰 화면이고, 보이는 경로가 이 폴더) */
  private async stillAsking(p: PendingTrust): Promise<boolean> {
    const screen = await this.herdr.readVisible(p.pane).catch(() => "");
    if (!isTrustScreen(screen)) return false;
    const shown = trustScreenPath(screen);
    return shown !== null && sameTrustPath(shown, p.paths, os.homedir());
  }

  /** 기다릴 시간이 다 됨: 화면이 그대로면 키 없이 탭을 닫는다(사용자가 터미널에서 먼저 답했으면 그대로 둔다) */
  private async expireTrust(id: string): Promise<void> {
    const p = this.trusts.get(id);
    if (!p) return;
    this.trusts.delete(id);
    if (await this.stillAsking(p)) {
      await p.close().catch(() => {});
      this.log(`신뢰 질문 만료 ${p.pane} — 키 없이 탭을 닫음`);
    } else this.log(`신뢰 질문 만료 ${p.pane} — 화면이 바뀌어 탭을 그대로 둠`);
  }

  /**
   * 사용자가 카드로 고른 신뢰 답. 먼저 그 pane 화면이 아직 같은 폴더의 신뢰 질문인지 다시 본다 — 아니면 아무 키도 누르지 않는다(mismatch).
   *  - 수락: 수락 키(TRUST_ACCEPT_KEY) 하나만 보내고, 입력칸이 뜨면 원래 흐름(이름 /rename, 첫 요청)을 잇는다.
   *    키를 보낸 뒤에도 신뢰 질문이 그대로면 탭을 닫고 실패(StartError)로.
   *  - 거절: 키 없이 탭을 닫는다.
   *  모르는 대기(만료됨·relay 재시작)는 gone.
   */
  async answerTrust(id: string, accept: boolean): Promise<TrustAnswer> {
    const p = this.trusts.get(id);
    if (!p) return { outcome: "gone" };
    // 같은 대기에 두 번 답하지 않게 바로 뺀다
    this.trusts.delete(id);
    clearTimeout(p.timer);
    if (!(await this.stillAsking(p))) {
      this.log(`신뢰 답 ${accept ? "수락" : "거절"} ${p.pane} — 화면이 신뢰 질문이 아니라 아무것도 누르지 않음`);
      return { outcome: "mismatch", pane: p.pane };
    }
    if (!accept) {
      await p.close().catch(() => {});
      this.log(`신뢰 거절 ${p.pane} — 키 없이 탭을 닫음`);
      return { outcome: "declined", pane: p.pane };
    }
    // 고른 줄을 보고 키를 정한다(2.1.341 부터 숫자 키가 안 먹음 — cc-trust.ts TRUST_ACCEPT_KEY)
    const keys = trustAcceptKeys(await this.herdr.readVisible(p.pane).catch(() => ""));
    if (!keys) {
      await p.close().catch(() => {});
      throw new StartError(tr("relay.trustNoCursor"));
    }
    const release = this.herdr.hold?.(p.pane);
    await this.herdr.sendKeys(p.pane, keys).catch((e: unknown) => {
      release?.();
      throw e;
    });
    this.log(`신뢰 수락 ${p.pane} — ${keys.join(" ")} 보냄`);
    try {
      const screen = await this.waitScreen(p.pane, true);
      if (screen === "trust") {
        await p.close().catch(() => {});
        throw new StartError(tr("relay.trustStuck"));
      }
      return { outcome: "accepted", pane: p.pane, ...p.extra, ...(await this.finish(p.pane, screen, p.name, p.prompt)) };
    } catch (e) {
      if (e instanceof StartError) throw e;
      throw new StartError(tr("relay.trustContinueFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      release?.();
    }
  }

  /** 입력칸이 뜬 뒤의 원래 흐름: 이름(/rename) → 첫 요청. 화면이 늦으면 보내지 않고 메모 */
  private async finish(pane: string, screen: StartScreen, name: string | undefined, prompt: string | undefined): Promise<{ note?: string }> {
    const hasName = !!name?.trim();
    const hasPrompt = !!prompt?.trim();
    if (!hasName && !hasPrompt) return {};
    if (screen !== "ready") return { note: tr(hasName && hasPrompt ? "relay.lateNameAndPrompt" : hasName ? "relay.lateName" : "relay.latePrompt") };
    // /rename 은 Claude Code 안에서 바로 끝나는 명령 — 결과("Session renamed")가 보일 때까지 잠깐 기다린 뒤 첫 요청
    if (name?.trim()) {
      await this.prompts.send(pane, `/rename ${name.trim()}`, []);
      await this.waitRenamed(pane);
    }
    if (prompt?.trim()) await this.prompts.send(pane, prompt, []);
    return {};
  }

  /**
   * herdr agent 이름은 겹치면 안 된다(agent_name_taken — 2026-10-20 같은 폴더에 두 번째 세션이 실패). 겹치면 -2, -3 … 을 붙여 다시.
   */
  private async startUnique(pane: string, base: string, kind = "claude"): Promise<void> {
    for (let i = 1; ; i++) {
      const n = i === 1 ? base : `${base.slice(0, 32 - String(i).length - 1)}-${i}`;
      try {
        if (kind === "claude") await this.herdr.startClaude(pane, n);
        else await this.herdr.startAgent!(pane, n, kind);
        return;
      } catch (e) {
        if (i >= 9 || !/agent_name_taken/.test(e instanceof Error ? e.message : String(e))) throw e;
      }
    }
  }

  /** /rename 결과가 화면에 보일 때까지(최대 readyTimeoutMs/4) */
  private async waitRenamed(pane: string): Promise<void> {
    const until = Date.now() + this.timing.readyTimeoutMs / 4;
    while (Date.now() < until) {
      if (/Session renamed/i.test(await this.herdr.readVisible(pane).catch(() => ""))) return;
      await sleep(this.timing.pollMs);
    }
  }

  /** 화면이 정해질 때까지(최대 readyTimeoutMs). afterTrust: 수락 키를 보낸 뒤 — 신뢰 질문이 사라질 때까지 기다린다 */
  private async waitScreen(pane: string, afterTrust = false): Promise<StartScreen> {
    const until = Date.now() + this.timing.readyTimeoutMs;
    for (;;) {
      let s = startScreen(await this.herdr.readVisible(pane).catch(() => ""));
      if (s === "ready" && !(await this.herdr.agentReady(pane).catch(() => false))) s = "starting";
      if (Date.now() >= until) return s;
      if (s === "ready" || s === "missing" || (s === "trust" && !afterTrust)) return s;
      await sleep(this.timing.pollMs);
    }
  }
}

// 새 relay + 옛 core(신뢰 카드를 모름)일 때 core 가 그대로 보일 글. 새 core 는 이 글 대신 카드를 만든다.
// 사용자가 그 사이 herdr 탭에서 직접 답하면 relay 는 탭을 닫지 않는다(만료 때 화면을 다시 봄).
export const trustWaitMessage = (): string => tr("relay.trustWait");

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * session.start 를 받아 띄우고 core 에 돌려줄 session.start.result 를 만든다(main.ts 와 시험이 같이 쓴다).
 * 신뢰 질문이면 ok=false + trust(옛 core 는 trust 를 버리고 error 글만 보인다). 화면 원문·파일 본문은 싣지 않는다.
 */
export async function startReply(starter: Pick<SessionStarter, "start">, m: Extract<CoreToRelay, { t: "session.start" }>): Promise<Extract<RelayToCore, { t: "session.start.result" }>> {
  try {
    const r = await starter.start(m.cwd, m.prompt, m.name, m.worktree, m.agent, m.cmdId);
    if ("trust" in r) return { t: "session.start.result", cmdId: m.cmdId, ok: false, error: trustWaitMessage(), pane: r.trust.pane, trust: r.trust };
    return {
      t: "session.start.result",
      cmdId: m.cmdId,
      ok: true,
      pane: r.pane,
      ...(r.note ? { note: r.note } : {}),
      ...(r.workspace ? { workspace: r.workspace } : {}),
      ...(r.worktreePath ? { worktreePath: r.worktreePath } : {}),
    };
  } catch (e) {
    return { t: "session.start.result", cmdId: m.cmdId, ok: false, error: e instanceof StartError ? e.message : errText(e) };
  }
}

/** session.trust 를 받아 답하고 session.trust.result 를 만든다(main.ts 와 시험이 같이 쓴다) */
export async function trustReply(starter: Pick<SessionStarter, "answerTrust">, m: Extract<CoreToRelay, { t: "session.trust" }>): Promise<Extract<RelayToCore, { t: "session.trust.result" }>> {
  try {
    const r = await starter.answerTrust(m.trustId, m.accept);
    if (r.outcome === "accepted")
      return {
        t: "session.trust.result",
        cmdId: m.cmdId,
        ok: true,
        outcome: "accepted",
        pane: r.pane,
        ...(r.note ? { note: r.note } : {}),
        ...(r.workspace ? { workspace: r.workspace } : {}),
        ...(r.worktreePath ? { worktreePath: r.worktreePath } : {}),
      };
    return { t: "session.trust.result", cmdId: m.cmdId, ok: r.outcome === "declined", outcome: r.outcome, ...(r.pane ? { pane: r.pane } : {}) };
  } catch (e) {
    return { t: "session.trust.result", cmdId: m.cmdId, ok: false, error: e instanceof StartError ? e.message : tr("relay.trustAnswerFailed", { error: errText(e) }) };
  }
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function listDirs(p: string): string[] {
  try {
    return readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

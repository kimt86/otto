// 「지금 상황」 재료 모으기(O-30) — 프로젝트·세션·맡긴 일·회의록·git log(읽기만).
// git 은 이 맥에 있는 저장소만(`git -C <폴더> log -10`, 3초). 다른 맥의 저장소는 relay 로 읽지 않는다(커밋은 덤 재료).
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { BriefMaterial, BriefSession } from "./brief.ts";
import { activityAt, type ProjSession } from "./rules.ts";

export interface BriefSources {
  name: string;
  repos: { host: string; path: string }[];
  /** 이 맥의 폴더인가 — git log 는 이 맥의 저장소만 읽는다(다른 기기의 경로가 여기에도 있으면 남의 커밋이 섞인다) */
  isLocal: (host: string) => boolean;
  sessions: ProjSession[];
  displayName: (s: ProjSession) => string;
  doc: () => Promise<BriefMaterial["doc"]>;
  tasks?: (() => { title: string; status: string; updatedAt: string }[]) | undefined;
  notes?: (() => { title: string | null; startedAt: string }[]) | undefined;
  /** git log 제목(없으면 이 맥의 git 으로) */
  gitLog?: (dir: string) => Promise<{ subject: string; date: string }[]>;
}

/** 이 맥의 저장소면 git log -10 제목·날짜(읽기만). 아니면 빈 목록 */
export function localGitLog(dir: string, timeoutMs = 3000): Promise<{ subject: string; date: string }[]> {
  if (!path.isAbsolute(dir) || !existsSync(path.join(dir, ".git"))) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile("git", ["-C", dir, "log", "-10", "--no-merges", "--format=%cI%x09%s"], { timeout: timeoutMs, maxBuffer: 256 * 1024 }, (err, out) => {
      if (err) return resolve([]);
      resolve(
        String(out)
          .split("\n")
          .map((l) => l.split("\t"))
          .filter((p) => p.length >= 2 && p[1]!.trim())
          .map(([date, ...rest]) => ({ date: date!, subject: rest.join("\t").trim() })),
      );
    });
  });
}

const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());

export async function briefMaterial(src: BriefSources): Promise<BriefMaterial> {
  const sessions: BriefSession[] = [...src.sessions]
    .sort((a, b) => (activityAt(b) ?? 0) - (activityAt(a) ?? 0))
    .slice(0, 6)
    .map((s) => {
      const sit = s.situation && s.situation.from === s.lastMessageAt ? s.situation : null;
      return {
        name: src.displayName(s),
        state: s.state,
        at: iso(activityAt(s)),
        prompt: s.lastPrompt?.trim() || null,
        last: s.lastMessage?.trim() || null,
        task: s.state === "working" ? s.taskLine?.trim() || null : null,
        did: sit?.did?.trim() || null,
        wait: sit?.wait?.trim() || null,
      };
    });
  const gitLog = src.gitLog ?? ((d: string) => localGitLog(d));
  const repos = src.repos.filter((r) => src.isLocal(r.host)).slice(0, 3);
  const [doc, commits] = await Promise.all([
    src.doc().catch(() => null),
    Promise.all(repos.map(async (r) => ({ repo: path.basename(r.path), lines: await gitLog(r.path).catch(() => []) }))),
  ]);
  const safe = <T>(f: (() => T[]) | undefined): T[] => {
    try {
      return f?.() ?? [];
    } catch {
      return [];
    }
  };
  return {
    name: src.name,
    doc,
    sessions,
    tasks: safe(src.tasks).slice(0, 5).map((t) => ({ title: t.title, status: t.status, at: t.updatedAt })),
    commits: commits.filter((c) => c.lines.length),
    notes: safe(src.notes)
      .filter((n) => !!n.title)
      .slice(0, 5)
      .map((n) => ({ title: n.title!, at: n.startedAt })),
  };
}

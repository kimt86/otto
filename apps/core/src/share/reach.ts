// 비서 도구 묶음 reach(O-60): agent-reach(맥에 깔린 CLI — `agent-reach read <링크>`)로 링크를 읽기만 한다.
// WebFetch 로 못 읽는 곳(X·인스타그램·레딧·유튜브 자막·小红书 같은 앱 벽·자바스크립트 쪽)을 메운다.
// 읽기만: `read` 한 동작만 부른다(add·login·configure·update 는 부르지 않음 — 설치·로그인은 사용자가 한다).
// 셸 없이 execFile, stdin 닫음, 시간 제한, 결과 글은 잘라서 모델에 넘긴다.
// 주의: agent-reach 의 web 길은 바깥 읽기 서비스(jina 등)를 거칠 수 있다 — 그래서 안내에 「WebFetch 먼저」.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { ottoTool, type OttoTool, type ToolResult } from "../agent/registry.ts";

export const REACH_GROUP = "reach";
export const REACH_GUIDE =
  "링크 읽기 보조(reach_read): 공개 웹 쪽은 WebFetch 를 먼저 쓴다. WebFetch 가 막히거나 본문이 없을 때(X·인스타그램·레딧·유튜브 자막·앱 전용 쪽) reach_read 로 읽는다. 읽기만 한다 — 로그인이 필요하다고 나오면 그렇게 말하고 멈춘다.";
const TIMEOUT_MS = 90_000;
const MAX_TEXT = 12_000;

/** agent-reach 실행 파일: 환경 변수 → ~/.local/bin → PATH(execFile 가 찾음). 없으면 null */
export function reachBin(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.OTTO_AGENT_REACH) return existsSync(env.OTTO_AGENT_REACH) ? env.OTTO_AGENT_REACH : null;
  const local = path.join(homedir(), ".local", "bin", "agent-reach");
  if (existsSync(local)) return local;
  for (const dir of (env.PATH ?? "").split(":")) if (dir && existsSync(path.join(dir, "agent-reach"))) return path.join(dir, "agent-reach");
  return null;
}

export type ReachRunner = (bin: string, args: string[]) => Promise<string>;

const defaultRunner: ReachRunner = (bin, args) =>
  new Promise((resolve, reject) => {
    const child = execFile(bin, args, { timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, PATH: `${path.join(homedir(), ".local", "bin")}:${process.env.PATH ?? ""}` } }, (err, stdout) => {
      // agent-reach 는 실패도 JSON 한 줄로 낸다(끝 코드 ≠ 0) — 표준 출력이 있으면 그걸 읽는다
      if (stdout && stdout.trim()) return resolve(stdout);
      reject(err ?? new Error("빈 출력"));
    });
    child.stdin?.end();
  });

interface ReachOut {
  ok?: boolean;
  channel?: string;
  backend?: string;
  items?: { title?: string | null; url?: string | null; author?: string | null; published_at?: string | null; text?: string | null }[];
  error?: { code?: string; message?: string; hint?: string } | null;
}

/** agent-reach 출력 JSON → 모델이 읽을 글 */
export function reachText(stdout: string): ToolResult {
  let o: ReachOut;
  try {
    o = JSON.parse(stdout.trim().split("\n").pop() ?? "") as ReachOut;
  } catch {
    return { content: [{ type: "text", text: "agent-reach 출력을 읽지 못했다." }], isError: true };
  }
  if (!o.ok) {
    const e = o.error ?? {};
    return { content: [{ type: "text", text: `읽지 못함(${e.code ?? "오류"}): ${e.message ?? ""}${e.hint ? ` — ${e.hint}` : ""}`.slice(0, 1000) }], isError: true };
  }
  const parts = (o.items ?? []).map((it) =>
    [it.title && `제목: ${it.title}`, it.author && `쓴 사람: ${it.author}`, it.published_at && `날짜: ${it.published_at}`, it.url && `주소: ${it.url}`, it.text ?? ""].filter(Boolean).join("\n"),
  );
  let text = `[agent-reach ${o.channel ?? "?"} · ${o.backend ?? "?"}]\n${parts.join("\n\n---\n\n")}`;
  if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}\n…(잘림)`;
  return { content: [{ type: "text", text }] };
}

export function reachTools(bin: string, run: ReachRunner = defaultRunner): OttoTool[] {
  return [
    ottoTool({
      kind: "read",
      name: "reach_read",
      description: "링크 하나를 agent-reach 로 읽는다(제목·글쓴이·본문). WebFetch 로 못 읽는 SNS·영상 자막·앱 전용 쪽에. 읽기만.",
      input: { url: z.string().url().max(2000) },
      run: async ({ url }) => {
        if (!/^https?:\/\//i.test(url)) return { content: [{ type: "text", text: "http(s) 주소만 읽는다." }], isError: true };
        try {
          return reachText(await run(bin, ["read", url]));
        } catch (e) {
          return { content: [{ type: "text", text: `agent-reach 실행 실패: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}` }], isError: true };
        }
      },
    }),
  ];
}

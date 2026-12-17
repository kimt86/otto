// 백그라운드 세션 가리기(2026-12-17).
// Claude Code 데몬(claude daemon)이 띄우는 백그라운드 세션(kind "bg")은 데몬을 처음 띄운 터미널의 환경을 물려받는다.
// 그래서 hook 에 그 터미널의 HERDR_PANE_ID 를 싣는다(실측 2.1.351: some-photo 백그라운드 세션이 pocoling 칸 w2X:p1 을 실음).
// core 는 같은 칸에 새 세션이 왔다고 보고 그 칸의 진짜 세션을 끝낸다. 그래서 백그라운드 세션 hook 의 칸은 버린다.
// 세션 종류는 ~/.claude/sessions/<pid>.json 의 kind 로 본다(환경 CLAUDE_CODE_SESSION_KIND=bg 와 같은 값).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export type ReadKinds = () => Map<string, string>;

/** sessions 폴더의 session id → kind. 쓰는 중인 파일은 건너뛴다 */
export function readKinds(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return out;
  }
  for (const f of files) {
    try {
      const d = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Record<string, unknown>;
      if (typeof d.sessionId === "string" && typeof d.kind === "string") out.set(d.sessionId, d.kind);
    } catch {
      // 쓰는 중이면 다음에
    }
  }
  return out;
}

/** 세션 종류는 바뀌지 않으므로 한 번 본 것은 기억한다. 모르는 세션만 폴더를 다시 읽는다 */
export class SessionKinds {
  private readonly known = new Map<string, string>();
  private readonly read: ReadKinds;
  constructor(read: ReadKinds) {
    this.read = read;
  }

  /** 백그라운드 세션이면 true. 파일을 못 찾으면 false(칸을 그대로 믿는다) */
  isBackground(sessionId: string): boolean {
    if (!sessionId) return false;
    let kind = this.known.get(sessionId);
    if (kind === undefined) {
      for (const [id, k] of this.read()) this.known.set(id, k);
      kind = this.known.get(sessionId);
    }
    return kind === "bg";
  }
}

// 세션 기록 jsonl 이어 읽기(node 전용 — relay 는 ~/.claude/projects, core 는 모모 에이전트 data/claude-config/projects).
// 파일마다 읽은 위치(바이트)를 기억해 바뀐 부분만, 마지막 줄바꿈까지만 읽는다(쓰는 중인 줄은 다음에). 한 번에 읽는 양에 상한.
// 위치는 받는 쪽이 받았다고 한 뒤(commit)에만 앞으로 옮긴다 — 보내다 끊기면 다음에 같은 곳부터 다시(겹친 것은 받는 쪽이 id 로 거른다).
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tokenLine, type TokenRecord } from "./cc-tokens.ts";

export interface ScanBatch {
  records: TokenRecord[];
  /** 이 묶음을 받았으면 부른다(위치 저장) */
  commit: () => void;
  /** 아직 읽을 게 남았나(상한에 걸림) */
  more: boolean;
}

export interface TokenScannerOptions {
  root: string;
  /** 읽은 위치를 둘 파일 */
  statePath: string;
  /** cwd → 프로젝트 이름 */
  project: (cwd: string | null) => string;
  /** 이보다 오래된 파일(수정 시각)·기록은 건너뜀(ms) */
  sinceMs: number;
  /** 한 번에 읽는 바이트 상한 */
  maxBytes?: number;
  /** 한 묶음 기록 수 상한 */
  maxRecords?: number;
  /** 자동 실행(claude -p·Agent SDK) 기록의 프로젝트 이름 뒤에 붙일 꼬리(없으면 안 나눔) */
  autoSuffix?: string;
  now?: () => number;
}

interface FileState {
  /** 읽은 위치(바이트) */
  off: number;
  /** 마지막으로 본 크기 — 줄면 처음부터 */
  size: number;
}

export class TokenScanner {
  private readonly o: Required<Omit<TokenScannerOptions, "now">> & { now: () => number };
  private state = new Map<string, FileState>();

  constructor(o: TokenScannerOptions) {
    this.o = { maxBytes: 64 * 1024 * 1024, maxRecords: 2000, autoSuffix: "", now: Date.now, ...o };
    try {
      const raw = JSON.parse(readFileSync(o.statePath, "utf8")) as Record<string, FileState>;
      for (const [k, v] of Object.entries(raw)) if (typeof v?.off === "number" && typeof v?.size === "number") this.state.set(k, v);
    } catch {
      // 처음이거나 깨졌으면 처음부터(겹친 것은 받는 쪽이 거른다)
    }
  }

  /** 바뀐 파일에서 새 응답 줄을 모은다. 없으면 records 빈 배열 */
  scan(): ScanBatch {
    const since = this.o.now() - this.o.sinceMs;
    const files = listJsonl(this.o.root);
    const next = new Map<string, FileState>();
    const records = new Map<string, TokenRecord>();
    let budget = this.o.maxBytes;
    let more = false;
    for (const f of files) {
      let st: { size: number; mtimeMs: number };
      try {
        st = statSync(f);
      } catch {
        continue;
      }
      const prev = this.state.get(f);
      if (!prev && st.mtimeMs < since) continue;
      let off = prev && prev.size <= st.size ? prev.off : 0;
      if (off >= st.size) continue;
      if (budget <= 0 || records.size >= this.o.maxRecords) {
        more = true;
        break;
      }
      const want = Math.min(st.size - off, budget);
      const buf = Buffer.alloc(want);
      const fd = openSync(f, "r");
      let got = 0;
      try {
        got = readSync(fd, buf, 0, want, off);
      } finally {
        closeSync(fd);
      }
      const nl = buf.lastIndexOf(10, got - 1);
      if (nl < 0) {
        if (want < st.size - off) {
          // 상한에 걸림: 이번에 이미 읽은 게 있으면 그만(다음에 이 파일을 상한 전체로), 아니면 상한보다 긴 한 줄 — 응답 줄은 짧으니 건너뛴다
          more = true;
          if (budget < this.o.maxBytes) break;
          next.set(f, { off: off + got, size: st.size });
          budget = 0;
        }
        // 아니면 끝 줄을 아직 쓰는 중 — 다음에
        continue;
      }
      const text = buf.subarray(0, nl + 1).toString("utf8");
      budget -= nl + 1;
      for (const line of text.split("\n")) {
        const t = tokenLine(line);
        if (!t || Date.parse(t.rec.at) < since) continue;
        const base = this.o.project(t.cwd);
        records.set(t.rec.id, { ...t.rec, project: t.auto && this.o.autoSuffix ? `${base.slice(0, 90)}${this.o.autoSuffix}` : base });
      }
      off += nl + 1;
      next.set(f, { off, size: st.size });
      // 상한 때문에 끝까지 못 읽었으면 다음에 이어서
      if (want < st.size - (off - (nl + 1))) more = true;
    }
    return {
      records: [...records.values()],
      more,
      commit: () => {
        for (const [k, v] of next) this.state.set(k, v);
        this.prune(files);
        this.save();
      },
    };
  }

  /** 없어진 파일은 위치에서 지운다 */
  private prune(files: string[]): void {
    const live = new Set(files);
    for (const k of this.state.keys()) if (!live.has(k)) this.state.delete(k);
  }

  private save(): void {
    try {
      mkdirSync(path.dirname(this.o.statePath), { recursive: true });
      const tmp = `${this.o.statePath}.tmp`;
      writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.state)));
      renameSync(tmp, this.o.statePath);
    } catch {
      // 다음에 다시
    }
  }
}

/** root 아래 모든 *.jsonl(서브 에이전트 폴더 포함) */
export function listJsonl(root: string): string[] {
  if (!existsSync(root)) return [];
  try {
    return (readdirSync(root, { recursive: true }) as string[]).filter((p) => p.endsWith(".jsonl")).map((p) => path.join(root, p));
  } catch {
    return [];
  }
}

// Claude Code 토큰 사용량 추적(2026-10-31 사용자 — research/2026-10-31-토큰-추적/기준.md): 세션 기록 jsonl 의 응답 줄 → 기록 한 줄.
// 순수 함수만(웹도 타입을 쓴다). 파일을 이어 읽는 것은 cc-tokens-scan.ts(node 전용).
//   - 응답 줄: type "assistant" + message.id·message.model·message.usage·timestamp·cwd·sessionId. 스트리밍 때문에 같은 message.id 가 여러 줄 —
//     받는 쪽(core DB)이 (호스트, id) 로 한 번만 둔다(마지막 값).
//   - 프로젝트 이름: cwd 의 git 저장소(worktree 는 원래 저장소) — git 은 relay 가 묻고, 여기는 경로 규칙만(projectFromPath).

export interface TokenRecord {
  /** message.id(없으면 requestId) */
  id: string;
  sessionId: string;
  project: string;
  model: string;
  /** 응답 시각(ISO) */
  at: string;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  /** 서브 에이전트(사이드체인) 응답 */
  sub: boolean;
}

/** jsonl 한 줄 → 기록(프로젝트는 cwd 를 돌려주고 부르는 쪽이 정한다). 응답 줄이 아니면 null */
export function tokenLine(line: string): { rec: Omit<TokenRecord, "project">; cwd: string | null; auto: boolean } | null {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null;
  let d: {
    type?: unknown;
    timestamp?: unknown;
    cwd?: unknown;
    sessionId?: unknown;
    requestId?: unknown;
    isSidechain?: unknown;
    entrypoint?: unknown;
    message?: { id?: unknown; model?: unknown; usage?: Record<string, unknown> };
  };
  try {
    d = JSON.parse(line);
  } catch {
    return null;
  }
  if (d.type !== "assistant") return null;
  const u = d.message?.usage;
  if (!u || typeof u !== "object") return null;
  const id = typeof d.message?.id === "string" ? d.message.id : typeof d.requestId === "string" ? d.requestId : "";
  const at = typeof d.timestamp === "string" && !Number.isNaN(Date.parse(d.timestamp)) ? new Date(d.timestamp).toISOString() : "";
  const sessionId = typeof d.sessionId === "string" ? d.sessionId : "";
  if (!id || !at || !sessionId || id.length > 120 || sessionId.length > 120) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  const model = typeof d.message?.model === "string" && d.message.model ? d.message.model.slice(0, 60) : "?";
  return {
    rec: {
      id,
      sessionId,
      model,
      at,
      input: n(u.input_tokens),
      cacheWrite: n(u.cache_creation_input_tokens),
      cacheRead: n(u.cache_read_input_tokens),
      output: n(u.output_tokens),
      sub: d.isSidechain === true,
    },
    cwd: typeof d.cwd === "string" ? d.cwd : null,
    // 자동 실행: claude -p(sdk-cli)·Agent SDK(sdk-ts) — 사람이 대화한 세션(cli·claude-vscode)과 나눠 본다(10-31)
    auto: typeof d.entrypoint === "string" && d.entrypoint.startsWith("sdk"),
  };
}

/** 자동 실행 기록의 프로젝트 이름 꼬리(relay 가 붙인다 — 「acmeco (자동)」) */
export const AUTO_SUFFIX = " (자동)";

/** 새로 처리한 양(캐시 읽기 뺀 것: 입력 + 캐시 쓰기 + 출력) */
export const freshTokens = (r: Pick<TokenRecord, "input" | "cacheWrite" | "output">) => r.input + r.cacheWrite + r.output;
export const totalTokens = (r: Pick<TokenRecord, "input" | "cacheWrite" | "cacheRead" | "output">) => r.input + r.cacheWrite + r.cacheRead + r.output;

/**
 * git 을 못 물을 때(폴더가 없어졌거나 git 밖) 경로로 프로젝트 이름을 정한다.
 *   - 세션 scratchpad /private/tmp/claude-<uid>/-Users-<me>-Projects-<이름…>/… → ~/Projects 아래 실제 있는 폴더 이름(exists 로 확인)
 *   - <home>/Projects/<이름>/… → <이름>, 단 <저장소>-wt-… 이고 <저장소> 가 있으면 <저장소>
 *   - <home>/<이름>-…/_run/… (실행마다 새로 만드는 작업 폴더) → ~/Projects 에 있는 <이름>. 안 그러면 실행마다 프로젝트가 하나씩 생긴다(O-53)
 *   - 그 밖 → 마지막 폴더 이름
 * exists: ~/Projects/<이름> 폴더가 있는지(부르는 쪽이 준다 — 시험에서 바꿀 수 있게)
 */
export function projectFromPath(cwd: string, home: string, exists: (name: string) => boolean): string {
  const projects = `${home.replace(/\/+$/, "")}/Projects/`;
  const tmp = /^\/(?:private\/)?tmp\/claude-\d+\/(-[^/]+)/.exec(cwd);
  if (tmp) {
    const enc = tmp[1]!;
    const prefix = projects.replace(/\//g, "-");
    if (enc.startsWith(prefix)) {
      // 폴더 이름의 「/」 도 「-」 로 바뀌어 있으니, 실제 있는 이름이 나올 때까지 뒤를 잘라 본다
      const name = longestExisting(enc.slice(prefix.length), exists);
      if (name) return wtBase(name, exists);
    }
    return "(임시 폴더)";
  }
  if (cwd.startsWith(projects)) {
    const name = cwd.slice(projects.length).split("/")[0] ?? "";
    if (name) return wtBase(name, exists);
  }
  const run = cwd.startsWith(`${home.replace(/\/+$/, "")}/`) ? /^\/([^/]+)\/_run\//.exec(cwd.slice(home.replace(/\/+$/, "").length)) : null;
  const owner = run && longestExisting(run[1]!, exists);
  if (owner) return owner;
  const parts = cwd.split("/").filter(Boolean);
  return parts.at(-1) ?? "(알 수 없음)";
}

/** 「a-b-c」 → 「a-b-c」·「a-b」·「a」 가운데 처음으로 있는 이름 */
function longestExisting(name: string, exists: (name: string) => boolean): string | null {
  for (let rest = name; rest; rest = rest.slice(0, Math.max(0, rest.lastIndexOf("-")))) if (exists(rest)) return rest;
  return null;
}

/** <저장소>-wt-<가지> worktree 이름 → <저장소>(있을 때) */
function wtBase(name: string, exists: (name: string) => boolean): string {
  const m = /^(.+?)-wt-/.exec(name);
  return m && exists(m[1]!) ? m[1]! : name;
}

/**
 * 사용량 화면 기간. cycle(2026-11-18 사용자 「이번 주기」): 지금 계정의 7일 창 시작(마지막 표본의 초기화 시각 − 7일, 시각)부터 지금까지 —
 * 날짜가 아니라 시각에서 세서 프로젝트·세션 몫을 더하면 지금 사용률이 된다. 7d 는 옛 화면용으로 남긴다.
 */
export const TOKEN_RANGES = ["cycle", "today", "7d", "30d"] as const;
export type TokenRange = (typeof TOKEN_RANGES)[number];

/** GET /api/cc/tokens 응답 — 토큰 네 수는 합 */
export interface TokenSums {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  /** 응답 수 */
  responses: number;
}
export interface TokenSummary {
  range: TokenRange;
  /** 기간(KST 날짜 YYYY-MM-DD, 포함) */
  from: string;
  to: string;
  /** 세기 시작 시각(UTC ISO) — 날 기간은 from 의 KST 0시, cycle 은 7일 창 시작. 옛 core 면 없음 */
  start?: string;
  /** cycle 인데 사용률 표본이 없어 최근 7일(지금 − 7일)로 셌음 */
  fallback?: boolean;
  totals: TokenSums;
  byProject: (TokenSums & { project: string; sessions: number })[];
  /** 날마다(KST), 오래된 날부터. 프로젝트별 새로 처리한 양도 함께(쌓은 막대) */
  byDay: (TokenSums & { date: string; projects: Record<string, number> })[];
  byModel: (TokenSums & { model: string })[];
  /** 새로 처리한 양이 많은 세션 10개 */
  topSessions: (TokenSums & { host: string; sessionId: string; project: string; name: string | null; workspace: string | null; lastAt: string })[];
  /** 호스트마다 마지막으로 받은 기록 시각 */
  hosts: { host: string; lastAt: string }[];
}

/**
 * GET /api/cc/sub-usage 응답(2026-11-18 사용자 「일별로 구독량을 몇 % 썼고 프로젝트나 세션별로 몇 % 썼고」).
 * percent 는 「7일 한도의 몇 %」. 계정 사용률이 오른 만큼을 그 사이의 토큰 기록에 견적 무게(모델 단가 × 토큰)로 나눈 값이라 날·프로젝트·세션 몫은 추정이다.
 */
export interface SubUsageSummary {
  range: TokenRange;
  from: string;
  to: string;
  /** 세기 시작 시각(UTC ISO) — cycle 은 7일 창 시작, today 는 오늘 0시와 창 시작 중 늦은 쪽 */
  start: string;
  /** cycle 인데 사용률 표본이 없어 최근 7일(지금 − 7일)로 셌음 */
  fallback: boolean;
  /** % 를 센 계정(지금 계정 — 두 계정의 % 는 한도가 달라 더하지 않는다). 표본이 없으면 null */
  account: string | null;
  /** 기간에 오른 사용률 합(7일 한도의 %) */
  total: number;
  /** 그중 토큰 기록이 없는 사이에 오른 몫(다른 기기·claude.ai 등) */
  untracked: number;
  /** 날마다(KST), 오래된 날부터. est: 사용률을 쌓기 전 구간에서 나눈 몫이 섞임 */
  byDay: { date: string; percent: number; est: boolean; projects: Record<string, number> }[];
  byProject: { project: string; percent: number; sessions: number }[];
  /** 모델별 몫(「기록 없는 사용」은 빠짐) */
  byModel: { model: string; percent: number }[];
  /** % 가 큰 세션 10개. fresh: 그 세션이 기간 안에 새로 처리한 토큰(입력 + 캐시 쓰기 + 출력) */
  topSessions: { host: string; sessionId: string; project: string; name: string | null; workspace: string | null; percent: number; fresh: number }[];
  /**
   * 30d 만: 7일 주기마다 한 줄(새 주기부터). percent 는 그 주기 마지막 표본의 사용률 — 표본을 쌓기 전 주기는 null(지어내지 않는다).
   * 표본 전 주기의 경계는 가장 오래된 표본 창에서 7일씩 거슬러 잡는다. fresh 는 그 주기 동안 새로 처리한 토큰(모든 계정).
   */
  cycles?: SubUsageCycle[];
  /** 계정마다 지금 사용률(마지막으로 읽은 값) */
  accounts: { account: string; percent: number; resetsAt: string; at: string }[];
  /** 사용률을 쌓기 시작한 시각(없으면 null — 아직 한 번도 못 읽음) */
  since: string | null;
}

export interface SubUsageCycle {
  /** 주기 시작·끝(초기화) 시각(UTC ISO) */
  start: string;
  end: string;
  percent: number | null;
  fresh: number;
  /** 지금이 이 주기 안 */
  current: boolean;
}

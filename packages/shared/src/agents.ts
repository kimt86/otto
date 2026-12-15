// 코딩 에이전트 목록(O-55) — 설정 「에이전트·계정」, 새 세션의 에이전트 고르기, relay 의 설치·로그인 살피기가 함께 쓰는 한 표.
// 화면 글(설명·「OTTO 에서 되는 것」 문장)은 글 묶음(i18n)에 두고, 여기에는 언어와 무관한 값만 둔다(명령·주소·실행 파일 이름).
//
// 출처 규칙(공개 저장소라 다른 사람이 따라 하므로 지어내지 않는다):
//   - 이 맥에 설치된 것(claude 2.1.347 · agy 1.5.30 · opencode 2.2.5)은 2026-12-15 `--help` 로 확인했다.
//   - 설치 안 된 것은 공식 문서·공식 저장소에서 확인한 것만 적고, 그 주소를 항목 주석에 남긴다.
//   - 확인 못 한 칸은 비운다(null) — 화면은 그 걸음 대신 「공식 문서 보기」만 보인다.
//   - herdr kind 는 `herdr agent start --help`(herdr 0.7.5)의 possible values 에서 골랐다.

/** OTTO 가 아는 에이전트 id(= 보통 herdr kind 와 같다). 새 판 relay 가 더 많은 id 를 보내도 옛 core·웹은 모르는 id 를 버린다 */
export const AGENT_IDS = ["claude", "agy", "gemini", "codex", "opencode", "grok", "cursor"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

/** relay·core 가 주고받는 에이전트 id 모양(모르는 id 도 모양만 맞으면 받고, 표에 없는 것은 쓰지 않는다) */
export const AGENT_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

export const isAgentId = (v: unknown): v is AgentId => typeof v === "string" && (AGENT_IDS as readonly string[]).includes(v);

/**
 * OTTO 에서 되는 것(화면 글은 i18n 「me.agentFeat_<이름>」):
 *  start 새 세션 띄우기 · screen 화면 보기와 키·글 보내기 · chat 대화 기록·작성기·파일 탭 · approvals 승인·질문 카드 ·
 *  model 모델·effort·권한 모드 바꾸기 · usage 사용량 · accounts 여러 계정 바꾸기
 */
export const AGENT_FEATURES = ["start", "screen", "chat", "approvals", "model", "usage", "accounts"] as const;
export type AgentFeature = (typeof AGENT_FEATURES)[number];

/**
 * 로그인 확인(relay 가 읽기만 — 모델을 부르지 않는 명령만):
 *  claude-auth `claude auth status --json` 의 loggedIn(문서: 로그인돼 있으면 0, 아니면 1로 끝남 — JSON 을 먼저 본다) ·
 *  exit-code 명시한 명령이 0 으로 끝나면 로그인됨, 1 이면 안 됨(그 밖 — 시간 초과·실행 실패 — 은 「모름」) · none 확인할 길 없음(「모름」)
 */
export type AgentLoginCheck = { kind: "claude-auth" } | { kind: "exit-code"; args: readonly string[] } | { kind: "none" };

/** 로그인 상태: yes 됨 · no 필요 · unknown 확인할 길이 없거나 확인이 실패함 */
export type AgentLogin = "yes" | "no" | "unknown";

export interface AgentSpec {
  id: AgentId;
  /** 화면 이름(고유명사 — 번역하지 않는다) */
  name: string;
  /** 만든 회사·프로젝트(고유명사) */
  vendor: string;
  /** 세션 줄의 짧은 서비스 표지(고유명사 — 「Claude」·「Antigravity」, O-58). 폰 한 줄에 들어가게 짧게 */
  short: string;
  /** herdr agent start --kind 값 */
  herdrKind: string;
  /** PATH 에서 찾을 실행 파일 이름(앞에서부터 처음 찾은 것) */
  bins: readonly string[];
  /** 판을 묻는 인자 */
  versionArgs: readonly string[];
  login: AgentLoginCheck;
  /** 설치 명령(macOS 터미널, 공식 권장 순). null 이면 공식 문서에서 확인 못 함 */
  install: readonly string[] | null;
  /** 로그인 명령(사용자가 터미널에서 직접). null 이면 「에이전트를 켜면 처음에 로그인을 묻는다」 */
  loginCommand: string | null;
  /** 로그인 확인 명령(사람이 터미널에서 칠 것). null 이면 확인 명령이 문서에 없음 */
  statusCommand: string | null;
  /** API 키로 쓸 때의 환경 변수 이름(있으면) */
  apiKeyEnv: string | null;
  /** 공식 문서 주소 */
  docs: string;
  features: readonly AgentFeature[];
  /**
   * ACP(Agent Client Protocol) 서버로 띄우는 인자(O-58). 있으면 새 세션을 herdr 탭이 아니라 relay 의 ACP 세션으로 띄워
   * Claude 세션과 같은 세션 화면(대화·승인·모델·모드)으로 그린다. 이 맥 `--help` 로 확인한 것만 적는다.
   */
  acp?: { args: readonly string[] };
}

export const AGENTS: readonly AgentSpec[] = [
  {
    // 이 맥 claude 2.1.347 `--help`·`auth --help`·`auth status --help`(--json) 로 확인. 설치·문서: https://code.claude.com/docs/en/setup
    id: "claude",
    name: "Claude Code",
    vendor: "Anthropic",
    short: "Claude",
    herdrKind: "claude",
    bins: ["claude"],
    versionArgs: ["--version"],
    login: { kind: "claude-auth" },
    install: ["curl -fsSL https://claude.ai/install.sh | bash", "npm install -g @anthropic-ai/claude-code"],
    loginCommand: "claude auth login",
    statusCommand: "claude auth status",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    docs: "https://code.claude.com/docs/en/overview",
    features: ["start", "chat", "approvals", "model", "usage", "accounts"],
  },
  {
    // 이 맥 agy 1.5.30 `--help`·`login --help`(--status: 0 이면 로그인됨, 아니면 1) 로 확인.
    // 설치: https://antigravity.google/docs/getting-started (~/.local/bin/agy 에 놓는다). 로그인·확인: https://antigravity.google/docs/cli/install
    // GEMINI_API_KEY 는 settings.json 의 modelProvider 와 함께여야 먹는다(같은 문서) — 혼동을 막으려 API 키 칸은 비운다.
    id: "agy",
    name: "Antigravity CLI",
    vendor: "Google",
    short: "Antigravity",
    herdrKind: "agy",
    bins: ["agy"],
    versionArgs: ["--version"],
    login: { kind: "exit-code", args: ["login", "--status"] },
    install: ["curl -fsSL https://antigravity.google/cli/install.sh | bash"],
    loginCommand: "agy login",
    statusCommand: "agy login --status",
    apiKeyEnv: null,
    docs: "https://antigravity.google/docs/getting-started",
    features: ["start", "screen", "chat", "approvals", "model", "usage"],
    // agy 1.5.30 `agy acp --help`(「Start the Agent Client Protocol (ACP) stdio server」), 2026-12-15 initialize·session/new·prompt 실측(O-58)
    acp: { args: ["acp"] },
  },
  {
    // 설치·판: https://github.com/google-gemini/gemini-cli README, https://geminicli.com/docs/cli/cli-reference
    // 로그인: https://geminicli.com/docs/get-started/authentication/ — `gemini` 을 켜고 「Sign in with Google」. 로그인 확인 명령은 문서에 없다.
    // Google 은 2026-06-18 부터 개인 구독은 Antigravity CLI 로 옮기라고 안내한다(같은 README) — 화면 가이드가 이 점을 알린다.
    id: "gemini",
    name: "Gemini CLI",
    vendor: "Google",
    short: "Gemini",
    herdrKind: "gemini",
    bins: ["gemini"],
    versionArgs: ["--version"],
    login: { kind: "none" },
    install: ["npm install -g @google/gemini-cli", "brew install gemini-cli"],
    loginCommand: null,
    statusCommand: null,
    apiKeyEnv: "GEMINI_API_KEY",
    docs: "https://geminicli.com/docs/",
    features: ["start", "screen"],
  },
  {
    // 설치: https://github.com/openai/codex README. 로그인: https://learn.chatgpt.com/docs/auth (`codex login`, API 키는 표준입력으로
    // `printenv OPENAI_API_KEY | codex login --with-api-key`). 확인: https://learn.chatgpt.com/docs/cli/reference — `codex login status` 는
    // 로그인돼 있으면 0 으로 끝난다. 판 인자 --version 은 공식 표에서 못 봤다(가설) — 못 읽으면 판만 「모름」.
    id: "codex",
    name: "Codex CLI",
    vendor: "OpenAI",
    short: "Codex",
    herdrKind: "codex",
    bins: ["codex"],
    versionArgs: ["--version"],
    login: { kind: "exit-code", args: ["login", "status"] },
    install: ["curl -fsSL https://chatgpt.com/codex/install.sh | sh", "npm install -g @openai/codex", "brew install --cask codex"],
    loginCommand: "codex login",
    statusCommand: "codex login status",
    apiKeyEnv: "OPENAI_API_KEY",
    docs: "https://developers.openai.com/codex",
    features: ["start", "screen"],
  },
  {
    // 이 맥 opencode 2.2.5 `--help`·`auth --help`(list·login·logout) 로 확인. 여러 제공자를 고르는 도구라 로그인 한 가지로 가리지 않는다(none)
    id: "opencode",
    name: "OpenCode",
    vendor: "OpenCode",
    short: "OpenCode",
    herdrKind: "opencode",
    bins: ["opencode"],
    versionArgs: ["--version"],
    login: { kind: "none" },
    // 설치: https://opencode.ai/docs/ · https://github.com/anomalyco/opencode (v2 설치 주소)
    install: ["curl -fsSL https://opencode.ai/v2/install | bash", "brew install opencode"],
    loginCommand: "opencode auth login",
    statusCommand: "opencode auth list",
    apiKeyEnv: null,
    docs: "https://opencode.ai/docs",
    features: ["start", "screen", "chat", "approvals", "model"],
    // opencode 2.2.5 `opencode acp --help`(「Start an Agent Client Protocol server」). 실제 대화 모양은 재지 않았다(O-58 남은 일)
    acp: { args: ["acp"] },
  },
  {
    // xAI 공식 Grok Build(2026-05-25 발표 https://x.ai/news/grok-build-cli). 설치·로그인: https://docs.grok.com/build/overview ·
    // https://docs.grok.com/build/enterprise(`grok login`, XAI_API_KEY). 판은 부속 명령 `grok version`(https://docs.grok.com/build/cli/reference).
    // 로그인 확인 명령은 문서에 없다. 같은 이름 `grok` 을 까는 비공식 프로젝트(superagent-ai/grok-cli)도 있다 — 가이드가 알린다.
    id: "grok",
    name: "Grok Build",
    vendor: "xAI",
    short: "Grok",
    herdrKind: "grok",
    bins: ["grok"],
    versionArgs: ["version"],
    login: { kind: "none" },
    install: ["curl -fsSL https://x.ai/cli/unified/install.sh | bash"],
    loginCommand: "grok login",
    statusCommand: null,
    apiKeyEnv: "XAI_API_KEY",
    docs: "https://docs.grok.com/build/overview",
    features: ["start", "screen"],
  },
  {
    id: "cursor",
    name: "Cursor Agent",
    vendor: "Cursor",
    short: "Cursor",
    herdrKind: "cursor",
    bins: ["cursor-agent"],
    versionArgs: ["--version"],
    // 2026-12-15 cursor.com/docs/cli/* 가 docs.grok.com/build 로 넘어가 공식 문서에서 명령을 확인하지 못했다 — 설치·로그인 칸은 비우고
    // 「공식 문서 보기」만 둔다. 실행 파일 이름은 `agent` 대신 `cursor-agent`(Grok 설치가 ~/.local/bin/agent 를 덮어쓴다는 보고 — forum.cursor.com).
    login: { kind: "none" },
    install: null,
    loginCommand: null,
    statusCommand: null,
    apiKeyEnv: null,
    docs: "https://cursor.com/cli",
    features: ["start", "screen"],
  },
];

export function agentSpec(id: string | null | undefined): AgentSpec | null {
  return AGENTS.find((a) => a.id === id) ?? null;
}

/** 세션 줄의 서비스 표지(O-58): agent 칸이 없으면 Claude Code 세션 */
export function serviceShort(agent: string | null | undefined): string {
  return agentSpec(agent ?? "claude")?.short ?? agent ?? "Claude";
}

/** 세션 머리의 서비스 표지(「Google · Antigravity」) */
export function serviceMark(agent: string | null | undefined): string {
  const a = agentSpec(agent ?? "claude");
  return a ? `${a.vendor} · ${a.short}` : (agent ?? "");
}

/** ACP 로 띄우는 에이전트인가(O-58) */
export function acpArgs(id: string | null | undefined): readonly string[] | null {
  return agentSpec(id)?.acp?.args ?? null;
}

/** herdr agent 이름(pane 의 agent 칸) → 표 항목. herdr 는 kind 이름을 그대로 싣는다(실측: agy 를 띄우면 "agy") */
export function agentByHerdr(kind: string | null | undefined): AgentSpec | null {
  if (!kind) return null;
  return AGENTS.find((a) => a.herdrKind === kind) ?? null;
}

/** 한 호스트에서 살핀 에이전트 하나(relay → core → 웹) */
export interface AgentProbe {
  id: string;
  installed: boolean;
  /** 「1.5.30」 꼴(모르면 null) */
  version: string | null;
  login: AgentLogin;
}

/** 새 세션을 띄울 수 있나: 설치돼 있고, 로그인이 「필요」로 확인되지 않았고, OTTO 가 띄울 줄 안다 */
export function canStartAgent(p: Pick<AgentProbe, "id" | "installed" | "login"> | null | undefined): boolean {
  if (!p?.installed || p.login === "no") return false;
  return agentSpec(p.id)?.features.includes("start") ?? false;
}

/**
 * 화면 보기에서 보낼 수 있는 키(허용 목록 — 그 밖은 relay 가 거절). special 은 herdr pane.send_keys 이름, 나머지는 글자 그대로(pane.send_text).
 * herdr 0.7.5 에서 실제로 써 본 이름: enter·esc·up·down(relay 의 신뢰 질문·모델 바꾸기).
 */
export const AGENT_SPECIAL_KEYS = ["enter", "esc", "up", "down", "left", "right", "tab", "backspace"] as const;
export const AGENT_CHAR_KEYS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "y", "n", "space"] as const;
export const AGENT_KEYS = [...AGENT_SPECIAL_KEYS, ...AGENT_CHAR_KEYS] as const;
export type AgentKey = (typeof AGENT_KEYS)[number];
export const isAgentKey = (v: unknown): v is AgentKey => typeof v === "string" && (AGENT_KEYS as readonly string[]).includes(v);
/** 한 번에 보낼 수 있는 키 수 */
export const AGENT_KEYS_MAX = 8;
/** 화면 보기에서 한 번에 보낼 수 있는 글 길이 */
export const AGENT_TEXT_MAX = 20_000;
/** 화면(ANSI) 한 번에 돌려줄 최대 길이 — 넘으면 relay 가 앞을 자른다 */
export const AGENT_SCREEN_MAX = 120_000;

// 환경 변수 → 설정 객체. 비밀값은 launchd 래퍼(scripts/run-core.sh)가 Keychain(otto-*)에서 읽어 env 로 넣는다.
import os from "node:os";
import path from "node:path";
import type { ModelTier } from "@otto/shared";
import { retentionConfig, type RetentionConfig } from "./g2/retention.ts";

export type AccessMode = "enforce" | "off";
/**
 * 로그인 길(O-51 ②-1). access = Cloudflare Access JWT(운영 지금), builtin = OTTO 자체 로그인(비밀번호·패스키), off = 시험 전용(Access 끔과 같음).
 * 고르는 차례: OTTO_AUTH(access|builtin) → OTTO_ACCESS(_MODE)=off 면 off → OTTO_ACCESS(_MODE)=enforce 를 적었거나 CF_ACCESS_TEAM_DOMAIN 이 있으면 access → 그 밖(새 설치)은 builtin.
 * 운영 .env 는 OTTO_ACCESS_MODE=enforce·CF_ACCESS_TEAM_DOMAIN 을 둘 다 가져 아무것도 고치지 않아도 access 다.
 */
export type AuthMode = "access" | "builtin" | "off";
export type OwnerLanguage = "ko" | "en";

/** Keychain 서비스 이름 머리. 모모(momo.*·momo-*)와 겹치지 않게 otto- 로 시작한다. 값은 사용자가 넣는다. */
export const KEYCHAIN_PREFIX = "otto-";
export const KEYCHAIN_NAMES = {
  claudeOauthToken: `${KEYCHAIN_PREFIX}claude-oauth-token`,
  openrouter: `${KEYCHAIN_PREFIX}openrouter`,
  /** 두뇌 openai-compatible 프리셋 열쇠(O-51 ①) — core 가 부를 때 Keychain 에서 바로 읽는다(run-core.sh env 아님) */
  xaiApiKey: `${KEYCHAIN_PREFIX}xai-api-key`,
  openaiApiKey: `${KEYCHAIN_PREFIX}openai-api-key`,
  /** 두뇌 openai-compatible 직접 주소(custom) 열쇠 */
  llmApiKey: `${KEYCHAIN_PREFIX}llm-api-key`,
  /** 두뇌 cli 제공자가 OTTO MCP(/mcp)에 붙을 토큰 — 처음 쓸 때 core 가 만들어 넣는다 */
  brainMcpToken: `${KEYCHAIN_PREFIX}brain-mcp-token`,
  sonioxApiKey: `${KEYCHAIN_PREFIX}soniox-api-key`,
  /** 머문 곳 이름(Kakao Local REST) — run-core.sh 가 env 로 넘김(U14 가 씀) */
  kakaoRestKey: `${KEYCHAIN_PREFIX}kakao-rest-key`,
  /** 음악 찾기(AudD) — run-core.sh 가 env 로 넘김(U14 가 씀) */
  auddApiToken: `${KEYCHAIN_PREFIX}audd-api-token`,
  /** Google OAuth 클라이언트 ID·보안 비밀(U05 — connectors/google SECRET_CLIENT 와 같은 이름) */
  googleOauthClient: `${KEYCHAIN_PREFIX}google-oauth-client`,
  /** Google 연결 허가(refresh token) JSON(U05 — SECRET_GRANT 와 같은 이름) */
  googleOauthGrant: `${KEYCHAIN_PREFIX}google-oauth-grant`,
  /** 웹 푸시 VAPID 열쇠 쌍(JSON). core 가 처음 켤 때 만들어 넣는다 */
  webpushVapid: `${KEYCHAIN_PREFIX}webpush-vapid`,
} as const;

/** 로컬 받아쓰기 서버(whisper·qwen) 설정. 포트는 OTTO 줄(88xx) — 모모의 로컬 받아쓰기 포트와 겹치지 않는다 */
export interface ListenConfig {
  /** Soniox 실시간 받아쓰기 키(없으면 받아쓰기·입력창 마이크는 꺼짐) */
  sonioxApiKey: string;
  /** whisper fast 포트. exact = +1, 영어 fast = +2, qwen = +5 */
  whisperPort: number;
  whisperBin: string;
  /** 모델 파일 이름(dataDir/models 아래) */
  whisperModel: string;
  whisperExactModel: string;
  qwenPython: string;
  qwenScript: string;
  qwenModel: string;
  /** 소리 분류(Apple SoundAnalysis) — OTTO_G2_SOUND=off 로 끔 */
  soundClassify: boolean;
}

export const WHISPER_PORT_DEFAULT = 8803;

export interface Config {
  /** 리스너 바인드 주소. 127.0.0.1 만 받는다(바깥 노출은 cloudflared 만 — core 시작이 다른 값을 거절) */
  bindHost: string;
  /** 시험 모드(OTTO_TEST_MODE=1). Access 끔은 이때만 받는다 */
  testMode: boolean;
  /** 뒤 작업 스위치(OTTO_BACKGROUND=off 면 false — 모든 모듈의 background 를 부르지 않는다) */
  background: boolean;
  webPort: number;
  machinePort: number;
  /** relay 전용 리스너. 터널에 연결하지 않는다(같은 맥의 relay 만 붙음). */
  relayPort: number;
  dataDir: string;
  /** SQLite 파일 이름(dataDir 안) */
  dbFile: string;
  webDistDir: string;
  /** 웹앱 공개 주소. Google OAuth 리디렉션 URI 를 만든다. */
  publicWebUrl: string;
  /** machine 리스너 공개 주소(터널 otto-api.akadia.app, Access 없음) */
  publicMachineUrl: string;
  policyFile: string;
  /** Claude 계정 목록 파일(OTTO_ACCOUNTS_FILE). 없으면 config/accounts.local.json → config/accounts.json(modules/accounts.ts) */
  accountsFile?: string;
  /** Claude Code 권한 요청 정책 */
  ccPolicyFile: string;
  /** keychain: macOS Keychain (운영) / memory: 프로세스 메모리 (테스트·임시 실행) */
  secrets: "keychain" | "memory";
  /** Keychain 서비스 이름(전부 otto- 로 시작) */
  keychain: typeof KEYCHAIN_NAMES;
  models: Record<ModelTier, string>;
  /** OTTO 가 사용자를 부를 이름(OTTO_OWNER_NAME, 기본 「사용자」). 커밋·시험 자료에는 실제 이름을 넣지 않는다 */
  ownerName: string;
  /** 모델 지시에 넣을 주인 신상 한두 문장(OTTO_OWNER_PROFILE, 기본 빈 글 — 비면 지시문에서 그 문장을 뺀다). 값은 사용자가 .env 에 넣는다 — 코드·커밋·시험 자료에 실제 신상을 넣지 않는다 */
  ownerProfile: string;
  /** 주인의 시간대(IANA). kv owner.settings → OTTO_TIME_ZONE → Asia/Seoul. core 가 켤 때 @otto/shared/tz 에 넣는다 */
  timeZone: string;
  /** 주인이 고른 화면·지시 언어(O-51 ②-1 은 저장만 — 영어판은 ②-2). kv owner.settings → OTTO_LANGUAGE → ko */
  language: OwnerLanguage;
  claudeOauthToken: string | undefined;
  /** 로그인 길(위 AuthMode) */
  auth: { mode: AuthMode };
  access: {
    mode: AccessMode;
    teamDomain: string;
    aud: string;
    ownerEmail: string;
  };
  agent: {
    idleCloseMs: number;
    maxOpenSessions: number;
  };
  /** G2 원래 소리·자막 보관 기한 — 기본 dry-run */
  retention: RetentionConfig;
  /** 들은 것 받아쓰기(U11): Soniox 키(run-core.sh 가 Keychain otto-soniox-api-key → env)와 로컬 whisper·qwen 서버 */
  listen: ListenConfig;
  /** 맡긴 일: Aside CLI 절대 경로(OTTO_ASIDE_BIN=off 면 null — 기능 꺼짐)와 한 차례 상한 */
  aside: {
    bin: string | null;
    turnMaxMs: number;
  };
  /** 힉스필드 CLI 절대 경로(O-52, OTTO_HIGGSFIELD_BIN=off 면 null — 파일이 없어도 기능만 감춘다) */
  higgsfield: { bin: string | null };
  /** Antigravity CLI 절대 경로(제미나이 사용량 O-53, OTTO_AGY_BIN=off 면 null) */
  gemini: { bin: string | null };
  /** 원격 접속(O-115): 테일스케일 CLI(OTTO_TAILSCALE_BIN=off 면 null)와 내 테일넷 이름(OTTO_TAILNET, 예 example.ts.net — 없으면 화면 보기를 감춘다) */
  remote: { tailscaleBin: string | null; tailnet: string | null };
}

const repoRoot = path.resolve(import.meta.dirname, "../../..");

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // OTTO_ACCESS 는 짧은 이름(같은 뜻). 둘 다 있으면 OTTO_ACCESS_MODE 가 먼저
  const mode = env.OTTO_ACCESS_MODE ?? env.OTTO_ACCESS ?? "enforce";
  // i18n-ignore — 운영 설정 오류(로그)
  if (mode !== "enforce" && mode !== "off") throw new Error(`OTTO_ACCESS_MODE 값이 잘못됨: ${mode}`);
  const authEnv = env.OTTO_AUTH?.trim();
  // i18n-ignore — 운영 설정 오류(로그)
  if (authEnv && authEnv !== "access" && authEnv !== "builtin") throw new Error(`OTTO_AUTH 값이 잘못됨: ${authEnv}`);
  const accessWritten = (env.OTTO_ACCESS_MODE ?? env.OTTO_ACCESS) === "enforce";
  const authMode: AuthMode = authEnv ? (authEnv as AuthMode) : mode === "off" ? "off" : accessWritten || env.CF_ACCESS_TEAM_DOMAIN?.trim() ? "access" : "builtin";
  const lang = env.OTTO_LANGUAGE?.trim();
  return {
    bindHost: env.OTTO_BIND_HOST || "127.0.0.1",
    testMode: /^(1|true|on|yes)$/i.test(env.OTTO_TEST_MODE?.trim() ?? ""),
    background: !/^(0|false|off|no)$/i.test(env.OTTO_BACKGROUND?.trim() ?? ""),
    webPort: Number(env.OTTO_WEB_PORT ?? 8800),
    machinePort: Number(env.OTTO_MACHINE_PORT ?? 8801),
    relayPort: Number(env.OTTO_RELAY_PORT ?? 8802),
    dataDir: path.resolve(repoRoot, env.OTTO_DATA_DIR ?? "data"),
    dbFile: env.OTTO_DB_FILE || "otto.db",
    // 시험 서버가 다른 빌드(고치기 전·뒤 측정)를 내게 할 때만 OTTO_WEB_DIST_DIR(운영은 쓰지 않음)
    webDistDir: path.resolve(repoRoot, env.OTTO_WEB_DIST_DIR || "apps/web/dist"),
    publicWebUrl: (env.OTTO_PUBLIC_WEB_URL ?? "https://otto.akadia.app").replace(/\/$/, ""),
    publicMachineUrl: (env.OTTO_PUBLIC_MACHINE_URL ?? "https://otto-api.akadia.app").replace(/\/$/, ""),
    policyFile: path.resolve(repoRoot, env.OTTO_POLICY_FILE ?? "config/policy.yaml"),
    ccPolicyFile: path.resolve(repoRoot, env.OTTO_CC_POLICY_FILE ?? "config/cc-policy.yaml"),
    ...(env.OTTO_ACCOUNTS_FILE?.trim() ? { accountsFile: path.resolve(repoRoot, env.OTTO_ACCOUNTS_FILE.trim()) } : {}),
    secrets: env.OTTO_SECRETS === "memory" ? "memory" : "keychain",
    keychain: KEYCHAIN_NAMES,
    models: {
      light: env.OTTO_MODEL_LIGHT ?? "haiku",
      chat: env.OTTO_MODEL_CHAT ?? "sonnet",
      heavy: env.OTTO_MODEL_HEAVY ?? "opus",
    },
    // i18n-ignore — 모델 지시문에 들어가는 기본 호칭
    ownerName: env.OTTO_OWNER_NAME?.trim() || "사용자",
    ownerProfile: env.OTTO_OWNER_PROFILE?.trim() ?? "",
    timeZone: env.OTTO_TIME_ZONE?.trim() || "Asia/Seoul",
    language: lang === "en" ? "en" : "ko",
    claudeOauthToken: env.CLAUDE_CODE_OAUTH_TOKEN || undefined,
    auth: { mode: authMode },
    access: {
      mode,
      teamDomain: env.CF_ACCESS_TEAM_DOMAIN ?? "",
      aud: env.CF_ACCESS_AUD ?? "",
      ownerEmail: (env.OTTO_OWNER_EMAIL ?? "").toLowerCase(),
    },
    agent: {
      idleCloseMs: Number(env.OTTO_AGENT_IDLE_CLOSE_MS ?? 15 * 60_000),
      maxOpenSessions: Number(env.OTTO_AGENT_MAX_OPEN ?? 3),
    },
    retention: retentionConfig(env),
    listen: {
      sonioxApiKey: env.OTTO_SONIOX_API_KEY ?? "",
      whisperPort: Number(env.OTTO_WHISPER_PORT ?? WHISPER_PORT_DEFAULT),
      whisperBin: env.OTTO_WHISPER_BIN ?? "/opt/homebrew/bin/whisper-server",
      whisperModel: env.OTTO_WHISPER_MODEL ?? "ggml-large-v3-turbo-q5_0.bin",
      whisperExactModel: env.OTTO_WHISPER_EXACT_MODEL ?? "ggml-large-v3-q5_0.bin",
      qwenPython: env.OTTO_QWEN_PYTHON ?? path.join(repoRoot, "apps/asr/.venv/bin/python"),
      qwenScript: path.join(repoRoot, "apps/asr/qwen_server.py"),
      qwenModel: env.OTTO_QWEN_MODEL ?? "qwen3-asr-1.7b",
      soundClassify: env.OTTO_G2_SOUND !== "off",
    },
    aside: {
      bin: env.OTTO_ASIDE_BIN === "off" ? null : path.resolve(env.OTTO_ASIDE_BIN || path.join(os.homedir(), ".local", "bin", "aside")),
      turnMaxMs: Number(env.OTTO_ASIDE_TURN_MAX_MS ?? 30 * 60_000),
    },
    higgsfield: { bin: env.OTTO_HIGGSFIELD_BIN === "off" ? null : path.resolve(env.OTTO_HIGGSFIELD_BIN || "/opt/homebrew/bin/higgsfield") },
    remote: {
      tailscaleBin: env.OTTO_TAILSCALE_BIN === "off" ? null : path.resolve(env.OTTO_TAILSCALE_BIN || "/Applications/Tailscale.app/Contents/MacOS/Tailscale"),
      tailnet: env.OTTO_TAILNET || null,
    },
    gemini: { bin: env.OTTO_AGY_BIN === "off" ? null : path.resolve(env.OTTO_AGY_BIN || path.join(os.homedir(), ".local", "bin", "agy")) },
  };
}

/** SQLite 파일 전체 경로 */
export const dbPath = (cfg: Pick<Config, "dataDir" | "dbFile">): string => path.join(cfg.dataDir, cfg.dbFile);

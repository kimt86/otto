// 환경 변수 → 설정 객체. 비밀값은 launchd 래퍼(scripts/run-core.sh)가 Keychain(otto-*)에서 읽어 env 로 넣는다.
import os from "node:os";
import path from "node:path";
import type { ModelTier } from "@otto/shared";
import { DEFAULT_MODEL as DEFAULT_OPENCODE_MODEL } from "./cc/opencode-handoff.ts";

export type AccessMode = "enforce" | "off";

/** G2 원래 소리·자막 보관 기한 설정. 기본 dry-run */
export interface RetentionConfig {
  audioDays: number;
  transcriptDays: number;
  /** 켜져야 실제로 지운다(기본 꺼짐 = dry-run) */
  delete: boolean;
  /** 설정 값이 잘못됐으면 그 까닭 — 이때는 기본 기한으로 보고만 한다 */
  error?: string;
}

/** Keychain 서비스 이름 머리. 모모(momo.*·momo-*)와 겹치지 않게 otto- 로 시작한다. 값은 사용자가 넣는다. */
export const KEYCHAIN_PREFIX = "otto-";
export const KEYCHAIN_NAMES = {
  claudeOauthToken: `${KEYCHAIN_PREFIX}claude-oauth-token`,
  opencodeServer: `${KEYCHAIN_PREFIX}opencode-server`,
  openrouter: `${KEYCHAIN_PREFIX}openrouter`,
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

// 임시 함수 — U12 에서 g2/retention 으로 옮김(config 가 그쪽을 import 한다).
const DEFAULT_AUDIO_DAYS = 7;
const DEFAULT_TRANSCRIPT_DAYS = 30;
function retentionConfig(env: NodeJS.ProcessEnv): RetentionConfig {
  const errors: string[] = [];
  const days = (name: string, def: number) => {
    const v = env[name]?.trim();
    if (!v) return def;
    if (!/^\d+$/.test(v) || Number(v) < 1) {
      errors.push(`${name}=${v} (1 이상 정수여야 함)`);
      return def;
    }
    return Number(v);
  };
  const audioDays = days("OTTO_RETENTION_AUDIO_DAYS", DEFAULT_AUDIO_DAYS);
  const transcriptDays = days("OTTO_RETENTION_TRANSCRIPT_DAYS", DEFAULT_TRANSCRIPT_DAYS);
  const on = /^(1|true|on|yes)$/i.test(env.OTTO_RETENTION_DELETE?.trim() ?? "");
  // 값이 잘못됐으면 생각보다 많이 지울 수 있으니 스위치를 무시한다
  if (errors.length) return { audioDays, transcriptDays, delete: false, error: `설정 오류 — 지우지 않음: ${errors.join(", ")}` };
  return { audioDays, transcriptDays, delete: on };
}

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
  /** Claude Code 권한 요청 정책 */
  ccPolicyFile: string;
  /** keychain: macOS Keychain (운영) / memory: 프로세스 메모리 (테스트·임시 실행) */
  secrets: "keychain" | "memory";
  /** Keychain 서비스 이름(전부 otto- 로 시작) */
  keychain: typeof KEYCHAIN_NAMES;
  models: Record<ModelTier, string>;
  /** OTTO 가 사용자를 부를 이름(OTTO_OWNER_NAME, 기본 「사용자」). 커밋·시험 자료에는 실제 이름을 넣지 않는다 */
  ownerName: string;
  claudeOauthToken: string | undefined;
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
  /** opencode 로 이어 하기 */
  opencode: {
    /** opencode serve 주소. OTTO_OPENCODE_URL=off 면 null(기능 꺼짐) */
    url: string | null;
    /** 서버 암호(시험용 — 없으면 운영은 Keychain otto-opencode-server) */
    password: string | undefined;
    /** 새로 켤 때의 모델(provider/model) */
    model: string;
    /** Claude Code 기록 폴더 */
    claudeProjects: string;
  };
  /** 들은 것 받아쓰기(U11): Soniox 키(run-core.sh 가 Keychain otto-soniox-api-key → env)와 로컬 whisper·qwen 서버 */
  listen: ListenConfig;
  /** 맡긴 일: Aside CLI 절대 경로(OTTO_ASIDE_BIN=off 면 null — 기능 꺼짐)와 한 차례 상한 */
  aside: {
    bin: string | null;
    turnMaxMs: number;
  };
}

const repoRoot = path.resolve(import.meta.dirname, "../../..");

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // OTTO_ACCESS 는 짧은 이름(같은 뜻). 둘 다 있으면 OTTO_ACCESS_MODE 가 먼저
  const mode = env.OTTO_ACCESS_MODE ?? env.OTTO_ACCESS ?? "enforce";
  if (mode !== "enforce" && mode !== "off") throw new Error(`OTTO_ACCESS_MODE 값이 잘못됨: ${mode}`);
  return {
    bindHost: env.OTTO_BIND_HOST || "127.0.0.1",
    testMode: /^(1|true|on|yes)$/i.test(env.OTTO_TEST_MODE?.trim() ?? ""),
    background: !/^(0|false|off|no)$/i.test(env.OTTO_BACKGROUND?.trim() ?? ""),
    webPort: Number(env.OTTO_WEB_PORT ?? 8800),
    machinePort: Number(env.OTTO_MACHINE_PORT ?? 8801),
    relayPort: Number(env.OTTO_RELAY_PORT ?? 8802),
    dataDir: path.resolve(repoRoot, env.OTTO_DATA_DIR ?? "data"),
    dbFile: env.OTTO_DB_FILE || "otto.db",
    webDistDir: path.resolve(repoRoot, "apps/web/dist"),
    publicWebUrl: (env.OTTO_PUBLIC_WEB_URL ?? "https://otto.akadia.app").replace(/\/$/, ""),
    publicMachineUrl: (env.OTTO_PUBLIC_MACHINE_URL ?? "https://otto-api.akadia.app").replace(/\/$/, ""),
    policyFile: path.resolve(repoRoot, env.OTTO_POLICY_FILE ?? "config/policy.yaml"),
    ccPolicyFile: path.resolve(repoRoot, env.OTTO_CC_POLICY_FILE ?? "config/cc-policy.yaml"),
    secrets: env.OTTO_SECRETS === "memory" ? "memory" : "keychain",
    keychain: KEYCHAIN_NAMES,
    models: {
      light: env.OTTO_MODEL_LIGHT ?? "haiku",
      chat: env.OTTO_MODEL_CHAT ?? "sonnet",
      heavy: env.OTTO_MODEL_HEAVY ?? "opus",
    },
    ownerName: env.OTTO_OWNER_NAME?.trim() || "사용자",
    claudeOauthToken: env.CLAUDE_CODE_OAUTH_TOKEN || undefined,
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
    opencode: {
      url: env.OTTO_OPENCODE_URL === "off" ? null : (env.OTTO_OPENCODE_URL || "http://127.0.0.1:4096").replace(/\/+$/, ""),
      password: env.OTTO_OPENCODE_PASSWORD || undefined,
      model: env.OTTO_OPENCODE_MODEL || DEFAULT_OPENCODE_MODEL,
      claudeProjects: env.OTTO_CLAUDE_PROJECTS ? path.resolve(env.OTTO_CLAUDE_PROJECTS) : path.join(os.homedir(), ".claude", "projects"),
    },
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
  };
}

/** SQLite 파일 전체 경로 */
export const dbPath = (cfg: Pick<Config, "dataDir" | "dbFile">): string => path.join(cfg.dataDir, cfg.dbFile);

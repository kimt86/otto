// 로그인·첫 실행 마법사 API(O-51 ②-1) — core auth/routes.ts·modules/setup.ts.
// api.ts 의 call 은 401 을 늘 「로그인이 끝남」으로 던진다. 로그인 화면은 401(비밀번호 틀림)·429(기다림)의 글이 필요해 여기서 fetch 를 직접 쓴다.
// 비밀번호·열쇠 값은 보내기만 하고 상태·로그에 남기지 않는다.
// 글은 i18n 자리 「setup」(O-51 ②-2a).
import { t } from "../i18n.ts";

export type AuthMode = "access" | "builtin" | "off";
export type OwnerLanguage = "ko" | "en";

export interface AuthState {
  mode: AuthMode;
  owner: boolean;
  loggedIn: boolean;
  setupCodeNeeded: boolean;
  /** 이 주소에서 패스키를 쓸 수 있나(공개 https 주소 또는 이 맥 localhost) */
  passkeyReady?: boolean;
  timeZone: string;
  language: OwnerLanguage;
  name?: string;
  hasPassword?: boolean;
  passkeys?: number;
  setupDone?: boolean;
}

export interface SetupStatus {
  auth: { mode: AuthMode };
  owner: { name: string; language: OwnerLanguage; timeZone: string; setupDoneAt: string | null; from: { name: string; timeZone: string } };
  brain: { chat: boolean; light: boolean };
  secrets: Record<"soniox" | "claude", { set: boolean; fromEnv: boolean }>;
  restartNeeded: boolean;
  relayCommand: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string; message: string; retryAfterMs?: number };

async function send<T>(path: string, method = "GET", body?: unknown): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      redirect: "manual",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return { ok: false, status: 0, error: "network", message: t("setup.unreachable") };
  }
  if (res.type === "opaqueredirect") return { ok: false, status: 401, error: "unauthorized", message: t("setup.loginNeeded") };
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return { ok: true, value: json as T };
  return {
    ok: false,
    status: res.status,
    error: typeof json.error === "string" ? json.error : "failed",
    message: typeof json.message === "string" ? json.message : res.status === 401 ? t("setup.loginNeeded") : t("setup.requestFailed", { status: res.status }),
    ...(typeof json.retryAfterMs === "number" ? { retryAfterMs: json.retryAfterMs } : {}),
  };
}

export const setupApi = {
  state: () => send<AuthState>("/api/auth/state"),
  setup: (b: { name: string; password?: string; code?: string }) => send<{ ok: true }>("/api/auth/setup", "POST", b),
  login: (password: string) => send<{ ok: true }>("/api/auth/login", "POST", { password }),
  logout: () => send<{ ok: true }>("/api/auth/logout", "POST", {}),
  logoutAll: () => send<{ ok: true; ended: number }>("/api/auth/logout-all", "POST", {}),
  password: (next: string, current?: string) => send<{ ok: true }>("/api/auth/password", "POST", { next, ...(current ? { current } : {}) }),
  registerOptions: () => send<Record<string, unknown>>("/api/auth/passkey/register-options", "POST", {}),
  register: (response: unknown, label: string) => send<{ ok: true }>("/api/auth/passkey/register", "POST", { response, label }),
  loginOptions: () => send<Record<string, unknown>>("/api/auth/passkey/login-options", "POST", {}),
  passkeyLogin: (response: unknown) => send<{ ok: true }>("/api/auth/passkey/login", "POST", { response }),
  status: () => send<SetupStatus>("/api/setup"),
  owner: (patch: Partial<{ name: string; language: OwnerLanguage; timeZone: string }>) => send<SetupStatus["owner"]>("/api/setup/owner", "PUT", patch),
  setSecret: (id: "soniox" | "claude", value: string) => send<{ ok: true; set: true }>(`/api/setup/secrets/${id}`, "PUT", { value }),
  deleteSecret: (id: "soniox" | "claude") => send<{ ok: true; set: false }>(`/api/setup/secrets/${id}`, "DELETE"),
  done: () => send<SetupStatus["owner"]>("/api/setup/done", "POST", {}),
};

/** 기다릴 시간 글(「30초」·「2분」) */
export function waitWord(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return s < 60 ? t("setup.waitSeconds", { count: s }) : t("setup.waitMinutes", { count: Math.ceil(s / 60) });
}

/** 이 기기의 시간대(브라우저가 아는 것) */
export function deviceTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** 고르기 쉬운 시간대 몇 개(직접 적기도 된다) */
export const COMMON_TIME_ZONES = ["Asia/Seoul", "Asia/Tokyo", "America/Los_Angeles", "America/New_York", "Europe/London", "Europe/Berlin"] as const;

/** 마법사 걸음(주인 만들기는 자체 로그인 첫 설정에서만). word 는 getter — 읽을 때 지금 언어(i18n.ts 머리) */
export const SETUP_STEPS = [
  { id: "owner", get word() { return t("setup.stepOwner"); } },
  { id: "me", get word() { return t("setup.stepMe"); } },
  { id: "brain", get word() { return t("setup.stepBrain"); } },
  { id: "google", get word() { return t("setup.stepGoogle"); } },
  { id: "speech", get word() { return t("setup.stepSpeech"); } },
  { id: "relay", get word() { return t("setup.stepRelay"); } },
] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number]["id"];

/** 보일 걸음: 주인이 아직 없을 때만 「주인」 */
export function stepsFor(needOwner: boolean): SetupStepId[] {
  return SETUP_STEPS.map((s) => s.id).filter((id) => needOwner || id !== "owner");
}

/** 주인 만들기 칸 검사 — 틀리면 글, 맞으면 null */
export function ownerFormProblem(f: { name: string; password: string; again: string; passkeyOnly: boolean; code: string; codeNeeded: boolean }): string | null {
  if (!f.name.trim()) return t("setup.needName");
  if (f.codeNeeded && !f.code.trim()) return t("setup.needCode");
  if (f.passkeyOnly) return null;
  if ([...f.password].length < 10) return t("setup.passwordShort");
  if (f.password !== f.again) return t("setup.passwordMismatch");
  return null;
}

/** 이 화면의 주소(첫 실행 마법사는 #/setup) */
export const SETUP_HASH = "#/setup";
export const isSetupHash = (h: string) => h === SETUP_HASH || h.startsWith(`${SETUP_HASH}?`) || h.startsWith(`${SETUP_HASH}/`);

/** 마지막으로 본 로그인 길(다음에 열 때 자체 로그인이면 앱보다 먼저 상태를 본다 — Access 운영은 앱을 바로 띄운다) */
export const AUTH_MODE_KEY = "otto.authMode";

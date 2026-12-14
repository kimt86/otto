// 패스키(WebAuthn) 만들기·쓰기 — @simplewebauthn/browser 로 기기 창을 띄우고 core 가 확인한다(auth/routes.ts).
// 패스키 묶음은 첫 실행 마법사·로그인 화면을 열 때만 받는다(동적 import — 운영 첫 화면 묶음에 넣지 않음).
import { t } from "../i18n.ts";
import { setupApi } from "./setup-api.ts";

export const passkeySupported = (): boolean => typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";

/** 기기 창을 사람이 닫은 것(오류로 알리지 않음) */
const cancelled = (e: unknown) => e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError");

export async function addPasskey(label: string): Promise<{ ok: true } | { ok: false; message: string; cancelled?: boolean }> {
  const opts = await setupApi.registerOptions();
  if (!opts.ok) return { ok: false, message: opts.message };
  const { startRegistration } = await import("@simplewebauthn/browser");
  let response: unknown;
  try {
    response = await startRegistration({ optionsJSON: opts.value as never });
  } catch (e) {
    return { ok: false, message: cancelled(e) ? t("setup.passkeyMakeCancelled") : t("setup.passkeyMakeFailed", { message: e instanceof Error ? e.message : String(e) }), cancelled: cancelled(e) };
  }
  const r = await setupApi.register(response, label);
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}

export async function loginWithPasskey(): Promise<{ ok: true } | { ok: false; message: string; cancelled?: boolean }> {
  const opts = await setupApi.loginOptions();
  if (!opts.ok) return { ok: false, message: opts.message };
  const { startAuthentication } = await import("@simplewebauthn/browser");
  let response: unknown;
  try {
    response = await startAuthentication({ optionsJSON: opts.value as never });
  } catch (e) {
    return { ok: false, message: cancelled(e) ? t("setup.passkeyUseCancelled") : t("setup.passkeyUseFailed", { message: e instanceof Error ? e.message : String(e) }), cancelled: cancelled(e) };
  }
  const r = await setupApi.passkeyLogin(response);
  return r.ok ? { ok: true } : { ok: false, message: r.retryAfterMs ? `${r.message}` : r.message };
}

/** 이 기기 이름(패스키 이름 기본값) */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return t("setup.thisDeviceName");
}

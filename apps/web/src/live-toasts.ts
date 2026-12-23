// 화면 안 알림 토스트(설계서 §5.0.9): 앱을 보는 중에 온 실시간 이벤트 → 짧은 토스트(누르면 그 화면으로).
// 웹 푸시는 앱을 보는 중엔 안 뜰 수 있어 화면 안에서도 알린다. 지금 그 자리를 보고 있으면 띄우지 않는다.
// 순수 함수만(App 이 이벤트를 받아 부르고 ui/toast 로 띄운다).
import { t } from "./i18n.ts";
import type { Approval, CcSession } from "./api.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import type { NamedSession } from "./sessions.tsx";
import type { ToastTone } from "./ui/toast.tsx";
import { looseCardHash } from "./nav.ts";

export interface LiveToast {
  title: string;
  body: string;
  tone: ToastTone;
  /** 누르면 갈 주소 */
  href: string;
  /** 같은 대상의 토스트는 하나만(새 것으로 바꿈) */
  key: string;
}

/** 지금 보고 있는 자리 */
export interface Viewing {
  /** 세션 화면이면 그 세션 */
  session: { host: string; sessionId: string } | null;
  /** 모모 대화가 화면에 보이나(홈·대화) */
  momoChat: boolean;
  /** 화면에 보이는 모모 대화의 id(기본 대화 또는 따로 연 대화 — 2026-10-27). 없으면 momoChat 만 본다 */
  thread?: string | null;
}

// 주소는 작업실 안(U41) — 세션 #/workshop/session/…, 세션에 붙지 않은 카드는 세션 목록 맨 위. OTTO 대화 카드는 대화 시트가 맡으니 오늘 탭으로
const sessionHash = (host: string, sessionId: string) => `#/workshop/session/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}`;

/** 토스트 제목: "momo · main"(워크스페이스 · 세션 이름, 같으면 한 번) — 세션을 모르면 "세션" */
export function sessionName(s: NamedSession | undefined): string {
  return s ? sessionDisplayName(s) : t("shell.toastSession");
}

const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** 세션 상태가 바뀐 이벤트(cc.session_updated: host·sessionId·state·prevState) → 토스트. 승인 대기는 승인 카드 토스트가 맡는다 */
export function sessionToast(
  ev: { host?: unknown; sessionId?: unknown; state?: unknown; prevState?: unknown },
  session: CcSession | undefined,
  viewing: Viewing,
): LiveToast | null {
  if (typeof ev.host !== "string" || typeof ev.sessionId !== "string" || typeof ev.state !== "string") return null;
  if (ev.state === ev.prevState) return null;
  const what: Partial<Record<string, { text: string; tone: ToastTone }>> = {
    done: { get text() { return t("shell.toastDone"); }, tone: "success" },
    error: { get text() { return t("shell.toastError"); }, tone: "error" },
    ended: { get text() { return t("shell.toastEnded"); }, tone: "info" },
  };
  const w = what[ev.state];
  if (!w) return null;
  if (viewing.session && viewing.session.host === ev.host && viewing.session.sessionId === ev.sessionId) return null;
  const err = ev.state === "error" && session?.lastError ? ` — ${cut(session.lastError, 80)}` : "";
  return {
    title: sessionName(session),
    body: `${ev.host}, ${w.text}${err}`,
    tone: w.tone,
    href: sessionHash(ev.host, ev.sessionId),
    key: `cc:${ev.host}/${ev.sessionId}`,
  };
}

/** 새 승인 카드(approval.created, 기다리는 것) → 토스트 */
export function approvalToast(a: Approval, viewing: Viewing): LiveToast | null {
  if (a.status !== "pending") return null;
  if (a.source === "cc" && a.action === "claude_code.trust") {
    // 새 세션 폴더 신뢰 질문 — 세션 목록 맨 위의 카드에서 답한다
    const p = (a.payload ?? {}) as { cwd?: string; risky?: boolean };
    return { title: t("shell.toastTrustTitle"), body: cut(t("shell.toastTrustBody", { cwd: p.cwd ?? "" }), 140), tone: p.risky ? "error" : "warn", href: looseCardHash(a.id), key: `ap:${a.id}` };
  }
  if (a.source === "cc") {
    const p = (a.payload ?? {}) as { host?: string; sessionId?: string; danger?: boolean; questions?: unknown[] };
    if (p.host && p.sessionId && viewing.session?.host === p.host && viewing.session.sessionId === p.sessionId) return null;
    const ask = Array.isArray(p.questions) && p.questions.length > 0;
    return {
      title: ask ? t("shell.toastAsk") : p.danger ? t("shell.toastPermissionDanger") : t("shell.toastPermission"),
      body: cut(a.summary.replace(/^Claude Code (권한|질문) · /, ""), 140),
      tone: p.danger ? "error" : "warn",
      href: p.host && p.sessionId ? sessionHash(p.host, p.sessionId) : looseCardHash(a.id),
      key: `ap:${a.id}`,
    };
  }
  // 모모 대화에서 만든 카드는 그 대화를 보고 있으면 거기 바로 보인다. 누르면 카드가 붙은 대화로(#/t/<대화> — 기본 대화면 홈)
  if (a.threadId && (viewing.thread !== undefined ? viewing.thread === a.threadId : viewing.momoChat)) return null;
  return { title: t("shell.toastApproval"), body: cut(a.summary, 140), tone: "warn", href: a.threadId ? `#/t/${encodeURIComponent(a.threadId)}` : "#/today", key: `ap:${a.id}` };
}

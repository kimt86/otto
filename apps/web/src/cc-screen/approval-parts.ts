// 승인 한 줄 나누기(순수 함수) — 모모 glance.ts 의 actParts·approvalCardHash·trustRow 를 떼어 옮겼다(U41).
// glance 는 오늘 탭(U35a)이 다시 짜므로 작업실 목록(cc-home-model)이 쓰는 세 함수만 여기에 둔다. U35a 는 이 파일을 import 한다.
import type { Approval } from "../api.ts";
import { t } from "../i18n.ts";
import { trustRisky, type TrustSpot } from "@otto/shared/cc-trust";

/** 새 세션 폴더 신뢰 질문 카드 종류(approvals.tsx CC_TRUST_ACTION 과 같다 — 그쪽을 가져오면 이 순수 파일이 화면 부품을 끌고 온다) */
const TRUST_ACTION = "claude_code.trust";

/**
 * 승인 한 줄로: 종류(권한·질문·승인) · 누구(세션 이름) · 무엇.
 * Claude Code 승인 요약은 "Claude Code 권한 · <세션>: <도구> <내용>" 모양(core cc/service.ts) — 머리를 떼어 짧게.
 */
export function actParts(a: Pick<Approval, "source" | "summary" | "payload"> & { action?: string }): { kind: string; who: string; text: string; danger: boolean } {
  const p = a.payload as { questions?: unknown[]; danger?: boolean; host?: string; cwd?: string; risky?: boolean } | undefined;
  if (a.source !== "cc") return { kind: t("session.approvalPartsApproval"), who: "", text: a.summary, danger: false };
  // 새 세션 폴더 신뢰 질문(claude_code.trust): 줄에서 답하지 않는다(trustRow) — 글은 「신뢰 질문 · <폴더 이름>」
  if (a.action === TRUST_ACTION) {
    const tr = trustRow(a)!;
    return { kind: t("session.approvalPartsApproval"), who: p?.host ?? "", text: t("session.approvalPartsTrust", { folder: tr.folder }), danger: tr.warn !== null };
  }
  const kind = p?.questions ? t("session.approvalPartsQuestion") : t("session.approvalPartsPermission");
  // core 가 만든 요약 머리(한국어)를 떼는 정규식 — 못 맞추면 요약 전체를 쓴다
  const m = a.summary.match(/^Claude Code (?:권한|질문) · (.*?): (.*)$/);
  return { kind, who: m?.[1] ?? "", text: m?.[2] ?? a.summary, danger: !!p?.danger };
}

/** 승인함에서 그 카드로 가는 주소(승인함이 ?card= 의 카드로 스크롤·강조) — 작업실 승인함 #/workshop/approvals */
export const approvalCardHash = (id: string) => `#/workshop/approvals?card=${encodeURIComponent(id)}`;

/**
 * 신뢰 질문 카드(claude_code.trust)의 한 줄. 줄에는 바로 승인·거절 단추를 두지 않는다(2026-10-26 C2) —
 * 「살펴본 것」(hooks·MCP)을 보지 않고 신뢰하지 않게, 누르면 승인함의 그 카드로 간다.
 * folder: 폴더 이름(경로 끝), warn: 위험(hooks·MCP·읽지 못한 설정)이면 짧은 경고 글, 아니면 null.
 * 신뢰 카드가 아니면 null.
 */
export function trustRow(a: Pick<Approval, "source" | "summary" | "payload"> & { action?: string }): { folder: string; path: string; warn: string | null } | null {
  if (a.source !== "cc" || a.action !== TRUST_ACTION) return null;
  const p = (a.payload ?? {}) as { cwd?: string; risky?: boolean; spots?: TrustSpot[] };
  const path = p.cwd ?? "";
  const folder = path.replace(/\/+$/, "").split("/").filter(Boolean).pop() ?? (path || a.summary);
  const spots = Array.isArray(p.spots) ? p.spots : [];
  const risky = p.risky ?? trustRisky(spots);
  let warn: string | null = null;
  if (risky) {
    const kinds = [
      spots.some((s) => s.hooks?.length > 0) ? "hooks" : "",
      spots.some((s) => (s.mcpServers ?? 0) > 0) ? "MCP" : "",
      spots.some((s) => s.unreadable?.length > 0) ? t("session.approvalPartsUnreadable") : "",
    ].filter(Boolean);
    warn = kinds.length ? t("session.approvalPartsHas", { kinds: kinds.join("·") }) : t("session.approvalPartsCaution");
  }
  return { folder, path, warn };
}

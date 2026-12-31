// 승인 한 건 — docs/design.md §3 부품(Row · Lead · WordLinks · Receipt)으로 처음부터 다시 짠 지면(J1-4 다듬기, 2026-12-09).
// 모양: 줄(Row) 머리 = 왼쪽 칸 「방금」 + 세션 이름. 그 아래 펼친 자리에 lead 명조 질문 → 명령(왼쪽 2px 괘선, mono) → 인주 caption 경고
//   → 주 단추 「허락」 + 낱말 「거절 · 나중에 · 자세히」. 「자세히」는 얼굴을 바꾸지 않고 아래에 caption 줄(물은 때·왜 묻나·남은 시간·맥락)만 덧붙이고 「접기」로 돌아간다.
// 답한 뒤에는 그 자리에 영수증(Receipt) 한 줄 「거절함 · otto-ui / 기록 화면 시안」이 남는다. 위험 표시가 붙은 것을 허락했으면 「되돌릴 수 없음」.
// 질문(선택지)은 같은 얼굴 안에 고를 줄 + 직접 쓰기. 새 세션 폴더 신뢰 질문(claude_code.trust)은 경로·살펴본 것을 caption 줄로.
// 세션에 붙지 않은 카드는 projects/sessions-page.tsx, 세션 화면 위로 오르는 지면은 cc-screen/approval-rise.tsx 가 이 부품을 쓴다.
// 뜻·api(결정 브리프 맥락 payload.context, 추천 표시, 답 남겨 두기)는 그대로다 — 화면만 새로.
import { useContext, useEffect, useId, useState, type ReactNode } from "react";
import { LinkText } from "./link-text.tsx";
import { api, ConflictError, type Approval, type ApprovalContext, type AskQuestion } from "./api.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { trustLines, trustRisky, type TrustSpot } from "@otto/shared/cc-trust";
import { sessionHash, useSessionOf } from "./sessions.tsx";
import { filesHash } from "./nav.ts";
import { pathTarget, SessionPathContext } from "./cc-screen/path-links.tsx";
import type { IconName } from "./ui/index.ts";
import { Button, Lead, Receipt, Row, WordLink, WordLinks, type WordLinkProps } from "./design/index.ts";
import { drafts } from "./drafts.ts";
import { Dictate } from "./dictate-button.tsx";
import { openThreadSheet } from "./shell/line-events.ts";
import { language, t as tt, useT } from "./i18n.ts";
import "./approvals.css";


/** 「자세히」의 남은 때: 「3일 남았어요」 · 「5시간 남았어요」 · 「12분 남았어요」 · 「곧 끝나요」 */
function remaining(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return tt("workshop.approvalsRemainSoon");
  const h = Math.floor(ms / 3600_000);
  if (h >= 24) return tt("workshop.approvalsRemainD", { n: Math.floor(h / 24) });
  if (h >= 1) return tt("workshop.approvalsRemainH", { n: h });
  return tt("workshop.approvalsRemainM", { n: Math.max(1, Math.round(ms / 60_000)) });
}

/** 머리 오른쪽 알약: 「23시간 남음」 · 「3일 남음」 · 「12분 남음」 · 「곧 만료」 */
export function remainingShort(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return tt("workshop.approvalsExpiringSoon");
  const h = Math.floor(ms / 3600_000);
  if (h >= 24) return tt("workshop.approvalsLeftD", { n: Math.floor(h / 24) });
  if (h >= 1) return tt("workshop.approvalsLeftH", { n: h });
  return tt("workshop.approvalsLeftM", { n: Math.max(1, Math.round(ms / 60_000)) });
}

const isCc = (a: Approval) => a.source === "cc";
/**
 * Claude Code 권한 카드인지. core 는 "claude_code.permission"(apps/core/src/cc/service.ts ACTION_PERMISSION)을 쓴다.
 * 옛 웹·가짜 데이터가 쓰던 "cc.permission" 도 받는다(운영 DB 에는 0개 — 받아도 해가 없다).
 */
export const CC_PERMISSION_ACTIONS: readonly string[] = ["claude_code.permission", "cc.permission", "claude_code.acp_permission"];
/** ACP 에이전트(O-58 — Antigravity 등) 권한 카드(core cc/acp.ts ACTION_ACP_PERMISSION). 줄 모양은 Claude 권한 카드와 같고, 선택지(options)가 실린다 */
export const CC_ACP_PERMISSION_ACTION = "claude_code.acp_permission";
type AcpOptionLite = { optionId: string; name: string; kind: string };
/** ACP 카드의 「늘 허락」 선택지(있으면) */
export const acpAlwaysOption = (a: Approval): AcpOptionLite | null =>
  a.action === CC_ACP_PERMISSION_ACTION ? (((a.payload as { options?: AcpOptionLite[] } | undefined)?.options ?? []).find((o) => o.kind === "allow_always") ?? null) : null;
export const isCcPermission = (a: Approval) => isCc(a) && CC_PERMISSION_ACTIONS.includes(a.action);
type CcPayload = { host?: string; sessionId?: string; toolName?: string; danger?: boolean; questions?: AskQuestion[]; context?: unknown };
/** 새 세션 폴더 신뢰 질문 카드(core cc/service.ts ACTION_TRUST). 사용자 손으로만 답한다 */
export const CC_TRUST_ACTION = "claude_code.trust";
/** 세션 결정 질문 카드(core cc/decisions.ts, 2026-10-27): 세션이 답 끝에 남긴 「정해 주실 것」 — 답하면 그 세션에 글로 간다 */
export const CC_DECIDE_ACTION = "claude_code.decide";
/** core cc/service.ts TRUST_TITLE 과 같은 한국어 원문(카드 detail 에 든 글 — 시험이 비교). 화면 글은 approvalsTrustTitle */
// i18n-ignore
export const TRUST_TITLE = "이 폴더를 Claude Code 에서 신뢰할까요?";
export const isCcTrust = (a: Approval) => isCc(a) && a.action === CC_TRUST_ACTION;
type TrustPayload = { host?: string; cwd?: string; spots?: TrustSpot[]; risky?: boolean; name?: string; hasPrompt?: boolean };
const trustOf = (a: Approval): TrustPayload | null => (isCcTrust(a) ? ((a.payload as TrustPayload | undefined) ?? {}) : null);
/** 경고색: core 가 정한 risky, 없으면 살펴본 것에서 */
const trustWarn = (t: TrustPayload) => t.risky ?? trustRisky(t.spots ?? []);
const payloadOf = (a: Approval): CcPayload => (isCc(a) ? ((a.payload as CcPayload | undefined) ?? {}) : {});
const questionsOf = (a: Approval) => payloadOf(a).questions;
const isDanger = (a: Approval) => Boolean(payloadOf(a).danger);

/** Claude Code 가 저 스스로 띄운 안내 창의 카드(relay notice-dialog.ts). 저절로든 「추천대로」든 대신 고르지 않는다 */
const NOTICE_TOOL = "Dialog";

/** 결정 브리프로 그릴 카드: Claude Code 질문·권한·결정 카드(신뢰 카드·OTTO 대화 승인은 예전 모양) */
export const isBrief = (a: Approval) => isCc(a) && !isCcTrust(a) && (!!questionsOf(a) || isCcPermission(a));

const FOUND_MAX = 3;
const LINKS_MAX = 6;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * 카드 맥락(payload.context, 계약 G2). 모양이 어긋난 칸은 버리고, 남는 것이 없으면 null(옛 카드·못 만듦 — 맥락 칸 없이).
 * 알아낸 것은 3줄까지, 링크는 이름이 있고 주소(http·https)나 경로가 있는 것만.
 */
export function contextOf(a: Approval): ApprovalContext | null {
  const c = payloadOf(a).context as Partial<Record<keyof ApprovalContext, unknown>> | null | undefined;
  if (!c || typeof c !== "object") return null;
  const why = str(c.why, 400);
  const found = (Array.isArray(c.found) ? c.found : []).map((f) => str(f, 200)).filter(Boolean).slice(0, FOUND_MAX);
  const links: ApprovalContext["links"] = [];
  for (const l of Array.isArray(c.links) ? c.links : []) {
    if (!l || typeof l !== "object" || links.length >= LINKS_MAX) continue;
    const o = l as Record<string, unknown>;
    const url = str(o.url, 2000);
    const path = str(o.path, 1000);
    const label = str(o.label, 120) || path || url;
    const okUrl = /^https?:\/\//i.test(url);
    if (!label || (!okUrl && !path)) continue;
    links.push({ label, ...(okUrl ? { url } : {}), ...(path ? { path } : {}) });
  }
  if (!why && !found.length && !links.length) return null;
  return { why, found, links, at: str(c.at, 40) };
}

/** 선택지 이름 끝·사이의 추천 표시(「(추천)」·「[추천]」·「(Recommended)」) */
const REC_MARK = /\s*[(\[（［]\s*(?:추천|recommended)\s*[)\]）］]\s*/i;
/** 세션 결정 카드의 「추천대로」 보기(core cc/decisions.ts DECIDE_REC) */
// i18n-ignore — core 가 보내는 보기 이름(약속된 글)
export const DECIDE_REC_LABEL = "추천대로";

/** 선택지 이름 → 보일 이름과 추천 여부(보내는 답은 원래 이름 그대로) */
export function recommendedOf(label: string): { text: string; rec: boolean } {
  if (label.trim() === DECIDE_REC_LABEL || label.trim() === "As recommended") return { text: label, rec: true };
  if (REC_MARK.test(label)) return { text: label.replace(REC_MARK, " ").replace(/\s+/g, " ").trim() || label, rec: true };
  return { text: label, rec: false };
}

// 결정 카드 보기(core cc/decisions.ts)의 두 언어 글 — 카드를 만든 뒤 언어가 바뀌어도 알아본다
const YES = ["네", "Yes"]; // i18n-ignore — 비교용 값
const NO = ["아니요", "No"]; // i18n-ignore — 비교용 값
const LATER = ["나중에", "Later"]; // i18n-ignore — 비교용 값
const YES_NO_HEAD = /^(?:(예|네|yes)|(아니요|아니오|no))(?=$|[\s,.:;(·—-])[\s,.:;·—-]*/i; // i18n-ignore — 추천 글 머리의 예·아니요

/** 그려 줄 보기 하나. value 는 보내는 답(원래 이름), alias 는 합쳐져 사라진 보기의 이름(남겨 둔 답이 그 값일 수 있다) */
export interface ShownOption {
  value: string;
  alias?: string;
  text: string;
  desc: string;
  rec: boolean;
}
/**
 * 보기 → 그릴 보기(순수). 「추천대로(예)」와 「네」처럼 같은 답은 하나로 합친다 — 보내는 값은 추천 쪽(까닭이 함께 간다).
 * decide(결정 카드)면 「나중에」를 뺀다: 답하지 않은 질문이 곧 나중에다.
 */
export function shownOptions(q: AskQuestion, decide = false): ShownOption[] {
  const all = q.options.filter((o) => !decide || !LATER.includes(o.label)).map((o): ShownOption => ({ value: o.label, desc: o.description ?? "", ...recommendedOf(o.label) }));
  const rec = all.find((o) => o.value === DECIDE_REC_LABEL || o.value === "As recommended");
  const m = rec && YES_NO_HEAD.exec(rec.desc.trim());
  const same = m && all.find((o) => (m[1] ? YES : NO).includes(o.value));
  if (!rec || !m || !same) return all;
  return all.filter((o) => o !== rec).map((o) => (o === same ? { value: rec.value, alias: o.value, text: o.text, desc: rec.desc.trim().slice(m[0].length), rec: true } : o));
}
/** 짧은 보기는 한 줄에 단추로 나란히, 하나라도 설명이 길면 줄마다 하나씩(순수) */
export const OPTION_INLINE_MAX = 30;
export const optionsInline = (os: readonly ShownOption[]): boolean => os.every((o) => o.text.length + o.desc.length <= OPTION_INLINE_MAX);

/** 머리 제목에 질문 글을 그대로 쓸 길이(넘으면 「Claude의 질문」 등 + 질문 글은 선택 칸에) */
export const BRIEF_TITLE_MAX = 90;
/** 질문이 하나이고 짧으면 그 질문이 머리 제목(선택 칸은 「고를 길」) */
export function briefTitle(a: Approval): { title: string; questionInTitle: boolean } {
  const qs = questionsOf(a);
  if (qs?.length === 1 && qs[0]!.question.trim().length <= BRIEF_TITLE_MAX) return { title: qs[0]!.question.trim(), questionInTitle: true };
  return { title: cardHead(a).title, questionInTitle: false };
}

/**
 * Claude Code 권한 카드의 detail(core cc/service.ts): "호스트: …\n세션: 이름 (pane)\n폴더: …\n도구: …\n\n<무엇>\n\n⚠ 주의 — <까닭>".
 * 머리 줄(이름: 값)과 본문(명령·무엇), 위험 까닭으로 나눈다. 모양이 다르면 본문에 전부.
 */
export function parseCcDetail(detail: string): { fields: Record<string, string>; body: string; dangerReason: string | null } {
  const fields: Record<string, string> = {};
  const lines = detail.split("\n");
  let i = 0;
  for (; i < lines.length; i++) {
    const m = lines[i]!.match(/^([^:\n]{1,12}):\s?(.*)$/);
    if (!m) break;
    fields[m[1]!.trim()] = m[2]!.trim();
  }
  if (i === 0) return { fields: {}, body: detail.trim(), dangerReason: null };
  const rest = lines.slice(i);
  let dangerReason: string | null = null;
  const body: string[] = [];
  for (const l of rest) {
    const d = l.match(/^⚠\s*주의\s*—\s*(.*)$/);
    if (d) dangerReason = d[1]!.trim() || tt("workshop.approvalsDangerDefault");
    else body.push(l);
  }
  return { fields, body: body.join("\n").trim(), dangerReason };
}

/** 정책의 위험 까닭을 사람 말로(「위험 패턴: \\brm…」 같은 정규식은 보이지 않는다) */
export function plainDanger(reason: string): string {
  if (/위험 패턴|\\b|[[\]*+]{2,}/.test(reason)) return /rm|삭제|지우/.test(reason) ? tt("workshop.approvalsDangerDelete") : tt("workshop.approvalsDangerHard");
  return reason;
}

/** "세션: 이름 (w1:p3)" → 이름 */
const sessionNameOf = (v: string | undefined) => v?.replace(/\s*\([^()]*\)\s*$/, "").trim() || null;

/** 상태 한마디(결정된 카드·대기 중 남은 시간) */

/** 왼쪽 칸 때: 방금 · 12분 · 3시간 · 2일 */
export function whenShort(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return tt("workshop.approvalsJustNow");
  if (s < 3600) return tt("workshop.approvalsMin", { n: Math.floor(s / 60) });
  if (s < 86400) return tt("workshop.approvalsHour", { n: Math.floor(s / 3600) });
  return tt("workshop.approvalsDay", { n: Math.floor(s / 86400) });
}

/** 「오후 12:49」 */
const clock = (iso: string) => new Date(iso).toLocaleTimeString(language() === "en" ? "en-US" : "ko-KR", { hour: "numeric", minute: "2-digit" });

/** 답한 뒤 영수증 낱말(사람 말). fail 이면 인주 「확인 필요」 */
export function decidedWord(a: Approval): { what: string; fail: boolean } {
  const trust = trustOf(a);
  const running = a.execStatus === "running" || a.execStatus === null;
  if (trust) {
    if (a.status === "expired") return { what: tt("workshop.approvalsTrustTimedOut"), fail: false };
    if (a.status === "denied") return { what: tt("workshop.approvalsTrustDenied"), fail: false };
    if (a.status === "withdrawn") return { what: tt("workshop.approvalsWithdrawn"), fail: false };
    if (running) return { what: tt("workshop.approvalsOpening"), fail: false };
    if (a.execStatus === "failed") return { what: tt("workshop.approvalsOpenFailed"), fail: true };
    return { what: tt("workshop.approvalsTrustOpened"), fail: false };
  }
  if (isCc(a)) {
    const q = !!questionsOf(a);
    if (a.status === "withdrawn") return { what: a.decidedBy === "terminal" ? tt("workshop.approvalsDecidedInTerminal") : tt("workshop.approvalsLeftToTerminal"), fail: false };
    if (a.status === "expired") return { what: tt("workshop.approvalsTimedOutTerminal"), fail: false };
    if (a.status === "denied") return { what: q ? tt("workshop.approvalsNotAnswered") : tt("workshop.approvalsDenied"), fail: false };
    if (running) return { what: tt("workshop.approvalsSending"), fail: false };
    if (a.execStatus === "failed") return { what: tt("workshop.approvalsSendFailed"), fail: true };
    return { what: q ? tt("workshop.approvalsAnswered") : tt("workshop.approvalsAllowed"), fail: false };
  }
  if (a.status === "denied") return { what: tt("workshop.approvalsDenied"), fail: false };
  if (a.status === "expired") return { what: tt("workshop.approvalsTimedOutNotDone"), fail: false };
  if (a.status === "withdrawn") return { what: tt("workshop.approvalsWithdrawn"), fail: false };
  if (running) return { what: tt("workshop.approvalsRunning"), fail: false };
  if (a.execStatus === "failed") return { what: tt("workshop.approvalsRunFailed"), fail: true };
  return { what: a.status === "auto_approved" ? tt("workshop.approvalsAutoAllowed") : tt("workshop.approvalsAllowed"), fail: false };
}

/** 묻는 문장·도구(사람 말 — 「도구 실행 허용」 같은 구현 말투 없음) */
export function cardHead(a: Approval): { icon: IconName; tone: "blue" | "red" | "accent"; title: string; tool: string | null } {
  const trust = trustOf(a);
  if (trust) return { icon: trustWarn(trust) ? "alert" : "folder", tone: trustWarn(trust) ? "red" : "accent", title: tt("workshop.approvalsTrustTitle"), tool: null };
  const qs = questionsOf(a);
  if (qs && a.action === CC_DECIDE_ACTION) return { icon: "question", tone: "blue", title: tt("workshop.approvalsHeadDecide"), tool: null };
  if (qs) return { icon: "question", tone: "blue", title: tt("workshop.approvalsHeadAsk"), tool: null };
  if (isCcPermission(a)) {
    // i18n-ignore — core detail 의 머리 줄 이름
    const tool = payloadOf(a).toolName ?? parseCcDetail(a.detail).fields["도구"] ?? null;
    return { icon: isDanger(a) ? "alert" : "shield", tone: isDanger(a) ? "red" : "accent", title: tool ? tt("workshop.approvalsHeadRunTool", { tool }) : tt("workshop.approvalsHeadRun"), tool };
  }
  return { icon: "shield", tone: "accent", title: a.summary, tool: null };
}

/** 접힌 한 줄: 무엇을 기다리나(사람 말) · 엿보기 */
export function collapsedLine(a: Approval): { title: string; peek: string } {
  const trust = trustOf(a);
  if (trust) return { title: tt("workshop.approvalsWaitTrust"), peek: trust.cwd ?? a.summary };
  const qs = questionsOf(a);
  if (qs?.length) {
    const first = qs[0]!;
    return { title: a.action === CC_DECIDE_ACTION ? tt("workshop.approvalsWaitDecide") : tt("workshop.approvalsWaitAnswer"), peek: `${first.question}${qs.length > 1 ? tt("workshop.approvalsMore", { n: qs.length - 1 }) : ""}` };
  }
  const h = cardHead(a);
  const body = isCc(a) ? parseCcDetail(a.detail).body : a.detail;
  return { title: h.tool ? tt("workshop.approvalsWaitTool", { tool: h.tool }) : tt("workshop.approvalsWaitAllow"), peek: body.replace(/\s+/g, " ").trim() };
}

/** 왜 묻나(사람 말 한 문장) */
export function whyAsk(a: Approval): string {
  if (trustOf(a)) return tt("workshop.approvalsWhyTrust");
  const reason = isCcPermission(a) ? parseCcDetail(a.detail).dangerReason : null;
  if (isDanger(a)) return /rm|삭제|지우/.test(reason ?? a.detail) ? tt("workshop.approvalsWhyDelete") : tt("workshop.approvalsWhyHard");
  const qs = questionsOf(a);
  if (qs) return a.action === CC_DECIDE_ACTION ? tt("workshop.approvalsWhyDecide") : tt("workshop.approvalsWhyAsk");
  if (isCcPermission(a)) return tt("workshop.approvalsWhyPolicy");
  return tt("workshop.approvalsWhyOtto");
}

/** 질문 카드에 고르다 만 답·쓰다 만 의견을 남길 열쇠(2026-11-19 사용자 「의견 넣는 텍스트가 다른 데 갔다 오면 다 없어져 있다」) */
export const askDraftKey = (approvalId: string) => `ask:${approvalId}`;

type AskDraft = { picks: string[][]; other: string[] };

/** 남겨 둔 답을 지금 질문 모양에 맞춰 꺼낸다 — 수·보기가 달라졌으면 맞는 것만, 깨졌으면 빈 답 */
export function readAskDraft(raw: string, questions: AskQuestion[]): AskDraft {
  const empty = { picks: questions.map(() => []), other: questions.map(() => "") };
  if (!raw) return empty;
  try {
    const d = JSON.parse(raw) as { p?: unknown; o?: unknown };
    const p = Array.isArray(d.p) ? d.p : [];
    const o = Array.isArray(d.o) ? d.o : [];
    return {
      picks: questions.map((q, i) => (Array.isArray(p[i]) ? (p[i] as unknown[]).filter((x): x is string => typeof x === "string" && q.options.some((op) => op.label === x)) : [])),
      other: questions.map((_, i) => (typeof o[i] === "string" ? (o[i] as string) : "")),
    };
  } catch {
    return empty;
  }
}

/** 남길 글 — 아무것도 안 골랐고 안 썼으면 ""(지움) */
export const writeAskDraft = (d: AskDraft): string =>
  d.picks.some((v) => v.length) || d.other.some((v) => v.trim()) ? JSON.stringify({ p: d.picks, o: d.other }) : "";

/**
 * Claude 의 선택지 질문에 답하기. 하나 고르기 / 여러 개 고르기, 보기에 없으면 직접 쓰기(쓰면 그 질문의 선택을 해제).
 * 보기가 짧으면 한 줄에 단추로 나란히 놓고 직접 쓰기도 그 줄에 붙인다. 설명이 길면 줄 하나씩(점 칸 + 이름 + 설명). 추천은 인주 label.
 * decide(세션 결정 카드): 하나라도 답하면 보낼 수 있고, 답하지 않은 질문은 「나중에」로 간다.
 * recommend(결정 브리프): 아무것도 고르지 않았고 모든 질문에 추천이 있으면 주 단추가 「추천대로 답하기」.
 */
export function QuestionForm({
  questions,
  busy,
  hint,
  onSubmit,
  onSkip,
  submitLabel,
  skipLabel,
  blocked = false,
  recommend = false,
  fixed = false,
  decide = false,
  onLater,
  soloLegend,
  draftKey,
  links = [],
}: {
  questions: AskQuestion[];
  busy: "approve" | "deny" | null;
  hint: string | null;
  onSubmit: (answers: Record<string, string>) => void;
  onSkip: () => void;
  submitLabel?: string;
  skipLabel?: string;
  /** 보낼 수 없음(까닭은 hint) — 답은 고를 수 있어도 보내기를 막는다 */
  blocked?: boolean;
  /** 결정 브리프: 「추천대로 답하기」 · 직접 쓰기는 여러 줄 */
  recommend?: boolean;
  /** 보기에서만 고른다(Claude Code 가 띄운 안내 창 — relay notice-dialog.ts) */
  fixed?: boolean;
  /** 세션 결정 카드(claude_code.decide) */
  decide?: boolean;
  /** 「나중에」(답하지 않고 접어 둠). 없으면 낱말 없음 */
  onLater?: () => void;
  /** 질문이 하나이고 그 글이 위 문장일 때: 질문 글 대신 이 이름표(「고를 길」) */
  soloLegend?: string;
  /** 있으면 고른 답·쓴 글을 이 열쇠로 남겨 화면을 떠났다 와도 그대로(drafts.ts) */
  draftKey?: string;
  /** 발 줄 끝에 더 붙일 낱말(「자세히」) */
  links?: WordLinkProps[];
}) {
  const t = useT();
  const [init] = useState(() => readAskDraft(draftKey ? drafts.get(draftKey) : "", questions));
  const [picks, setPicks] = useState<string[][]>(decide ? init.picks.map((v) => v.filter((x) => !LATER.includes(x))) : init.picks);
  const [other, setOther] = useState<string[]>(init.other);
  useEffect(() => {
    if (draftKey) drafts.set(draftKey, writeAskDraft({ picks, other }));
  }, [draftKey, picks, other]);
  const id = useId();
  const answerOf = (i: number) => [...picks[i]!, ...(other[i]!.trim() ? [other[i]!.trim()] : [])].join(", ");
  const recs = questions.map((q) => q.options.find((o) => recommendedOf(o.label).rec)?.label ?? null);
  const untouched = questions.every((_, i) => !answerOf(i));
  const byRec = recommend && untouched && recs.every((r) => r !== null);
  const all = questions.every((_, i) => answerOf(i));
  const ready = byRec || all || (decide && !untouched);
  /** 답하지 않은 질문은 그 질문의 「나중에」 보기로 보낸다(core 는 모든 질문의 답을 받는다) */
  const laterOf = (q: AskQuestion) => q.options.find((o) => LATER.includes(o.label))?.label ?? LATER[0]!;
  const solo = soloLegend !== undefined && questions.length === 1;

  const pick = (i: number, label: string, multi: boolean) => {
    setPicks((p) => p.map((v, j) => (j !== i ? v : multi ? (v.includes(label) ? v.filter((x) => x !== label) : [...v, label]) : [label])));
    if (!multi) setOther((o) => o.map((v, j) => (j === i ? "" : v)));
  };
  const write = (i: number, text: string, multi: boolean) => {
    setOther((o) => o.map((v, j) => (j === i ? text : v)));
    if (!multi && text) setPicks((p) => p.map((v, j) => (j === i ? [] : v)));
  };

  return (
    <form
      className="apv-ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || blocked) return;
        onSubmit(Object.fromEntries(questions.map((q, i) => [q.question, byRec ? recs[i]! : answerOf(i) || laterOf(q)])));
      }}
    >
      {questions.map((q, i) => {
        const opts = shownOptions(q, decide);
        return (
        <fieldset key={i} className="apv-q" disabled={busy !== null}>
          <legend className={solo ? "t-label apv-q__legend" : "t-body-strong apv-q__legend"}>
            {q.header && !solo && <span className="t-label apv-q__header">{q.header}</span>}
            {solo ? soloLegend : <LinkText text={q.question} />}
          </legend>
          {q.detail && (
            <p className="t-caption apv-q__detail">
              <LinkText text={q.detail} />
            </p>
          )}
          {q.multiSelect && <p className="t-caption apv-q__detail">{t("workshop.approvalsMulti")}</p>}
          <div className={`apv-opts${optionsInline(opts) ? " apv-opts--inline" : ""}`}>
            {opts.map((o) => {
              const on = picks[i]!.includes(o.value) || (o.alias !== undefined && picks[i]!.includes(o.alias));
              return (
                <label key={o.value} className={`apv-opt${on ? " apv-opt--on" : ""}${o.rec ? " apv-opt--rec" : ""}`}>
                  <input type={q.multiSelect ? "checkbox" : "radio"} name={`${id}-q${i}`} checked={on} onChange={() => pick(i, o.value, q.multiSelect)} className="apv-opt__input" />
                  <span className={`apv-opt__mark${q.multiSelect ? " apv-opt__mark--multi" : ""}`} aria-hidden="true" />
                  <span className="apv-opt__body">
                    <span className="t-body apv-opt__label">{o.text}</span>
                    {o.desc && (
                      <span className="t-caption apv-opt__desc">
                        <LinkText text={o.desc} />
                      </span>
                    )}
                  </span>
                  {o.rec && <span className="t-label t-seal apv-opt__rec">{t("workshop.approvalsRec")}</span>}
                </label>
              );
            })}
          {!fixed && <Dictate className="apv-own">
            {recommend ? (
              <textarea
                className="apv-write"
                rows={1}
                value={other[i]}
                onChange={(e) => write(i, e.target.value, q.multiSelect)}
                placeholder={q.multiSelect ? t("workshop.approvalsAddOther") : t("workshop.approvalsWriteOwn")}
                aria-label={t("workshop.approvalsWriteOwnAria", { header: q.header || t("workshop.approvalsQuestion") })}
              />
            ) : (
              <input
                className="apv-write"
                value={other[i]}
                onChange={(e) => write(i, e.target.value, q.multiSelect)}
                placeholder={q.multiSelect ? t("workshop.approvalsAddOther") : t("workshop.approvalsWriteOwn")}
                aria-label={t("workshop.approvalsWriteOwnAria", { header: q.header || t("workshop.approvalsQuestion") })}
              />
            )}
          </Dictate>}
          </div>
        </fieldset>
        );
      })}
      {decide && !untouched && !all && <p className="t-caption apv-hint">{t("workshop.approvalsRestLater")}</p>}
      <div className="apv-acts">
        <Button type="submit" disabled={!ready || blocked} busy={busy === "approve"}>
          {byRec ? t("workshop.approvalsByRec") : (submitLabel ?? t("workshop.approvalsSubmit"))}
        </Button>
        <WordLinks
          items={[
            { label: skipLabel ?? t("workshop.approvalsSkip"), onClick: onSkip, disabled: busy !== null },
            ...(onLater ? [{ label: t("workshop.approvalsLater"), onClick: onLater, disabled: busy !== null }] : []),
            ...links,
          ]}
        />
      </div>
      {hint && <p className="t-caption apv-hint">{hint}</p>}
    </form>
  );
}

/** 승인·거절 한 번(POST /api/approvals/:id/approve·deny — core api/approvals.ts). 답한 카드를 돌려준다. 이미 답한 카드면 ConflictError(.approval) */
export function decideApproval(id: string, kind: "approve" | "deny", answers?: Record<string, string>): Promise<Approval> {
  return kind === "approve" ? api.approve(id, answers) : api.deny(id);
}

/** 허락·거절 발: 주 단추 하나 + 낱말 줄 */
function Acts({ busy, armed, approveLabel, denyLabel, links, onApprove, onDeny }: { busy: "approve" | "deny" | null; armed: boolean; approveLabel: string; denyLabel?: string; links: WordLinkProps[]; onApprove: () => void; onDeny: () => void }) {
  const t = useT();
  return (
    <div className="apv-acts">
      <Button onClick={onApprove} disabled={busy !== null} busy={busy === "approve"}>
        {armed ? t("workshop.approvalsArmed") : approveLabel}
      </Button>
      <WordLinks items={[{ label: busy === "deny" ? t("workshop.approvalsDenying") : (denyLabel ?? t("workshop.approvalsDeny")), onClick: onDeny, disabled: busy !== null }, ...links]} />
    </div>
  );
}

/** 「자세히」로 덧붙는 caption 줄: 물은 때 · 왜 묻나 · 남은 때 · 폴더 */
function MoreLines({ a, now, folder, hint }: { a: Approval; now: number; folder: string | null; hint: string | null }) {
  const t = useT();
  const ago = whenShort(a.createdAt, now);
  const lines: [string, ReactNode][] = [
    [t("workshop.approvalsAsked"), `${clock(a.createdAt)} · ${ago === t("workshop.approvalsJustNow") ? ago : t("workshop.approvalsAgo", { when: ago })}`],
    [t("workshop.approvalsWhy"), whyAsk(a)],
    [t("workshop.approvalsTimeLeft"), `${remaining(a.expiresAt, now)}${isCc(a) && !trustOf(a) ? t("workshop.approvalsThenTerminal") : ""}`],
  ];
  if (folder) lines.push([t("workshop.approvalsFolder"), <span className="apv-mono">{folder}</span>]);
  return (
    <dl className="apv-more" aria-label={t("workshop.approvalsDetails")}>
      {lines.map(([k, v]) => (
        <div key={k} className="apv-more__line t-caption">
          <dt className="apv-more__k">{k}</dt>
          <dd className="apv-more__v">{v}</dd>
        </div>
      ))}
      {hint && <p className="t-caption apv-hint">{hint}</p>}
    </dl>
  );
}

/**
 * 승인 한 건 — Row(왼쪽 칸 때 + 세션 이름, 늘 펼침) 아래에 Lead 질문 · 명령 · 경고 · 「허락」 + 낱말.
 * 답하면 같은 자리에 Receipt 한 줄. 「나중에」는 한 줄 Row 로 접고, 누르면 다시 펼친다.
 */
export function ApprovalCard({
  approval,
  onChange,
  showThreadLink = false,
  confirmDanger = false,
  compact = false,
  collapsible = false,
  focused = false,
  onLater,
}: {
  approval: Approval;
  onChange: (a: Approval) => void;
  showThreadLink?: boolean;
  /** 위험 표시(danger)는 허락을 두 번 눌러야(앞뒤 맥락 없이 누르는 곳) */
  confirmDanger?: boolean;
  /** 세션 화면 위 지면: 왼쪽 칸 들여쓰기 없이, 힌트 줄 없음 */
  compact?: boolean;
  /** 폰: 한 줄로 접힌 채 시작(누르면 펼침) */
  collapsible?: boolean;
  /** 다른 자리에서 이 건을 찾아 왔다 — 왼쪽 인주 선 */
  focused?: boolean;
  /** 「나중에」: 없으면 스스로 한 줄로 접힌다 */
  onLater?: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  /** 위험한 허락을 한 번 눌러 둔 상태(4초 안에 한 번 더) */
  const [armed, setArmed] = useState(false);
  const [folded, setFolded] = useState(collapsible);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const a = approval;
  const pending = a.status === "pending";
  // 답이 끝난 건(다른 곳에서 답함·만료 포함)은 남겨 둔 답을 지운다
  useEffect(() => {
    if (!pending) drafts.set(askDraftKey(a.id), "");
  }, [pending, a.id]);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [pending]);

  const questions = questionsOf(a);
  const act = async (kind: "approve" | "deny", answers?: Record<string, string>, optionId?: string) => {
    setBusy(kind);
    setError(null);
    try {
      onChange(await (optionId ? api.approveOption(a.id, optionId) : decideApproval(a.id, kind, answers)));
      drafts.set(askDraftKey(a.id), "");
    } catch (e) {
      if (e instanceof ConflictError && e.approval) onChange(e.approval);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const head = cardHead(a);
  const trust = trustOf(a);
  const danger = isDanger(a) || (trust !== null && trustWarn(trust));
  const parsed = isCcPermission(a) ? parseCcDetail(a.detail) : null;
  const p = payloadOf(a);
  const session = useSessionOf(p.host, p.sessionId);
  const fields = parsed?.fields ?? (isCc(a) ? parseCcDetail(a.detail).fields : {});
  // 세션 이름: 「otto-ui / 기록 화면 시안」 — detail 의 「세션:」 줄 → 세션 목록 → 요약 앞머리
  const who =
    // i18n-ignore — core detail 머리 줄 이름·요약 앞머리(약속된 글)
    ((session ? sessionDisplayName(session) : null) ?? sessionNameOf(fields["세션"]) ?? a.summary.match(/^Claude Code (?:권한|질문) · (.+?): /)?.[1] ?? (trust ? (trust.name ?? t("workshop.approvalsNewSession")) : isCc(a) ? "Claude Code" : "OTTO"))
      .replace(" · ", " / ");
  const href = p.host && p.sessionId ? sessionHash({ host: p.host, sessionId: p.sessionId }) : null;
  // i18n-ignore — core detail 머리 줄 이름
  const folder = trust ? null : (fields["폴더"] ?? null);
  const always = acpAlwaysOption(a);
  // ACP 카드(O-58)는 터미널이 없어 「터미널에서도 답할 수 있다」 안내를 빼고, 「늘 허락」 낱말을 둔다
  const hint = compact ? null : trust ? t("workshop.approvalsHintTrust") : a.action === CC_ACP_PERMISSION_ACTION ? null : isCc(a) ? t("workshop.approvalsHintTerminal") : null;
  const alwaysLinks: WordLinkProps[] = always ? [{ label: t("session.acpAllowAlways"), ariaLabel: t("session.acpAllowAlwaysTitle", { name: always.name }), onClick: () => void act("approve", undefined, always.optionId), disabled: busy !== null }] : [];
  const later = onLater ?? (() => setFolded(true));
  const approve = () => {
    if (confirmDanger && danger && !armed) setArmed(true);
    else void act("approve");
  };
  const cls = `apv${compact ? " apv--compact" : ""}${focused ? " apv--focus" : ""}${danger ? " apv--danger" : ""}`;
  const whoNode = href ? (
    <a className="apv-who" href={href}>
      {who}
    </a>
  ) : (
    <span className="apv-who">{who}</span>
  );

  // 답한 뒤: 그 자리에 영수증 한 줄
  if (!pending) {
    const w = decidedWord(a);
    const irreversible = danger && (a.status === "approved" || a.status === "auto_approved");
    return (
      <div className={`${cls} apv--done`} data-approval-id={a.id} aria-label={a.summary}>
        <Receipt what={w.what} where={`${who}${irreversible ? t("workshop.approvalsIrreversible") : ""}`} fail={w.fail} {...(href ? { onOpen: () => (location.hash = href) } : {})} />
        {a.execResult && (
          <p className={`t-caption apv-result${a.execStatus === "failed" ? " t-seal" : ""}`}>
            {a.execResult.text}
            {a.execResult.link && (
              <>
                {" "}
                <a href={a.execResult.link} target="_blank" rel="noreferrer">
                  {t("workshop.approvalsOpen")}
                </a>
              </>
            )}
          </p>
        )}
        {showThreadLink && a.threadId && <WordLinks className="apv-thread" items={[{ label: t("workshop.approvalsThread"), onClick: () => openThreadSheet(a.threadId!) }]} />}
      </div>
    );
  }

  // 접힌 한 줄: 무엇을 기다리나(caption) — 누르면 펼침
  if (folded) {
    const line = collapsedLine(a);
    return (
      <div className={`${cls} apv--folded`} data-approval-id={a.id} aria-label={a.summary}>
        <Row lead={whenShort(a.createdAt, now)} sub={line.title} trail={<span className="t-ui apv-open">{questions || trust ? t("workshop.approvalsAnswer") : t("workshop.approvalsExpand")}</span>} onClick={() => setFolded(false)} mine={danger} ariaLabel={`${who} — ${line.title}`}>
          {who}
        </Row>
      </div>
    );
  }

  const moreLink: WordLinkProps = { label: more ? t("workshop.approvalsCollapse") : t("workshop.approvalsDetails"), onClick: () => setMore((m) => !m) };
  const laterLinks: WordLinkProps[] = [{ label: t("workshop.approvalsLater"), onClick: later, disabled: busy !== null }];
  const ctx = contextOf(a);
  const bt = briefTitle(a);
  const errorLine = error && (
    <p className="t-caption t-seal apv-error" role="alert">
      {t("workshop.approvalsCheck")} · {error}
    </p>
  );
  const face = (
    <div className="apv-face">
      <Lead state={busy ? "thinking" : "idle"}>{[bt.title]}</Lead>
      {/* 맥락이 있는 질문은 넓으면 두 단: 왼쪽 까닭·근거, 오른쪽 질문 */}
      <div className={`apv-body${ctx && questions ? " apv-body--split" : ""}`}>
        {parsed?.body && !questions ? <pre className="apv-cmd">{parsed.body}</pre> : !questions && !trust && a.detail ? <p className="t-body apv-detail"><LinkText text={a.detail} /></p> : null}
        {danger && !trust && <p className="t-caption t-seal apv-warn">{parsed?.dangerReason ? plainDanger(parsed.dangerReason) : t("workshop.approvalsMayBeHard")}</p>}
        {ctx && <BriefContext ctx={ctx} host={p.host ?? null} sessionId={p.sessionId ?? null} cwd={session?.cwd ?? null} />}
        {trust && <TrustLines trust={trust} />}
        {questions ? (
          <QuestionForm
            questions={questions}
            busy={busy}
            hint={null}
            recommend={isBrief(a) && p.toolName !== NOTICE_TOOL}
            fixed={p.toolName === NOTICE_TOOL}
            decide={a.action === CC_DECIDE_ACTION}
            onLater={later}
            {...(bt.questionInTitle ? { soloLegend: t("workshop.approvalsSoloLegend") } : {})}
            draftKey={askDraftKey(a.id)}
            onSubmit={(answers) => void act("approve", answers)}
            onSkip={() => void act("deny")}
            links={[moreLink]}
          />
        ) : (
          <Acts
            busy={busy}
            armed={armed}
            approveLabel={trust ? t("workshop.approvalsTrustOpen") : isCc(a) ? t("workshop.approvalsAllow") : t("workshop.approvalsAllowRun")}
            denyLabel={trust ? t("workshop.approvalsDontOpen") : t("workshop.approvalsDeny")}
            links={[...alwaysLinks, ...laterLinks, moreLink]}
            onApprove={trust ? () => void act("approve") : approve}
            onDeny={() => void act("deny")}
          />
        )}
        {more && <MoreLines a={a} now={now} folder={folder} hint={hint} />}
        {showThreadLink && a.threadId && <WordLinks className="apv-thread" items={[{ label: t("workshop.approvalsThread"), onClick: () => openThreadSheet(a.threadId!) }]} />}
        {errorLine}
      </div>
    </div>
  );
  return (
    <div className={`${cls} apv--pending`} data-approval-id={a.id} aria-label={a.summary}>
      <Row lead={whenShort(a.createdAt, now)} expanded detail={face} trail={head.tool ? <span className="apv-tool">{head.tool}</span> : undefined}>
        {whoNode}
      </Row>
    </div>
  );
}

/** 근거 링크 하나: 주소(http·https)는 새 창, 세션 폴더 안 경로는 그 세션 파일 탭을 새 창으로(2026-12-11 사용자 — 카드를 떠나지 않게), 못 바꾸면 글만 */
function BriefLink({ l, host, sessionId, cwd }: { l: ApprovalContext["links"][number]; host: string | null; sessionId: string | null; cwd: string | null }) {
  const pathCtx = useContext(SessionPathContext);
  if (l.url) return <WordLink label={l.label} href={l.url} newTab />;
  const h = host ?? pathCtx?.host ?? null;
  const sid = sessionId ?? pathCtx?.sessionId ?? null;
  const root = cwd ?? pathCtx?.cwd ?? null;
  const rel = l.path ? briefPath(l.path, root) : null;
  if (l.path && rel && h && sid) return <WordLink label={l.label} href={filesHash(h, sid, rel)} newTab />;
  return (
    <span className="t-caption apv-plain" title={l.path}>
      {l.label}
    </span>
  );
}

/**
 * 근거 경로 → 세션 폴더 기준 상대 경로: 세션 글 속 경로와 같은 규칙(pathTarget), 그것이 못 받는 폴더 없는 이름(CURRENT.md)도
 * 세션 폴더 안 상대 경로로 본다(`..`·홈 줄임·절대 경로가 아닐 때만). 못 바꾸면 null
 */
export function briefPath(path: string, cwd: string | null): string | null {
  const t = pathTarget(path, cwd);
  if (t) return t;
  const q = path.trim().replace(/^\.\//, "");
  if (!cwd || !q || q.startsWith("/") || q.startsWith("~") || /\s/.test(q) || q.split("/").some((x) => x === "" || x === "." || x === "..")) return null;
  return q;
}

/** 맥락: 왜 묻나 · 알아낸 것 · 근거 — label 머리 + 본문 caption, 상자 없음 */
function BriefContext({ ctx, host, sessionId, cwd }: { ctx: ApprovalContext; host: string | null; sessionId: string | null; cwd: string | null }) {
  const t = useT();
  return (
    <div className="apv-ctx" aria-label={t("workshop.approvalsContext")}>
      {ctx.why && (
        <section className="apv-ctx__part">
          <h4 className="t-label apv-ctx__h">{t("workshop.approvalsWhy")}</h4>
          <p className="t-body apv-ctx__why">{ctx.why}</p>
        </section>
      )}
      {ctx.found.length > 0 && (
        <section className="apv-ctx__part">
          <h4 className="t-label apv-ctx__h">{t("workshop.approvalsFound")}</h4>
          <ul className="apv-ctx__found">
            {ctx.found.map((f, i) => (
              <li key={i} className="t-body">
                {f}
              </li>
            ))}
          </ul>
        </section>
      )}
      {ctx.links.length > 0 && (
        <section className="apv-ctx__part">
          <h4 className="t-label apv-ctx__h">{t("workshop.approvalsSources")}</h4>
          <p className="apv-ctx__links">
            {ctx.links.map((l, i) => (
              <BriefLink key={i} l={l} host={host} sessionId={sessionId} cwd={cwd} />
            ))}
          </p>
        </section>
      )}
    </div>
  );
}

/** 신뢰 질문: 경로(mono), 살펴본 것 caption 줄(hooks·MCP 는 인주 「주의」) */
function TrustLines({ trust }: { trust: TrustPayload }) {
  const t = useT();
  const lines = trust.spots?.length ? trustLines(trust.spots) : [];
  const then = trust.name && trust.hasPrompt ? t("workshop.approvalsTrustThenBoth", { name: trust.name }) : trust.name ? t("workshop.approvalsTrustThenName", { name: trust.name }) : t("workshop.approvalsTrustThenPrompt");
  return (
    <div className="apv-trust">
      <p className="apv-mono apv-trust__path">{trust.cwd ?? "-"}</p>
      <p className="t-caption apv-trust__lead">{t("workshop.approvalsTrustLead")}</p>
      {(trust.name || trust.hasPrompt) && (
        <p className="t-caption apv-trust__then">{then}</p>
      )}
      {lines.length > 0 && (
        <ul className="apv-trust__list" aria-label={t("workshop.approvalsChecked")}>
          {lines.map((l, i) => (
            <li key={i} className={`t-caption apv-trust__item${l.warn ? " apv-trust__item--warn" : ""}`}>
              <span className={`t-label apv-trust__mark${l.warn ? " t-seal" : ""}`}>{l.warn ? t("workshop.approvalsCaution") : t("workshop.approvalsSeen")}</span>
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

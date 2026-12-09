// 승인 카드. 쓰기 행동은 모두 여기서 사용자가 결정한다.
// 리디자인 S2b(설계서 §5.5): 머리(아이콘 상자 + 제목 + 메타) · 이유 상자(위험이면 빨강) · 명령 상자 · 발(힌트 + 거절·허용).
// Claude 의 질문은 선택지 줄 + 직접 쓰기. compact(세션 화면 오른쪽 패널)는 여백을 줄이고, collapsible(폰)은 한 줄 요약으로 접혀 시작한다.
// 승인함(Claude Code 메뉴 안 칸)은 cc-screen/approvals-pane.tsx.
// 새 세션 폴더 신뢰 질문(claude_code.trust, 2026-10-26)은 따로 그린다: 경로·살펴본 것(hooks·MCP 는 경고색) · 「열지 않기」/「신뢰하고 열기」.
// Claude Code 질문·권한·결정 카드(기다리는 것)는 결정 브리프(2026-11-01 시안 승인 B): 머리(질문 제목 · 세션 · 남은 시간),
// 맥락 칸(왜 묻나 · 알아낸 것 · 근거 — core 가 payload.context 로 붙임) | 선택 칸(선택지 · 추천 강조 · 직접 쓰기 · 「나중에」·「추천대로 답하기」).
// 카드 폭 560px 이상이면 두 칸, 아래면 한 칸으로 쌓인다(@container). 맥락이 없는 카드는 선택 칸만.
import { LinkText } from "./link-text.tsx";
import { useContext, useEffect, useId, useState } from "react";
import { api, ConflictError, type Approval, type ApprovalContext, type AskQuestion } from "./api.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { trustLines, trustRisky, type TrustSpot } from "@otto/shared/cc-trust";
import { ago, SessionLabel, sessionHash, useSessionOf } from "./sessions.tsx";
import { docsHash } from "./nav.ts";
import { pathTarget, SessionPathContext } from "./cc-screen/path-links.tsx";
import { Badge, Button, Icon, type IconName } from "./ui/index.ts";
import { drafts } from "./drafts.ts";
import "./approvals.css";
import { Dictate } from "./dictate-button.tsx";
import { openThreadSheet } from "./shell/line-events.ts";

function remaining(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "곧 만료";
  const h = Math.floor(ms / 3600_000);
  if (h >= 24) return `${Math.floor(h / 24)}일 뒤 만료`;
  if (h >= 1) return `${h}시간 뒤 만료`;
  return `${Math.max(1, Math.round(ms / 60_000))}분 뒤 만료`;
}

/** 머리 오른쪽 알약: 「23시간 남음」 · 「3일 남음」 · 「12분 남음」 · 「곧 만료」 */
export function remainingShort(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "곧 만료";
  const h = Math.floor(ms / 3600_000);
  if (h >= 24) return `${Math.floor(h / 24)}일 남음`;
  if (h >= 1) return `${h}시간 남음`;
  return `${Math.max(1, Math.round(ms / 60_000))}분 남음`;
}

const isCc = (a: Approval) => a.source === "cc";
/**
 * Claude Code 권한 카드인지. core 는 "claude_code.permission"(apps/core/src/cc/service.ts ACTION_PERMISSION)을 쓴다.
 * 옛 웹·가짜 데이터가 쓰던 "cc.permission" 도 받는다(운영 DB 에는 0개 — 받아도 해가 없다).
 */
export const CC_PERMISSION_ACTIONS: readonly string[] = ["claude_code.permission", "cc.permission"];
export const isCcPermission = (a: Approval) => isCc(a) && CC_PERMISSION_ACTIONS.includes(a.action);
type CcPayload = { host?: string; sessionId?: string; toolName?: string; danger?: boolean; questions?: AskQuestion[]; context?: unknown };
/** 새 세션 폴더 신뢰 질문 카드(core cc/service.ts ACTION_TRUST). 사용자 손으로만 답한다 */
export const CC_TRUST_ACTION = "claude_code.trust";
/** 세션 결정 질문 카드(core cc/decisions.ts, 2026-10-27): 세션이 답 끝에 남긴 「정해 주실 것」 — 답하면 그 세션에 글로 간다 */
export const CC_DECIDE_ACTION = "claude_code.decide";
export const TRUST_TITLE = "이 폴더를 Claude Code 에서 신뢰할까요?";
export const isCcTrust = (a: Approval) => isCc(a) && a.action === CC_TRUST_ACTION;
type TrustPayload = { host?: string; cwd?: string; spots?: TrustSpot[]; risky?: boolean; name?: string; hasPrompt?: boolean };
const trustOf = (a: Approval): TrustPayload | null => (isCcTrust(a) ? ((a.payload as TrustPayload | undefined) ?? {}) : null);
/** 경고색: core 가 정한 risky, 없으면 살펴본 것에서 */
const trustWarn = (t: TrustPayload) => t.risky ?? trustRisky(t.spots ?? []);
const payloadOf = (a: Approval): CcPayload => (isCc(a) ? ((a.payload as CcPayload | undefined) ?? {}) : {});
const questionsOf = (a: Approval) => payloadOf(a).questions;
const isDanger = (a: Approval) => Boolean(payloadOf(a).danger);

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
export const DECIDE_REC_LABEL = "추천대로";

/** 선택지 이름 → 보일 이름과 추천 여부(보내는 답은 원래 이름 그대로) */
export function recommendedOf(label: string): { text: string; rec: boolean } {
  if (label.trim() === DECIDE_REC_LABEL) return { text: label, rec: true };
  if (REC_MARK.test(label)) return { text: label.replace(REC_MARK, " ").replace(/\s+/g, " ").trim() || label, rec: true };
  return { text: label, rec: false };
}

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
    if (d) dangerReason = d[1]!.trim() || "항상 묻는 행동입니다";
    else body.push(l);
  }
  return { fields, body: body.join("\n").trim(), dangerReason };
}

/** "세션: 이름 (w1:p3)" → 이름 */
const sessionNameOf = (v: string | undefined) => v?.replace(/\s*\([^()]*\)\s*$/, "").trim() || null;

/** 상태 한마디(결정된 카드·대기 중 남은 시간) */
function stateLabel(a: Approval, now: number): { text: string; tone: "wait" | "ok" | "bad" | "quiet" } {
  const trust = trustOf(a);
  if (trust) {
    if (a.status === "pending") return { text: `답 기다림, ${remaining(a.expiresAt, now)}`, tone: trustWarn(trust) ? "bad" : "wait" };
    if (a.status === "expired") return { text: "만료 — 탭을 닫았습니다", tone: "quiet" };
    if (a.status === "denied") return { text: "열지 않음 — 탭을 닫았습니다", tone: "quiet" };
    if (a.status === "withdrawn") return { text: "취소됨 — 새 세션을 다시 띄우세요", tone: "quiet" };
    if (a.execStatus === "running" || a.execStatus === null) return { text: "여는 중", tone: "wait" };
    if (a.execStatus === "failed") return { text: "열지 못함", tone: "bad" };
    return { text: "신뢰하고 열었음", tone: "ok" };
  }
  if (isCc(a)) {
    // Claude Code 권한 요청: 터미널 대화상자와 동시에 떠 있고, 먼저 답한 쪽이 적용된다
    if (a.status === "pending") return { text: `${questionsOf(a) ? "답 기다림" : "응답 대기"}, ${remaining(a.expiresAt, now)}`, tone: isDanger(a) ? "bad" : "wait" };
    if (a.status === "withdrawn") return { text: a.decidedBy === "terminal" ? "터미널에서 결정됨" : "연결이 끊겨 터미널에 맡김", tone: "quiet" };
    if (a.status === "expired") return { text: "시간 초과 — 터미널에서 결정하세요", tone: "quiet" };
    if (a.status === "denied") return { text: questionsOf(a) ? "답하지 않음" : "거절함", tone: "quiet" };
    if (a.execStatus === "running" || a.execStatus === null) return { text: "전달하는 중", tone: "wait" };
    if (a.execStatus === "failed") return { text: "전달 실패", tone: "bad" };
    return { text: questionsOf(a) ? "답함" : "허용함", tone: "ok" };
  }
  if (a.status === "pending") return { text: `승인 대기, ${remaining(a.expiresAt, now)}`, tone: "wait" };
  if (a.status === "denied") return { text: "거절함", tone: "quiet" };
  if (a.status === "expired") return { text: "만료되어 실행하지 않음", tone: "quiet" };
  if (a.status === "withdrawn") return { text: "취소됨", tone: "quiet" };
  if (a.execStatus === "running" || a.execStatus === null) return { text: "실행 중", tone: "wait" };
  if (a.execStatus === "failed") return { text: "실행 실패", tone: "bad" };
  return { text: a.status === "auto_approved" ? "자동 실행됨 (정책)" : "실행됨", tone: "ok" };
}

/** 카드 머리 모양: 아이콘·제목 */
export function cardHead(a: Approval): { icon: IconName; tone: "blue" | "red" | "accent"; title: string; tool: string | null } {
  const trust = trustOf(a);
  if (trust) return { icon: trustWarn(trust) ? "alert" : "folder", tone: trustWarn(trust) ? "red" : "accent", title: TRUST_TITLE, tool: null };
  const qs = questionsOf(a);
  if (qs && a.action === CC_DECIDE_ACTION) return { icon: "question", tone: "blue", title: "정해 주실 것", tool: null };
  if (qs) return { icon: "question", tone: "blue", title: "Claude의 질문", tool: null };
  if (isCcPermission(a)) return { icon: isDanger(a) ? "alert" : "shield", tone: isDanger(a) ? "red" : "accent", title: "도구 실행 허용", tool: payloadOf(a).toolName ?? parseCcDetail(a.detail).fields["도구"] ?? null };
  return { icon: "shield", tone: "accent", title: a.summary, tool: null };
}

/** 접힌 한 줄 요약(폰 compact): 제목 · 엿보기 */
export function collapsedLine(a: Approval): { title: string; peek: string } {
  const trust = trustOf(a);
  if (trust) return { title: "신뢰 질문", peek: trust.cwd ?? a.summary };
  const qs = questionsOf(a);
  if (qs?.length) {
    const first = qs[0]!;
    return { title: a.action === CC_DECIDE_ACTION ? "정해 주실 것" : first.header ? `질문, ${first.header}` : "질문", peek: `${first.question}${qs.length > 1 ? ` 외 ${qs.length - 1}개` : ""}` };
  }
  const h = cardHead(a);
  const body = isCc(a) ? parseCcDetail(a.detail).body : a.detail;
  return { title: h.tool ? `허용 요청, ${h.tool}` : h.title, peek: body.replace(/\s+/g, " ").trim() };
}

/**
 * Claude 의 선택지 질문에 답하기. 하나 고르기 / 여러 개 고르기, 보기에 없으면 직접 쓰기(쓰면 그 질문의 선택을 해제).
 * 답은 질문 글 → 고른 보기 label(여럿이면 ", " 로 이음) 또는 직접 쓴 글. 보기 이름의 추천 표시는 떼고 「추천」 딱지로 보인다(보내는 답은 원래 이름).
 * recommend(결정 브리프): 아무것도 고르지 않았고 모든 질문에 추천이 있으면 보내기 단추가 「추천대로 답하기」 — 누르면 추천 보기들로 답한다.
 */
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

export function QuestionForm({
  questions,
  busy,
  hint,
  onSubmit,
  onSkip,
  submitLabel = "답 보내기",
  skipLabel = "답하지 않기",
  blocked = false,
  recommend = false,
  onLater,
  soloLegend,
  draftKey,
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
  /** 「나중에」(답하지 않고 접어 둠). 없으면 단추 없음 */
  onLater?: () => void;
  /** 질문이 하나이고 그 글이 머리 제목일 때: 질문 글 대신 이 이름표(「고를 길」) */
  soloLegend?: string;
  /** 있으면 고른 답·쓴 글을 이 열쇠로 남겨 화면을 떠났다 와도 그대로(drafts.ts) */
  draftKey?: string;
}) {
  const [init] = useState(() => readAskDraft(draftKey ? drafts.get(draftKey) : "", questions));
  const [picks, setPicks] = useState<string[][]>(init.picks);
  const [other, setOther] = useState<string[]>(init.other);
  useEffect(() => {
    if (draftKey) drafts.set(draftKey, writeAskDraft({ picks, other }));
  }, [draftKey, picks, other]);
  const id = useId();
  const answerOf = (i: number) => [...picks[i]!, ...(other[i]!.trim() ? [other[i]!.trim()] : [])].join(", ");
  const recs = questions.map((q) => q.options.find((o) => recommendedOf(o.label).rec)?.label ?? null);
  const untouched = questions.every((_, i) => !answerOf(i));
  const byRec = recommend && untouched && recs.every((r) => r !== null);
  const ready = byRec || questions.every((_, i) => answerOf(i));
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
      className={`apc-ask${recommend ? " apc-ask--brief" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || blocked) return;
        onSubmit(Object.fromEntries(questions.map((q, i) => [q.question, byRec ? recs[i]! : answerOf(i)])));
      }}
    >
      <div className="apc-body">
        {questions.map((q, i) => (
          <fieldset key={i} className="apc-q" disabled={busy !== null}>
            <legend className={`apc-q__text${solo ? " apc-q__text--label" : ""}`}>
              {q.header && !solo && (
                <Badge tone="accent" className="apc-q__header">
                  {q.header}
                </Badge>
              )}
              {solo ? soloLegend : <LinkText text={q.question} />}
            </legend>
            {q.detail && <p className="apc-q__detail"><LinkText text={q.detail} /></p>}
            {q.multiSelect && <p className="apc-q__hint">여러 개 고를 수 있습니다</p>}
            <div className="apc-opts">
              {q.options.map((o) => {
                const on = picks[i]!.includes(o.label);
                const r = recommendedOf(o.label);
                return (
                  <label key={o.label} className={`apc-opt${on ? " apc-opt--on" : ""}${r.rec ? " apc-opt--rec" : ""}`}>
                    <input
                      type={q.multiSelect ? "checkbox" : "radio"}
                      name={`${id}-q${i}`}
                      checked={on}
                      onChange={() => pick(i, o.label, q.multiSelect)}
                      className="apc-opt__input"
                    />
                    <span className="apc-opt__text">
                      <span className="apc-opt__label">
                        {r.text}
                        {r.rec && <span className="apc-opt__rec">추천</span>}
                      </span>
                      {o.description && <span className="apc-opt__desc"><LinkText text={o.description} /></span>}
                    </span>
                  </label>
                );
              })}
            </div>
            {recommend ? (
              <Dictate>
                <textarea
                  className="apc-other apc-other--area"
                  rows={2}
                  value={other[i]}
                  onChange={(e) => write(i, e.target.value, q.multiSelect)}
                  placeholder={q.multiSelect ? "보기에 없는 것 더하기" : "직접 쓰기 — 다른 생각을 적어 보내기"}
                  aria-label={`${q.header || "질문"} 직접 쓰기`}
                />
              </Dictate>
            ) : (
<Dictate>
                <input
                  className="apc-other"
                  value={other[i]}
                  onChange={(e) => write(i, e.target.value, q.multiSelect)}
                  placeholder={q.multiSelect ? "보기에 없는 것 더하기" : "직접 쓰기"}
                  aria-label={`${q.header || "질문"} 직접 쓰기`}
                />
              </Dictate>
            )}
          </fieldset>
        ))}
      </div>
      <div className="apc-foot">
        {hint && <span className="apc-foot__hint">{hint}</span>}
        <span className="apc-foot__btns">
          {onLater && (
            <Button variant="secondary" onClick={onLater} disabled={busy !== null} title="답하지 않고 접어 둡니다(카드는 그대로 기다립니다)">
              나중에
            </Button>
          )}
          <Button variant="ghost" onClick={onSkip} disabled={busy !== null} busy={busy === "deny"}>
            {skipLabel}
          </Button>
          <Button variant="primary" type="submit" icon="check" disabled={!ready || blocked} busy={busy === "approve"} {...(recommend ? { className: "apc-foot__main" } : {})}>
            {byRec ? "추천대로 답하기" : submitLabel}
          </Button>
        </span>
      </div>
    </form>
  );
}

/** 승인·거절 한 번(POST /api/approvals/:id/approve·deny — core api/approvals.ts). 답한 카드를 돌려준다. 이미 답한 카드면 ConflictError(.approval) */
export function decideApproval(id: string, kind: "approve" | "deny", answers?: Record<string, string>): Promise<Approval> {
  return kind === "approve" ? api.approve(id, answers) : api.deny(id);
}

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
  /** 위험 표시(danger) 권한은 허용을 두 번 눌러야(앞뒤 맥락 없이 누르는 곳 — 한눈에 등) */
  confirmDanger?: boolean;
  /** 세션 화면 오른쪽 패널: 여백을 줄이고, 이유 상자는 위험할 때만, 힌트 줄 없음 */
  compact?: boolean;
  /** 폰: 한 줄 요약으로 접힌 채 시작(누르면 펼침) */
  collapsible?: boolean;
  /** 다른 자리(한눈에 줄 등)에서 이 카드를 찾아 왔다 — 강조 테두리 */
  focused?: boolean;
  /** 결정 브리프 「나중에」: 없으면 카드가 스스로 한 줄 요약으로 접힌다(세션 패널은 띠로 돌아가게 넘긴다) */
  onLater?: () => void;
}) {
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  /** 위험한 허용을 한 번 눌러 둔 상태(4초 안에 한 번 더) */
  const [armed, setArmed] = useState(false);
  const [open, setOpen] = useState(!collapsible);
  const bodyId = useId();
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const a = approval;
  const pending = a.status === "pending";
  // 답이 끝난 카드(다른 곳에서 답함·만료 포함)는 남겨 둔 답을 지운다
  useEffect(() => {
    if (!pending) drafts.set(askDraftKey(a.id), "");
  }, [pending, a.id]);

  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [pending]);

  const questions = questionsOf(a);
  const act = async (kind: "approve" | "deny", answers?: Record<string, string>) => {
    setBusy(kind);
    setError(null);
    try {
      onChange(await decideApproval(a.id, kind, answers));
      drafts.set(askDraftKey(a.id), "");
    } catch (e) {
      if (e instanceof ConflictError && e.approval) onChange(e.approval);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const state = stateLabel(a, now);
  const head = cardHead(a);
  const trust = trustOf(a);
  const danger = isDanger(a) || (trust !== null && trustWarn(trust));
  const cc = isCcPermission(a);
  const parsed = cc ? parseCcDetail(a.detail) : null;
  const p = payloadOf(a);
  // 세션 이름: detail 의 「세션:」 줄, 없으면 요약 「Claude Code 권한 · <이름>: …」
  const sessionName = sessionNameOf(parsed?.fields["세션"]) ?? a.summary.match(/^Claude Code (?:권한|질문) · (.+?): /)?.[1] ?? null;
  const host = p.host ?? parsed?.fields["호스트"] ?? null;
  // 세션 목록에 있으면 워크스페이스 + 세션 이름(SessionLabel), 없으면 카드 글에서 읽은 이름
  const session = useSessionOf(p.host, p.sessionId);
  const hint = !pending || compact ? null : trust ? "10분 안에 답이 없으면 탭을 닫습니다" : isCc(a) ? "터미널에서 먼저 답해도 됩니다" : null;
  const tone = danger ? "red" : pending ? "amber" : "quiet";
  const later = onLater ?? (() => setOpen(false));

  // 접힌 한 줄: 폰은 처음부터, 그 밖은 결정 브리프 「나중에」를 누른 뒤
  if (!open && pending) {
    const line = collapsedLine(a);
    return (
      <button
        type="button"
        className={`apc-summary${danger ? " apc-summary--danger" : ""}`}
        aria-expanded={false}
        onClick={() => setOpen(true)}
      >
        <span className={`apc-icon apc-icon--sm tone-${head.tone}`} aria-hidden="true">
          <Icon name={head.icon} size={15} />
        </span>
        <span className="apc-summary__text">
          <span className="apc-summary__title">
            {line.title}
            {danger && (
              <Badge tone="red" className="apc-badge-sm">
                항상 묻는 행동
              </Badge>
            )}
          </span>
          <span className={`apc-summary__peek${questions ? "" : " apc-summary__peek--mono"}`}>{line.peek}</span>
        </span>
        <span className="apc-summary__open">
          {questions || trust ? "답하기" : "펼치기"}
          <Icon name="chevronDown" size={15} />
        </span>
      </button>
    );
  }

  if (pending && isBrief(a)) {
    const ctx = contextOf(a);
    const bt = briefTitle(a);
    return (
      <article
        className={`apc apc--${tone} apc--brief${compact ? " apc--compact" : ""}${focused ? " apc--focus" : ""}`}
        aria-label={a.summary}
        id={bodyId}
        data-approval-id={a.id}
      >
        <header className="apc-head apc-bhead">
          <span className={`apc-icon apc-icon--fill tone-${head.tone}`} aria-hidden="true">
            <Icon name={head.icon} size={compact ? 16 : 18} />
          </span>
          <div className="apc-head__text">
            <h3 className="apc-title">
              <span className="apc-title__text">{bt.title}</span>
              {head.tool && <code className="apc-tool">{head.tool}</code>}
              {danger && <Badge tone="red">항상 묻는 행동</Badge>}
            </h3>
            <p className="apc-who">
              {p.host && p.sessionId ? (
                <a
                  className={`apc-meta__session${session ? "" : " apc-meta__session--text"}`}
                  href={sessionHash({ host: p.host, sessionId: p.sessionId })}
                  title={session ? sessionDisplayName(session) : (sessionName ?? undefined)}
                >
                  {session ? <SessionLabel s={session} /> : (sessionName ?? "세션")}
                </a>
              ) : (
                <span className="apc-meta__session apc-meta__session--text">{sessionName ?? "Claude Code"}</span>
              )}
              <time className="apc-who__when" dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString("ko-KR")}>
                {ago(a.createdAt, now)}
              </time>
            </p>
          </div>
          <span className={`apc-left${danger ? " apc-left--bad" : ""}`} title={new Date(a.expiresAt).toLocaleString("ko-KR")}>
            {busy === "approve" ? "전달하는 중" : remainingShort(a.expiresAt, now)}
          </span>
        </header>
        <div className={`apc-brief${ctx ? "" : " apc-brief--solo"}`}>
          {ctx && <BriefContext ctx={ctx} host={p.host ?? null} sessionId={p.sessionId ?? null} cwd={session?.cwd ?? null} />}
          <div className="apc-pick">
            {questions ? (
              <QuestionForm
                questions={questions}
                busy={busy}
                hint={hint}
                recommend
                onLater={later}
                {...(bt.questionInTitle ? { soloLegend: "고를 길" } : {})}
                draftKey={askDraftKey(a.id)}
                onSubmit={(answers) => void act("approve", answers)}
                onSkip={() => void act("deny")}
              />
            ) : (
              <>
                <div className="apc-body">
                  <p className="apc-q__text apc-q__text--label">할 일</p>
                  {danger && (
                    <p className="apc-reason apc-reason--danger">
                      <Icon name="alert" size={15} />
                      {parsed?.dangerReason ?? "항상 묻는 행동입니다"}
                    </p>
                  )}
                  {parsed?.body ? <pre className="apc-cmd">{parsed.body}</pre> : a.detail ? <div className="apc-detail"><LinkText text={a.detail} /></div> : null}
                </div>
                <div className="apc-foot">
                  {hint && <span className="apc-foot__hint">{hint}</span>}
                  <span className="apc-foot__btns">
                    <Button variant="secondary" onClick={later} disabled={busy !== null} title="답하지 않고 접어 둡니다(카드는 그대로 기다립니다)">
                      나중에
                    </Button>
                    <Button variant="danger-ghost" icon="x" disabled={busy !== null} busy={busy === "deny"} onClick={() => void act("deny")}>
                      거절
                    </Button>
                    <Button
                      variant={armed ? "danger" : "primary"}
                      icon="check"
                      disabled={busy !== null}
                      busy={busy === "approve"}
                      onClick={() => {
                        if (confirmDanger && danger && !armed) setArmed(true);
                        else void act("approve");
                      }}
                    >
                      {armed ? "한 번 더 눌러 허용" : "허용"}
                    </Button>
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
        {error && (
          <p className="apc-error" role="alert">
            {error}
          </p>
        )}
      </article>
    );
  }

  return (
    <article
      className={`apc apc--${tone}${compact ? " apc--compact" : ""}${pending ? "" : " apc--decided"}${focused ? " apc--focus" : ""}`}
      aria-label={a.summary}
      id={bodyId}
      data-approval-id={a.id}
    >
      <header className="apc-head">
        <span className={`apc-icon tone-${head.tone}`} aria-hidden="true">
          <Icon name={head.icon} size={compact ? 16 : 18} />
        </span>
        <div className="apc-head__text">
          <h3 className="apc-title">
            <span className="apc-title__text">{head.title}</span>
            {head.tool && <code className="apc-tool">{head.tool}</code>}
            {danger && !trust && <Badge tone="red">항상 묻는 행동</Badge>}
          </h3>
          {/* 세션 줄은 따로(워크스페이스 구분 E): 메타 줄의 말줄임이 워크스페이스 알약을 통째로 「…」로 바꾸지 않게.
              알약은 줄지 않고 세션 이름이 먼저 줄어든다 */}
          {isCc(a) && p.host && p.sessionId ? (
            <p className="apc-who">
              <a
                className={`apc-meta__session${session ? "" : " apc-meta__session--text"}`}
                href={sessionHash({ host: p.host, sessionId: p.sessionId })}
                title={session ? sessionDisplayName(session) : (sessionName ?? undefined)}
              >
                {session ? <SessionLabel s={session} /> : (sessionName ?? "세션")}
              </a>
            </p>
          ) : null}
          <p className="apc-meta">
            {isCc(a) && host && <span className="apc-meta__keep">{host}</span>}
            <time className="apc-meta__keep" dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString("ko-KR")}>
              {ago(a.createdAt, now)}
            </time>
            <span className={`apc-state apc-state--${state.tone}`}>{busy === "approve" ? (isCc(a) ? "전달하는 중" : "실행하는 중") : state.text}</span>
          </p>
        </div>
        {collapsible && pending && (
          <Button variant="ghost" size="sm" icon="chevronUp" title="접기" onClick={() => setOpen(false)} aria-expanded={true} aria-controls={bodyId} />
        )}
      </header>

      {questions && pending ? (
        <QuestionForm questions={questions} busy={busy} hint={hint} draftKey={askDraftKey(a.id)} onSubmit={(answers) => void act("approve", answers)} onSkip={() => void act("deny")} />
      ) : trust ? (
        <TrustBody a={a} trust={trust} pending={pending} busy={busy} hint={hint} onAct={(k) => void act(k)} />
      ) : (
        <>
          <div className="apc-body">
            {parsed ? (
              <>
                {danger && pending && (
                  <p className="apc-reason apc-reason--danger">
                    <Icon name="alert" size={15} />
                    {parsed.dangerReason ?? "항상 묻는 행동입니다"}
                  </p>
                )}
                {parsed.body && <pre className={`apc-cmd${pending ? "" : " apc-cmd--done"}`}>{parsed.body}</pre>}
              </>
            ) : (
              a.detail && !questions && <div className={`apc-detail${pending ? "" : " apc-detail--done"}`}><LinkText text={a.detail} /></div>
            )}
            {a.execResult && (
              <p className={`apc-result${a.execStatus === "failed" ? " apc-result--bad" : ""}`}>
                {a.execResult.text}
                {a.execResult.link && (
                  <>
                    {" "}
                    <a href={a.execResult.link} target="_blank" rel="noreferrer">
                      열기
                    </a>
                  </>
                )}
              </p>
            )}
            {showThreadLink && a.threadId && (
              // OTTO 는 대화 주소가 없다 — 그 대화를 대화 시트로 연다(U18)
              <button type="button" className="apc-thread" onClick={() => openThreadSheet(a.threadId!)}>
                이 요청이 나온 대화 보기
              </button>
            )}
          </div>
          {pending && (
            <div className="apc-foot">
              {hint && <span className="apc-foot__hint">{hint}</span>}
              <span className="apc-foot__btns">
                <Button variant="danger-ghost" icon="x" disabled={busy !== null} busy={busy === "deny"} onClick={() => void act("deny")}>
                  거절
                </Button>
                <Button
                  variant={armed ? "danger" : "primary"}
                  icon="check"
                  disabled={busy !== null}
                  busy={busy === "approve"}
                  onClick={() => {
                    if (confirmDanger && danger && !armed) setArmed(true);
                    else void act("approve");
                  }}
                >
                  {armed ? "한 번 더 눌러 허용" : isCc(a) ? "허용" : "승인하고 실행"}
                </Button>
              </span>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="apc-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

/** 근거 링크 하나: 주소(http·https)는 새 창, 세션 폴더 안 경로는 그 세션 파일 탭, 못 바꾸면 글만 */
function BriefLink({ l, host, sessionId, cwd }: { l: ApprovalContext["links"][number]; host: string | null; sessionId: string | null; cwd: string | null }) {
  const pathCtx = useContext(SessionPathContext);
  if (l.url)
    return (
      <a className="apc-ctx__link" href={l.url} target="_blank" rel="noreferrer noopener" title={l.url}>
        <Icon name="external" size={14} />
        <span className="apc-ctx__link-text">{l.label}</span>
      </a>
    );
  const h = host ?? pathCtx?.host ?? null;
  const sid = sessionId ?? pathCtx?.sessionId ?? null;
  const root = cwd ?? pathCtx?.cwd ?? null;
  const rel = l.path ? briefPath(l.path, root) : null;
  if (l.path && rel && h && sid)
    return (
      <a className="apc-ctx__link apc-ctx__link--file" href={docsHash(h, sid, rel)} title={`파일 탭에서 열기 — ${rel}`}>
        <Icon name="file" size={14} />
        <span className="apc-ctx__link-text">{l.label}</span>
      </a>
    );
  return (
    <span className="apc-ctx__link apc-ctx__link--plain" title={l.path}>
      <Icon name="file" size={14} />
      <span className="apc-ctx__link-text">{l.label}</span>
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
  const p = path.trim().replace(/^\.\//, "");
  if (!cwd || !p || p.startsWith("/") || p.startsWith("~") || /\s/.test(p) || p.split("/").some((x) => x === "" || x === "." || x === "..")) return null;
  return p;
}

/** 맥락 칸: 왜 묻나(1~2문장) · 알아낸 것(3줄까지) · 근거(링크) */
function BriefContext({ ctx, host, sessionId, cwd }: { ctx: ApprovalContext; host: string | null; sessionId: string | null; cwd: string | null }) {
  return (
    <div className="apc-ctx" aria-label="맥락">
      {ctx.why && (
        <div className="apc-ctx__part">
          <p className="apc-ctx__h">왜 묻나</p>
          <p className="apc-ctx__why">{ctx.why}</p>
        </div>
      )}
      {ctx.found.length > 0 && (
        <div className="apc-ctx__part">
          <p className="apc-ctx__h">알아낸 것</p>
          <ul className="apc-ctx__found">
            {ctx.found.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {ctx.links.length > 0 && (
        <div className="apc-ctx__part">
          <p className="apc-ctx__h">근거</p>
          <div className="apc-ctx__links">
            {ctx.links.map((l, i) => (
              <BriefLink key={i} l={l} host={host} sessionId={sessionId} cwd={cwd} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** 신뢰 질문 카드 본문: 실제 경로, 살펴본 것(본문 없이 있는지·개수만 — hooks·MCP 는 경고색), 「열지 않기」/「신뢰하고 열기」 */
function TrustBody({
  a,
  trust,
  pending,
  busy,
  hint,
  onAct,
}: {
  a: Approval;
  trust: TrustPayload;
  pending: boolean;
  busy: "approve" | "deny" | null;
  hint: string | null;
  onAct: (k: "approve" | "deny") => void;
}) {
  const lines = trust.spots?.length ? trustLines(trust.spots) : [];
  return (
    <>
      <div className="apc-body">
        <code className={`apc-trust__path${pending ? "" : " apc-trust__path--done"}`}>{trust.cwd ?? "-"}</code>
        {(trust.name || trust.hasPrompt) && (
          <p className="apc-trust__then">
            {[trust.name ? `이름 「${trust.name}」` : "", trust.hasPrompt ? "첫 요청" : ""].filter(Boolean).join("과 ")}은 열린 뒤에 보냅니다.
          </p>
        )}
        {pending && <p className="apc-trust__lead">신뢰하면 Claude Code 가 이 폴더의 파일을 읽고 고치고 실행할 수 있고, 아래 설정이 묻지 않고 적용됩니다.</p>}
        {lines.length > 0 && (
          <ul className="apc-trust__list" aria-label="살펴본 것">
            {lines.map((l, i) => (
              <li key={i} className={`apc-trust__item${l.warn ? " apc-trust__item--warn" : ""}`}>
                <Icon name={l.warn ? "alert" : "check"} size={14} />
                <span>{l.text}</span>
              </li>
            ))}
          </ul>
        )}
        {a.execResult && <p className={`apc-result${a.execStatus === "failed" ? " apc-result--bad" : ""}`}>{a.execResult.text}</p>}
      </div>
      {pending && (
        <div className="apc-foot">
          {hint && <span className="apc-foot__hint">{hint}</span>}
          <span className="apc-foot__btns">
            <Button variant="danger-ghost" icon="x" disabled={busy !== null} busy={busy === "deny"} onClick={() => onAct("deny")}>
              열지 않기
            </Button>
            <Button variant="primary" icon="check" disabled={busy !== null} busy={busy === "approve"} onClick={() => onAct("approve")}>
              신뢰하고 열기
            </Button>
          </span>
        </div>
      )}
    </>
  );
}

export function ApprovalsView({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  const [items, setItems] = useState<Approval[] | null>(null);

  useEffect(() => {
    api.approvals().then(setItems).catch(onError);
  }, [refreshKey, onError]);

  if (!items) return <div className="page" />;
  const pending = items.filter((a) => a.status === "pending");
  const decided = items.filter((a) => a.status !== "pending");
  const update = (n: Approval) => setItems((xs) => xs && xs.map((x) => (x.id === n.id ? n : x)));

  return (
    <div className="page">
      <div className="column">
        <section>
          <h2 className="page__h">승인 대기</h2>
          {pending.length === 0 && <p className="page__empty">기다리는 요청이 없습니다.</p>}
          <div className="stack">
            {pending.map((a) => (
              <ApprovalCard key={a.id} approval={a} onChange={update} showThreadLink />
            ))}
          </div>
        </section>
        {decided.length > 0 && (
          <section>
            <h2 className="page__h">최근 결정</h2>
            <div className="stack">
              {decided.map((a) => (
                <ApprovalCard key={a.id} approval={a} onChange={update} showThreadLink />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

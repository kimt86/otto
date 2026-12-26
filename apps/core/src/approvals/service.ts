// 승인 서비스: 쓰기 행동 제안 → 정책 판단 → (승인) → 실행 → 감사 로그·이벤트 (ARCHITECTURE §4.2).
// 실행은 이 서비스만 한다. OTTO 에이전트는 제안만 하고 결과를 기다리지 않는다(D-05).
import type { Approval, ExecOutcome, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import { decide, type ActionKind, type PolicyFile } from "../policy/policy.ts";

/** input: 승인할 때 사용자가 함께 준 것(Claude 질문의 답 등). 없으면 undefined. */
export type Executor = (payload: unknown, input?: unknown) => Promise<ExecOutcome>;

/** 실행 되돌리기(U29). 돌려주는 글은 사람이 읽는 한 줄 */
export type Undoer = (payload: unknown, result: ExecOutcome) => Promise<string | void>;

export interface Registered {
  id: string;
  kind: ActionKind;
  /** 사람이 읽는 이름(설정 화면 목록용) */
  label: string;
  execute?: Executor;
  /** 승인 입력 검사. 문제가 있으면 설명을 돌려준다(승인하지 않고 400). */
  checkInput?: (payload: unknown, input: unknown) => string | null;
  /** 거절했을 때 할 일(Claude Code 권한 요청: 세션에 거절 전달). 실패해도 거절 결정은 그대로다. */
  onDeny?: (a: Approval) => Promise<void>;
  /**
   * 설정 화면 목록·policy.yaml 자동 실행 대상에서 뺀다. 별도 정책(cc-policy.yaml)이 판단하는 행동용.
   * 이런 행동은 propose 가 아니라 proposePending 으로만 올린다.
   */
  hidden?: boolean;
  /** policy.yaml auto_approve 에 적어도 늘 승인 대기(Drive 쓰기 — 사용자의 모든 파일에 닿는다). */
  alwaysAsk?: boolean;
  /**
   * 되돌릴 수 있나(U29 「오토야」 바로 실행 — O-14). true 면 undo 가 있어야 한다. 없으면 되돌릴 수 없는 행동으로 본다
   * — 「오토야」로 불러도 실행 전에 확인 카드(메일 보내기·세션에 명령 보내기 등).
   * 함수면 payload 로 판단한다(일정 만들기는 참석자가 있으면 초대 메일이 나가 false). 판단은 reversibleFor 로.
   */
  reversible?: boolean | ((payload: unknown) => boolean);
  undo?: Undoer;
  /** 바로 실행 뒤 결과 알림 한 줄(해요체). 없으면 말 명령 서비스가 카드 제목으로 만든다 */
  notice?: (payload: unknown, result: ExecOutcome) => string;
}

export interface Proposal {
  source: Approval["source"];
  threadId: string | null;
  action: string;
  summary: string;
  detail: string;
  payload: unknown;
}

/** 이 payload 로 실행하면 되돌릴 수 있나(선언 reversible 이 함수면 payload 로 묻는다 — U29 고침 1). 판단이 던지면 되돌릴 수 없음으로 */
export function reversibleFor(a: Readonly<Registered>, payload: unknown): boolean {
  if (!a.undo || !a.reversible) return false;
  if (typeof a.reversible !== "function") return true;
  try {
    return a.reversible(payload) === true;
  } catch {
    return false;
  }
}

export class ApprovalError extends Error {
  readonly code: "denied_by_policy" | "not_found" | "already_decided" | "expired" | "bad_input";
  constructor(code: ApprovalError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** 실행 오류를 사람이 읽을 문장으로 (외부에서 넘어온 오류 메시지 안의 비밀값 걱정은 없다: Google 오류 본문뿐) */
export type ErrorFormatter = (e: unknown) => string;

export class ApprovalService {
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly policy: PolicyFile;
  private readonly formatError: ErrorFormatter;
  private readonly actions = new Map<string, Registered>();

  constructor(deps: { repo: Repo; bus: EventBus; policy: PolicyFile; formatError?: ErrorFormatter }) {
    this.repo = deps.repo;
    this.bus = deps.bus;
    this.policy = deps.policy;
    this.formatError = deps.formatError ?? ((e) => (e instanceof Error ? e.message : String(e)));
  }

  register(a: Registered): void {
    // 아래 셋은 등록 실수(개발자 글) — 화면에 안 나간다
    if (this.actions.has(a.id)) throw new Error(`행동 중복 등록: ${a.id}`); // i18n-ignore
    if (a.kind === "write" && !a.execute) throw new Error(`쓰기 행동에 실행 함수가 없음: ${a.id}`); // i18n-ignore
    if (a.reversible && !a.undo) throw new Error(`되돌릴 수 있다는 행동에 되돌리기 함수가 없음: ${a.id}`); // i18n-ignore
    this.actions.set(a.id, a);
  }

  /** 등록된 행동 선언(U29 말 명령 서비스가 reversible·execute·undo 를 본다). 없으면 undefined */
  action(id: string): Readonly<Registered> | undefined {
    return this.actions.get(id);
  }

  /** 설정 화면용: 등록된 행동과 지금 정책에서의 처리 방식 */
  listActions(): { id: string; kind: ActionKind; label: string; mode: "read" | "auto" | "ask" }[] {
    const p = this.policy.current();
    return [...this.actions.values()].filter((a) => !a.hidden).map((a) => ({
      id: a.id,
      kind: a.kind,
      label: a.label,
      mode: a.kind === "read" ? "read" : p.autoApprove.has(a.id) && !a.alwaysAsk ? "auto" : "ask",
    }));
  }

  policyStatus(): { error: string | null; unknownAutoApprove: string[]; ignoredAutoApprove: string[]; ttlHours: number } {
    const p = this.policy.current();
    return {
      error: this.policy.error,
      unknownAutoApprove: [...p.autoApprove].filter((id) => {
        const a = this.actions.get(id);
        return a?.kind !== "write" || a.hidden;
      }),
      ignoredAutoApprove: [...p.autoApprove].filter((id) => {
        const a = this.actions.get(id);
        return a?.kind === "write" && !a.hidden && a.alwaysAsk;
      }),
      ttlHours: p.approvalTtlMs / 3600_000,
    };
  }

  /**
   * 쓰기 행동 제안. 화이트리스트면 바로 실행까지 끝내고, 아니면 pending 으로 만들고 바로 돌아온다.
   * 정책이 거부하면 ApprovalError. neverAuto: 화이트리스트여도 늘 pending(사용자가 화면에서 누른 "올리기" — 대화 정리 할 일).
   * 등록 때 alwaysAsk 인 행동도 늘 pending.
   */
  async propose(p: Proposal, o: { neverAuto?: boolean } = {}): Promise<Approval> {
    const reg = this.actions.get(p.action);
    const policy = this.policy.current();
    if (reg?.hidden) throw new ApprovalError("denied_by_policy", `${p.action}: 이 경로로 올릴 수 없는 행동`); // i18n-ignore — 정책 거절은 도구를 부른 모델·개발자 글
    const d = decide(reg && { id: reg.id, kind: reg.kind }, policy);
    if (d.kind === "deny") throw new ApprovalError("denied_by_policy", `${p.action}: ${d.reason}`);
    if (d.kind === "allow") throw new ApprovalError("denied_by_policy", `${p.action}: 읽기 행동은 승인 대상이 아님`); // i18n-ignore — 정책 거절은 도구를 부른 모델·개발자 글
    const auto = d.kind === "auto" && !o.neverAuto && !reg?.alwaysAsk;
    const a = this.repo.createApproval({ ...p, ttlMs: policy.approvalTtlMs, auto });
    this.repo.audit("agent", "approval.proposed", a.action, { approvalId: a.id, summary: a.summary, detail: a.detail, payload: a.payload });
    if (auto) this.repo.audit("policy", "approval.auto_approved", a.action, { approvalId: a.id, summary: a.summary });
    this.bus.publish("approval.created", { approvalId: a.id, threadId: a.threadId, status: a.status });
    if (auto) return this.execute(a.id);
    return a;
  }

  /**
   * 사용자가 화면에서 직접 누른 쓰기 행동(「들은 대화」 카드의 보내기 단추 — research/2026-10-24-대화기록/계획.md 1단계 계약): 누른 것이 승인이다.
   * 승인 카드(pending)를 띄우지 않고 approved(decided_by me)로 기록한 뒤 바로 실행한다. 감사 로그 approval.proposed·approval.approved(둘 다 actor me)
   * → action.executed|failed. 정책 파일 auto_approve 와 상관없다(넓히지 않음) — 늘 묻기(alwaysAsk)·neverAuto 행동도 사용자가 누른 것이라 승인으로 본다.
   * 선언되지 않은 행동·읽기 행동은 거절(ApprovalError). created: 기록을 만든 직후(실행 전) — 부른 쪽이 승인 번호를 먼저 적어 두게.
   * approval.created 는 status approved 로 낸다(푸시·토스트는 pending 만 띄우므로 「승인 요청」 알림이 안 감).
   */
  async pressed(p: Proposal, created?: (a: Approval) => void): Promise<Approval> {
    const reg = this.actions.get(p.action);
    if (reg?.hidden) throw new ApprovalError("denied_by_policy", `${p.action}: 이 경로로 올릴 수 없는 행동`); // i18n-ignore — 정책 거절은 도구를 부른 모델·개발자 글
    const d = decide(reg && { id: reg.id, kind: reg.kind }, this.policy.current());
    if (d.kind === "deny") throw new ApprovalError("denied_by_policy", `${p.action}: ${d.reason}`);
    if (d.kind === "allow") throw new ApprovalError("denied_by_policy", `${p.action}: 읽기 행동은 승인 대상이 아님`); // i18n-ignore — 정책 거절은 도구를 부른 모델·개발자 글
    const made = this.repo.createApproval({ ...p, ttlMs: this.policy.current().approvalTtlMs, auto: false });
    this.repo.audit("me", "approval.proposed", made.action, { approvalId: made.id, summary: made.summary, detail: made.detail, payload: made.payload, pressed: true });
    if (!this.repo.decideApproval(made.id, "approved")) throw this.notDecidable(made.id);
    this.repo.audit("me", "approval.approved", made.action, { approvalId: made.id, summary: made.summary, pressed: true });
    const a = this.repo.getApproval(made.id)!;
    this.bus.publish("approval.created", { approvalId: a.id, threadId: a.threadId, status: a.status });
    created?.(a);
    return this.execute(a.id);
  }

  /**
   * 정책 판단 없이 승인 대기로 올린다(판단은 부른 쪽이 이미 함 — Claude Code 권한 요청은 cc-policy.yaml).
   * actor: 감사 로그에 남길 요청 주체.
   */
  proposePending(p: Proposal, ttlMs: number, actor: string): Approval {
    if (!this.actions.has(p.action)) throw new ApprovalError("denied_by_policy", `${p.action}: 선언되지 않은 행동`); // i18n-ignore — 개발자 글
    const a = this.repo.createApproval({ ...p, ttlMs, auto: false });
    this.repo.audit(actor, "approval.proposed", a.action, { approvalId: a.id, summary: a.summary, detail: a.detail, payload: a.payload });
    this.bus.publish("approval.created", { approvalId: a.id, threadId: a.threadId, status: a.status });
    return a;
  }

  /**
   * 사용자가 자동화 화면에서 「묻지 않기」로 둔 일(O-116)을 카드 없이 바로 실행한다. 판단은 부른 쪽이 이미 함(그 자동화의 설정).
   * 처음부터 auto_approved(decided_by policy)로 적고, 감사 로그에는 어느 자동화가 했는지 actor 로 남는다.
   */
  async runAuto(p: Proposal, actor: string): Promise<Approval> {
    if (this.actions.get(p.action)?.kind !== "write") throw new ApprovalError("denied_by_policy", `${p.action}: 선언되지 않은 쓰기 행동`); // i18n-ignore — 개발자 글
    const a = this.repo.createApproval({ ...p, ttlMs: this.policy.current().approvalTtlMs, auto: true });
    this.repo.audit(actor, "approval.proposed", a.action, { approvalId: a.id, summary: a.summary, detail: a.detail, payload: a.payload });
    this.repo.audit("policy", "approval.auto_approved", a.action, { approvalId: a.id, summary: a.summary, by: actor });
    this.bus.publish("approval.created", { approvalId: a.id, threadId: a.threadId, status: a.status });
    return this.execute(a.id);
  }

  /**
   * 요청한 쪽이 사라져 닫음. withdrawn(터미널에서 먼저 결정·relay 끊김) 또는 expired(기다릴 시간이 다 됨).
   * 이미 결정된 것이면 아무것도 하지 않고 false.
   */
  close(id: string, status: "withdrawn" | "expired", by: "terminal" | "core" | "timeout", reason: string): boolean {
    if (!this.repo.closeApproval(id, status, by)) return false;
    const a = this.repo.getApproval(id)!;
    this.repo.audit(by, status === "expired" ? "approval.expired" : "approval.withdrawn", a.action, { approvalId: id, summary: a.summary, reason });
    this.publishUpdate(id);
    return true;
  }

  /**
   * 기다리는 카드의 payload 를 바꾸고 approval.updated 로 알린다(웹이 카드를 다시 읽는다). 결정·실행 내용은 그대로.
   * Claude Code 카드에 맥락을 나중에 붙일 때만 쓴다(2026-11-01 G2). 이미 결정·만료됐으면 false.
   */
  updatePending(id: string, payload: unknown): boolean {
    if (!this.repo.setPendingApprovalPayload(id, payload)) return false;
    this.publishUpdate(id);
    return true;
  }

  /** 사용자의 승인. 이미 결정됐거나 만료됐으면 ApprovalError. 실행까지 기다려 최종 상태를 돌려준다. */
  async approve(id: string, input?: unknown): Promise<Approval> {
    this.sweep();
    const before = this.repo.getApproval(id);
    const check = before && this.actions.get(before.action)?.checkInput;
    if (before?.status === "pending" && check) {
      const problem = check(before.payload, input);
      if (problem) throw new ApprovalError("bad_input", problem);
    }
    if (!this.repo.decideApproval(id, "approved")) throw this.notDecidable(id);
    const a = this.repo.getApproval(id)!;
    this.repo.audit("me", "approval.approved", a.action, { approvalId: id, summary: a.summary });
    this.publishUpdate(id);
    return this.execute(id, input);
  }

  deny(id: string): Approval {
    this.sweep();
    if (!this.repo.decideApproval(id, "denied")) throw this.notDecidable(id);
    const a = this.repo.getApproval(id)!;
    this.repo.audit("me", "approval.denied", a.action, { approvalId: id, summary: a.summary });
    this.publishUpdate(id);
    const onDeny = this.actions.get(a.action)?.onDeny;
    if (onDeny) {
      onDeny(a).catch((e: unknown) =>
        this.repo.audit("core", "action.deny_failed", a.action, { approvalId: id, error: this.formatError(e) }),
      );
    }
    return a;
  }

  /** 만료 처리. 주기적으로, 그리고 결정 직전에 부른다. */
  sweep(): void {
    for (const a of this.repo.expireDue()) {
      this.repo.audit("timeout", "approval.expired", a.action, { approvalId: a.id, summary: a.summary });
      this.publishUpdate(a.id);
    }
  }

  /** core 시작 시: 실행 도중 끊긴 것은 다시 실행하지 않고 실패로 기록. */
  recover(): void {
    for (const a of this.repo.failInterruptedExecutions()) {
      this.repo.audit("core", "action.failed", a.action, { approvalId: a.id, reason: "interrupted_by_restart" });
      this.publishUpdate(a.id);
    }
    this.sweep();
  }

  takeUnnotified(threadId: string): Approval[] {
    return this.repo.takeUnnotified(threadId);
  }

  private async execute(id: string, input?: unknown): Promise<Approval> {
    if (!this.repo.startExecution(id)) return this.repo.getApproval(id)!;
    const a = this.repo.getApproval(id)!;
    this.publishUpdate(id);
    const reg = this.actions.get(a.action);
    try {
      if (!reg?.execute) throw new Error(`실행 함수가 없음: ${a.action}`); // i18n-ignore — 개발자 글
      const out = await reg.execute(a.payload, input);
      this.repo.finishExecution(id, true, out);
      this.repo.audit("core", "action.executed", a.action, { approvalId: id, result: out });
    } catch (e) {
      const text = this.formatError(e);
      this.repo.finishExecution(id, false, { text });
      this.repo.audit("core", "action.failed", a.action, { approvalId: id, error: text });
    }
    this.publishUpdate(id);
    return this.repo.getApproval(id)!;
  }

  private notDecidable(id: string): ApprovalError {
    const a = this.repo.getApproval(id);
    if (!a) return new ApprovalError("not_found", t("coreNotify.approvalNotFound"));
    if (a.status === "expired") return new ApprovalError("expired", t("coreNotify.approvalExpired"));
    return new ApprovalError("already_decided", t("coreNotify.approvalDecided", { status: a.status }));
  }

  private publishUpdate(id: string): void {
    const a = this.repo.getApproval(id);
    if (a) this.bus.publish("approval.updated", { approvalId: a.id, threadId: a.threadId, status: a.status, execStatus: a.execStatus });
  }
}

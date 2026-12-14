// 「프로젝트에 시키기」 화면의 흐름(U42b — docs/frame.md 「프로젝트에 시키기 — 정함」, core 는 U42a projects/dispatch.ts).
// 입력칸 글 「#이름 …」 → 이름을 프로젝트 목록과 길게 맞춰 id 를 찾고 → POST /api/projects/:id/dispatch {dryRun:true} 로 고르기만 →
//   확신이면 5초 셈(취소 가능) 뒤 첫 후보로 보냄, 확신이 없으면 후보(둘)를 단추로 보이고 누른 것으로 보냄.
//   없는 이름이면 비슷한 이름을 단추로(누르면 그 프로젝트로 다시 고르기).
// 타이머·fetch 는 주입(시험은 가짜 시계·가짜 fetch). 얼굴(dispatch-countdown.tsx·shell/desk.tsx)은 상태만 그린다.
import { t } from "../i18n.ts";
import { choiceOf, dispatchTo, type DispatchOption, type DispatchReply, type DispatchResult, type DispatchSent, type SimilarName } from "./projects-api.ts";

/** 확신일 때 보내기 전 셈(초) */
export const DISPATCH_COUNTDOWN_S = 5;

/** '#이름 나머지' — # 뒤에 이름이 있고 빈칸 뒤 글이 있어야 시키기(「#이름」만이면 대화) */
const HASH_RE = /^\s*[#＃]([^\s#＃]+)\s+(\S[\s\S]*)$/;

/** 입력칸 글이 시키기인가(「#이름 」 으로 시작하고 시킬 글이 있음) */
export const isDispatchText = (text: string): boolean => HASH_RE.test(text);

/**
 * '#' 뒤 글을 프로젝트 이름 목록과 길게 맞추기(core dispatch-rules.ts matchHashName 과 같은 규칙 — 「#my app 고쳐줘」).
 * 맞는 이름이 없으면 첫 낱말. 시키기 글이 아니면 null.
 */
export function splitDispatch(text: string, names: string[]): { name: string; body: string } | null {
  const m = HASH_RE.exec(text);
  if (!m) return null;
  const first = { name: m[1]!, body: m[2]!.trim() };
  const after = text.trimStart().slice(1);
  const low = after.toLowerCase();
  let best: string | null = null;
  for (const n of names) {
    const ln = n.toLowerCase();
    if (!ln || !low.startsWith(ln)) continue;
    const next = after.charAt(n.length);
    if (next !== "" && !/\s/.test(next)) continue;
    if (!best || n.length > best.length) best = n;
  }
  if (!best || best.length <= first.name.length) return first;
  const body = after.slice(best.length).trim();
  return body ? { name: after.slice(0, best.length), body } : first;
}

/** 프로젝트 이름(대소문자 무시) → id. 보관 안 한 것 먼저. 없으면 null(core 가 이름·저장소 폴더로 다시 찾고, 없으면 비슷한 이름) */
export function projectIdOf(name: string, projects: { id: string; name: string; archivedAt: string | null }[]): string | null {
  const n = name.toLowerCase();
  const hit = projects.filter((p) => p.name.toLowerCase() === n).sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt))[0];
  return hit?.id ?? null;
}

/** 셈 문장: 「main 세션으로 보냅니다」 · 「새 세션으로 보냅니다」 · 「Aside 로 보냅니다」(docs/design.md §5.4) */
export function sendSentence(o: DispatchOption): string {
  if (o.target === "aside") return t("workshop.dispatchModelToAside");
  // 「otto-ui · main」 → 「main 세션으로」(방·줄이 이미 그 프로젝트)
  if (o.session) return t("workshop.dispatchModelToSession", { name: o.session.name.replace(/^[^·]+ · /, "") });
  const dir = o.newSession.cwd.split("/").filter(Boolean).pop();
  return dir ? t("workshop.dispatchModelToNewDir", { dir }) : t("workshop.dispatchModelToNew");
}

export type DispatchState =
  | { phase: "planning"; name: string; body: string }
  | { phase: "not_found"; name: string; body: string; similar: SimilarName[]; message: string }
  | { phase: "error"; name: string; body: string; message: string }
  /** 확신 — left 초 뒤 options[0] 로 보냄 */
  | { phase: "countdown"; plan: DispatchResult; left: number }
  /** 확신 없음 — 후보를 고른다 */
  | { phase: "choose"; plan: DispatchResult }
  | { phase: "sending"; plan: DispatchResult; option: DispatchOption }
  | { phase: "sent"; plan: DispatchResult; sent: DispatchSent | null }
  | { phase: "cancelled"; plan: DispatchResult };

export interface Timers {
  set: (f: () => void, ms: number) => unknown;
  clear: (h: unknown) => void;
}

export interface FlowDeps {
  dispatch?: (key: string, text: string, o: Parameters<typeof dispatchTo>[2]) => Promise<DispatchReply>;
  timers?: Timers;
  onState: (s: DispatchState) => void;
  onError?: (e: unknown) => void;
}

const realTimers: Timers = { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** 시키기 한 번의 흐름(시트 하나에 하나) */
export class DispatchFlow {
  private state: DispatchState | null = null;
  private timer: unknown = null;
  private closed = false;
  private readonly send: NonNullable<FlowDeps["dispatch"]>;
  private readonly timers: Timers;
  private readonly d: FlowDeps;

  constructor(d: FlowDeps) {
    this.d = d;
    this.send = d.dispatch ?? dispatchTo;
    this.timers = d.timers ?? realTimers;
  }

  get current(): DispatchState | null {
    return this.state;
  }

  private set(s: DispatchState) {
    if (this.closed) return;
    this.state = s;
    this.d.onState(s);
  }

  private stopTimer() {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  /** 고르기만(dryRun). key 는 프로젝트 id(모르면 이름 그대로) */
  async plan(key: string, name: string, body: string): Promise<void> {
    this.stopTimer();
    this.set({ phase: "planning", name, body });
    let r: DispatchReply;
    try {
      r = await this.send(key, body, { dryRun: true });
    } catch (e) {
      this.set({ phase: "error", name, body, message: e instanceof Error ? e.message : String(e) });
      this.d.onError?.(e);
      return;
    }
    if (!r.ok) {
      if (r.status === 404) this.set({ phase: "not_found", name, body, similar: r.similar, message: r.message });
      else this.set({ phase: "error", name, body, message: r.message });
      return;
    }
    const plan = r.result;
    if (plan.confident && plan.options.length) this.countdown(plan, DISPATCH_COUNTDOWN_S);
    else this.set({ phase: "choose", plan });
  }

  private countdown(plan: DispatchResult, left: number) {
    this.set({ phase: "countdown", plan, left });
    if (left <= 0) {
      void this.pick(plan.options[0]!);
      return;
    }
    this.timer = this.timers.set(() => {
      this.timer = null;
      if (this.closed || this.state?.phase !== "countdown") return;
      this.countdown(plan, left - 1);
    }, 1000);
  }

  /** 셈 멈춤(보내지 않음). 멈춘 뒤에는 후보를 눌러 보낼 수 있다 */
  cancel(): void {
    const s = this.state;
    if (s?.phase !== "countdown") return;
    this.stopTimer();
    this.set({ phase: "cancelled", plan: s.plan });
  }

  /** 지금 보내기(셈을 기다리지 않음) */
  now(): void {
    const s = this.state;
    if (s?.phase !== "countdown") return;
    this.stopTimer();
    void this.pick(s.plan.options[0]!);
  }

  /** 후보 하나로 보낸다 */
  async pick(option: DispatchOption): Promise<void> {
    const s = this.state;
    const plan = s && "plan" in s ? s.plan : null;
    if (!plan || s?.phase === "sending" || s?.phase === "sent") return;
    this.stopTimer();
    this.set({ phase: "sending", plan, option });
    try {
      const r = await this.send(plan.project.id, plan.text, { choice: choiceOf(option) });
      if (r.ok) this.set({ phase: "sent", plan: r.result, sent: r.result.sent });
      else this.set({ phase: "error", name: plan.project.name, body: plan.text, message: r.message });
    } catch (e) {
      this.set({ phase: "error", name: plan.project.name, body: plan.text, message: e instanceof Error ? e.message : String(e) });
      this.d.onError?.(e);
    }
  }

  /** 시트를 닫으면: 셈을 멈추고 더 아무것도 하지 않는다(닫으면 보내지 않음) */
  close(): void {
    this.stopTimer();
    this.closed = true;
  }
}

/** 보낸 뒤 열 곳(세션·맡긴 일) */
export function sentHref(sent: DispatchSent | null, hashes: { session: (h: string, s: string) => string; aside: (id: string) => string }): string | null {
  if (!sent) return null;
  if (sent.target === "aside") return hashes.aside(sent.chatId);
  if ("sessionId" in sent && sent.sessionId && "host" in sent) return hashes.session(sent.host, sent.sessionId);
  return null;
}

/** 후보 설명 한 줄 */
export function optionText(o: DispatchOption): string {
  if (o.target === "aside") return t("workshop.dispatchModelOptAside");
  if (o.session) return t("workshop.dispatchModelOptSession", { name: o.session.name });
  return t("workshop.dispatchModelOptNew");
}

// Claude Code 세션 표시 부품: 상태 표(STATE)·이름·세션 줄·사용량 막대. 목록 화면은 cc-view.tsx(Claude Code 탭)·now-view.tsx(한눈에).
// 세션을 누르면 상세 화면(#/workshop/session/<호스트>/<세션>) — session-detail.tsx.
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import { createContext, useContext } from "react";
import type { CcSession, CcState, ShellInfo, UsageLimits } from "./api.ts";
import { level, tokensText, untilText } from "./usage.ts";

/** 보기 전용 세션의 까닭 한 줄 — 모모 웹 터미널에서 띄운 claude 도 herdr 밖이라 보기만 된다(2026-10-26 조사) */
export const VIEW_ONLY_WHY = "herdr 밖에서 띄운 세션(웹 터미널·다른 터미널)이라 보기만 됩니다.";

export const STATE: Record<CcState, { label: string; tone: string; order: number }> = {
  needs_attention: { label: "응답 필요", tone: "attn", order: 0 },
  error: { label: "오류", tone: "bad", order: 1 },
  done: { label: "완료", tone: "done", order: 2 },
  working: { label: "작업 중", tone: "busy", order: 3 },
  waiting_input: { label: "입력 대기", tone: "idle", order: 4 },
  unknown: { label: "알 수 없음", tone: "idle", order: 5 },
  ended: { label: "끝남", tone: "gone", order: 6 },
};

export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
}

/** /Users/name/Projects/otto → ~/Projects/otto */
export const shortPath = (p: string | null) => (p ? p.replace(/^\/(Users|home)\/[^/]+/, "~") : "");

/** 보이는 이름: /rename 이름 → 터미널 제목 → 폴더 → 세션 ID 앞자리. 막 띄운 세션의 기본 제목("Claude Code")은 폴더 이름으로. */
export type NamedSession = Pick<CcSession, "name" | "title" | "cwd" | "sessionId" | "workspace">;
export const sessionTitle = (s: NamedSession) =>
  s.name || (s.title && s.title !== "Claude Code" ? s.title : "") || s.cwd?.split("/").filter(Boolean).pop() || s.sessionId.slice(0, 8);

// ── 워크스페이스 이름(research/2026-10-22-워크스페이스-구분/계획.md) — 이름 규칙은 core 와 같이 @otto/shared/workspace 에 ──

/**
 * 화면에서 세션 가리키기: 워크스페이스 이름(알약, 줄지 않음) + 세션 이름(넘치면 먼저 줄어듦).
 * 글 한 줄 sessionDisplayName("momo · main")과 같은 규칙: 세션 이름이 없거나 워크스페이스 이름과 같으면(대소문자 무시) 알약 하나만,
 * 워크스페이스 이름이 없으면 세션 이름(→ 세션 ID 앞 8자 → "세션")만 알약 없이.
 * wrap: 여러 줄로 흐르는 자리(개요 카드 제목 2줄) — 알약은 줄 안 글처럼 앞에 붙는다.
 * inWorkspace: 워크스페이스 묶음 아래(머리에 워크스페이스 이름이 있는 자리 — 2026-10-27 사이드바·개요) — 알약 없이 세션 이름(→ 세션 ID 앞 8자)만.
 */
export function SessionLabel({ s, className, wrap = false, inWorkspace = false }: { s: NamedSession; className?: string; wrap?: boolean; inWorkspace?: boolean }) {
  const ws = inWorkspace ? "" : workspaceName(s);
  const own = sessionOwnName(s);
  const title = ws ? (own && own.toLowerCase() !== ws.toLowerCase() ? own : "") : own || s.sessionId.slice(0, 8) || "세션";
  return (
    <span className={`sname${wrap ? " sname--wrap" : ""}${className ? ` ${className}` : ""}`}>
      {ws && <span className="sname__ws">{ws}</span>}
      {title && <span className="sname__title">{title}</span>}
    </span>
  );
}

/** 지금 세션 목록(App 이 넣는다) — 승인 카드처럼 세션 목록을 받지 않는 부품이 host·sessionId 로 세션을 찾을 때 */
export const SessionsContext = createContext<CcSession[]>([]);
export function useSessionOf(host: string | null | undefined, sessionId: string | null | undefined): CcSession | null {
  const list = useContext(SessionsContext);
  if (!host || !sessionId) return null;
  return list.find((s) => s.host === host && s.sessionId === sessionId) ?? null;
}

/** 상태 글자. 백그라운드 서브에이전트를 기다리는 중이면 그렇게 적는다. */
export const stateLabel = (s: CcSession) => (s.state === "working" && (s.background ?? 0) > 0 ? `에이전트 ${s.background}개 작업 중` : STATE[s.state].label);

export const sessionKey = (s: { host: string; sessionId: string }) => `${s.host}/${s.sessionId}`;
export const sessionHash = (s: { host: string; sessionId: string }) => `#/workshop/session/${encodeURIComponent(s.host)}/${encodeURIComponent(s.sessionId)}`;

export const TERM_ICON = (
  <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="m6 8 2.5 2L6 12M10.5 12.5h3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export type HostShells = { host: string; connected: boolean; shells: ShellInfo[] };

/** 세션 줄(Claude Code 탭): 상태 점·이름(팀원이면 "팀원 #5")·승인 수 또는 n분 전 / 상태·폴더·호스트·컨텍스트 */
export function SessionRow({ s, now, pending, current, many, tag }: { s: CcSession; now: number; pending: number; current: boolean; many: boolean; tag?: string }) {
  const st = STATE[s.state];
  const folder = s.cwd?.split("/").filter(Boolean).pop() ?? "";
  const sub = [stateLabel(s), folder !== workspaceName(s) ? folder : "", many ? s.host : "", !s.viaHerdr ? "보기 전용" : ""].filter(Boolean).join(", ");
  const ctx = s.ctx && s.state !== "ended" ? s.ctx : null;
  return (
    <a
      className={`ccrow ccrow--${st.tone} ${current ? "ccrow--current" : ""}`}
      href={sessionHash(s)}
      aria-current={current ? "page" : undefined}
      title={[shortPath(s.cwd), !s.viaHerdr ? VIEW_ONLY_WHY : ""].filter(Boolean).join(", ")}
    >
      <span className="ccrow__dot" aria-hidden="true" />
      <span className="ccrow__title">
        <SessionLabel s={s} />
        {tag && <span className="ccrow__tag">{tag}</span>}
      </span>
      {pending > 0 ? (
        <span className="badge" aria-label={`승인 대기 ${pending}건`}>
          {pending}
        </span>
      ) : (
        <time className="ccrow__when">{ago(s.updatedAt, now)}</time>
      )}
      <span className="ccrow__sub">
        {sub}
        {ctx && <span className={`ctx ctx--${level(ctx.percent)}`}>, 컨텍스트 {Math.round(ctx.percent)}%</span>}
      </span>
    </a>
  );
}

/** 컨텍스트 한 줄: "컨텍스트 47% · 466k/1M" */
export function ctxText(c: NonNullable<CcSession["ctx"]>): string {
  const t = c.tokens !== undefined && c.window ? `, ${tokensText(c.tokens)}/${tokensText(c.window)}` : "";
  return `컨텍스트 ${Math.round(c.percent)}%${t}`;
}

/**
 * 사이드바 아래 계정 사용량: 5시간·7일 막대, 쓴 비율, 초기화까지 남은 시간.
 * 값은 Claude Code 상태줄이 다시 그려질 때 들어온다 — 오래된 값이면 언제 기준인지 같이 보인다.
 */
export function UsageMeter({ limits, now }: { limits: UsageLimits | null; now: number }) {
  if (!limits || (!limits.fiveHour && !limits.sevenDay)) return null;
  const rows = [
    ["5시간", limits.fiveHour],
    ["7일", limits.sevenDay],
  ] as const;
  const stale = now - Date.parse(limits.at) > 30 * 60_000;
  return (
    <section className="usage" aria-label="Claude 사용량">
      {rows.map(([label, w]) => {
        if (!w) return null;
        const reset = w.resetsAt ? untilText(w.resetsAt, now) : null;
        const past = !!w.resetsAt && reset === null;
        const pct = Math.round(w.percent);
        return (
          <div key={label} className={`usage__row usage__row--${past ? "reset" : level(w.percent)}`}>
            <span className="usage__label">{label}</span>
            <span className="usage__bar" aria-hidden="true">
              <span style={{ width: `${past ? 0 : Math.min(100, w.percent)}%` }} />
            </span>
            <span className="usage__pct">{past ? "초기화됨" : `${pct}%`}</span>
            <span className="usage__reset">{past ? "" : reset ? `${reset} 뒤 초기화` : ""}</span>
          </div>
        );
      })}
      {stale && <p className="usage__at">{ago(limits.at, now)} 기준</p>}
    </section>
  );
}

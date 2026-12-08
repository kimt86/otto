// opencode 로 이어 하기(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md 「웹」 · 기준.md O1~O8).
// - 머리 단추: available 일 때만 「opencode 로 이어 하기」, 켰으면 「Claude Code 로 돌아가기」(POST …/opencode {on}).
// - 켰을 때 대화 탭: opencode 띠(표지 「opencode · DeepSeek」 · 모델 · 상태 · 누적 $ · 옮긴 칸 수 · 「Claude Code 기록 보기」) + opencode 대화
//   (handoff 는 「Claude Code 대화 N칸을 옮김」 한 줄로 접고 펼침, 내 말풍선 · opencode 답 · 도구 줄).
// - 바뀜은 bus cc.opencode_updated(App 이 그 세션이면 signal 을 올림) → GET 다시. 일하는 중·권한 기다림이면 3초마다도 읽는다(알림을 놓쳐도 O2 5초 안).
// 켜기 전(on:false)에는 단추 말고는 아무것도 그리지 않는다(O8).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api, AuthError, NotFoundError, type OcMessage, type OcState } from "../api.ts";
import { Banner, Button, Empty, Icon, toast } from "../ui/index.ts";
import { Spin } from "./side-panel.tsx";
import { ReplyText } from "./turn.tsx";
import { MeBubble, ReplyRow, ToolChip, toolChipLabel, toolChipNames } from "../chat-parts.tsx";
import { handoffLine, OC_TOOL_STATUS, ocCostText, ocModelShort, ocStatusView, ocTag, ocTail, ocTime } from "./opencode-model.ts";
import "./opencode.css";

/** 일하는 중·권한 기다림일 때 다시 읽는 간격 */
export const OC_POLL_MS = 3000;

export interface OcData {
  /** null: 아직 못 받음·옛 core(404)·이 세션엔 없음 */
  state: OcState | null;
  /** 켠 뒤 상태를 못 읽었을 때 한 줄 */
  problem: string | null;
  reload: () => Promise<void>;
  /** 받은 상태로 바꿔 끼우기(POST 응답) */
  apply: (s: OcState) => void;
}

export function useOpencode(host: string, sessionId: string, signal: number, onError: (e: unknown) => void): OcData {
  const [state, setState] = useState<OcState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // 늦게 온 앞 응답이 새 응답을 덮지 않게
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    try {
      const s = await api.ccOpencode(host, sessionId);
      if (n !== seq.current) return;
      setState(s);
      setProblem(null);
    } catch (e) {
      if (n !== seq.current) return;
      if (e instanceof AuthError) onError(e);
      else if (e instanceof NotFoundError) setState(null);
      else setProblem(`opencode 상태를 읽지 못했습니다 — ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [host, sessionId, onError]);
  const apply = useCallback((s: OcState) => {
    seq.current++;
    setState(s);
    setProblem(null);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload, signal]);
  const waiting = !!state?.on && (state.status === "busy" || state.status === "permission");
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void reload(), OC_POLL_MS);
    return () => clearInterval(t);
  }, [waiting, reload]);
  return { state, problem, reload, apply };
}

/** 켜기·끄기: POST …/opencode {on} → 받은 상태로 바꾸고 토스트. 실패는 토스트(로그인 만료는 onError) */
export async function toggleOpencode(host: string, sessionId: string, on: boolean, apply: (s: OcState) => void, onError: (e: unknown) => void): Promise<void> {
  try {
    const s = await api.setCcOpencode(host, sessionId, on);
    apply(s);
    if (on) toast("opencode 모드를 켰습니다", { tone: "success", body: "첫 명령을 보낼 때 이 세션 대화를 opencode 로 옮기고 명령을 전달합니다.", timeout: 5000 });
    else toast("Claude Code 로 돌아갔습니다", { tone: "info", body: "이제 명령은 원래 Claude Code 세션으로 갑니다.", timeout: 4000 });
  } catch (e) {
    if (e instanceof AuthError) onError(e);
    else toast(on ? "opencode 모드를 켜지 못했습니다" : "Claude Code 로 돌아가지 못했습니다", { tone: "error", body: e instanceof Error ? e.message : String(e) });
  }
}

/** ⋯ 메뉴 「opencode 로 이어 하기」·「Claude Code 로 돌아가기」 줄의 설명 한 줄(2026-11-12 — 예전 머리 단추의 title) */
export function ocToggleHint(state: OcState): string {
  return state.on
    ? "opencode 모드를 끄고 원래 Claude Code 세션으로 명령을 보냅니다(만든 opencode 세션은 남아 다시 켜면 이어 씁니다)"
    : `${ocTag(state.model)} — 첫 명령 때 이 세션 대화를 opencode 로 옮기고 이어 합니다(원래 세션은 건드리지 않음)`;
}

/** opencode 띠: 표지 · 모델 · 상태 · 누적 $ · 옮긴 칸 수 · 기록 보기 전환 · (일하는 중) 멈추기. error 면 까닭 한 줄 */
export function OcBand({
  state,
  problem,
  showCc,
  stopping,
  onShowCc,
  onStop,
}: {
  state: OcState;
  problem?: string | null;
  showCc: boolean;
  stopping: boolean;
  onShowCc: (v: boolean) => void;
  onStop: () => void;
}) {
  const st = ocStatusView(state);
  const why = state.status === "error" ? (state.error ?? "opencode 가 오류를 알렸습니다") : !state.available && state.reason ? state.reason : null;
  return (
    <div className="ccs-ocband" aria-label="opencode 모드">
      <div className="ccs-ocband__row">
        <span className="ccs-ocband__tag" title={state.model}>
          <Icon name="bot" size={14} />
          {ocTag(state.model)}
        </span>
        <code className="ccs-ocband__model" title={state.model}>
          {ocModelShort(state.model)}
        </code>
        <span className={`ccs-ocband__state ccs-ocband__state--${st.tone}`} role="status">
          {state.status === "busy" ? <Spin size={12} /> : <span className={`ccs-ocband__dot ccs-ocband__dot--${st.tone}`} aria-hidden="true" />}
          {st.text}
        </span>
        <span className="ccs-ocband__cost" title="이 opencode 세션의 누적 비용(opencode 가 준 값)">
          누적 {ocCostText(state.cost)}
        </span>
        {state.handoff && (
          <span className="ccs-ocband__handoff" title={`${state.handoff.chars.toLocaleString()}자, ${new Date(state.handoff.at).toLocaleString("ko-KR")}`}>
            옮긴 칸 {state.handoff.turns.toLocaleString()}
          </span>
        )}
        <span className="ccs-ocband__tools">
          {state.status === "busy" && (
            <Button size="sm" variant="secondary" icon="stop" title="멈추기 — opencode 가 하는 일을 멈춥니다" busy={stopping} disabled={stopping} onClick={onStop}>
              멈추기
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={showCc ? "bot" : "chat"} aria-pressed={showCc} onClick={() => onShowCc(!showCc)}>
            {showCc ? "opencode 대화 보기" : "Claude Code 기록 보기"}
          </Button>
        </span>
      </div>
      {why && (
        <Banner tone="red" className="ccs-ocband__why">
          {why}
        </Banner>
      )}
      {problem && <p className="ccs-ocband__problem">{problem}</p>}
      {showCc && <p className="ccs-ocband__note">원래 Claude Code 세션 기록입니다(읽기만). 입력창에 쓰면 opencode 로 갑니다.</p>}
    </div>
  );
}

/** 도구 한 줄(이름 · 명령·경로 한 줄). 결과 원문은 core 가 주지 않는다 */
function OcTool({ t }: { t: NonNullable<OcMessage["tools"]>[number] }) {
  const k = OC_TOOL_STATUS[t.status] ?? "running";
  return (
    <div className={`ccs-toolrow ccs-octool ccs-toolrow--${k}`}>
      <div className="ccs-toolrow__head ccs-octool__head">
        <span className={`ccs-toolrow__icon ccs-toolrow__icon--${k}`} role="img" aria-label={k === "running" ? "도는 중" : k === "ok" ? "성공" : "실패"}>
          {k === "running" ? <Spin size={12} /> : <Icon name={k === "ok" ? "check" : "x"} size={13} />}
        </span>
        <span className="ccs-toolrow__name">{t.name}</span>
        <span className="ccs-toolrow__sum">
          <span className="ccs-toolrow__mono" title={t.line}>
            {t.line}
          </span>
        </span>
      </div>
    </div>
  );
}

/** 도구 줄 묶음 칩(12-04 — Claude Code 대화의 ToolGroup 과 같은 문법): 「도구 N개를 썼습니다」, 누르면 도구마다 한 줄 */
export function OcToolGroup({ tools }: { tools: NonNullable<OcMessage["tools"]> }) {
  const st = tools.map((t) => OC_TOOL_STATUS[t.status] ?? "running");
  const running = st.includes("running");
  const failed = st.filter((k) => k === "failed").length;
  return (
    <ToolChip label={toolChipLabel(tools.length, running, failed, tools[0]?.name)} names={toolChipNames(tools.map((t) => t.name))} running={running} failed={failed > 0}>
      {tools.map((t, i) => (
        <OcTool key={i} t={t} />
      ))}
    </ToolChip>
  );
}

/** opencode 대화 한 칸 */
export function OcMessageView({ m, state, now }: { m: OcMessage; state: OcState; now: number }) {
  if (m.role === "handoff")
    return (
      <details className="ccs-ochandoff">
        <summary className="ccs-ochandoff__head">
          <Icon name="chevronRight" size={14} className="ccs-ochandoff__chev" />
          <span className="ccs-ochandoff__title">{handoffLine(state.handoff)}</span>
          {state.handoff && <span className="ccs-ochandoff__meta">{state.handoff.chars.toLocaleString()}자</span>}
          <span className="ccs-ochandoff__meta">{ocTime(m.at, now)}</span>
        </summary>
        <div className="ccs-ochandoff__body">
          <p className="ccs-ochandoff__label">옮긴 글 앞부분</p>
          <pre className="ccs-toolrow__pre">{m.text}</pre>
        </div>
      </details>
    );
  if (m.role === "user")
    return (
      <MeBubble>
        <div className="ccs-req__text">{m.text}</div>
      </MeBubble>
    );
  const meta = [ocTime(m.at, now), m.done && m.cost !== undefined ? ocCostText(m.cost) : ""].filter(Boolean).join(", ");
  return (
    <ReplyRow
      className="ccs-reply--oc"
      avatar={
        <span className="ccs-avatar ccs-avatar--oc" title="opencode" aria-label="opencode" role="img">
          <Icon name="bot" size={15} />
        </span>
      }
      after={meta && <p className="ccs-ocmeta">{meta}</p>}
    >
      {m.tools && m.tools.length > 0 && <OcToolGroup tools={m.tools} />}
      {m.text && <ReplyText text={m.text} />}
    </ReplyRow>
  );
}

/** opencode 대화(오래된 것부터). 맨 아래를 보고 있으면 새 칸이 붙을 때 따라 내려간다. children: 대화 아래(승인 카드 칸) */
export function OcTranscript({ state, now, stickSignal, children }: { state: OcState; now: number; stickSignal: number; children?: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastTop = useRef(0);
  useEffect(() => {
    stick.current = true;
  }, [stickSignal]);
  const last = state.messages[state.messages.length - 1];
  const tail = ocTail(state);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [state.messages.length, last?.id, last?.text, last?.tools?.length, tail]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) stick.current = true;
    else if (el.scrollTop < lastTop.current - 2) stick.current = false;
    lastTop.current = el.scrollTop;
  };
  return (
    <div className="ccs-log ccs-log--oc" ref={scroller} onScroll={onScroll} role="log" aria-label="opencode 대화">
      <div className="ccs-log__column">
        {state.messages.length === 0 ? (
          <Empty icon="bot" title="opencode 로 이어 할 준비가 됐습니다">
            첫 명령을 보내면 이 세션의 Claude Code 대화(마지막 압축 뒤)를 opencode 로 옮기고 명령을 전달합니다. 원래 Claude Code 세션은 건드리지 않습니다.
          </Empty>
        ) : (
          state.messages.map((m) => (
            <div key={m.id} className="ccs-turn">
              <OcMessageView m={m} state={state} now={now} />
            </div>
          ))
        )}
        {tail === "busy" && (
          <p className="ccs-octail" role="status">
            <Spin size={13} />
            opencode 가 일하는 중
          </p>
        )}
        {tail === "permission" && (
          <p className="ccs-octail ccs-octail--perm" role="status">
            <Icon name="shield" size={14} />
            권한 기다림 — 아래 승인 카드에서 허용하거나 거절하세요
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

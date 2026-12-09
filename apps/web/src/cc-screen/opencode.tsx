// opencode 로 이어 하기 — docs/design.md §5.4 「세션 화면」 문법으로 새로 짰다(J2-3).
// 기능의 뜻은 그대로다(research/2026-11-04-opencode-이어하기 기준 O1~O8):
// - 켜고 끄기: POST …/opencode {on}. ⋯ 시트의 줄과 옆 판 「opencode」 보기(oc-tab.tsx)가 같은 길(toggleOpencode)을 쓴다.
// - 켰을 때 대화 보기: 위에 상자 없는 띠 한 줄(OcBand) + opencode 대화(OcTranscript).
//   대화 조판은 세션 대화(turn.tsx)와 같다 — 내 말은 오른쪽 --paper-sunk 칩(RequestBubble 그대로), 답은 왼쪽 맨 글(ReplyText, 고딕 본문),
//   도구는 caption mono 한 줄(연달으면 「도구 3  read · edit · shell」 묶음), 옮긴 것은 「옮긴 것」 도구 줄처럼 접힌 한 줄.
// - 바뀜은 bus cc.opencode_updated(App 이 signal 을 올림) → GET 다시. 일하는 중·허락 기다림이면 3초마다도 읽는다(O2).
// 켜기 전(on:false)에는 대화 보기에 아무것도 그리지 않는다(O8). 화면 글은 해요체 — core 가 준 까닭 글도 haeyo() 로 맞춘다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api, AuthError, NotFoundError, type OcMessage, type OcState } from "../api.ts";
import { EmptyLine, WordLinks, type WordLinkProps } from "../design/index.ts";
import { toast } from "../ui/index.ts";
import { bubbleTime } from "../chat-parts.tsx";
import { ReplyText, RequestBubble } from "./turn.tsx";
import { handoffLine, OC_TOOL_STATUS, ocCostText, ocModelShort, ocStatusView, ocTag, ocTail } from "./opencode-model.ts";
import "./opencode.css";

/** 일하는 중·허락 기다림일 때 다시 읽는 간격 */
export const OC_POLL_MS = 3000;

/**
 * 「~습니다/~ㅂ니다」 글을 해요체로(core·opencode 가 준 까닭 글을 화면 말투에 맞춘다). 모르는 꼴은 그대로 둔다.
 * 낱말 끝(뒤가 한글이 아님)에서만 바꾼다.
 */
const HAEYO: [RegExp, string][] = [
  [/아닙니다(?![가-힣])/g, "아니에요"],
  [/합니다(?![가-힣])/g, "해요"],
  [/됩니다(?![가-힣])/g, "돼요"],
  [/입니다(?![가-힣])/g, "이에요"],
  [/않습니다(?![가-힣])/g, "않아요"],
  [/좋습니다(?![가-힣])/g, "좋아요"],
  [/습니다(?![가-힣])/g, "어요"],
];
export function haeyo(text: string): string {
  return HAEYO.reduce((t, [re, to]) => t.replace(re, to), text);
}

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
      else setProblem(`opencode 상태를 읽지 못했어요 — ${haeyo(e instanceof Error ? e.message : String(e))}`);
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
    if (on) toast("opencode 로 이어 해요", { tone: "success", body: "첫 명령을 보낼 때 이 세션 대화를 opencode 로 옮기고 명령을 넘겨요.", timeout: 5000 });
    else toast("Claude Code 로 돌아왔어요", { tone: "info", body: "이제 명령은 원래 Claude Code 세션으로 가요.", timeout: 4000 });
  } catch (e) {
    if (e instanceof AuthError) onError(e);
    else toast(on ? "opencode 로 잇지 못했어요" : "Claude Code 로 돌아가지 못했어요", { tone: "error", body: haeyo(e instanceof Error ? e.message : String(e)) });
  }
}

/** ⋯ 시트 「opencode 로 이어 하기」·「Claude Code 로 돌아가기」 줄과 opencode 보기의 설명 한 줄 */
export function ocToggleHint(state: OcState): string {
  return state.on
    ? "원래 Claude Code 세션으로 명령을 보내요. 만든 opencode 세션은 남아 다시 켜면 이어 써요."
    : `${ocTag(state.model)} — 첫 명령 때 이 세션 대화를 opencode 로 옮겨 이어 해요. 원래 세션은 건드리지 않아요.`;
}

/** 상태 낱말(띠·보기 공통): 일하는 중이면 숨쉬는 인주 점, 허락 기다림·오류는 인주 글, 끝남은 솔 */
export function OcStateWord({ state }: { state: OcState }) {
  const st = ocStatusView(state);
  const tone = state.status === "busy" ? "run" : state.status === "permission" || state.status === "error" ? "seal" : st.tone === "green" ? "pine" : "quiet";
  return (
    <span className={`ccs-ocstate ccs-ocstate--${tone}`}>
      {tone === "run" && <span className="ccs-ocstate__pulse" aria-hidden="true" />}
      {state.status === "permission" ? "허락 기다림" : st.text}
    </span>
  );
}

/**
 * 대화 보기 위 opencode 띠: 상자 없이 두 줄. 인주 눈썹 글 「opencode · DeepSeek」 + caption 「모델 · 상태 · 누적 $ · 옮긴 칸」,
 * 오른쪽에 낱말 「멈추기 · Claude Code 기록」. 까닭(오류·못 쓰게 됨)은 인주 「확인 필요」 caption 한 줄.
 */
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
  const why = state.status === "error" ? haeyo(state.error ?? "opencode 가 오류를 알렸어요") : !state.available && state.reason ? haeyo(state.reason) : null;
  const words: WordLinkProps[] = [];
  if (state.status === "busy") words.push({ label: stopping ? "멈추는 중" : "멈추기", onClick: onStop, disabled: stopping, ariaLabel: "멈추기 — opencode 가 하는 일을 멈춰요" });
  words.push({ label: showCc ? "opencode 대화" : "Claude Code 기록", onClick: () => onShowCc(!showCc), ariaLabel: showCc ? "opencode 대화로 돌아가기" : "원래 Claude Code 기록 보기" });
  return (
    <div className="ccs-ocband" aria-label="opencode 로 이어 하는 중">
      <div className="ccs-ocband__in">
        <div className="ccs-ocband__row">
          <div className="ccs-ocband__who">
            <p className="t-label ccs-ocband__tag" title={state.model}>
              {ocTag(state.model)}
            </p>
            <p className="t-caption ccs-ocband__facts">
              <code className="ccs-ocband__model" title={state.model}>
                {ocModelShort(state.model)}
              </code>
              <span aria-hidden="true"> · </span>
              <span className="ccs-ocband__fact" role="status">
                <OcStateWord state={state} />
              </span>
              <span aria-hidden="true"> · </span>
              <span className="ccs-ocband__fact" title="이 opencode 세션의 누적 비용(opencode 가 준 값)">누적 {ocCostText(state.cost)}</span>
              {state.handoff && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="ccs-ocband__fact" title={`${state.handoff.chars.toLocaleString()}자`}>옮긴 칸 {state.handoff.turns.toLocaleString()}</span>
                </>
              )}
            </p>
          </div>
          <WordLinks className="ccs-ocband__words" items={words} />
        </div>
        {why && (
          <p className="t-caption ccs-ocband__why" role="alert">
            <span className="t-label t-seal">확인 필요</span> {why}
          </p>
        )}
        {problem && <p className="t-caption ccs-ocband__why">{problem}</p>}
        {showCc && <p className="t-caption ccs-ocband__note">원래 Claude Code 세션 기록이에요(읽기만). 아래 줄에 쓰면 opencode 로 가요.</p>}
      </div>
    </div>
  );
}

type OcTool = NonNullable<OcMessage["tools"]>[number];
const stepKind = (t: OcTool) => OC_TOOL_STATUS[t.status] ?? "running";

/** 줄 끝 상태 낱말(turn.tsx 와 같은 꼴): 도는 중(숨쉬는 점) · 실패(인주). 끝난 줄은 없음 */
function StepState({ running, failed }: { running: boolean; failed: number }) {
  if (running)
    return (
      <span className="ccs-tl__state ccs-tl__state--run">
        <span className="ccs-tl__pulse" aria-hidden="true" />
        도는 중
      </span>
    );
  if (failed) return <span className="ccs-tl__state ccs-tl__state--bad">{failed > 1 ? `실패 ${failed}` : "실패"}</span>;
  return null;
}

/** 도구 한 줄(이름 + 명령·경로). 결과 원문은 core 가 주지 않아 펼치지 않는다 */
function OcToolLine({ t }: { t: OcTool }) {
  const k = stepKind(t);
  return (
    <div className="ccs-tl ccs-octool" data-status={k}>
      <div className="ccs-tl__line">
        <span className="ccs-tl__name">{t.name}</span>
        <span className="ccs-tl__sum">
          <span className="ccs-tl__mono" title={t.line}>
            {t.line}
          </span>
        </span>
        <StepState running={k === "running"} failed={k === "failed" ? 1 : 0} />
      </div>
    </div>
  );
}

/** 묶음 줄의 도구 이름(나온 차례, 겹치면 한 번, 넷부터 「외 n」) */
function toolNames(tools: OcTool[]): string {
  const names = [...new Set(tools.map((t) => t.name))];
  return names.length > 3 ? `${names.slice(0, 3).join(" · ")} 외 ${names.length - 3}` : names.join(" · ");
}

/** 도구 줄들: 하나면 그 줄, 여럿이면 묶음 한 줄 「도구 3  read · edit · shell」(누르면 도구마다 한 줄) — turn.tsx ToolGroup 과 같은 문법 */
export function OcToolGroup({ tools }: { tools: OcTool[] }) {
  if (tools.length === 1) return <OcToolLine t={tools[0]!} />;
  const kinds = tools.map(stepKind);
  const running = kinds.includes("running");
  const failed = kinds.filter((k) => k === "failed").length;
  return (
    <details className="ccs-tl ccs-tl--group" data-status={running ? "running" : failed ? "failed" : "ok"}>
      <summary className="ccs-tl__line" aria-label={`도구 ${tools.length}개 — ${toolNames(tools)}${running ? ", 도는 중" : ""}${failed ? `, 실패 ${failed}` : ""}`}>
        <span className="ccs-tl__name">도구 {tools.length}</span>
        <span className="ccs-tl__sum">{toolNames(tools)}</span>
        <StepState running={running} failed={failed} />
      </summary>
      <div className="ccs-tl__steps">
        {tools.map((t, i) => (
          <OcToolLine key={i} t={t} />
        ))}
      </div>
    </details>
  );
}

/** opencode 대화 한 칸 */
export function OcMessageView({ m, state }: { m: OcMessage; state: OcState; now?: number }) {
  if (m.role === "handoff")
    return (
      <details className="ccs-tl ccs-ochandoff">
        <summary className="ccs-tl__line">
          <span className="ccs-tl__name">옮긴 것</span>
          <span className="ccs-tl__sum">
            <span className="ccs-tl__text">{handoffLine(state.handoff)}</span>
            {state.handoff && <span className="ccs-tl__mono">{state.handoff.chars.toLocaleString()}자</span>}
          </span>
        </summary>
        <div className="ccs-tl__body">
          <p className="ccs-tl__label t-label">옮긴 글 앞부분</p>
          <pre className="ccs-tl__pre">{m.text}</pre>
        </div>
      </details>
    );
  if (m.role === "user") return <RequestBubble request={{ text: m.text, images: [] }} at={m.at} onPhoto={() => {}} />;
  const meta = [bubbleTime(m.at), m.done && m.cost !== undefined ? ocCostText(m.cost) : ""].filter(Boolean).join(" · ");
  return (
    <div className="ccs-cc ccs-cc--oc">
      {m.tools && m.tools.length > 0 && <OcToolGroup tools={m.tools} />}
      {m.text && <ReplyText text={m.text} />}
      {meta && <p className="t-caption ccs-ocmeta">{meta}</p>}
    </div>
  );
}

/** 대화를 차례(내 말 하나 + 그 뒤 답들)로 묶는다. 옮긴 것은 혼자 한 차례 */
function groupTurns(messages: OcMessage[]): OcMessage[][] {
  const out: OcMessage[][] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (!last || m.role !== "assistant" || last[0]!.role === "handoff") out.push([m]);
    else last.push(m);
  }
  return out;
}

/** opencode 대화(오래된 것부터). 맨 아래를 보고 있으면 새 칸이 붙을 때 따라 내려간다. children: 대화 아래 */
export function OcTranscript({ state, now: _now, stickSignal, children }: { state: OcState; now: number; stickSignal: number; children?: ReactNode }) {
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
          <EmptyLine
            sentence="첫 명령을 보내면 opencode 가 이어 받아요."
            sub="이 세션의 Claude Code 대화(마지막 압축 뒤)를 옮겨 넘기고, 원래 세션은 그대로 둬요."
          />
        ) : (
          groupTurns(state.messages).map((g) => (
            <div key={g[0]!.id} className="ccs-turn">
              {g.map((m) => (
                <OcMessageView key={m.id} m={m} state={state} />
              ))}
            </div>
          ))
        )}
        {tail === "busy" && (
          <p className="t-caption ccs-octail" role="status">
            <span className="ccs-ocstate__pulse" aria-hidden="true" />
            opencode 가 일하는 중이에요
          </p>
        )}
        {tail === "permission" && (
          <p className="t-caption ccs-octail ccs-octail--turn" role="status">
            허락을 기다려요 · 아래 지면에서 허락하거나 거절해 주세요
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

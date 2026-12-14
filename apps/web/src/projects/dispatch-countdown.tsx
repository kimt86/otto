// 시키기 5초 셈 — docs/design.md §5.4 「시키기 5초 셈」·§4.2 countdown.
// OTTO 줄(데스크)에서 친 「#이름 …」은 shell/use-line.ts 가 데스크 위에 같은 장면을 그린다.
// 이 파일은 그 밖의 길(openDispatch 이벤트 — 프로젝트 이름을 아는 다른 자리)에서 온 시키기를 같은 꼴로 그린다:
//   확신이면 OTTO 점 둘레 5초 고리 + 「main 세션으로 보냅니다 · 취소 · 지금」, 확신이 없으면 후보 낱말 2~3개, 없는 이름이면 비슷한 이름.
// 시트가 아니라 데스크 자리 위에 뜨는 한 장(--paper-raised, 모서리 24). 흐름은 dispatch-model.ts DispatchFlow.
import { Fragment, useEffect, useRef, useState } from "react";
import { OttoDot, WordLink } from "../design/index.ts";
import { onDispatch } from "../shell/line-events.ts";
import { sessionHash } from "../nav.ts";
import { taskChatHash } from "../tasks-nav.ts";
import { toast } from "../ui/toast.tsx";
import { t as tt, useT } from "../i18n.ts";
import { DISPATCH_COUNTDOWN_S, DispatchFlow, optionText, projectIdOf, sendSentence, sentHref, splitDispatch, type DispatchState } from "./dispatch-model.ts";

export { sendSentence };
import type { DispatchOption } from "./projects-api.ts";
import "./workshop.css";

type Named = { id: string; name: string; archivedAt: string | null };

/** 입력칸 글 → 이름 맞추기 → 고르기 시작. 시키기 글이 아니면 null */
export function startDispatch(text: string, projects: Named[], flow: DispatchFlow): { key: string; name: string; body: string } | null {
  const sp = splitDispatch(
    text,
    projects.map((p) => p.name),
  );
  if (!sp) return null;
  const key = projectIdOf(sp.name, projects) ?? sp.name;
  void flow.plan(key, sp.name, sp.body);
  return { key, ...sp };
}

const optLabel = (o: DispatchOption) => o.label?.trim() || optionText(o);

/** 한 장 안(상태만 그린다 — 시험이 그대로 그림) */
export function DispatchCountdown({
  state,
  onCancel,
  onNow,
  onPick,
  onSimilar,
  onClose,
}: {
  state: DispatchState;
  onCancel: () => void;
  onNow: () => void;
  onPick: (o: DispatchOption) => void;
  onSimilar: (id: string, name: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const project = "plan" in state ? state.plan.project.name : state.name;
  const body = "plan" in state ? state.plan.text : state.body;
  const eyebrow = (
    <p className="t-label ws-dsp__eyebrow">
      #{project}
      <span className="ws-dsp__body"> · {body}</span>
    </p>
  );
  if (state.phase === "planning" || state.phase === "sending")
    return (
      <div className="ws-dsp" data-phase={state.phase} role="status">
        <span className="ws-dsp__dot">
          <OttoDot state="thinking" size={12} label="" />
        </span>
        <div className="ws-dsp__main">
          {eyebrow}
          <p className="t-ui ws-dsp__what">{state.phase === "planning" ? t("workshop.dispatchCountdownPlanning") : t("workshop.dispatchCountdownSending", { label: optLabel(state.option) })}</p>
        </div>
      </div>
    );
  if (state.phase === "countdown") {
    const o = state.plan.options[0]!;
    return (
      <div className="ws-dsp" data-phase="countdown" role="status" aria-live="polite">
        <span className="ws-dsp__dot">
          {/* 고리는 한 번만 그린다(초마다 다시 그리지 않게 key 고정) — 5초 동안 한 바퀴 지워진다 */}
          <OttoDot key="ring" state="countdown" size={12} countdownMs={DISPATCH_COUNTDOWN_S * 1000} label={t("workshop.dispatchCountdownRing", { n: state.left })} />
        </span>
        <div className="ws-dsp__main">
          {eyebrow}
          <p className="t-ui ws-dsp__what">
            {sendSentence(o)}
            <span className="ws-dsp__sec">{t("workshop.dispatchCountdownSec", { n: state.left })}</span>
          </p>
        </div>
        <span className="ws-dsp__acts">
          <WordLink label={t("workshop.dispatchCountdownCancel")} onClick={onCancel} />
          <WordLink label={t("workshop.dispatchCountdownNow")} seal onClick={onNow} />
        </span>
      </div>
    );
  }
  if (state.phase === "choose" || state.phase === "cancelled")
    return (
      <div className="ws-dsp ws-dsp--choose" data-phase={state.phase} role="group" aria-label={t("workshop.dispatchCountdownWhere")}>
        <span className="ws-dsp__dot">
          <OttoDot size={12} label="" />
        </span>
        <div className="ws-dsp__main">
          {eyebrow}
          <p className="t-ui ws-dsp__what">{state.phase === "cancelled" ? t("workshop.dispatchCountdownCancelled") : t("workshop.dispatchCountdownWhere")}</p>
          <p className="ws-dsp__opts">
            {state.plan.options.map((o, i) => (
              <Fragment key={i}>
                {i > 0 && <span aria-hidden="true">·</span>}
                <span className="ws-dsp__opt">
                  <WordLink label={optLabel(o)} seal={i === 0 && state.phase === "choose"} onClick={() => onPick(o)} />
                </span>
              </Fragment>
            ))}
            <span aria-hidden="true">·</span>
            <WordLink label={t("workshop.dispatchCountdownStop")} onClick={onClose} />
          </p>
        </div>
      </div>
    );
  if (state.phase === "not_found")
    return (
      <div className="ws-dsp ws-dsp--choose" data-phase="not_found" role="group" aria-label={t("workshop.dispatchCountdownSimilar")}>
        <span className="ws-dsp__dot">
          <OttoDot size={12} label="" />
        </span>
        <div className="ws-dsp__main">
          <p className="t-label t-seal ws-dsp__eyebrow">{state.message}</p>
          <p className="ws-dsp__opts">
            {state.similar.map((s, i) => (
              <Fragment key={s.id}>
                {i > 0 && <span aria-hidden="true">·</span>}
                <WordLink label={`${s.name}${s.archived ? t("workshop.dispatchCountdownArchived") : ""}`} onClick={() => onSimilar(s.id, s.name)} />
              </Fragment>
            ))}
            {state.similar.length > 0 && <span aria-hidden="true">·</span>}
            <WordLink label={t("workshop.dispatchCountdownStop")} onClick={onClose} />
          </p>
        </div>
      </div>
    );
  if (state.phase === "error")
    return (
      <div className="ws-dsp" data-phase="error" role="alert">
        <div className="ws-dsp__main">
          <p className="t-label t-seal ws-dsp__eyebrow">{t("workshop.dispatchCountdownCheck")}</p>
          <p className="t-ui ws-dsp__what">{state.message}</p>
        </div>
        <span className="ws-dsp__acts">
          <WordLink label={t("workshop.dispatchCountdownClose")} onClick={onClose} />
        </span>
      </div>
    );
  return (
    <div className="ws-dsp" data-phase="sent" role="status">
      <span className="ws-dsp__dot">
        <OttoDot state="done" size={12} label="" />
      </span>
      <div className="ws-dsp__main">
        {eyebrow}
        <p className="t-ui ws-dsp__what">{state.sent?.target === "aside" ? t("workshop.dispatchCountdownAside") : state.sent && "how" in state.sent && state.sent.how === "card" ? t("workshop.dispatchCountdownWaiting") : t("workshop.dispatchCountdownSent")}</p>
      </div>
    </div>
  );
}

const hashes = { session: sessionHash, aside: taskChatHash };

/** 앱에 하나: openDispatch 이벤트를 받아 데스크 자리 위에 셈 한 장을 띄운다 */
export function DispatchHost({ projects, onError }: { projects: Named[]; onError: (e: unknown) => void }) {
  const [state, setState] = useState<DispatchState | null>(null);
  const flow = useRef<DispatchFlow | null>(null);
  const list = useRef(projects);
  list.current = projects;

  const close = () => {
    flow.current?.close();
    flow.current = null;
    setState(null);
  };
  const fresh = () => {
    flow.current?.close();
    const f = new DispatchFlow({
      onState: (s) => {
        setState(s);
        if (s.phase === "sent") {
          const href = sentHref(s.sent, hashes);
          toast(tt("workshop.dispatchCountdownToast", { name: s.plan.project.name }), { tone: "success", timeout: 4000, ...(href ? { onClick: () => (location.hash = href) } : {}) });
          setTimeout(() => {
            if (flow.current === f) close();
          }, 1600);
        }
      },
      onError,
    });
    flow.current = f;
    return f;
  };

  useEffect(
    () =>
      onDispatch((d) => {
        const f = fresh();
        if (d.projectId) void f.plan(d.projectId, d.name ?? d.projectId, d.text);
        else if (!startDispatch(d.text, list.current, f)) close();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => () => flow.current?.close(), []);
  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state]);

  if (!state) return null;
  return (
    <div className="ws-dsp-layer">
      <DispatchCountdown
        state={state}
        onCancel={() => flow.current?.cancel()}
        onNow={() => flow.current?.now()}
        onPick={(o) => void flow.current?.pick(o)}
        onSimilar={(id, name) => {
          const body = "body" in state ? state.body : "";
          void flow.current?.plan(id, name, body);
        }}
        onClose={close}
      />
    </div>
  );
}

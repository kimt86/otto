// 「프로젝트에 시키기」 화면(U42b): 입력칸 「#이름 …」(shell/line-events.ts DISPATCH_EVENT)이나 프로젝트 방 머리 입력칸에서 연다.
// 흐름은 dispatch-model.ts DispatchFlow — 고르기(dryRun) → 확신이면 5초 셈(취소·지금 보내기) / 아니면 후보 단추 / 없는 이름이면 비슷한 이름.
// 시트를 닫으면 셈이 멈추고 보내지 않는다.
import { useEffect, useRef, useState } from "react";
import { onDispatch } from "../shell/line-events.ts";
import { sessionHash } from "../nav.ts";
import { taskChatHash } from "../tasks-nav.ts";
import { Button } from "../ui/button.tsx";
import { Sheet } from "../ui/sheet.tsx";
import { toast } from "../ui/toast.tsx";
import { DISPATCH_COUNTDOWN_S, DispatchFlow, optionText, projectIdOf, sentHref, splitDispatch, type DispatchState } from "./dispatch-model.ts";
import type { DispatchOption } from "./projects-api.ts";
import "./projects.css";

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

/** 시트 안(상태만 그린다 — 시험이 그대로 그림) */
export function DispatchView({
  state,
  onCancel,
  onNow,
  onPick,
  onSimilar,
}: {
  state: DispatchState;
  onCancel: () => void;
  onNow: () => void;
  onPick: (o: DispatchOption) => void;
  onSimilar: (id: string, name: string) => void;
}) {
  if (state.phase === "planning")
    return (
      <div className="dsp" data-phase="planning">
        <p className="dsp__text">{state.body}</p>
        <p className="dsp__muted">「{state.name}」 어디로 보낼지 고르는 중…</p>
      </div>
    );
  if (state.phase === "not_found")
    return (
      <div className="dsp" data-phase="not_found">
        <p className="dsp__muted">{state.message}</p>
        {state.similar.length > 0 && (
          <div className="dsp__opts" role="group" aria-label="비슷한 프로젝트">
            {state.similar.map((s) => (
              <Button key={s.id} variant="secondary" onClick={() => onSimilar(s.id, s.name)}>
                {s.name}
                {s.archived ? " (보관)" : ""}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  if (state.phase === "error")
    return (
      <div className="dsp" data-phase="error">
        <p className="dsp__err">{state.message}</p>
      </div>
    );
  const plan = state.plan;
  const head = (
    <>
      <p className="dsp__text">{plan.text}</p>
      <p className="dsp__muted">{plan.reason}</p>
    </>
  );
  if (state.phase === "countdown")
    return (
      <div className="dsp" data-phase="countdown">
        {head}
        <p className="dsp__count" aria-live="polite">
          <span className="dsp__sec">{state.left}초</span> 뒤 {optLabel(plan.options[0]!)}
        </p>
        <div className="dsp__opts">
          <Button variant="secondary" onClick={onCancel}>
            취소
          </Button>
          <Button variant="primary" onClick={onNow}>
            지금 보내기
          </Button>
        </div>
      </div>
    );
  if (state.phase === "choose" || state.phase === "cancelled")
    return (
      <div className="dsp" data-phase={state.phase}>
        {head}
        {state.phase === "cancelled" && <p className="dsp__muted">보내지 않았어요. 고르면 보냅니다.</p>}
        <div className="dsp__opts" role="group" aria-label="보낼 곳 후보">
          {plan.options.map((o, i) => (
            <Button key={i} variant={i === 0 && state.phase === "choose" ? "primary" : "secondary"} className="dsp__opt" onClick={() => onPick(o)}>
              {optLabel(o)}
            </Button>
          ))}
        </div>
      </div>
    );
  if (state.phase === "sending")
    return (
      <div className="dsp" data-phase="sending">
        {head}
        <p className="dsp__muted">{optLabel(state.option)} 중…</p>
      </div>
    );
  return (
    <div className="dsp" data-phase="sent">
      <p className="dsp__text">{plan.text}</p>
      <p className="dsp__muted">
        {state.sent?.target === "aside" ? "Aside 에 맡겼어요." : state.sent && "how" in state.sent && state.sent.how === "card" ? "승인 카드를 만들었어요." : "세션에 보냈어요."}
      </p>
    </div>
  );
}

const hashes = { session: sessionHash, aside: taskChatHash };

/** 앱에 하나: 시키기 이벤트를 받아 시트를 연다 */
export function DispatchHost({ projects, onError }: { projects: Named[]; onError: (e: unknown) => void }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<DispatchState | null>(null);
  const flow = useRef<DispatchFlow | null>(null);
  const list = useRef(projects);
  list.current = projects;

  const fresh = () => {
    flow.current?.close();
    const f = new DispatchFlow({
      onState: (s) => {
        setState(s);
        if (s.phase === "sent") {
          const href = sentHref(s.sent, hashes);
          toast(`「${s.plan.project.name}」에 시켰어요`, { tone: "success", timeout: 4000, ...(href ? { onClick: () => (location.hash = href) } : {}) });
          setOpen(false);
          f.close();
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
        if (d.projectId) {
          void f.plan(d.projectId, d.name ?? d.projectId, d.text);
          setOpen(true);
        } else if (startDispatch(d.text, list.current, f)) setOpen(true);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => () => flow.current?.close(), []);

  const close = () => {
    flow.current?.close();
    flow.current = null;
    setOpen(false);
    setState(null);
  };
  const title = state && "plan" in state ? `#${state.plan.project.name}` : state && "name" in state ? `#${state.name}` : "프로젝트에 시키기";
  return (
    <Sheet open={open} onClose={close} title={title} subtitle={`프로젝트에 시키기${state?.phase === "countdown" ? ` · ${DISPATCH_COUNTDOWN_S}초 뒤 보냄` : ""}`}>
      {state && (
        <DispatchView
          state={state}
          onCancel={() => flow.current?.cancel()}
          onNow={() => flow.current?.now()}
          onPick={(o) => void flow.current?.pick(o)}
          onSimilar={(id, name) => {
            const body = state && "body" in state ? state.body : "";
            void flow.current?.plan(id, name, body);
          }}
        />
      )}
    </Sheet>
  );
}

// OTTO 줄의 상태 한 벌 — 데스크(폰)·OTTO 여백 단(넓은 화면)·대화 시트 발이 같은 줄을 나눠 쓴다.
// 글·보내기(route-line.ts routeLine — 늘 OTTO 와의 대화, O-84)·영수증·되돌리기·시키기 셈(DispatchFlow)을 든다. 모양은 desk.tsx.
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthError } from "../api.ts";
import { DispatchFlow, sentHref, type DispatchState } from "../projects/dispatch-model.ts";
import type { DispatchOption } from "../projects/projects-api.ts";
import { sessionHash, type Route } from "../nav.ts";
import { t } from "../i18n.ts";
import { taskChatHash } from "../tasks-nav.ts";
import { joinLine, onDeskReceipt, onLineAdd, onLineFill, onLineSend, raiseLine } from "./line-events.ts";
import { routeLine } from "./route-line.ts";

export type Receipt = {
  /** 다시 그리기 열쇠(같은 글이 두 번 와도 6초를 다시 센다) */
  key: number;
  what: string;
  where?: string;
  /** 되돌리기(있으면 단추가 뜬다) */
  undo?: () => void;
  open?: string;
  fail?: boolean;
  /** 실패한 글(「다시」) */
  retry?: string;
  /** 오래 남기 */
  ttl?: number;
};

type Named = { id: string; name: string; archivedAt: string | null };

export interface LineController {
  text: string;
  setText: (t: string) => void;
  focused: boolean;
  setFocused: (f: boolean) => void;
  receipt: Receipt | null;
  clearReceipt: () => void;
  /** 실패 한 줄(마이크 없음 등) */
  fail: (message: string) => void;
  undo: () => void;
  dispatch: DispatchState | null;
  cancelDispatch: () => void;
  pickOption: (o: DispatchOption) => void;
  pickSimilar: (id: string, name: string) => void;
  closeDispatch: () => void;
  send: (override?: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function useLine({ route, projects, onError }: { route: Route; projects: Named[]; onError: (e: unknown) => void }): LineController {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [dispatch, setDispatch] = useState<DispatchState | null>(null);
  const flow = useRef<DispatchFlow | null>(null);
  const keyRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const routeRef = useRef(route);
  routeRef.current = route;

  const show = useCallback((r: Omit<Receipt, "key">) => setReceipt({ ...r, key: ++keyRef.current }), []);

  // 예시 줄·빈 자리 줄 → 줄에 채우고 초점
  useEffect(
    () =>
      onLineFill((t) => {
        setText(t);
        requestAnimationFrame(() => {
          const el = inputRef.current;
          if (!el) return void raiseLine();
          el.focus();
          el.setSelectionRange(t.length, t.length);
        });
      }),
    [],
  );

  // 대화 안 문서의 「말하기」(O-77): 쓰던 글 뒤에 붙이고 초점만 — 보내기는 사용자가
  useEffect(
    () =>
      onLineAdd((add) => {
        setText((cur) => joinLine(cur, add));
        requestAnimationFrame(() => {
          const el = inputRef.current;
          if (!el) return void raiseLine();
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        });
      }),
    [],
  );

  // 화면 안 일의 영수증(기록장 줄 지우기 등) — 데스크 위 한 자리에
  useEffect(
    () =>
      onDeskReceipt((d) =>
        show({ what: d.what, ...(d.where ? { where: d.where } : {}), ...(d.fail ? { fail: true } : {}), ...(d.ttl ? { ttl: d.ttl } : {}), ...(d.onUndo ? { undo: d.onUndo } : {}) }),
      ),
    [show],
  );

  const closeDispatch = useCallback(() => {
    flow.current?.close();
    flow.current = null;
    setDispatch(null);
  }, []);

  const startDispatch = useCallback(
    (key: string, name: string, body: string) => {
      flow.current?.close();
      const f = new DispatchFlow({
        onState: (s) => {
          setDispatch(s);
          if (s.phase === "sent") {
            const href = sentHref(s.sent, { session: sessionHash, aside: taskChatHash });
            show({ what: t("shell.sentTo", { name: s.plan.project.name }), ...(href ? { open: href } : {}) });
            flow.current = null;
            setDispatch(null);
          } else if (s.phase === "error") {
            show({ what: s.message, fail: true, retry: `#${s.name} ${s.body}` });
            flow.current = null;
            setDispatch(null);
          }
        },
        onError: (e) => e instanceof AuthError && onError(e),
      });
      flow.current = f;
      void f.plan(key, name, body);
    },
    [onError, show],
  );

  /** 글 하나를 보낸다(줄의 글은 그대로) */
  const pass = useCallback(
    (raw: string) => {
      setReceipt(null);
      const o = routeLine(raw, { route: routeRef.current, projects });
      if (o?.kind === "dispatch") startDispatch(o.key, o.name, o.body);
    },
    [projects, startDispatch],
  );
  const send = useCallback(
    (override?: string) => {
      const raw = (override ?? text).trim();
      if (!raw) return;
      setText("");
      pass(raw);
    },
    [text, pass],
  );

  // 음성 조작 「오토야 …」(O-37 V4): 줄에 친 것처럼 보낸다. 줄에 쓰던 글은 지우지 않는다
  const passRef = useRef(pass);
  passRef.current = pass;
  useEffect(() => onLineSend((t) => passRef.current(t)), []);

  const undo = useCallback(() => {
    setReceipt(null);
    receipt?.undo?.();
  }, [receipt]);

  return {
    text,
    setText,
    focused,
    setFocused,
    receipt,
    clearReceipt: () => setReceipt(null),
    fail: (m) => show({ what: m, fail: true }),
    undo,
    dispatch,
    cancelDispatch: () => {
      flow.current?.cancel();
    },
    pickOption: (o) => void flow.current?.pick(o),
    pickSimilar: (id, name) => {
      const s = flow.current?.current;
      const body = s && "body" in s ? s.body : s && "plan" in s ? s.plan.text : "";
      void flow.current?.plan(id, name, body);
    },
    closeDispatch,
    send,
    inputRef,
  };
}

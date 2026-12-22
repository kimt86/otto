// OTTO 줄의 상태 한 벌 — 데스크(폰)·OTTO 여백 단(넓은 화면)·대화 시트 발이 같은 줄을 나눠 쓴다.
// 글·뜻 칩·보내기(route-line.ts routeLine)·영수증·되돌리기·시키기 셈(DispatchFlow)을 든다. 모양은 desk.tsx.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthError } from "../api.ts";
import { DispatchFlow, sentHref, type DispatchState } from "../projects/dispatch-model.ts";
import type { DispatchOption } from "../projects/projects-api.ts";
import { sessionHash, type Route } from "../nav.ts";
import { t } from "../i18n.ts";
import { taskChatHash } from "../tasks-nav.ts";
import { joinLine, onDeskReceipt, onLineAdd, onLineFill, onLineSend, openChatSheet, askContext } from "./line-events.ts";
import { lineApi, placeIntent, readIntent, routeLine, undoReceipt, type Intent, type LineOutcome, type Undo } from "./route-line.ts";

export type Receipt = {
  /** 다시 그리기 열쇠(같은 글이 두 번 와도 6초를 다시 센다) */
  key: number;
  what: string;
  where?: string;
  undo?: Undo;
  open?: string;
  fail?: boolean;
  /** 읽기 답·물음(문장으로 — OTTO 점 + 명조) */
  say?: boolean;
  /** 실패한 글(「다시」) */
  retry?: string;
  /** 오래 남기(읽기 답) */
  ttl?: number;
};

type Named = { id: string; name: string; archivedAt: string | null };

/** 지금 화면이 프로젝트 방이면 그 프로젝트 */
export function roomOf(route: Route, projects: Named[]): Named | null {
  if (route.view !== "tab" || route.tab !== "workshop" || route.path[0] !== "projects" || route.path.length < 2) return null;
  return projects.find((p) => p.id === route.path[1]) ?? null;
}

/** 프로젝트 방에서 「시키기」로 보낼 때 앞에 #이름 을 붙인다(이미 #… 이면 그대로) */
export function withRoomToken(text: string, room: Named | null, intent: Intent): string {
  if (!room || intent !== "order" || /^\s*[#＃]/.test(text)) return text;
  return `#${room.name} ${text.trim()}`;
}

export interface LineController {
  text: string;
  setText: (t: string) => void;
  intent: Intent;
  /** 칩을 눌러 바꿨나 */
  picked: boolean;
  pickIntent: (i: Intent) => void;
  focused: boolean;
  setFocused: (f: boolean) => void;
  busy: boolean;
  receipt: Receipt | null;
  clearReceipt: () => void;
  /** 실패 한 줄(마이크 없음 등) */
  fail: (message: string) => void;
  undo: () => void;
  dispatch: DispatchState | null;
  cancelDispatch: () => void;
  dispatchNow: () => void;
  pickOption: (o: DispatchOption) => void;
  pickSimilar: (id: string, name: string) => void;
  closeDispatch: () => void;
  send: (override?: string) => Promise<void>;
  /** + 사진·파일: 사진 올려 넣기(영수증 「사진에 넣었어요 — 되돌리기」) */
  attach: (file: File) => Promise<void>;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  room: Named | null;
  /** 줄 맨 앞에 꽂힌 #이름 토큰(방에서). 지웠으면 null */
  token: Named | null;
  dropToken: () => void;
}

/**
 * 줄 앞에 꽂을 #이름(순수). 폰의 방은 처음부터 「시키기」(O-46).
 * 그보다 넓으면 방에서도 OTTO 에게 하는 말이 기본이고(늘 한 OTTO 와 말한다, 무엇을 보는지는 맥락이 알린다 — O-77), 「시키기」 칩을 눌렀을 때만 꽂는다.
 */
export const lineToken = <T,>(room: T | null, o: { off: boolean; toOtto: boolean; picked: Intent | null }): T | null => (room && (o.toOtto ? o.picked === "order" : !o.off) ? room : null);

export function useLine({ route, projects, onError, toOtto = false }: { route: Route; projects: Named[]; onError: (e: unknown) => void; toOtto?: boolean }): LineController {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Intent | null>(null);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [dispatch, setDispatch] = useState<DispatchState | null>(null);
  const flow = useRef<DispatchFlow | null>(null);
  const keyRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const room = useMemo(() => roomOf(route, projects), [route, projects]);
  // 방에 들어오면 줄 맨 앞에 #이름 토큰이 꽂힌다. 백스페이스(또는 토큰을 누름)로 지우면 평소 OTTO(뜻 칩 「묻기」)
  const [tokenOff, setTokenOff] = useState(false);
  useEffect(() => setTokenOff(false), [room?.id]);
  const token = lineToken(room, { off: tokenOff, toOtto, picked });
  const place = placeIntent(route);
  const base: Intent = token ? "order" : place === "order" ? "ask" : place;
  const intent = picked ?? readIntent(text, base);
  const routeRef = useRef(route);
  routeRef.current = route;

  // 자리를 옮기면 고른 칩을 푼다
  const placeKey = route.view === "tab" ? `${route.tab}/${route.path[0] ?? ""}/${route.path[1] ?? ""}` : route.view;
  useEffect(() => setPicked(null), [placeKey]);
  // 글이 비면 고른 칩도 푼다
  useEffect(() => {
    if (!text) setPicked(null);
  }, [text]);

  const show = useCallback((r: Omit<Receipt, "key">) => setReceipt({ ...r, key: ++keyRef.current }), []);

  // 예시 줄·빈 자리 줄 → 줄에 채우고 초점
  useEffect(
    () =>
      onLineFill((t) => {
        setText(t);
        requestAnimationFrame(() => {
          const el = inputRef.current;
          if (!el) return;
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
          el?.focus();
          el?.setSelectionRange(el.value.length, el.value.length);
        });
      }),
    [],
  );

  // 화면 안 일의 영수증(기록장 줄 지우기 등) — 데스크 위 한 자리에
  useEffect(
    () =>
      onDeskReceipt((d) =>
        show({ what: d.what, ...(d.where ? { where: d.where } : {}), ...(d.fail ? { fail: true } : {}), ...(d.ttl ? { ttl: d.ttl } : {}), ...(d.onUndo ? { undo: { kind: "local", run: d.onUndo } as Undo } : {}) }),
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

  const apply = useCallback(
    (o: LineOutcome | null, sent: string) => {
      if (!o) return;
      if (o.kind === "dispatch") startDispatch(o.key, o.name, o.body);
      else if (o.kind === "receipt") show({ what: o.what, ...(o.where ? { where: o.where } : {}), ...(o.undo ? { undo: o.undo } : {}), ...(o.open ? { open: o.open } : {}) });
      else if (o.kind === "answer") show({ what: o.text, say: true, ttl: 12_000 });
      else if (o.kind === "asked") show({ what: o.text, say: true, ttl: 12_000, open: "chat" });
      else if (o.kind === "fail") show({ what: o.text, fail: true, retry: sent });
      // chat: 대화 쪽이 연다
    },
    [show, startDispatch],
  );

  const send = useCallback(
    async (override?: string) => {
      const raw = (override ?? text).trim();
      if (!raw || busy) return;
      const t = withRoomToken(raw, token, intent);
      setBusy(true);
      setText("");
      setReceipt(null);
      try {
        apply(await routeLine(t, { intent, route: routeRef.current, projects }), raw);
      } catch (e) {
        if (e instanceof AuthError) onError(e);
        show({ what: e instanceof Error ? e.message : String(e), fail: true, retry: raw });
      } finally {
        setBusy(false);
      }
    },
    [text, busy, token, intent, projects, apply, onError, show],
  );

  // 음성 조작 「오토야 …」(O-37 V4): 줄에 친 것처럼 보낸다
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => onLineSend((t) => void sendRef.current(t)), []);

  const attach = useCallback(
    async (file: File) => {
      if (busy) return;
      if (!file.type.startsWith("image/")) {
        show({ what: t("shell.photoOnly"), fail: true });
        return;
      }
      setBusy(true);
      setReceipt(null);
      try {
        const id = await lineApi.attachPhoto(file);
        show({ what: t("shell.photoSaved"), undo: { kind: "photo", id }, open: "#/records/all/day" });
      } catch (e) {
        if (e instanceof AuthError) onError(e);
        show({ what: e instanceof Error ? e.message : String(e), fail: true });
      } finally {
        setBusy(false);
      }
    },
    [busy, onError, show],
  );

  const undo = useCallback(() => {
    const r = receipt;
    if (!r?.undo) return;
    const u = r.undo;
    setReceipt(null);
    if (u.kind === "local") return u.run();
    undoReceipt(u, lineApi)
      .then((notice) => show({ what: notice }))
      .catch((e: unknown) => {
        if (e instanceof AuthError) onError(e);
        show({ what: e instanceof Error ? e.message : String(e), fail: true });
      });
  }, [receipt, onError, show]);

  return {
    text,
    setText,
    intent,
    picked: picked !== null,
    pickIntent: (i) => setPicked(i),
    focused,
    setFocused,
    busy,
    receipt,
    clearReceipt: () => setReceipt(null),
    fail: (m) => show({ what: m, fail: true }),
    undo,
    dispatch,
    cancelDispatch: () => {
      flow.current?.cancel();
    },
    dispatchNow: () => flow.current?.now(),
    pickOption: (o) => void flow.current?.pick(o),
    pickSimilar: (id, name) => {
      const s = flow.current?.current;
      const body = s && "body" in s ? s.body : s && "plan" in s ? s.plan.text : "";
      void flow.current?.plan(id, name, body);
    },
    closeDispatch,
    send,
    attach,
    inputRef,
    room,
    token,
    dropToken: () => {
      setTokenOff(true);
      setPicked(null);
    },
  };
}

/** 영수증 「대화」 열기(물음·확인이 필요한 쓰기) */
export const openChatFromReceipt = (route: Route) => openChatSheet({ context: askContext(route) });

// 모든 탭 아래 입력칸 + 대화 시트 열림 이벤트(docs/frame.md 4차 「OTTO 대화 — 모든 탭 아래 입력칸. 보내면 아래에서 대화 시트가 올라오고,
// 지금 보는 탭·화면이 대화의 맥락이 된다」, docs/migration.md U17).
// 입력칸은 보내기만 한다: 글과 맥락 {tab, screen} 을 window 이벤트 CHAT_SHEET_EVENT 로 내보내고, 시트는 그 이벤트를 받아 열린다.
// 시트(대화·스트리밍·승인 카드)는 chat-sheet.tsx ChatSheetHost(U18)가 이 이벤트를 받아 연다.
// 지난 대화(⌘K)도 같은 이벤트로 연다(threadId).
// 「#이름 …」 으로 시작하는 글(U42b)은 대화 시트 대신 시키기 화면 이벤트 DISPATCH_EVENT 로 보낸다 — projects/dispatch-sheet.tsx DispatchHost 가 받아
// POST /api/projects/:id/dispatch 로 고르고 보낸다. 「#이름」만 있고 시킬 글이 없으면 대화로.
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { DictateButton } from "./dictate-button.tsx";
import { isDispatchText } from "./projects/dispatch-model.ts";
import { chatThreadOfHash, parseHash, screenOf, tabOf, type Route, type Tab } from "./nav.ts";
import { Icon } from "./ui/icon.tsx";

/** 대화 시트 열림 이벤트 이름(CustomEvent<ChatSheetOpen>) */
export const CHAT_SHEET_EVENT = "otto:chat-sheet";

/** 시키기 화면 열림 이벤트 이름(CustomEvent<DispatchOpen>) — U42b */
export const DISPATCH_EVENT = "otto:dispatch";

/** 대화 맥락: 지금 보는 탭과 화면 id(nav.ts screenOf) — core 비서는 <view> 로 받는다(NOTES U04) */
export type AskContext = { tab: Tab; screen: string };

/** 시트를 여는 까닭: 입력칸에서 보낸 글(text) 또는 ⌘K 에서 고른 지난 대화(threadId) */
export type ChatSheetOpen = { text?: string; threadId?: string; context: AskContext };

/**
 * 시키기 화면을 여는 까닭: 입력칸 글 그대로(「#이름 …」). 프로젝트 방 머리 입력칸은 projectId·name 을 주고 text 는 시킬 글만.
 */
export type DispatchOpen = { dispatch: true; text: string; context: AskContext; projectId?: string; name?: string };

/** 지금 화면 → 대화 맥락 */
export const askContext = (r: Route): AskContext => ({ tab: tabOf(r), screen: screenOf(r) });

/** 입력칸이 붙는 화면인가: 탭 화면 모두(깊이 1 포함). 세션 화면은 제 입력창(코드 세션에 보냄)이 있어서, 설정은 탭이 아니라서 빠진다 */
export const hasAskBar = (r: Route): boolean => r.view === "tab";

const defaultTarget = (): EventTarget | null => (typeof window === "undefined" ? null : window);

/** 시트 열림 이벤트를 낸다(받는 쪽이 없어도 그대로). 낸 내용을 돌려준다 */
export function openChatSheet(detail: ChatSheetOpen, target: EventTarget | null = defaultTarget()): ChatSheetOpen {
  target?.dispatchEvent(new CustomEvent<ChatSheetOpen>(CHAT_SHEET_EVENT, { detail }));
  return detail;
}

/** 알림 주소(#/today?thread=<id>)면 그 대화로 대화 시트를 연다. 연 대화 id(아니면 null) */
export function openChatThreadFromHash(hash: string, context: AskContext, target: EventTarget | null = defaultTarget()): string | null {
  const threadId = chatThreadOfHash(hash);
  if (!threadId) return null;
  openChatSheet({ threadId, context }, target);
  return threadId;
}

/** 시키기 화면 열림 이벤트를 낸다 */
export function openDispatch(detail: DispatchOpen, target: EventTarget | null = defaultTarget()): DispatchOpen {
  target?.dispatchEvent(new CustomEvent<DispatchOpen>(DISPATCH_EVENT, { detail }));
  return detail;
}

/** 시키기 화면 열림 이벤트를 듣는다(끄는 함수를 돌려준다) */
export function onDispatch(fn: (d: DispatchOpen) => void, target: EventTarget | null = defaultTarget()): () => void {
  const h = (e: Event) => fn((e as CustomEvent<DispatchOpen>).detail);
  target?.addEventListener(DISPATCH_EVENT, h);
  return () => target?.removeEventListener(DISPATCH_EVENT, h);
}

/**
 * 입력칸에서 보내기: 빈 글이면 아무것도 안 하고 null. 「#이름 …」 이면 시키기 화면(DISPATCH_EVENT), 아니면 글(앞뒤 빈칸 뺌)과
 * 지금 맥락으로 대화 시트를 연다.
 */
export function sendAsk(text: string, route: Route, target: EventTarget | null = defaultTarget()): ChatSheetOpen | DispatchOpen | null {
  const t = text.trim();
  if (!t) return null;
  if (isDispatchText(t)) return openDispatch({ dispatch: true, text: t, context: askContext(route) }, target);
  return openChatSheet({ text: t, context: askContext(route) }, target);
}

/** 지난 대화 하나를 시트로 연다(승인 카드 「이 요청이 나온 대화 보기」·소식 「이걸로 대화」 등) — 맥락은 지금 주소의 화면 */
export function openThreadSheet(threadId: string, hash: string = typeof location === "undefined" ? "" : location.hash, target: EventTarget | null = defaultTarget()): ChatSheetOpen {
  return openChatSheet({ threadId, context: askContext(parseHash(hash).route) }, target);
}

/** 시트 열림 이벤트를 듣는다(끄는 함수를 돌려준다) */
export function onChatSheet(fn: (d: ChatSheetOpen) => void, target: EventTarget | null = defaultTarget()): () => void {
  const h = (e: Event) => fn((e as CustomEvent<ChatSheetOpen>).detail);
  target?.addEventListener(CHAT_SHEET_EVENT, h);
  return () => target?.removeEventListener(CHAT_SHEET_EVENT, h);
}

/** 입력칸 안내 글 — 탭마다 조금씩 */
const PLACEHOLDER: Record<Tab, string> = {
  today: "OTTO 에게 말하기",
  plan: "목표·계획을 OTTO 와 이야기하기",
  records: "OTTO 에게 말하기(기록은 기록 탭 위 한 줄 입력)",
  workshop: "OTTO 에게 말하기",
  heard: "들은 대화를 OTTO 에게 묻기",
  settings: "OTTO 에게 말하기",
};

/** 모든 탭 아래 입력칸. Enter 로 보내고 Shift+Enter 는 줄바꿈(한글 조합 중 Enter 는 글 칸 것). 마이크 단추로 받아쓰기 */
export function AskBar({ route }: { route: Route }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const ctx = askContext(route);
  const send = () => {
    if (sendAsk(text, route)) setText("");
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  return (
    <form className="composer askbar" onSubmit={onSubmit} data-tab={ctx.tab} data-screen={ctx.screen} aria-label="OTTO 에게 말하기">
      <div className="composer__box">
        <textarea
          ref={ref}
          className="askbar__input"
          rows={1}
          value={text}
          placeholder={PLACEHOLDER[ctx.tab]}
          aria-label="OTTO 에게 보낼 글"
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        {/* 받아쓰기(U18 — dictate-button.tsx, 소리는 phone-mic.ts): 말한 것이 이 칸에 채워지고 보내기는 사람이 */}
        <DictateButton target={() => ref.current} />
        <button type="submit" className="btn btn--send askbar__send" disabled={!text.trim()} aria-label="보내기">
          <Icon name="up" size={18} />
        </button>
      </div>
    </form>
  );
}

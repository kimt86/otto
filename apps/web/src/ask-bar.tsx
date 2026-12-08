// 모든 탭 아래 입력칸 + 대화 시트 열림 이벤트(docs/frame.md 4차 「OTTO 대화 — 모든 탭 아래 입력칸. 보내면 아래에서 대화 시트가 올라오고,
// 지금 보는 탭·화면이 대화의 맥락이 된다」, docs/migration.md U17).
// 입력칸은 보내기만 한다: 글과 맥락 {tab, screen} 을 window 이벤트 CHAT_SHEET_EVENT 로 내보내고, 시트는 그 이벤트를 받아 열린다.
// 시트 안(대화·스트리밍·승인 카드)은 U18 이 ChatSheetHost 자리를 채운다 — 이 단위의 시트는 보낸 글과 맥락만 보이는 빈 틀.
// 지난 대화(⌘K)도 같은 이벤트로 연다(threadId). 「#이름 …」 으로 시작하는 글을 시키기 화면으로 보내는 갈래는 U42b 가 sendAsk 앞에 붙인다.
import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { screenOf, tabOf, type Route, type Tab } from "./nav.ts";
import { Icon } from "./ui/icon.tsx";
import { Sheet } from "./ui/sheet.tsx";

/** 대화 시트 열림 이벤트 이름(CustomEvent<ChatSheetOpen>) */
export const CHAT_SHEET_EVENT = "otto:chat-sheet";

/** 대화 맥락: 지금 보는 탭과 화면 id(nav.ts screenOf) — core 비서는 <view> 로 받는다(NOTES U04) */
export type AskContext = { tab: Tab; screen: string };

/** 시트를 여는 까닭: 입력칸에서 보낸 글(text) 또는 ⌘K 에서 고른 지난 대화(threadId) */
export type ChatSheetOpen = { text?: string; threadId?: string; context: AskContext };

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

/** 입력칸에서 보내기: 빈 글이면 아무것도 안 하고 null, 아니면 글(앞뒤 빈칸 뺌)과 지금 맥락으로 시트를 연다 */
export function sendAsk(text: string, route: Route, target: EventTarget | null = defaultTarget()): ChatSheetOpen | null {
  const t = text.trim();
  if (!t) return null;
  return openChatSheet({ text: t, context: askContext(route) }, target);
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

/** 모든 탭 아래 입력칸. Enter 로 보내고 Shift+Enter 는 줄바꿈(한글 조합 중 Enter 는 글 칸 것) */
export function AskBar({ route }: { route: Route }) {
  const [text, setText] = useState("");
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
          className="askbar__input"
          rows={1}
          value={text}
          placeholder={PLACEHOLDER[ctx.tab]}
          aria-label="OTTO 에게 보낼 글"
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        <button type="submit" className="btn btn--send askbar__send" disabled={!text.trim()} aria-label="보내기">
          <Icon name="up" size={18} />
        </button>
      </div>
    </form>
  );
}

/**
 * 대화 시트 자리(U18 이 안을 채운다): 시트 열림 이벤트를 받으면 열고, 보낸 글과 맥락을 보인다.
 * 열린 채로 또 보내면 마지막 것으로 바꾼다.
 */
export function ChatSheetHost() {
  const [open, setOpen] = useState<ChatSheetOpen | null>(null);
  useEffect(() => onChatSheet(setOpen), []);
  return (
    <Sheet open={open !== null} onClose={() => setOpen(null)} title="OTTO" subtitle={open ? `맥락: ${open.context.screen}` : undefined}>
      {open && <ChatSheetBody d={open} />}
    </Sheet>
  );
}

/** 시트 안(빈 틀): 보낸 글 또는 고른 지난 대화 */
export function ChatSheetBody({ d }: { d: ChatSheetOpen }) {
  return (
    <div className="chatsheet" data-tab={d.context.tab} data-screen={d.context.screen}>
      {d.text && <p className="chatsheet__me">{d.text}</p>}
      {d.threadId && <p className="chatsheet__thread">지난 대화를 엽니다.</p>}
      <p className="chatsheet__wait">OTTO 의 답은 이 시트에 이어집니다.</p>
    </div>
  );
}

// OTTO 줄과 대화·시키기 사이의 약속(window 이벤트) — docs/design.md §4.2·§5.6.
// 옛 ask-bar.tsx 의 이벤트 부분을 그대로 옮겼다(입력칸 모양은 버리고 desk.tsx 가 새로 그린다).
//   - 대화 열기: CHAT_SHEET_EVENT {text?, threadId?, messageId?, context} — otto/conversation.tsx OttoConversationHost 가 받는다(폰은 시트, 넓은 화면은 OTTO 여백 단).
//   - 시키기 열기: DISPATCH_EVENT {dispatch, text, context, projectId?, name?} — projects/dispatch-sheet.tsx DispatchHost 가 받는다(프로젝트 방 머리 등).
//   - OTTO 줄 채우기: LINE_FILL_EVENT {text} — 예시 줄·SlotLine 을 누르면 OTTO 줄에 글이 채워진다.
//   - OTTO 줄로 보내기: LINE_SEND_EVENT {text} — 음성 조작에서 「오토야 …」로 부른 말(O-37 V4). 줄에 친 것처럼 보낸다(줄의 글은 그대로).
//   - 데스크 영수증: DESK_RECEIPT_EVENT {what, onUndo?} — 화면 안 일(기록장 줄 지우기 등)의 영수증도 데스크 위 한 자리에 띄운다(한 번에 하나).
import { isDispatchText } from "../projects/dispatch-model.ts";
import { targetOf, vaultView, type ViewTarget } from "./view-target.ts";
import { chatThreadOfHash, parseHash, screenOf, tabOf, type Route, type Tab } from "../nav.ts";

/** 대화 열림 이벤트 이름(CustomEvent<ChatSheetOpen>) */
export const CHAT_SHEET_EVENT = "otto:chat-sheet";
/** 시키기 화면 열림 이벤트 이름(CustomEvent<DispatchOpen>) */
export const DISPATCH_EVENT = "otto:dispatch";
/** OTTO 줄 채우기 이벤트 이름(CustomEvent<{ text: string }>) */
export const LINE_FILL_EVENT = "otto:line-fill";
/** OTTO 줄로 보내기 이벤트 이름(CustomEvent<{ text: string }>) */
export const LINE_SEND_EVENT = "otto:line-send";

/** 대화 맥락: 지금 보는 자리와 화면 id(nav.ts screenOf), 그 화면의 대상(O-77 — view-target.ts) — core 비서는 <view> 로 받는다(NOTES U04) */
export type AskContext = { tab: Tab; screen: string; target?: ViewTarget };

/**
 * 대화를 여는 까닭(O-69 — OTTO 대화는 하나): OTTO 줄에서 보낸 글(text — 늘 하나의 대화로), 알림·승인 카드가 가리킨 대화(threadId —
 * 하나의 대화가 아니면 예전에 따로 연 대화를 읽기만으로), 찾기에서 고른 말(messageId — 그 말까지 거슬러 올라가 보인다).
 * routed: OTTO 줄에서 온 글 — 「오토야 …」여도 말 명령 규칙(POST /api/commands)을 부르지 않고 바로 대화한다(O-84).
 */
export type ChatSheetOpen = { text?: string; threadId?: string; messageId?: string; context: AskContext; routed?: boolean };

/** 시키기 화면을 여는 까닭: 「#이름 …」 글 그대로. 프로젝트 방 머리 입력은 projectId·name 을 주고 text 는 시킬 글만 */
export type DispatchOpen = { dispatch: true; text: string; context: AskContext; projectId?: string; name?: string };

/** 지금 화면 → 대화 맥락 */
export const askContext = (r: Route): AskContext => {
  // 비밀 보관함: 그 화면이라는 것까지만(항목 이름·번호는 싣지 않는다)
  if (vaultView(r)) return { tab: tabOf(r), screen: "records/vault" };
  const target = targetOf(r);
  return { tab: tabOf(r), screen: screenOf(r), ...(target ? { target } : {}) };
};

const defaultTarget = (): EventTarget | null => (typeof window === "undefined" ? null : window);

/** 대화 열림 이벤트를 낸다(받는 쪽이 없어도 그대로). 낸 내용을 돌려준다 */
export function openChatSheet(detail: ChatSheetOpen, target: EventTarget | null = defaultTarget()): ChatSheetOpen {
  target?.dispatchEvent(new CustomEvent<ChatSheetOpen>(CHAT_SHEET_EVENT, { detail }));
  return detail;
}

/** OTTO 줄이 안 보이는 자리에서 대화 시트를 올리고 그 줄에 초점을 준다(O-107 — ASIDE · WORK · LIVE · TOOL). 시트가 그려질 때까지 몇 장면 기다린다.
 *  그런 자리가 아니면 아무것도 안 하고 false. 폰도 아니다 — 폰의 대화는 한 장(#/otto)이다 */
export function raiseLine(hash: string = typeof location === "undefined" ? "" : location.hash): boolean {
  if (typeof document === "undefined" || !document.querySelector('.shell[data-own]:not([data-layout="phone"])')) return false;
  openChatSheet({ context: askContext(parseHash(hash).route) });
  let left = 20;
  const look = () => {
    const el = document.querySelector<HTMLTextAreaElement>("textarea.shell-line__input");
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    } else if (--left > 0) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  return true;
}

/** 폰 「메뉴」 시트 열기(세션 화면 머리의 메뉴 단추 — 아래 메뉴가 없는 화면에서 O-73) */
export const PLACES_OPEN_EVENT = "otto:places-open";
export function openPlaces(target: EventTarget | null = defaultTarget()): void {
  target?.dispatchEvent(new Event(PLACES_OPEN_EVENT));
}
export function onPlacesOpen(fn: () => void, target: EventTarget | null = defaultTarget()): () => void {
  target?.addEventListener(PLACES_OPEN_EVENT, fn);
  return () => target?.removeEventListener(PLACES_OPEN_EVENT, fn);
}

/** 대화 열림 이벤트를 듣는다(끄는 함수를 돌려준다) */
export function onChatSheet(fn: (d: ChatSheetOpen) => void, target: EventTarget | null = defaultTarget()): () => void {
  const h = (e: Event) => fn((e as CustomEvent<ChatSheetOpen>).detail);
  target?.addEventListener(CHAT_SHEET_EVENT, h);
  return () => target?.removeEventListener(CHAT_SHEET_EVENT, h);
}

/** 알림 주소(#/today?thread=<id>)면 그 대화를 연다. 연 대화 id(아니면 null) */
export function openChatThreadFromHash(hash: string, context: AskContext, target: EventTarget | null = defaultTarget()): string | null {
  const threadId = chatThreadOfHash(hash);
  if (!threadId) return null;
  openChatSheet({ threadId, context }, target);
  return threadId;
}

/** 그 대화를 연다(승인 카드 「이 요청이 나온 대화 보기」 등) — 맥락은 지금 주소의 화면 */
export function openThreadSheet(threadId: string, hash: string = typeof location === "undefined" ? "" : location.hash, target: EventTarget | null = defaultTarget()): ChatSheetOpen {
  return openChatSheet({ threadId, context: askContext(parseHash(hash).route) }, target);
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
 * 글 하나를 바로 대화·시키기로 넘긴다(말 명령 규칙 없이 — 들은 것 「이걸로 대화」 등 화면 안 단추가 쓴다).
 * 빈 글이면 null. 「#이름 …」 이면 시키기, 아니면 대화. OTTO 줄의 길은 route-line.ts routeLine.
 */
export function sendAsk(text: string, route: Route, target: EventTarget | null = defaultTarget()): ChatSheetOpen | DispatchOpen | null {
  const t = text.trim();
  if (!t) return null;
  if (isDispatchText(t)) return openDispatch({ dispatch: true, text: t, context: askContext(route) }, target);
  return openChatSheet({ text: t, context: askContext(route) }, target);
}

/** 데스크 영수증 이벤트 이름(CustomEvent<DeskReceiptOpen>) */
export const DESK_RECEIPT_EVENT = "otto:desk-receipt";

/** 화면이 데스크에 띄우는 영수증 「무엇 · 어디」 — onUndo 를 주면 「되돌리기」 */
export type DeskReceiptOpen = { what: string; where?: string; fail?: boolean; ttl?: number; onUndo?: () => void };

/** 데스크 위에 영수증을 띄운다. 받은 데스크가 있으면 true(없으면 화면이 제자리에 띄운다) */
export function showDeskReceipt(detail: DeskReceiptOpen, target: EventTarget | null = defaultTarget()): boolean {
  if (!target) return false;
  return !target.dispatchEvent(new CustomEvent<DeskReceiptOpen>(DESK_RECEIPT_EVENT, { detail, cancelable: true }));
}

/** 데스크 영수증 이벤트를 듣는다(받으면 preventDefault 로 「받았다」를 알린다) */
export function onDeskReceipt(fn: (d: DeskReceiptOpen) => void, target: EventTarget | null = defaultTarget()): () => void {
  const h = (e: Event) => {
    e.preventDefault();
    fn((e as CustomEvent<DeskReceiptOpen>).detail);
  };
  target?.addEventListener(DESK_RECEIPT_EVENT, h);
  return () => target?.removeEventListener(DESK_RECEIPT_EVENT, h);
}

/** OTTO 줄에 글을 채운다(예시 줄·빈 자리 줄). 줄이 받아 초점을 준다 */
export function fillLine(text: string, target: EventTarget | null = defaultTarget()): void {
  target?.dispatchEvent(new CustomEvent<{ text: string }>(LINE_FILL_EVENT, { detail: { text } }));
}

/** OTTO 줄에 글을 더한다(대화 안 문서의 「말하기」 — O-77). 이미 쓴 글은 지우지 않고 뒤에 붙인다. 보내지는 않는다 */
export const LINE_ADD_EVENT = "otto:line-add";
export function addToLine(text: string, target: EventTarget | null = defaultTarget()): void {
  target?.dispatchEvent(new CustomEvent<{ text: string }>(LINE_ADD_EVENT, { detail: { text } }));
}
export function onLineAdd(fn: (text: string) => void, target: EventTarget | null = defaultTarget()): () => void {
  const h = (e: Event) => fn((e as CustomEvent<{ text: string }>).detail.text);
  target?.addEventListener(LINE_ADD_EVENT, h);
  return () => target?.removeEventListener(LINE_ADD_EVENT, h);
}
/** 쓰던 글 + 더할 글(순수) */
export const joinLine = (cur: string, add: string): string => (cur.trim() ? `${cur.trimEnd()} ${add}` : add);

/** OTTO 줄 채우기 이벤트를 듣는다 */
export function onLineFill(fn: (text: string) => void, target: EventTarget | null = defaultTarget()): () => void {
  const h = (e: Event) => fn((e as CustomEvent<{ text: string }>).detail.text);
  target?.addEventListener(LINE_FILL_EVENT, h);
  return () => target?.removeEventListener(LINE_FILL_EVENT, h);
}

/** OTTO 줄로 글을 보낸다(줄에 친 것처럼 — 대화로 간다) */
export function sendLine(text: string, target: EventTarget | null = defaultTarget()): void {
  target?.dispatchEvent(new CustomEvent<{ text: string }>(LINE_SEND_EVENT, { detail: { text } }));
}

/** OTTO 줄로 보내기 이벤트를 듣는다 */
export function onLineSend(fn: (text: string) => void, target: EventTarget | null = defaultTarget()): () => void {
  const h = (e: Event) => fn((e as CustomEvent<{ text: string }>).detail.text);
  target?.addEventListener(LINE_SEND_EVENT, h);
  return () => target?.removeEventListener(LINE_SEND_EVENT, h);
}

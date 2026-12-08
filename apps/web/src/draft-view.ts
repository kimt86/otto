// 시안 전용 보기(2026-11-05 모모에서 이어받음 — 「시안 링크가 확실하면 전용 뷰 창을 띄워줘 — 지금은 새 앱 창이 떠 사이드바 메뉴도 다 보여 불편」).
// 앱 안에서 누른 링크가 OTTO 주소(지금 출처 또는 시안 스크립트가 찍는 https://otto.akadia.app) + #/workshop/drafts/<id> 일 때만
// 머리줄·사이드바·탭 막대 없는 #/draft-view/<id> 로 연다: 넓은 화면은 따로 작은 창, 폰은 같은 창(「닫기」로 돌아감).
// 2026-11-14 「OTTO 아티팩트 창을 새창으로 띄워」(앱 기능 변경): 앱 안 아티팩트 목록의 카드(#/workshop/drafts/<id>)를 눌러도 같은 전용 보기로 연다
// — 넓은 화면은 따로 창, 폰·홈 화면 앱은 같은 창(창을 띄우면 앱 밖 Safari 로 가 로그인이 따로라서). ⌘·Ctrl 누름과 주소를 직접 친 #/workshop/drafts/<id> 는 예전 앱 안 화면 그대로.
// 그 밖의 링크와 목록 주소(#/workshop/drafts)는 그대로. 남이 만든 HTML·SVG 의 sandbox 는 DraftBody 그대로.

/** scripts/draft.mjs 의 OTTO_PUBLIC_WEB_URL 기본값 */
export const PUBLIC_ORIGIN = "https://otto.akadia.app";
export const DRAFT_VIEW_PREFIX = "#/draft-view/";
/** 작업실 아티팩트 주소 — 옛 모모 꼴(#/cc/drafts/<id>, 시안 스크립트가 아직 찍을 수 있다)도 받는다 */
const DRAFT_HASH = /^#\/(?:workshop|cc)\/drafts\/([a-z0-9]{6,32})$/;
const VIEW_HASH = /^#\/draft-view\/([a-z0-9]{6,32})$/;

/**
 * 링크 주소(href 속성 그대로)가 OTTO 아티팩트 하나를 가리키면 그 id.
 * 바깥 주소(http·https — OTTO 출처일 때만)와, 앱 안 주소 `#/workshop/drafts/<id>`(아티팩트 목록의 카드 등 — 2026-11-14 「OTTO 아티팩트 창을 새창으로 띄워」) 둘 다.
 * 목록 주소 `#/workshop/drafts` 는 아니다(null).
 */
export function draftLinkId(href: string | null | undefined, origin: string): string | null {
  if (!href) return null;
  const inApp = DRAFT_HASH.exec(href.trim())?.[1];
  if (inApp) return inApp;
  if (!/^https?:\/\//i.test(href.trim())) return null;
  let u: URL;
  try {
    u = new URL(href.trim());
  } catch {
    return null;
  }
  if (u.origin !== origin && u.origin !== PUBLIC_ORIGIN) return null;
  if (u.pathname !== "/" && u.pathname !== "") return null;
  return DRAFT_HASH.exec(u.hash)?.[1] ?? null;
}

/** #/draft-view/<id> 면 id */
export const draftViewId = (hash: string): string | null => VIEW_HASH.exec(hash)?.[1] ?? null;

export interface OpenEnv {
  origin: string;
  /** 넓은 화면(≥900px)이고 홈 화면 앱(iOS)이 아님 → 따로 창 */
  separate: boolean;
  open: (url: string, name: string, features: string) => unknown;
  /** 같은 창: 주소만 바꾸고(뒤로 가면 돌아옴) 화면을 바꾼다 */
  push: (hash: string) => void;
  screenW: number;
  screenH: number;
}

/** 시안 전용 보기 열기 — 같은 시안은 같은 이름의 창을 다시 쓴다(여러 번 눌러도 창 하나) */
export function openDraftView(id: string, env: OpenEnv): "window" | "same" {
  const hash = `${DRAFT_VIEW_PREFIX}${id}`;
  if (env.separate) {
    const w = Math.max(640, Math.min(1280, env.screenW - 80));
    const h = Math.max(480, Math.min(960, env.screenH - 80));
    const win = env.open(`${env.origin}/${hash}`, `otto-draft-${id}`, `popup,width=${w},height=${h}`);
    if (win) return "window";
  }
  env.push(hash);
  return "same";
}

/** 링크 누름을 가로챌지: 왼쪽 단추·조합 키 없음(⌘·Ctrl·Shift·Alt 누르면 브라우저 기본대로) */
export const plainClick = (e: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">): boolean =>
  !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

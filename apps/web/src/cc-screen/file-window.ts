// 파일 링크 → 그 파일만 보이는 창(O-90). 세션 글·답·문서 목록의 파일 링크를 누르면 #/file-window/… (메뉴·탭·세션 화면 없음)을 따로 띄운다.
//   폰과 iOS 홈 화면 앱은 앱 안(파일 탭) 그대로 — 창을 띄우면 앱 밖 Safari 로 가 로그인이 따로다.
//   옆 판 「파일」 탭 안에서 문서끼리 잇는 링크(data-files-stay)는 그 자리에서 넘어간다.
import { parseHash } from "../nav.ts";
import { toast } from "../ui/index.ts";
import { t } from "../i18n.ts";
import { fileWindowHash, fileWindowName } from "./files-model.ts";

/** OTTO 운영 주소 — 세션이 글에 찍는 온 주소도 앱 안 링크로 본다 */
export const PUBLIC_ORIGIN = "https://otto.akadia.app";

export interface FileSpot {
  host: string;
  sessionId: string;
  path: string;
  line?: number | undefined;
}

/** 따로 창을 띄울 화면인가: 넓고, iOS 홈 화면 앱이 아니다 */
export const separateWindow = (): boolean => typeof matchMedia === "function" && matchMedia("(min-width: 900px)").matches && !(navigator as { standalone?: boolean }).standalone;

/** 링크 주소가 세션 파일 하나를 가리키면 그 자리(순수). 앱 안 주소(#/…)와 OTTO 의 온 주소 둘 다. 파일을 고르지 않은 개요는 아니다 */
export function fileLinkOf(href: string | null | undefined, origin: string): FileSpot | null {
  let hash = href?.trim() ?? "";
  if (/^https?:\/\//i.test(hash)) {
    try {
      const u = new URL(hash);
      if ((u.origin !== origin && u.origin !== PUBLIC_ORIGIN) || u.pathname !== "/") return null;
      hash = u.hash;
    } catch {
      return null;
    }
  }
  if (!hash.startsWith("#/")) return null;
  const r = parseHash(hash).route;
  return r.view === "session" && r.file ? { host: r.host, sessionId: r.sessionId, path: r.file, line: r.line } : null;
}

/**
 * 창을 바로 띄우고(브라우저가 막지 않게 누른 그 자리에서) 어느 파일인지는 나중에 정한다 — 경로는 relay 에 물어야 풀린다.
 * 같은 파일은 같은 창을 다시 쓰고, 이미 떠 있으면 새로 읽는다.
 */
export function openFileWindow(spot: FileSpot): { go: (to: FileSpot) => void; close: () => void } | null {
  const width = Math.max(640, Math.min(1100, screen.availWidth - 80));
  const height = Math.max(480, Math.min(860, screen.availHeight - 80));
  const w = window.open("", fileWindowName(spot.host, spot.sessionId, spot.path), `popup,width=${width},height=${height}`);
  if (!w) {
    toast(t("session.filesTabPopupBlocked"), { tone: "warn", body: t("session.filesTabPopupBlockedBody") });
    return null;
  }
  let blank = false;
  let at = "";
  try {
    at = w.location.href;
    blank = at === "about:blank";
    // 어두운 화면에서 흰 창이 번쩍이지 않게
    if (blank) w.document.documentElement.style.background = getComputedStyle(document.body).backgroundColor;
  } catch {
    /* PDF 등 다른 화면으로 넘어간 창 */
  }
  w.focus();
  return {
    go: (to) => {
      const url = `${location.origin}/${fileWindowHash(to.host, to.sessionId, to.path, to.line)}`;
      if (at === url) w.location.reload();
      else w.location.href = url;
    },
    close: () => {
      if (blank) w.close();
    },
  };
}

/** 링크 누름을 가로챌지: 왼쪽 단추·조합 키 없음(⌘·Ctrl·Shift·Alt 누르면 브라우저 기본대로) */
export const plainClick = (e: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">): boolean =>
  !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

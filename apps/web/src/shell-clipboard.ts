// 터미널 복사·붙여넣기(2026-12-10 「ssh.akadia.app 은 복사도 잘되더라」 — ttyd 1.7.7 판과 같은 수준으로).
// ttyd 판(~/Library/Application Support/ttyd/index.html)이 하는 것:
//   - 고르면 바로 복사(onSelectionChange → copy). 맥은 Option+끌기로 앱이 마우스를 잡고 있어도 고른다(macOptionClickForcesSelection).
//   - 맥이 아니면 Ctrl+V 를 터미널 키(^V)로 보내지 않고 브라우저 붙여넣기로 넘긴다.
//   - OSC 52(셸 안 프로그램이 보낸 「클립보드에 넣어 줘」)를 받아 브라우저 클립보드에 넣는다. 읽기(?)는 하지 않는다.
// OTTO 가 더 하는 것: 맥이 아니면 Ctrl+Shift+C·V(리눅스 터미널 관습)도 복사·붙여넣기. ⌘C·⌘V·오른쪽 클릭 메뉴는 xterm 기본(숨은 입력칸의 copy·paste) 그대로.

export const isMacLike = (platform: string = typeof navigator === "undefined" ? "" : navigator.platform || navigator.userAgent): boolean => /Mac|iPhone|iPad|iPod/i.test(platform);

/** 키 하나를 터미널에 넘길지: "copy"(고른 글 복사, 키는 버림) · "paste"(브라우저 붙여넣기에 맡김) · "pass"(xterm 이 처리) */
export type KeyAction = "copy" | "paste" | "pass";

export interface KeyLike {
  type: string;
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

export function clipboardKey(e: KeyLike, mac: boolean, hasSelection: boolean): KeyAction {
  if (e.type !== "keydown") return "pass";
  const k = e.key.toLowerCase();
  if (mac) {
    // ⌘C: 고른 글이 있으면 우리가 복사(숨은 입력칸에 포커스가 없을 때도). 없으면 xterm 에(아무 일도 안 함)
    if (e.metaKey && !e.ctrlKey && !e.altKey && k === "c" && hasSelection) return "copy";
    return "pass";
  }
  const onlyCtrl = e.ctrlKey && !e.altKey && !e.metaKey;
  if (onlyCtrl && e.shiftKey && k === "c") return hasSelection ? "copy" : "pass";
  if (onlyCtrl && k === "v") return "paste"; // Ctrl+V · Ctrl+Shift+V — ttyd 판과 같음
  return "pass";
}

/** OSC 52 내용(「c;BASE64」) → 넣을 글. 읽기 요청(?)·빈 값·깨진 값은 null */
export function osc52Text(data: string): string | null {
  const i = data.indexOf(";");
  const b = i < 0 ? data : data.slice(i + 1);
  if (!b || b === "?") return null;
  try {
    const bin = atob(b);
    const u = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(u);
  } catch {
    return null;
  }
}

/** 클립보드에 글 넣기: navigator.clipboard 가 안 되면(http·권한) 숨은 textarea + execCommand('copy') */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 아래로
  }
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  ta.style.pointerEvents = "none";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/**
 * 터미널 버퍼 → 폰 「글 고르기」 판에 펼칠 줄들. 접힌 줄(isWrapped)은 앞줄에 붙여 한 줄로(복사했을 때 원래 줄 그대로).
 * lines: 버퍼 줄을 위에서부터(translateToString(true) 결과와 isWrapped).
 */
export function joinWrapped(lines: { text: string; wrapped: boolean }[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (l.wrapped && out.length) out[out.length - 1] += l.text;
    else out.push(l.text);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

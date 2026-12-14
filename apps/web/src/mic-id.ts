// 이 브라우저의 마이크 이름표(O-25 — 브라우저마다 따로 마이크 목록에 생긴다). phone-mic.ts(소리 보내기)와 heard/mics.tsx(목록)가 같이 쓴다.
import { t as tr } from "./i18n.ts";

const ID_KEY = "otto.mic.id";
/** 이 브라우저의 마이크 기기 ID(web-<임의 16자>) — localStorage 에 둔다. 못 쓰면(사생활 보호 창) 옛 하나 */
export function thisMicId(): string {
  try {
    const v = localStorage.getItem(ID_KEY);
    if (v && /^web-[A-Za-z0-9_-]{8,40}$/.test(v)) return v;
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    const id = `web-${btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
    localStorage.setItem(ID_KEY, id);
    return id;
  } catch {
    return "web-phone-mic";
  }
}

/** 「iPhone · Safari」 「Mac · Chrome」 — 마이크 목록에 보일 이 브라우저 이름(순수: ua 를 받는다) */
export function browserName(ua: string): string {
  const dev = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh|Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : tr("heard.browser");
  const app = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return app ? `${dev} · ${app}` : dev;
}


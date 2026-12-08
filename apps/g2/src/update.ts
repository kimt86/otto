// 새 판 알림·새로 불러오기(0.4.7~, 11-05 사용자 「플러그인 앱에서 새로고침 버튼 이런게 있어야 될것같은데?」).
// 껍데기(loader.ts)는 켤 때 한 번만 서버 판을 본다 — 켜 둔 채로 새 판을 올리면 다음 켬까지 옛 판으로 돈다.
// 그래서 앱이 가끔 remote.json 을 다시 보고, 지금 도는 판보다 새것이면 폰 화면에 「새 판 있음 · 지금 바꾸기」.
// 바꾸기 = 페이지 새로 불러오기(location.reload) → 껍데기가 처음부터 다시 돌며 새 판을 받는다(껍데기는 그대로).
// 순수 함수만 — 받기·새로 불러오기는 main.ts.
import { parseRemote, type Build } from "./loader.ts";

/** 몇 분마다 볼지(앱이 앞에 올 때도 본다) */
export const UPDATE_CHECK_MS = 5 * 60_000;

/** wss://host/g2/stream → https://host (껍데기 BASE 와 같은 곳) */
export function httpBase(ws: string): string {
  try {
    const u = new URL(ws);
    u.protocol = u.protocol === "ws:" ? "http:" : "https:";
    return u.origin;
  } catch {
    return "https://otto-api.akadia.app";
  }
}

/**
 * 서버 판이 지금 도는 판보다 새것이면 그 판(판·sha), 아니면 null.
 * 껍데기가 「나쁨」으로 적은 판은 새로 불러와도 안 받으니 알리지 않는다.
 */
export function newerRemote(text: string, running: Build, bad: readonly string[]): { version: string; sha: string } | null {
  const m = parseRemote(text);
  if (!m || m.sha === running.sha || bad.includes(m.sha) || !(m.builtAt > running.builtAt)) return null;
  return { version: m.version, sha: m.sha };
}

/** 껍데기의 「나쁨」 칸(JSON 배열) 읽기 */
export function parseBad(raw: string): string[] {
  try {
    const b = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(b) ? b.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

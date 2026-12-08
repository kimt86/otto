// 껍데기의 서버 판 받기(shell.ts 가 씀) — 시험이 fetch 를 바꿔 끼울 수 있게 따로 둔다.
/** 시험용: fetch 를 바꿔 끼움 */
export const deps: { fetch: typeof fetch } = { fetch: (...a) => fetch(...a) };

/**
 * 서버 판 받기(0.4.1~). 0.4.0 은 인증 머리(authorization·x-momo-device)를 붙인 GET 이라 사전 요청(OPTIONS)이 생겼고,
 * 아이폰 Even 앱에서 1.9초 만에 「Fetch is aborted」로 끊겼다(11-05 1회 — 사전 요청을 Even 앱이 끊는다는 가설).
 * 그래서 먼저 사전 요청이 없는 POST(text/plain 본문에 기기·열쇠 — 주소에 넣지 않음), 안 되면 머리 GET.
 * 시간 넘김은 이유를 「timeout」으로 달아 다른 끊김과 가른다.
 */
async function fetchOnce(url: string, init: RequestInit, timeoutMs: number) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(new Error(`timeout ${timeoutMs}ms`)), timeoutMs);
  try {
    const r = await deps.fetch(url, { ...init, cache: "no-store", signal: ac.signal });
    return { status: r.status, text: r.status === 200 ? await r.text() : "" };
  } catch (e) {
    const reason = ac.signal.aborted ? ac.signal.reason : null;
    throw reason instanceof Error ? reason : e;
  } finally {
    clearTimeout(t);
  }
}

export async function fetchText(url: string, headers: Record<string, string>, timeoutMs: number) {
  const t0 = Date.now();
  const body = JSON.stringify({ d: headers["x-momo-device"] ?? "", k: (headers.authorization ?? "").replace(/^Bearer /, "") });
  try {
    const r = await fetchOnce(url, { method: "POST", headers: { "content-type": "text/plain" }, body }, timeoutMs);
    return { ...r, how: "post" };
  } catch (e) {
    const left = timeoutMs - (Date.now() - t0);
    const first = `post ${(e instanceof Error ? `${e.name}:${e.message}` : String(e)).slice(0, 40)} ${Date.now() - t0}ms`;
    if (left < 300) throw new Error(first);
    let second = "";
    const t1 = Date.now();
    try {
      const r = await fetchOnce(url, { headers }, Math.min(left, 1500));
      return { ...r, how: `get (${first})` };
    } catch (e2) {
      second = `get ${(e2 instanceof Error ? `${e2.name}:${e2.message}` : String(e2)).slice(0, 40)} ${Date.now() - t1}ms`;
    }
    // 마지막: 머리 없는 평범한 GET(0.3.15 시험에서 아이폰 Even 앱이 받아 준 모양). 열쇠 대신 시각 증명 p = sha256(sha256(열쇠) + ":" + t) — 10분만 통함
    const left2 = timeoutMs - (Date.now() - t0);
    if (left2 < 300) throw new Error(`${first}; ${second}`);
    const token = (headers.authorization ?? "").replace(/^Bearer /, "");
    const t = Date.now();
    const p = await sha256(`${await sha256(token)}:${t}`);
    if (!p) throw new Error(`${first}; ${second}; no subtle`);
    const sep = url.includes("?") ? "&" : "?";
    const q = `${sep}d=${encodeURIComponent(headers["x-momo-device"] ?? "")}&ts=${t}&p=${p}`;
    try {
      const r = await fetchOnce(`${url}${q}`, {}, left2);
      return { ...r, how: `proof (${first}; ${second})` };
    } catch (e3) {
      throw new Error(`${first}; ${second}; proof ${(e3 instanceof Error ? `${e3.name}:${e3.message}` : String(e3)).slice(0, 40)}`);
    }
  }
}

export async function sha256(text: string): Promise<string | null> {
  const s = globalThis.crypto?.subtle;
  if (!s) return null;
  const d = await s.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}


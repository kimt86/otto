// Google REST 호출. googleapis 패키지 대신 fetch 로 직접 부른다(D-06 갱신: 쓰는 엔드포인트가 적고, 의존성·로드 시간이 크다).
import { GoogleAuthError, type GoogleAuth } from "./auth.ts";

export class GoogleApiError extends Error {
  override name = "GoogleApiError";
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  /** 응답을 JSON 대신 텍스트/바이트로 */
  as?: "json" | "text" | "bytes";
}

type FetchFn = typeof fetch;

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];

export class GoogleApi {
  private readonly auth: Pick<GoogleAuth, "accessToken" | "markOk">;
  private readonly fetchFn: FetchFn;

  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    auth: Pick<GoogleAuth, "accessToken" | "markOk">,
    fetchFn: FetchFn = fetch,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.auth = auth;
    this.fetchFn = fetchFn;
    this.sleep = sleep;
  }

  async request<T = unknown>(method: string, url: string, opts: RequestOptions = {}): Promise<T> {
    const u = new URL(url);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) u.searchParams.set(k, String(v));

    const send = async (force: boolean) => {
      const token = await this.auth.accessToken(force);
      const headers: Record<string, string> = { authorization: `Bearer ${token}`, ...opts.headers };
      let body = opts.body;
      if (opts.json !== undefined) {
        headers["content-type"] = "application/json; charset=utf-8";
        body = JSON.stringify(opts.json);
      }
      return this.fetchFn(u, { method, headers, ...(body !== undefined ? { body } : {}) });
    };

    let res = await send(false);
    // access token 이 서버 쪽에서 먼저 무효화된 경우 한 번만 새로 받아 재시도
    if (res.status === 401) res = await send(true);
    // 잠깐의 장애(429·500·502·503·504)는 1·2·4·8초 기다려 네 번까지 다시 부른다.
    // 바꿔치기 날 나날로그 가져오기가 한 번의 503 으로 통째 멈춘 일이 있다(2026-12-10).
    for (let i = 0; i < RETRY_DELAYS_MS.length && RETRY_STATUS.has(res.status); i++) {
      await res.body?.cancel().catch(() => {});
      await this.sleep(RETRY_DELAYS_MS[i]!);
      res = await send(false);
    }
    if (res.status === 401) throw new GoogleAuthError("Google 인증 실패 — 설정에서 다시 연결 필요");
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      let message = text.slice(0, 300);
      try {
        const j = JSON.parse(text) as { error?: { message?: string } };
        if (j.error?.message) message = j.error.message;
      } catch {}
      throw new GoogleApiError(res.status, `Google API ${res.status}: ${message}`);
    }
    this.auth.markOk();
    if (res.status === 204) return undefined as T;
    if (opts.as === "text") return (await res.text()) as T;
    if (opts.as === "bytes") return new Uint8Array(await res.arrayBuffer()) as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  get<T = unknown>(url: string, opts?: RequestOptions) {
    return this.request<T>("GET", url, opts);
  }
}

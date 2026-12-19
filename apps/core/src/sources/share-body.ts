// 폰 공유 본문을 자료로(O-71). 예전에는 OTTO 가 링크를 열어 답만 하고 가져온 본문은 버렸다(O-60).
// i18n-ignore-file — 자료 글·로그
//   공유가 오면(share 서비스 → sink) 링크를 직접 한 번 가져와(15초·3MB 상한) 본문 글만 뽑고, 공유한 글 + 본문을 sources(kind share)에 넣는다.
//   가져오기에 실패하면(로그인 벽·영상·막힘) 공유한 글·주소만 넣는다 — OTTO 의 답은 대화 말(chat)로 따로 들어간다.
//   본문 뽑기는 의존성 없이: <script>/<style>/<nav>… 를 걷고 <article> → <main> → <body> 차례로 글만.
import type { SourceStore } from "./store.ts";

export const FETCH_TIMEOUT_MS = 15_000;
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_TEXT = 200_000;

export interface SharedItem {
  messageId: string;
  threadId: string;
  url: string | null;
  text: string;
  at: string;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });

/** HTML → 제목·본문 글(순수) */
export function extractArticle(html: string): { title: string; text: string } {
  const meta = (name: string) => new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']*)["']`, "i").exec(html)?.[1] ?? new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${name}["']`, "i").exec(html)?.[1];
  const title = decode(meta("og:title") ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim();
  let body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|template)\b[\s\S]*?<\/\1>/gi, " ");
  const pick = /<article\b[\s\S]*?<\/article>/i.exec(body)?.[0] ?? /<main\b[\s\S]*?<\/main>/i.exec(body)?.[0] ?? /<body\b[\s\S]*<\/body>/i.exec(body)?.[0] ?? body;
  body = pick
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote|\/section)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ");
  const text = decode(body)
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter((l) => l.length > 1)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, MAX_TEXT);
  const desc = decode(meta("og:description") ?? meta("description") ?? "").trim();
  return { title, text: text.length < 200 && desc ? `${desc}\n${text}`.trim() : text };
}

/** 이 맥·집 안 주소(localhost·사설 IP·.local)는 가져오지 않는다 — 공유 링크로 core 옆 서비스를 두드리지 않게 */
export function privateHost(url: string): boolean {
  let h: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return true;
    h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return true;
  }
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    h === "::1" ||
    /^f[cd][0-9a-f]{2}:/.test(h) ||
    /^fe80:/.test(h)
  );
}

/** 링크 하나 가져오기(HTML·글만). 실패하면 null */
export async function fetchArticle(url: string, f: typeof fetch = fetch): Promise<{ title: string; text: string } | null> {
  try {
    if (privateHost(url)) return null;
    const r = await f(url, { redirect: "follow", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", accept: "text/html,text/plain;q=0.9" } });
    if (!r.ok || (r.url && privateHost(r.url))) return null;
    const ct = (r.headers.get("content-type") ?? "").toLowerCase();
    if (!ct.includes("html") && !ct.startsWith("text/")) return null;
    const len = Number(r.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) return null;
    const raw = await r.text();
    if (raw.length > MAX_BYTES) return null;
    return ct.includes("html") ? extractArticle(raw) : { title: "", text: raw.slice(0, MAX_TEXT) };
  } catch {
    return null;
  }
}

/** share 서비스가 부르는 곳 */
export interface ShareSink {
  received(item: SharedItem): void;
}

export class ShareBodySink implements ShareSink {
  private readonly store: SourceStore;
  private readonly after: () => void;
  private readonly log: (m: string) => void;
  private readonly fetcher: typeof fetch;
  /** 시험이 기다릴 수 있게 마지막 처리 */
  last: Promise<void> = Promise.resolve();

  constructor(store: SourceStore, after: () => void, log: (m: string) => void = () => {}, fetcher: typeof fetch = fetch) {
    this.store = store;
    this.after = after;
    this.log = log;
    this.fetcher = fetcher;
  }

  received(item: SharedItem): void {
    this.last = this.handle(item).catch((e: unknown) => this.log(`[sources] 공유 본문 넣기 실패: ${e instanceof Error ? e.message : String(e)}`));
  }

  private async handle(item: SharedItem): Promise<void> {
    const art = item.url ? await fetchArticle(item.url, this.fetcher) : null;
    const host = item.url ? (() => { try { return new URL(item.url).hostname.replace(/^www\./, ""); } catch { return ""; } })() : "";
    const said = item.text.trim();
    const body = art?.text.trim() ?? "";
    const text = [said && said !== item.url ? said : "", body].filter(Boolean).join("\n\n") || item.url || "";
    if (!text) return;
    this.store.put({
      kind: "share",
      ref: `share:${item.messageId}`,
      url: item.url,
      title: art?.title || host || said.slice(0, 60),
      capturedAt: item.at,
      via: "ios-shortcut",
      text,
      meta: { messageId: item.messageId, threadId: item.threadId, fetched: !!body },
    });
    this.log(`[sources] 공유 본문 넣음 — ${host || "글"} ${body ? `${body.length}자` : "(본문 못 가져옴)"}`);
    this.after();
  }
}

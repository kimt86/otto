// 폰에서 OTTO 로 공유(O-60). iPhone 공유 시트의 단축어 「OTTO 에 보내기」가 링크·글을 POST /ingest/share(machine, Bearer —
// iPhone 알림 입구와 같은 토큰)로 보낸다. 공유마다 새 대화를 열어 사용자 말로 남기고, OTTO 가 열어 본 뒤 답한다(보고 턴 —
// 답이 끝나면 푸시, 누르면 그 대화). iOS 는 홈 화면 웹앱의 공유 대상(Web Share Target)을 받지 않아 단축어로 간다.
// 읽기 도구: WebFetch(먼저) · reach_read(agent-reach — SNS·자막) · aside_read(로그인 벽 — Aside, 묻지 않고). 영상은 「영상 → 글」 제안.
import type { Thread } from "../db/repo.ts";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";

export const SHARE_PATH = "/ingest/share";
export const MAX_SHARE_TEXT = 20_000;

export class ShareInputError extends Error {}

export interface ShareInput {
  url: string | null;
  text: string;
}

/** 몸 { url?, text?, title? } → 링크·글. 링크가 없으면 글에서 첫 http(s) 주소를 찾는다. 둘 다 비면 오류 */
export function parseShare(body: unknown): ShareInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ShareInputError("몸은 JSON 객체여야 한다"); // i18n-ignore — 기계 입구 답
  const b = body as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const title = s(b.title);
  const raw = s(b.text);
  const text = [title, raw].filter(Boolean).join("\n").slice(0, MAX_SHARE_TEXT);
  let url = s(b.url) || null;
  if (!url) url = /https?:\/\/[^\s<>"']+/i.exec(text)?.[0] ?? null;
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw new ShareInputError("url 은 http(s) 주소여야 한다"); // i18n-ignore
  if (!url && !text) throw new ShareInputError("url 이나 text 가 있어야 한다"); // i18n-ignore
  return { url: url ? url.slice(0, 2000) : null, text };
}

/** 대화 이름: 「공유 · 도메인」 또는 글 앞부분 */
export function shareTitle(i: ShareInput): string {
  if (i.url) {
    try {
      return `공유 · ${new URL(i.url).hostname.replace(/^www\./, "")}`.slice(0, 40); // i18n-ignore — 대화 이름(주인 말 그대로 쓰는 자리)
    } catch {
      /* 아래로 */
    }
  }
  return `공유 · ${i.text.replace(/\s+/g, " ").slice(0, 30)}`; // i18n-ignore
}

/** OTTO 에게 줄 지시(사용자 메시지와 따로 — 사용자에게는 공유한 글만 보인다) */
export function sharePrompt(i: ShareInput): string {
  // i18n-ignore-start — 모델 지시문(지시문 정책)
  const what = i.url ? `링크: ${i.url}${i.text && i.text !== i.url ? `\n함께 온 글: ${i.text}` : ""}` : `글:\n${i.text}`;
  return [
    "사용자가 폰에서 보다가 이것을 OTTO 에게 공유했다. 무엇인지 직접 열어 보고 짧게 알려 줘.",
    what,
    "",
    "- 링크는 WebFetch 로 먼저 연다. 막히거나 본문이 없으면(X·인스타그램·레딧·앱 전용 쪽) reach_read 로 읽는다. 그래도 로그인 벽이면 aside_read 로 Aside 에게 읽힌다(묻지 않고). 다 못 읽으면 읽지 못했다고 말한다.",
    "- 영상이면 보이는 제목·설명으로 무엇인지 말하고, 자세한 글이 필요하면 「OTTO 영상 → 글」 공유나 「도구 › 영상 → 글」로 만들 수 있다고 한 줄 덧붙인다.",
    "- 답: 첫 줄에 무엇인지 한 문장. 그다음 핵심 2~4줄. 마지막에 사용자에게 쓸 데가 보이면(할 일·일정·기록·메모로 남길 것) 하나만 제안한다 — 바로 넣지 말고 물어본다.",
    "- 읽은 것만 말한다. 못 본 부분은 추측하지 않는다. 끝에 본 주소를 붙인다.",
    "- 이 턴에는 SILENT 로 답하지 않는다.",
  ].join("\n");
  // i18n-ignore-end
}

export interface ShareRuntime {
  send(thread: Thread, prompt: string, o: { kind: "report"; openThread: true }): unknown;
}

export class ShareService {
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly runtime: () => ShareRuntime | null;
  constructor(repo: Repo, bus: EventBus, runtime: () => ShareRuntime | null) {
    this.repo = repo;
    this.bus = bus;
    this.runtime = runtime;
  }

  /** 공유 하나 → 새 대화 + 사용자 말 + OTTO 보고 턴. 대화 id */
  share(body: unknown): { threadId: string; started: boolean } {
    const input = parseShare(body);
    const t = this.repo.createThread(shareTitle(input));
    const content = input.url && input.text && !input.text.includes(input.url) ? `${input.text}\n${input.url}` : input.text || input.url || "";
    this.repo.addMessage({ threadId: t.id, role: "user", content, status: "complete", model: null, meta: { shared: { via: "ios-shortcut", ...(input.url ? { url: input.url } : {}) } } });
    this.repo.audit("phone", "share.received", t.id, { url: !!input.url, chars: input.text.length });
    this.bus.publish("chat.thread_created", { threadId: t.id });
    const rt = this.runtime();
    const thread = this.repo.getThread(t.id);
    if (!rt || !thread) return { threadId: t.id, started: false };
    rt.send(thread, sharePrompt(input), { kind: "report", openThread: true });
    return { threadId: t.id, started: true };
  }
}

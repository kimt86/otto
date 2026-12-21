// 카카오톡 도구(O-76): 레지스트리 묶음 "kakaotalk" — kakao_list_chats·kakao_read_messages(읽기)·kakao_send_message(쓰기 → 승인 서비스).
// 카카오톡 맥 앱을 접근성(AX)으로 조작하는 로컬 서버(~/Projects/kakaotalk, 127.0.0.1:8821)의 /api 를 부른다. 로컬 요청은 그 서버가 허용한다.
// 읽기 둘은 남이 쓴 글(대화·미리보기)이라 바깥 에이전트 턴에서는 닫는다(registry EXTERNAL_SEALED_TOOLS).
// 보내기는 되돌릴 수 없다 — 정책 기본 ask(승인 카드). policy.yaml auto_approve 에 kakaotalk.send 를 적으면 바로 보낸다.
import { z } from "zod";
import type { Registered } from "../approvals/service.ts";
import { fail, ottoTool, text, type OttoTool } from "../agent/registry.ts";
import { t as tr } from "../i18n.ts";

export const KAKAOTALK_GROUP = "kakaotalk";
export const ACTION_KAKAO_SEND = "kakaotalk.send";

export const KAKAOTALK_GUIDE = [
  "카카오톡은 사용자 맥의 카카오톡 앱을 조작해 읽고 보내요. 방은 채팅 목록에 보이는 방 이름으로 가리켜요(예: 「팀채팅, 테니스 야외수업」 또는 「테니스 야외수업」).", // i18n-ignore — 모델에게 가는 글
  "kakao_list_chats 로 방을 찾고 kakao_read_messages 로 읽어요. 방을 읽으면 카카오톡에서 그 방이 읽음 처리돼요.", // i18n-ignore — 모델에게 가는 글
  "kakao_send_message 는 승인 카드로 올라가요 — 사용자가 승인해야 보내지고, 보낸 메시지는 되돌릴 수 없어요.", // i18n-ignore — 모델에게 가는 글
].join(" ");

export interface KakaoChat { name: string; members?: number; time?: string; preview?: string; unread?: number; open?: boolean }
export interface KakaoMessage {
  kind: string; sender?: string; mine?: boolean; text?: string; time?: string; date?: string; unreadBy?: number;
  event?: { status?: string; date?: string; title?: string; time?: string };
}
export interface KakaoSendPayload { chat: string; text: string }

/** 카카오톡 서버 /api 클라이언트. fetch 를 주입할 수 있어 시험은 가짜 서버 */
export class KakaoClient {
  private readonly o: { url: string; fetch?: typeof fetch; timeoutMs?: number };
  constructor(o: { url: string; fetch?: typeof fetch; timeoutMs?: number }) {
    this.o = o;
  }

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const f = this.o.fetch ?? fetch;
    let res: Response;
    try {
      res = await f(this.o.url.replace(/\/$/, "") + "/api" + path, {
        ...init,
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 90_000),
      });
    } catch (e) {
      throw new Error(tr("coreNotify.kakaoUnreachable", { why: e instanceof Error ? e.message : String(e) }));
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error ?? `kakaotalk ${res.status}`);
    return data as T;
  }

  chats(q?: string, limit?: number): Promise<{ chats: KakaoChat[] }> {
    const s = new URLSearchParams();
    if (q) s.set("q", q);
    if (limit) s.set("limit", String(limit));
    return this.call(`/chats${s.size ? `?${s}` : ""}`);
  }
  messages(chat: string, limit?: number, older?: number): Promise<{ chat: string; messages: KakaoMessage[] }> {
    const s = new URLSearchParams({ limit: String(limit ?? 30), older: String(older ?? 0) });
    return this.call(`/chats/${encodeURIComponent(chat)}/messages?${s}`);
  }
  send(chat: string, body: string): Promise<{ ok: boolean; chat: string }> {
    return this.call(`/chats/${encodeURIComponent(chat)}/messages`, { method: "POST", body: JSON.stringify({ text: body }) });
  }
}

function chatLine(c: KakaoChat): string {
  const bits = [c.members ? `${c.members}명` : "", c.time ?? "", c.unread ? `안읽음 ${c.unread}` : ""].filter(Boolean); // i18n-ignore — 모델에게 가는 글
  return `- ${c.name}${bits.length ? ` (${bits.join(" · ")})` : ""}${c.preview ? `: ${c.preview.replace(/\s+/g, " ").slice(0, 80)}` : ""}`;
}

function messageLine(m: KakaoMessage): string {
  if (m.kind === "date") return `-- ${m.text ?? ""} --`;
  const who = m.mine ? "나" : (m.sender ?? "?"); // i18n-ignore — 모델에게 가는 글
  const body =
    m.kind === "event" && m.event
      ? `[${m.event.status ?? "일정"}] ${m.event.date ?? ""} ${m.event.title ?? ""} (${m.event.time ?? ""})` // i18n-ignore — 모델에게 가는 글
      : m.kind === "media"
        ? "(사진/파일)" // i18n-ignore — 모델에게 가는 글
        : (m.text ?? "");
  return `${m.time ?? ""} ${who}: ${body}${m.unreadBy ? ` [안읽음 ${m.unreadBy}]` : ""}`.trim(); // i18n-ignore — 모델에게 가는 글
}

export function kakaoTools(client: KakaoClient): OttoTool[] {
  return [
    ottoTool({
      kind: "read",
      name: "kakao_list_chats",
      description: "카카오톡 채팅 목록(최근 순)을 본다 — 방 이름·인원·마지막 시각·미리보기. query 를 주면 앱 검색칸처럼 방 이름·참여자로 거른다.", // i18n-ignore — 모델에게 가는 글
      input: {
        query: z.string().max(100).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      run: async ({ query, limit }) => {
        try {
          const { chats } = await client.chats(query, limit ?? 20);
          return text([`카카오톡 방 ${chats.length}개`, ...chats.map(chatLine)].join("\n")); // i18n-ignore — 모델에게 가는 글
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    ottoTool({
      kind: "read",
      name: "kakao_read_messages",
      description: "카카오톡 방 하나의 최근 메시지를 읽는다(보낸 사람·시각·날짜·안 읽은 사람 수·일정 카드). older 로 이전 대화를 몇 번 더 불러온다. 읽으면 그 방이 읽음 처리된다.", // i18n-ignore — 모델에게 가는 글
      input: {
        chat: z.string().trim().min(1).max(200).describe("방 이름"), // i18n-ignore — 모델에게 가는 글
        limit: z.number().int().min(1).max(200).optional(),
        older: z.number().int().min(0).max(10).optional(),
      },
      run: async ({ chat, limit, older }) => {
        try {
          const r = await client.messages(chat, limit ?? 30, older ?? 0);
          return text([`# ${r.chat}`, ...r.messages.map(messageLine)].join("\n"));
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    ottoTool({
      kind: "write",
      name: "kakao_send_message",
      action: ACTION_KAKAO_SEND,
      description: "카카오톡 방에 사용자 이름으로 메시지를 보낸다(승인 카드 — 사용자가 승인해야 보내진다). 보낸 메시지는 되돌릴 수 없다.", // i18n-ignore — 모델에게 가는 글
      input: {
        chat: z.string().trim().min(1).max(200).describe("방 이름"), // i18n-ignore — 모델에게 가는 글
        text: z.string().min(1).max(5000).describe("보낼 글"), // i18n-ignore — 모델에게 가는 글
      },
      propose: ({ chat, text: body }) => {
        const payload: KakaoSendPayload = { chat, text: body };
        return { summary: tr("coreNotify.kakaoSendSummary", { chat }), detail: body, payload };
      },
    }),
  ];
}

/** 승인 서비스에 등록할 행동(보내기). 되돌릴 수 없다 */
export function kakaoActions(client: KakaoClient): Registered[] {
  return [
    {
      id: ACTION_KAKAO_SEND,
      kind: "write",
      get label() {
        return tr("coreNotify.actionKakaoSend");
      },
      execute: async (payload) => {
        const p = payload as KakaoSendPayload;
        const r = await client.send(p.chat, p.text);
        return { text: tr("coreNotify.resKakaoSent", { chat: r.chat }) };
      },
    },
  ];
}

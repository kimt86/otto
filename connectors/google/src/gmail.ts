// Gmail v1 — https://developers.google.com/workspace/gmail/api/reference/rest
// i18n-ignore-file — 메일 요약·본문 글은 읽기 도구 결과 — 모델이 읽는 글. 지시문 정책(decisions O-51 ②-2a)대로 한국어 그대로, 모델이 주인 언어로 옮겨 말한다(O-51 ②-2b).
import type { GoogleApi } from "./http.ts";
import { charsetOf, decodeBody, formatDateTime, htmlToText, truncate } from "./text.ts";

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const enc = encodeURIComponent;

export interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: GmailPart;
}

export const header = (p: GmailPart | undefined, name: string) =>
  p?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

export async function search(api: GoogleApi, q: string, max: number) {
  const list = await api.get<{ messages?: { id: string; threadId: string }[]; resultSizeEstimate?: number }>(`${BASE}/messages`, {
    query: { q, maxResults: max },
  });
  const ids = list.messages ?? [];
  const messages = await Promise.all(
    ids.map((m) =>
      // metadata 형식은 헤더 전체를 준다(본문 없음)
      api.get<GmailMessage>(`${BASE}/messages/${enc(m.id)}`, { query: { format: "metadata" } }),
    ),
  );
  return messages;
}

export function getThread(api: GoogleApi, threadId: string) {
  return api.get<{ id: string; messages?: GmailMessage[] }>(`${BASE}/threads/${enc(threadId)}`, { query: { format: "full" } });
}

export function getMessage(api: GoogleApi, id: string, format: "full" | "metadata" = "metadata") {
  return api.get<GmailMessage>(`${BASE}/messages/${enc(id)}`, { query: { format } });
}

export function createDraft(api: GoogleApi, raw: string, threadId?: string) {
  return api.request<{ id: string; message: { id: string; threadId: string } }>("POST", `${BASE}/drafts`, {
    json: { message: { raw, ...(threadId ? { threadId } : {}) } },
  });
}

export function getDraft(api: GoogleApi, id: string) {
  return api.get<{ id: string; message: GmailMessage }>(`${BASE}/drafts/${enc(id)}`, { query: { format: "full" } });
}

export function sendDraft(api: GoogleApi, id: string) {
  return api.request<{ id: string; threadId: string }>("POST", `${BASE}/drafts/send`, { json: { id } });
}

export function sendMessage(api: GoogleApi, raw: string, threadId?: string) {
  return api.request<{ id: string; threadId: string }>("POST", `${BASE}/messages/send`, {
    json: { raw, ...(threadId ? { threadId } : {}) },
  });
}

/** 본문: text/plain 을 우선하고, 없으면 text/html 을 텍스트로. 첨부는 이름·크기만. */
export function extractBody(payload: GmailPart | undefined): { text: string; attachments: { name: string; size: number }[] } {
  let plain = "";
  let html = "";
  const attachments: { name: string; size: number }[] = [];
  const walk = (p: GmailPart | undefined) => {
    if (!p) return;
    if (p.filename && (p.body?.attachmentId || p.body?.size)) {
      attachments.push({ name: p.filename, size: p.body?.size ?? 0 });
      return;
    }
    const data = p.body?.data;
    if (data && p.mimeType === "text/plain" && !plain) plain = decodeBody(data, charsetOf(header(p, "Content-Type")));
    else if (data && p.mimeType === "text/html" && !html) html = decodeBody(data, charsetOf(header(p, "Content-Type")));
    for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  const text = plain.trim() ? plain.replace(/\r\n/g, "\n").trim() : htmlToText(html);
  return { text, attachments };
}

export function describeSummary(m: GmailMessage): string {
  const p = m.payload;
  const date = m.internalDate ? formatDateTime(new Date(Number(m.internalDate)).toISOString()) : header(p, "Date");
  const unread = m.labelIds?.includes("UNREAD") ? " [안 읽음]" : "";
  return [
    `${date}${unread}  ${header(p, "Subject") || "(제목 없음)"}`,
    `  보낸 사람: ${header(p, "From")}`,
    `  ${(m.snippet ?? "").replace(/\s+/g, " ").slice(0, 160)}`,
    `  messageId: ${m.id}  threadId: ${m.threadId}`,
  ].join("\n");
}

export function describeFull(m: GmailMessage, maxBody: number): string {
  const p = m.payload;
  const { text, attachments } = extractBody(p);
  const date = m.internalDate ? formatDateTime(new Date(Number(m.internalDate)).toISOString()) : header(p, "Date");
  const lines = [
    `--- messageId: ${m.id}`,
    `날짜: ${date}`,
    `보낸 사람: ${header(p, "From")}`,
    `받는 사람: ${header(p, "To")}`,
  ];
  const cc = header(p, "Cc");
  if (cc) lines.push(`참조: ${cc}`);
  lines.push(`제목: ${header(p, "Subject")}`);
  if (attachments.length) lines.push(`첨부: ${attachments.map((a) => `${a.name} (${Math.round(a.size / 1024)}KB)`).join(", ")}`);
  lines.push("", truncate(text || "(본문 없음)", maxBody));
  return lines.join("\n");
}

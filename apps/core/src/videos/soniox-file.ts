// 「영상 → 글」(O-61): 자막 없는 영상의 소리를 Soniox 비동기(파일) 받아쓰기로 글로 만든다.
// 순서(docs.soniox.com async API): POST /files(multipart file) → POST /transcriptions(file_id) → GET /transcriptions/{id} 를 기다림
// → GET /transcriptions/{id}/transcript → 끝나면(완료·오류 모두) DELETE /transcriptions/{id} · DELETE /files/{id}.
// 키는 부를 때마다 함수로 읽는다(앱에서 넣은 키 — owner/app-secrets.ts 가 cfg.listen.sonioxApiKey 를 바꿈). 키 값은 오류·로그에 넣지 않는다.
import fs from "node:fs";
import path from "node:path";
import { t as tr } from "../i18n.ts";

export const SONIOX_BASE = "https://api.soniox.com/v1";
export const SONIOX_FILE_MODEL = "stt-async-v6";

export class SonioxError extends Error {}

export interface SonioxToken {
  text: string;
  start_ms?: number;
  end_ms?: number;
  speaker?: string | number | null;
}

export interface SonioxFileDeps {
  /** 지금 키(없으면 "") */
  apiKey: () => string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  base?: string;
  /** 전체 기다림 상한(기본 30분) */
  timeoutMs?: number;
}

export interface TranscribeOptions {
  languageHints?: string[];
  /** 단계 알림(화면 「받아쓰는 중」) */
  onStep?: (step: "upload" | "wait") => void;
}

/** 기다림 간격: 3초에서 시작해 1.5배씩, 10초까지 */
export const pollDelay = (i: number): number => Math.min(10_000, Math.round(3_000 * 1.5 ** i));

/** 토큰 → 글. 화자 구분이 있으면 화자가 바뀔 때마다 새 줄 「[화자 N] …」, 없으면 이어 붙인 글 */
export function tokensToText(tokens: SonioxToken[], fallback = ""): string {
  const spoken = tokens.filter((t) => typeof t.text === "string" && !/^<.+>$/.test(t.text.trim()));
  if (!spoken.length) return fallback.trim();
  const speakers = new Set(spoken.map((t) => t.speaker).filter((s) => s !== undefined && s !== null && s !== ""));
  if (speakers.size < 2) return spoken.map((t) => t.text).join("").replace(/[ \t]+/g, " ").trim();
  const lines: string[] = [];
  let cur: string | number | null | undefined;
  let buf = "";
  for (const t of spoken) {
    const sp = t.speaker ?? cur;
    if (sp !== cur && buf.trim()) {
      lines.push(`[화자 ${cur}] ${buf.replace(/[ \t]+/g, " ").trim()}`); // i18n-ignore — 모델 재료 글
      buf = "";
    }
    cur = sp;
    buf += t.text;
  }
  if (buf.trim()) lines.push(`[화자 ${cur}] ${buf.replace(/[ \t]+/g, " ").trim()}`); // i18n-ignore — 모델 재료 글
  return lines.join("\n");
}

/** 파일 하나를 받아쓴다. 키가 없으면 SonioxError(한국어 안내) */
export async function transcribeFile(file: string, d: SonioxFileDeps, o: TranscribeOptions = {}): Promise<string> {
  const key = d.apiKey().trim();
  if (!key) throw new SonioxError(tr("coreWork.workVideoNoSonioxKey"));
  const f = d.fetch ?? fetch;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = d.now ?? Date.now;
  const base = d.base ?? SONIOX_BASE;
  const deadline = now() + (d.timeoutMs ?? 30 * 60_000);
  const auth = { Authorization: `Bearer ${key}` };

  const call = async (method: string, p: string, body?: BodyInit, json = true): Promise<unknown> => {
    const headers: Record<string, string> = { ...auth };
    if (body !== undefined && typeof body === "string") headers["Content-Type"] = "application/json";
    const r = await f(`${base}${p}`, { method, headers, ...(body !== undefined ? { body } : {}), signal: AbortSignal.timeout(10 * 60_000) });
    if (!r.ok) {
      const text = (await r.text().catch(() => "")).slice(0, 300);
      throw new SonioxError(tr("coreWork.workVideoSonioxHttp", { status: r.status, detail: text.replaceAll(key, "***") }));
    }
    return json && r.status !== 204 ? r.json() : null;
  };

  let fileId: string | null = null;
  let transcriptionId: string | null = null;
  let finished = false;
  try {
    o.onStep?.("upload");
    const form = new FormData();
    form.append("file", await fs.openAsBlob(file), path.basename(file));
    fileId = String(((await call("POST", "/files", form)) as { id?: unknown }).id ?? "");
    if (!fileId) throw new SonioxError(tr("coreWork.workVideoSonioxBadReply"));
    const created = (await call(
      "POST",
      "/transcriptions",
      JSON.stringify({ model: SONIOX_FILE_MODEL, file_id: fileId, language_hints: o.languageHints ?? ["ko", "en"], enable_speaker_diarization: true }),
    )) as { id?: unknown };
    transcriptionId = String(created.id ?? "");
    if (!transcriptionId) throw new SonioxError(tr("coreWork.workVideoSonioxBadReply"));
    o.onStep?.("wait");
    for (let i = 0; ; i++) {
      const st = (await call("GET", `/transcriptions/${encodeURIComponent(transcriptionId)}`)) as { status?: string; error_message?: string | null };
      if (st.status === "completed") break;
      if (st.status === "error") {
        finished = true;
        throw new SonioxError(tr("coreWork.workVideoSonioxFailed", { detail: String(st.error_message ?? "").slice(0, 300) }));
      }
      if (now() >= deadline) throw new SonioxError(tr("coreWork.workVideoSonioxTimeout"));
      await sleep(pollDelay(i));
    }
    finished = true;
    const tr2 = (await call("GET", `/transcriptions/${encodeURIComponent(transcriptionId)}/transcript`)) as { text?: string; tokens?: SonioxToken[] };
    return tokensToText(tr2.tokens ?? [], tr2.text ?? "");
  } finally {
    // 정리: 끝난(완료·오류) 받아쓰기만 지울 수 있다. 시간 초과로 남은 것은 Soniox 가 보관 기한 뒤 지운다
    if (transcriptionId && finished) await call("DELETE", `/transcriptions/${encodeURIComponent(transcriptionId)}`, undefined, false).catch(() => {});
    if (fileId && (finished || !transcriptionId)) await call("DELETE", `/files/${encodeURIComponent(fileId)}`, undefined, false).catch(() => {});
  }
}

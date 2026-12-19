// 자료 찾기 도구(O-71): OTTO 대화의 비서 도구 sources_search(묶음 sources)와 MCP 읽기 도구 sources_search.
// i18n-ignore-file — 도구 설명·도구 결과(모델이 읽는 글) — 지시문 정책대로 한국어(MCP 설명은 영어, 다른 MCP 도구와 같게)
import { z } from "zod";
import { text, ottoTool, type OttoTool } from "../agent/registry.ts";
import { ToolError, type Json, type McpExtraTool } from "../mcp/server.ts";
import { type Citation, type SourceSearch, VECTOR_WAIT_TOOL_MS } from "./search.ts";
import { KIND_LABEL, SOURCE_KINDS, type SourceKind } from "./store.ts";

export const SOURCES_GROUP = "sources";
export const SOURCES_GUIDE =
  "sources_search — 사용자의 모든 자료(들은 대화·대화 정리·회의록·일기·메모·독서·공유한 글·영상 글·폰 알림·지난 OTTO 대화)를 낱말과 뜻으로 함께 찾는다. 「그때 그거」, 「X 에 대해 쓴/들은/본 것」, 사람·장소·일의 지난 이야기를 물으면 먼저 이것으로 찾고, 찾은 자료만 근거로 답한 뒤 답 끝에 [n] 표시로 인용한다(종류·날짜·제목). 못 찾으면 못 찾았다고 말한다. 짧은 사실 기록은 memory_search.";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 다음 날(YYYY-MM-DD) — to 를 그날 포함으로 받으려고 */
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** 인용 한 줄 머리: [1] 일기 · 2026-11-12 · 제목 */
export function citeHead(h: Citation, i: number): string {
  return `[${i + 1}] ${KIND_LABEL[h.kind]} · ${h.at.slice(0, 10)} · ${h.title.replace(/\s+/g, " ").slice(0, 80)}${h.url ? ` · ${h.url}` : ""}`;
}

/** 모델에게 줄 찾은 자료 글(조각 전문, 길면 자름) */
export function formatHits(hits: Citation[], vectorError: string | null, max = 900): string {
  if (!hits.length) return "(찾은 자료 없음)";
  const body = hits.map((h, i) => `${citeHead(h, i)}\n${h.text.length > max ? `${h.text.slice(0, max)}…` : h.text}`).join("\n\n");
  return vectorError ? `${body}\n\n(뜻 찾기는 쓰지 못함 — 낱말로만 찾음: ${vectorError})` : body;
}

export function sourceTools(search: SourceSearch): OttoTool[] {
  return [
    ottoTool({
      kind: "read",
      name: "sources_search",
      description:
        "사용자의 자료 전체(들은 대화·대화 정리·회의록·일기·메모·독서·공유한 글·영상 글·폰 알림·지난 OTTO 대화·가계부 하루·운동·식사·여행·사용자 앱 줄)에서 낱말+뜻으로 찾는다. 결과의 [n] 으로 인용한다. 비밀 보관함은 들어 있지 않다.",
      input: {
        query: z.string().min(1).max(300).describe("찾을 말(질문 그대로도 된다)"),
        kinds: z.array(z.enum(SOURCE_KINDS)).optional().describe("종류 거르기: heard(들은 대화) talk(대화 정리) meeting diary memo reading share video notification chat ledger(가계부 하루) workout(운동 한 번) meal travel record(사용자 앱 줄)"),
        from: z.string().regex(DAY).optional().describe("이 날부터(YYYY-MM-DD)"),
        to: z.string().regex(DAY).optional().describe("이 날까지(YYYY-MM-DD, 그날 포함)"),
        limit: z.number().int().min(1).max(15).optional().describe("몇 개(기본 6)"),
      },
      run: async ({ query, kinds, from, to, limit }) => {
        const r = await search.search(query, { ...(kinds?.length ? { kinds: kinds as SourceKind[] } : {}), ...(from ? { from } : {}), ...(to ? { to: nextDay(to) } : {}), limit: limit ?? 6, waitMs: VECTOR_WAIT_TOOL_MS });
        return text(formatHits(r.hits, r.vectorError));
      },
    }),
  ];
}

/** MCP 읽기 도구 — 바깥 에이전트(테오 등)도 같은 찾기를(쓰기 없음). 감사 로그는 server.ts 가 도구·개수만 */
export function sourcesMcpTool(search: SourceSearch): McpExtraTool {
  return {
    def: {
      name: "sources_search",
      description:
        "Search all of the user's material in OTTO (overheard conversations, conversation summaries, meeting notes, diary, memos, reading log, shared articles, video write-ups, phone notifications, past OTTO chat) by keywords and meaning (hybrid: Korean bigram full-text + local embeddings, fused with RRF). Returns cited chunks newest-agnostic by relevance. Read-only. Vault items are never included.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to look for (a question is fine)." },
          kinds: { type: "array", items: { type: "string", enum: [...SOURCE_KINDS] }, description: "Filter by kind." },
          from: { type: "string", description: "First day, YYYY-MM-DD." },
          to: { type: "string", description: "Last day (inclusive), YYYY-MM-DD." },
          limit: { type: "integer", minimum: 1, maximum: 20, default: 8 },
        },
        required: ["query"],
        additionalProperties: false,
      },
      annotations: { title: "Search sources", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async run(a) {
      const q = typeof a.query === "string" ? a.query.trim() : "";
      if (!q || q.length > 300) throw new ToolError("query is required (1-300 chars)");
      for (const k of ["from", "to"] as const) if (a[k] !== undefined && !(typeof a[k] === "string" && DAY.test(a[k]))) throw new ToolError(`${k} must be YYYY-MM-DD`);
      const kinds = Array.isArray(a.kinds) ? a.kinds.filter((k): k is SourceKind => (SOURCE_KINDS as readonly string[]).includes(String(k))) : [];
      const limit = typeof a.limit === "number" ? Math.min(20, Math.max(1, Math.floor(a.limit))) : 8;
      const r = await search.search(q, { ...(kinds.length ? { kinds } : {}), ...(typeof a.from === "string" ? { from: a.from } : {}), ...(typeof a.to === "string" ? { to: nextDay(a.to) } : {}), limit, waitMs: VECTOR_WAIT_TOOL_MS });
      const hits = r.hits.map((h): Json => ({ kind: h.kind, ref: h.ref, title: h.title, at: h.at, ...(h.url ? { url: h.url } : {}), text: h.text, via: h.via }));
      return { data: { hits, ...(r.vectorError ? { keywordOnly: true } : {}) }, count: hits.length };
    },
  };
}

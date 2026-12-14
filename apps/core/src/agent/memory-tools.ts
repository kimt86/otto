// 기억 도구 묶음(레지스트리 묶음 "memory" — agent 모듈이 등록한다). 쓰기는 모두 감사 로그 + 이벤트로 남긴다.
// i18n-ignore-file — 도구 설명·도구 결과(모델이 읽는 글) — 지시문 정책대로 한국어
// 모모 memory-tools 는 SDK 서버를 직접 만들었다. OTTO 는 레지스트리 도구(read·direct)로 내고, 서버는 runtime 이 레지스트리에서 만든다.
//   - 핵심 기억 파일(memory_list/read/append/write/delete): data/memory/*.md — 늘 시스템 지시에 들어간다(L0, 작게).
//   - 사실 기록(memory_remember/update_fact/close_fact/forget_fact/search): DB — 찾아서 쓴다(L3).
//   - history_on: 그날의 대화 원문(한국 날짜).
// 기억 쓰기는 OTTO 자신의 것이라 승인 카드 없이 바로(kind direct, 모모와 같음).
import { zonedMs } from "@otto/shared/tz";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import type { MemoryStore } from "../memory/store.ts";
import { FACT_KINDS, OWNER, type FactMemory } from "../memory/facts.ts";
import { transcript } from "../otto/line.ts";
import { fail, ottoTool, text, type OttoTool } from "./registry.ts";

export const MEMORY_GROUP = "memory";

const nameSchema = z.string().describe("메모리 파일 이름. 소문자·숫자·하이픈 (예: profile, preferences, people, projects)");
/** 모델에게 보이는 「누가 한 말」 — me 는 DB 에 OWNER 로 적는다(모모 표 기본값 그대로) */
const SAID = ["me", "other", "unknown"] as const;

export function memoryTools(store: MemoryStore, repo: Repo, bus: EventBus, facts?: FactMemory): OttoTool[] {
  const record = (threadId: string, action: string, name: string, detail: Record<string, unknown>) => {
    repo.audit("agent", action, `memory:${name}`, { threadId, ...detail });
    bus.publish("memory.updated", { name, action });
  };

  return [
    ottoTool({ kind: "read", name: "memory_list", description: "핵심 기억 파일(늘 시스템 지시에 들어가는 것) 목록을 본다.", input: {}, run: async () => text(store.list().join("\n") || "(비어 있음)") }),
    ottoTool({ kind: "read", name: "memory_read", description: "핵심 기억 파일 하나를 읽는다.", input: { name: nameSchema }, run: async ({ name }) => text(store.read(name) ?? `(${name} 없음)`) }),
    ottoTool({
      kind: "direct",
      name: "memory_append",
      description: "핵심 기억 파일 끝에 한 줄 덧붙인다. 사용자 자신·가장 가까운 사람·말씨와 형식 선호·늘 지킬 규칙처럼 매번 알아야 하는 것만. 나머지 사실은 memory_remember.",
      input: { name: nameSchema, entry: z.string().min(1).describe("덧붙일 마크다운. 보통 '- ' 로 시작하는 한 줄") },
      run: async ({ name, entry }, ctx) => {
        store.append(name, entry);
        record(ctx.threadId, "memory.append", name, { entry });
        return text(`${name} 에 기록함`);
      },
    }),
    ottoTool({
      kind: "direct",
      name: "memory_write",
      description: "핵심 기억 파일 전체를 새 내용으로 바꾼다. 낡은 항목을 고치거나 정리할 때만 쓴다. 먼저 memory_read 로 현재 내용을 확인할 것.",
      input: { name: nameSchema, content: z.string().describe("파일 전체 마크다운") },
      run: async ({ name, content }, ctx) => {
        const before = store.read(name);
        store.write(name, content);
        record(ctx.threadId, "memory.write", name, { before, after: content });
        return text(`${name} 을 갱신함`);
      },
    }),
    ottoTool({
      kind: "direct",
      name: "memory_delete",
      description: "핵심 기억 파일 하나를 지운다. 사용자가 분명히 잊으라고 했을 때만.",
      input: { name: nameSchema },
      run: async ({ name }, ctx) => {
        const before = store.read(name);
        const ok = store.delete(name);
        if (ok) record(ctx.threadId, "memory.delete", name, { before });
        return text(ok ? `${name} 삭제함` : `${name} 없음`);
      },
    }),
    ...(facts ? factTools(facts, repo) : []),
  ];
}

function factTools(facts: FactMemory, repo: Repo): OttoTool[] {
  return [
    ottoTool({
      kind: "direct",
      name: "memory_remember",
      description:
        "사실 하나를 기억(사실 기록)한다: 사람·관계·장소·물건·취향·계획·약속·사건·프로젝트처럼 나중에 다시 쓸 것. 한 사실 = 한 문장, 날짜는 절대 날짜로. 늘 알아야 하는 핵심은 memory_append. 같은 사실이 이미 있으면(<recalled> 나 memory_search) 새로 쓰지 말고 memory_update_fact.",
      input: {
        kind: z.enum(FACT_KINDS).describe("person(사람·관계) preference(취향) plan(계획·약속·할 일) event(있었던 일) project(일·프로젝트) place(장소) thing(물건·서비스) other"),
        subject: z.string().max(80).describe("누구·무엇에 대한 사실인지(예: 엄마, 동료 이름, 프로젝트 이름). 없으면 빈 칸"),
        text: z.string().min(1).max(500).describe("사실 한 문장"),
        said_by: z.enum(SAID).optional().describe("누가 한 말인가: me(사용자, 기본) / other(다른 사람이 한 말 — 안경 자막 등) / unknown"),
      },
      run: async ({ kind, subject, text: body, said_by }, ctx) => {
        try {
          const saidBy = !said_by || said_by === "me" ? OWNER : said_by;
          const f = facts.remember({ kind, subject, text: body, saidBy, sourceType: "conversation", sourceId: ctx.threadId }, "otto");
          return text(`사실 ${f.id} 로 기억함`);
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    ottoTool({
      kind: "direct",
      name: "memory_update_fact",
      description: "기억한 사실이 바뀌었을 때(이사·일정 변경 등): 옛 사실은 닫아 두고(남는다) 새 글로 이어 쓴다.",
      input: { fact_id: z.number().int().describe("바꿀 사실 번호(<recalled> 나 memory_search 결과)"), text: z.string().min(1).max(500).describe("새 사실 한 문장"), subject: z.string().max(80).optional() },
      run: async ({ fact_id, text: body, subject }) => {
        try {
          const f = facts.supersede(fact_id, { text: body, ...(subject !== undefined ? { subject } : {}) }, "otto");
          return text(`사실 ${fact_id} 를 닫고 사실 ${f.id} 로 고쳐 씀`);
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    ottoTool({
      kind: "direct",
      name: "memory_close_fact",
      description: "더는 맞지 않는 사실을 닫는다(대신할 새 사실이 없을 때 — 끝난 계획 등). 지우지는 않는다.",
      input: { fact_id: z.number().int() },
      run: async ({ fact_id }) => (facts.close(fact_id, "agent") ? text(`사실 ${fact_id} 닫음`) : fail(`사실 ${fact_id} 이 없거나 이미 닫힘`)),
    }),
    ottoTool({
      kind: "direct",
      name: "memory_forget_fact",
      description: "사실을 정말 지운다. 사용자가 잊으라고 했을 때만.",
      input: { fact_id: z.number().int() },
      run: async ({ fact_id }) => (facts.forget(fact_id, "agent") ? text(`사실 ${fact_id} 지움`) : fail(`사실 ${fact_id} 이 없음`)),
    }),
    ottoTool({
      kind: "read",
      name: "memory_search",
      description: "기억(사실 기록)과 지난 대화 원문에서 찾는다. <recalled> 에 없는 더 예전 일, 확인이 필요한 일에 쓴다. 낱말 몇 개로(예: '엄마 생신', '치과 예약').",
      input: {
        query: z.string().min(1).max(200),
        include_closed: z.boolean().optional().describe("닫힌(지난) 사실도 볼지 — '전에는 어땠지' 같은 때"),
        include_conversation: z.boolean().optional().describe("지난 대화 원문도 찾을지(기본 true)"),
      },
      run: async ({ query, include_closed, include_conversation }) => {
        const fs = facts.searchFacts(query, { includeClosed: !!include_closed, limit: 10 });
        const ds = facts.searchDigests(query, 5);
        // 지난 대화 원문은 모든 대화(기본 + 따로 연 대화)에서 — 장기 기억은 대화마다 나뉘지 않는다
        const ms = include_conversation === false ? [] : facts.searchMessages(null, query, 8);
        const lines: string[] = [];
        if (fs.length) {
          lines.push("사실 기록:");
          for (const h of fs) lines.push(`- [사실 ${h.item.id} · ${h.item.kind}${h.item.subject ? ` · ${h.item.subject}` : ""}${h.item.validTo ? ` · 닫힘 ${h.item.validTo.slice(0, 10)}` : ""}] ${h.item.text}`);
        }
        if (ds.length) {
          lines.push("하루 요약:");
          for (const d of ds) lines.push(`- ${d.day}: ${d.text.replace(/\s+/g, " ").slice(0, 400)}`);
        }
        if (ms.length) {
          lines.push("지난 대화:");
          lines.push(transcript(ms.map((h) => h.item).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)), 400));
        }
        return text(lines.join("\n") || "(찾은 것 없음)");
      },
    }),
    ottoTool({
      kind: "read",
      name: "history_on",
      description: "그날(한국 날짜)의 대화 원문을 본다 — '지난주 화요일에 무슨 얘기 했지' 같은 때. 길면 앞을 줄인다.",
      input: { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD(한국 날짜)") },
      run: async ({ date }) => {
        const from = new Date(zonedMs(date)).toISOString();
        const to = new Date(Date.parse(from) + 86_400_000).toISOString();
        const ms = repo.messagesBetween(null, from, to);
        const digest = repo.getDigest(date);
        if (!ms.length) return text(digest ? `${date} 하루 요약:\n${digest.text}` : `${date} 에는 대화가 없다`);
        let body = transcript(ms, 1000);
        if (digest) body = `하루 요약:\n${digest.text}\n\n대화 원문:\n${body}`;
        if (body.length > 15_000) body = `…(앞부분 줄임)\n${body.slice(-15_000)}`;
        return text(body);
      },
    }),
  ];
}

// 기억 화면 API(docs/MEMORY-DESIGN.md §7): 핵심 기억 파일 보기·고치기, 사실 기록 보기·찾기·고치기·닫기·지우기, 기록 잠깐 멈춤.
// 사용자가 직접 하는 일이라 승인 없이, 모두 감사 로그(memory.* / actor me).
import { Hono } from "hono";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { FACT_KINDS, keywordsFor, OWNER, type FactMemory } from "../memory/facts.ts";
import type { MemoryStore } from "../memory/store.ts";
import type { Consolidator } from "../otto/consolidate.ts";

const FactBody = z.object({ kind: z.enum(FACT_KINDS), subject: z.string().max(80).default(""), text: z.string().trim().min(1).max(500) });
const FactPatch = z.object({ kind: z.enum(FACT_KINDS).optional(), subject: z.string().max(80).optional(), text: z.string().trim().min(1).max(500).optional() });

export function memoryRoutes(repo: Repo, bus: EventBus, facts: FactMemory, store: MemoryStore, consolidator?: Consolidator): Hono {
  const app = new Hono();

  app.get("/memory", (c) =>
    c.json({
      core: store.list().map((name) => ({ name, content: store.read(name) ?? "" })),
      paused: facts.paused,
      facts: repo.listFacts({ limit: 500 }),
      closed: repo.listFacts({ includeClosed: true, limit: 100 }).filter((f) => f.validTo),
      digests: repo.listDigests(14),
      consolidated: (() => {
        try {
          return JSON.parse(repo.getKv("memory.consolidated") ?? "null") as { through: string | null; at: string } | null;
        } catch {
          return null;
        }
      })(),
      coreChars: store.snapshot().length,
    }),
  );

  /** 지금 정리(사용자가 기억 화면에서) — 하루 요약·사실 정리·날짜 지난 계획·작업 기억 */
  app.post("/memory/consolidate", async (c) => {
    if (!consolidator) return c.json({ error: "unavailable" }, 503);
    repo.audit("me", "memory.consolidate.manual", "memory", {});
    const out = await consolidator.run("manual");
    return c.json({ ok: !!out, outcome: out });
  });

  /** ?q= 찾기(없으면 최근 것), ?closed=1 닫힌 것도 */
  app.get("/memory/facts", (c) => {
    const q = c.req.query("q")?.trim();
    const closed = c.req.query("closed") === "1";
    if (!q) return c.json({ facts: repo.listFacts({ includeClosed: closed, limit: 500 }) });
    return c.json({ facts: facts.searchFacts(q, { includeClosed: closed, limit: 100 }).map((h) => h.item) });
  });

  app.post("/memory/facts", async (c) => {
    const b = FactBody.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: "bad_request" }, 400);
    return c.json({ fact: facts.remember({ ...b.data, saidBy: OWNER, sourceType: "manual" }, "me") }, 201);
  });

  app.patch("/memory/facts/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const b = FactPatch.safeParse(await c.req.json().catch(() => null));
    const f = repo.getFact(id);
    if (!b.success || !f) return c.json({ error: b.success ? "not_found" : "bad_request" }, b.success ? 404 : 400);
    const next = { kind: b.data.kind ?? f.kind, subject: b.data.subject ?? f.subject, text: b.data.text ?? f.text };
    repo.editFact(id, { ...next, keywords: keywordsFor(next.subject, next.text) });
    repo.audit("me", "memory.fact.edited", `fact:${id}`, { before: f.text, after: next.text });
    bus.publish("memory.updated", { action: "fact.edited", id });
    return c.json({ fact: repo.getFact(id) });
  });

  app.post("/memory/facts/:id/close", (c) => (facts.close(Number(c.req.param("id")), "me") ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404)));
  app.delete("/memory/facts/:id", (c) => (facts.forget(Number(c.req.param("id")), "me") ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404)));

  /** 핵심 기억 파일 고치기(사용자가 화면에서) */
  app.put("/memory/core/:name", async (c) => {
    const name = c.req.param("name");
    const b = (await c.req.json().catch(() => null)) as { content?: unknown } | null;
    if (typeof b?.content !== "string" || b.content.length > 20_000) return c.json({ error: "bad_request" }, 400);
    let before: string | undefined;
    try {
      before = store.read(name);
      store.write(name, b.content);
    } catch {
      return c.json({ error: "bad_name" }, 400);
    }
    repo.audit("me", "memory.write", `memory:${name}`, { before, after: b.content });
    bus.publish("memory.updated", { name, action: "memory.write" });
    return c.json({ ok: true });
  });

  app.post("/memory/pause", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { paused?: unknown } | null;
    if (typeof b?.paused !== "boolean") return c.json({ error: "bad_request" }, 400);
    facts.setPaused(b.paused, "me");
    return c.json({ ok: true, paused: facts.paused });
  });

  return app;
}

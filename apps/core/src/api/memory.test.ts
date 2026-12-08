import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { FactMemory } from "../memory/facts.ts";
import { MemoryStore } from "../memory/store.ts";
import { memoryRoutes } from "./memory.ts";

describe("기억 화면 API", () => {
  it("사실 더하기·두 글자로 찾기·고치기·닫기·지우기, 핵심 기억 고치기, 기록 멈춤 — 모두 감사 로그", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-mapi-"));
    const repo = new Repo(openDb(path.join(dir, "otto.db")));
    const bus = new EventBus(repo);
    const facts = new FactMemory(repo, bus);
    const store = new MemoryStore(path.join(dir, "memory"));
    const app = memoryRoutes(repo, bus, facts, store);
    const j = (method: string, body?: unknown) => ({ method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });

    const add = await app.request("/memory/facts", j("POST", { kind: "person", subject: "엄마", text: "엄마 생신은 11월 3일" }));
    expect(add.status).toBe(201);
    const { fact } = (await add.json()) as { fact: { id: number } };
    const found = (await (await app.request(`/memory/facts?q=${encodeURIComponent("엄마")}`)).json()) as { facts: { id: number }[] };
    expect(found.facts.map((f) => f.id)).toEqual([fact.id]);

    expect((await app.request(`/memory/facts/${fact.id}`, j("PATCH", { text: "엄마 생신은 음력 11월 3일" }))).status).toBe(200);
    expect(repo.getFact(fact.id)!.text).toBe("엄마 생신은 음력 11월 3일");
    expect(repo.getFact(fact.id)!.keywords).toContain("음력");
    expect((await app.request(`/memory/facts/${fact.id}/close`, j("POST"))).status).toBe(200);
    expect(repo.getFact(fact.id)!.validTo).not.toBeNull();
    expect((await app.request(`/memory/facts/${fact.id}`, j("DELETE"))).status).toBe(200);
    expect(repo.getFact(fact.id)).toBeUndefined();

    expect((await app.request("/memory/core/profile", j("PUT", { content: "- 부산 산다" }))).status).toBe(200);
    expect(store.read("profile")).toContain("부산");
    expect((await app.request("/memory/core/../x", j("PUT", { content: "x" }))).status).not.toBe(200);
    expect((await app.request("/memory/pause", j("POST", { paused: true }))).status).toBe(200);
    expect(facts.paused).toBe(true);
    const all = (await (await app.request("/memory")).json()) as { paused: boolean; core: { name: string }[] };
    expect(all).toMatchObject({ paused: true, core: [{ name: "profile" }] });
    expect(repo.listAudit().map((a) => a.action)).toEqual(expect.arrayContaining(["memory.fact.added", "memory.fact.edited", "memory.fact.closed", "memory.fact.deleted", "memory.write", "memory.paused"]));
  });
});

import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "./db.ts";
import { Repo } from "./repo.ts";

let repo: Repo;
beforeEach(() => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  repo = new Repo(db);
});

describe("repo 기본 읽기·쓰기", () => {
  it("대화 만들기·제목·목록·지우기(보관)", () => {
    const t = repo.createThread("첫 대화");
    expect(repo.getThread(t.id)?.title).toBe("첫 대화");
    repo.setThreadTitle(t.id, "바뀐 제목");
    expect(repo.listThreads().map((x) => x.title)).toEqual(["바뀐 제목"]);
    repo.archiveThread(t.id);
    expect(repo.listThreads()).toEqual([]);
    expect(repo.getThread(t.id)).toBeDefined();
  });

  it("메시지를 쓰고 순서대로 읽는다", () => {
    const t = repo.createThread();
    repo.addMessage({ threadId: t.id, role: "user", content: "안녕", status: "complete", model: null, meta: null } as never);
    repo.addMessage({ threadId: t.id, role: "assistant", content: "네", status: "complete", model: "chat", meta: null } as never);
    const ms = repo.listMessages(t.id);
    expect(ms.map((m) => [m.role, m.content])).toEqual([
      ["user", "안녕"],
      ["assistant", "네"],
    ]);
    expect(repo.getMessage(ms[0]!.id)?.content).toBe("안녕");
  });

  it("kv 쓰고 읽기·덮어쓰기", () => {
    expect(repo.getKv("k")).toBeUndefined();
    repo.setKv("k", "1");
    repo.setKv("k", "2");
    expect(repo.getKv("k")).toBe("2");
  });

  it("감사 로그를 남기고 최신 순으로 읽는다", () => {
    repo.audit("test", "a.one", "t1", { n: 1 });
    repo.audit("test", "a.two", "t2", { n: 2 });
    const l = repo.listAudit();
    expect(l.map((e) => e.action)).toEqual(["a.two", "a.one"]);
    expect(l[0]!.detail).toEqual({ n: 2 });
  });
});

// 말 찾기(O-69): 찾기 창이 하나의 OTTO 대화 안을 찾는다 — GET /otto/search?q=
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { OttoLine } from "../otto/line.ts";
import { ottoRoutes, SNIPPET, snippetAround } from "./otto.ts";

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-search-"));
  const repo = new Repo(openDb(path.join(dir, "otto.db")));
  const bus = new EventBus(repo);
  const line = new OttoLine({ repo, bus, ask: null, promptHash: "h", backupDir: path.join(dir, "backups") });
  const app = ottoRoutes(repo, { isBusy: () => false } as never, line);
  return { repo, line, app };
}

type Hit = { id: string; threadId: string; role: string; createdAt: string; text: string; main: boolean };

describe("말 찾기", () => {
  it("하나의 대화와 따로 연 대화의 말을 최근 것부터 찾고, main 으로 가른다. 지운 대화·%_ 글자는 그대로", async () => {
    const { repo, line, app } = setup();
    const said = (threadId: string, role: "user" | "assistant", content: string) => repo.addMessage({ threadId, role, content, status: "complete", model: null, meta: null });
    said(line.threadId, "user", "치과 예약 언제였지?");
    said(line.threadId, "assistant", "**치과**는 내일 15:00 이에요.");
    const side = repo.createThread("따로");
    said(side.id, "user", "치과 가기 싫다");
    const gone = repo.createThread("지움");
    said(gone.id, "user", "치과 지운 대화");
    repo.archiveThread(gone.id);
    said(line.threadId, "user", "100% 확신해");

    const r = await app.request("/otto/search?q=치과");
    const { hits } = (await r.json()) as { hits: Hit[] };
    expect(hits.map((h) => h.text)).toEqual(["치과 가기 싫다", "치과는 내일 15:00 이에요.", "치과 예약 언제였지?"]);
    expect(hits.map((h) => h.main)).toEqual([false, true, true]);
    expect(hits[0]!.threadId).toBe(side.id);

    const pct = (await (await app.request(`/otto/search?q=${encodeURIComponent("0%")}`)).json()) as { hits: Hit[] };
    expect(pct.hits.map((h) => h.text)).toEqual(["100% 확신해"]);
    const under = (await (await app.request("/otto/search?q=_")).json()) as { hits: Hit[] };
    expect(under.hits).toEqual([]);
    expect((await app.request("/otto/search?q=%20")).status).toBe(400);
  });

  it("둘레 글: 찾은 말이 가운데 오게 자르고 잘린 쪽은 「…」", () => {
    const long = `${"가".repeat(100)}바늘${"나".repeat(100)}`;
    const s = snippetAround(long, "바늘");
    expect(s).toContain("바늘");
    expect(s.startsWith("…") && s.endsWith("…")).toBe(true);
    expect(s.length).toBeLessThanOrEqual(SNIPPET + 2);
    expect(snippetAround("짧은 글\n\n둘째 줄", "둘째")).toBe("짧은 글 둘째 줄");
  });
});

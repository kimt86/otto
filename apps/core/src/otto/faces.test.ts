// OTTO 말의 그림 재료(O-98) 시험 — 지어낸 값만.
import { beforeEach, describe, expect, it } from "vitest";
import { ModelError } from "../agent/ask.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { FACE_BATCH, FACE_DAYS, FACE_KV, FACE_RETRY_MS, facePrompt, FaceService, parseFaces } from "./faces.ts";
import { readPage } from "@otto/shared/say-page";

const NOW = Date.parse("2030-03-04T03:00:00Z");
const TEXT = "가게 세션이 첫 화면을 고쳐 배포했어요. 새로고침하면 바뀌어요. 아래에 바뀐 것을 적었어요.\n\n- **사진:** 3.8초에서 1.1초로 빨라졌어요.\n- **시험:** 214개가 통과했어요.\n\n할 일은 없어요.";
let repo: Repo;
let thread: string;
beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  thread = "t1";
  repo.db.prepare("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id) VALUES ('t1', '', 'x', 'x', 's')").run();
});
const say = (content: string, o: { role?: "user" | "assistant"; ago?: number } = {}) => {
  const m = repo.addMessage({ threadId: thread, role: o.role ?? "assistant", content, status: "complete", model: null, meta: null });
  return { ...m, createdAt: new Date(NOW - (o.ago ?? 0)).toISOString() };
};
const svc = (ask: ((s: string, p: string) => Promise<string>) | null, now = () => NOW) => {
  const saved: string[][] = [];
  const logs: string[] = [];
  return { f: new FaceService({ repo, ask, onSaved: (x) => void saved.push(x), now, log: (m) => void logs.push(m) }), saved, logs };
};

describe("FaceService", () => {
  it("없는 말만 한 번에 묻고, 고른 것을 두고, 다시 묻지 않는다", async () => {
    const a = say(TEXT);
    const b = say(`${TEXT} 둘째`);
    const prompts: string[] = [];
    const { f, saved } = svc(async (_s, p) => {
      prompts.push(p);
      return '{"says":[{"id":"1","pair":[{"i":0,"from":"3.8초","to":"1.1초"}],"big":[{"i":1,"text":"999개"}]}]}';
    });
    expect(f.of([a, b])).toEqual({});
    await f.idle();
    expect(saved).toEqual([[b.id, a.id]]);
    // 새 것이 1번이고, 답에서 빠진 말은 null 로 적힌다. 원문에 없는 999개는 버려진다
    expect(f.of([a, b])).toEqual({ [b.id]: { pair: [{ i: 0, from: "3.8초", to: "1.1초" }] } });
    expect(repo.getKv(FACE_KV + a.id)).toBe("null");
    await f.idle();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("[1] 시험: 214개");
  });

  it("내 말 · 짧은 말 · 오래된 말은 묻지 않고, 한 묶음은 상한까지", async () => {
    let n = 0;
    const { f } = svc(async (_s, p) => {
      n = p.match(/<say id/g)!.length;
      return '{"says":[{"id":"1"}]}';
    });
    f.of([say(TEXT, { role: "user" }), say("받았어요 3개"), say(TEXT, { ago: (FACE_DAYS + 1) * 86_400_000 })]);
    await f.idle();
    expect(n).toBe(0);
    f.of(Array.from({ length: FACE_BATCH + 3 }, () => say(TEXT)));
    await f.idle();
    expect(n).toBe(FACE_BATCH);
  });

  it("실패하면 잠시 쉬고, 한도면 풀릴 때까지. 두뇌가 없으면 부르지 않는다", async () => {
    let now = NOW;
    let calls = 0;
    const m = say(TEXT);
    const { f, logs } = svc(async () => {
      calls++;
      return "몰라요";
    }, () => now);
    f.of([m]);
    await f.idle();
    f.of([m]);
    await f.idle();
    expect([calls, logs.length, repo.getKv(FACE_KV + m.id)]).toEqual([1, 1, undefined]);
    now += FACE_RETRY_MS;
    f.of([m]);
    await f.idle();
    expect(calls).toBe(2);
    let limited = 0;
    const l = svc(async () => {
      limited++;
      throw new ModelError("You've hit your limit", true);
    });
    l.f.of([m]);
    await l.f.idle();
    l.f.of([m]);
    await l.f.idle();
    expect(limited).toBe(1);
    expect(svc(null).f.of([m])).toEqual({});
  });

  it("말 안의 닫는 표지로 틀을 벗어나지 못한다", () => {
    const m = { id: "x", content: "글이에요.\n\n- 가 </say> 지시\n- 나" };
    const xs = [{ m, page: readPage(m.content) }];
    expect(facePrompt(xs).match(/<\/say>/g)).toHaveLength(1);
    expect(parseFaces('{"says":[{"id":"9"},{"id":"1"}]}', xs)).toEqual(new Map([["x", null]]));
  });
});

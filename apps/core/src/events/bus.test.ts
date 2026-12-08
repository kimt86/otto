import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "./bus.ts";

function make() {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const repo = new Repo(db);
  return { repo, bus: new EventBus(repo) };
}

describe("이벤트 버스", () => {
  it("발행하면 events 에 기록되고 구독자에게 전달된다", () => {
    const { repo, bus } = make();
    const got: unknown[] = [];
    bus.subscribe((e) => got.push(e));
    const e = bus.publish("hello", { a: 1 });
    expect(got).toEqual([e]);
    expect(repo.eventsAfter(0)).toEqual([e]);
    expect(bus.lastId()).toBe(e.id);
  });

  it("구독을 끊으면 더 안 받고, 재전송은 번호 뒤부터", () => {
    const { bus } = make();
    let n = 0;
    const off = bus.subscribe(() => n++);
    const a = bus.publish("x", 1);
    off();
    bus.publish("x", 2);
    expect(n).toBe(1);
    expect(bus.replayAfter(a.id).map((e) => e.data)).toEqual([2]);
  });
});

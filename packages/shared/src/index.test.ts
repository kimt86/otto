import { describe, expect, it } from "vitest";
import { EventEnvelope, IngestSource } from "./index.ts";

describe("shared 스키마", () => {
  it("voice 소스가 예약되어 있다", () => {
    expect(IngestSource.parse("voice")).toBe("voice");
  });

  it("이벤트 타입은 domain.action 형식이어야 한다", () => {
    const base = { id: "e1", ts: "2026-10-15T00:00:00Z", data: null };
    expect(EventEnvelope.safeParse({ ...base, type: "approval.created" }).success).toBe(true);
    expect(EventEnvelope.safeParse({ ...base, type: "ApprovalCreated" }).success).toBe(false);
  });
});

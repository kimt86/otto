// 자동화(O-116) 화면의 셈: 주소, 그리고 「확인」 수가 맡은 단계의 자동화에만 붙는지.
import { describe, expect, it } from "vitest";
import type { Automations } from "./api.ts";
import { autoWaiting } from "./errands-auto.tsx";
import { tasksRoute } from "./tasks-nav.ts";

const m = (stage: string, step: "post" | "cancel" | "refund" | null, over = false) => ({ stage, step, over }) as Automations["meetups"][number];
const data = (meetups: Automations["meetups"]) => ({ meetups, coach: [{ status: "open" }, { status: "done" }] }) as Automations;

describe("자동화 화면", () => {
  it("주소를 가르고, 모르는 이름은 첫 자동화로 연다", () => {
    expect(tasksRoute(["auto", "coach"])).toEqual({ auto: "coach" });
    expect(tasksRoute(["auto"])).toEqual({ auto: "meetup" });
    expect(tasksRoute(["auto", "x"])).toEqual({ auto: "meetup" });
  });
  it("실패한 환불은 「인원 확인과 취소」에, 등록 카드는 「모임 등록」에만 센다. 지난 모임은 세지 않는다", () => {
    const d = data([m("asking", "post"), m("failed", "refund"), m("cancel_asking", "cancel"), m("failed", "cancel", true), m("posted", "post")]);
    expect(autoWaiting(d, "meetup")).toBe(1);
    expect(autoWaiting(d, "cancel")).toBe(2);
    expect(autoWaiting(d, "coach")).toBe(1);
  });
});

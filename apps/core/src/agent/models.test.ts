// 모델 등급 라우터(U04)
import { describe, expect, it } from "vitest";
import { loadConfig } from "../config.ts";
import { modelFor, TASK_TIERS, tierFor } from "./models.ts";

describe("모델 등급 라우터", () => {
  it("일 → 등급(모모에서 쓰던 값): 대화·작업 기억·정리는 chat, 짧은 판단은 light, 긴 글은 heavy", () => {
    expect(tierFor("chat")).toBe("chat");
    expect(tierFor("working")).toBe("chat");
    expect(tierFor("consolidate")).toBe("chat");
    expect(tierFor("classify")).toBe("light");
    expect(tierFor("write")).toBe("heavy");
    for (const t of Object.values(TASK_TIERS)) expect(["light", "chat", "heavy"]).toContain(t);
  });

  it("등급 → 실제 모델 이름은 config(OTTO_MODEL_*)가 정한다. 등급 이름을 바로 줘도 된다", () => {
    const cfg = loadConfig({ OTTO_MODEL_LIGHT: "m-light", OTTO_MODEL_CHAT: "m-chat", OTTO_MODEL_HEAVY: "m-heavy" });
    expect(modelFor(cfg, "classify")).toBe("m-light");
    expect(modelFor(cfg, "coach")).toBe("m-chat");
    expect(modelFor(cfg, "write")).toBe("m-heavy");
    expect(modelFor(cfg, "heavy")).toBe("m-heavy");
    expect(modelFor(loadConfig({}), "chat")).toBe("sonnet");
  });
});

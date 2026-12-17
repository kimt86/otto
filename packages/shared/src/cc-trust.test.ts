import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isTrustScreen, sameTrustPath, TRUST_ACCEPT_KEY, trustAcceptKeys, TRUST_WAIT_MS, trustScreenPath } from "./cc-trust.ts";
import { CAP_TRUST, CoreToRelay, RELAY_CAPS, RelayToCore, TrustAskSchema as TrustAsk } from "./relay.ts";

const fx = (n: string) => readFileSync(new URL(`./fixtures/cc-trust/${n}`, import.meta.url), "utf8");
const MASKED = "/private/tmp/claude-501/-Users-tkuser-Projects-momo/00000000-0000-4000-8000-000000000000/scratchpad/trustcap";

const ask = {
  id: "abcdefgh1234",
  cwd: "/Users/a/Projects/new",
  pane: "w1:p9",
  expiresAt: "2026-10-26T07:20:00.000Z",
  spots: [{ dir: "/Users/a/Projects/new", settings: [], hooks: [], mcpServers: null, unreadable: [], commands: 0, agents: 0, skills: 0, claudeMd: null }],
};

describe("신뢰 화면(Claude Code 2.1.310 견본)", () => {
  it("견본 두 개 모두 신뢰 질문이고, 끊긴 경로를 이어 읽는다", () => {
    for (const n of ["plain", "risky"]) {
      const t = fx(`${n}.screen.txt`);
      expect(isTrustScreen(t)).toBe(true);
      expect(isTrustScreen(fx(`${n}.screen.ansi`))).toBe(true);
      expect(trustScreenPath(t)).toBe(`${MASKED}/${n}`);
      // 처음 고른 줄은 No(Enter 는 끝냄) — 수락은 ↓ 로 Yes 줄에 옮긴 뒤 Enter
      expect(t).toMatch(/❯ No, exit\n\s+Yes, I trust this folder/);
      expect(trustAcceptKeys(t)).toEqual(["down", "enter"]);
    }
    expect(TRUST_ACCEPT_KEY).toBe("down+enter");
    expect(trustAcceptKeys("  No, exit\n❯ Yes, I trust this folder")).toEqual(["enter"]);
    expect(trustAcceptKeys("고른 줄 없음")).toBeNull();
    expect(TRUST_WAIT_MS).toBe(600_000);
  });

  it("신뢰 화면이 아니면 경로도 없다", () => {
    expect(isTrustScreen("❯ \n  ⏵⏵ auto mode on")).toBe(false);
    expect(trustScreenPath("❯ \n  ⏵⏵ auto mode on")).toBe(null);
    expect(trustScreenPath(" Accessing workspace:\n\n not-a-path\n")).toBe(null);
  });

  it("경로 견주기: ~ 는 홈, 공백·끝 / 는 무시, 다른 폴더는 다름", () => {
    expect(sameTrustPath("~/Projects/new", ["/Users/a/Projects/new"], "/Users/a")).toBe(true);
    expect(sameTrustPath("/Users/a/Projects/new", ["/Users/a/Projects/new/"], "/Users/a")).toBe(true);
    expect(sameTrustPath("/Users/a/Pro jects/new", ["/Users/a/Pro jects/new"], "/Users/a")).toBe(true);
    expect(sameTrustPath("/Users/a/Projects/other", ["/Users/a/Projects/new"], "/Users/a")).toBe(false);
    expect(sameTrustPath("/Users/a/Projects/new-2", ["/Users/a/Projects/new"], "/Users/a")).toBe(false);
  });
});

describe("프로토콜(caps cc.trust)", () => {
  it("relay hello caps 에 cc.trust", () => {
    expect(CAP_TRUST).toBe("cc.trust");
    expect(RELAY_CAPS).toContain(CAP_TRUST);
    expect(RELAY_CAPS.length).toBeLessThanOrEqual(40);
  });

  it("session.start.result 의 trust(선택), session.trust·session.trust.result 모양", () => {
    const r = RelayToCore.parse({ t: "session.start.result", cmdId: "c1", ok: false, error: "신뢰 질문", trust: ask });
    expect(r).toMatchObject({ trust: ask });
    expect(TrustAsk.safeParse({ ...ask, spots: [] }).success).toBe(false);
    expect(TrustAsk.safeParse({ ...ask, cwd: "rel" }).success).toBe(false);
    expect(CoreToRelay.parse({ t: "session.trust", cmdId: "c2", trustId: ask.id, accept: true })).toMatchObject({ accept: true });
    expect(CoreToRelay.safeParse({ t: "session.trust", cmdId: "c2", trustId: "x", accept: true }).success).toBe(false);
    for (const outcome of ["accepted", "declined", "mismatch", "gone"]) expect(RelayToCore.parse({ t: "session.trust.result", cmdId: "c3", ok: outcome === "accepted" || outcome === "declined", outcome })).toMatchObject({ outcome });
    expect(RelayToCore.safeParse({ t: "session.trust.result", cmdId: "c3", ok: true, outcome: "maybe" }).success).toBe(false);
  });

  it("trust 에는 화면 원문 칸이 없다 — 모르는 필드(screen)는 버려진다", () => {
    const r = RelayToCore.parse({ t: "session.start.result", cmdId: "c1", ok: false, error: "x", trust: { ...ask, screen: "Quick safety check" } }) as { trust?: Record<string, unknown> };
    expect(r.trust).not.toHaveProperty("screen");
  });
});

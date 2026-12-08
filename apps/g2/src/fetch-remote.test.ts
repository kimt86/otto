import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { deps, fetchText } from "./fetch-remote.ts";

const real = deps.fetch;
afterEach(() => (deps.fetch = real));
const sha = (x: string) => createHash("sha256").update(x).digest("hex");
const H = { authorization: "Bearer tok", "x-momo-device": "g2-dev" };
const ok = (t: string) => new Response(t, { status: 200 });
const abortErr = () => Object.assign(new Error("Fetch is aborted"), { name: "AbortError" });

describe("껍데기 서버 판 받기 — POST → 머리 GET → 시각 증명 GET(0.4.1)", () => {
  it("POST text/plain 본문에 기기·열쇠(주소에 열쇠 없음)", async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    deps.fetch = async (u, i) => (seen.push({ url: String(u), init: i }), ok("meta"));
    const r = await fetchText("https://x.test/g2/app/remote.json?t=1", H, 3000);
    expect(r).toMatchObject({ status: 200, text: "meta", how: "post" });
    expect(seen[0]!.init?.method).toBe("POST");
    expect((seen[0]!.init?.headers as Record<string, string>)["content-type"]).toBe("text/plain");
    expect(JSON.parse(String(seen[0]!.init?.body))).toEqual({ d: "g2-dev", k: "tok" });
    expect(seen[0]!.url).not.toContain("tok");
  });

  it("POST 가 끊기면 머리 GET, 그것도 끊기면 시각 증명 GET(p = sha256(sha256(열쇠):ts)) — 어떤 길로 됐는지 how 에", async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    deps.fetch = async (u, i) => {
      seen.push({ url: String(u), init: i });
      if (i?.method === "POST" || (i?.headers as Record<string, string> | undefined)?.authorization) throw abortErr();
      return ok("meta");
    };
    const r = await fetchText("https://x.test/g2/app/remote.json?t=1", H, 3000);
    expect(r.status).toBe(200);
    expect(r.how).toMatch(/^proof \(post AbortError:Fetch is aborted \d+ms; get AbortError:Fetch is aborted \d+ms\)$/);
    const u = new URL(seen[2]!.url);
    const ts = u.searchParams.get("ts")!;
    expect(u.searchParams.get("d")).toBe("g2-dev");
    expect(u.searchParams.get("p")).toBe(sha(`${sha("tok")}:${ts}`));
    expect(seen[2]!.url).not.toContain("tok");
    expect(seen[2]!.init?.headers).toBeUndefined();
  });

  it("셋 다 끊기면 이유를 이어 붙여 던진다, 시간 넘김은 「timeout」으로", async () => {
    deps.fetch = async () => {
      throw new TypeError("Load failed");
    };
    await expect(fetchText("https://x.test/a", H, 3000)).rejects.toThrow(/post TypeError:Load failed .*; get TypeError:Load failed .*; proof TypeError:Load failed/);
    deps.fetch = (_u, i) =>
      new Promise((_r, no) => i?.signal?.addEventListener("abort", () => no(abortErr())));
    await expect(fetchText("https://x.test/a", H, 200)).rejects.toThrow(/post Error:timeout 200ms/);
  });
});

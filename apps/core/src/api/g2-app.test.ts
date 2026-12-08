// machine 리스너 /g2/app/*(G2 서버 판)·/g2/probe.* — 모모 apps.test 의 해당 시험을 옮김(U14b, 모듈 g2 의 machine routes)
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createMachineApp } from "../apps.ts";
import { g2AppRoutes, g2ProbeRoutes } from "./g2-app.ts";

describe("machine /g2/probe", () => {
  it("machine /g2/probe.js·mjs — G2 원격 코드 시험용 몇 줄(CORS 열림, 캐시 안 함, k 는 소문자만)", async () => {
    const m = g2ProbeRoutes();
    const js = await m.request("/g2/probe.js?k=tag");
    expect(js.status).toBe(200);
    expect(js.headers.get("access-control-allow-origin")).toBe("*");
    expect(js.headers.get("cache-control")).toBe("no-store");
    expect(js.headers.get("content-type")).toContain("javascript");
    expect(await js.text()).toBe('(globalThis.__momoProbe=globalThis.__momoProbe||[]).push("tag");\n');
    expect(await (await m.request("/g2/probe.js?k=%22);alert(1)//")).text()).toContain('push("x")');
    expect(await (await m.request("/g2/probe.mjs")).text()).toBe('export default "mjs";\n');
  });
});

describe("machine /g2/app/* — G2 서버 판(껍데기 0.4.0~, 기준 K6)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-g2remote-"));
  writeFileSync(path.join(dir, "remote.json"), '{"sha":"abc"}');
  writeFileSync(path.join(dir, "app.js"), "export {};");
  const m = g2AppRoutes({ dir, auth: (d, t) => d === "g2-dev" && t === "tok" });
  const ok = { authorization: "Bearer tok", "x-momo-device": "g2-dev" };

  it("맞는 기기·토큰이면 200(CORS *, no-store, 형식), 아니면 401", async () => {
    const r = await m.request("/g2/app/remote.json?t=1", { headers: ok });
    expect(r.status).toBe(200);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(await r.text()).toBe('{"sha":"abc"}');
    const js = await m.request("/g2/app/app.js?sha=abc", { headers: ok });
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("javascript");
    for (const h of [{}, { authorization: "Bearer bad", "x-momo-device": "g2-dev" }, { authorization: "Bearer tok" }, { authorization: "tok", "x-momo-device": "g2-dev" }]) {
      const no = await m.request("/g2/app/app.js", { headers: h });
      expect(no.status).toBe(401);
      expect(no.headers.get("access-control-allow-origin")).toBe("*");
    }
  });

  it("OPTIONS 는 204 와 허용 머리, 모르는 파일·없는 파일은 404, 다른 경로로 빠져나가지 않음", async () => {
    const pre = await m.request("/g2/app/app.js", { method: "OPTIONS" });
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-headers")).toBe("authorization, x-momo-device, x-otto-device");
    expect(pre.headers.get("access-control-allow-methods")).toContain("GET");
    expect((await m.request("/g2/app/version.json", { headers: ok })).status).toBe(404);
    expect((await m.request("/g2/app/..%2Fremote.json", { headers: ok })).status).toBe(404);
    const empty = g2AppRoutes({ dir: path.join(dir, "none"), auth: () => true });
    expect((await empty.request("/g2/app/remote.json", { headers: ok })).status).toBe(404);
  });

  it("0.4.1 POST text/plain 본문 {d,k}·GET 시각 증명 ?d&ts&p 도 받고, 틀리면 401 — 요청마다 한 줄 기록", async () => {
    const logs: string[] = [];
    const m2 = g2AppRoutes({ dir, auth: (d, t) => d === "g2-dev" && t === "tok", proof: (d, ts, p) => d === "g2-dev" && ts === 5 && p === "pp", log: (l) => void logs.push(l) });
    const post = await m2.request("/g2/app/remote.json", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ d: "g2-dev", k: "tok" }) });
    expect(post.status).toBe(200);
    expect(post.headers.get("access-control-allow-origin")).toBe("*");
    expect(await post.text()).toBe('{"sha":"abc"}');
    for (const body of [JSON.stringify({ d: "g2-dev", k: "bad" }), "not json", JSON.stringify({ d: "g2-dev", k: "tok", pad: "x".repeat(3000) })])
      expect((await m2.request("/g2/app/app.js", { method: "POST", headers: { "content-type": "text/plain" }, body })).status).toBe(401);
    expect((await m2.request("/g2/app/app.js?sha=abc&d=g2-dev&ts=5&p=pp")).status).toBe(200);
    expect((await m2.request("/g2/app/app.js?d=g2-dev&ts=6&p=pp")).status).toBe(401);
    // proof 를 안 준 앱은 증명 길이 닫혀 있다
    expect((await m.request("/g2/app/app.js?d=g2-dev&ts=5&p=pp")).status).toBe(401);
    expect((await m2.request("/g2/app/app.js", { method: "OPTIONS" })).headers.get("access-control-allow-methods")).toContain("POST");
    expect(logs.filter((l) => / post remote\.json 200 g2-dev/.test(l)).length).toBe(1);
    expect(logs.some((l) => / proof app\.js 200/.test(l))).toBe(true);
    expect(logs.some((l) => /OPTIONS/.test(l))).toBe(true);
    expect(logs.join("\n")).not.toContain("tok");
  });

  it("모듈이 붙이지 않은 machine 앱에는 /g2/app/* 가 없다", async () => {
    expect((await createMachineApp().request("/g2/app/remote.json", { headers: ok })).status).toBe(404);
  });
  it("새 머리 x-otto-device 도 같은 뜻으로 받는다", async () => {
    expect((await m.request("/g2/app/remote.json", { headers: { authorization: "Bearer tok", "x-otto-device": "g2-dev" } })).status).toBe(200);
  });
});

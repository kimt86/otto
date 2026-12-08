import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { g2Routes } from "../api/g2.ts";
import { G2Service } from "./service.ts";
import { NAME_MAX, VoiceSamples } from "./voices.ts";

function dir() {
  const d = mkdtempSync(path.join(tmpdir(), "otto-voice-"));
  mkdirSync(path.join(d, "voice", "samples"), { recursive: true });
  const s = (id: string, group: string) => ({ id, group, groupSize: 10, at: 1, dur: 3.5, text: "말" });
  writeFileSync(path.join(d, "voice", "samples.json"), JSON.stringify({ samples: [s("v001", "g1"), s("v002", "g1"), s("v003", "etc"), { id: "../x" }] }));
  writeFileSync(path.join(d, "voice", "samples", "v001.wav"), Buffer.from("RIFF"));
  return d;
}

describe("VoiceSamples", () => {
  it("샘플 목록(번호 모양만), 이름 붙이기·지우기, 많이 쓴 이름 차례, 없는 번호는 false", () => {
    const v = new VoiceSamples(dir());
    expect(v.view().samples.map((s) => [s.id, s.name])).toEqual([["v001", null], ["v002", null], ["v003", null]]);
    expect(v.setName("v001", " 사용자 ")).toBe(true);
    expect(v.setName("v002", "사용자")).toBe(true);
    expect(v.setName("v003", "엄마")).toBe(true);
    expect(v.view().names).toEqual(["사용자", "엄마"]);
    expect(v.setName("v003", null)).toBe(true);
    expect(v.view().samples.find((s) => s.id === "v003")!.name).toBeNull();
    expect(v.setName("v009", "x")).toBe(false);
    expect(v.setName("../x", "x")).toBe(false);
    v.setName("v001", "가".repeat(40));
    expect(v.view().samples[0]!.name).toHaveLength(NAME_MAX);
    expect(v.audioPath("v001")).toMatch(/v001\.wav$/);
    expect(v.audioPath("v002")).toBeNull();
    expect(v.audioPath("../../etc")).toBeNull();
  });

  it("자료가 없으면 빈 목록", () => {
    expect(new VoiceSamples(mkdtempSync(path.join(tmpdir(), "otto-voice-"))).view()).toEqual({ samples: [], names: [] });
  });
});

describe("API /g2/voices", () => {
  it("목록·소리·이름 붙이기, 잘못된 몸·없는 번호는 400·404", async () => {
    const repo = new Repo(openDb(":memory:"));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir() });
    const app = g2Routes(g2);
    expect(((await (await app.request("/g2/voices")).json()) as { samples: unknown[] }).samples).toHaveLength(3);
    const a = await app.request("/g2/voices/v001/audio");
    expect(a.status).toBe(200);
    expect(a.headers.get("content-type")).toBe("audio/wav");
    expect((await app.request("/g2/voices/v002/audio")).status).toBe(404);
    const put = (id: string, body: unknown) => app.request(`/g2/voices/${id}`, { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    expect((await put("v001", { name: "사용자" })).status).toBe(200);
    expect((await put("v001", { name: 3 })).status).toBe(400);
    expect((await put("v404", { name: "x" })).status).toBe(404);
    expect(g2.voices.view().samples[0]!.name).toBe("사용자");
    g2.close();
  });
});

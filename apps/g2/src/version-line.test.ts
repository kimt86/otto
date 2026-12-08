import { describe, expect, it } from "vitest";
import { versionNote } from "./version-line.ts";

const shell = (src: "remote" | "cache" | "bundled", notes: string[]) => ({ build: { version: "0.4.1", sha: "f48fe32" }, src, notes });

describe("폰 진단 「버전」 줄 꼬리(0.4.3)", () => {
  it("출처·서버 확인 결과·설치 판", () => {
    expect(versionNote(undefined, "x")).toBe("");
    expect(versionNote(shell("remote", ["meta via post"]), "bf1875d")).toBe("서버에서 받은 최신 · 설치 0.4.1");
    expect(versionNote(shell("cache", ["meta via post", "remote bf1875d not newer"]), "bf1875d")).toBe("최신(서버와 같거나 더 새것) — 저장한 판 · 설치 0.4.1");
    expect(versionNote(shell("bundled", ["left trying dafc48a", "bad dafc48a", "meta via post", "remote dafc48a is bad"]), "f48fe32")).toBe("서버 판 dafc48a 은 실패로 표시 — 설치 파일 안의 판 · 설치 0.4.1");
    expect(versionNote(shell("cache", ["remote err post TypeError:Load failed 30ms; get …"]), "bf1875d")).toBe("서버 확인 못 함 — 저장한 판 · 설치 0.4.1");
    expect(versionNote(shell("bundled", ["meta via post", "remote meta 401"]), "f48fe32")).toBe("서버 확인 못 함 — 설치 파일 안의 판 · 설치 0.4.1");
    expect(versionNote(shell("bundled", ["remote skip unpaired"]), "f48fe32")).toBe("페어링 전 — 설치 파일 안의 판 · 설치 0.4.1");
    expect(versionNote(shell("bundled", ["meta via post", "remote x mismatch"]), "f48fe32")).toBe("서버 판이 깨져 옴 — 설치 파일 안의 판 · 설치 0.4.1");
  });
});

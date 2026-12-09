// 사진 모듈·API 시험(U24): 실제 모듈 목록으로 core 를 만들고 /api/photos 를 부른다. 그림은 형식 머리만 맞춘 가짜 바이트.
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hasDotSegment } from "../apps.ts";
import { buildCore, startCore, type Core } from "../core.ts";
import { fakeJpeg, fakePng } from "../photos/test-images.ts";
import { MODULES } from "./index.ts";

let core: Core;
let dir: string;
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-photos-api-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

const json = async (method: string, url: string, body?: unknown) => {
  const r = await core.web.request(`/api${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

const upload = async (bytes: Buffer, fields: Record<string, string> = {}) => {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array(bytes)], "가짜.jpg", { type: "image/jpeg" }));
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const r = await core.web.request("/api/photos", { method: "POST", body: fd });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

const photoFiles = () => {
  const out: string[] = [];
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d, { withFileTypes: true })) n.isDirectory() ? walk(path.join(d, n.name)) : out.push(n.name);
  };
  walk(path.join(dir, "photos"));
  return out;
};

describe("사진 API", () => {
  it("모듈이 등록된다", () => {
    expect(core.modules.map((m) => m.name)).toEqual(expect.arrayContaining(["records", "vault", "photos"]));
  });

  it("같은 사진을 두 번 올리면 파일·줄이 하나다(201 → 200)", async () => {
    const a = await upload(fakeJpeg(8, 6, "같음"), { takenAt: "2026-12-05" });
    const b = await upload(fakeJpeg(8, 6, "같음"));
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.photo.id).toBe(a.body.photo.id);
    expect(b.body.created).toBe(false);
    expect(a.body.photo.path).toMatch(/^2026\/12\/[0-9a-f]{64}\.jpg$/);
    expect((await json("GET", "/photos")).body.photos).toHaveLength(1);
    expect(photoFiles()).toHaveLength(1);
  });

  it("사진을 가계부 줄에 붙이면 record_kind=ledger·record_id 로 찾힌다", async () => {
    const ledger = await json("POST", "/records/ledger", { date: "2026-12-08", kind: "expense", amount: 4500, category: "식비", memo: "가짜 커피" });
    const lid = ledger.body.record.id as number;
    const up = await upload(fakePng(5, 5, "영수증"));
    const pid = up.body.photo.id as number;
    const att = await json("PATCH", `/photos/${pid}`, { recordKind: "ledger", recordId: lid });
    expect(att.status).toBe(200);
    expect(att.body.photo).toMatchObject({ recordKind: "ledger", recordId: lid });
    const found = await json("GET", `/photos?recordKind=ledger&recordId=${lid}`);
    expect(found.body.photos.map((p: { id: number }) => p.id)).toEqual([pid]);
    // 없는 기록·없는 앱에는 못 붙인다
    expect((await json("PATCH", `/photos/${pid}`, { recordKind: "ledger", recordId: lid + 100 })).status).toBe(400);
    expect((await json("PATCH", `/photos/${pid}`, { recordKind: "todo", recordId: 1 })).status).toBe(400);
    // 올리면서 바로 붙이기
    const m = await upload(fakePng(5, 5, "두 번째"), { recordKind: "ledger", recordId: String(lid) });
    expect(m.body.photo.recordKind).toBe("ledger");
    expect((await json("GET", `/photos?recordKind=ledger&recordId=${lid}`)).body.photos).toHaveLength(2);
  });

  it("파일 읽기: id 로·상대 경로로 바이트와 형식이 나온다", async () => {
    const bytes = fakePng(2, 3, "읽기");
    const up = await upload(bytes);
    for (const u of [`/api/photos/${up.body.photo.id}/file`, `/api/photos/file/${up.body.photo.path}`]) {
      const r = await core.web.request(u);
      expect(r.status, u).toBe(200);
      expect(r.headers.get("content-type")).toBe("image/png");
      expect(Buffer.from(await r.arrayBuffer()).equals(bytes)).toBe(true);
    }
  });

  it("경로 탈출은 400 — /api/photos/../../etc 의 인코딩 꼴들", async () => {
    for (const u of [
      "/api/photos/..%2F..%2Fetc",
      "/api/photos/..%2F..%2Fetc%2Fpasswd",
      "/api/photos/%2E%2E%2F%2E%2E%2Fetc",
      "/api/photos/..%5C..%5Cetc",
      "/api/photos/file/..%2F..%2F..%2Fetc%2Fpasswd",
      "/api/photos/file/2026/12/..%2F..%2Fetc",
      "/api/photos/file/2026/%2E%2E/passwd",
      "/api/photos/file/..%2F..%2F/12/x.png",
      "/api/photos/a/b/c/d/e",
      "/api/photos/1%2F..%2F..%2Fetc/file",
    ]) {
      const r = await core.web.request(u);
      expect(r.status, u).toBe(400);
      expect(((await r.json()) as { error: string }).error).toBe("bad_path");
    }
  });

  it("hasDotSegment: 날 경로의 . · .. 조각(인코딩 포함)을 잡고 보통 경로는 통과", () => {
    for (const t of ["/api/photos/../../etc", "/api/photos/%2e%2e/%2E%2E/etc", "/api/./photos", "/a/..", "/api/photos/.%2e/x?q=1"]) expect(hasDotSegment(t), t).toBe(true);
    for (const t of ["/api/photos/1/file", "/api/photos/file/2026/12/a.png", "/api/x?path=../../etc", "/assets/app-1.2.js", "/a/...", "/a/..b"]) expect(hasDotSegment(t), t).toBe(false);
  });
  it("그림이 아니면 415, 빈 몸은 400, 바이트를 바로 담은 몸도 받는다", async () => {
    expect((await upload(Buffer.from("#!/bin/sh"))).status).toBe(415);
    const raw = await core.web.request("/api/photos?caption=%EA%B0%80%EC%A7%9C&takenAt=2026-11-30", { method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array(fakePng(1, 1, "raw")) });
    expect(raw.status).toBe(201);
    const p = ((await raw.json()) as { photo: { caption: string; path: string } }).photo;
    expect(p.caption).toBe("가짜");
    expect(p.path.startsWith("2026/11/")).toBe(true);
    expect((await core.web.request("/api/photos", { method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array() })).status).toBe(400);
  });

  it("지우면 줄과 파일이 사라진다", async () => {
    const up = await upload(fakePng(1, 1, "지움"));
    expect((await json("DELETE", `/photos/${up.body.photo.id}`)).status).toBe(200);
    expect(photoFiles()).toEqual([]);
    expect((await json("GET", `/photos/${up.body.photo.id}`)).status).toBe(404);
  });
});

// 실제 리스너(포트 0 — 운영체제가 빈 포트를 준다. 고정 포트는 다른 프로세스와 겹쳐 EADDRINUSE 로 깨졌다): 주소에 그대로 쓴 ../ 는 node 서버가 라우팅 전에 접으므로 날 요청 줄로 보낸다
describe("사진 API — 실제 리스너", () => {
  /** 날 HTTP 요청 줄을 보내고 상태 줄·몸을 받는다(fetch 는 ../ 를 미리 접어 버린다) */
  const rawGet = (port: number, target: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const s = connect(port, "127.0.0.1", () => s.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`));
      let buf = "";
      s.on("data", (d) => (buf += d));
      s.on("error", reject);
      s.on("end", () => resolve({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(buf)?.[1] ?? 0), body: buf.split("\r\n\r\n").slice(1).join("") }));
    });

  it("/api/photos/../../etc 같은 경로는 400(날 요청 줄 그대로)", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "otto-photos-live-"));
    const live = await startCore({
      env: { OTTO_DATA_DIR: d, OTTO_WEB_PORT: "0", OTTO_MACHINE_PORT: "0", OTTO_RELAY_PORT: "0", OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
      modules: MODULES,
      log: () => {},
    });
    try {
      for (const t of ["/api/photos/../../etc", "/api/photos/../../etc/passwd", "/api/photos/file/2026/12/../../../../etc/passwd", "/api/photos/%2e%2e/%2e%2e/etc", "/api/photos/..%2F..%2Fetc"]) {
        const r = await rawGet(live.ports.web, t);
        expect(r.status, t).toBe(400);
        expect(r.body).toContain("bad_path");
        expect(r.body).not.toContain("root:");
      }
      // 보통 경로는 그대로 돈다
      expect((await rawGet(live.ports.web, "/api/photos")).status).toBe(200);
    } finally {
      await live.stop();
    }
  });
});

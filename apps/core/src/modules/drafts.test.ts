// 아티팩트 모듈 시험(U40): 실제 모듈 목록으로 core 를 만들고 /api/drafts 를 부른다. 자료는 임시 폴더의 data/drafts 에
// scripts/draft.mjs newDraft 로 쓴 가짜 시안(가짜 이름)뿐 — 운영 data/ 는 열지 않는다.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error 타입 없는 스크립트
import { newDraft, updateDraft } from "../../../../scripts/draft.mjs";
import { buildCore, Services, startCore, type Core, type CoreCtx } from "../core.ts";
import { createDraftsModule, draftsDirOf } from "./drafts.ts";
import { MODULES } from "./index.ts";

/** 올릴 가짜 파일(임시 src 폴더) */
function srcFile(dir: string, name: string, body = "x"): string {
  const src = path.join(dir, "src");
  mkdirSync(src, { recursive: true });
  const p = path.join(src, name);
  writeFileSync(p, body);
  return p;
}

let core: Core;
let dir: string;
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otto-drafts-api-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

describe("아티팩트 API — data/drafts 아래만 읽는다", () => {
  it("draft.mjs 가 data/drafts 에 쓴 시안을 목록·하나·파일로 내준다", async () => {
    const root = draftsDirOf(dir);
    const { id } = newDraft(root, { title: "가짜 시안", from: "sample-session", project: "sample-app" }, [srcFile(dir, "a.png", "png"), srcFile(dir, "page.html", "<h1>hi</h1>")]);
    const list = (await (await core.web.request("/api/drafts")).json()) as { drafts: { id: string; title: string }[] };
    expect(list.drafts.map((d) => [d.id, d.title])).toEqual([[id, "가짜 시안"]]);
    const one = await core.web.request(`/api/drafts/${id}`);
    expect(one.status).toBe(200);
    const png = await core.web.request(`/api/drafts/${id}/v/1/a.png`);
    expect([png.status, await png.text(), png.headers.get("x-content-type-options")]).toEqual([200, "png", "nosniff"]);
    // HTML 은 불투명 출처 sandbox
    const page = await core.web.request(`/api/drafts/${id}/v/1/page.html`);
    expect(page.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("data/drafts 밖(같은 data 안 다른 폴더 포함)은 시안 모양이어도 안 읽는다", async () => {
    // data/elsewhere/<id>/ 에 시안과 같은 꼴을 만들어 둬도 목록·파일에 안 나온다
    const other = path.join(dir, "elsewhere");
    const { id } = newDraft(other, { title: "밖" }, [srcFile(dir, "b.png")]);
    expect(((await (await core.web.request("/api/drafts")).json()) as { drafts: unknown[] }).drafts).toEqual([]);
    expect((await core.web.request(`/api/drafts/${id}`)).status).toBe(404);
    expect((await core.web.request(`/api/drafts/${id}/v/1/b.png`)).status).toBe(404);
  });

  it("경로 탈출(인코딩한 ../·백슬래시·점 이름·틀린 id·판)은 400 bad_path, 모양만 맞고 없는 것은 404", async () => {
    const root = draftsDirOf(dir);
    writeFileSync(path.join(dir, "secret.png"), "secret");
    const { id } = newDraft(root, { title: "t" }, [srcFile(dir, "a.png")]);
    for (const t of [
      `/api/drafts/${id}/v/1/${encodeURIComponent("../../../secret.png")}`,
      `/api/drafts/${id}/v/1/${encodeURIComponent("..\\..\\secret.png")}`,
      // 맨 ".." 조각은 URL 해석이 먼저 접는다 — 날 요청 줄은 아래 「실제 리스너」가 본다
      `/api/drafts/${id}/v/1/..a.png`,
      `/api/drafts/${id}/v/1/.hidden.png`,
      `/api/drafts/${encodeURIComponent("../secret")}/v/1/a.png`,
      `/api/drafts/${encodeURIComponent("../x")}`,
      `/api/drafts/${id}/v/0/a.png`,
      `/api/drafts/${id}/v/x/a.png`,
    ]) {
      const r = await core.web.request(t);
      expect([t, r.status]).toEqual([t, 400]);
      expect(await r.text()).toContain("bad_path");
    }
    expect((await core.web.request(`/api/drafts/${id}/v/1/none.png`)).status).toBe(404);
    expect((await core.web.request(`/api/drafts/zzzzzz9`)).status).toBe(404);
  });

  it("OTTO_DRAFTS=off 면 모듈이 /api/drafts 를 붙이지 않는다", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "otto-drafts-off-"));
    const off = await buildCore({
      env: { OTTO_DATA_DIR: d, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
      modules: MODULES.map((m) => (m.name === "drafts" ? createDraftsModule({ OTTO_DRAFTS: "off" }) : m)),
      log: () => {},
    });
    try {
      expect((await off.web.request("/api/drafts")).status).toBe(404);
    } finally {
      off.ctx.repo.db.close();
    }
  });
});

describe("아티팩트 모듈 background", () => {
  it("폴더 도장이 바뀌면 5초 틱에 drafts.updated 를 한 번 알린다(ffmpeg 없는 경로 — 미리보기는 실패 로그만)", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const d = mkdtempSync(path.join(tmpdir(), "otto-drafts-bg-"));
      const published: string[] = [];
      const ctx = {
        cfg: { dataDir: d },
        services: new Services(),
        bus: { publish: (type: string) => published.push(type) },
        log: () => {},
      } as unknown as CoreCtx;
      const m = createDraftsModule({ OTTO_FFMPEG: path.join(d, "no-ffmpeg"), OTTO_FFPROBE: path.join(d, "no-ffprobe") });
      await m.setup!(ctx);
      const stop = (await m.background!(ctx)) as () => void;
      vi.advanceTimersByTime(5_000);
      expect(published).toEqual([]);
      const { id } = newDraft(draftsDirOf(d), { title: "t" }, [srcFile(d, "a.txt")]);
      vi.advanceTimersByTime(5_000);
      expect(published).toEqual(["drafts.updated"]);
      vi.advanceTimersByTime(5_000);
      expect(published).toEqual(["drafts.updated"]);
      updateDraft(draftsDirOf(d), id, { note: "둘째 판" }, [srcFile(d, "b.txt")]);
      vi.advanceTimersByTime(5_000);
      expect(published).toEqual(["drafts.updated", "drafts.updated"]);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

// 실제 리스너(시험 포트 칸 28843~28845 — photos.test 가 28840~28842): 주소에 그대로 쓴 ../ 는 node 서버가 라우팅 전에 접으므로 날 요청 줄로 보낸다
describe("아티팩트 API — 실제 리스너", () => {
  const rawGet = (port: number, target: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const s = connect(port, "127.0.0.1", () => s.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`));
      let buf = "";
      s.on("data", (d) => (buf += d));
      s.on("error", reject);
      s.on("end", () => resolve({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(buf)?.[1] ?? 0), body: buf.split("\r\n\r\n").slice(1).join("") }));
    });

  it("/api/drafts/<id>/v/1/../../../secret 같은 날 경로는 400, 보통 경로는 그대로", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "otto-drafts-live-"));
    writeFileSync(path.join(d, "secret.txt"), "TOP-SECRET-FAKE");
    const { id } = newDraft(draftsDirOf(d), { title: "t" }, [srcFile(d, "a.txt", "hello")]);
    const live = await startCore({
      env: { OTTO_DATA_DIR: d, OTTO_WEB_PORT: "28843", OTTO_MACHINE_PORT: "28844", OTTO_RELAY_PORT: "28845", OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
      modules: MODULES,
      log: () => {},
    });
    try {
      for (const t of [`/api/drafts/${id}/v/1/../../../secret.txt`, `/api/drafts/../secret.txt`, `/api/drafts/${id}/v/1/%2e%2e/%2e%2e/%2e%2e/secret.txt`, `/api/drafts/${id}/v/1/..%2F..%2F..%2Fsecret.txt`]) {
        const r = await rawGet(live.ports.web, t);
        expect([t, r.status]).toEqual([t, 400]);
        expect(r.body).toContain("bad_path");
        expect(r.body).not.toContain("TOP-SECRET-FAKE");
      }
      const ok = await rawGet(live.ports.web, `/api/drafts/${id}/v/1/a.txt`);
      expect(ok.status).toBe(200);
      expect(ok.body).toContain("hello");
    } finally {
      await live.stop();
    }
  });
});

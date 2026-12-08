// 시안 게시판: scripts/draft.mjs 로 쓴 것을 core 가 읽어 내주기(형식·판·Range·sandbox·경로 막기)
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
// @ts-expect-error 타입 없는 스크립트
import { DRAFT_EXTS, MAX_FILES, MAX_NAME, listDrafts, mainRoot, newDraft, projectOf, sessionOf, updateDraft } from "../../../scripts/draft.mjs";
import { draftRoutes } from "./api/drafts.ts";
import { DRAFT_FILE_RE, DRAFT_SANDBOX_CSP, DRAFT_TYPES, DraftStore } from "./drafts.ts";

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-draft-"));
  const root = path.join(dir, "drafts");
  const src = path.join(dir, "src");
  mkdirSync(src);
  const f = (name: string, body: string | Buffer = "x") => {
    const p = path.join(src, name);
    writeFileSync(p, body);
    return p;
  };
  const store = new DraftStore(root);
  const app = new Hono().route("/api", draftRoutes(store));
  return { dir, root, f, store, app, src };
}

describe("시안 올리기(scripts/draft.mjs)", () => {
  it("받는 확장자는 core 표와 같다", () => {
    expect([...DRAFT_EXTS].sort()).toEqual(Object.keys(DRAFT_TYPES).sort());
  });

  it("이름 규칙이 core 와 같다: 통과한 이름은 core 도 받고, 긴 이름·백슬래시는 올릴 때 거절", () => {
    const { root, f, store } = setup();
    const ok = `${"가".repeat(MAX_NAME - 4)}.png`;
    expect(DRAFT_FILE_RE.test(ok)).toBe(true);
    const { id } = newDraft(root, { title: "t" }, [f(ok)]);
    expect(store.get(id)!.versions[0]!.files.map((x) => x.name)).toEqual([ok]);
    expect(DRAFT_FILE_RE.test(`${"가".repeat(MAX_NAME)}.png`)).toBe(false);
    expect(() => newDraft(root, { title: "t" }, [f(`${"가".repeat(MAX_NAME - 3)}.png`)])).toThrow("이름은");
    expect(() => newDraft(root, { title: "t" }, [f("a\\b.png")])).toThrow("이름은");
  });

  it("판 폴더만 옮기고 meta 를 못 쓴 뒤에도 다음 판이 막히지 않는다", () => {
    const { root, f, store } = setup();
    const { id } = newDraft(root, { title: "t" }, [f("a.png")]);
    mkdirSync(path.join(root, id, "v2"));
    expect(updateDraft(root, id, {}, [f("b.png")]).version).toBe(3);
    expect(store.get(id)!.versions.map((v) => v.n)).toEqual([1, 3]);
  });

  it("프로젝트(11-03 「자료」 묶음): --project 가 없으면 지금 폴더의 저장소 이름, 주면 그것, 새 판에서 바꿀 수 있고 core 가 읽는다", () => {
    const { root, f, store, dir } = setup();
    expect(projectOf(path.resolve(import.meta.dirname, "../../.."))).toBe(path.basename(mainRoot(path.resolve(import.meta.dirname, "../../.."))));
    expect(projectOf(dir)).toBe(path.basename(dir));
    const { id } = newDraft(root, { title: "t", project: "sample-app" }, [f("a.png")]);
    expect(store.get(id)?.project).toBe("sample-app");
    updateDraft(root, id, { project: "otto" }, [f("b.png")]);
    expect(store.list()[0]?.project).toBe("otto");
    const auto = newDraft(root, { title: "자동" }, [f("c.png")]);
    expect(store.get(auto.id)?.project).toBe(projectOf());
    // 옛 시안(project 칸 없음)은 null
    writeFileSync(path.join(root, id, "meta.json"), JSON.stringify({ id, title: "옛", versions: [{ n: 1, at: "x", files: [{ name: "a.png" }] }] }));
    expect(store.get(id)?.project).toBeNull();
  });

  it("올린 세션(11-26 — 세션 화면 아티팩트 탭): --session 또는 CLAUDE_CODE_SESSION_ID, 다른 세션이 새 판을 올리면 더한다. 모양이 아니면 버린다", () => {
    const { root, f, store } = setup();
    const A = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    const B = "1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    expect(sessionOf({}, { CLAUDE_CODE_SESSION_ID: A })).toBe(A);
    expect(sessionOf({ session: B }, { CLAUDE_CODE_SESSION_ID: A })).toBe(B);
    expect(sessionOf({}, {})).toBeNull();
    expect(sessionOf({ session: "../x" }, {})).toBeNull();
    const { id } = newDraft(root, { title: "t", session: A }, [f("a.png")]);
    expect(store.get(id)?.sessions).toEqual([A]);
    updateDraft(root, id, { session: A }, [f("b.png")]);
    updateDraft(root, id, { session: B }, [f("c.png")]);
    expect(store.list().find((d) => d.id === id)?.sessions).toEqual([A, B]);
    // 옛 것·이상한 값
    writeFileSync(path.join(root, id, "meta.json"), JSON.stringify({ id, title: "옛", sessions: ["x", 3, A], versions: [{ n: 1, at: "x", files: [{ name: "a.png" }] }] }));
    expect(store.get(id)?.sessions).toEqual([A]);
  });

  it("worktree 의 스크립트로 올려도 원래 저장소 폴더에 쓴다", () => {
    expect(mainRoot()).toMatch(/\/otto$/);
    expect(mainRoot("/nonexistent-dir")).toBe("/nonexistent-dir");
  });

  it("새 시안 → 새 판: 주소(id)는 그대로, 판이 쌓이고 옛 판 파일도 남는다", () => {
    const { root, f, store } = setup();
    const a = newDraft(root, { title: "썸네일 시안", desc: "한 줄", from: "sample-youtube" }, [f("a.png"), f("page.html", "<h1>hi</h1>")]);
    expect(a.version).toBe(1);
    const b = updateDraft(root, a.id, { note: "글자 키움" }, [f("a.png", "yy")]);
    expect(b).toEqual({ id: a.id, version: 2 });
    const d = store.get(a.id)!;
    expect(d).toMatchObject({ title: "썸네일 시안", desc: "한 줄", from: "sample-youtube" });
    expect(d.versions.map((v) => [v.n, v.note, v.files.map((x) => [x.name, x.kind, x.size])])).toEqual([
      [1, null, [["a.png", "image", 1], ["page.html", "page", 11]]],
      [2, "글자 키움", [["a.png", "image", 2]]],
    ]);
    expect(store.list()[0]).toMatchObject({ id: a.id, versions: 2, cover: { v: 2, name: "a.png", kind: "image" } });
    expect(listDrafts(root).map((x: { id: string }) => x.id)).toEqual([a.id]);
  });

  it("거절: 제목 없음·모르는 형식·점 파일·링크·없는 파일·이름 겹침·없는 시안·개수 상한", () => {
    const { root, f, src, dir } = setup();
    expect(() => newDraft(root, {}, [f("a.png")])).toThrow("--title");
    expect(() => newDraft(root, { title: "t" }, [])).toThrow("올릴 파일이 없습니다");
    expect(() => newDraft(root, { title: "t" }, [f("a.exe")])).toThrow("이 형식");
    expect(() => newDraft(root, { title: "t" }, [f(".env.txt")])).toThrow("점으로 시작");
    const secret = path.join(dir, "secret.txt");
    writeFileSync(secret, "s");
    symlinkSync(secret, path.join(src, "link.txt"));
    expect(() => newDraft(root, { title: "t" }, [path.join(src, "link.txt")])).toThrow("일반 파일만");
    expect(() => newDraft(root, { title: "t" }, [path.join(src, "none.png")])).toThrow("파일이 없습니다");
    mkdirSync(path.join(src, "b"));
    expect(() => newDraft(root, { title: "t" }, [f("a.png"), f("b/a.png")])).toThrow("이름이 겹칩니다");
    expect(() => updateDraft(root, "abcdef1234", {}, [f("a.png")])).toThrow("없는 시안");
    expect(() => updateDraft(root, "../x", {}, [f("a.png")])).toThrow("id 가 맞지");
    expect(() => newDraft(root, { title: "t" }, Array.from({ length: MAX_FILES + 1 }, (_, i) => f(`n${i}.png`)))).toThrow("개까지");
  });
});

describe("시안 API(api/drafts.ts)", () => {
  it("목록·하나·없는 시안, 파일 형식·nosniff·캐시", async () => {
    const { root, f, app } = setup();
    const { id } = newDraft(root, { title: "t" }, [f("사진 1.png", "abc")]);
    expect(((await (await app.request("/api/drafts")).json()) as { drafts: unknown[] }).drafts).toHaveLength(1);
    expect((await app.request(`/api/drafts/${id}`)).status).toBe(200);
    expect((await app.request("/api/drafts/nonexistent1")).status).toBe(404);
    const r = await app.request(`/api/drafts/${id}/v/1/${encodeURIComponent("사진 1.png")}`);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("abc");
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toContain("private");
    expect(r.headers.get("content-security-policy")).toBeNull();
    expect(r.headers.get("content-disposition")).toContain("inline");
    expect((await app.request(`/api/drafts/${id}/v/1/${encodeURIComponent("사진 1.png")}?download=1`)).headers.get("content-disposition")).toContain("attachment");
  });

  it("깨진 시안 하나가 목록을 막지 않는다(meta.json 이 null·배열·깨진 글)", async () => {
    const { root, f, app } = setup();
    const { id } = newDraft(root, { title: "t" }, [f("a.png")]);
    for (const [bad, body] of [["bad000000a", "null"], ["bad000000b", "[]"], ["bad000000c", "{깨짐"]] as const) {
      mkdirSync(path.join(root, bad));
      writeFileSync(path.join(root, bad, "meta.json"), body);
    }
    const r = await app.request("/api/drafts");
    expect(r.status).toBe(200);
    expect(((await r.json()) as { drafts: { id: string }[] }).drafts.map((d) => d.id)).toEqual([id]);
  });

  it("PDF 는 sandbox CSP 없이(브라우저 PDF 뷰어가 sandbox 안에선 안 뜸)", async () => {
    const { root, f, app } = setup();
    const { id } = newDraft(root, { title: "t" }, [f("a.pdf", "%PDF-")]);
    const r = await app.request(`/api/drafts/${id}/v/1/a.pdf`);
    expect([r.headers.get("content-type"), r.headers.get("content-security-policy")]).toEqual(["application/pdf", null]);
  });

  it("HTML·SVG 는 CSP sandbox(allow-same-origin 없음)", async () => {
    const { root, f, app } = setup();
    const { id } = newDraft(root, { title: "t" }, [f("p.html", "<script>1</script>"), f("i.svg", "<svg/>")]);
    for (const name of ["p.html", "i.svg"]) {
      const csp = (await app.request(`/api/drafts/${id}/v/1/${name}`)).headers.get("content-security-policy")!;
      expect(csp).toMatch(/^sandbox /);
      expect(csp).toContain("allow-scripts");
      expect(csp).not.toContain("allow-same-origin");
      expect(csp).not.toContain("allow-top-navigation");
      expect(csp).not.toContain("escape-sandbox");
      expect(csp).toBe(DRAFT_SANDBOX_CSP);
    }
  });

  it("Range: 부분 받기 206·끝에서 n바이트·범위 밖 416", async () => {
    const { root, f, app } = setup();
    const { id } = newDraft(root, { title: "t" }, [f("v.mp4", "0123456789")]);
    const url = `/api/drafts/${id}/v/1/v.mp4`;
    const a = await app.request(url, { headers: { range: "bytes=2-5" } });
    expect([a.status, a.headers.get("content-range"), a.headers.get("content-length"), await a.text()]).toEqual([206, "bytes 2-5/10", "4", "2345"]);
    const b = await app.request(url, { headers: { range: "bytes=7-" } });
    expect([b.status, await b.text()]).toEqual([206, "789"]);
    const c = await app.request(url, { headers: { range: "bytes=-3" } });
    expect([c.status, await c.text()]).toEqual([206, "789"]);
    const d = await app.request(url, { headers: { range: "bytes=50-" } });
    expect([d.status, d.headers.get("content-range")]).toEqual([416, "bytes */10"]);
  });

  it("막기: 경로 넘기(400 bad_path — OTTO U40)·적히지 않은 파일·모르는 확장자·링크·없는 판(404)", async () => {
    const { root, f, app, store, dir } = setup();
    const { id } = newDraft(root, { title: "t" }, [f("a.png")]);
    const vdir = path.join(root, id, "v1");
    writeFileSync(path.join(vdir, "meta-not-listed.png"), "n");
    expect((await app.request(`/api/drafts/${id}/v/1/meta-not-listed.png`)).status).toBe(404);
    expect((await app.request(`/api/drafts/${id}/v/1/${encodeURIComponent("../meta.json")}`)).status).toBe(400);
    expect((await app.request(`/api/drafts/${id}/v/9/a.png`)).status).toBe(404);
    expect((await app.request(`/api/drafts/${encodeURIComponent("../x")}/v/1/a.png`)).status).toBe(400);
    // meta.json 을 손으로 고쳐 링크·모르는 확장자·경로를 적어도 내주지 않는다
    const secret = path.join(dir, "secret.png");
    writeFileSync(secret, "s");
    symlinkSync(secret, path.join(vdir, "evil.png"));
    writeFileSync(path.join(vdir, "x.exe"), "e");
    writeFileSync(
      path.join(root, id, "meta.json"),
      JSON.stringify({ id, title: "t", versions: [{ n: 1, at: "2026-11-03T00:00:00Z", files: [{ name: "a.png" }, { name: "evil.png" }, { name: "x.exe" }, { name: "../../secret.png" }, { name: ".hidden.png" }] }] }),
    );
    expect(store.file(id, 1, "evil.png")).toBeNull();
    expect((await app.request(`/api/drafts/${id}/v/1/evil.png`)).status).toBe(404);
    expect((await app.request(`/api/drafts/${id}/v/1/x.exe`)).status).toBe(404);
    expect((await app.request(`/api/drafts/${id}/v/1/${encodeURIComponent("../../secret.png")}`)).status).toBe(400);
    expect((await app.request(`/api/drafts/${id}/v/1/a.png`)).status).toBe(200);
    rmSync(path.join(root, id, "meta.json"));
    expect(store.get(id)).toBeNull();
  });
});

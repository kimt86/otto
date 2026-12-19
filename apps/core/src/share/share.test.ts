// 폰 공유(O-60): 몸 읽기·대화 열기·보고 턴·토큰, 보고 푸시가 그 대화를 연다, reach_read 출력 읽기. 시험 링크는 가짜.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type Thread } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { NotifyToken } from "../phone-notify/store.ts";
import type { AsideChat } from "../tasks/service.ts";
import { asideReadTools } from "./aside-read.ts";
import { readSharedFiles, sheetText } from "./files.ts";
import { ShareMedia } from "./media.ts";
import { reachText, reachTools } from "./reach.ts";
import { shareIngestRoutes, type VideoRequester } from "./routes.ts";
import { parseShare, ShareService, sharePrompt, shareTitle } from "./service.ts";

function setup(withRuntime = true) {
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const sent: { thread: Thread; prompt: string; o: unknown }[] = [];
  const svc = new ShareService(repo, bus, () => (withRuntime ? { send: (thread, prompt, o) => sent.push({ thread, prompt, o }) } : null));
  const token = new NotifyToken(repo);
  const logs: string[] = [];
  return { repo, bus, svc, token, sent, logs, app: shareIngestRoutes(svc, token, (m) => logs.push(m)) };
}

const post = (s: ReturnType<typeof setup>, body: unknown, tok?: string) =>
  s.app.request("/ingest/share", { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body) });

describe("공유 몸 읽기", () => {
  it("url 이 없으면 글에서 첫 주소를 찾고, 둘 다 비면 오류", () => {
    expect(parseShare({ text: "이거 봐 https://example.com/a?b=1 재밌네" })).toEqual({ url: "https://example.com/a?b=1", text: "이거 봐 https://example.com/a?b=1 재밌네" });
    expect(parseShare({ url: "https://example.com/x" })).toEqual({ url: "https://example.com/x", text: "" });
    expect(parseShare({ text: "메모만" })).toEqual({ url: null, text: "메모만" });
    expect(() => parseShare({})).toThrow();
    expect(() => parseShare({ url: "javascript:alert(1)" })).toThrow();
    expect(() => parseShare([])).toThrow();
  });

  it("대화 이름은 「공유 · 도메인」, 지시에 링크와 읽기 순서가 든다", () => {
    expect(shareTitle({ url: "https://www.example.com/a", text: "" })).toBe("공유 · example.com");
    expect(shareTitle({ url: null, text: "긴 글  여러 줄\n둘째" })).toBe("공유 · 긴 글 여러 줄 둘째");
    const p = sharePrompt({ url: "https://example.com/a", text: "" });
    expect(p).toContain("링크: https://example.com/a");
    expect(p).toContain("WebFetch");
    expect(p).toContain("reach_read");
  });
});

describe("공유 입구", () => {
  it("토큰이 없거나 틀리면 401, 맞으면 새 대화 + 사용자 말 + 보고 턴(openThread)", async () => {
    const s = setup();
    expect((await post(s, { url: "https://example.com/a" })).status).toBe(401);
    const tok = s.token.issue();
    expect((await post(s, { url: "https://example.com/a" }, "nope")).status).toBe(401);
    const r = await post(s, { url: "https://example.com/a" }, tok);
    expect(r.status).toBe(201);
    const { threadId, started } = (await r.json()) as { threadId: string; started: boolean };
    expect(started).toBe(true);
    expect(s.repo.getThread(threadId)?.title).toBe("공유 · example.com");
    const msgs = s.repo.listMessages(threadId);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ role: "user", content: "https://example.com/a" });
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.o).toEqual({ kind: "report", openThread: true });
    expect(s.logs.at(-1)).toContain("공유 받음");
  });

  it("빈 몸은 400, OTTO 가 꺼져 있으면 대화만 열고 started false", async () => {
    const s = setup(false);
    const tok = s.token.issue();
    expect((await post(s, {}, tok)).status).toBe(400);
    const r = (await (await post(s, { text: "메모만" }, tok)).json()) as { started: boolean };
    expect(r.started).toBe(false);
    expect(s.sent).toHaveLength(0);
  });
});

describe("하나의 OTTO 대화로(O-71)", () => {
  it("하나의 대화가 있으면 새 대화를 열지 않고 거기에 사용자 말 + 보고 턴, 바쁘면 끝날 때까지 기다렸다가. 받은 링크는 자료 넣는 곳으로", async () => {
    const repo = new Repo(openDb(":memory:"));
    const main = repo.createThread("OTTO");
    let busy = true;
    const sent: { thread: Thread; prompt: string }[] = [];
    const sunk: unknown[] = [];
    const svc = new ShareService(repo, new EventBus(repo), () => ({ send: (thread, prompt) => sent.push({ thread, prompt }), isBusy: () => busy }), { mainThread: () => main.id, pollMs: 1 });
    svc.setSink({ received: (x) => sunk.push(x) });
    const token = new NotifyToken(repo);
    const tok = token.issue();
    const app = shareIngestRoutes(svc, token);
    const before = repo.listThreads().length;
    const r = (await (await app.request("/ingest/share", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify({ url: "https://example.com/a", text: "이거 봐" }) })).json()) as { threadId: string };
    expect(r.threadId).toBe(main.id);
    expect(repo.listThreads().length).toBe(before);
    const said = repo.listMessages(main.id);
    expect(said.at(-1)).toMatchObject({ role: "user", content: "이거 봐\nhttps://example.com/a" });
    expect(sunk).toEqual([{ messageId: said.at(-1)!.id, threadId: main.id, url: "https://example.com/a", text: "이거 봐", at: said.at(-1)!.createdAt }]);
    await new Promise((res) => setTimeout(res, 10));
    expect(sent).toHaveLength(0);
    busy = false;
    await svc.idle();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.thread.id).toBe(main.id);
  });

  it("하나의 대화가 보관됐거나 없으면 예전처럼 새 대화", async () => {
    const repo = new Repo(openDb(":memory:"));
    const sent: string[] = [];
    const svc = new ShareService(repo, new EventBus(repo), () => ({ send: (t) => sent.push(t.id) }), { mainThread: () => "없는-대화" });
    const r = await svc.share({ text: "메모만" });
    expect(r.threadId).not.toBe("없는-대화");
    expect(sent).toEqual([r.threadId]);
  });
});

describe("reach_read", () => {
  it("성공 JSON → 제목·본문 글, 실패 JSON → 오류 코드와 안내", () => {
    const ok = reachText(JSON.stringify({ ok: true, channel: "web", backend: "jina", items: [{ title: "가짜 제목", url: "https://example.com", author: null, published_at: null, text: "가짜 본문" }] }));
    expect(ok.isError).toBeUndefined();
    expect(ok.content[0]!.text).toContain("제목: 가짜 제목");
    expect(ok.content[0]!.text).toContain("가짜 본문");
    const bad = reachText(JSON.stringify({ ok: false, error: { code: "NEED_LOGIN", message: "로그인 필요", hint: "사용자가 로그인" } }));
    expect(bad.isError).toBe(true);
    expect(bad.content[0]!.text).toContain("NEED_LOGIN");
    expect(reachText("not json").isError).toBe(true);
  });

  it("도구는 read 한 동작만 부르고 긴 본문은 자른다", async () => {
    const calls: string[][] = [];
    const [t] = reachTools("/bin/agent-reach", async (_b, args) => {
      calls.push(args);
      return JSON.stringify({ ok: true, channel: "x", backend: "b", items: [{ title: "t", text: "가".repeat(20_000) }] });
    });
    const r = await (t as unknown as { run: (a: { url: string }) => Promise<{ content: { text: string }[] }> }).run({ url: "https://example.com/p" });
    expect(calls).toEqual([["read", "https://example.com/p"]]);
    expect(r.content[0]!.text.length).toBeLessThan(12_100);
    expect(r.content[0]!.text).toContain("(잘림)");
  });
});

describe("aside_read", () => {
  const chat = (status: AsideChat["status"]): AsideChat => ({ id: "c1", asideId: null, account: null, source: "otto", title: "t", status, error: status === "failed" ? "막힘" : null, progress: null, projectId: null, turnAt: null, pinnedAt: null, createdAt: "", updatedAt: "" });
  const run = (t: unknown, url: string) => (t as { run: (a: { url: string }) => Promise<{ content: { text: string }[]; isError?: boolean }> }).run({ url });

  it("맡기고 조용히 두고, 끝나면 Aside 마지막 답을 돌려준다(읽기만 지시)", async () => {
    const said: string[] = [];
    const quiet: string[] = [];
    let polls = 0;
    const reader = {
      available: true,
      start: (text: string) => (said.push(text), chat("running")),
      chat: () => (++polls >= 2 ? chat("done") : chat("running")),
      messages: () => [
        { id: 1, chatId: "c1", role: "me" as const, kind: "say" as never, text: "x", createdAt: "" },
        { id: 2, chatId: "c1", role: "aside" as const, kind: "say" as never, text: "가짜 게시물 요약", createdAt: "" },
      ],
      quiet: (id: string) => quiet.push(id),
    };
    const [t] = asideReadTools(() => reader, { pollMs: 1 });
    const r = await run(t, "https://example.com/p/1");
    expect(r.isError).toBeUndefined();
    expect(r.content[0]!.text).toContain("가짜 게시물 요약");
    expect(quiet).toEqual(["c1"]);
    expect(said[0]).toContain("https://example.com/p/1");
    expect(said[0]).toContain("읽기만");
  });

  it("Aside 가 없거나 실패·시간 넘김이면 오류", async () => {
    const [none] = asideReadTools(() => null);
    expect((await run(none, "https://example.com")).isError).toBe(true);
    const failing = { available: true, start: () => chat("running"), chat: () => chat("failed"), messages: () => [], quiet: () => {} };
    const [f] = asideReadTools(() => failing, { pollMs: 1 });
    expect((await run(f, "https://example.com")).content[0]!.text).toContain("막힘");
    const slow = { ...failing, chat: () => chat("running") };
    const [s] = asideReadTools(() => slow, { pollMs: 1, waitMs: 5 });
    expect((await run(s, "https://example.com")).isError).toBe(true);
  });
});

describe("영상 공유 입구", () => {
  it("토큰 확인 → 글에서 링크를 찾아 requestUrl(auto, phone), 결과별 상태 코드", async () => {
    const repo = new Repo(openDb(":memory:"));
    const token = new NotifyToken(repo);
    const tok = token.issue();
    const calls: unknown[][] = [];
    let answer: ReturnType<VideoRequester["requestUrl"]> = { ok: true, job: { title: "가짜 영상" } };
    const svc = new ShareService(repo, new EventBus(repo), () => null);
    const app = shareIngestRoutes(svc, token, () => {}, () => ({ requestUrl: (...a: unknown[]) => (calls.push(a), answer) }) as VideoRequester);
    const send = (body: unknown, t?: string) => app.request("/ingest/video", { method: "POST", headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(body) });
    expect((await send({ text: "https://example.com/v/1" })).status).toBe(401);
    const r = await send({ text: "봐 https://example.com/v/1" }, tok);
    expect(r.status).toBe(202);
    expect(calls[0]).toEqual(["https://example.com/v/1", "auto", "phone"]);
    expect((await send({ text: "링크 없음" }, tok)).status).toBe(400);
    const form = new FormData();
    form.append("text", "https://example.com/v/2");
    form.append("file", new File(["https://example.com/v/2"], "a.txt"));
    expect((await app.request("/ingest/video", { method: "POST", headers: { authorization: `Bearer ${tok}` }, body: form })).status).toBe(202);
    expect(calls.at(-1)![0]).toBe("https://example.com/v/2");
    answer = { ok: false, error: "has_post" };
    expect((await send({ text: "https://example.com/v/1" }, tok)).status).toBe(409);
  });
});

describe("사진·파일 공유", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");
  const dir = () => mkdtempSync(path.join(tmpdir(), "otto-share-test-"));
  function fileSetup() {
    const uploads = dir();
    const repo = new Repo(openDb(":memory:"));
    const sent: { prompt: string; o: { blocks?: { type: string }[] } }[] = [];
    const svc = new ShareService(repo, new EventBus(repo), () => ({ send: (_t, prompt, o) => sent.push({ prompt, o }) }), { uploadsDir: uploads });
    const token = new NotifyToken(repo);
    const tok = token.issue();
    const app = shareIngestRoutes(svc, token);
    const send = (body: BodyInit, headers: Record<string, string> = {}) => app.request("/ingest/share", { method: "POST", headers: { authorization: `Bearer ${tok}`, ...headers }, body });
    return { uploads, repo, sent, send, app };
  }
  const file = (b: Buffer | string, name: string) => new File([typeof b === "string" ? b : new Uint8Array(b)], name);

  it("양식의 사진·PDF → 새 대화 첨부 + 내용 블록, 메시지에는 목록만", async () => {
    const s = fileSetup();
    const f = new FormData();
    f.append("text", "영수증");
    f.append("file", file(PNG, "a.png"));
    f.append("file", file(PDF, "b.pdf"));
    const r = await s.send(f);
    expect(r.status).toBe(201);
    const j = (await r.json()) as { threadId: string; files: number };
    expect(j.files).toBe(2);
    expect(s.repo.getThread(j.threadId)?.title).toBe("공유 · a.png 외 1");
    const m = s.repo.listMessages(j.threadId)[0]!;
    expect(m.content).toBe("영수증");
    const meta = m.meta as { attachments: { group: string; items: { kind: string }[] } };
    expect(meta.attachments.items.map((x) => x.kind)).toEqual(["image", "pdf"]);
    expect(readdirSync(path.join(s.uploads, j.threadId, meta.attachments.group))).toHaveLength(2);
    expect(JSON.stringify(m.meta)).not.toContain(PNG.toString("base64"));
    expect(s.sent[0]!.o).toMatchObject({ kind: "report", openThread: true });
    expect(s.sent[0]!.o.blocks!.map((b) => b.type)).toEqual(["image", "document"]);
    expect(s.sent[0]!.prompt).toContain("사진이나 파일을 OTTO 에게 공유했다");
  });

  it("바이트 그대로 보낸 사진도 받고, 토큰이 없으면 401, 깨진 JSON 은 400", async () => {
    const s = fileSetup();
    expect((await s.send(new Uint8Array(PNG), { "content-type": "image/png" })).status).toBe(201);
    expect(s.sent[0]!.o.blocks).toHaveLength(1);
    expect((await s.app.request("/ingest/share", { method: "POST", body: new Uint8Array(PNG) })).status).toBe(401);
    expect((await s.send("{깨짐", { "content-type": "application/json" })).status).toBe(400);
  });

  it("링크를 공유했을 때 파일 칸에 딸려 온 주소·HTML 은 버리고 링크로 본다", async () => {
    for (const [text, body] of [["https://example.com/a", "<!DOCTYPE html><p>x</p>"], ["https://example.com/a", "https://example.com/a"], [null, "https://example.com/a"]] as const) {
      const s = fileSetup();
      const f = new FormData();
      if (text) f.append("text", text);
      f.append("file", file(body, "a.html"));
      const r = await s.send(f);
      expect(r.status).toBe(201);
      expect(s.sent[0]!.prompt).toContain("링크: https://example.com/a");
      expect(s.sent[0]!.o.blocks).toBeUndefined();
    }
  });

  it("못 읽는 파일만 오면 415 이고 대화를 열지 않는다. 섞여 오면 읽은 것만 넘기고 못 읽은 것을 알린다", async () => {
    const s = fileSetup();
    const zip = Buffer.from([0, 1, 2, 3, 0, 9]);
    const only = new FormData();
    only.append("file", file(zip, "x.bin"));
    expect((await s.send(only)).status).toBe(415);
    expect(s.repo.listThreads()).toHaveLength(0);
    only.append("file", file(PNG, "a.png"));
    expect((await s.send(only)).status).toBe(201);
    expect(s.sent[0]!.prompt).toContain("못 읽은 파일: x.bin(읽을 수 없는 형식)");
  });

  it("글 파일은 UTF-8·EUC-KR, 사진은 한도를 넘으면 뒤의 것을 남긴다", async () => {
    const r = await readSharedFiles([{ name: "a.txt", bytes: Buffer.from("가나다") }, { name: "b.txt", bytes: Buffer.from([0xb0, 0xa1, 0xb3, 0xaa]) }]);
    expect(r.attachments.map((a) => a.kind === "text" && a.text)).toEqual(["가나다", "가나"]);
    const many = await readSharedFiles(Array.from({ length: 12 }, (_, i) => ({ name: `${i}.png`, bytes: PNG })));
    expect(many.attachments).toHaveLength(10);
    expect(many.skipped).toHaveLength(2);
  });

  it("엑셀 시트 XML → 탭으로 나눈 줄", () => {
    expect(sheetText('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/><c r="C1"><v>12</v></c></row><row r="2"><c t="inlineStr"><is><t>나 &amp; 다</t></is></c></row>', ["가"])).toBe("가\t\t12\n나 & 다");
  });

  it.runIf(process.platform === "darwin")("맥 변환기: HEIC → JPEG, docx → 글, xlsx → 글", async () => {
    const d = dir();
    writeFileSync(path.join(d, "a.png"), PNG);
    execFileSync("/usr/bin/sips", ["-Z", "64", "-s", "format", "heic", path.join(d, "a.png"), "--out", path.join(d, "a.heic")], { stdio: "ignore" });
    writeFileSync(path.join(d, "t.txt"), "가짜 안내문");
    execFileSync("/usr/bin/textutil", ["-convert", "docx", "-inputencoding", "UTF-8", path.join(d, "t.txt"), "-output", path.join(d, "t.docx")]);
    execFileSync("/bin/mkdir", ["-p", path.join(d, "xl/worksheets")]);
    writeFileSync(path.join(d, "xl/workbook.xml"), "<workbook/>");
    writeFileSync(path.join(d, "xl/worksheets/sheet1.xml"), '<row><c t="inlineStr"><is><t>가짜 품목</t></is></c><c><v>3</v></c></row>');
    execFileSync("/usr/bin/zip", ["-qr", "t.xlsx", "xl"], { cwd: d });
    expect(existsSync(path.join(d, "a.heic"))).toBe(true);
    const r = await readSharedFiles(["a.heic", "t.docx", "t.xlsx"].map((n) => ({ name: n, bytes: readFileSync(path.join(d, n)) })));
    expect(r.skipped).toEqual([]);
    expect(r.attachments[0]).toMatchObject({ kind: "image", name: "a.jpg", mime: "image/jpeg" });
    expect(r.attachments[1]).toMatchObject({ kind: "text", text: expect.stringContaining("가짜 안내문") });
    expect(r.attachments[2]).toMatchObject({ kind: "text", text: expect.stringContaining("가짜 품목\t3") });
  });
});

describe("폴더·영상·소리 공유", () => {
  const FFMPEG = "/opt/homebrew/bin/ffmpeg";
  const tmp = () => mkdtempSync(path.join(tmpdir(), "otto-share-test-"));
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
    expect(ok()).toBe(true);
  };

  it("폴더(zip) → 안의 파일을 하나씩, 숨김 파일은 빼고 못 읽는 것은 알린다", async () => {
    const d = tmp();
    execFileSync("/bin/mkdir", ["-p", path.join(d, "여행/사진"), path.join(d, "여행/__MACOSX")]);
    writeFileSync(path.join(d, "여행/일정.txt"), "가짜 일정");
    writeFileSync(path.join(d, "여행/사진/b.bin"), Buffer.from([0, 1, 2]));
    writeFileSync(path.join(d, "여행/.DS_Store"), "x");
    writeFileSync(path.join(d, "여행/__MACOSX/x.txt"), "x");
    execFileSync("/usr/bin/zip", ["-qr", "a.zip", "여행"], { cwd: d });
    const r = await readSharedFiles([{ name: "여행.zip", bytes: readFileSync(path.join(d, "a.zip")) }]);
    expect(r.attachments).toEqual([{ kind: "text", name: "여행/일정.txt", text: "가짜 일정" }]);
    expect(r.skipped).toEqual(["여행/사진/b.bin(읽을 수 없는 형식)"]);
  });

  it("깨진 zip 은 못 읽는 파일로", async () => {
    const r = await readSharedFiles([{ name: "a.zip", bytes: Buffer.from("PK\x03\x04 깨짐") }]);
    expect(r.attachments).toEqual([]);
    expect(r.skipped).toHaveLength(1);
  });

  function mediaSetup(transcribe: (f: string) => Promise<string>) {
    const d = tmp();
    const repo = new Repo(openDb(":memory:"));
    const sent: { prompt: string; blocks: number }[] = [];
    const mediaDir = path.join(d, "share-media");
    const make = () => new ShareService(repo, new EventBus(repo), () => ({ send: (_t, prompt, o) => sent.push({ prompt, blocks: o.blocks?.length ?? 0 }) }), { uploadsDir: path.join(d, "up"), media: new ShareMedia({ dir: mediaDir, transcribe }) });
    const token = new NotifyToken(repo);
    const tok = token.issue();
    const app = shareIngestRoutes(make(), token);
    const send = (b: Buffer, name: string) => {
      const f = new FormData();
      f.append("text", "");
      f.append("file", new File([new Uint8Array(b)], name));
      return app.request("/ingest/share", { method: "POST", headers: { authorization: `Bearer ${tok}` }, body: f });
    };
    return { d, repo, sent, mediaDir, make, send };
  }
  const clip = (d: string) => {
    execFileSync(FFMPEG, ["-v", "error", "-f", "lavfi", "-i", "testsrc=d=2:s=320x240:r=10", "-f", "lavfi", "-i", "sine=d=2", "-shortest", "-pix_fmt", "yuv420p", path.join(d, "v.mov")]);
    return readFileSync(path.join(d, "v.mov"));
  };

  it.skipIf(!existsSync(FFMPEG))("영상 → 바로 201, 뒤에서 장면 8장·받아쓴 글이 첨부로 붙고 보고 턴, 원본은 지운다", async () => {
    const s = mediaSetup(async (f) => (existsSync(f) ? "가짜 말소리" : "없음"));
    const r = await s.send(clip(s.d), "IMG_1.MOV");
    expect(r.status).toBe(201);
    const j = (await r.json()) as { threadId: string; media: number };
    expect(j.media).toBe(1);
    await until(() => s.sent.length === 1);
    expect(s.sent[0]!.blocks).toBe(8);
    expect(s.sent[0]!.prompt).toContain("가짜 말소리");
    expect(s.sent[0]!.prompt).toContain("IMG_1.MOV: 영상 0:02");
    const msgs = s.repo.listMessages(j.threadId);
    expect(msgs[0]!.content).toContain("IMG_1.MOV");
    expect((msgs[1]!.meta as { attachments: { items: unknown[] } }).attachments.items).toHaveLength(9);
    await until(() => readdirSync(s.mediaDir).length === 0);
  });

  it.skipIf(!existsSync(FFMPEG))("받아쓰기가 실패해도 장면으로 답하고 실패를 알린다. 하다 만 일은 다시 켤 때 이어서", async () => {
    const s = mediaSetup(async () => Promise.reject(new Error("키 없음")));
    await s.send(clip(s.d), "a.mov");
    await until(() => s.sent.length === 1);
    expect(s.sent[0]!.prompt).toContain("소리를 받아쓰지 못함");
    await until(() => readdirSync(s.mediaDir).length === 0);
    const t = s.repo.createThread("공유");
    await new ShareMedia({ dir: s.mediaDir, transcribe: async () => "" }).add({ threadId: t.id, text: "", url: null, attachments: [], skipped: [] }, [{ name: "b.mov", bytes: readFileSync(path.join(s.d, "v.mov")) }]);
    expect(await s.make().resume()).toBe(1);
    await until(() => s.sent.length === 2);
    expect(s.sent[1]!.prompt).toContain("b.mov: 영상");
  });
});

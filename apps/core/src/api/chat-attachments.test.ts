// OTTO 대화 첨부(모모 api/chat-attachments.test.ts)(2026-11-12): 받기(한도·형식) → 파일로 저장 + 메시지 meta 목록 → 모델에 블록·글로 → 내려받기 → 대화를 지우면 폴더도
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { OttoLine } from "../otto/line.ts";
import { AttachError, prepareAttachments, safeName } from "../otto/attachments.ts";
import { chatRoutes } from "./chat.ts";

let repo: Repo;
let db: ReturnType<typeof openDb>;
let bus: EventBus;
let line: OttoLine;
let uploads: string;
let sent: { text: string; blocks: unknown[] }[];
let closed: string[];

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").toString("base64");
const PDF = Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64");

beforeEach(() => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-attach-"));
  db = openDb(path.join(dir, "otto.db"));
  repo = new Repo(db);
  bus = new EventBus(repo);
  line = new OttoLine({ repo, bus, ask: null, promptHash: "h", backupDir: path.join(dir, "backups") });
  uploads = path.join(dir, "momo-uploads");
  sent = [];
  closed = [];
});

/** 가짜 런타임: 보낸 글·블록을 모으고 턴은 바로 끝난다 */
const runtime = () =>
  ({
    isBusy: () => false,
    closeThread: (id: string) => void closed.push(id),
    send: (_t: unknown, text: string, opts: { blocks?: unknown[] } = {}) => {
      sent.push({ text, blocks: [...(opts.blocks ?? [])] });
      return { subscribe: (fn: (e: unknown) => void) => (queueMicrotask(() => fn({ type: "done", content: "ok", model: null, meta: {} })), () => {}) };
    },
  }) as never;
const routes = (dir: string | null = uploads) => chatRoutes(repo, bus, runtime(), line.threadId, dir);
const post = (r: ReturnType<typeof routes>, p: string, body?: unknown) => r.request(p, { method: "POST", headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const newThread = async (r: ReturnType<typeof routes>) => ((await (await post(r, "/threads")).json()) as { id: string }).id;

describe("OTTO 대화 첨부", () => {
  it("사진·PDF 는 내용 블록으로, 글 파일은 보낼 글 뒤에 — 메시지에는 목록만 남는다(내용 없음)", async () => {
    const r = routes();
    const id = await newThread(r);
    const res = await post(r, `/threads/${id}/messages`, {
      text: "이것 좀 봐 줘",
      attachments: [
        { kind: "image", name: "화면.png", mime: "image/png", data: PNG },
        { kind: "pdf", name: "계약서.pdf", data: PDF },
        { kind: "text", name: "메모.md", text: "# 할 일\n- 치과" },
      ],
    });
    expect(res.status).toBe(200);
    await res.text();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("이것 좀 봐 줘");
    expect(sent[0]!.text).toContain("(사용자가 이 글에 붙인 파일: 사진 화면.png, PDF 계약서.pdf)");
    expect(sent[0]!.text).toContain("[첨부 파일: 메모.md]\n# 할 일\n- 치과\n[첨부 파일 끝: 메모.md]");
    expect(sent[0]!.blocks).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } },
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: PDF }, title: "계약서.pdf" },
    ]);
    const m = repo.listMessages(id).find((x) => x.role === "user")!;
    expect(m.content).toBe("이것 좀 봐 줘");
    const meta = m.meta as { attachments: { group: string; items: { kind: string; name: string; bytes: number }[] } };
    expect(meta.attachments.items.map((x) => [x.kind, x.name])).toEqual([["image", "화면.png"], ["pdf", "계약서.pdf"], ["text", "메모.md"]]);
    expect(JSON.stringify(m.meta)).not.toContain(PNG);
    expect(readdirSync(path.join(uploads, id, meta.attachments.group)).sort()).toEqual(["0-화면.png", "1-계약서.pdf", "2-메모.md"]);
    // 감사 로그에도 내용은 없다
    expect(JSON.stringify(repo.listAudit(20))).not.toContain(PNG);
  });

  it("첨부만 보내도 된다(글은 비고 OTTO 에게는 「첨부한 파일을 봐 주세요.」), 대화 이름은 첫 파일 이름", async () => {
    const r = routes();
    const id = await newThread(r);
    const res = await post(r, `/threads/${id}/messages`, { text: "", attachments: [{ kind: "image", name: "a.png", mime: "image/png", data: PNG }] });
    expect(res.status).toBe(200);
    await res.text();
    expect(sent[0]!.text).toContain("첨부한 파일을 봐 주세요.");
    expect(repo.getThread(id)!.title).toBe("a.png");
    // 글도 첨부도 없으면 400
    expect((await post(r, `/threads/${id}/messages`, { text: "  " })).status).toBe(400);
  });

  it("내려받기: 그 대화의 그 메시지 것만. 사진은 inline, PDF 는 attachment. 없는 번호·다른 대화는 404", async () => {
    const r = routes();
    const id = await newThread(r);
    await (await post(r, `/threads/${id}/messages`, { text: "x", attachments: [{ kind: "image", name: "a.png", mime: "image/png", data: PNG }, { kind: "pdf", name: "b.pdf", data: PDF }] })).text();
    const m = repo.listMessages(id).find((x) => x.role === "user")!;
    const img = await r.request(`/threads/${id}/messages/${m.id}/attachments/0`);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(img.headers.get("content-disposition")).toMatch(/^inline/);
    expect(Buffer.from(await img.arrayBuffer()).toString("base64")).toBe(PNG);
    expect((await r.request(`/threads/${id}/messages/${m.id}/attachments/1`)).headers.get("content-disposition")).toMatch(/^attachment/);
    expect((await r.request(`/threads/${id}/messages/${m.id}/attachments/2`)).status).toBe(404);
    const other = await newThread(r);
    expect((await r.request(`/threads/${other}/messages/${m.id}/attachments/0`)).status).toBe(404);
  });

  it("한도·형식: 사진 5장, PDF 가 아닌 것, base64 가 아닌 것은 400 이고 아무것도 저장·전송하지 않는다", async () => {
    const r = routes();
    const id = await newThread(r);
    const img = { kind: "image", name: "a.png", mime: "image/png", data: PNG };
    for (const attachments of [[img, img, img, img, img], [{ kind: "pdf", name: "x.pdf", data: PNG }], [{ kind: "image", name: "a.png", mime: "image/png", data: "한글" }], [{ kind: "image", name: "a.heic", mime: "image/heic", data: PNG }]]) {
      const res = await post(r, `/threads/${id}/messages`, { text: "x", attachments });
      expect(res.status).toBe(400);
    }
    expect(sent).toEqual([]);
    expect(repo.listMessages(id)).toEqual([]);
    expect(existsSync(path.join(uploads, id))).toBe(false);
    expect(() => prepareAttachments(uploads, id, [{ kind: "pdf", name: "x.pdf", data: PNG }])).toThrow(AttachError);
  });

  it("첨부 폴더가 없는 core(시험)는 첨부를 거절하고, 글만 보내기는 그대로", async () => {
    const r = routes(null);
    const id = await newThread(r);
    expect((await post(r, `/threads/${id}/messages`, { text: "x", attachments: [{ kind: "text", name: "a.txt", text: "a" }] })).status).toBe(400);
    const ok = await post(r, `/threads/${id}/messages`, { text: "글만" });
    expect(ok.status).toBe(200);
    await ok.text();
    expect(sent).toEqual([{ text: expect.stringContaining("글만"), blocks: [] }]);
  });

  it("하나의 대화로 옮겨 온 말(v50 meta.fromThread)의 첨부는 옛 대화 폴더에서 내려받는다(O-70)", async () => {
    const r = routes();
    const id = await newThread(r);
    await (await post(r, `/threads/${id}/messages`, { text: "x", attachments: [{ kind: "image", name: "a.png", mime: "image/png", data: PNG }] })).text();
    const m = repo.listMessages(id).find((x) => x.role === "user")!;
    // v50 이 하는 일과 같게: 말을 하나의 대화로, 출처는 meta.fromThread(파일은 옛 대화 폴더에 그대로)
    db.prepare("UPDATE messages SET thread_id = ?, meta = json_set(meta, '$.fromThread', json_object('id', thread_id, 'title', 'x', 'v', 50)) WHERE id = ?").run(line.threadId, m.id);
    const img = await r.request(`/threads/${line.threadId}/messages/${m.id}/attachments/0`);
    expect(img.status).toBe(200);
    expect(Buffer.from(await img.arrayBuffer()).toString("base64")).toBe(PNG);
    expect((await r.request(`/threads/${id}/messages/${m.id}/attachments/0`)).status).toBe(404);
  });

  it("대화를 지우면 그 대화의 첨부 폴더도 지운다", async () => {
    const r = routes();
    const id = await newThread(r);
    await (await post(r, `/threads/${id}/messages`, { text: "x", attachments: [{ kind: "text", name: "a.txt", text: "a" }] })).text();
    expect(existsSync(path.join(uploads, id))).toBe(true);
    expect((await post(r, `/threads/${id}/archive`)).status).toBe(200);
    expect(existsSync(path.join(uploads, id))).toBe(false);
  });

  it("저장 이름은 경로 조각·제어 글자를 뺀다", () => {
    expect(safeName("../../etc/passwd")).toBe("_.._etc_passwd");
    expect(safeName("a\u0000b.txt")).toBe("ab.txt");
    expect(safeName("...")).toBe("file");
  });
});

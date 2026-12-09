// 보관함 모듈·API·도구 시험(U24): 실제 모듈 목록으로 core 를 만들고(OTTO_SECRETS=memory) /api/vault 와 도구 묶음 vault 를 부른다. 값은 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { formatKey, generateKey, VAULT_KEY_NAME } from "../vault/crypto.ts";
import { MODULES } from "./index.ts";

const PLAIN = "가짜-값-api-needle";

let core: Core;
beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-vault-api-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

const call = async (method: string, url: string, body?: unknown) => {
  const r = await core.web.request(`/api${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, headers: r.headers, body: (await r.json()) as Record<string, any> };
};

const putKey = () => core.ctx.secrets.set(VAULT_KEY_NAME, formatKey(generateKey()));
const reads = () => core.ctx.repo.listAudit(1000).filter((a) => a.action === "vault.read");

describe("보관함 API", () => {
  it("열쇠가 없으면 status 밖 경로가 503 과 까닭(no_key)을 준다", async () => {
    const st = await call("GET", "/vault/status");
    expect(st.status).toBe(200);
    expect(st.body).toMatchObject({ ok: false, reason: "no_key", items: 0 });
    expect(st.body.message).toContain("vault-key.mjs");
    for (const [m, u, b] of [
      ["GET", "/vault"],
      ["POST", "/vault", { title: "가짜", value: PLAIN }],
      ["POST", "/vault/1/reveal"],
      ["PUT", "/vault/ext/x", { title: "가짜", value: PLAIN }],
    ] as const) {
      const r = await call(m, u, b);
      expect(r.status, `${m} ${u}`).toBe(503);
      expect(r.body).toMatchObject({ error: "vault_unavailable", reason: "no_key" });
      expect(r.body.message).toBeTruthy();
    }
  });

  it("만들기 → 목록(값 없음) → 값 읽기마다 vault.read 한 줄(값 없음) → 고치기 → 지우기", async () => {
    await putKey();
    const made = await call("POST", "/vault", { title: "가짜 와이파이", kind: "password", value: PLAIN, account: "fake-ssid" });
    expect(made.status).toBe(201);
    const id = made.body.item.id as number;
    expect(JSON.stringify(made.body)).not.toContain(PLAIN);
    const list = await call("GET", "/vault");
    expect(list.body.items.map((i: { id: number }) => i.id)).toEqual([id]);
    expect(JSON.stringify(list.body)).not.toContain(PLAIN);
    expect(reads()).toHaveLength(0);
    for (let i = 1; i <= 2; i++) {
      const r = await call("POST", `/vault/${id}/reveal`);
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.body.item).toMatchObject({ value: PLAIN, account: "fake-ssid" });
      expect(reads()).toHaveLength(i);
    }
    expect(reads()[0]).toMatchObject({ actor: "me", action: "vault.read", target: `vault:${id}`, detail: { via: "api" } });
    expect(JSON.stringify(core.ctx.repo.listAudit(1000))).not.toContain(PLAIN);
    expect((await call("PATCH", `/vault/${id}`, { title: "고친 이름" })).body.item.title).toBe("고친 이름");
    expect((await call("POST", "/vault/999/reveal")).status).toBe(404);
    expect((await call("POST", "/vault", { value: "이름 없음" })).status).toBe(400);
    expect((await call("DELETE", `/vault/${id}`)).status).toBe(200);
    expect((await call("GET", `/vault/${id}`)).status).toBe(404);
  });

  it("PUT /vault/ext/:extId 를 두 번 부르면 한 줄", async () => {
    await putKey();
    const a = await call("PUT", "/vault/ext/row-1", { title: "가짜", value: "v1" });
    const b = await call("PUT", "/vault/ext/row-1", { title: "가짜", value: "v2" });
    expect([a.status, b.status]).toEqual([201, 200]);
    expect((await call("GET", "/vault")).body.items).toHaveLength(1);
  });

  it("다른 열쇠로 바뀌면 503 wrong_key", async () => {
    await putKey();
    const id = (await call("POST", "/vault", { title: "가짜", value: PLAIN })).body.item.id;
    await putKey();
    core.ctx.services.get("vault")!.forgetKey();
    const r = await call("POST", `/vault/${id}/reveal`);
    expect(r.status).toBe(503);
    expect(r.body.reason).toBe("wrong_key");
  });
});

describe("보관함 도구", () => {
  it("묶음 vault 가 등록되고, vault_read 도 부를 때마다 vault.read(actor agent·via agent) 한 줄", async () => {
    const tools = core.ctx.services.get("agent")!.tools;
    expect(tools.names()).toContain("vault");
    expect(tools.tools("vault").map((t) => [t.name, t.kind])).toEqual([
      ["vault_list", "read"],
      ["vault_read", "read"],
    ]);
    // 열쇠 없음 → 도구 오류(까닭)
    expect((await tools.invoke("vault", "vault_list", {}, { threadId: "t1" })).isError).toBe(true);
    await putKey();
    const id = (await call("POST", "/vault", { title: "가짜 은행", kind: "bank", value: PLAIN })).body.item.id as number;
    const listed = await tools.invoke("vault", "vault_list", { query: "은행" }, { threadId: "t1" });
    expect(listed.content[0]!.text).toContain(`id: ${id}`);
    expect(listed.content[0]!.text).not.toContain(PLAIN);
    expect(reads()).toHaveLength(0);
    const r = await tools.invoke("vault", "vault_read", { id }, { threadId: "t1" });
    expect(r.content[0]!.text).toContain(PLAIN);
    expect(reads()).toHaveLength(1);
    expect(reads()[0]).toMatchObject({ actor: "agent", detail: { via: "agent", threadId: "t1", ok: true } });
    expect(JSON.stringify(reads())).not.toContain(PLAIN);
    expect((await tools.invoke("vault", "vault_read", { id: 999 }, { threadId: "t1" })).isError).toBe(true);
  });
});

describe("미리 보기 보관함 열쇠(D2-5 고칠 점 10)", () => {
  it("시험 모드이거나 폴더 이름이 preview* 일 때만 그 폴더의 preview-vault.key 를 읽고, 그 밖에는 비밀 저장소 그대로", async () => {
    const { previewVaultSecrets, PREVIEW_VAULT_KEY_FILE } = await import("./vault.ts");
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "otto-vk-"));
    const prev = path.join(root, "preview");
    const real = path.join(root, "data");
    for (const d of [prev, real]) {
      fs.mkdirSync(d);
      fs.writeFileSync(path.join(d, PREVIEW_VAULT_KEY_FILE), "v1:fake\n");
    }
    const store = { get: async (n: string) => (n === "otto-vault-key" ? "from-keychain" : "other") };
    expect(await previewVaultSecrets(store, { dataDir: prev, testMode: false }).get("otto-vault-key")).toBe("v1:fake");
    expect(await previewVaultSecrets(store, { dataDir: prev, testMode: false }).get("x")).toBe("other");
    expect(await previewVaultSecrets(store, { dataDir: real, testMode: false }).get("otto-vault-key")).toBe("from-keychain");
    expect(await previewVaultSecrets(store, { dataDir: real, testMode: true }).get("otto-vault-key")).toBe("v1:fake");
    fs.rmSync(root, { recursive: true, force: true });
  });
});

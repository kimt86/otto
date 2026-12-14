// 비밀 보관함 API(U24) — web 리스너 /api/vault 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 모두 감사 로그(actor me).
//   GET    /vault/status            열쇠 상태 {ok, keyVersion | reason·message, items}(값 없음)
//   GET    /vault                   목록(값 없음)
//   GET    /vault/:id               하나의 메타(값 없음)
//   POST   /vault/:id/reveal        값 읽기(값·계정·메모) — 부를 때마다 감사 로그 vault.read 한 줄. 읽기도 POST(캐시·미리 가져오기로 안 불리게)
//   POST   /vault                   만들기 {title, kind?, tags?, date?, value, account?, note?, extId?, sourceLineId?}
//   PUT    /vault/ext/:extId        ext_id 로 넣거나 고치기
//   PATCH  /vault/:id               고치기(준 칸만)
//   DELETE /vault/:id
// 열쇠가 없거나 틀리면 /vault/status 밖의 모든 경로가 503 {error:"vault_unavailable", reason, message} — 화면(U39)이 한 곳에서 안내 글을 띄우게.
// (목록은 암호문을 열지 않지만, 열쇠 없이 목록만 보이면 값을 못 여는 까닭을 화면마다 따로 알려야 해서 같이 막는다)
import { Hono, type Context } from "hono";
import { VaultError, VaultUnavailable, type VaultService } from "../vault/service.ts";
import { t } from "../i18n.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(c: Context, e: unknown) {
  if (e instanceof VaultUnavailable) return c.json({ error: "vault_unavailable", reason: e.reason, message: e.message }, 503);
  if (e instanceof VaultError) {
    if (e.code === "not_found") return c.json({ error: "not_found", message: e.message }, 404);
    if (e.code === "decrypt_failed") return c.json({ error: "vault_unavailable", reason: "decrypt_failed", message: e.message }, 503);
    return c.json({ error: "invalid", message: e.message }, 400);
  }
  throw e;
}

const idOf = (s: string | undefined): number | null => {
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function vaultRoutes(vault: VaultService): Hono {
  const app = new Hono();

  const keyGate = async (c: Context, next: () => Promise<void>) => {
    try {
      await vault.key();
    } catch (e) {
      return fail(c, e);
    }
    await next();
  };

  app.get("/vault/status", async (c) => c.json(await vault.status()));

  // status 밖 모든 경로: 열쇠부터 확인
  app.use("/vault", keyGate);
  app.use("/vault/*", async (c, next) => (c.req.path.endsWith("/vault/status") ? next() : keyGate(c, next)));

  app.get("/vault", (c) => c.json({ items: vault.list() }));

  app.get("/vault/:id", (c) => {
    const id = idOf(c.req.param("id"));
    const it = id ? vault.get(id) : undefined;
    return it ? c.json({ item: it }) : c.json({ error: "not_found" }, 404);
  });

  app.post("/vault/:id/reveal", async (c) => {
    const id = idOf(c.req.param("id"));
    if (!id) return c.json({ error: "not_found" }, 404);
    try {
      const it = await vault.reveal(id, { actor: "me", via: "api" });
      c.header("cache-control", "no-store");
      return c.json({ item: it });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/vault", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const { extId, sourceLineId, ...input } = b;
      return c.json({ item: await vault.create(input, { actor: "me", extId, sourceLineId }) }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.put("/vault/ext/:extId", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const { extId: _ignored, sourceLineId, ...input } = b;
      const r = await vault.upsertByExtId(c.req.param("extId"), input, { actor: "me", sourceLineId });
      return c.json(r, r.created ? 201 : 200);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.patch("/vault/:id", async (c) => {
    const id = idOf(c.req.param("id"));
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const it = id ? await vault.update(id, b, { actor: "me" }) : undefined;
      return it ? c.json({ item: it }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.delete("/vault/:id", async (c) => {
    const id = idOf(c.req.param("id"));
    const ok = id ? await vault.delete(id, { actor: "me" }) : false;
    return ok ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  return app;
}

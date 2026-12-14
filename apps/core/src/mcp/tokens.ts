// 외부 도구(MCP) 토큰(2026-12-07 사용자 「테오가 모모(OTTO) 실시간 듣기에 붙어 회의하면서 작업」).
// 사용자가 설정 화면(웹, Access 뒤)에서 이름을 붙여 만들고 지운다. 토큰 값은 만든 응답에만 실리고 DB(kv mcp.tokens)에는 sha256 해시만.
// 비교는 해시끼리 timingSafeEqual 로, 모든 토큰을 끝까지 돈다(시간 일정). g2 기기 토큰(g2/service.ts tokenOk)과 같은 방식.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Repo } from "../db/repo.ts";
import { t as tr } from "../i18n.ts";

export const MCP_TOKENS_KEY = "mcp.tokens";
/** 토큰 앞머리 — 비밀 찾기 도구가 알아보게 */
export const MCP_TOKEN_PREFIX = "otto_mcp_";
export const MCP_TOKEN_MAX = 20;
export const MCP_NAME_MAX = 40;
/** 마지막 사용 시각은 이만큼에 한 번만 적는다(긴 폴링이 25초마다 kv 를 쓰지 않게) */
export const TOUCH_EVERY_MS = 60_000;

interface Stored {
  id: string;
  name: string;
  tokenHash: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export type McpTokenInfo = Omit<Stored, "tokenHash">;

const hash = (t: string) => createHash("sha256").update(t).digest();

export class McpTokenStore {
  private readonly repo: Pick<Repo, "getKv" | "setKv" | "audit">;
  private readonly now: () => number;

  constructor(repo: Pick<Repo, "getKv" | "setKv" | "audit">, now: () => number = Date.now) {
    this.repo = repo;
    this.now = now;
  }

  list(): McpTokenInfo[] {
    return this.load().map(({ tokenHash: _h, ...t }) => t);
  }

  /** 새 토큰(값은 이 반환에만). 이름이 비었거나 너무 많으면 오류 */
  create(name: string, actor: string): McpTokenInfo & { token: string } {
    const n = name.trim().replace(/\s+/g, " ");
    if (!n || n.length > MCP_NAME_MAX) throw new Error(tr("coreAgent.mcpNameLength", { max: MCP_NAME_MAX }));
    const list = this.load();
    if (list.length >= MCP_TOKEN_MAX) throw new Error(tr("coreAgent.mcpTokenMax", { max: MCP_TOKEN_MAX }));
    const token = MCP_TOKEN_PREFIX + randomBytes(32).toString("base64url");
    const t: Stored = { id: randomUUID(), name: n, tokenHash: hash(token).toString("hex"), createdAt: new Date(this.now()).toISOString(), lastUsedAt: null };
    this.save([...list, t]);
    this.repo.audit(actor, "mcp.token.create", t.id, { name: n });
    const { tokenHash: _h, ...info } = t;
    return { ...info, token };
  }

  /** 지우면 다음 요청부터 바로 막힌다(캐시 없음 — 요청마다 kv 를 읽는다) */
  remove(id: string, actor: string): boolean {
    const list = this.load();
    const t = list.find((x) => x.id === id);
    if (!t) return false;
    this.save(list.filter((x) => x.id !== id));
    this.repo.audit(actor, "mcp.token.delete", id, { name: t.name });
    return true;
  }

  /** 맞는 토큰이면 그 id·이름(마지막 사용 시각도 적음), 아니면 null */
  verify(token: string): { id: string; name: string } | null {
    if (!token || token.length > 200) return null;
    const h = hash(token);
    const list = this.load();
    let found: Stored | null = null;
    for (const t of list) {
      const stored = Buffer.from(t.tokenHash, "hex");
      if (stored.length === h.length && timingSafeEqual(stored, h) && !found) found = t;
    }
    if (!found) return null;
    const now = this.now();
    if (!found.lastUsedAt || now - Date.parse(found.lastUsedAt) >= TOUCH_EVERY_MS) {
      found.lastUsedAt = new Date(now).toISOString();
      this.save(list);
    }
    return { id: found.id, name: found.name };
  }

  private load(): Stored[] {
    try {
      const v = JSON.parse(this.repo.getKv(MCP_TOKENS_KEY) ?? "[]") as unknown;
      return Array.isArray(v) ? (v as Stored[]).filter((t) => t && typeof t.id === "string" && typeof t.tokenHash === "string") : [];
    } catch {
      return [];
    }
  }

  private save(list: Stored[]): void {
    this.repo.setKv(MCP_TOKENS_KEY, JSON.stringify(list));
  }
}

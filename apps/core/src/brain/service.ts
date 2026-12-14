// 두뇌 서비스(O-51 ①): 역할별 고름(kv brain.settings)을 읽고 쓰며, 고름대로 제공자를 만들어 준다(BrainRouter·ChatBrainPort).
// 기본값은 두 역할 모두 claude-sdk — 이때 provider()·queryFor() 는 null 이라 부르는 곳이 원래 Agent SDK 길을 그대로 탄다.
// 열쇠는 비밀 저장소(Keychain otto-*)에만. 어떤 API 도 열쇠 값을 돌려주지 않는다 — 있음/없음만.
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { SecretStore } from "@otto/connector-google";
import { KEYCHAIN_NAMES, type Config } from "../config.ts";
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";
import { MCP_PATH } from "../mcp/server.ts";
import type { McpTokenStore } from "../mcp/tokens.ts";
import { cliChatQuery, openAiChatQuery, type ChatBrainPort, type ChatOpenContext } from "./chat.ts";
import { CliProvider, findOnPath, type SpawnFn } from "./cli.ts";
import { OpenAiCompatibleProvider, type FetchFn } from "./openai.ts";
import { CLI_PRESETS, cliPreset, OPENAI_PRESETS, openAiPreset, PROVIDERS } from "./presets.ts";
import type { BrainRouter } from "./router.ts";
import { BRAIN_ROLES, PROVIDER_IDS, type BrainRole, type BrainSettings, type ModelProvider, type RoleSelection } from "./types.ts";
import type { QueryFn } from "../agent/session.ts";

/** CLI 프리셋 설명 글(화면) — presets.ts 의 note 는 코드 설명으로 남고, 화면에는 주인 언어로 */
const CLI_NOTE = { claude: "coreApi.brainCliNoteClaude", opencode: "coreApi.brainCliNoteOpencode", custom: "coreApi.brainCliNoteCustom" } as const;

export const BRAIN_SETTINGS_KEY = "brain.settings";
/** cli 가 OTTO MCP 에 붙을 토큰 이름(설정 화면 「외부 도구」 목록에 보임) */
// i18n-ignore — 저장된 토큰 이름(찾기 열쇠)
export const BRAIN_MCP_TOKEN_NAME = "OTTO 두뇌(CLI)";

export const DEFAULT_BRAIN_SETTINGS: BrainSettings = { roles: { chat: { provider: "claude-sdk" }, light: { provider: "claude-sdk" } } };

const MODEL_RE = /^[\w.:/@+-]{1,200}$/;

const Selection = z
  .object({
    provider: z.enum(PROVIDER_IDS),
    preset: z.string().max(40).optional(),
    model: z.string().trim().max(200).optional(),
    baseUrl: z.string().trim().max(500).optional(),
    command: z.array(z.string().max(500)).min(1).max(20).optional(),
  })
  .strict();

const isLocalHttp = (u: URL) => u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1" || u.hostname === "[::1]");

/** 고름 하나 검사 → 깨끗한 고름(쓰지 않는 칸은 뺌). 틀리면 Error(사람이 읽을 글) */
export function cleanSelection(raw: unknown): RoleSelection {
  const r = Selection.safeParse(raw);
  if (!r.success) throw new Error(t("coreApi.brainBadSelection", { why: r.error.issues.map((i) => `${i.path.join(".") || t("coreApi.wholeInput")} ${i.message}`).join("; ") }));
  const s = r.data;
  const model = s.model || undefined;
  if (model !== undefined && !MODEL_RE.test(model)) throw new Error(t("coreApi.brainModelBadChars"));
  if (s.provider === "claude-sdk") return { provider: "claude-sdk" };
  if (s.provider === "openai-compatible") {
    const p = openAiPreset(s.preset);
    if (!p) throw new Error(t("coreApi.brainNotOpenAiPreset", { preset: s.preset ?? t("coreApi.brainNone") }));
    if (!model) throw new Error(t("coreApi.brainOpenAiNeedsModel"));
    if (p.id !== "custom") return { provider: s.provider, preset: p.id, model };
    let u: URL;
    try {
      u = new URL(s.baseUrl ?? "");
    } catch {
      throw new Error(t("coreApi.brainUrlNotUrl"));
    }
    if (u.protocol !== "https:" && !isLocalHttp(u)) throw new Error(t("coreApi.brainUrlNotHttps"));
    return { provider: s.provider, preset: "custom", model, baseUrl: u.toString().replace(/\/+$/, "") };
  }
  const p = cliPreset(s.preset);
  if (!p) throw new Error(t("coreApi.brainNotCliPreset", { preset: s.preset ?? t("coreApi.brainNone") }));
  if (p.id === "custom") {
    if (!s.command?.[0]?.trim()) throw new Error(t("coreApi.brainCommandEmpty"));
    return { provider: "cli", preset: "custom", command: s.command, ...(model ? { model } : {}) };
  }
  return { provider: "cli", preset: p.id, ...(model ? { model } : {}) };
}

export interface BrainServiceDeps {
  cfg: Pick<Config, "dataDir" | "machinePort">;
  repo: Pick<Repo, "getKv" | "setKv" | "audit">;
  secrets: SecretStore;
  /** OTTO MCP 토큰 저장소(mcp 모듈 — 부를 때 찾는다). 없으면 cli 는 도구 없이 */
  mcpTokens?: () => McpTokenStore | undefined;
  fetch?: FetchFn;
  spawn?: SpawnFn;
  /** 실행 파일 찾기(시험이 가짜로) */
  findBin?: (bin: string) => string | null;
  log?: (m: string) => void;
}

export class BrainService implements BrainRouter, ChatBrainPort {
  private readonly d: BrainServiceDeps;
  private cache: BrainSettings | null = null;
  private readonly providers = new Map<string, ModelProvider>();
  private readonly listeners = new Set<(s: BrainSettings) => void>();

  constructor(d: BrainServiceDeps) {
    this.d = d;
  }

  /** 지금 고름(kv 가 비었거나 깨졌으면 기본값 — 깨진 역할만 claude-sdk 로) */
  settings(): BrainSettings {
    if (this.cache) return this.cache;
    let raw: unknown = null;
    try {
      raw = JSON.parse(this.d.repo.getKv(BRAIN_SETTINGS_KEY) ?? "null");
    } catch {
      raw = null;
    }
    const roles = { ...DEFAULT_BRAIN_SETTINGS.roles };
    const src = raw && typeof raw === "object" ? (raw as { roles?: Record<string, unknown> }).roles : undefined;
    for (const role of BRAIN_ROLES) {
      if (!src?.[role]) continue;
      try {
        roles[role] = cleanSelection(src[role]);
      } catch (e) {
        this.d.log?.(`두뇌 고름(${role})이 깨져 claude-sdk 로: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    this.cache = { roles };
    return this.cache;
  }

  /** 역할 고름 바꾸기(주지 않은 역할은 그대로). 틀리면 Error */
  update(patch: Partial<Record<BrainRole, unknown>>, actor = "me"): BrainSettings {
    const cur = this.settings();
    const roles = { ...cur.roles };
    for (const role of BRAIN_ROLES) if (patch[role] !== undefined) roles[role] = cleanSelection(patch[role]);
    const next: BrainSettings = { roles };
    this.d.repo.setKv(BRAIN_SETTINGS_KEY, JSON.stringify(next));
    this.cache = next;
    this.providers.clear();
    // 감사 로그: 제공자·프리셋·모델만(주소·명령 글은 남기지 않음)
    this.d.repo.audit(actor, "brain.settings.update", "brain", {
      roles: Object.fromEntries(BRAIN_ROLES.map((r) => [r, { provider: roles[r].provider, preset: roles[r].preset ?? null, model: roles[r].model ?? null }])),
    });
    for (const l of this.listeners) {
      try {
        l(next);
      } catch {
        // 듣는 쪽 실패는 저장을 바꾸지 않는다
      }
    }
    return next;
  }

  /** 고름이 바뀌면 부를 곳(agent 모듈 — 쉬는 대화 세션을 닫아 다음 말에 새 제공자로 열게) */
  onChange(fn: (s: BrainSettings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** BrainRouter: 그 역할의 claude-sdk 밖 제공자(claude-sdk 면 null) */
  provider(role: BrainRole): ModelProvider | null {
    const sel = this.settings().roles[role];
    if (sel.provider === "claude-sdk") return null;
    const key = JSON.stringify(sel);
    const hit = this.providers.get(key);
    if (hit) return hit;
    const p = this.build(sel);
    this.providers.set(key, p);
    return p;
  }

  /** ChatBrainPort: chat 역할이 claude-sdk 밖이면 그 대화 QueryFn */
  queryFor(ctx: ChatOpenContext): QueryFn | null {
    const p = this.provider("chat");
    if (!p) return null;
    const sel = this.settings().roles.chat;
    if (p instanceof OpenAiCompatibleProvider) return openAiChatQuery(p, ctx);
    if (p instanceof CliProvider) return cliChatQuery(p, sel.model ?? sel.preset ?? "cli");
    return null;
  }

  private build(sel: RoleSelection): ModelProvider {
    if (sel.provider === "openai-compatible") {
      const preset = openAiPreset(sel.preset)!;
      return new OpenAiCompatibleProvider({
        label: preset.label,
        baseUrl: preset.id === "custom" ? sel.baseUrl! : preset.baseUrl,
        model: sel.model!,
        apiKey: () => this.d.secrets.get(preset.keyName),
        ...(this.d.fetch ? { fetch: this.d.fetch } : {}),
      });
    }
    const preset = cliPreset(sel.preset)!;
    const cwd = path.join(this.d.cfg.dataDir, "brain", "cli-workdir");
    mkdirSync(cwd, { recursive: true });
    return new CliProvider({
      preset,
      cwd,
      ...(sel.model ? { model: sel.model } : {}),
      ...(sel.command ? { command: sel.command } : {}),
      ...(preset.mcp && this.d.mcpTokens ? { mcpConfig: () => this.mcpConfigFile() } : {}),
      ...(this.d.spawn ? { spawn: this.d.spawn } : {}),
    });
  }

  /**
   * cli 용 MCP 설정 파일(dataDir/brain/mcp.json, 0600): 이 맥의 machine 리스너 /mcp + Bearer 토큰.
   * 토큰은 비밀 저장소에 두고, 없으면 MCP 토큰 저장소에서 새로 만들어 넣는다(설정 화면 「외부 도구」에 「OTTO 두뇌(CLI)」로 보임).
   * 토큰을 인자에 싣지 않으려고 파일로 넘긴다. 못 만들면 null(도구 없이).
   */
  async mcpConfigFile(): Promise<string | null> {
    try {
      const name = KEYCHAIN_NAMES.brainMcpToken;
      let token = await this.d.secrets.get(name);
      if (!token) {
        const store = this.d.mcpTokens?.();
        if (!store) return null;
        token = store.create(BRAIN_MCP_TOKEN_NAME, "core").token;
        await this.d.secrets.set(name, token);
      }
      const dir = path.join(this.d.cfg.dataDir, "brain");
      mkdirSync(dir, { recursive: true });
      const file = path.join(dir, "mcp.json");
      const body = { mcpServers: { otto: { type: "http", url: `http://127.0.0.1:${this.d.cfg.machinePort}${MCP_PATH}`, headers: { Authorization: `Bearer ${token}` } } } };
      writeFileSync(file, JSON.stringify(body), { mode: 0o600 });
      chmodSync(file, 0o600);
      return file;
    } catch (e) {
      this.d.log?.(`두뇌 MCP 설정을 못 만듦(도구 없이): ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  /** 열쇠 넣기(프리셋 id). 값은 돌려주지 않는다 */
  async setKey(presetId: string, value: string, actor = "me"): Promise<void> {
    const p = openAiPreset(presetId);
    if (!p) throw new Error(t("coreApi.brainNoKeyPreset", { preset: presetId }));
    const v = value.trim();
    if (!v || v.length > 1000 || /\s/.test(v)) throw new Error(t("coreApi.brainBadKey"));
    await this.d.secrets.set(p.keyName, v);
    this.d.repo.audit(actor, "brain.key.set", p.keyName, {});
  }

  async deleteKey(presetId: string, actor = "me"): Promise<void> {
    const p = openAiPreset(presetId);
    if (!p) throw new Error(t("coreApi.brainNoKeyPresetDelete", { preset: presetId }));
    await this.d.secrets.delete(p.keyName);
    this.d.repo.audit(actor, "brain.key.delete", p.keyName, {});
  }

  /** GET /api/brain — 제공자·프리셋·고름·열쇠 있음·CLI 설치. 열쇠 값은 없다 */
  async status(): Promise<unknown> {
    const find = this.d.findBin ?? ((b: string) => findOnPath(b));
    const settings = this.settings();
    const openai = await Promise.all(
      OPENAI_PRESETS.map(async (p) => ({ id: p.id, label: p.id === "custom" ? t("coreApi.brainPresetCustomUrl") : p.label, baseUrl: p.baseUrl, keyName: p.keyName, modelExample: p.modelExample, keySet: !!(await this.d.secrets.get(p.keyName).catch(() => undefined)) })),
    );
    const customCmd = [settings.roles.chat, settings.roles.light].find((s) => s.provider === "cli" && s.preset === "custom")?.command?.[0];
    const cli = CLI_PRESETS.map((p) => {
      const bin = p.id === "custom" ? (customCmd ?? "") : p.bin;
      return { id: p.id, label: p.id === "custom" ? t("coreApi.brainPresetCustomCommand") : p.label, bin, installed: bin ? !!find(bin) : false, tools: p.mcp ? "mcp" : "none", note: t(CLI_NOTE[p.id]) };
    });
    return {
      providers: PROVIDERS,
      roles: [
        { id: "chat", label: t("coreApi.brainRoleChat") },
        { id: "light", label: t("coreApi.brainRoleLight") },
      ],
      presets: { "openai-compatible": openai, cli },
      selection: settings.roles,
      keys: Object.fromEntries(openai.map((p) => [p.id, p.keySet])),
      // 화면 맨 아래 설명 — 사람이 읽는 말로(O-51 ②-2a: 예전 「claude-sdk 는 … OTTO_MODEL_LIGHT·CHAT·HEAVY …」 개발자 글을 고침)
      notes: [t("coreApi.brainNoteModels"), t("coreApi.brainNoteVideo")],
    };
  }
}

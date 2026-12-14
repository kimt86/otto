// 주인 설정(O-51 ②-1): 이름·언어·시간대 — 한 사람당 OTTO 하나라 「1인 가정」을 코드가 아니라 이 설정에서 받는다.
// kv owner.settings(JSON). 비어 있으면 env(OTTO_OWNER_NAME·OTTO_LANGUAGE·OTTO_TIME_ZONE) → 기본(「사용자」·ko·Asia/Seoul) — 운영은 kv 가 없어 지금 그대로.
// 켤 때 applyOwnerSettings 가 cfg 를 고치고 @otto/shared/tz 에 시간대를 넣는다. 화면에서 바꾸면 cfg 를 바로 고친다
// (부를 때마다 cfg 를 읽는 곳 — 비서 지시문 등 — 은 바로, 켤 때 한 번 읽은 곳은 다시 켠 뒤에).
import { isTimeZone, setOwnerTimeZone } from "@otto/shared/tz";
import type { Config, OwnerLanguage } from "../config.ts";
import { setLanguage, t } from "../i18n.ts";
import type { Repo } from "../db/repo.ts";

export const OWNER_SETTINGS_KEY = "owner.settings";

export interface StoredOwnerSettings {
  name?: string;
  language?: OwnerLanguage;
  timeZone?: string;
  /** 첫 실행 마법사를 마친 때(ISO) — 자체 로그인(builtin)에서 이 값이 없으면 웹이 마법사를 띄운다 */
  setupDoneAt?: string;
}

export interface OwnerSettingsView {
  name: string;
  language: OwnerLanguage;
  timeZone: string;
  setupDoneAt: string | null;
  /** 값이 어디서 왔나(설정 화면 설명용) */
  from: { name: "settings" | "env" | "default"; timeZone: "settings" | "env" | "default" };
}

export const OWNER_NAME_MAX = 40;

type Kv = Pick<Repo, "getKv" | "setKv">;

export function readOwnerSettings(repo: Kv): StoredOwnerSettings {
  try {
    const v = JSON.parse(repo.getKv(OWNER_SETTINGS_KEY) ?? "{}") as StoredOwnerSettings;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** 고칠 값 검사 → 깨끗한 값. 틀리면 Error(사람이 읽을 글) */
export function cleanOwnerPatch(raw: unknown): Partial<StoredOwnerSettings> {
  if (!raw || typeof raw !== "object") throw new Error(t("coreApi.ownerNoPatch"));
  const b = raw as Record<string, unknown>;
  const out: Partial<StoredOwnerSettings> = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string") throw new Error(t("coreApi.ownerNameNotText"));
    const n = b.name.trim().replace(/\s+/g, " ");
    if (!n) throw new Error(t("coreApi.ownerNameEmpty"));
    if ([...n].length > OWNER_NAME_MAX) throw new Error(t("coreApi.ownerNameTooLong", { max: OWNER_NAME_MAX }));
    if (/[\u0000-\u001f<>]/.test(n)) throw new Error(t("coreApi.ownerNameBadChars"));
    out.name = n;
  }
  if (b.language !== undefined) {
    if (b.language !== "ko" && b.language !== "en") throw new Error(t("coreApi.ownerBadLanguage"));
    out.language = b.language;
  }
  if (b.timeZone !== undefined) {
    if (!isTimeZone(b.timeZone)) throw new Error(t("coreApi.ownerBadTimeZone"));
    out.timeZone = b.timeZone;
  }
  return out;
}

export class OwnerSettings {
  private readonly env: { name: string; timeZone: string; language: OwnerLanguage; nameFromEnv: boolean; tzFromEnv: boolean };

  private readonly repo: Kv;
  private readonly cfg: Config;

  constructor(repo: Kv, cfg: Config, env: NodeJS.ProcessEnv = process.env) {
    this.repo = repo;
    this.cfg = cfg;
    this.env = {
      name: cfg.ownerName,
      timeZone: cfg.timeZone,
      language: cfg.language,
      nameFromEnv: !!env.OTTO_OWNER_NAME?.trim(),
      tzFromEnv: !!env.OTTO_TIME_ZONE?.trim(),
    };
  }

  view(): OwnerSettingsView {
    const s = readOwnerSettings(this.repo);
    return {
      name: s.name ?? this.env.name,
      language: s.language ?? this.env.language,
      timeZone: s.timeZone && isTimeZone(s.timeZone) ? s.timeZone : this.env.timeZone,
      setupDoneAt: s.setupDoneAt ?? null,
      from: {
        name: s.name ? "settings" : this.env.nameFromEnv ? "env" : "default",
        timeZone: s.timeZone ? "settings" : this.env.tzFromEnv ? "env" : "default",
      },
    };
  }

  /** 켤 때·고친 뒤: cfg 와 전역 시간대·언어(i18n — 푸시·API 글·답 언어)에 넣는다 */
  apply(): void {
    const v = this.view();
    this.cfg.ownerName = v.name;
    this.cfg.language = v.language;
    setLanguage(v.language);
    this.cfg.timeZone = v.timeZone;
    if (!setOwnerTimeZone(v.timeZone)) setOwnerTimeZone(null);
  }

  update(patch: Partial<StoredOwnerSettings>): OwnerSettingsView {
    const next = { ...readOwnerSettings(this.repo), ...patch };
    this.repo.setKv(OWNER_SETTINGS_KEY, JSON.stringify(next));
    this.apply();
    return this.view();
  }

  markSetupDone(at: string): OwnerSettingsView {
    return this.update({ setupDoneAt: at });
  }
}

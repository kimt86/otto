// 글 묶음 짝 검사(O-51 ②-2a) — CI(pnpm test)에서 ko 에만 있거나 en 에만 있는 열쇠, 자리표 {이름} 이 다른 글을 막는다.
// typecheck(en 의 satisfies Shape<typeof ko>)가 먼저 막지만, 형 단언(as)으로 빠져나간 것·자리표 짝은 여기서만 본다.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AREAS, areaOf, type AreaApp } from "./areas.ts";
import { placeholders, type Catalog, type Msg } from "./index.ts";

const dir = import.meta.dirname;
const load = async (lang: "ko" | "en", file: string): Promise<Record<string, unknown>> => ((await import(path.join(dir, lang, `${file}.ts`))) as { default: Record<string, unknown> }).default;

/** en 글에 한글이 있어도 되는 열쇠(언어 이름 「한국어」 같은 것) */
const EN_HANGUL_OK = new Set(["setup.langKo"]);
const HANGUL = /[가-힣]/;

describe("자리 목록과 파일", () => {
  it("자리마다 ko·en 파일이 있고, 남는 파일이 없다", () => {
    for (const lang of ["ko", "en"] as const) {
      const files = readdirSync(path.join(dir, lang)).filter((f) => f.endsWith(".ts") && !f.startsWith("all-")).map((f) => f.slice(0, -3));
      expect(files.sort()).toEqual(AREAS.map((a) => a.id).sort());
    }
  });
  it("앱 모음(all-<앱>.ts)은 그 앱의 자리를 모두 담는다", async () => {
    const apps = [...new Set(AREAS.map((a) => a.app))] as AreaApp[];
    for (const app of apps) {
      for (const lang of ["ko", "en"] as const) {
        expect(existsSync(path.join(dir, lang, `all-${app}.ts`))).toBe(true);
        const all = await load(lang, `all-${app}`);
        expect(Object.keys(all).sort()).toEqual(AREAS.filter((a) => a.app === app).map((a) => a.id).sort());
      }
    }
  });
  it("파일 → 자리: 먼저 맞는 자리가 가진다", () => {
    expect(areaOf("apps/web/src/setup/wizard.tsx")?.id).toBe("setup");
    expect(areaOf("apps/web/src/nav.ts")?.id).toBe("shell");
    expect(areaOf("apps/web/src/cc-screen/composer.tsx")?.id).toBe("session");
    expect(areaOf("apps/web/src/new-file.ts")?.id).toBe("webMisc");
    expect(areaOf("apps/core/src/notify/scheduler.ts")?.id).toBe("coreNotify");
    expect(areaOf("apps/g2/src/hud.ts")?.id).toBe("g2Hud");
    expect(areaOf("README.md")).toBeNull();
  });
});

describe("ko ↔ en 짝", () => {
  for (const a of AREAS) {
    it(`${a.id}: 열쇠가 같고, 자리표가 같고, 빈 글이 없다`, async () => {
      const ko = (await load("ko", a.id)) as Catalog;
      const en = (await load("en", a.id)) as Catalog;
      const onlyKo = Object.keys(ko).filter((k) => !Object.hasOwn(en, k));
      const onlyEn = Object.keys(en).filter((k) => !Object.hasOwn(ko, k));
      expect({ area: a.id, onlyKo, onlyEn }).toEqual({ area: a.id, onlyKo: [], onlyEn: [] });
      for (const k of Object.keys(ko)) {
        const kv: Msg = ko[k]!;
        const ev: Msg = en[k]!;
        expect({ key: `${a.id}.${k}`, ph: placeholders(ev) }).toEqual({ key: `${a.id}.${k}`, ph: placeholders(kv) });
        const forms = (m: Msg) => (typeof m === "string" ? [m] : Object.values(m));
        for (const f of [...forms(kv), ...forms(ev)]) expect(typeof f === "string" && f.length > 0, `${a.id}.${k} 빈 글`).toBe(true);
        if (!EN_HANGUL_OK.has(`${a.id}.${k}`)) for (const f of forms(ev)) expect(HANGUL.test(String(f)), `${a.id}.${k} en 에 한글: ${String(f)}`).toBe(false);
      }
    });
  }
});

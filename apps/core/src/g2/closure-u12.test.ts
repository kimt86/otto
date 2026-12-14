// U12 import 닫힘: conversations·retention(+cli)·live-notes·recap 은 U01~U11 core 모듈(config·db·captions)만 import 한다.
// leave·live-feed·suggestions·service·talk-insights 등 뒤 단위 파일을 끌어오지 않는다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const U12 = ["conversations", "conversations.test", "retention", "retention.test", "retention-cli", "live-notes", "live-notes.test", "recap"];
const ALLOWED = new Set(["../config.ts", "../db/db.ts", "../db/repo.ts", "../memory/store.ts", "./captions.ts", "./conversations.ts", "./retention.ts", "./live-notes.ts", "./recap.ts", "./suggestions.ts", "../i18n.ts"]); // suggestions 는 U13 에서 생김 — retention.test 의 KEEP_MS 시험만 쓴다. i18n(O-51 ②-2b)은 글 묶음뿐인 잎 모듈

describe("U12 g2 파일 import 닫힘", () => {
  for (const n of U12) {
    it(`${n}.ts 가 상대 import 로 가져오는 것은 앞 단위 모듈뿐`, () => {
      const src = readFileSync(path.join(import.meta.dirname, `${n}.ts`), "utf8");
      for (const m of src.matchAll(/from "(\.[^"]+)"/g)) expect(ALLOWED.has(m[1]!), `${n}: ${m[1]}`).toBe(true);
    });
  }
});

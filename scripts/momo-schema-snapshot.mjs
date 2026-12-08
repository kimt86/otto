#!/usr/bin/env node
// 모모 db.ts 의 MIGRATIONS 를 읽기만 해 메모리 DB 에서 끝까지(지금 26) 올린 sqlite_master 를
// apps/core/src/db/fixtures/momo-schema-v26.sql 로 쓴다. 인자 없음.
// 열리는 DB 는 :memory: 뿐이다. 모모 데이터 폴더와 운영 DB 는 열지 않는다. 모모 저장소에는 쓰지 않는다.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = join(homedir(), "Projects", "momo", "apps", "core", "src", "db", "db.ts");
const EXPECTED = 26; // 모모 MIGRATIONS 개수. 모모가 마이그레이션을 더하면 OTTO db.ts 와 이 값·고정본 이름을 같이 올린다.
const OUT = fileURLToPath(new URL(`../apps/core/src/db/fixtures/momo-schema-v${EXPECTED}.sql`, import.meta.url));

// db.ts 를 import 하지 않고 소스에서 MIGRATIONS 배열만 잘라 실행한다(모모 코드의 다른 부분은 돌리지 않음).
const src = readFileSync(SOURCE, "utf8");
const start = src.indexOf("export const MIGRATIONS: string[] = [");
const end = src.indexOf("\n];", start);
if (start < 0 || end < 0) throw new Error("모모 db.ts 에서 MIGRATIONS 를 못 찾음");
const MIGRATIONS = new Function(`return ${src.slice(start + "export const MIGRATIONS: string[] = ".length, end + 3)}`)();
if (MIGRATIONS.length !== EXPECTED) throw new Error(`모모 MIGRATIONS ${MIGRATIONS.length}개 — ${EXPECTED}개여야 함(모모가 바뀜: OTTO 이어받기 계획을 다시 본다)`);

const db = new DatabaseSync(":memory:");
for (const m of MIGRATIONS) db.exec(m);
db.exec(`PRAGMA user_version = ${EXPECTED}`);

// 시험(schema.test.ts)이 같은 방식으로 정렬한다: sql 이 있는 줄만, sql 문자열 순.
const rows = db.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL").all().map((r) => r.sql).sort();
writeFileSync(OUT, rows.map((s) => `${s};\n`).join("\n"));
console.log(`momo-schema-v26.sql: ${rows.length}개 → ${OUT}`);

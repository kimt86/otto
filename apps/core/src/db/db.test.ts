import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrate, migrateTo } from "./db.ts";

const FIXTURE = new URL("./fixtures/momo-schema-v26.sql", import.meta.url);

function version(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}
/** scripts/momo-schema-snapshot.mjs 와 같은 방식: sql 이 있는 줄만 문자열 순으로 */
function schema(db: DatabaseSync): string {
  const rows = (db.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL").all() as { sql: string }[]).map((r) => r.sql).sort();
  return rows.map((s) => `${s};\n`).join("\n");
}

describe("마이그레이션", () => {
  it("모모 마이그레이션이 그대로 26개다(OTTO 표는 27 부터)", () => {
    expect(MIGRATIONS.length).toBe(26);
  });

  it("빈 메모리 DB 를 올리면 user_version=26 이고 표 구조가 모모 고정본과 같다", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db);
    expect(version(db)).toBe(26);
    expect(schema(db)).toBe(readFileSync(FIXTURE, "utf8"));
  });

  it("migrateTo(10) 뒤 migrate 하면 26 까지 이어 오르고 구조가 같다", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, 10);
    expect(version(db)).toBe(10);
    migrate(db);
    expect(version(db)).toBe(26);
    expect(schema(db)).toBe(readFileSync(FIXTURE, "utf8"));
  });

  it("이미 올라간 DB 에 migrateTo 를 낮은 값으로 불러도 내리지 않는다", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db);
    migrateTo(db, 3);
    expect(version(db)).toBe(26);
  });

  it("없는 버전은 거절한다", () => {
    const db = new DatabaseSync(":memory:");
    expect(() => migrateTo(db, 27)).toThrow();
    expect(() => migrateTo(db, -1)).toThrow();
  });
});

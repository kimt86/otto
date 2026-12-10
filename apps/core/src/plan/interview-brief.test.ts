// 계획 인터뷰 데이터 요약 시험(O-28). 기록은 모두 지어낸 것.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { briefHeadline, briefText, buildBrief, daysBefore, factsFor, won } from "./interview-brief.ts";

const ON = "2026-12-11";
const AT = "2026-12-11T00:00:00.000Z";

function db(): DatabaseSync {
  const d = new DatabaseSync(":memory:");
  migrate(d);
  return d;
}

describe("데이터 요약", () => {
  it("빈 DB 면 운동 「아직 없어요」 한 줄뿐 — 영역 고르기 한 줄은 없다", () => {
    const b = buildBrief(db(), ON);
    expect(b.facts).toEqual([{ area: "건강", text: "운동 기록이 아직 없어요", source: "운동 기록" }]);
    expect(briefHeadline(b)).toBeNull();
  });

  it("운동·몸·가계부·달력·할 일·일기·지난 목표를 영역마다 출처와 함께 — 일기는 편수만(민감)", () => {
    const d = db();
    const w = d.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, metrics_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    w.run(daysBefore(ON, 2), "run", "", 5200, "{}", AT, AT);
    w.run(daysBefore(ON, 9), "other", "테니스", null, "{}", AT, AT);
    w.run(daysBefore(ON, 20), "run", "", 8100, "{}", AT, AT);
    w.run(daysBefore(ON, 40), "run", "", 3000, "{}", AT, AT);
    w.run(daysBefore(ON, 60), "body", "", null, JSON.stringify({ weightKg: 88.4 }), AT, AT);
    w.run(daysBefore(ON, 3), "body", "", null, JSON.stringify({ weightKg: 86.9 }), AT, AT);
    const l = d.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    l.run("2026-11-03", 1_200_000, "expense", "교육", "학원비", AT, AT);
    l.run("2026-11-20", 300_000, "expense", "식비", "장보기", AT, AT);
    l.run(daysBefore(ON, 10), 5_000_000, "income", "월급", "월급", AT, AT);
    l.run(daysBefore(ON, 30), 120_000, "income", "부수입", "블로그", AT, AT);
    const c = d.prepare("INSERT INTO rec_calendar (date, title, created_at, updated_at) VALUES (?, ?, ?, ?)");
    c.run(daysBefore(ON, 1), "주간 회의", AT, AT);
    c.run(daysBefore(ON, 12), "아이 학예회", AT, AT);
    d.prepare("INSERT INTO todos (title, status, created_at, updated_at) VALUES (?, 'open', ?, ?)").run("오래된 일", `${daysBefore(ON, 30)}T00:00:00Z`, AT);
    d.prepare("INSERT INTO rec_diary (date, body_md, created_at, updated_at) VALUES (?, ?, ?, ?)").run(daysBefore(ON, 4), "비밀스러운 일기 내용", AT, AT);
    const b = buildBrief(d, ON, [{ text: "2026년 러닝 300km", progress: "120km / 300km" }]);
    const text = briefText(b);
    expect(factsFor(b, "건강").map((f) => f.text)).toEqual([
      "지난 4주 운동 3번(러닝 2·테니스 1), 주 0.8회꼴, 마지막은 12/9. 그 앞 4주는 1번",
      "지난 석 달 가장 길게 뛴 날 11/21 8.1km",
      `체중 10/12 88.4kg → 12/8 86.9kg(2번 잼)`,
    ]);
    expect(factsFor(b, "취미·놀이")[0]).toMatchObject({ text: "지난 석 달 테니스 1번, 마지막 12/2", source: "운동 기록" });
    expect(factsFor(b, "돈").map((f) => f.text)).toEqual(["11월 지출 150만 원(2건), 가장 큰 항목 교육 120만 원", "11월 가장 큰 한 번: 11/3 학원비 120만 원", "지난 석 달 수입 중 월급 밖 수입 1건 12만 원(메모: 블로그)"]);
    expect(factsFor(b, "일").map((f) => f.source)).toEqual(["달력", "할 일"]);
    expect(factsFor(b, "가족")[0]!.text).toBe("지난 두 달 가족 일정 1번(예: 11/29 아이 학예회)");
    expect(factsFor(b, "마음")[0]).toMatchObject({ text: "지난 30일 일기 1편(내용은 묻기 전엔 꺼내지 않음)", sensitive: true });
    expect(text).not.toContain("비밀스러운");
    expect(text).toContain("[지난 목표·계획] 「2026년 러닝 300km」 — 120km / 300km");
    expect(briefHeadline(b)).toEqual({ line: "지난 4주 운동 3번 · 11월 지출 150만 원 · 지난 2주 달력 일정 2건", sources: ["운동 기록", "가계부", "달력"] });
  });

  it("금액 글", () => {
    expect(won(3_120_000)).toBe("312만 원");
    expect(won(8_500)).toBe("8,500원");
  });
});

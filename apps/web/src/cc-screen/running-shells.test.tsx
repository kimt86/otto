import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShellsCard, shellsModel } from "./running-shells.tsx";

const sh = (o: Partial<{ kind: "shell" | "monitor"; description: string; command: string; background: boolean; startedAt: string }> = {}) => ({
  kind: "shell" as const,
  description: "전체 시험 돌리기",
  command: "pnpm -r test",
  background: false,
  startedAt: "2026-11-02T01:00:00.000Z",
  ...o,
});

describe("도는 쉘(2026-11-02)", () => {
  it("없으면 칸 없음", () => {
    expect(shellsModel(null)).toBeNull();
    expect(shellsModel({ shells: [], bgCount: { shells: 0, monitors: 0 } })).toBeNull();
    expect(renderToStaticMarkup(<ShellsCard live={{}} />)).toBe("");
  });
  it("설명이 제목, 명령은 아래 한 줄, 앞쪽·뒤에서·모니터 표시, 머리 글은 수", () => {
    const m = shellsModel({
      shells: [sh(), sh({ description: "", command: "./run.sh M3", background: true }), sh({ kind: "monitor", description: "로그 보기", command: "", background: true })],
      bgCount: { shells: 1, monitors: 1 },
    })!;
    expect(m.rows.map((r) => [r.title, r.command, r.tag])).toEqual([
      ["전체 시험 돌리기", "pnpm -r test", "지금"],
      ["./run.sh M3", null, "뒤에서"],
      ["로그 보기", null, "모니터"],
    ]);
    expect(m.note).toBe("쉘 2, 모니터 1 도는 중");
    expect(m.more).toBe(0);
  });
  it("화면의 수가 기록보다 많으면 「그 밖에 N개」", () => {
    const m = shellsModel({ shells: [sh({ background: true })], bgCount: { shells: 3, monitors: 0 } })!;
    expect(m.more).toBe(2);
    expect(m.note).toBe("쉘 3 도는 중");
    const h = renderToStaticMarkup(<ShellsCard live={{ shells: [], bgCount: { shells: 2, monitors: 0 } }} />);
    expect(h).toContain("그 밖에 2개");
    expect(h).toContain("도는 쉘");
  });
});

// 대화 상세(talks-view.tsx TalkPage — F1-4): 대화 정리 상세 + 이 대화의 후보함만. 「할 일로 올리기」(Google 할 일 승인 카드)와 모모 talk-cards 카드 길은 웹·core 어디에도 없다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TalkPage } from "./talks-view.tsx";

const noop = () => {};

/** 시험 파일을 뺀 소스(.ts·.tsx) — 걷은 글자가 남았는지 본다 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "node_modules" || n === "dist" ? [] : sources(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe("대화 상세", () => {
  it("대화 정리 상세 아래 이 대화의 후보함이 붙는다(넣기·버리기는 후보함에서만)", () => {
    const h = renderToStaticMarkup(<TalkPage id={72} now={Date.parse("2026-12-08T03:00:00Z")} onBack={noop} onError={noop} />);
    expect(h).toContain("대화 불러오는 중");
    expect(h).toContain('data-block="talk-candidates"');
    expect(h).not.toContain("올리기");
  });

  it("웹·core 소스에 걷은 글자가 남지 않는다(할 일로 올리기·todos 경로·talks/cards·모모 후보·모모 회의록)", () => {
    const root = join(import.meta.dirname, "..", "..");
    const banned = ["할 일로 올리기", "/insights/talks/:id/todos", "/todos/${n}", "talks/cards", "모모에서 온 후보", "모모 회의록"];
    const hits = [join(root, "web", "src"), join(root, "core", "src")]
      .flatMap(sources)
      .flatMap((f) => banned.filter((b) => readFileSync(f, "utf8").includes(b)).map((b) => `${relative(root, f)}: ${b}`));
    expect(hits).toEqual([]);
  });
});

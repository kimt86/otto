// 세션 화면 글(O-51 ②-2b) — 한국어는 옮기기 전과 바이트가 같고, 영어 묶음을 넣으면 영어로 나온다.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { formatElapsed } from "./live.ts";
import { sendLabel } from "./broadcast.tsx";
import { CHIPS, summaryText } from "./list-model.ts";
import { modelBlock } from "./model-sheet.tsx";
import { noAskCard } from "./turns.ts";
import { modeChipText, modeName } from "./mode-sheet.tsx";
import { MODE_LABEL, PERMISSION_MODES } from "@otto/shared/cc-mode";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const blocked = { state: "working", viaHerdr: true, hostConnected: true } as const;

describe("세션 화면 글", () => {
  it("한국어는 옮기기 전 글 그대로", () => {
    expect(formatElapsed(94)).toBe("1분 34초");
    expect(sendLabel(3)).toBe("세션 3곳에 보내기");
    expect(summaryText({ running: 5, working: 1, attention: 2, waiting: 0, error: 0, ended: 0 })).toBe("실행 중 5, 작업 1, 승인 2");
    expect(modelBlock(blocked)).toBe("일하는 중이라 지금은 바꿀 수 없습니다. 끝나거나 멈춘 뒤에 바꾸세요.");
    expect(CHIPS.map((c) => c.label)).toEqual(["전체", "작업 중", "승인 대기", "입력 대기", "오류"]);
    expect(noAskCard()).toBe("OTTO 에서 답할 카드가 없습니다(30분이 지나 닫혔거나 연결이 끊김 등) — 터미널에서 답하세요");
  });

  it("영어: 셈 꼴과 표 getter 가 지금 언어를 따른다", () => {
    setLanguage("en");
    expect(formatElapsed(94)).toBe("1m 34s");
    expect(sendLabel(1)).toBe("Send to 1 session");
    expect(sendLabel(3)).toBe("Send to 3 sessions");
    expect(CHIPS[2]!.label).toBe("Needs approval");
    expect(modelBlock(blocked)).toBe("Can't change it while it's working. Change it once it finishes or you stop it.");
    expect(noAskCard()).toMatch(/^No card to answer in OTTO/);
  });

  it("권한 모드 이름: 한국어는 shared MODE_LABEL 과 바이트가 같고, 영어는 영어", () => {
    for (const m of PERMISSION_MODES) expect(modeName(m)).toBe(MODE_LABEL[m]);
    expect(modeChipText("default")).toBe("수동(auto 꺼짐)");
    setLanguage("en");
    expect(modeName("acceptEdits")).toBe("Auto-accept edits");
  });
});

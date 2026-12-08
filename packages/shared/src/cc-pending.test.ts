// 질문·권한 창 바로 위 답 글(parsePendingReply, 2026-10-30). 견본은 2.1.314 soom-client 화면 모양을 본떠 지은 글(fixtures/cc-pending).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dialogStart, LIVE_PENDING_MAX, LiveState, parsePendingReply } from "./cc-live.ts";

const fx = (name: string) => readFileSync(new URL(`./fixtures/cc-pending/${name}`, import.meta.url), "utf8");

describe("parsePendingReply", () => {
  it("질문 창 위 답 글: 마지막 도구 뒤 답 덩어리만, 쌓인 메시지(›)는 건너뜀, 줄바꿈은 잇고 문단·목록은 살림", () => {
    expect(parsePendingReply(fx("ask-after-text.txt"))).toBe(
      [
        "새로 만든 모델은 서 있을 때는 시안과 잘 맞지만, 망토가 소매와 한 덩어리라 걸으면 팔이 찢어집니다. 비교 페이지(https://claude.ai/artifact/AbCdEf123)에 붙였습니다.",
        "고칠 길은 세 가지입니다:",
        "- 부드럽게 휘는 뼈대",
        "- 맨몸과 망토를 따로 만들기",
      ].join("\n\n"),
    );
  });
  it("권한 창 바로 위가 도구면 답 글 없음(null) — 더 위의 지난 답은 가져오지 않는다", () => {
    expect(parsePendingReply(fx("perm-after-tool.txt"))).toBeNull();
    expect(parsePendingReply(fx("perm-tool-pending.txt"))).toBeNull();
  });
  it("창이 없으면(입력 상자만) null", () => {
    expect(parsePendingReply(fx("idle.txt"))).toBeNull();
    expect(dialogStart(fx("idle.txt").split("\n"))).toBe(-1);
  });
  it("권한 창 위 답 글도 가져온다", () => {
    const s = ["⏺ 이 파일을 지워도 될지 여쭙니다.", "", "─".repeat(40), " Bash command", "   rm a.txt", " Do you want to proceed?", " ❯ 1. Yes"].join("\n");
    expect(parsePendingReply(s)).toBe("이 파일을 지워도 될지 여쭙니다.");
  });
  it("아주 길면 상한에서 자르고, 결과는 LiveState 칸 모양을 지킨다", () => {
    const long = ["⏺ " + "가".repeat(LIVE_PENDING_MAX + 50), "─".repeat(40), " ☐ 머리"].join("\n");
    const r = parsePendingReply(long)!;
    expect(r.length).toBe(LIVE_PENDING_MAX);
    expect(LiveState.safeParse({ busy: false, verb: null, elapsedSec: null, tokens: null, done: null, suggestion: null, tips: [], waitingAgents: null, pendingReply: r }).success).toBe(true);
  });
});

// 질문·권한 창 위 답 글(기록에 아직 없음 — 화면에서 읽음)과 아티팩트 도구 줄 「페이지 열기」(2026-10-30)
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LiveState, TranscriptItem } from "../api.ts";
import { pendingReplyOf, type LiveStatus } from "./live.ts";
import { PendingReply, ToolRow } from "./turn.tsx";
import { artifactUrl, type ToolStep } from "./turns.ts";

const base: LiveState = { busy: false, verb: null, elapsedSec: null, tokens: null, done: null, suggestion: null, tips: [], waitingAgents: null };
const ok = (pendingReply?: string): LiveStatus => ({ kind: "ok", at: 0, live: { ...base, ...(pendingReply ? { pendingReply } : {}) } });
const said = (text: string, id = "a"): TranscriptItem => ({ kind: "assistant", id, at: "2026-10-30T07:50:00Z", text });
const REPLY = "새로 만든 모델은 서 있을 때는 시안과 잘 맞지만, 망토가 소매와 한 덩어리라 걸으면 팔이 찢어집니다. 비교 페이지(https://claude.ai/artifact/AbC)에 붙였습니다.";

describe("pendingReplyOf", () => {
  it("화면 답 글이 있고 기록 최근 답에 없으면 그 글", () => {
    expect(pendingReplyOf(ok(REPLY), [said("앞 답입니다")])).toBe(REPLY);
    expect(pendingReplyOf(ok(REPLY), undefined)).toBe(REPLY);
  });
  it("기록에 쓰이면(줄바꿈·꾸밈이 달라도) 숨긴다", () => {
    const md = "**새로 만든 모델**은 서 있을 때는 시안과 잘 맞지만,\n망토가 소매와 한 덩어리라 걸으면 팔이 찢어집니다. 비교 페이지(https://claude.ai/artifact/AbC)에 붙였습니다.";
    expect(pendingReplyOf(ok(REPLY), [said("앞"), said(md, "b")])).toBeNull();
  });
  it("화면 답 글이 없거나 화면을 못 읽으면 없음", () => {
    expect(pendingReplyOf(ok(), [said("x")])).toBeNull();
    expect(pendingReplyOf({ kind: "loading" }, [])).toBeNull();
    expect(pendingReplyOf({ kind: "off", reason: "x" }, [])).toBeNull();
  });
});

describe("그리기", () => {
  it("기록에 없는 답 글: 답 모양 + 마크다운(주소 링크) + 출처 한 줄", () => {
    const h = renderToStaticMarkup(<PendingReply text={`${REPLY}\n\n- 부드럽게 휘는 뼈대`} />);
    expect(h).toContain("ccs-reply--pending");
    expect(h).toContain('<a href="https://claude.ai/artifact/AbC" target="_blank" rel="noreferrer">https://claude.ai/artifact/AbC</a>)에');
    expect(h).toContain("<li>부드럽게 휘는 뼈대</li>");
    expect(h).toContain("터미널 화면에서 읽은 글");
  });
  it("아티팩트 도구 줄: 결과 속 claude.ai 주소로 「페이지 열기」(새 탭), 다른 도구·주소 없는 결과엔 없음", () => {
    const step = (name: string, result: string | null): ToolStep =>
      ({ id: "t", toolUseId: "u", name, summary: "", input: "", result, status: "ok" }) as unknown as ToolStep;
    const res = "Published /private/tmp/x/gen3d.html at https://claude.ai/artifact/FJC6aJESsHPYaswT5mFxH6 (Version 2, version id 1-f)";
    expect(artifactUrl(step("Artifact", res))).toBe("https://claude.ai/artifact/FJC6aJESsHPYaswT5mFxH6");
    expect(artifactUrl(step("Bash", res))).toBeNull();
    expect(artifactUrl(step("Artifact", null))).toBeNull();
    const h = renderToStaticMarkup(<ToolRow step={step("Artifact", res)} />);
    expect(h).toMatch(/<a class="ccs-toolrow__open" href="https:\/\/claude\.ai\/artifact\/FJC6aJESsHPYaswT5mFxH6" target="_blank"[^>]*>페이지 열기<\/a>/);
    expect(renderToStaticMarkup(<ToolRow step={step("Artifact", "실패")} />)).not.toContain("페이지 열기");
  });
});

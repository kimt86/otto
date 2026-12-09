// 새 세션 폴더 신뢰 질문 카드(claude_code.trust, 2026-10-26 신뢰카드) — core cc/service.ts askTrust 가 만드는 모양 그대로.
// OTTO U18: 카드 그리기 시험만 옮겼다. 소식 「바로 해야 할 것」(news-waiting — U41b) 시험은 그 파일이 오는 단위가 되살린다.
// U41: 토스트(live-toasts)·승인 한 줄(cc-screen/approval-parts — 모모 glance 에서 뗌)·승인함 focusCardOf(cc-screen/approvals-pane) 시험을 되살렸다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval } from "./api.ts";
import { ApprovalCard, cardHead, collapsedLine, isCcTrust, TRUST_TITLE } from "./approvals.tsx";
import { actParts, approvalCardHash, trustRow } from "./cc-screen/approval-parts.ts";
import { focusCardOf } from "./cc-screen/approvals-pane.tsx";
import { approvalToast } from "./live-toasts.ts";

const spot = {
  dir: "/Users/a/Projects/new",
  settings: [{ name: "settings.json" as const, bytes: 120 }],
  hooks: ["settings.json" as const],
  mcpServers: 2,
  unreadable: [],
  commands: 1,
  agents: 0,
  skills: 0,
  claudeMd: 7,
};
const card = (over: Partial<Approval> = {}, risky = true): Approval => ({
  id: "tr1",
  source: "cc",
  threadId: null,
  action: "claude_code.trust",
  summary: "Claude Code 폴더 신뢰 · mbp: /Users/a/Projects/new",
  detail: "호스트: mbp\n폴더: /Users/a/Projects/new\n\n이 폴더를 Claude Code 에서 신뢰할까요?",
  status: "pending",
  decidedBy: null,
  payload: {
    host: "mbp",
    trustId: "trust-aaaa-1111",
    cwd: "/Users/a/Projects/new",
    pane: "w1:p20",
    expiresAt: "2099-01-01T00:00:00Z",
    spots: risky ? [spot] : [{ ...spot, settings: [], hooks: [], mcpServers: null, commands: 0, claudeMd: null }],
    risky,
    requestedBy: "me",
    name: "new-work",
    hasPrompt: true,
  },
  createdAt: "2026-10-26T07:00:00.000Z",
  expiresAt: "2099-01-01T00:00:00Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
  ...over,
});
const textOf = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

describe("신뢰 질문 카드", () => {
  it("기다리는 카드: 제목·실제 경로·호스트·살펴본 것(hooks·MCP 경고색)·「열지 않기」/「신뢰하고 열기」", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={card()} onChange={() => {}} />);
    const text = textOf(html);
    expect(isCcTrust(card())).toBe(true);
    expect(text).toContain(TRUST_TITLE);
    expect(text).toContain("/Users/a/Projects/new");
    expect(text).toContain("hooks 있음 (.claude/settings.json)");
    expect(text).toContain("MCP 서버 2개 (.mcp.json)");
    expect(text).toContain("이름 「new-work」과 첫 요청은 열린 뒤에 보내요.");
    expect(text).toContain("열지 않기");
    expect(text).toContain("신뢰하고 열기");
    expect(text).not.toContain("허용");
    expect(html.match(/apv-trust__item--warn/g)).toHaveLength(2);
    expect(html).toContain("apv apv--danger apv--pending");
    expect(cardHead(card())).toMatchObject({ icon: "alert", tone: "red", title: TRUST_TITLE });
  });

  it("경고 없는 폴더: 경고색 없이 「실행할 설정 파일 없음」", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={card({}, false)} onChange={() => {}} />);
    expect(html).not.toContain("apv-trust__item--warn");
    expect(textOf(html)).toContain("Claude Code 가 실행할 설정 파일 없음");
    expect(cardHead(card({}, false))).toMatchObject({ icon: "folder", tone: "accent" });
  });

  it("결정된 카드: 그 자리에 영수증 한 줄(만료·거절·열었음·실패), 단추 없음", () => {
    const cases: [Partial<Approval>, string][] = [
      [{ status: "expired", decidedBy: "timeout" }, "시간이 지나 닫음"],
      [{ status: "denied", decidedBy: "me" }, "열지 않음"],
      [{ status: "approved", execStatus: "succeeded", execResult: { text: "신뢰하고 세션을 열었습니다 (session_id: s20)" } }, "신뢰하고 엶"],
      [{ status: "approved", execStatus: "failed", execResult: { text: "화면이 신뢰 질문이 아니라 아무 키도 누르지 않았습니다" } }, "열지 못함"],
    ];
    for (const [over, label] of cases) {
      const text = textOf(renderToStaticMarkup(<ApprovalCard approval={card(over)} onChange={() => {}} />));
      expect(text).toContain(label);
      expect(renderToStaticMarkup(<ApprovalCard approval={card(over)} onChange={() => {}} />)).toContain("d-receipt");
      expect(text).not.toContain("신뢰하고 열기");
      if (over.execResult) expect(text).toContain(over.execResult.text);
    }
  });

  it("폰 접힌 줄", () => {
    expect(collapsedLine(card())).toEqual({ title: "폴더 신뢰를 기다려요", peek: "/Users/a/Projects/new" });
    const html = renderToStaticMarkup(<ApprovalCard approval={card()} onChange={() => {}} collapsible />);
    expect(textOf(html)).toContain("답하기");
  });

  it("승인함 카드: focused 면 강조 테두리, 늘 data-approval-id", () => {
    const on = renderToStaticMarkup(<ApprovalCard approval={card()} onChange={() => {}} focused />);
    const off = renderToStaticMarkup(<ApprovalCard approval={card()} onChange={() => {}} />);
    expect(on).toContain("apv--focus");
    expect(off).not.toContain("apv--focus");
    expect(off).toContain('data-approval-id="tr1"');
  });

  it("토스트·승인 한 줄(U41): 신뢰 질문은 작업실 승인함으로, 줄 글은 「신뢰 질문, <폴더 이름>」", () => {
    expect(approvalToast(card(), { session: null, momoChat: false } as never)).toMatchObject({ title: "Claude Code 신뢰 질문", href: "#/workshop/approvals", tone: "error" });
    expect(actParts(card())).toEqual({ kind: "승인", who: "mbp", text: "신뢰 질문, new", danger: true });
    expect(approvalCardHash("tr1")).toBe("#/workshop/approvals?card=tr1");
    expect(focusCardOf("#/workshop/approvals?card=tr1")).toBe("tr1");
    expect(focusCardOf("#/workshop/approvals")).toBeNull();
  });

  it("trustRow: 신뢰 카드만, 폴더 이름·경고 종류", () => {
    expect(trustRow({ ...card(), action: "claude_code.permission" })).toBeNull();
    expect(trustRow(card())).toEqual({ folder: "new", path: "/Users/a/Projects/new", warn: "hooks·MCP 있음" });
    expect(trustRow(card({}, false))).toEqual({ folder: "new", path: "/Users/a/Projects/new", warn: null });
    const unreadable = card({ payload: { ...(card().payload as Record<string, unknown>), risky: undefined, cwd: "/x/y/", spots: [{ ...spot, hooks: [], mcpServers: null, unreadable: [".mcp.json"] }] } });
    expect(trustRow(unreadable)).toEqual({ folder: "y", path: "/x/y/", warn: "읽지 못한 설정 있음" });
  });
});

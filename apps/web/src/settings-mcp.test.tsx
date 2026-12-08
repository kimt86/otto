// 설정 → 연결 「외부 도구(MCP)」 줄(12-07): 줄 글·Claude Code 명령·처음 그리기
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { McpTokens } from "./api.ts";
import { McpCard, mcpAddCommand, mcpSummary } from "./settings-mcp.tsx";

const m = (o: Partial<McpTokens> = {}): McpTokens => ({ url: "https://example.test/mcp", tokens: [], live: { subscribed: false, lastCallAt: null }, ...o });

describe("외부 도구(MCP) 줄", () => {
  it("토큰이 없으면 하는 일, 있으면 이름들과 가장 최근 사용", () => {
    expect(mcpSummary(m())).toContain("실시간 자막");
    const s = mcpSummary(
      m({
        tokens: [
          { id: "a", name: "도구A", createdAt: "2026-12-01T00:00:00Z", lastUsedAt: "2026-12-06T01:00:00Z" },
          { id: "b", name: "도구B", createdAt: "2026-12-01T00:00:00Z", lastUsedAt: null },
        ],
      }),
    );
    expect(s.startsWith("도구A, 도구B, 마지막 사용 ")).toBe(true);
    expect(s).not.toContain("없음");
  });

  it("Claude Code 명령은 http 전송 + Authorization 헤더", () => {
    expect(mcpAddCommand("https://example.test/mcp", "TOKEN")).toBe('claude mcp add --transport http otto https://example.test/mcp --header "Authorization: Bearer TOKEN"');
  });

  it("처음 그리기: 불러오는 중, 토큰 값 없음", () => {
    const html = renderToStaticMarkup(<McpCard refreshKey={0} onError={() => {}} />);
    expect(html).toContain("외부 도구(MCP)");
    expect(html).toContain("불러오는 중");
  });
});

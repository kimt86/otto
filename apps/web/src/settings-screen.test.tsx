// 설정 화면(U19): Google·MCP·기억·계정·사용량 묶음이 있고 나날로그 묶음은 없다, 기억에서 사실을 지우면 DELETE /api/memory/facts/:id, 리듬 칸 자리.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api.ts";
import { runFactOp } from "./memory.ts";
import { parseHash, SETTINGS_GROUPS } from "./nav.ts";
import { memoryFactId, memoryPane, RhythmCard, SettingsView } from "./settings.tsx";
import { UsageBars } from "./usage-panel.tsx";

const read = (f: string) => readFileSync(join(import.meta.dirname, f), "utf8");
const q = (s = "") => new URLSearchParams(s);

afterEach(() => vi.unstubAllGlobals());

describe("설정 화면 묶음", () => {
  it("첫 화면에 계정·사용량·기억·연결 줄이 있고 나날로그 줄은 없다", () => {
    const h = renderToStaticMarkup(<SettingsView query={q()} refreshKey={0} hosts={[]} newBuild={false} onError={() => {}} />);
    for (const label of ["계정", "사용량", "기억", "연결", "OTTO", "알림", "앱", "기록"]) expect(h, label).toContain(`>${label}</b>`);
    expect(h).not.toMatch(/나날로그|nanalog/i);
    expect(SETTINGS_GROUPS.map((g) => g.id)).not.toContain("nanalog");
  });

  it("묶음 주소는 #/settings/<묶음>, 옛 #/memory 는 설정 기억으로", () => {
    expect(parseHash("#/settings/memory").route.view).toBe("settings");
    expect(parseHash("#/settings/usage").canonical).toBeNull();
    expect(parseHash("#/memory").canonical).toBe("#/settings/memory");
    expect(parseHash("#/memory/working").canonical).toBe("#/settings/memory");
  });

  it("연결 묶음은 Google·MCP 카드, 기억·계정·사용량 묶음은 제 화면을 건다", () => {
    const src = read("settings.tsx");
    expect(src).toContain("<GoogleCard");
    expect(src).toContain("<McpCard");
    expect(src).toContain("<MemoryView");
    expect(src).toContain("<AccountsPanel");
    expect(src).toContain("<UsagePanel");
  });

  it("settings.tsx 외 옮긴 파일에 nanalog import·이름이 없다", () => {
    for (const f of ["settings.tsx", "settings-groups.ts", "settings-google.ts", "settings-mcp.tsx", "memory-view.tsx", "usage-panel.tsx"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/^import .*nanalog/im);
      expect(src, f).not.toMatch(/nanalog\/wipe|settings-nanalog|NanalogGoogle|wipeNanalog/);
    }
  });

  it("리듬 칸 자리: 브리핑·정리 시각 안내만, 저장 입력은 아직 없다", () => {
    const h = renderToStaticMarkup(<RhythmCard />);
    expect(h).toContain("브리핑");
    expect(h).toContain('data-slot="rhythm"');
    expect(h).not.toContain("<input");
  });

  it("기억 칸·펼칠 사실은 주소 query 에서", () => {
    expect([memoryPane(q()), memoryPane(q("pane=working")), memoryPane(q("pane=log")), memoryPane(q("pane=x"))]).toEqual(["facts", "working", "log", "facts"]);
    expect([memoryFactId(q("fact=7")), memoryFactId(q("fact=a")), memoryFactId(q())]).toEqual([7, null, null]);
  });
});

describe("사용량 묶음", () => {
  it("5시간·7일 막대와 초기화 시각", () => {
    const now = Date.parse("2026-12-08T03:00:00Z");
    const status = { fiveHour: { percent: 37, resetsAt: "2026-12-08T05:00:00Z" }, sevenDay: { percent: 71, resetsAt: "2026-12-12T00:00:00Z" }, at: "2026-12-08T02:59:00Z" } as never;
    const h = renderToStaticMarkup(<UsageBars status={status} failed={false} now={now} />);
    expect(h).toContain("37%");
    expect(h).toContain("71%");
    expect(h).toContain("초기화");
  });
  it("못 읽으면 「확인 안 됨」", () => {
    expect(renderToStaticMarkup(<UsageBars status={null} failed now={0} />)).toContain("확인 안 됨");
  });
});

describe("기억 화면 — 사실 지우기", () => {
  it("잊기는 DELETE /api/memory/facts/:id 를 부른다", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await runFactOp(api, { id: 12, text: "커피는 진하게" }, { op: "forget" });
    expect(r).toMatchObject({ ok: true, title: "잊었습니다" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/memory/facts/12");
    expect(init.method).toBe("DELETE");
  });
});

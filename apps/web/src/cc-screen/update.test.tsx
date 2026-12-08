// 세션 업데이트·설치 판(2026-11-12): 낮은 판 판정 · 머리 「업데이트」 칩 · 확인 창 · 코드 공간 「새 판 있음 · 설치」 띠
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CcHost } from "../api.ts";
import { SessionHeader } from "./session-header.tsx";
import { ses } from "./test-fixtures.ts";
import { ClaudeUpdateNotice, hostUpdatable, sessionOutdated, sessionRestartable, UpdateSheet } from "./update.tsx";

const host = (o: { connected?: boolean; claude?: CcHost["claude"] }): CcHost => ({ name: "mbp", createdAt: "2026-10-01T00:00:00Z", lastConnectedAt: null, lastSeenAt: null, version: "0.1.0", connected: o.connected ?? true, claude: o.claude ?? null });
const HOSTS = [host({ claude: { installed: "2.1.322", latest: "2.1.325", way: "npm-global", at: "2026-11-12T00:00:00Z" } })];

describe("낮은 판 판정", () => {
  it("세션 판 < 설치 판일 때만(둘 중 하나라도 모르면 아님, 끝난 세션 아님)", () => {
    expect(sessionOutdated(ses("a", "waiting_input", { version: "2.1.316" }), HOSTS)).toBe(true);
    expect(sessionOutdated(ses("a", "waiting_input", { version: "2.1.322" }), HOSTS)).toBe(false);
    expect(sessionOutdated(ses("a", "waiting_input", { version: "2.1.330" }), HOSTS)).toBe(false);
    expect(sessionOutdated(ses("a", "waiting_input"), HOSTS)).toBe(false);
    expect(sessionOutdated(ses("a", "waiting_input", { version: "2.1.316" }), [host({ claude: null })])).toBe(false);
    expect(sessionOutdated(ses("a", "ended", { version: "2.1.316" }), HOSTS)).toBe(false);
  });
  it("호스트: 설치 판 < npm 최신이고 npm 전역일 때만 올릴 수 있다", () => {
    expect(hostUpdatable(HOSTS[0]!)).toBe(true);
    expect(hostUpdatable(host({ claude: { installed: "2.1.325", latest: "2.1.325", way: "npm-global", at: "" } }))).toBe(false);
    expect(hostUpdatable(host({ claude: { installed: "2.1.322", latest: null, way: "npm-global", at: "" } }))).toBe(false);
    expect(hostUpdatable(host({ claude: { installed: "2.1.322", latest: "2.1.325", way: null, at: "" } }))).toBe(false);
    expect(hostUpdatable(host({ claude: null }))).toBe(false);
  });
});

describe("머리 「재시작」·「업데이트」 칩", () => {
  const head = (update: { installed: string | null; outdated: boolean; onOpen: () => void } | undefined, s = ses("a1", "waiting_input", { version: "2.1.316" })) =>
    renderToStaticMarkup(
      <SessionHeader session={s} now={Date.parse("2026-10-21T02:00:00Z")} layout="narrow" back showHost={false} sendable infoOpen={false} onBack={() => {}} onInfo={() => {}} onInterrupt={() => {}} onMore={() => {}} onSettings={() => {}} update={update} />,
    );
  it("옛 판이면 한 줄 요약 옆에 「업데이트」(남보라), 같은 판이면 같은 자리에 「재시작」 — 단추는 하나", () => {
    const old = head({ installed: "2.1.322", outdated: true, onOpen: () => {} });
    expect(old).toMatch(/ccs-head__restart ccs-head__update"[^>]*title="이 세션은 Claude Code 2\.1\.316 로 떠 있습니다 — 설치된 2\.1\.322 로 다시 띄우기"/);
    expect(old).toContain("업데이트");
    const same = head({ installed: "2.1.316", outdated: false, onOpen: () => {} });
    expect(same).toContain("ccs-head__restart");
    expect(same).not.toContain("ccs-head__update");
    expect(same).toContain("재시작");
    expect(same.match(/ccs-head__restart[ "]/g)?.length).toBe(1);
  });
  it("update 가 없거나 끝난 세션이면 없음", () => {
    expect(head(undefined)).not.toContain("ccs-head__restart");
    expect(head({ installed: "2.1.322", outdated: true, onOpen: () => {} }, ses("a1", "ended", { version: "2.1.316" }))).not.toContain("ccs-head__restart");
  });
  it("다시 띄울 수 있는 세션: 끝나지 않은 herdr 세션 + 호스트가 설치 판을 알려 옴(옛 relay·herdr 밖·끝난 세션은 아님)", () => {
    const h = HOSTS[0]!.name;
    expect(sessionRestartable({ host: h, state: "waiting_input", viaHerdr: true }, HOSTS)).toBe(true);
    expect(sessionRestartable({ host: h, state: "working", viaHerdr: true }, HOSTS)).toBe(true);
    expect(sessionRestartable({ host: h, state: "ended", viaHerdr: true }, HOSTS)).toBe(false);
    expect(sessionRestartable({ host: h, state: "waiting_input", viaHerdr: false }, HOSTS)).toBe(false);
    expect(sessionRestartable({ host: h, state: "waiting_input", viaHerdr: true }, [host({ claude: null })])).toBe(false);
  });
});

describe("확인 창·설치 띠", () => {
  it("확인 창: 지금 판 → 설치 판, 같은 세션으로 이어짐 안내, 일하는 중이면 막힘", () => {
    const h = renderToStaticMarkup(<UpdateSheet open s={ses("a1", "waiting_input", { version: "2.1.316" })} installed="2.1.322" ocOn={false} onClose={() => {}} onChanged={() => {}} onError={() => {}} />);
    expect(h).toContain("지금 Claude Code 2.1.316 → 설치된 2.1.322");
    expect(h).toContain("같은 세션으로 이어지고");
    expect(h).toContain("다시 띄우기");
    expect(h).not.toContain('disabled=""');
    const w = renderToStaticMarkup(<UpdateSheet open s={ses("a1", "working", { version: "2.1.316" })} installed="2.1.322" ocOn={false} onClose={() => {}} onChanged={() => {}} onError={() => {}} />);
    expect(w).toContain("일하는 중이라 지금은");
    expect(w).toContain('disabled=""');
  });
  it("같은 판이면 확인 창이 「세션 재시작」 — 「새 판」 말 없이, 같은 세션으로 이어짐 안내", () => {
    const h = renderToStaticMarkup(<UpdateSheet open s={ses("a1", "waiting_input", { version: "2.1.322" })} installed="2.1.322" ocOn={false} onClose={() => {}} onChanged={() => {}} onError={() => {}} />);
    expect(h).toContain("세션 재시작");
    expect(h).toContain("Claude Code 2.1.322 그대로 다시 띄웁니다");
    expect(h).toContain("같은 세션으로 이어지고");
    expect(h).not.toContain("새 판");
    expect(h).not.toContain("세션 업데이트");
  });
  it("띠: 올릴 수 있는 연결된 호스트마다 「새 판 N · 설치」, 없으면 아무것도 없음", () => {
    const h = renderToStaticMarkup(<ClaudeUpdateNotice hosts={HOSTS} onChanged={() => {}} />);
    expect(h).toContain("Claude Code 새 판 2.1.325");
    expect(h).toContain("설치된 판은 2.1.322");
    expect(renderToStaticMarkup(<ClaudeUpdateNotice hosts={[host({ connected: false, claude: HOSTS[0]!.claude })]} onChanged={() => {}} />)).toBe("");
    expect(renderToStaticMarkup(<ClaudeUpdateNotice hosts={[host({ claude: null })]} onChanged={() => {}} />)).toBe("");
  });
});

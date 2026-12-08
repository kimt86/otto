import { describe, expect, it } from "vitest";
import type { Settings } from "./api.ts";
import { SETTINGS_GROUPS } from "./nav.ts";
import { attention, GROUP_ORDER, groupSummaries } from "./settings-groups.ts";

const NOW = Date.parse("2026-10-20T03:00:00.000Z");
const google = (o: Partial<NonNullable<Settings["google"]>> = {}): NonNullable<Settings["google"]> => ({
  clientConfigured: true,
  connected: true,
  email: "x",
  scopes: [],
  missingScopes: [],
  connectedAt: null,
  lastOkAt: null,
  needsReconnect: false,
  lastError: null,
  ...o,
});
const settings = (o: Partial<Settings> = {}): Settings => ({
  google: google(),
  actions: [
    { id: "a", kind: "write", label: "a", mode: "ask" },
    { id: "b", kind: "write", label: "b", mode: "auto" },
    { id: "c", kind: "read", label: "c", mode: "read" },
  ],
  policy: { error: null, unknownAutoApprove: [], ttlHours: 24 },
  ccPolicy: null,
  pendingApprovals: 0,
  ...o,
});
const base = { settings: settings(), hosts: [{ connected: true }], push: { devices: [] }, newBuild: false, now: NOW };

describe("설정 묶음 줄 요약", () => {
  it("다 괜찮을 때", () => {
    const s = groupSummaries(base);
    expect(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.text]))).toEqual({
      connect: "Google 연결됨, 호스트 1/1",
      account: "Claude 계정 바꾸기, 준비",
      usage: "Claude 5시간·7일 사용량",
      memory: "기억, 지금 챙기는 것, 정리 기록",
      news: "보고·브리핑, 바로 해야 할 것",
      otto: "쓰기 행동 2, 자동 1",
      push: "기기 없음",
      app: "최신",
      log: "감사 로그",
    });
    expect(Object.values(s).some((v) => v.dot)).toBe(false);
  });

  it("확인할 것: Google 다시 연결·정책 오류·앱 새 버전엔 점", () => {
    const s = groupSummaries({
      ...base,
      settings: settings({ google: google({ connected: false, needsReconnect: true }), policy: { error: "yaml", unknownAutoApprove: [], ttlHours: 24 } }),
      hosts: [{ connected: true }, { connected: false }],
      push: { devices: [{ endpoint: "e", label: "iPhone", createdAt: "", lastOkAt: null }] },
      newBuild: true,
    });
    expect(s.connect).toEqual({ text: "Google 다시 연결 필요, 호스트 1/2", dot: true });
    expect(s.otto).toEqual({ text: "정책 파일 오류", dot: true });
    expect(s.push.text).toBe("기기 1");
    expect(s.app).toEqual({ text: "새 버전 있음", dot: true });
  });

  it("아직 못 불러온 건 …", () => {
    const none = groupSummaries({ ...base, settings: null, push: null, hosts: [] });
    expect([none.connect.text, none.otto.text, none.push.text]).toEqual(["…, 호스트 없음", "…", "…"]);
  });

  it("G2·팀장 묶음은 없다(2026-10-28 — G2 는 큰 메뉴 「G2」 화면으로, 팀장은 체계 코드와 함께 없앰)", () => {
    expect(Object.keys(groupSummaries(base))).not.toContain("g2");
    expect(Object.keys(groupSummaries(base))).not.toContain("org");
    expect(SETTINGS_GROUPS.map((g) => g.id)).not.toContain("g2");
    expect(SETTINGS_GROUPS.map((g) => g.id)).not.toContain("org");
  });
});

describe("설정 첫 화면", () => {
  it("묶음 줄 순서는 모든 묶음을 한 번씩", () => {
    expect([...GROUP_ORDER].sort()).toEqual(SETTINGS_GROUPS.map((g) => g.id).sort());
  });

  it("확인할 것: 없으면 빈 목록", () => {
    expect(attention({ settings: settings(), newBuild: false })).toEqual([]);
    expect(attention({ settings: null, newBuild: false })).toEqual([]);
  });

  it("확인할 것: Google·앱·정책 오류 순(G2 연결 요청·새 버전은 G2 화면 기기 칸)", () => {
    const a = attention({
      settings: settings({
        google: google({ connected: false, needsReconnect: true }),
        policy: { error: null, unknownAutoApprove: ["x.y"], ttlHours: 24 },
        ccPolicy: { error: "yaml" },
      }),
      newBuild: true,
    });
    expect(a.map((x) => x.id)).toEqual(["google", "app", "policy", "ccpolicy"]);
  });
});

// 나와 OTTO → 연결 → Google 캘린더 줄: 단계, 권한을 사람 말로, OTTO가 할 수 없는 것(정책 API), 동의 기다리기(4초·10분), 펼친 자리(me/links.tsx GooglePanel).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GoogleStatus, Settings } from "./api.ts";
import { GooglePanel } from "./me/links.tsx";
import { googleWord } from "./me/me-model.ts";
import {
  autoWrites,
  cannotDo,
  googlePhase,
  OTTO_SCOPES,
  phaseBadge,
  scopeLabels,
  startWaiting,
  WAIT_LIMIT_MS,
  WAIT_POLL_MS,
  waitOutcome,
} from "./settings-google.ts";

const g = (o: Partial<GoogleStatus> = {}): GoogleStatus => ({
  clientConfigured: true,
  connected: false,
  email: null,
  scopes: [],
  missingScopes: [],
  connectedAt: null,
  lastOkAt: null,
  needsReconnect: false,
  lastError: null,
  ...o,
});
const AUTH = "https://www.googleapis.com/auth/";
const ACTIONS: Settings["actions"] = [
  { id: "google.calendar_list_events", kind: "read", label: "일정 조회", mode: "read" },
  { id: "google.calendar_create_event", kind: "write", label: "일정 만들기", mode: "ask" },
  { id: "google.gmail_send", kind: "write", label: "메일 보내기", mode: "ask" },
  { id: "google.tasks_create_task", kind: "write", label: "할 일 추가", mode: "auto" },
];
const settings = (google: GoogleStatus | null, actions = ACTIONS): Settings => ({
  google,
  actions,
  policy: { error: null, unknownAutoApprove: [], ttlHours: 24 },
  ccPolicy: null,
  pendingApprovals: 0,
});

describe("단계 배지", () => {
  it("준비 안 됨 → 기다리는 중 → 끊김(다시 연결 필요) → 연결됨 → 연결 실패(오류만) → 연결 안 됨", () => {
    expect(googlePhase(null, false)).toBe("unconfigured");
    expect(googlePhase(g({ clientConfigured: false }), true)).toBe("unconfigured");
    expect(googlePhase(g({ connected: true }), true)).toBe("waiting");
    expect(googlePhase(g({ connected: true, needsReconnect: true }), false)).toBe("broken");
    expect(googlePhase(g({ connected: true }), false)).toBe("connected");
    expect(googlePhase(g({ lastError: "x" }), false)).toBe("broken");
    expect(googlePhase(g(), false)).toBe("disconnected");
    expect(phaseBadge("connected", g())).toEqual({ label: "연결됨", tone: "green" });
    expect(phaseBadge("broken", g({ connectedAt: "2026-10-20T00:00:00Z" })).label).toBe("끊김");
    expect(phaseBadge("broken", g()).label).toBe("연결 실패");
    expect(phaseBadge("waiting", g())).toEqual({ label: "기다리는 중", tone: "blue" });
    expect(phaseBadge("unconfigured", null).label).toBe("준비 안 됨");
  });
});

describe("권한을 사람 말로", () => {
  it("OTTO가 받는 범위 전부에 글이 있고(모르는 것 없음), 같은 글은 한 번만", () => {
    const l = scopeLabels(OTTO_SCOPES);
    expect(l.some((x) => x.raw)).toBe(false);
    expect(l.map((x) => x.text)).toEqual([
      "계정 이메일 확인",
      "일정 보기",
      "일정 만들기·바꾸기·지우기(승인 뒤)",
      "할 일 보기·추가·완료(승인 뒤)",
      "메일 읽기·찾기",
      "메일 초안 만들기·보내기(승인 뒤)",
      "Drive 파일 찾기·읽기·만들기·고치기(쓰기는 승인 뒤)",
    ]);
  });
  it("모르는 범위는 끝 조각 그대로(raw)", () => {
    expect(scopeLabels([`${AUTH}youtube`])).toEqual([{ text: "youtube", icon: "key", raw: true }]);
  });
});

describe("OTTO가 할 수 없는 것(OTTO 정책 API 의 행동 목록에서)", () => {
  it("행동 목록에 없는 Google 일만, 그 도구가 생기면 빠진다", () => {
    expect(cannotDo(ACTIONS)).toEqual(["메일 지우기·라벨·보관", "Drive 파일 지우기", "공유 권한 바꾸기", "캘린더 공유 바꾸기"]);
    expect(cannotDo([...ACTIONS, { id: "google.drive_delete_file", kind: "write", label: "x", mode: "ask" }])).not.toContain("Drive 파일 지우기");
    expect(autoWrites(ACTIONS)).toBe(1);
    expect(autoWrites([])).toBe(0);
  });
});

describe("동의 기다리기", () => {
  it("4초마다 상태를 받고 10분이면 그만", () => {
    expect(WAIT_POLL_MS).toBe(4000);
    expect(WAIT_LIMIT_MS).toBe(600_000);
  });
  it("새로 연결됨(연결 시각이 바뀜)·새 오류·클라이언트 없어짐·10분 지남, 아니면 아직", () => {
    const before = g({ connected: true, connectedAt: "2026-10-01T00:00:00Z", lastError: "old" });
    const w = startWaiting(before, 1000, false);
    expect(w).toEqual({ since: 1000, connectedAt: "2026-10-01T00:00:00Z", lastError: "old", blocked: false });
    // 같은 상태(예전 연결 그대로)는 아직
    expect(waitOutcome(w, before, 5000)).toBeNull();
    expect(waitOutcome(w, g({ connected: true, connectedAt: "2026-10-21T00:00:00Z", lastError: "old" }), 5000)).toBe("connected");
    // 새로 연결됐어도 다시 연결 필요 상태면 아직
    expect(waitOutcome(w, g({ connected: true, needsReconnect: true, connectedAt: "2026-10-21T00:00:00Z", lastError: "old" }), 5000)).toBeNull();
    expect(waitOutcome(w, g({ lastError: "invalid_grant" }), 5000)).toBe("failed");
    expect(waitOutcome(w, g({ clientConfigured: false }), 5000)).toBe("gone");
    expect(waitOutcome(w, null, 5000)).toBe("gone");
    expect(waitOutcome(w, before, 1000 + WAIT_LIMIT_MS - 1)).toBeNull();
    expect(waitOutcome(w, before, 1000 + WAIT_LIMIT_MS)).toBe("timeout");
    expect(startWaiting(null, 0, true).blocked).toBe(true);
  });
});

describe("Google 캘린더 줄 — 값 낱말과 펼친 자리", () => {
  const panel = (s: Settings) => renderToStaticMarkup(<GooglePanel settings={s} onSettings={() => {}} reload={async () => null} flash={null} />);

  it("값 낱말: 준비하기 · 연결하기 · 이어짐 · 끊김(인주) — 색 점 없음", () => {
    expect(googleWord(g({ clientConfigured: false }), true)).toEqual({ word: "준비하기", tone: "word" });
    expect(googleWord(g(), true)).toEqual({ word: "연결하기", tone: "word" });
    expect(googleWord(g({ connected: true }), true)).toEqual({ word: "이어짐", tone: "ink" });
    expect(googleWord(g({ needsReconnect: true }), true).tone).toBe("seal");
    expect(googleWord(null, false).word).toBe("");
  });

  it("이어짐: 계정·쓰는 권한(받은 범위)·빠진 권한·하지 않는 것·「다시 잇기 · 끊기」", () => {
    const h = panel(
      settings(
        g({
          connected: true,
          email: "me@example.com",
          connectedAt: "2026-10-15T00:00:00Z",
          lastOkAt: "2026-10-21T00:00:00Z",
          scopes: [`${AUTH}calendar.events`, `${AUTH}gmail.compose`],
          missingScopes: [`${AUTH}drive`],
        }),
      ),
    );
    expect(h).toContain("me@example.com");
    expect(h).toContain("쓰는 권한");
    expect(h).toContain("일정 만들기·바꾸기·지우기(승인 뒤)");
    expect(h).not.toContain("메일 읽기·찾기");
    expect(h).toContain("빠진 권한");
    expect(h).toContain("Drive 파일 찾기·읽기·만들기·고치기");
    expect(h).toContain("OTTO 가 하지 않는 것");
    expect(h).toContain("메일 지우기·라벨·보관");
    expect(h).toContain("다시 잇기");
    expect(h).toContain("끊기");
    expect(h).not.toMatch(/ui-card|mo-dot|tone-red/);
  });

  it("준비 안 됨: OAuth 클라이언트 두 칸(밑줄 입력)", () => {
    const h = panel(settings(g({ clientConfigured: false })));
    expect(h).toContain("클라이언트 ID");
    expect(h).toContain("클라이언트 보안 비밀번호");
    expect(h).toContain("d-field__input");
  });

  it("끊김: 한 문장 + 오류 글(caption) + 「다시 잇기」. 연결 전: 「Google 계정 잇기」(인주)", () => {
    const broken = panel(settings(g({ connected: false, needsReconnect: true, connectedAt: "2026-10-15T00:00:00Z", lastError: "invalid_grant" })));
    expect(broken).toContain("Google 연결이 끊겼어요");
    expect(broken).toContain("invalid_grant");
    expect(broken).toContain("다시 잇기");
    const fresh = panel(settings(g()));
    expect(fresh).toMatch(/d-word--seal[^>]*><span class="d-word__text">Google 계정 잇기/);
  });
});

// 「나와 OTTO」(docs/design.md §5.7) 시험 — DOM 없이: 값 글 계산, 큰 숫자 시각, 줄(그 자리에서 펼침), 묶음 여섯, 연결 낱말(색 점 없음),
// 기억·계정 줄, 문(로그인·오류), 옛 설정 주소. 화면 첫 그리기는 서버 렌더(effect 는 안 돈다).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AccountsState, Fact, MemoryData } from "../api.ts";
import { parseHash } from "../nav.ts";
import { Gate } from "../ui/gate.tsx";
import { AccountList, AccountNotice, AccountPrep } from "./account-list.tsx";
import { factFromQuery, meLead, MeView, rowFromQuery, usageValue } from "./me.tsx";
import {
  asideWord,
  auditActor,
  auditSorted,
  auditValue,
  dragSteps,
  factsValue,
  glassesWord,
  googleWord,
  hostsWord,
  ME_GROUPS,
  mcpWord,
  neighbor,
  pairValue,
  policyGroups,
  policyValue,
  pushWord,
  rhythmValues,
  shortWhen,
  stepTime,
} from "./me-model.ts";
import { FactLine, FactsPanel } from "./memory-list.tsx";
import { SettingRow } from "./setting-row.tsx";
import { AuditPanel, auditSay, PolicyPanel } from "./more.tsx";
import { CountDial, TimeDial } from "./time-dial.tsx";

const RS = { weekday: { briefing: "07:30", wrap: "21:30" }, weekend: { briefing: "09:00", wrap: "21:30" }, midweek: "12:00", quiet: { from: "22:30", to: "07:00" }, suggestCap: 3 };

describe("줄 값 — 지금 값을 사람 말로", () => {
  it("리듬: 「평일 07:30 · 주말 09:00」, 같으면 「매일」, 조용한 시간·권유 상한", () => {
    expect(rhythmValues(RS)).toEqual({ briefing: "평일 07:30 · 주말 09:00", wrap: "매일 21:30", quiet: "22:30 – 07:00", cap: "하루 3번까지" });
    expect(rhythmValues({ ...RS, suggestCap: 0 }).cap).toBe("권하지 않음");
    expect(pairValue("08:00", "08:00")).toBe("매일 08:00");
  });

  it("연결은 낱말: 이어짐 ink · 끊김 인주 · 행동 낱말(밑줄)", () => {
    expect(hostsWord([])).toEqual({ word: "더하기", tone: "word" });
    expect(hostsWord([{ connected: true }])).toEqual({ word: "이어짐", tone: "ink" });
    expect(hostsWord([{ connected: false }])).toEqual({ word: "끊김", tone: "seal" });
    expect(hostsWord([{ connected: true }, { connected: false }])).toEqual({ word: "이어짐 1 · 끊김 1", tone: "seal" });
    expect(asideWord(true).word).toBe("이어짐");
    expect(glassesWord({ devices: [], live: null }).word).toBe("연결하기");
    expect(glassesWord({ devices: [{ connected: false }], live: { x: 1 } }).word).toBe("듣는 중");
    // 이어진 연결이 없으면(live 빈 배열) 듣는 중이 아니다 — 들은 것의 「연결 안 됨」과 같은 상태
    expect(glassesWord({ devices: [], live: [] }).word).toBe("연결하기");
    expect(glassesWord({ devices: [{ connected: false }], live: [] }).word).toBe("쉬는 중");
    expect(glassesWord({ devices: [{ connected: true }], live: [{ deviceId: "g2-demo" }] }).word).toBe("듣는 중");
    expect(mcpWord({ tokens: [], live: { subscribed: false } })).toEqual({ word: "토큰 만들기", tone: "word" });
    expect(mcpWord({ tokens: [1, 2], live: { subscribed: false } }).word).toBe("토큰 2");
    expect(pushWord({ publicKey: "", sessionDone: false, devices: [] }, false, true)).toEqual({ word: "켜기", tone: "word" });
    expect(googleWord({ clientConfigured: true, connected: true, email: null, scopes: [], missingScopes: [], connectedAt: null, lastOkAt: null, needsReconnect: false, lastError: null }, true).word).toBe("이어짐");
  });

  it("기억·정책·사용량·시각", () => {
    expect(factsValue({ facts: [] }, 0)).toBe("아직 없음");
    expect(factsValue({ facts: [{} as Fact, {} as Fact] }, 1)).toBe("2가지 · 이번 주 새로 1");
    expect(policyValue({ actions: [{ id: "a", kind: "write", label: "", mode: "ask" }], policy: { error: null, unknownAutoApprove: [], ttlHours: 24 } })).toEqual({ word: "쓰기 1 · 모두 물음", tone: "ink" });
    expect(policyValue({ actions: [], policy: { error: "x", unknownAutoApprove: [], ttlHours: 24 } }).tone).toBe("seal");
    expect(usageValue({ windows: [{ label: "5시간", text: "?", percent: null }] })).toBe("아직 못 읽었어요");
    expect(usageValue({ windows: [{ label: "5시간", text: "46%", percent: 46 }, { label: "7일", text: "71%", percent: 71 }] })).toBe("5시간 46% · 7일 71%");
    expect(shortWhen("2026-12-08T18:30:00Z")).toBe("12.9 03:30");
  });

  it("OTTO 한 마디: 끊긴 연결이 먼저, 그다음 아는 것과 리듬", () => {
    const memory = { facts: [{}, {}, {}] } as MemoryData;
    const rhythm = { settings: RS, next: { briefing: "", wrap: "", midweek: "" } };
    expect(meLead({ google: { word: "", tone: "dim" }, memory, rhythm, newBuild: false })).toBe("당신에 대해 3가지를 기억하고 있어요. 아침 07:30에 하루를 열고, 밤 21:30에 닫아요.");
    expect(meLead({ google: { word: "끊김", tone: "seal" }, memory, rhythm, newBuild: false })).toMatch(/^Google 연결이 끊겼어요/);
    expect(meLead({ google: { word: "", tone: "dim" }, memory: null, rhythm: null, newBuild: false })).toBeNull();
  });
});

describe("큰 숫자 시각 — 끌거나 이웃 숫자를 누른다", () => {
  it("시는 24 를 돌고, 분은 5분 칸(어긋난 값은 칸에 먼저 맞춘다)", () => {
    expect(stepTime("07:30", "h", 1)).toBe("08:30");
    expect(stepTime("00:30", "h", -1)).toBe("23:30");
    expect(stepTime("07:30", "m", 1)).toBe("07:35");
    expect(stepTime("07:55", "m", 1)).toBe("07:00");
    expect(stepTime("07:32", "m", 1)).toBe("07:35");
    expect(stepTime("07:32", "m", -1)).toBe("07:30");
    expect(stepTime("07:32", "m", 2)).toBe("07:40");
    expect(neighbor("07:30", "h", -1)).toBe("06");
    expect(neighbor("07:30", "m", 1)).toBe("35");
  });

  it("위로 끌면 값이 커진다(칸 28px)", () => {
    expect(dragSteps(-28)).toBe(1);
    expect(dragSteps(-60)).toBe(2);
    expect(dragSteps(30)).toBe(-1);
    expect(dragSteps(10)).toBe(0);
  });

  it("그림: 시·분이 spinbutton, 위아래 흐린 이웃 숫자를 누를 수 있다(바퀴·select·time 입력 없음)", () => {
    const h = renderToStaticMarkup(<TimeDial label="평일" value="07:30" onChange={() => {}} />);
    expect(h.match(/role="spinbutton"/g)).toHaveLength(2);
    expect(h).toContain('aria-valuenow="7"');
    expect(h).toContain('aria-label="평일 시 06"');
    expect(h).toContain('aria-label="평일 분 35"');
    expect(h).not.toMatch(/<select|type="time"/);
    const c = renderToStaticMarkup(<CountDial label="하루" value={0} max={10} unit="번까지" onChange={() => {}} />);
    expect(c).toContain('aria-valuenow="0"');
    expect(c).toContain("번까지");
  });
});

describe("줄 — 이름 + 지금 값, 그 자리에서 펼침", () => {
  it("닫힌 줄은 값만, 연 줄은 그 아래 펼친 자리(다른 화면으로 가지 않음)", () => {
    const closed = renderToStaticMarkup(
      <SettingRow id="briefing" name="아침 브리핑" value="평일 07:30 · 주말 09:00" onToggle={() => {}}>
        <p>고치는 자리</p>
      </SettingRow>,
    );
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).toContain("평일 07:30 · 주말 09:00");
    expect(closed).not.toContain("고치는 자리");
    expect(closed).not.toContain("href");
    const open = renderToStaticMarkup(
      <SettingRow id="briefing" name="아침 브리핑" value="평일 07:30 · 주말 09:00" open onToggle={() => {}}>
        <p>고치는 자리</p>
      </SettingRow>,
    );
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain("고치는 자리");
    expect(open).toContain("me-row--open");
  });

  it("「나와 OTTO」 첫 그리기: display 표제, 묶음 여섯(label 장), 줄마다 값 자리. 붉은 상자·색 점·카드 없음", () => {
    const h = renderToStaticMarkup(<MeView query={new URLSearchParams()} onError={() => {}} />);
    expect(h).toMatch(/<h1 class="t-display d-page__title">나와 OTTO<\/h1>/);
    expect(ME_GROUPS.map((g) => g.label)).toEqual(["OTTO 가 아는 나", "리듬", "연결", "모양", "에이전트·계정", "계정·사용량", "고급"]);
    for (const g of ME_GROUPS) expect(h).toContain(`>${g.label}</h2>`);
    expect(h.match(/d-chapter--small/g)).toHaveLength(7);
    for (const n of ["기억", "아침 브리핑", "저녁 정리", "조용한 시간", "Google 캘린더", "Claude Code", "Aside", "듣는 기기 · 마이크", "건강 가져오기", "외부 도구(MCP)", "푸시 알림", "테마", "글자 크기", "Antigravity CLI", "Codex CLI", "버전"])
      expect(h).toContain(`>${n}</span>`);
    expect(h).toMatch(/테마<\/span><\/span><span class="me-row__value t-ui me-row__value--plain"><span class="me-row__value-text">시간 따라/);
    expect(h).not.toMatch(/ui-card|mo-dot|tone-red|ui-badge|ui-tabs|<select/);
  });
});

describe("옛 설정 주소 — 그 줄을 펼친 채 연다", () => {
  it("#/settings/<묶음> → 줄, ?fact=<id> → 기억 줄의 그 사실", () => {
    const q = (h: string) => {
      const r = parseHash(h).route;
      if (r.view !== "settings") throw new Error(h);
      return r.query;
    };
    expect(rowFromQuery(q("#/settings"))).toBeNull();
    expect(rowFromQuery(q("#/settings/connect?google=connected"))).toBe("google");
    expect(rowFromQuery(q("#/settings/memory?fact=3"))).toBe("facts");
    expect(factFromQuery(q("#/settings/memory?fact=3"))).toBe(3);
    expect(rowFromQuery(q("#/settings/app"))).toBe("version");
    expect(rowFromQuery(q("#/settings/otto"))).toBe("policy");
  });

  it("옛 #/memory 는 나와 OTTO 기억 줄로, 깊이 1 이 아니다(뒤로 줄 없음)", async () => {
    const { isDeep } = await import("../nav.ts");
    const p = parseHash("#/memory");
    expect(p.canonical).toBe("#/settings/memory");
    expect(isDeep(parseHash("#/settings/memory").route)).toBe(false);
  });
});

const fact = (o: Partial<Fact>): Fact =>
  ({ id: 1, kind: "person", subject: "하람", text: "하람은 러닝 크루 친구", keywords: "", saidBy: "me", sourceType: "chat", sourceId: null, createdBy: "otto", createdAt: "2026-12-08T12:00:00Z", validFrom: "2026-12-08T12:00:00Z", validTo: null, supersededBy: null, ...o }) as Fact;

describe("OTTO 가 아는 나 — 기억 줄", () => {
  it("사실 한 줄 = 대상 label + 문장, 펼치면 「고치기 · 더는 아님 · 잊기」", () => {
    const closed = renderToStaticMarkup(<FactLine f={fact({})} open={false} onToggle={() => {}} onChanged={() => {}} onError={() => {}} />);
    expect(closed).toContain(">하람</span>");
    expect(closed).not.toContain("고치기");
    const open = renderToStaticMarkup(<FactLine f={fact({})} open onToggle={() => {}} onChanged={() => {}} onError={() => {}} />);
    for (const w of ["고치기", "더는 아님", "잊기"]) expect(open).toContain(`>${w}</span>`);
    const gone = renderToStaticMarkup(<FactLine f={fact({ validTo: "2026-12-09T00:00:00Z" })} open onToggle={() => {}} onChanged={() => {}} onError={() => {}} />);
    expect(gone).not.toContain("더는 아님");
  });

  it("펼친 자리: 찾기 → 이번 주 새로 → 종류 낱말 → 종류별 → 더는 아님", () => {
    const data: MemoryData = {
      core: [],
      paused: false,
      facts: [fact({ id: 1, createdAt: new Date().toISOString() }), fact({ id: 2, kind: "place", subject: "국숫집", text: "점심은 국숫집", createdAt: "2026-01-01T00:00:00Z" })],
      closed: [fact({ id: 3, text: "옛 이사 계획", validTo: "2026-02-01T00:00:00Z" })],
      digests: [],
      consolidated: null,
      coreChars: 0,
    };
    const h = renderToStaticMarkup(<FactsPanel data={data} focus={null} reload={() => {}} onError={() => {}} />);
    const at = (s: string) => h.indexOf(s);
    expect(at("이번 주 새로")).toBeGreaterThan(-1);
    expect(at("이번 주 새로")).toBeLessThan(at(">사람</h4>"));
    expect(at(">사람</h4>")).toBeLessThan(at(">장소</h4>"));
    expect(at(">장소</h4>")).toBeLessThan(at("더는 아님"));
    expect(h).toContain("옛 이사 계획");
    expect(h).toContain("+ 직접 적어 두기");
  });
});

const ACCTS: AccountsState = {
  askOnFull: true,
  swapError: null,
  trouble: null,
  switchFailed: null,
  accounts: [
    { id: "acct-alpha", email: "acct-alpha@example.com", keychain: "otto-claude-oauth-token", current: true, hasKey: true, registered: true, problem: null, swapReady: true, fiveHour: { percent: 37 }, sevenDay: { percent: 100 }, credits: null, at: new Date().toISOString() },
    { id: "acct-beta", email: "acct-beta@example.com", keychain: "otto-claude-token-acct-beta", current: false, hasKey: false, registered: false, problem: null, swapReady: false, fiveHour: null, sevenDay: null, credits: null, at: null },
  ],
} as AccountsState;

describe("계정·사용량 — Claude 계정 줄", () => {
  it("표지 글자 + 이메일 + 사용량, 지금 계정은 「지금」, 준비 안 된 계정은 누를 수 없다", () => {
    const h = renderToStaticMarkup(<AccountList state={ACCTS} switchTo={async () => true} />);
    expect(h).toContain("acct-alpha@example.com");
    expect(h).toContain(">지금</span>");
    expect(h).toContain("5시간 37%, 7일 100%");
    expect(h).toContain("세션 로그인 없음");
    expect(h.match(/<button[^>]*disabled/g)).toHaveLength(2);
    expect(h).toMatch(/aria-label="B 계정 acct-beta@example.com — 이 계정으로 바꾸기/);
  });

  it("준비: 없는 것만 명령(키체인 항목 이름, 값 없음), 도구를 못 부르면 로그인을 다시 하라고 하지 않는다", () => {
    const b = renderToStaticMarkup(<AccountPrep a={ACCTS.accounts[1]!} />);
    for (const c of ["/login", "cswap add", "claude setup-token", "-s otto-claude-token-acct-beta -w"]) expect(b).toContain(c);
    expect(renderToStaticMarkup(<AccountPrep a={ACCTS.accounts[0]!} />)).toBe("");
    expect(renderToStaticMarkup(<AccountPrep a={ACCTS.accounts[1]!} swapBroken />)).not.toContain("/login");
  });

  it("문제는 인주 「확인 필요」 caption(상자 없음), 문제 없으면 아무것도 안 그린다", () => {
    expect(renderToStaticMarkup(<AccountNotice state={ACCTS} />)).toBe("");
    const h = renderToStaticMarkup(<AccountNotice state={{ ...ACCTS, swapError: "claude-swap 이 없습니다", trouble: { accountId: "acct-alpha", reason: "authentication_failed", at: "" } } as AccountsState} />);
    expect(h).toContain("확인 필요");
    expect(h).toContain("uv tool install");
    expect(h).toContain("authentication_failed");
  });
});

describe("문 — 로그인·오류 화면", () => {
  it("워드마크 + display 한 문장 + 주 단추 하나(+ 낱말 하나까지)", () => {
    const h = renderToStaticMarkup(<Gate sentence="로그인이 끝났어요." action="다시 로그인" onAction={() => {}} cover />);
    expect(h).toContain("d-wordmark");
    expect(h).toMatch(/<h1 class="t-display gate__sentence">로그인이 끝났어요.<\/h1>/);
    expect(h.match(/class="d-button/g)).toHaveLength(1);
    expect(h).toContain('role="dialog"');
  });
});

describe("마무리 — 지운 화면·낡은 꼴이 돌아오지 않는다", () => {
  const src = join(import.meta.dirname, "..");
  it("옛 설정 화면 파일이 없다", () => {
    const top = readdirSync(src);
    for (const f of ["settings.tsx", "settings-groups.ts", "memory-view.tsx", "account-menu.tsx", "accounts.css", "app-panel.tsx", "usage-panel.tsx", "settings-mcp.tsx", "settings-health.tsx", "settings-news.tsx"]) expect(top).not.toContain(f);
  });
  it("me/ 는 hex 색·700 이상 굵기·옛 ui 부품을 쓰지 않는다", () => {
    for (const f of readdirSync(join(src, "me"))) {
      if (f.endsWith(".test.tsx")) continue;
      const t = readFileSync(join(src, "me", f), "utf8");
      if (f.endsWith(".css")) expect(t, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(t, f).not.toMatch(/font-weight:\s*(7|8|9)00|font-weight:\s*bold/);
      expect(t, f).not.toMatch(/ui\/button|ui\/icon|legacy-ui|ui\/notice/);
    }
  });
});

describe("D2-9 다듬기 — 허락 받기 묶음 · OTTO 가 한 일 · 폰 여백", () => {
  const act = (id: string, label: string, mode = "ask") => ({ id, kind: "write", label, mode });
  it("허락 받기: 쓰는 일을 일정·할 일·메일·Drive·문서·시트·Claude Code·OTTO 기록으로 묶고, 묶음 이름을 뗀 짧은 말로", () => {
    const g = policyGroups([
      act("google.calendar_create_event", "일정 만들기"),
      act("google.calendar_delete_event", "일정 지우기", "auto"),
      act("google.gmail_send", "메일 보내기"),
      act("claude_code.send_prompt", "Claude Code 세션에 보내기"),
      act("otto.account_switch", "Claude 계정 바꾸기"),
      act("todos.add", "할 일 만들기"),
      { id: "google.drive_search", kind: "read", label: "Drive 검색", mode: "read" },
    ]);
    expect(g).toEqual([
      { label: "일정", ask: ["만들기"], auto: ["지우기"] },
      { label: "메일", ask: ["보내기"], auto: [] },
      { label: "Claude Code", ask: ["세션에 보내기", "Claude 계정 바꾸기"], auto: [] },
      { label: "OTTO 기록", ask: ["할 일 만들기"], auto: [] },
    ]);
  });
  it("허락 받기 펼침: 묶음마다 「모두 물음」 한 줄(바로 하는 것만 따로), 정책 파일 이름은 꺾이지 않는 코드", () => {
    const settings = { actions: [act("google.calendar_create_event", "일정 만들기"), act("google.calendar_delete_event", "일정 지우기", "auto"), act("google.gmail_send", "메일 보내기")], policy: { error: null, unknownAutoApprove: [], ttlHours: 24 } } as never;
    const h = renderToStaticMarkup(<PolicyPanel settings={settings} />);
    expect(h).toContain('class="me-code me-code--keep">config/policy.yaml');
    expect(h.match(/me-policy__group/g)).toHaveLength(2);
    expect(h).toContain(">바로 함<");
    expect(h).toContain(">나머지 물음<");
    expect(h).toContain(">모두 물음<");
  });
  it("OTTO 가 한 일: 값은 한도가 아니라 「오늘 2 · 마지막 11:14」, 목록은 최근 먼저, 주체는 사람 말", () => {
    const now = Date.parse("2026-12-09T03:00:00Z"); // KST 12:00
    const rows = [
      { id: 1, ts: "2026-12-08T09:00:00Z", actor: "me", action: "settings.rhythm", target: "rhythm", detail: { summary: "주말 브리핑 09:15" } },
      { id: 2, ts: "2026-12-09T02:14:00Z", actor: "agent", action: "action.executed", target: "todo.create", detail: { summary: "할 일: 서류" } },
      { id: 3, ts: "2026-12-08T18:30:00Z", actor: "core", action: "otto.shift", target: "otto", detail: {} },
    ];
    expect(auditValue(rows, now)).toBe("오늘 2 · 마지막 11:14");
    expect(auditValue([rows[0]!], now)).toBe("마지막 12.8 18:00");
    expect(auditValue([], now)).toBe("아직 없음");
    expect(auditSorted(rows).map((r) => r.id)).toEqual([2, 3, 1]);
    expect(auditActor("core")).toBe("OTTO");
    expect(auditActor("me")).toBe("나");
    expect(auditSay(rows[0]!)).toBe("리듬 바꿈 — 주말 브리핑 09:15");
    expect(auditSay(rows[2]!)).toBe("교대");
    const h = renderToStaticMarkup(<AuditPanel rows={rows} />);
    expect(h).not.toMatch(/>rhythm<|core · |todo\.create/);
    expect(h.indexOf("할 일: 서류")).toBeLessThan(h.indexOf("주말 브리핑"));
  });
  it("폰 여백: 설정 자리의 옛 폭 제한·안쪽 여백을 걷고, 상태 점 자리는 표제 줄에만", () => {
    const css = readFileSync(join(import.meta.dirname, "me.css"), "utf8");
    expect(css).toMatch(/\.tabscreen\.tabscreen--settings \{[^}]*max-width: none;[^}]*padding: 0 !important;/);
    expect(css).toMatch(/\.me \.d-page__head \{\s*padding-right: calc\(var\(--hit\) - var\(--gutter\)\);/);
    // 평일·주말 다이얼은 가로로 나란히
    expect(css).toMatch(/\.me-dials \{[^}]*grid-template-columns: repeat\(2, max-content\)/);
  });
});

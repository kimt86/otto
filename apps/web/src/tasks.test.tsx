// 맡긴 일(#/workshop/aside) — 순수 함수 · 새 지면(J1-1, docs/design.md §3·§5.4) · 답 그리기 · 입력 한 줄 · 프로젝트 고르기 · 새 세션 시트 · 주소.
// 새 화면 약속: 떠 있는 + 단추·회색 판 줄·색 상태 점·테두리 입력창·「Enter/Shift」 안내 줄·「맥서버」 말이 없다. 상태는 낱말(도는 중·끝남·확인 필요·멈춤).
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AsideProfiles, MasterLine, TaskChat, TaskMessage, TaskScript } from "./api.ts";
import {
  asideImageSrc,
  chatGroups,
  durationText,
  extractScripts,
  ofProfile,
  pickProfile,
  profileGroups,
  profileName,
  PROJECT_AUTO,
  PROJECT_NONE,
  projectIdOf,
  scriptName,
  shownProfiles,
} from "./tasks-model.ts";
import { TASKS_HASH, taskChatHash, taskScriptHash, tasksRoute } from "./tasks-nav.ts";
import { ASIDE_GONE, ChatHead, CHECK_ID, countWord, isGoneChat, listSay, masterItems, PICK_ROWS, ProjectPicker, StateText, TaskLine, TaskList, TaskMessageView, TasksSpace, workingText } from "./tasks-view.tsx";
import { typedPathOf } from "./new-session.tsx";
import { parseHash } from "./nav.ts";

const now = Date.parse("2026-12-03T05:00:00Z");
const chat = (id: string, o: Partial<TaskChat> = {}): TaskChat => ({
  id,
  asideId: "ses_1",
  account: null,
  source: "otto",
  projectId: null,
  title: `대화 ${id}`,
  status: "done",
  error: null,
  progress: null,
  turnAt: "2026-12-03T04:59:00Z",
  createdAt: "2026-12-03T04:00:00Z",
  updatedAt: "2026-12-03T04:30:00Z",
  ...o,
});
const script = (id: number, o: Partial<TaskScript> = {}): TaskScript => ({
  id,
  name: `대본 ${id}`,
  code: "console.log(1)",
  chatId: null,
  account: null,
  projectId: null,
  createdAt: "2026-12-03T04:00:00Z",
  updatedAt: "2026-12-03T04:00:00Z",
  lastRun: null,
  ...o,
});

/** 옛 화면의 꼴(옮겨 오지 않기로 한 것)이 하나도 없는지 */
function expectNewFace(h: string) {
  // 떠 있는 + 단추 · 옛 단추/배지/뼈대/빈 상자 부품
  expect(h).not.toMatch(/ui-btn|ui-badge|ui-empty|ui-skeleton|atkl__new|snav|atk-/);
  // 색 상태 점
  expect(h).not.toContain("hr__dot");
  // 옛 입력창(테두리 상자) · Enter/Shift 안내 줄
  expect(h).not.toMatch(/class="composer|d-kbd|Shift|Enter/);
  // 구현 말투
  expect(h).not.toContain("맥서버");
}

describe("순수 함수", () => {
  it("Aside 가 지운 세션 대화(core ASIDE_GONE 글로 실패)만 「새로 맡기기」 자리", () => {
    expect(isGoneChat(chat("g", { status: "failed", error: `${ASIDE_GONE}. 이어서 말할 수 없으니 새로 맡겨 주세요.` }))).toBe(true);
    expect(isGoneChat(chat("o", { status: "failed", error: "Session not found: NBbXPeVkvLunfc99" }))).toBe(true);
    expect(isGoneChat(chat("f", { status: "failed", error: "Stopped waiting" }))).toBe(false);
    expect(isGoneChat(chat("d", { status: "done", error: null }))).toBe(false);
  });
  it("extractScripts: js · javascript 블록만, 차례대로", () => {
    const md = "설명\n\n```js\nconst a = 1;\nconsole.log(a)\n```\n\n```ts\nlet x\n```\n\n```javascript\nconsole.log(2)\n```\n\n```\n그냥 글\n```";
    expect(extractScripts(md)).toEqual(["const a = 1;\nconsole.log(a)", "console.log(2)"]);
    expect(extractScripts("코드 없음")).toEqual([]);
    expect(extractScripts("```js\n\n```")).toEqual([]);
  });
  it("asideImageSrc: Aside 로컬 경로만 core 그림 주소로", () => {
    const p = "/Users/fake/.aside/u/0/sessions/2026-12-03_x/tmp/repl-display-a.jpeg";
    expect(asideImageSrc(p)).toBe(`/api/aside/image?path=${encodeURIComponent(p)}`);
    expect(asideImageSrc("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(asideImageSrc("/icons/a.png")).toBe("/icons/a.png");
    expect(asideImageSrc(undefined)).toBeUndefined();
  });
  it("durationText · scriptName · chatGroups", () => {
    expect(durationText(14)).toBe("0.01초");
    expect(durationText(1234)).toBe("1.2초");
    expect(durationText(12345)).toBe("12초");
    expect(durationText(125_000)).toBe("2분 5초");
    expect(durationText(null)).toBe("");
    expect(scriptName("제목 읽기", 0, 1)).toBe("제목 읽기");
    expect(scriptName("제목 읽기", 1, 2)).toBe("제목 읽기 2");
    const g = chatGroups([chat("a"), chat("b", { status: "running", updatedAt: "2026-12-03T04:10:00Z" }), chat("c", { updatedAt: "2026-12-03T04:50:00Z", status: "failed" })]);
    expect(g.running.map((c) => c.id)).toEqual(["b"]);
    expect(g.rest.map((c) => c.id)).toEqual(["c", "a"]);
  });
  it("listSay: 도는 일 · 확인할 일을 낱말 수로, 할 말이 없으면 null", () => {
    expect(countWord(1)).toBe("하나");
    expect(countWord(3)).toBe("셋");
    expect(countWord(12)).toBe("12개");
    const d = (chats: TaskChat[], running = false) => ({ available: true, chats, scripts: [], master: running ? { running: true, last: null, at: null } : null });
    expect(listSay(d([chat("a", { status: "running" }), chat("b", { status: "failed" })]), 1)).toBe("지금 도는 일이 하나 있어요. 확인할 일도 하나 있어요.");
    expect(listSay(d([chat("b", { status: "failed" }), chat("c", { status: "failed" })]), 0)).toBe("확인할 일이 둘 있어요.");
    expect(listSay(d([chat("a")], true), 0)).toBe("지금 도는 일이 하나 있어요.");
    expect(listSay(d([chat("a")]), 0)).toBe("도는 일은 없어요. 맡긴 일은 모두 끝났어요.");
    expect(listSay(d([]), 0)).toBeNull();
  });
});

const A = "u0:aaaaaaaa-0000-4000-8000-000000000000";
const B = "u2:cccccccc-2222-4222-8222-222222222222";
const C = "u1:bbbbbbbb-1111-4111-8111-111111111111";
const PROF: AsideProfiles = {
  profiles: [
    { account: A, label: "첫째 (first01)", email: "first01@example.com", connected: true },
    { account: C, label: "Profile 4", email: "c@x", connected: false },
    { account: B, label: "셋째 (third03)", email: "third03@example.com", connected: true },
  ],
  defaultAccount: A,
};

describe("프로필", () => {
  it("profileName · shownProfiles · pickProfile · ofProfile", () => {
    expect(profileName({ label: "첫째 (first01)", email: "first01@example.com" })).toEqual({ name: "first01", handle: "" });
    expect(profileName({ label: "첫째 (first01)", email: null })).toEqual({ name: "first01", handle: "" });
    expect(profileName({ label: "Profile 4", email: null })).toEqual({ name: "Profile 4", handle: "" });
    const two = [{ label: "Second (second02)", email: "second02@example.com" }, { label: "Profile 4", email: "second02@example.com" }];
    expect(profileName(two[0]!, two)).toEqual({ name: "second02", handle: "Second" });
    expect(profileName(two[1]!, two)).toEqual({ name: "second02", handle: "Profile 4" });
    expect(shownProfiles(PROF, [null]).map((p) => p.account)).toEqual([A, B]);
    expect(shownProfiles(PROF, [C]).map((p) => p.account)).toEqual([A, C, B]);
    const shown = shownProfiles(PROF, []);
    expect(pickProfile(B, shown, A)).toBe(B);
    expect(pickProfile(C, shown, A)).toBe(A);
    expect(pickProfile(null, shown, null)).toBe(A);
    expect(pickProfile(null, [], null)).toBeNull();
    const xs = [chat("a"), chat("b", { account: B }), chat("c", { account: A })];
    expect(ofProfile(xs, A, A).map((c) => c.id)).toEqual(["a", "c"]);
    expect(ofProfile(xs, B, A).map((c) => c.id)).toEqual(["b"]);
    expect(ofProfile(xs, null, A)).toHaveLength(3);
  });
  it("profileGroups: 보일 프로필마다(빈 묶음도), 그 밖 프로필 것은 끝 묶음", () => {
    const shown = shownProfiles(PROF, []);
    const xs = [chat("a"), chat("b", { account: B }), chat("c", { account: A }), chat("d", { account: C })];
    const g = profileGroups(xs, shown, A);
    expect(g.map((x) => [x.profile?.account ?? null, x.items.map((c) => c.id)])).toEqual([
      [A, ["a", "c"]],
      [B, ["b"]],
      [null, ["d"]],
    ]);
    expect(profileGroups([], shown, A).map((x) => x.items.length)).toEqual([0, 0]);
  });
});

describe("목록 지면", () => {
  const data = {
    available: true,
    chats: [
      chat("a", { projectId: "p-move" }),
      chat("b", { status: "running", progress: "열어 보는 중" }),
      chat("c", { status: "failed", error: "로그인 필요", source: "aside", updatedAt: "2026-12-03T04:40:00Z" }),
      chat("d", { status: "stopped", updatedAt: "2026-12-03T04:20:00Z" }),
    ],
    scripts: [script(1, { lastRun: { id: 1, scriptId: 1, status: "ok", output: "", error: null, ms: 1200, startedAt: "2026-12-03T04:58:00Z", endedAt: "2026-12-03T04:58:02Z" } }), script(2)],
  };
  it("명조 표제 「맡긴 일」 + OTTO 문장 + 낱말 링크, 장 「확인 필요 n · 도는 중 · 지난 일 · 대본」 차례", () => {
    const h = renderToStaticMarkup(<TaskList data={data} current={{ chat: "b" }} now={now} projects={[{ key: "p-move", name: "이사 준비" }]} />);
    expectNewFace(h);
    expect(h).toMatch(/<h1 class="t-display tasks-head__title">맡긴 일<\/h1>/);
    expect(h).toContain("지금 도는 일이 하나 있어요.");
    // 「확인할 일」은 그 장으로 뛰는 낱말
    expect(h).toMatch(/<button type="button" class="tasks-jump">확인할 일도<\/button> 하나 있어요\./);
    expect(h).toMatch(/class="d-word d-word--seal" href="#\/workshop\/aside\/new"><span class="d-word__text">새로 맡기기/);
    expect(h).toContain('aria-label="Aside 대화 새로 읽기"');
    expect(h).toMatch(
      new RegExp(
        `id="${CHECK_ID}".*t-label d-chapter__title[^>]*>확인 필요 1<.*대화 c.*로그인 필요.*t-title d-chapter__title[^>]*>도는 중<.*대화 b.*열어 보는 중.*t-title d-chapter__title[^>]*>지난 일<.*대화 a.*끝남.*이사 준비.*대화 d.*멈춤.*t-title d-chapter__title[^>]*>대본<.*대본 1.*성공 · 1\\.2초.*대본 2.*아직 안 돌림`,
        "s",
      ),
    );
    expect(h).toContain("tasks-ch--check");
    // 확인 필요 줄은 「지난 일」에 다시 나오지 않는다
    expect(h.split("대화 c").length - 1).toBe(1);
    // 지금 연 줄 · 상태는 낱말(도는 중 장 안에서는 숨쉬는 점만)
    expect(h).toContain('href="#/workshop/aside/c/b" aria-current="page"');
    expect(h).toContain('href="#/workshop/aside/s/1"');
    expect(h).toContain('data-state="done"');
    expect(h).toContain("tasks-line__pulse");
  });
  it("프로필이 둘 이상이면 「지난 일」 안에 label 소제목, 다섯 줄 넘으면 「n개 더」, 닫힌 프로필은 대화가 없으면 숨김", () => {
    const many = [...Array.from({ length: 7 }, (_, i) => chat(`m${i}`, { account: A })), chat("x", { account: B })];
    const h = renderToStaticMarkup(<TaskList data={{ available: true, chats: many, scripts: [], profiles: PROF }} current={{}} now={now} />);
    expect(h).toMatch(/t-label tasks-group__name">first01<.*대화 m4.*2개 더.*t-label tasks-group__name">third03<.*대화 x/s);
    expect(h).not.toContain("대화 m5");
    expect(h).not.toContain("Profile 4");
    // 한 묶음뿐이면 소제목 없음
    expect(renderToStaticMarkup(<TaskList data={{ available: true, chats: [chat("a")], scripts: [] }} current={{}} now={now} />)).not.toContain("tasks-group__name");
  });
  it("마스터가 있으면 머리 낱말 「마스터」, 생각 중이면 「도는 중」 장 맨 위", () => {
    const h = renderToStaticMarkup(
      <TaskList data={{ available: true, chats: [chat("a", { source: "master" })], scripts: [], master: { running: true, last: "둘에게 맡겼어요", at: "2026-12-03T04:59:00Z" } }} current={{ master: true }} now={now} />,
    );
    expect(h).toMatch(/href="#\/workshop\/aside\/master" aria-current="page"><span class="d-word__text">마스터/);
    expect(h).toMatch(/도는 중<.*href="#\/workshop\/aside\/master".*여러 프로필에 나눠 맡기는 중/s);
    expect(h).toContain("마스터가 맡김");
  });
  it("Aside 에 닿지 않으면 caption 한 줄(「맥서버」 없음), 비었으면 명조 한 문장 + 예시, 읽는 중이면 빈 지면", () => {
    const off = renderToStaticMarkup(<TaskList data={{ available: false, chats: [chat("a")], scripts: [] }} current={{}} now={now} />);
    expect(off).toContain("지금은 Aside 에 닿지 않아요");
    expect(off).not.toContain("새로 읽기");
    expectNewFace(off);
    const empty = renderToStaticMarkup(<TaskList data={{ available: true, chats: [], scripts: [] }} current={{}} now={now} />);
    expect(empty).toContain("아직 맡긴 일이 없어요.");
    expect(empty).toContain("d-empty__example");
    const wait = renderToStaticMarkup(<TaskList data={null} current={{}} now={now} />);
    expect(wait).toContain('class="tasks-wait" aria-busy="true"');
    expect(wait).not.toMatch(/불러오는 중|skeleton/);
  });
  it("폰과 넓은 화면 모두 #/workshop/aside 첫 자리는 목록 지면", () => {
    const list = { available: true, chats: [chat("a")], scripts: [] };
    for (const wide of [false, true]) {
      const h = renderToStaticMarkup(<TasksSpace route={{}} list={list} wide={wide} signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
      expect(h).toContain("tasks--list");
      expect(h).toContain("대화 a");
    }
  });
});

describe("새로 맡기기", () => {
  const list = { available: true, chats: [chat("r", { account: B, status: "running" })], scripts: [], profiles: PROF, master: { running: false, last: null, at: null } };
  it("명조 질문 + 밑줄 입력 + 「누구에게」 낱말 고르기 + 「어느 프로젝트」 + 주 단추 하나", () => {
    const h = renderToStaticMarkup(<TasksSpace route={{ fresh: true }} list={list} signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expectNewFace(h);
    expect(h).toMatch(/t-display tasks-head__title">무엇을 맡길까요\?</);
    expect(h).toContain('class="tasks-new__input t-lead"');
    expect(h).toMatch(/누구에게<.*마스터.*aria-pressed="true"><span class="d-word__text">first01<.*third03/s);
    expect(h).toContain("이 프로필에는 아직 맡긴 일이 없어요.");
    expect(h).toMatch(/어느 프로젝트<.*aria-pressed="true"><span class="d-word__text">OTTO 권함</s);
    expect(h).not.toContain("Profile 4");
    expect(h.match(/class="d-button/g)).toHaveLength(1);
    expect(h).toContain("first01 에게 맡기기");
    // 프로젝트는 한 줄로 접힘 · 글이 없으면 밑줄 오른쪽은 마이크(↑ 아님)
    expect(h).toContain(">바꾸기<");
    expect(h).not.toContain("tasks-new__send");
  });
  it("Aside 에 닿지 않으면 caption 한 줄, 단추는 꺼짐", () => {
    const h = renderToStaticMarkup(<TasksSpace route={{ fresh: true }} list={{ ...list, available: false }} signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expect(h).toContain("지금은 Aside 에 닿지 않아 맡길 수 없어요.");
    expect(h).toMatch(/class="d-button"[^>]*disabled/);
    expect(h).not.toContain("맥서버");
  });
});

describe("대화 말", () => {
  const m = (o: Partial<TaskMessage>): TaskMessage => ({ id: 1, chatId: "c", role: "aside", kind: "answer", text: "", createdAt: "2026-12-03T04:00:00Z", ...o });
  const view = (x: TaskMessage) => renderToStaticMarkup(<TaskMessageView m={x} title="제목 읽기" chatId="c" onSaved={() => {}} onError={() => {}} />);
  it("답: label 「Aside · 시각」 + 마크다운 · 스크린샷은 core 그림 주소 · js 블록이면 낱말 「대본으로 저장」", () => {
    const p = "/Users/fake/.aside/u/0/sessions/2026-12-03_x/tmp/example.png";
    const h = view(m({ text: `**Example Domain** 이에요.\n\n![화면](${p})\n\n\`\`\`js\nconsole.log(1)\n\`\`\`` }));
    expect(h).toMatch(/t-label tasks-said__who">Aside · \d\d:\d\d</);
    expect(h).toContain("<strong>Example Domain</strong>");
    expect(h).toContain(`src="/api/aside/image?path=${encodeURIComponent(p).replace(/&/g, "&amp;")}"`);
    expect(h).toContain('alt="화면"');
    expect(h).toMatch(/class="d-word"><span class="d-word__text">대본으로 저장/);
    expect(view(m({ text: "코드 없음" }))).not.toContain("대본으로 저장");
    expect(view(m({ text: `([스크린샷](${p}))` }))).toContain(`href="/api/aside/image?path=${encodeURIComponent(p)}"`);
    expect(view(m({ text: "[예](https://example.com/)" }))).toContain('href="https://example.com/" target="_blank"');
  });
  it("내 말은 오른쪽 칩 · 끼어든 말은 label · 실패는 인주 「확인 필요」 · 멈춤은 caption", () => {
    expect(view(m({ role: "me", kind: "say", text: "열어 줘" }))).toMatch(/class="tasks-me"><p class="tasks-me__chip t-ui">열어 줘/);
    expect(view(m({ role: "me", kind: "steer", text: "6병짜리로" }))).toContain('t-label tasks-me__tag">끼어들기<');
    const bad = view(m({ kind: "error", text: "로그인 필요" }));
    expect(bad).toContain('role="alert"');
    expect(bad).toContain('t-label t-seal">확인 필요<');
    expect(view(m({ kind: "stopped", text: "멈췄습니다" }))).toContain('t-caption">멈췄습니다<');
  });
  it("상태 낱말: 도는 중만 숨쉬는 점, 나머지는 낱말뿐", () => {
    expect(renderToStaticMarkup(<StateText state="running" />)).toContain("tasks-state__pulse");
    expect(renderToStaticMarkup(<StateText state="done" />)).toMatch(/tasks-state--done t-label" data-state="done">끝남</);
    expect(renderToStaticMarkup(<StateText state="check" />)).toContain(">확인 필요<");
  });
});

describe("대화 머리", () => {
  const m = (o: Partial<TaskMessage>): TaskMessage => ({ id: 1, chatId: "c", role: "aside", kind: "answer", text: "", createdAt: "2026-12-03T04:00:00Z", ...o });
  it("확인 필요: 인주 상태 낱말 옆에 낱말 「이어서 말하기」, 아래 까닭 한 줄", () => {
    const h = renderToStaticMarkup(<ChatHead chat={chat("c", { status: "failed", error: "로그인이 풀려 있어요." })} />);
    expectNewFace(h);
    expect(h).toMatch(/tasks-state--check t-label" data-state="check">확인 필요<.*>이어서 말하기<.*t-body tasks-head__why">로그인이 풀려 있어요\.</s);
    expect(h).toMatch(/<a class="tasks-head__crumb" href="#\/workshop\/aside">맡긴 일<\/a>/);
  });
  it("Aside 가 지운 대화는 「이어서 말하기」 없이 까닭만, 도는 중이면 「멈추기」", () => {
    const gone = renderToStaticMarkup(<ChatHead chat={chat("g", { status: "failed", error: `${ASIDE_GONE}.` })} />);
    expect(gone).not.toContain("이어서 말하기");
    expect(gone).toContain("tasks-head__why");
    const run = renderToStaticMarkup(<ChatHead chat={chat("r", { status: "running" })} />);
    expect(run).toContain(">멈추기<");
    expect(run).not.toContain("tasks-head__why");
  });
  it("workingText: 중간 글이 마지막 Aside 답과 같으면 빼고, 다르면 둔다", () => {
    const said = [m({ role: "me", text: "찾아 줘" }), m({ text: "대회 두 곳을 찾았어요" })];
    expect(workingText({ progress: "대회 두 곳을 찾았어요" }, said)).toBeNull();
    expect(workingText({ progress: "코스를 비교하는 중" }, said)).toBe("코스를 비교하는 중");
    expect(workingText({ progress: null }, said)).toBeNull();
  });
});

describe("입력 한 줄(TaskLine)", () => {
  it("밑줄 입력 + 마이크/보내기, 안내 줄(Enter·Shift) 없음, 자리표시는 받은 대로", () => {
    const h = renderToStaticMarkup(<TaskLine draftKey="t-line" label="이어서 말하기" placeholder="끼어들어 말하기" onSend={() => {}} />);
    expect(h).toContain('class="tasks-say"');
    expect(h).toContain('placeholder="끼어들어 말하기"');
    expect(h).not.toMatch(/Enter|Shift|d-kbd/);
    expect(renderToStaticMarkup(<TaskLine draftKey="t-line2" label="x" placeholder="x" disabled onSend={() => {}} />)).toContain("tasks-say--off");
  });
});

describe("마스터", () => {
  it("masterItems: 잇단 맡김은 묶음 하나, 빈 마스터 글은 건너뜀, 카드 없는 도구 줄은 뺌", () => {
    const L = (id: number, role: MasterLine["role"], text = "", card: MasterLine["card"] = null): MasterLine => ({ id, role, text, card, createdAt: "2026-12-03T04:00:00Z" });
    const card = (profile: string): MasterLine["card"] => ({ kind: "assign", chatId: `c-${profile}`, profile, task: "일", ok: true });
    const it2 = masterItems([L(1, "me", "해 줘"), L(2, "master", ""), L(3, "tool", "", card("a")), L(4, "tool", "", null), L(5, "tool", "", card("b")), L(6, "master", "맡겼어요"), L(7, "tool", "", card("c"))]);
    expect(it2.map((x) => (x.kind === "disp" ? `disp:${x.cards.map((c) => c.card.profile).join("")}` : x.l.id))).toEqual([1, "disp:ab", 6, "disp:c"]);
  });
  it("#/workshop/aside/master 는 읽는 동안 명조 표제 「마스터」와 빈 지면", () => {
    const h = renderToStaticMarkup(<TasksSpace route={{ master: true }} list={{ available: true, chats: [], scripts: [] }} wide signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expect(h).toMatch(/t-display tasks-head__title">마스터</);
    expect(h).toContain("tasks-wait");
    // 눈썹 글은 사람 말 — 모델 이름·OpenRouter 없음
    expect(h).toContain("여러 프로필에 나눠 맡기기");
    expect(h).not.toContain("OpenRouter");
  });
});

describe("프로젝트 묶기", () => {
  it("고르기 값: OTTO 권함·그 밖은 projectId null, 프로젝트는 그 id", () => {
    expect(projectIdOf(PROJECT_AUTO)).toBeNull();
    expect(projectIdOf(PROJECT_NONE)).toBeNull();
    expect(projectIdOf("p-otto")).toBe("p-otto");
  });
  it("고르기: 기본은 한 줄 「OTTO 권함 · 바꾸기」(프로젝트 이름 없음)", () => {
    const h = renderToStaticMarkup(<ProjectPicker projects={[{ key: "p-otto", name: "otto" }]} value={PROJECT_AUTO} onChange={() => {}} pending={null} onPick={() => {}} onCancel={() => {}} />);
    expect(h).toMatch(/aria-pressed="true"><span class="d-word__text">OTTO 권함<.*d-words__sep.*>바꾸기</s);
    expect(h).not.toContain(">otto<");
    expect(h).not.toContain("tasks-pick__clip");
    const one = renderToStaticMarkup(<ProjectPicker projects={[{ key: "p-otto", name: "otto" }]} value="p-otto" onChange={() => {}} pending={null} onPick={() => {}} onCancel={() => {}} />);
    expect(one).toMatch(/aria-pressed="true"><span class="d-word__text">otto<.*바꾸기/s);
  });
  it("펼치면: 최근 프로젝트 넷 + 「n개 더 보기」, 고른 것은 넷 밖이어도 보임, 점은 줄 머리에서 잘리는 칸 안", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ key: `p${i}`, name: `프로젝트${i}` }));
    const h = renderToStaticMarkup(<ProjectPicker projects={many} value="p7" onChange={() => {}} pending={null} onPick={() => {}} onCancel={() => {}} defaultOpen />);
    expect(PICK_ROWS).toBe(4);
    expect(h).toContain('class="tasks-pick__clip"');
    expect(h).toMatch(/프로젝트0.*프로젝트3.*aria-pressed="true"><span class="d-word__text">프로젝트7<.*4개 더 보기/s);
    expect(h).not.toContain("프로젝트4<");
  });
  it("고르기(펼침): 낱말 줄(OTTO 권함 · 그 밖 · 프로젝트), 고른 것만 켜짐, select 상자 없음", () => {
    const h = renderToStaticMarkup(<ProjectPicker projects={[{ key: "p-otto", name: "otto" }]} value={PROJECT_AUTO} onChange={() => {}} pending={null} onPick={() => {}} onCancel={() => {}} defaultOpen />);
    expect(h).toMatch(/aria-pressed="true"><span class="d-word__text">OTTO 권함</);
    expect(h).toMatch(/aria-label="그 밖\(프로젝트 없음\)" aria-pressed="false"/);
    expect(h).toMatch(/aria-pressed="false"><span class="d-word__text">otto</);
    expect(h).not.toContain("<select");
    expect(h).not.toContain("더 보기");
  });
  it("보낼 때 권함이 나오면 OTTO 문장으로 묻고 권한 프로젝트(인주) · 그 밖으로 · 그만", () => {
    const h = renderToStaticMarkup(
      <ProjectPicker projects={[]} value={PROJECT_AUTO} onChange={() => {}} pending={{ text: "otto 저장소 정리", picks: [{ id: "p-otto", name: "otto", why: ["otto"], score: 2 }] }} onPick={() => {}} onCancel={() => {}} />,
    );
    expect(h).toContain("d-lead");
    expect(h).toContain("이 일은 어느 프로젝트 일인가요?");
    expect(h).toMatch(/d-word d-word--seal" aria-label="otto — 겹친 낱말 otto"/);
    expect(h).toContain("그 밖으로");
    expect(h).toContain("그만");
  });
  it("주소: 작업실 안 #/workshop/aside, 모모 #/tasks 는 그리로 옮겨 적음", () => {
    const id = "0123abcd-0000-4000-8000-000000000000";
    expect(taskChatHash(id)).toBe(`#/workshop/aside/c/${id}`);
    expect(taskScriptHash(3)).toBe("#/workshop/aside/s/3");
    const r = parseHash(taskChatHash(id)).route;
    expect(r).toMatchObject({ view: "tab", tab: "workshop", path: ["aside", "c", id] });
    expect(tasksRoute(r.view === "tab" ? r.path : [])).toEqual({ chat: id });
    expect(tasksRoute(["aside"])).toEqual({});
    expect(tasksRoute(["aside", "new"])).toEqual({ fresh: true });
    expect(tasksRoute(["aside", "master"])).toEqual({ master: true });
    expect(tasksRoute(["aside", "s", "12"])).toEqual({ script: 12 });
    expect(tasksRoute(["aside", "c", "nope"])).toEqual({});
    expect(tasksRoute(["projects"])).toBeNull();
    expect(parseHash("#/tasks/c/x").canonical).toBe(TASKS_HASH);
  });
});

describe("새 세션 시트", () => {
  it("typedPathOf: / 나 ~ 로 시작하면 경로(끝 / 뗌), 아니면 찾기 낱말", () => {
    expect(typedPathOf("~/Projects/otto/")).toBe("~/Projects/otto");
    expect(typedPathOf("/")).toBe("/");
    expect(typedPathOf("~")).toBe("~");
    expect(typedPathOf("otto")).toBeNull();
    expect(typedPathOf("~x")).toBeNull();
  });
});

/** tasks.css 규칙(선택자 → 선언) — 화면 시험이 DOM 없이 도므로 계산된 값은 캐스케이드를 직접 따져 본다 */
const css = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
function rules(src: string): { sel: string[]; decl: Record<string, string> }[] {
  const out: { sel: string[]; decl: Record<string, string> }[] = [];
  for (const m of src.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const decl: Record<string, string> = {};
    for (const d of m[2]!.split(";")) {
      const [k, ...v] = d.split(":");
      if (k?.trim() && v.length) decl[k.trim()] = v.join(":").trim();
    }
    out.push({ sel: m[1]!.split(",").map((x) => x.trim()), decl });
  }
  return out;
}
/** 클래스 선택자 특이도(클래스·속성·가상클래스 수, 요소 수) — :where() 는 0 */
const spec = (sel: string): [number, number] => {
  const s = sel.replace(/:where\([^)]*\)/g, "");
  const cls = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  const el = (s.match(/(^|[\s>+~])[a-z][\w-]*/g) ?? []).length;
  return [cls, el];
};
const gt = (a: [number, number], b: [number, number]) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);

describe("tasks.css — 새 얼굴 약속", () => {
  const tasks = rules(css("./tasks.css"));
  const type = rules(css("./design/type.css"));
  const find = (rs: typeof tasks, sel: string) => rs.filter((r) => r.sel.includes(sel));
  it("「확인 필요」 상태 낱말의 계산된 색은 인주: .t-label(ink-3)보다 특이도가 높은 규칙이 --seal", () => {
    const label = find(type, ".t-label").find((r) => r.decl.color)!;
    expect(label.decl.color).toBe("var(--ink-3)");
    const check = tasks.filter((r) => r.decl.color && r.sel.some((x) => x.includes("tasks-state--check")));
    expect(check.length).toBeGreaterThan(0);
    for (const r of check) {
      expect(r.decl.color).toBe("var(--seal)");
      for (const x of r.sel.filter((y) => y.includes("tasks-state--check"))) expect(gt(spec(x), spec(".t-label"))).toBe(true);
    }
    // 「확인 필요」 장 머리도 인주
    expect(find(tasks, ".tasks-ch--check .d-chapter__title")[0]?.decl.color).toBe("var(--seal)");
  });
  it("굵기 700 이상 없음 · 답 속 소제목은 명조 600 · 표 머리 600", () => {
    for (const r of tasks) {
      const w = r.decl["font-weight"];
      if (w) expect(w === "bold" || Number(w) >= 700).toBe(false);
    }
    const h = find(tasks, ".tasks-md h2")[0]!;
    expect(h.decl["font-family"]).toBe("var(--font-serif)");
    expect(h.decl["font-weight"]).toBe("600");
    const th = tasks.filter((r) => r.sel.includes(".tasks-md th") && r.decl["font-weight"]);
    expect(th.map((r) => r.decl["font-weight"])).toEqual(["600"]);
  });
  it("눈썹 글 되돌아가기 링크 누름 칸 44px(14 + 15·2), 코드 칸은 손잡이 없음", () => {
    const crumb = find(tasks, ".tasks-head__crumb")[0]!;
    expect(crumb.decl.padding).toBe("15px var(--s-2)");
    expect(crumb.decl.margin).toBe("-15px calc(-1 * var(--s-2))");
    expect(find(tasks, ".tasks-code")[0]!.decl.resize).toBe("none");
  });
  it("옛 화면 꼴 없음: 떠 있는 단추(position: fixed)·테두리 상자·그림자 없음", () => {
    for (const r of tasks) {
      expect(r.decl.position === "fixed").toBe(false);
      expect(r.decl["box-shadow"] && !r.decl["box-shadow"].includes("var(--seal)")).toBeFalsy();
      if (r.decl.border) expect(r.decl.border).toBe("0");
    }
  });
});

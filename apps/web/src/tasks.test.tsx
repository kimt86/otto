// 맡긴 일(U34 — 모모 tasks.test.tsx 를 옮김): 순수 함수 · 목록 · 답 그리기 · 입력창 끼어들기 단추 · 프로젝트 고르기 · 주소
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AsideProfiles, MasterLine, TaskChat, TaskMessage, TaskScript } from "./api.ts";
import { Composer } from "./otto-chat.tsx";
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
import { ASIDE_GONE, isGoneChat, masterItems, ProjectPicker, TaskList, TaskMessageView, TasksSpace } from "./tasks-view.tsx";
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

describe("프로필(12-03 둘째 판)", () => {
  it("profileName · shownProfiles · pickProfile · ofProfile", () => {
    // 이름은 구글 계정 아이디(이메일 @ 앞) — 이메일이 없으면 Aside 이름 괄호 속, 그것도 없으면 Aside 이름
    expect(profileName({ label: "첫째 (first01)", email: "first01@example.com" })).toEqual({ name: "first01", handle: "" });
    expect(profileName({ label: "첫째 (first01)", email: null })).toEqual({ name: "first01", handle: "" });
    expect(profileName({ label: "Profile 4", email: null })).toEqual({ name: "Profile 4", handle: "" });
    // 한 계정 두 프로필: 아이디가 겹치면 Aside 이름을 손잡이로
    const two = [{ label: "Second (second02)", email: "second02@example.com" }, { label: "Profile 4", email: "second02@example.com" }];
    expect(profileName(two[0]!, two)).toEqual({ name: "second02", handle: "Second" });
    expect(profileName(two[1]!, two)).toEqual({ name: "second02", handle: "Profile 4" });
    // 닫힌 프로필은 대화가 있을 때만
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
  it("목록(12-04 리디자인): 프로필 칩 없이 프로필 묶음, 하는 중은 맨 위 지금 띠, 대본엔 프로필 이름", () => {
    const h = renderToStaticMarkup(
      <TaskList data={{ available: true, chats: [chat("a"), chat("b", { account: B, status: "running", progress: "보는 중" })], scripts: [script(1, { account: B }), script(2, { account: A })], profiles: PROF }} current={{}} now={now} />,
    );
    expect(h).not.toContain("radiogroup");
    expect(h).not.toContain("ui-count");
    expect(h).toMatch(/atkl__now.*대화 b.*third03, 보는 중.*snav__grph">first01<.*대화 a.*snav__grph">third03<.*맡긴 일 없음.*대본.*대본 1.*third03, 아직 안 돌림.*대본 2.*first01, 아직 안 돌림/s);
    // 닫힌 프로필은 대화가 없으면 묶음도 없음
    expect(h).not.toContain("Profile 4");
    expect(h).not.toContain(">c<");
  });
  it("묶음이 다섯 줄을 넘으면 「n개 더 보기」", () => {
    const many = Array.from({ length: 7 }, (_, i) => chat(`m${i}`, { account: A }));
    const h = renderToStaticMarkup(<TaskList data={{ available: true, chats: many, scripts: [], profiles: PROF }} current={{}} now={now} />);
    expect(h).toContain("2개 더 보기");
    expect(h).toContain("대화 m4");
    expect(h).not.toContain("대화 m5");
  });
  it("새로 맡기기: 누구에게(마스터 · 열린 프로필) 라디오, 기본은 기본 프로필, 입력창은 그 이름을 말한다", () => {
    const list = { available: true, chats: [chat("r", { account: B, status: "running" })], scripts: [], profiles: PROF, master: { running: false, last: null, at: null } };
    const h = renderToStaticMarkup(<TasksSpace route={{ fresh: true }} list={list} wide={false} signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expect(h).toContain("누구에게 맡길까요");
    expect(h).toMatch(/role="radiogroup".*마스터.*프로필 여럿에 나눠 맡기고.*aria-checked="true"[^>]*>.*first01.*맡긴 일 없음.*third03.*하는 중 1개/s);
    expect(h).toContain('placeholder="first01 에게 맡길 일');
    expect(h).not.toContain("Profile 4");
    // 넓은 화면 #/workshop/aside 가운데도 같은 화면
    expect(renderToStaticMarkup(<TasksSpace route={{}} list={list} wide signal={0} now={now} onListChanged={() => {}} onError={() => {}} />)).toContain("누구에게 맡길까요");
  });
});

describe("마스터 · 가져온 대화(12-03 셋째 판)", () => {
  it("지금 띠 맨 위 마스터 줄(마지막 글 · 생각 중), 가져온 대화는 「직접」", () => {
    const h = renderToStaticMarkup(
      <TaskList
        data={{ available: true, chats: [chat("a", { source: "aside" }), chat("b", { source: "master", status: "running", progress: "보는 중" })], scripts: [], master: { running: true, last: "둘에게 맡겼어요", at: "2026-12-03T04:59:00Z" } }}
        current={{ master: true }}
        now={now}
      />,
    );
    expect(h).toMatch(/atkl__nowli atkl__nowli--on" href="#\/workshop\/aside\/master" aria-current="page".*생각하는 중.*마스터.*나눠 맡기는 중/s);
    expect(h).toContain("직접, 끝남");
    expect(h).toContain("대화 b");
    expect(h).toContain('aria-label="맥서버 Aside 대화 새로 읽기"');
    // 마스터도 하는 중도 없으면 지금 띠 없음
    expect(renderToStaticMarkup(<TaskList data={{ available: true, chats: [chat("a")], scripts: [] }} current={{}} now={now} />)).not.toContain("atkl__now");
  });
  it("#/workshop/aside/master 는 마스터 화면(읽는 동안 자리)", () => {
    const h = renderToStaticMarkup(<TasksSpace route={{ master: true }} list={{ available: true, chats: [], scripts: [] }} wide signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expect(h).toContain("마스터");
    expect(h).toContain("quiet-wait__line");
  });
  it("masterItems: 잇단 맡김은 띠 하나, 빈 마스터 글은 건너뜀, 카드 없는 도구 줄은 뺌", () => {
    const L = (id: number, role: MasterLine["role"], text = "", card: MasterLine["card"] = null): MasterLine => ({ id, role, text, card, createdAt: "2026-12-03T04:00:00Z" });
    const card = (profile: string): MasterLine["card"] => ({ kind: "assign", chatId: `c-${profile}`, profile, task: "일", ok: true });
    const it2 = masterItems([L(1, "me", "해 줘"), L(2, "master", ""), L(3, "tool", "", card("a")), L(4, "tool", "", null), L(5, "tool", "", card("b")), L(6, "master", "맡겼어요"), L(7, "tool", "", card("c"))]);
    expect(it2.map((x) => (x.kind === "disp" ? `disp:${x.cards.map((c) => c.card.profile).join("")}` : x.l.id))).toEqual([1, "disp:ab", 6, "disp:c"]);
  });
});

describe("목록", () => {
  it("머리 · 하는 중(지금 띠, 중간 글) · 대화(실패 까닭) · 대본(마지막 실행), 지금 것 켜짐", () => {
    const h = renderToStaticMarkup(
      <TaskList
        data={{
          available: true,
          chats: [chat("a"), chat("b", { status: "running", progress: "열어 보는 중" }), chat("c", { status: "failed", error: "로그인 필요", updatedAt: "2026-12-03T04:40:00Z" })],
          scripts: [script(1, { lastRun: { id: 1, scriptId: 1, status: "ok", output: "", error: null, ms: 1200, startedAt: "2026-12-03T04:58:00Z", endedAt: "2026-12-03T04:58:02Z" } }), script(2)],
        }}
        current={{ chat: "b" }}
        now={now}
      />,
    );
    expect(h).toContain("<span>Aside</span>");
    expect(h).toContain('href="#/workshop/aside/new" aria-label="새로 맡기기"');
    expect(h).toMatch(/atkl__now.*대화 b.*열어 보는 중.*snav__grph">대화<.*대화 c.*실패, 로그인 필요.*대화 a.*대본.*대본 1.*성공, 1\.2초.*대본 2.*아직 안 돌림/s);
    expect(h).toContain('href="#/workshop/aside/c/b" aria-current="page"');
    expect(h).toContain('href="#/workshop/aside/s/1"');
    expect(h).toContain("hr__dot hr__dot--spin");
    expect(h).toContain("hr__dot hr__dot--warn");
  });
  it("Aside 가 없으면 알림, 비었으면 안내, 읽는 중이면 자리", () => {
    expect(renderToStaticMarkup(<TaskList data={{ available: false, chats: [], scripts: [] }} current={{}} now={now} />)).toContain("맥서버에 Aside 가 없어");
    expect(renderToStaticMarkup(<TaskList data={{ available: true, chats: [], scripts: [] }} current={{}} now={now} />)).toContain("아직 맡긴 일이 없습니다");
    expect(renderToStaticMarkup(<TaskList data={null} current={{}} now={now} />)).toContain("quiet-wait__line");
  });
  it("폰 #/workshop/aside 는 목록 화면, 넓은 화면 #/workshop/aside 는 새로 맡기기", () => {
    const list = { available: true, chats: [chat("a")], scripts: [] };
    const phone = renderToStaticMarkup(<TasksSpace route={{}} list={list} wide={false} signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expect(phone).toContain("atkl--page");
    expect(phone).toContain("대화 a");
    const wide = renderToStaticMarkup(<TasksSpace route={{}} list={list} wide signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expect(wide).toContain("누구에게 맡길까요");
    // 프로필도 마스터도 없으면(옛 core) 기본 프로필로 — 입력창은 열려 있다
    expect(wide).toContain('placeholder="맡길 일을 말해 주세요"');
  });
});

describe("대화 말", () => {
  const m = (o: Partial<TaskMessage>): TaskMessage => ({ id: 1, chatId: "c", role: "aside", kind: "answer", text: "", createdAt: "2026-12-03T04:00:00Z", ...o });
  const view = (x: TaskMessage) => renderToStaticMarkup(<TaskMessageView m={x} title="제목 읽기" chatId="c" onSaved={() => {}} onError={() => {}} />);
  it("답: 마크다운 · 스크린샷은 core 그림 주소 · js 블록이면 「대본으로 저장」", () => {
    const p = "/Users/fake/.aside/u/0/sessions/2026-12-03_x/tmp/example.png";
    const h = view(m({ text: `**Example Domain** 이에요.\n\n![화면](${p})\n\n\`\`\`js\nconsole.log(1)\n\`\`\`` }));
    expect(h).toContain("<strong>Example Domain</strong>");
    expect(h).toContain(`src="/api/aside/image?path=${encodeURIComponent(p).replace(/&/g, "&amp;")}"`);
    expect(h).toContain('alt="화면"');
    expect(h).toContain("대본으로 저장");
    expect(view(m({ text: "코드 없음" }))).not.toContain("대본으로 저장");
    // 스크린샷을 링크로 줄 때도 core 그림 주소로
    expect(view(m({ text: `([스크린샷](${p}))` }))).toContain(`href="/api/aside/image?path=${encodeURIComponent(p)}"`);
    expect(view(m({ text: "[예](https://example.com/)" }))).toContain('href="https://example.com/" target="_blank"');
  });
  it("내 말 · 끼어든 말 · 실패 · 멈춤", () => {
    expect(view(m({ role: "me", kind: "say", text: "열어 줘" }))).toContain('class="msg msg--user"');
    expect(view(m({ role: "me", kind: "steer", text: "6병짜리로" }))).toContain("끼어들기, ");
    expect(view(m({ kind: "error", text: "로그인 필요" }))).toContain('role="alert"');
    expect(view(m({ kind: "stopped", text: "멈췄습니다" }))).toContain("멈췄습니다");
  });
});

describe("입력창 끼어들기(Composer onSteer)", () => {
  it("하는 중이면 멈추기와 끼어들기 단추 둘, 안내 글은 받은 대로", () => {
    const h = renderToStaticMarkup(
      <Composer handle={{ current: null }} draftKey="t" disabled suggest={false} placeholder="끼어들어 말하기" onSend={() => {}} onSteer={() => {}} onStop={() => {}} onFocus={() => {}} />,
    );
    expect(h).toContain('title="멈추기"');
    expect(h).toContain('title="끼어들어 말하기"');
    expect(h).toContain('placeholder="끼어들어 말하기"');
    const plain = renderToStaticMarkup(<Composer handle={{ current: null }} draftKey="t" disabled suggest={false} onSend={() => {}} onStop={() => {}} onFocus={() => {}} />);
    expect(plain).not.toContain("끼어들어");
    expect(plain).toContain('placeholder="OTTO 에게 말하기"');
  });
});

describe("프로젝트 묶기(U34)", () => {
  it("고르기 값: OTTO 권함·그 밖은 projectId null, 프로젝트는 그 id", () => {
    expect(projectIdOf(PROJECT_AUTO)).toBeNull();
    expect(projectIdOf(PROJECT_NONE)).toBeNull();
    expect(projectIdOf("p-otto")).toBe("p-otto");
  });

  it("고르기: OTTO 권함(기본) · 그 밖 · 프로젝트 목록", () => {
    const h = renderToStaticMarkup(
      <ProjectPicker projects={[{ key: "p-otto", name: "otto" }]} value={PROJECT_AUTO} onChange={() => {}} pending={null} onPick={() => {}} onCancel={() => {}} />,
    );
    expect(h).toContain("OTTO 권함");
    expect(h).toContain("그 밖(프로젝트 없음)");
    expect(h).toContain('value="p-otto"');
  });

  it("보낼 때 권함이 나오면 권한 프로젝트 단추와 「그 밖으로」·「취소」", () => {
    const h = renderToStaticMarkup(
      <ProjectPicker
        projects={[]}
        value={PROJECT_AUTO}
        onChange={() => {}}
        pending={{ text: "otto 저장소 정리", picks: [{ id: "p-otto", name: "otto", why: ["otto"], score: 2 }] }}
        onPick={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(h).toContain(">otto<");
    expect(h).toContain('title="겹친 낱말: otto"');
    expect(h).toContain("그 밖으로");
    expect(h).toContain("취소");
    expect(h).not.toContain("<select");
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

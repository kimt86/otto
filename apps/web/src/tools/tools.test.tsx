// 도구(O-39) 시험: 도구 모음 약속 · 주소(옛 영상 글 주소 옮겨 적기) · 들어가는 길(목차 단·나와 OTTO·⌘K) · 「유튜브 → 글」 셈과 그리기. 시험 자료는 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import type { VideoChannel, VideoJob, VideoPostMeta } from "../api.ts";
import { isDeep, parentHash, parseHash, screenOf, TOOLS_HASH, toolHash } from "../nav.ts";
import { paletteIdOf, screenItems } from "../palette.ts";
import { ContentsColumn } from "../shell/contents-column.tsx";
import { BackLine } from "../shell/frame.tsx";
import { placeAlerts } from "../shell/place-row.tsx";
import { MeRows } from "../shell/status-dot.tsx";
import { usageRing } from "../usage.ts";
import { TOOLS, toolById, toolList, type ToolDef } from "./registry.ts";
import { ToolsHome, ToolsScreen } from "./tools.tsx";
import youtube from "./youtube/tool.ts";
import { countYear, dayText, factLine, postBody, scheduleText, seenText, postOfPath, videoPostHash, weekRange, youtubeHash } from "./youtube/model.ts";
import { ChannelEdit, LinkMaker, Posts } from "./youtube/screen.tsx";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const post = (o: Partial<VideoPostMeta>): VideoPostMeta => ({ folder: "만드는사람", file: "a.md", title: "작은 도구를 직접 만드는 이유", sourceTitle: "", videoId: null, url: null, group: "만드는사람", published: "2026-12-01", created: "2026-12-08", summary: "", analysis: null, duration: 720, ...o });
const job = (o: Partial<VideoJob>): VideoJob => ({ videoId: "abcDEF12345", title: "영상", channelId: "", channel: "", mode: "auto", status: "running", step: "글 쓰는 중", error: null, requestedAt: "", startedAt: null, finishedAt: null, post: null, note: null, ...o });
const chan = (o: Partial<VideoChannel> = {}): VideoChannel => ({ id: "youtube:sample", name: "샘플 채널", handle: "sample", enabled: true, mode: "auto", every: 60, times: [], days: [0, 1, 2, 3, 4, 5, 6], ...o });
// 2026-12-11(금) 15:00 이 기기 시각
const NOW = new Date(2026, 11, 11, 15, 0).getTime();

afterEach(() => vi.unstubAllGlobals());

describe("도구 모음 약속(registry)", () => {
  const def = (id: string, order: number, name = id): ToolDef => ({ id, name, description: "", order, Screen: () => null });
  it("폴더 모듈 → order 순 목록, id 꼴이 틀리거나 겹치면 뺀다", () => {
    const list = toolList({ "./b/tool.ts": { default: def("b", 20) }, "./a/tool.ts": { default: def("a", 10) }, "./x/tool.ts": { default: def("Bad Id", 1) }, "./c/tool.ts": { default: def("a", 5) }, "./d/tool.ts": {} });
    expect(list.map((t) => t.id)).toEqual(["a", "b"]);
  });
  it("도구 1 은 「영상 → 글」(#/tools/youtube — O-61 옛 「유튜브 → 글」)", () => {
    expect(TOOLS.map((t) => t.id)).toContain("youtube");
    expect(toolById("youtube")).toMatchObject({ name: "영상 → 글", icon: "play" });
    expect(toolById("nope")).toBeNull();
    expect(toolHash("youtube")).toBe(youtubeHash);
  });
});

describe("주소", () => {
  it("#/tools · #/tools/<id>(/…) — 깊이 1, 도구 하나의 뒤로는 도구 첫 화면", () => {
    expect(parseHash("#/tools")).toEqual({ route: { view: "tools", path: [] }, canonical: null });
    const r = parseHash("#/tools/youtube/p/%EC%83%98%ED%94%8C/2026-12-07_%EA%B8%80.md").route;
    expect(r).toEqual({ view: "tools", path: ["youtube", "p", "샘플", "2026-12-07_글.md"] });
    expect(isDeep(r)).toBe(true);
    expect(parentHash(r)).toBe(TOOLS_HASH);
    expect(screenOf(parseHash("#/tools/youtube").route)).toBe("tools/youtube");
    expect(videoPostHash("샘플", "2026-12-07_글.md")).toBe("#/tools/youtube/p/%EC%83%98%ED%94%8C/2026-12-07_%EA%B8%80.md");
    expect(postOfPath(["p", "샘플", "a.md"])).toEqual({ folder: "샘플", file: "a.md" });
    expect(postOfPath(["p", "샘플"])).toBeNull();
  });
  it("옛 영상 글 주소는 도구로 옮겨 적는다: #/youtube·#/videos·#/records/videos·#/records/seen, 글 하나는 그 글 읽기", () => {
    for (const h of ["#/youtube", "#/youtube/posts", "#/videos", "#/records/videos", "#/records/videos/channels", "#/records/seen", "#/records/seen/month/2026-12"]) expect(parseHash(h).canonical).toBe("#/tools/youtube");
    expect(parseHash("#/records/videos/p/%EC%83%98%ED%94%8C/a.md")).toEqual({ route: { view: "tools", path: ["youtube", "p", "샘플", "a.md"] }, canonical: "#/tools/youtube/p/%EC%83%98%ED%94%8C/a.md" });
    // 다른 기록 렌즈는 그대로
    expect(parseHash("#/records/words").canonical).toBeNull();
  });
  it("뒤로 줄: 도구 하나는 「‹ 도구」, 도구 첫 화면은 「‹ 나와 OTTO」", () => {
    expect(text(renderToStaticMarkup(<BackLine route={parseHash("#/tools/youtube").route} onBack={() => {}} />))).toBe("도구");
    expect(renderToStaticMarkup(<BackLine route={parseHash("#/tools/youtube").route} onBack={() => {}} />)).toContain('href="#/tools"');
    expect(text(renderToStaticMarkup(<BackLine route={parseHash("#/tools").route} onBack={() => {}} />))).toBe("나와 OTTO");
  });
});

describe("들어가는 길(아래 자리 줄에는 없음)", () => {
  const lines = { today: "", plan: "", records: "", errands: "", workshop: "", heard: "" };
  const none = { pending: [], sessions: [], errands: null, listening: false } as never;
  it("넓은 화면 목차 단 맨 아래 「오늘 · 계획 · 도구 · 자료실 · 알림함」 차례, 지금 도구면 켜짐", () => {
    const h = renderToStaticMarkup(<ContentsColumn current="today" currentProject={null} lines={lines} alerts={placeAlerts(none)} projects={[]} hashOf={() => "#/today"} onMe={() => {}} alert={false} inbox={{ unseen: 0, on: false }} />);
    const links = [...h.matchAll(/class="shell-contents__link[^"]*" href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual(["#/today", "#/today", "#/tools", "#/workshop/drafts", "#/inbox"]);
    const on = renderToStaticMarkup(<ContentsColumn current="settings" currentProject={null} lines={lines} alerts={placeAlerts(none)} projects={[]} hashOf={() => "#/today"} onMe={() => {}} alert={false} toolsOn />);
    expect(on).toMatch(/shell-contents__link shell-contents__link--on" href="#\/tools" aria-current="page"[^>]*>도구/);
  });
  it("나와 OTTO 시트: 알림함 아래 「도구 · 영상 → 글」 줄", () => {
    const h = renderToStaticMarkup(
      <MeRows conn="open" usage={usageRing(null, { now: NOW, failed: false })} accounts={null} accountValue={null} keyLabel={null} newBuild={false} googleReconnect={false} open={null} onToggle={() => {}} onSearch={() => {}} onSettings={() => {}} onUpdate={() => {}} />,
    );
    const t = text(h);
    expect(t).toContain("도구 영상 → 글");
    expect(t.indexOf("알림함")).toBeLessThan(t.indexOf("도구"));
    expect(t.indexOf("도구")).toBeLessThan(t.indexOf("자료실"));
  });
  it("⌘K: 화면 「도구」와 도구마다 한 줄(「영상 글」로 찾아도 걸림), 지금 화면 id", () => {
    const items = screenItems();
    expect(items.find((i) => i.href === "#/tools")).toMatchObject({ title: "도구" });
    const yt = items.find((i) => i.href === "#/tools/youtube")!;
    expect(yt).toMatchObject({ title: "영상 → 글", sub: "도구" });
    expect(yt.keywords).toContain("영상 글");
    expect(paletteIdOf(parseHash("#/tools").route)).toBe("v:#/tools");
    expect(paletteIdOf(parseHash("#/tools/youtube").route)).toBe("v:#/tools/youtube");
    expect(paletteIdOf(parseHash("#/tools/youtube/p/a/b").route)).toBeNull();
  });
});

describe("도구 첫 화면", () => {
  it("줄 = 이름 · 한 줄 설명 · 사실 한 줄(일하는 중이면 OTTO 점), 누르면 그 도구", () => {
    const h = renderToStaticMarkup(<ToolsHome tools={[youtube]} facts={{ youtube: { text: "만드는 중 1 · 채널 9개 · 이번 주 글 3편", busy: true } }} />);
    expect(h).toContain('href="#/tools/youtube"');
    expect(text(h)).toContain("영상 → 글 영상 링크(유튜브·인스타 릴스·틱톡·X 등) 하나를 읽고 글로 남겨 둡니다.");
    expect(text(h)).toContain("만드는 중 1 · 채널 9개 · 이번 주 글 3편");
    expect(h).toContain("d-otto");
    expect(text(renderToStaticMarkup(<ToolsHome tools={[youtube]} facts={{}} />))).toContain("읽는 중…");
    expect(text(renderToStaticMarkup(<ToolsHome tools={[youtube]} facts={{ youtube: null }} />))).toContain("지금은 못 읽었어요");
  });
  it("모르는 도구는 「없는 도구예요」", () => {
    expect(text(renderToStaticMarkup(<ToolsScreen path={["nope"]} now={NOW} onError={() => {}} />))).toContain("없는 도구예요");
  });
});

describe("유튜브 → 글", () => {
  it("이번 주(월요일 시작)·올해 셈, 사실 한 줄", () => {
    expect(weekRange(NOW)).toEqual(["2026-12-07", "2026-12-13"]);
    const posts = [post({ created: "2026-12-08" }), post({ created: "2026-12-06" }), post({ created: "", published: "2026-12-11" }), post({ created: "2025-12-31" })];
    expect(countYear(posts, NOW)).toBe(3);
    const settings = { version: 1 as const, paused: false, channels: [chan(), chan({ id: "b" })] };
    expect(factLine({ jobs: [job({}), job({ status: "failed" })], settings }, posts, NOW)).toEqual({ text: "만드는 중 1 · 채널 2개 · 이번 주 글 2편", busy: true });
    expect(factLine({ jobs: [], settings: { ...settings, paused: true } }, null, NOW)).toEqual({ text: "채널 2개(멈춤)", busy: false });
    expect(factLine(null, null, NOW)).toBeNull();
  });
  it("읽기 지면 글: 머리말·맨 위 제목·「> 원본」 줄을 뺀다, 날짜 글", () => {
    expect(postBody("\n# 제목\n\n> 원본: [a](https://x) (채널, 2026-12-01)\n\n본문\n")).toBe("본문\n");
    expect(postBody("---\ntitle: t\n---\n\n# 제목\n본문")).toBe("본문");
    expect(dayText("2026-12-01")).toBe("12월 1일");
  });
  it("사실 한 줄은 /api/videos·/api/videos/posts 를 읽는다", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        calls.push(u);
        const body = u === "/api/videos" ? { videos: [], jobs: [], settings: { version: 1, paused: false, channels: [chan()] }, channels: [] } : { posts: [post({ created: "2026-12-09" })] };
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    expect(await youtube.fact!(NOW)).toEqual({ text: "채널 1개 · 이번 주 글 1편", busy: false });
    expect(calls.sort()).toEqual(["/api/videos", "/api/videos/posts"]);
  });
  it("링크로 만들기: 주소 칸 · 쓰는 법 자동/자막/영상 · 주 단추 「글로 만들기」(빈 칸이면 꺼짐)", () => {
    const h = renderToStaticMarkup(<LinkMaker onMade={() => {}} />);
    expect(text(h)).toContain("링크로 만들기");
    expect(h).toContain('placeholder="영상 링크 붙이기 — 유튜브·인스타·틱톡·X…"');
    expect(text(h)).toContain("자동 · 자막 · 영상");
    expect(h).toMatch(/class="d-button"[^>]*disabled=""/);
  });
  it("쓴 글: 새 것 먼저, 누르면 그 글 읽기 주소", () => {
    const h = renderToStaticMarkup(<Posts posts={[post({ file: "old.md", title: "옛 글", created: "2026-11-01" }), post({ file: "new.md", title: "새 글", created: "2026-12-10" })]} failed={false} now={NOW} onRetry={() => {}} />);
    expect(text(h)).toContain("모두 2편 · 이번 주 1편");
    expect(h.indexOf("새 글")).toBeLessThan(h.indexOf("옛 글"));
    expect(h).toContain(`href="${videoPostHash("만드는사람", "new.md")}"`);
    expect(text(h)).toContain("만드는사람 · 12월 10일");
    expect(text(renderToStaticMarkup(<Posts posts={[]} failed={false} now={NOW} onRetry={() => {}} />))).toContain("아직 쓴 글이 없어요.");
  });
  it("채널 고치기: 받기 · 쓰는 법 · 얼마마다 · 요일, 저장은 바뀐 것이 있을 때만", () => {
    const h = renderToStaticMarkup(<ChannelEdit c={chan()} st={undefined} onSave={() => {}} onRemove={() => {}} onCancel={() => {}} />);
    for (const w of ["받기", "쓰는 법", "얼마마다", "요일", "1시간", "정한 시각", "저장", "빼기"]) expect(text(h)).toContain(w);
    expect(h).toMatch(/<button type="button" class="d-word d-word--seal" disabled=""><span class="d-word__text">저장/);
  });
});

describe("유튜브 → 글 썸네일(2026-12-11)", () => {
  it("영상 ID → core 주소(/api/videos/thumb), ID 꼴이 아니면 null", async () => {
    const { thumbSrc } = await import("./youtube/model.ts");
    expect(thumbSrc("abcDEF12345")).toBe("/api/videos/thumb/abcDEF12345");
    expect(thumbSrc(null)).toBeNull();
    expect(thumbSrc("../etc/pass")).toBeNull();
  });
  it("쓴 글 줄: ID 가 있으면 늦게 받는 그림, 옛 글(ID 없음)은 같은 크기 빈 상자 — 깨진 그림 없음", () => {
    const h = renderToStaticMarkup(<Posts posts={[post({ file: "a.md", videoId: "abcDEF12345" }), post({ file: "b.md", title: "옛 글" })]} failed={false} now={NOW} onRetry={() => {}} />);
    expect(h).toContain('src="/api/videos/thumb/abcDEF12345"');
    expect(h).toContain('loading="lazy"');
    expect(h.match(/class="yt-thumb /g)).toHaveLength(2);
    expect(h).toContain("yt-thumb--none");
    expect(h.match(/<img/g)).toHaveLength(1);
  });
});

describe("영어판(O-51 ②-2b) — 한국어는 그대로, en 이면 영어", () => {
  beforeAll(() => addBundle("en", en));
  afterEach(() => setLanguage("ko"));
  it("한국어 글은 옮기기 전과 바이트 같음", () => {
    expect(scheduleText(chan({ every: 120, days: [0, 2] }))).toBe("월·수 2시간마다");
    expect(scheduleText(chan({ every: null, times: ["06:00", "18:00"], days: [0, 1, 2, 3, 4] }))).toBe("평일 06:00, 18:00");
    expect(seenText(new Date(NOW - 3 * 3600_000).toISOString(), NOW)).toBe("3시간 전");
    expect(youtube.name).toBe("영상 → 글");
    const h = text(renderToStaticMarkup(<ToolsHome tools={[]} facts={{}} />));
    expect(h).toContain("OTTO 안에서 만든 작은 앱이에요.");
    expect(h).toContain("아직 도구가 없어요.");
  });
  it("en: 같은 함수·화면이 영어", () => {
    setLanguage("en");
    expect(scheduleText(chan({ every: 120, days: [0, 2] }))).toBe("Mon·Wed, every 2h");
    expect(seenText(new Date(NOW - 3600_000).toISOString(), NOW)).toBe("1 hour ago");
    expect(factLine({ jobs: [], settings: { paused: false, channels: [chan()] } as never }, [], NOW)).toEqual({ text: "1 channel · 0 posts this week", busy: false });
    expect(dayText("2026-12-10")).toBe("12/10");
    expect(youtube.name).toBe("Video → Post");
    const h = text(renderToStaticMarkup(<LinkMaker onMade={() => {}} />));
    expect(h).toContain("Make from a link");
    expect(h).toContain("Write post");
    expect(h).not.toMatch(/[가-힣]/);
  });
});

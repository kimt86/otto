import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fromAkadiv, latestSlot, nextSlot } from "./channels.ts";
import { PostLibrary, splitFront } from "./library.ts";
import { VideoBlog } from "./service.ts";
import { parseWatch, VideoError } from "./watch.ts";
import { parseAuto, parsePost, safeFilename, savePost, summaryOf, userPrompt, type Material } from "./writer.ts";
import { chooseSubtitle, chooseSubtitleAny, handleOf, json3ToText, channelUrl, isLinkKey, linkKeyOf, normalizeVideoUrl, parseVideoLink, videoIdOf, vttToText, type Run } from "./youtube.ts";

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "otto-videos-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const POST = `# 좋은 제목

## 요약
첫 문장이다.
둘째 문장이다.

## 본문
### 하나
내용 ![장면](frame_0002.jpg) 그리고 ![없는 것](frame_9999.jpg)

## 핵심 정리
- 하나
`;

describe("channels", () => {
  it("아카디브 채널 줄을 가져온다(every·days 그대로, 모르는 모드는 subtitle)", () => {
    const c = fromAkadiv({ id: "youtube:claude", source: "youtube", name: "Claude", handle: "claude", enabled: true, mode: "auto", since: "2026-10-01", every: 60, times: ["06:00", "18:00"], days: [0, 1, 2, 3, 4, 5, 6], max_per_run: null });
    expect(c).toEqual({ id: "youtube:claude", name: "Claude", handle: "claude", enabled: true, mode: "auto", every: 60, times: ["06:00", "18:00"], days: [0, 1, 2, 3, 4, 5, 6] });
    expect(fromAkadiv({ name: "x", handle: "x", mode: "weird", times: [] })?.mode).toBe("subtitle");
    expect(fromAkadiv({ source: "news", name: "x", handle: "x" })).toBeNull();
  });

  it("일정: every 가 있으면 0시부터 그 간격, 없으면 times, days 밖 요일은 건너뜀", () => {
    const now = new Date(2026, 10, 10, 10, 30); // 11-10 화(1)
    expect(latestSlot({ every: 60, times: [], days: [0, 1, 2, 3, 4, 5, 6] }, now)).toEqual(new Date(2026, 10, 10, 10, 0));
    expect(latestSlot({ every: null, times: ["06:00", "18:00"], days: [1] }, now)).toEqual(new Date(2026, 10, 10, 6, 0));
    expect(nextSlot({ every: null, times: ["06:00", "18:00"], days: [1] }, now)).toEqual(new Date(2026, 10, 10, 18, 0));
    // 월요일만 → 어제(월) 18:00
    expect(latestSlot({ every: null, times: ["06:00", "18:00"], days: [0] }, now)).toEqual(new Date(2026, 10, 9, 18, 0));
  });
});

describe("youtube", () => {
  it("자막 고르기: 한국어 수동 → ko-orig → 원어 자막", () => {
    expect(chooseSubtitle({ subtitles: { "ko-KR": [] , live_chat: [] }, automatic_captions: { "ko-orig": [] } })).toEqual(["manual", "ko-KR"]);
    expect(chooseSubtitle({ subtitles: {}, automatic_captions: { "ko-orig": [], ko: [] }, language: "ko" })).toEqual(["auto", "ko-orig"]);
    expect(chooseSubtitle({ subtitles: { en: [] }, automatic_captions: { ko: [], "en-orig": [] }, language: "en" })).toEqual(["manual", "en"]);
    expect(chooseSubtitle({ subtitles: {}, automatic_captions: { ko: [], "en-orig": [] }, language: "en-US" })).toEqual(["auto", "en-orig"]);
    expect(chooseSubtitle({ subtitles: {}, automatic_captions: {} })).toBeNull();
  });

  it("json3 → 줄, 바로 앞과 같은 줄은 뺀다", () => {
    const raw = JSON.stringify({ events: [{ segs: [{ utf8: "안녕" }, { utf8: "하세요" }] }, { segs: [{ utf8: "안녕하세요" }] }, { segs: [{ utf8: "\n" }] }, { segs: [{ utf8: "다음\n줄" }] }] });
    expect(json3ToText(raw)).toBe("안녕하세요\n다음 줄");
  });

  it("핸들 읽기·채널 주소", () => {
    expect(handleOf("@노마드코더")).toBe("노마드코더");
    expect(handleOf("https://www.youtube.com/@syukaworld/videos")).toBe("syukaworld");
    expect(handleOf("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv")).toBe("UCabcdefghijklmnopqrstuv");
    expect(handleOf("a b")).toBeNull();
    expect(channelUrl("웹핵")).toBe("https://www.youtube.com/@%EC%9B%B9%ED%95%B5");
  });

  it("영상 주소 읽기(O-39 링크로 글 만들기): watch·youtu.be·shorts·live·embed·ID, 다른 곳은 null", () => {
    expect(videoIdOf("https://www.youtube.com/watch?v=abcDEF12345&t=30s")).toBe("abcDEF12345");
    expect(videoIdOf("  https://youtu.be/abcDEF12345?si=x ")).toBe("abcDEF12345");
    expect(videoIdOf("m.youtube.com/shorts/abcDEF12345")).toBe("abcDEF12345");
    expect(videoIdOf("https://www.youtube.com/live/abcDEF12345")).toBe("abcDEF12345");
    expect(videoIdOf("https://www.youtube-nocookie.com/embed/abcDEF12345")).toBe("abcDEF12345");
    expect(videoIdOf("abcDEF12345")).toBe("abcDEF12345");
    expect(videoIdOf("https://example.com/watch?v=abcDEF12345")).toBeNull();
    expect(videoIdOf("https://www.youtube.com/@channel")).toBeNull();
    expect(videoIdOf("그냥 글")).toBeNull();
  });
});

describe("영상 → 글 링크(O-61)", () => {
  it("유튜브는 ID 그대로, 다른 곳은 u- 열쇠(추적 값·# 는 빼고 같은 열쇠), 로컬 주소·글은 null", () => {
    expect(parseVideoLink("https://youtu.be/abcDEF12345?si=x")).toEqual({ kind: "youtube", id: "abcDEF12345", url: "https://www.youtube.com/watch?v=abcDEF12345" });
    expect(parseVideoLink("abcDEF12345")?.kind).toBe("youtube");
    const a = parseVideoLink("https://www.instagram.com/reel/FAKE123abc/?igsh=zzz&utm_source=ig_web")!;
    const b = parseVideoLink("이거 봐 https://www.instagram.com/reel/FAKE123abc#x 재밌어")!;
    expect(a).toEqual({ kind: "url", id: b.id, url: "https://www.instagram.com/reel/FAKE123abc" });
    expect(a.id).toMatch(/^[\w-]{11}$/);
    expect(isLinkKey(a.id)).toBe(true);
    expect(a.id).toBe(linkKeyOf("https://www.instagram.com/reel/FAKE123abc"));
    expect(parseVideoLink("https://vimeo.com/123456")?.id).not.toBe(a.id);
    expect(normalizeVideoUrl("https://www.tiktok.com/@someone/video/123?is_from_webapp=1")).toBe("https://www.tiktok.com/@someone/video/123?is_from_webapp=1");
    expect(normalizeVideoUrl("http://localhost:8790/x")).toBeNull();
    expect(normalizeVideoUrl("http://192.168.0.2/v.mp4")).toBeNull();
    expect(normalizeVideoUrl("ftp://example.com/v")).toBeNull();
    expect(parseVideoLink("그냥 글")).toBeNull();
    expect(isLinkKey("abcDEF12345")).toBe(false);
  });

  it("vtt·srt → 줄(머리·번호·시각·태그 빼고 겹친 줄 하나로)", () => {
    const vtt = "WEBVTT\nKind: captions\n\nNOTE 메모\n\n00:00:00.000 --> 00:00:02.000 align:start\n<c>안녕</c>하세요 &amp; 반가워요\n\n00:00:02.000 --> 00:00:04.000\n안녕하세요 & 반가워요\n\n00:00:04.000 --> 00:00:06.000\n다음 말\n";
    expect(vttToText(vtt)).toBe("안녕하세요 & 반가워요\n다음 말");
    const srt = "1\r\n00:00:00,000 --> 00:00:01,000\r\n<i>첫 줄</i>\r\n\r\n2\r\n00:00:01,000 --> 00:00:02,000\r\n둘째 줄\r\n";
    expect(vttToText(srt)).toBe("첫 줄\n둘째 줄");
  });

  it("유튜브 밖 자막 고르기: -orig 없는 자동 자막도 받는다(한국어 → 원어 → 첫 것)", () => {
    expect(chooseSubtitleAny({ subtitles: {}, automatic_captions: { en: [], ko: [] }, language: "en" })).toEqual(["auto", "ko"]);
    expect(chooseSubtitleAny({ subtitles: {}, automatic_captions: { "en-US": [] }, language: "en" })).toEqual(["auto", "en-US"]);
    expect(chooseSubtitleAny({ subtitles: {}, automatic_captions: {} })).toBeNull();
    expect(chooseSubtitleAny({ subtitles: { fr: [] } })).toEqual(["manual", "fr"]);
  });
});

describe("writer", () => {
  it("답 읽기: 제목·필수 칸, 펜스 벗기기", () => {
    const [t, body] = parsePost("```markdown\n" + POST + "```");
    expect(t).toBe("좋은 제목");
    expect(body.startsWith("## 요약")).toBe(true);
    expect(() => parsePost("# 제목\n\n## 요약\n가")).toThrow(/필수 칸/);
    expect(() => parsePost("제목 없음")).toThrow(/제목/);
    expect(summaryOf(body)).toBe("첫 문장이다. 둘째 문장이다.");
  });

  it("auto 답 읽기", () => {
    expect(parseAuto('설명 {"mode": "video", "reason": "코드가 많음"}')).toEqual(["video", "코드가 많음"]);
    expect(parseAuto('{"mode":"x"}')).toBeNull();
  });

  it("파일 이름: 금지 글자 빼고 80자", () => {
    expect(safeFilename('a/b:c*"?')).toBe("a b c");
    expect(safeFilename("가".repeat(100))).toHaveLength(80);
    expect(safeFilename("...")).toBe("untitled");
  });

  it("저장: 아카디브와 같은 자리·머리말, 본문이 가리킨 프레임만 assets 로", () => {
    const frames = path.join(tmp, "frames");
    fs.mkdirSync(frames);
    fs.writeFileSync(path.join(frames, "frame_0002.jpg"), "jpg");
    const m: Material = {
      videoId: "abcDEF12345",
      group: "노마드 코더",
      title: "원래 제목: 테스트",
      url: "https://www.youtube.com/watch?v=abcDEF12345",
      published: "2026-11-09",
      content: "자막",
      contentKind: "유튜브 영상 자막",
      context: "설명",
      frames: [["frame_0002.jpg", "00:05"]],
      framesDir: frames,
      meta: { channel: "노마드 코더", duration: 600, analysis: "video", frames: 1 },
    };
    expect(userPrompt(m)).toContain("<frames>\n- frame_0002.jpg (t=00:05)\n</frames>");
    const [title, body] = parsePost(POST);
    const file = savePost(m, title, body, tmp, new Date(2026, 10, 10, 9, 0, 0));
    expect(path.relative(tmp, file)).toBe(path.join("노마드 코더", "2026-11-09_원래 제목 테스트.md"));
    const text = fs.readFileSync(file, "utf8");
    const { front, body: rest } = splitFront(text);
    expect(front).toMatchObject({ title: "좋은 제목", source: "youtube", id: "abcDEF12345", group: "노마드 코더", published: "2026-11-09", summary: "첫 문장이다. 둘째 문장이다.", analysis: "video" });
    expect(rest).toContain("> 원본: [원래 제목: 테스트](https://www.youtube.com/watch?v=abcDEF12345) (노마드 코더, 2026-11-09)");
    expect(rest).toContain("![장면](assets/abcDEF12345/frame_0002.jpg)");
    expect(rest).not.toContain("frame_9999");
    expect(fs.existsSync(path.join(tmp, "노마드 코더", "assets", "abcDEF12345", "frame_0002.jpg"))).toBe(true);
  });
});

describe("watch 출력 읽기", () => {
  it("프레임·자막·작업 폴더", () => {
    const work = path.join(tmp, "work");
    const out = [
      "## Frames",
      `- \`${work}/watch-x/frames/frame_0001.jpg\` (t=00:00, reason=first)`,
      `- \`${work}/watch-x/frames/frame_0002.jpg\` (t=00:12, reason=scene)`,
      `- \`${work}/watch-x/frames/frame_0003.jpg\` (t=01:02, reason=scene)`,
      "",
      "## Transcript",
      "",
      "_Source: captions._",
      "",
      "```",
      "[00:00] 안녕",
      "```",
      "---",
      `_Work dir: \`${work}/watch-x\` — delete when done._`,
    ].join("\n");
    const r = parseWatch(out, "", work);
    expect(r.frames).toEqual([["frame_0001.jpg", "00:00"], ["frame_0002.jpg", "00:12"], ["frame_0003.jpg", "01:02"]]);
    expect(r.framesDir).toBe(`${work}/watch-x/frames`);
    expect(r.transcript).toBe("[00:00] 안녕");
    expect(r.workdir).toBe(`${work}/watch-x`);
    expect(parseWatch(out.replaceAll(`${work}/watch-x\` —`, "/elsewhere` —"), "", work).workdir).toBeNull();
    expect(() => parseWatch("_No frames extracted._", "", work)).toThrow(VideoError);
  });
});

describe("library", () => {
  it("채널 폴더의 글을 읽고 점 폴더·밖으로 나가는 이름은 막는다", () => {
    fs.mkdirSync(path.join(tmp, "슈카월드"));
    fs.mkdirSync(path.join(tmp, ".trash", "x"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "슈카월드", "2026-10-01_가.md"), "---\ntitle: 글 가\nid: AAAAAAAAAAA\npublished: '2026-10-01'\ncreated: '2026-10-02T06:00:00+09:00'\nsummary: 요약\n---\n\n# 글 가\n본문");
    fs.writeFileSync(path.join(tmp, "슈카월드", "2026-10-03_나.md"), "---\ntitle: 글 나\npublished: 2026-10-03\n---\n# 글 나");
    fs.writeFileSync(path.join(tmp, ".trash", "x", "2026-10-05_다.md"), "---\ntitle: 지운 글\n---\n");
    const lib = new PostLibrary(tmp);
    expect(lib.list().map((p) => p.title)).toEqual(["글 나", "글 가"]);
    expect(lib.byVideo().get("AAAAAAAAAAA")?.file).toBe("2026-10-01_가.md");
    expect(lib.read("슈카월드", "2026-10-01_가.md")?.body.trim()).toBe("# 글 가\n본문");
    expect(lib.read("..", "x.md")).toBeNull();
    expect(lib.read(".trash", "x")).toBeNull();
    expect(lib.asset("슈카월드", "..", "a.jpg")).toBeNull();
  });
});

// ── 서비스(가짜 yt-dlp·모델) ─────────────────────────

function fakeRun(over: Partial<Record<string, string | Error>> = {}): Run & { calls: string[][] } {
  const calls: string[][] = [];
  const run = (async (args: string[]) => {
    calls.push(args);
    if (args.includes("--flat-playlist")) {
      const v = over.list;
      if (v instanceof Error) throw v;
      return v ?? JSON.stringify({ entries: [{ id: "vid00000001", title: "첫 영상", duration: 600 }, { id: "vid00000002", title: "라이브", live_status: "is_upcoming" }, { id: "vid00000003", title: "둘째", duration: 4000 }] });
    }
    if (args.includes("--load-info-json")) {
      const o = args[args.indexOf("-o") + 1]!;
      const dir = path.dirname(o);
      if (args.includes("-f")) {
        // 소리 받기(O-61)
        if (over.audio instanceof Error) throw over.audio;
        fs.writeFileSync(path.join(dir, "audio.m4a"), "m4a");
        return "";
      }
      const lang = args[args.indexOf("--sub-langs") + 1];
      if (args[args.indexOf("--sub-format") + 1] !== "json3") {
        if (typeof over.vtt === "string") fs.writeFileSync(path.join(dir, `sub.${lang}.vtt`), over.vtt);
        return "";
      }
      fs.writeFileSync(path.join(dir, `sub.${lang}.json3`), JSON.stringify({ events: Array.from({ length: 40 }, (_, i) => ({ segs: [{ utf8: `자막 줄 ${i} 입니다` }] })) }));
      return "";
    }
    if (args.includes("--skip-download")) {
      const v = over.info;
      if (v instanceof Error) throw v;
      return v ?? JSON.stringify({ id: "vid00000001", title: "첫 영상(정보)", description: "설명", duration: 600, upload_date: "20261109", language: "ko", automatic_captions: { "ko-orig": [] } });
    }
    throw new Error(`모르는 호출 ${args.join(" ")}`);
  }) as unknown as Run & { calls: string[][] };
  run.calls = calls;
  return run;
}

type Deps = ConstructorParameters<typeof VideoBlog>[0];
function setup(o: { run?: Run; answer?: string; decide?: string; watch?: Deps["watch"]; transcribe?: Deps["transcribe"] } = {}) {
  const data = path.join(tmp, "data");
  const posts = path.join(tmp, "posts");
  const akadiv = path.join(tmp, "akadiv");
  fs.mkdirSync(path.join(akadiv, "state"), { recursive: true });
  fs.writeFileSync(
    path.join(akadiv, "settings.json"),
    JSON.stringify({ paused: false, channels: [{ id: "youtube:nomadcoders", source: "youtube", name: "노마드 코더", handle: "nomadcoders", enabled: true, mode: "subtitle", every: 60, times: ["06:00"], days: [0, 1, 2, 3, 4, 5, 6] }] }),
  );
  fs.writeFileSync(path.join(akadiv, "state", "youtube_latest.json"), JSON.stringify({ "youtube:nomadcoders": { name: "노마드 코더", at: "2026-11-10T10:00+09:00", videos: [{ id: "vid00000001", title: "첫 영상", duration: 600, rank: 0, seen: "2026-11-09T20:00+09:00" }] } }));
  const audits: [string, string, string][] = [];
  const notes: unknown[] = [];
  const asks: { model: string; system: string; prompt: string; frames?: string }[] = [];
  const events: [string, unknown][] = [];
  const vb = new VideoBlog({
    dataDir: data,
    postsDir: posts,
    akadivDir: akadiv,
    run: o.run ?? fakeRun(),
    model: {
      ask: async (model, system, prompt) => {
        asks.push({ model, system, prompt });
        return system.includes("분석 방식을 고른다") ? (o.decide ?? '{"mode":"subtitle","reason":"말 위주"}') : (o.answer ?? POST);
      },
      askWithFrames: async (model, system, prompt, frames) => {
        asks.push({ model, system, prompt, frames });
        return o.answer ?? POST;
      },
    },
    models: { write: "opus", decide: "haiku" },
    audit: (a, act, t) => audits.push([a, act, t]),
    notify: (d) => notes.push(d),
    ...(o.watch ? { watch: o.watch } : {}),
    ...(o.transcribe ? { transcribe: o.transcribe } : {}),
    publish: (type, d) => events.push([type, d]),
    now: () => new Date(2026, 10, 10, 10, 30),
  });
  return { vb, audits, notes, asks, posts, data, events };
}

const until = async (f: () => boolean) => {
  for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(f()).toBe(true);
};

describe("VideoBlog", () => {
  it("처음 켤 때 아카디브 채널·최근 목록을 가져오고 두 번째엔 다시 안 가져온다", () => {
    const { vb } = setup();
    expect(vb.init()).toEqual({ importedChannels: 1, importedLatest: true });
    expect(vb.videos().map((v) => [v.id, v.channel, v.seen])).toEqual([["vid00000001", "노마드 코더", "2026-11-09T20:00+09:00"]]);
    expect(vb.init()).toEqual({ importedChannels: null, importedLatest: false });
  });

  it("목록 받기: 라이브 예정은 빼고, 처음 본 때는 이어 받는다", async () => {
    const { vb, notes } = setup();
    vb.init();
    await vb.refreshNow();
    const rows = vb.videos();
    expect(rows.map((r) => r.id)).toEqual(["vid00000003", "vid00000001"]); // 새로 본 것이 위
    expect(rows.find((r) => r.id === "vid00000001")?.seen).toBe("2026-11-09T20:00+09:00");
    expect(rows.find((r) => r.id === "vid00000003")?.seen).toBe("2026-11-10T10:30+09:00");
    expect(notes).toContainEqual({ kind: "latest", channelId: "youtube:nomadcoders", fresh: 1 });
  });

  it("tick: 처음 보는 채널은 다음 시각부터, 시각이 지나면 한 번 받는다", async () => {
    const run = fakeRun();
    const { vb } = setup({ run });
    vb.init();
    await vb.tick();
    expect(run.calls.length).toBe(0);
    expect(vb.runs()["youtube:nomadcoders"]?.lastSlot).toBe("2026-11-10T10:00+09:00");
    fs.writeFileSync(path.join(tmp, "data", "videos", "runs.json"), JSON.stringify({ "youtube:nomadcoders": { lastSlot: "2026-11-10T09:00+09:00" } }));
    await vb.tick();
    expect(run.calls.length).toBe(1);
    await vb.tick();
    expect(run.calls.length).toBe(1);
  });

  it("목록 받기 실패는 15분 뒤 다시(3번째면 그 회차 넘김)", async () => {
    const run = fakeRun({ list: new Error("network") });
    const { vb } = setup({ run });
    vb.init();
    fs.writeFileSync(path.join(tmp, "data", "videos", "runs.json"), JSON.stringify({ "youtube:nomadcoders": { lastSlot: "2026-11-10T09:00+09:00" } }));
    await vb.tick();
    const r = vb.runs()["youtube:nomadcoders"]!;
    expect(r.error).toMatch(/목록 받기 실패/);
    expect(r.retryAt).toBeTruthy();
    expect(r.lastSlot).toBe("2026-11-10T09:00+09:00");
  });

  it("글로 만들기(자막): 차례 → 글 저장, 감사 로그, 같은 영상 두 번은 막음", async () => {
    const { vb, audits, asks, posts } = setup();
    vb.init();
    const r = vb.request("vid00000001");
    expect(r.ok).toBe(true);
    await until(() => vb.jobList()[0]?.status === "done");
    const job = vb.jobList()[0]!;
    expect(job.post).toEqual({ folder: "노마드 코더", file: "2026-11-09_첫 영상(정보).md" });
    expect(asks[0]).toMatchObject({ model: "opus" });
    expect(asks[0]!.prompt).toContain("재료 종류: 유튜브 영상 자막 (자동 생성, 오인식이 있을 수 있음)");
    expect(fs.readFileSync(path.join(posts, "노마드 코더", job.post!.file), "utf8")).toContain("subtitle: auto:ko-orig");
    expect(vb.videos()[0]?.post?.title).toBe("좋은 제목");
    expect(vb.request("vid00000001")).toEqual({ ok: false, error: "has_post" });
    expect(vb.request("nope0000000")).toEqual({ ok: false, error: "not_found" });
    expect(audits.map((a) => a[1])).toEqual(["videos.write", "videos.write.done"]);
  });

  it("모델 답이 형식에 안 맞으면 실패로 남고 다시 누를 수 있다", async () => {
    const { vb, audits } = setup({ answer: "그냥 글" });
    vb.init();
    vb.request("vid00000001");
    await until(() => vb.jobList()[0]?.status === "failed");
    expect(vb.jobList()[0]!.error).toMatch(/제목/);
    expect(audits.map((a) => a[1])).toContain("videos.write.failed");
    expect(vb.request("vid00000001").ok).toBe(true);
  });

  it("auto → video 를 골랐는데 영상 분석이 실패하면 받아 둔 자막으로 쓴다", async () => {
    const { vb, asks, posts } = setup({
      decide: '{"mode":"video","reason":"코드 화면"}',
      watch: async () => {
        throw new VideoError("프레임 1개");
      },
    });
    vb.init();
    const s = vb.settings();
    vb.saveSettings({ ...s, channels: s.channels.map((c) => ({ ...c, mode: "auto" as const })) });
    vb.request("vid00000001");
    await until(() => vb.jobList()[0]?.status === "done");
    expect(asks.map((a) => a.model)).toEqual(["haiku", "opus"]);
    const text = fs.readFileSync(path.join(posts, "노마드 코더", vb.jobList()[0]!.post!.file), "utf8");
    expect(text).toContain("mode_choice: auto");
    expect(text).toContain("analysis_note: 영상 분석에 실패해 자막만으로 작성");
    expect(vb.jobList()[0]!.note).toMatch(/영상 분석에 실패/);
  });

  it("video 모드: 프레임 폴더로 글을 쓰고 작업 폴더를 지운다", async () => {
    const work = path.join(tmp, "w");
    const frames = path.join(work, "frames");
    fs.mkdirSync(frames, { recursive: true });
    fs.writeFileSync(path.join(frames, "frame_0002.jpg"), "jpg");
    const { vb, asks, posts } = setup({
      watch: async () => ({ frames: [["frame_0001.jpg", "00:00"], ["frame_0002.jpg", "00:10"], ["frame_0003.jpg", "00:20"]], framesDir: frames, transcript: "[00:00] 말", workdir: work }),
    });
    vb.init();
    const s = vb.settings();
    vb.saveSettings({ ...s, channels: s.channels.map((c) => ({ ...c, mode: "video" as const })) });
    vb.request("vid00000001");
    await until(() => vb.jobList()[0]?.status === "done");
    expect(asks[0]!.frames).toBe(frames);
    expect(asks[0]!.system).toContain("대표 장면을 본문에 최대 4장");
    expect(fs.existsSync(work)).toBe(false);
    expect(fs.existsSync(path.join(posts, "노마드 코더", "assets", "vid00000001", "frame_0002.jpg"))).toBe(true);
  });

  it("링크로 글 만들기: 목록 밖 영상은 채널 이름을 영상 정보에서 읽어 그 폴더에, 고른 모드로, 같은 영상 두 번은 막음", async () => {
    const run = fakeRun({ info: JSON.stringify({ id: "zzzzzzzzzz1", title: "링크 영상", channel: "다른 채널", description: "", duration: 300, upload_date: "20261201", language: "ko", automatic_captions: { "ko-orig": [] } }) });
    const { vb, audits, posts } = setup({ run });
    vb.init();
    const r = vb.requestLink("zzzzzzzzzz1", "subtitle");
    expect(r).toMatchObject({ ok: true, job: { channelId: "", mode: "subtitle" } });
    expect(vb.requestLink("zzzzzzzzzz1")).toMatchObject({ ok: false, error: "busy" });
    await until(() => vb.jobList()[0]?.status === "done");
    const job = vb.jobList()[0]!;
    expect(job).toMatchObject({ channel: "다른 채널", title: "링크 영상", post: { folder: "다른 채널", file: "2026-12-01_링크 영상.md" } });
    expect(fs.existsSync(path.join(posts, "다른 채널", job.post!.file))).toBe(true);
    expect(vb.requestLink("zzzzzzzzzz1")).toEqual({ ok: false, error: "has_post" });
    // 받아 둔 목록에 있는 영상은 그 채널로
    const own = vb.requestLink("vid00000001", "subtitle");
    expect(own).toMatchObject({ ok: true, job: { channelId: "youtube:nomadcoders", channel: "노마드 코더" } });
    expect(audits[0]).toEqual(["me", "videos.write", "zzzzzzzzzz1"]);
  });

  it("다시 켜면 하던 일은 실패로(다시 누르게)", () => {
    const { vb, data } = setup();
    fs.mkdirSync(path.join(data, "videos"), { recursive: true });
    fs.writeFileSync(path.join(data, "videos", "jobs.json"), JSON.stringify([{ videoId: "vid00000001", title: "t", channelId: "youtube:nomadcoders", channel: "노마드 코더", mode: "subtitle", status: "running", step: "글 쓰는 중", error: null, requestedAt: "", startedAt: "", finishedAt: null, post: null, note: null }]));
    vb.init();
    expect(vb.jobList()[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/다시 켜져/) });
  });
});

describe("영상 → 글: 아무 영상 링크(O-61)", () => {
  const REEL = "https://www.instagram.com/reel/FAKE123abc/?igsh=zzz";
  const reelInfo = (o: Record<string, unknown> = {}) =>
    JSON.stringify({ id: "FAKE123abc", title: "Video by fake.user", description: "가짜 릴스 설명 첫 줄\n둘째 줄", uploader: "fake.user", extractor_key: "Instagram", thumbnail: "https://cdn.example.test/thumb.jpg", duration: 45, upload_date: "20261210", ...o });
  const SPEECH = "[화자 1] 오늘은 가짜 영상으로 받아쓰기 시험을 합니다. 이 말은 글 재료가 됩니다.\n[화자 2] 네 그렇습니다.";

  it("자막 없는 릴스: 소리 받기 → 받아쓰기 → source video·site 로 저장, 임시 폴더 지움, 끝나면 videos.post_ready", async () => {
    const run = fakeRun({ info: reelInfo() });
    const files: string[] = [];
    const { vb, asks, posts, events, data } = setup({
      run,
      transcribe: async (file) => {
        files.push(file);
        expect(fs.existsSync(file)).toBe(true);
        return SPEECH;
      },
    });
    vb.init();
    const r = vb.requestUrl(REEL, "auto", "phone");
    expect(r).toMatchObject({ ok: true, job: { channelId: "", link: true, url: "https://www.instagram.com/reel/FAKE123abc", title: "instagram.com 영상" } });
    const key = r.ok ? r.job.videoId : "";
    expect(isLinkKey(key)).toBe(true);
    expect(vb.requestUrl(REEL)).toMatchObject({ ok: false, error: "busy" });
    await until(() => vb.jobList()[0]?.status === "done");
    const job = vb.jobList()[0]!;
    expect(job).toMatchObject({ channel: "fake.user", title: "가짜 릴스 설명 첫 줄", thumb: "https://cdn.example.test/thumb.jpg", post: { folder: "fake.user", file: "2026-12-10_가짜 릴스 설명 첫 줄.md" } });
    // auto 판단(받아쓴 글을 보고 자막을 고름) → 받아쓰기 재료로 글
    expect(asks.map((a) => a.model)).toEqual(["haiku", "opus"]);
    expect(asks[1]!.prompt).toContain("재료 종류: 영상 음성 자동 받아쓰기");
    expect(asks[1]!.prompt).toContain("[화자 2] 네 그렇습니다.");
    expect(run.calls.some((c) => c.includes("-J") && c.includes("https://www.instagram.com/reel/FAKE123abc"))).toBe(true);
    // 임시 소리 파일은 지워졌다
    expect(files).toHaveLength(1);
    expect(fs.existsSync(path.dirname(files[0]!))).toBe(false);
    expect(fs.readdirSync(path.join(data, "videos", "work"))).toEqual([]);
    const { front } = splitFront(fs.readFileSync(path.join(posts, "fake.user", job.post!.file), "utf8"));
    expect(front).toMatchObject({ source: "video", id: key, site: "Instagram", url: "https://www.instagram.com/reel/FAKE123abc", analysis: "transcript", transcript: "soniox", thumbnail: "https://cdn.example.test/thumb.jpg" });
    expect(vb.posts()[0]).toMatchObject({ source: "video", site: "Instagram", videoId: key });
    expect(events).toEqual([["videos.post_ready", { videoId: key, title: "가짜 릴스 설명 첫 줄", folder: "fake.user", file: job.post!.file, finishedAt: job.finishedAt }]]);
    expect(vb.thumbUrl(key)).toBe("https://cdn.example.test/thumb.jpg");
    expect(vb.thumbUrl("abcDEF12345")).toBe("https://i.ytimg.com/vi/abcDEF12345/mqdefault.jpg");
    // 같은 영상(추적 값만 다름)·열쇠만 다시 → has_post
    expect(vb.requestUrl("https://www.instagram.com/reel/FAKE123abc")).toEqual({ ok: false, error: "has_post" });
    expect(vb.requestUrl(key)).toEqual({ ok: false, error: "has_post" });
    expect(vb.requestUrl("주소 아님")).toEqual({ ok: false, error: "bad_url" });
  });

  it("유튜브 밖 영상도 장면을 본다: 원래 주소로 watch, 말 글이 비면 받아쓰기(한 번만)로 채우고, 말이 없으면 화면만으로", async () => {
    const frames = path.join(tmp, "frames");
    fs.mkdirSync(frames);
    const watchedUrls: string[] = [];
    const watch = async (url: string) => {
      watchedUrls.push(url);
      return { frames: [["frame_0001.jpg", "00:00"], ["frame_0002.jpg", "00:10"], ["frame_0003.jpg", "00:20"]] as [string, string][], framesDir: frames, transcript: "", workdir: null };
    };
    let called = 0;
    const { vb, asks, posts } = setup({ run: fakeRun({ info: reelInfo() }), decide: '{"mode":"video","reason":"화면 위주"}', watch, transcribe: async () => (called++, called === 1 ? SPEECH : "") });
    vb.init();
    vb.requestUrl(REEL, "auto");
    await until(() => vb.jobList()[0]?.status === "done");
    expect(watchedUrls).toEqual(["https://www.instagram.com/reel/FAKE123abc"]);
    expect(called).toBe(1);
    expect(asks.at(-1)).toMatchObject({ frames });
    expect(asks.at(-1)!.prompt).toContain("[화자 2] 네 그렇습니다.");
    const { front } = splitFront(fs.readFileSync(path.join(posts, "fake.user", vb.jobList()[0]!.post!.file), "utf8"));
    expect(front).toMatchObject({ source: "video", analysis: "video", transcript: "soniox", frames: 3 });
    // 말이 거의 없는 영상(받아쓴 글이 빔) — video 로 맡기면 화면만으로
    vb.requestUrl("https://www.instagram.com/reel/FAKE999xyz", "video");
    await until(() => vb.jobList()[0]?.status === "done");
    expect(called).toBe(2);
    expect(asks.at(-1)!.prompt).toContain("화면만으로 작성");
  });

  it("vtt 자막이 있으면 받아쓰기 없이 자막으로", async () => {
    const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:05.000\n가짜 자막 첫 줄은 충분히 길게 씁니다\n\n00:00:05.000 --> 00:00:09.000\n둘째 줄도 있습니다\n";
    const run = fakeRun({ info: reelInfo({ extractor_key: "Vimeo", uploader: "가짜 채널", title: "가짜 비메오 영상", subtitles: { en: [] }, language: "en" }), vtt });
    let called = 0;
    const { vb, asks, events } = setup({ run, transcribe: async () => (called++, SPEECH) });
    vb.init();
    vb.requestUrl("https://vimeo.com/123456789", "subtitle");
    await until(() => vb.jobList()[0]?.status === "done");
    expect(called).toBe(0);
    expect(asks[0]!.prompt).toContain("재료 종류: 영상 자막\n");
    expect(asks[0]!.prompt).toContain("가짜 자막 첫 줄은 충분히 길게 씁니다\n둘째 줄도 있습니다");
    expect(run.calls.find((c) => c.includes("--sub-format"))).toContain("vtt/srt/best");
    expect(vb.jobList()[0]).toMatchObject({ channel: "가짜 채널", title: "가짜 비메오 영상" });
    expect(events.map((e) => e[0])).toEqual(["videos.post_ready"]);
  });

  it("받아쓰기 실패(키 없음 등)는 실패로 남고 videos.post_failed — 채널 목록에서 누른 일은 이벤트 없음", async () => {
    const run = fakeRun({ info: reelInfo() });
    const { vb, events } = setup({
      run,
      transcribe: async () => {
        throw new Error("Soniox 키가 없습니다");
      },
    });
    vb.init();
    vb.requestUrl(REEL);
    await until(() => vb.jobList()[0]?.status === "failed");
    expect(vb.jobList()[0]!.error).toMatch(/Soniox 키/);
    expect(events).toEqual([["videos.post_failed", expect.objectContaining({ title: "가짜 릴스 설명 첫 줄", error: expect.stringMatching(/Soniox 키/) })]]);
    expect(fs.readdirSync(path.join(tmp, "data", "videos", "work"))).toEqual([]);
  });

  it("유튜브도 자막이 없으면 받아쓰기로(전엔 「자막이 없습니다」), 받아쓰기가 없으면 예전 그대로", async () => {
    const noSubs = JSON.stringify({ id: "vid00000001", title: "첫 영상(정보)", description: "", duration: 600, upload_date: "20261109", language: "ko", automatic_captions: {} });
    const a = setup({ run: fakeRun({ info: noSubs }), transcribe: async () => SPEECH });
    a.vb.init();
    a.vb.request("vid00000001");
    await until(() => a.vb.jobList()[0]?.status === "done");
    expect(a.asks.at(-1)!.prompt).toContain("영상 음성 자동 받아쓰기");
    expect(a.events).toEqual([]); // 채널 목록에서 누른 일 — 푸시 없음
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp);
    const b = setup({ run: fakeRun({ info: noSubs }) });
    b.vb.init();
    b.vb.requestLink("vid00000001", "subtitle");
    await until(() => b.vb.jobList()[0]?.status === "failed");
    expect(b.vb.jobList()[0]!.error).toMatch(/자막이 없습니다/);
    expect(b.events.map((e) => e[0])).toEqual(["videos.post_failed"]);
  });
});

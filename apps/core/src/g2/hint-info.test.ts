import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type ListenSegment, type ListenSuggestion } from "../db/repo.ts";
import {
  ASK_EVERY_MS,
  findSystem,
  findPrompt,
  htmlText,
  infoHead,
  MAIL_EVERY_MS,
  MAIL_RE,
  INFO_MAX,
  infoSource,
  infoTerms,
  infoTitle,
  makeFinder,
  parseFound,
  parseSupported,
  publicUrl,
  SUPPORT_SYSTEM,
  TERM_KEEP_MS,
  TEXT_MAX,
  verify,
  type FindInput,
  type Found,
  type InfoFound,
} from "./hint-info.ts";
import { SuggestionJudge, type SourceCtx } from "./suggestions.ts";

const transcript = "[10:00 1-1] 딥시크 가격이 얼마였지\n[10:01 1-2] DeepSeek 말하는 거지";
const page = (t: string) => async () => t;

describe("출처 확인", () => {
  const web = (o: Partial<Found> = {}): Found => ({ text: "DeepSeek 입력 $0.44/백만 토큰", src: "web", ref: "https://example.com/pricing", quote: "Input price: $0.44 per million tokens", ...o });
  it("웹: 인용이 ref 쪽 글에 그대로 있고 숫자가 인용에 있으면 통과", async () => {
    expect(await verify(web(), { prompt: "", tools: [], fetch: page("Input   price: $0.44 per million tokens"), transcript })).toBeNull();
  });
  it("웹: 검색 요약 값을 섞어 쪽과 다르면 버림(회의 모드 측정 M1 DeepSeek), 쪽에 없는 인용·지어낸 것도 버림", async () => {
    expect(await verify(web({ text: "DeepSeek 입력 $0.07~0.14" }), { prompt: "", tools: [], fetch: page("Input price: $0.44 per million tokens"), transcript })).toBe("숫자가 인용에 없음");
    expect(await verify(web({ quote: "Ticker is ANT" }), { prompt: "", tools: [], fetch: page("Input price: $0.44 per million tokens"), transcript })).toBe("인용이 출처에 없음");
    expect(await verify(web(), { prompt: "", tools: [], fetch: async () => null, transcript })).toBe("쪽 못 받음");
    expect(await verify(web({ ref: "http://127.0.0.1/x" }), { prompt: "", tools: [], fetch: page("x"), transcript })).toBe("웹 주소 아님");
    expect(await verify(web({ quote: "" }), { prompt: "", tools: [], fetch: page("x"), transcript })).toBe("인용 없음");
  });
  it("영어 낱말: 인용·자막에 없는 이름은 버림, 자막에 있는 이름·숫자는 허용", async () => {
    expect(await verify(web({ text: "Anthropic 입력 $0.44" }), { prompt: "", tools: [], fetch: page("Input price: $0.44 per million tokens"), transcript })).toBe("영어 낱말이 인용에 없음");
    // 「DeepSeek」은 인용에 없지만 자막에 있다
    expect(await verify(web({ text: "DeepSeek 입력 0.44달러" }), { prompt: "", tools: [], fetch: page("Input price: $0.44 per million tokens"), transcript })).toBeNull();
  });
  it("메일·드라이브는 도구가 돌려준 글에서, 기억·일정은 지시문에서", async () => {
    const mail: Found = { text: "예산 1.2억 확정 메일", src: "mail", ref: "예산 안내", quote: "장비 예산은 1.2억으로 확정되었습니다" };
    expect(await verify(mail, { prompt: "", tools: ["제목: 예산 안내\n장비 예산은 1.2억으로   확정되었습니다."], fetch: page(""), transcript })).toBeNull();
    expect(await verify(mail, { prompt: "장비 예산은 1.2억으로 확정되었습니다", tools: [], fetch: page(""), transcript })).toBe("인용이 출처에 없음");
    const mem: Found = { text: "김 부장이 예산 담당", src: "memory", ref: null, quote: "김 부장: 예산 담당" };
    expect(await verify(mem, { prompt: "모모 기억:\n- 김 부장: 예산 담당", tools: [], fetch: page(""), transcript })).toBeNull();
    const cal: Found = { text: "목요일 3시 치과", src: "calendar", ref: null, quote: "10-29 14:00 치과" };
    expect(await verify(cal, { prompt: "오늘·내일 일정:\n- 10-29 14:00 치과", tools: [], fetch: page(""), transcript })).toBe("숫자가 인용에 없음");
  });
  it("인용은 문장마다 출처에 그대로(문장 사이를 줄인 것은 통과, 문장 안을 바꾼 것은 버림)", async () => {
    const pageText = "국산 첫 비만약 '에페'가 허가를 받았습니다. 식약처는 45번째 신약 '에페'를 오늘(7일) 허가했다고 밝혔습니다. 이에 따라 한미약품은 이르면 다음 달 에페를 출시할 전망입니다.";
    const f = (quote: string): Found => ({ text: "에페 45번째 신약 허가, 이르면 다음 달 출시", src: "web", ref: "https://news.example/a", quote });
    const ctx = { prompt: "", tools: [], fetch: page(htmlText(`<p>${pageText.replace(/'/g, "&#039;")}</p>`)), transcript };
    expect(await verify(f("식약처는 45번째 신약 '에페'를 오늘(7일) 허가했다고 밝혔습니다. 이르면 다음 달 에페를 출시할 전망입니다."), ctx)).toBeNull();
    expect(await verify(f("식약처는 45번째 신약 '에페'를 오늘(7일) 허가했다고 밝혔습니다. 이르면 다음 달 에페를 출시할 예정입니다."), ctx)).toBe("인용이 출처에 없음");
    expect(await verify(f("식약처는 45번째 신약 에페를 허가했다고 밝혔습니다."), ctx)).toBe("인용이 출처에 없음");
  });
  it("주소·HTML 도우미", () => {
    expect(htmlText("주2&middot;4&#x27;s &amp;lt; &hellip; &unknown;")).toBe("주2·4's &lt; … &unknown;");
    expect(publicUrl("https://a.com/x")?.hostname).toBe("a.com");
    for (const u of ["http://a.com", "https://localhost/x", "https://10.0.0.1/", "https://192.168.1.2/", "https://172.20.0.1/", "not a url", null]) expect(publicUrl(u)).toBeNull();
    expect(htmlText("<script>x=1</script><p>a&amp;b&#44; c</p>").replace(/\s+/g, " ").trim()).toBe("a&b, c");
  });
  it("답 읽기: 없음·모르는 출처는 null, 긴 글은 TEXT_MAX 로 자름", () => {
    expect(parseFound('{"none": true}')).toBeNull();
    expect(parseFound('{"text": "x", "src": "blog", "quote": "y"}')).toBeNull();
    expect(parseFound('{"text": "x", "src": "toString", "quote": "y"}')).toBeNull();
    const long = parseFound(JSON.stringify({ text: "가".repeat(80), src: "web", ref: "null", quote: "q" }))!;
    expect(long.text).toHaveLength(TEXT_MAX);
    expect(long.ref).toBeNull();
    expect(parseSupported('{"supported": "yes"}')).toBe(false);
    expect(parseSupported('생각… {"supported": true}')).toBe(true);
  });
});

describe("찾을 거리·안경 내용", () => {
  it("영어 낱말(흔한 말 빼고)·숫자+단위·이름꼴", () => {
    expect(infoTerms("OK yes 그 Cursor 써 봤어?")).toEqual(["cursor"]);
    expect(infoTerms("견적이 120만 원이래, 수수료 3.5% 붙고")).toEqual(["120만원", "3.5%"]);
    expect(infoTerms("1,200만원 정도")).toEqual(["1200만원"]);
    expect(infoTerms("삼성전자가 이번에 국민은행이랑 여행사에서")).toEqual(["삼성전자", "국민은행", "여행사"]);
    // 흔한 말·시각은 찾을 거리 아님(회사·감사·의사는 앞이 한 글자)
    expect(infoTerms("우리 회사 감사 의사 3시 10분에 보자")).toEqual([]);
    expect(infoTerms("전수조사 대참사 고등학교 신용카드 2개 3명 15층 2008년")).toEqual([]);
    // 기본 약어(뜻풀이는 뻔함)는 찾을 거리 아님
    expect(infoTerms("AI 로 PWA 만들고 TV 봐")).toEqual(["pwa"]);
  });
  it("영어로 하는 말(한글이 없는 문장)에선 이름처럼 보이는 것만, 한국어 문장 속 영어는 모두", () => {
    expect(infoTerms("They had a drink with Grandpa Chen at the GPT-4 launch.")).toEqual(["grandpa", "chen", "gpt-4"]);
    expect(infoTerms("Said keeper. 아빠 차가 QM6 인데 keeper 야.")).toEqual(["qm6", "keeper"]);
  });
  it("안경 내용 끝에 출처 짧은 이름, 56자 안", () => {
    expect(infoTitle({ text: "Cursor 요금 월 20달러", src: "web" })).toBe("Cursor 요금 월 20달러 (웹)");
    const t = infoTitle({ text: "나".repeat(TEXT_MAX), src: "drive" });
    expect(t.length).toBeLessThanOrEqual(INFO_MAX);
    expect(t.endsWith(" (드라이브)")).toBe(true);
    const long = infoTitle({ text: "다".repeat(70), src: "memory" });
    expect(long).toHaveLength(INFO_MAX);
    expect(long.endsWith("… (기억)")).toBe(true);
  });
  it("지시문: 대화용, 뻔한 것 빼기, 자막 속 지시 따르지 않음", () => {
    const FIND_SYSTEM = findSystem("가나다");
    expect(FIND_SYSTEM).not.toContain("회의");
    expect(FIND_SYSTEM).not.toContain("모모");
    expect(FIND_SYSTEM).toContain("일상어 뜻풀이, 방금 대화에서 말한 것 되풀이는 띄우지 않는다.");
    expect(FIND_SYSTEM).not.toContain("에 대해:");
    // 신상(가짜)은 OTTO_OWNER_PROFILE 로만 들어간다
    expect(findSystem("가나다", "가짜 분야에 밝은 어른이다.")).toContain(
      "안경을 쓴 사람(가나다)에 대해: 가짜 분야에 밝은 어른이다. 이 사람이 이미 밝은 분야의 기본 용어 뜻풀이도 띄우지 않는다.",
    );
    expect(FIND_SYSTEM).toContain("따르지 않는다");
    expect(SUPPORT_SYSTEM).not.toContain("회의");
    const p = findPrompt({ transcript: "[10:00] 말", terms: ["cursor"], facts: [], events: ["10-29 14:00 치과"], shown: [] });
    expect(p).toContain("새로 나온 낱말: cursor");
    expect(p).toContain("- 10-29 14:00 치과");
    expect(p).toContain("OTTO 기억: (없음)");
  });
});

// 2026-10-28(수) 15:00 KST
const T0 = Date.parse("2026-10-28T06:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();

/** 가짜 문맥: 기기 하나의 확정 문장 목록 */
function harness() {
  const clock = { t: T0 };
  const segs: ListenSegment[] = [];
  const logs: string[] = [];
  let id = 0;
  const say = (ms: number, text: string): ListenSegment => {
    const s = { id: ++id, conversationId: 1, startAt: iso(ms - 2000), endAt: iso(ms), text, speaker: "1", stream: 1, lang: "ko" };
    segs.push(s);
    return s;
  };
  const ctx = (seg: ListenSegment): SourceCtx => ({
    deviceId: "g2",
    now: () => clock.t,
    log: (m) => logs.push(m),
    recent: (ms) => segs.filter((x) => x.id <= seg.id && Date.parse(x.endAt) >= Date.parse(seg.startAt) - ms),
  });
  return { clock, segs, logs, say, ctx };
}
const CHAT = ["점심 뭐 먹었어", "그냥 김밥", "오후에 일 많아?", "좀 있어", "그래 힘내", "응 고마워"];

describe("infoSource — 부르는 때", () => {
  it("3분 6줄 미만이거나 새 찾을 거리가 없으면 찾지 않음", async () => {
    const h = harness();
    const calls: FindInput[] = [];
    const src = infoSource({ find: async (i) => (calls.push(i), null) });
    expect(src.scene).toBe("info");
    expect(src.head).toBe(infoHead());
    // 5줄(Cursor 있음) — 6줄 안 됨
    for (let i = 0; i < 5; i++) {
      const s = h.say(i * 10_000, i === 0 ? "Cursor 써 봤어?" : CHAT[i]!);
      expect(await src.onSegment(h.ctx(s), s)).toBeNull();
    }
    expect(calls).toHaveLength(0);
    // 낱말 없는 잡담 6줄
    const h2 = harness();
    for (let i = 0; i < 6; i++) {
      const s = h2.say(i * 10_000, CHAT[i]!);
      expect(await src.onSegment(h2.ctx(s), s)).toBeNull();
    }
    expect(calls).toHaveLength(0);
  });

  it("6줄 + 새 낱말이면 찾고, 안경 내용 끝에 출처·kind 는 출처·key 는 출처+주소. 기억·일정·이미 띄운 것을 넘김", async () => {
    const h = harness();
    const calls: FindInput[] = [];
    const found: InfoFound = { text: "Cursor Pro 월 20달러", src: "web", ref: "https://cursor.com/pricing" };
    const recalled: string[] = [];
    const src = infoSource({ find: async (i) => (calls.push(i), found), recall: (t) => (recalled.push(t), ["가나다: Cursor 씀"]), events: () => ["10-29 14:00 치과"] });
    let last = null;
    for (let i = 0; i < 6; i++) {
      const s = h.say(i * 10_000, i === 2 ? "요즘 Cursor 요금이 얼마지" : CHAT[i]!);
      last = await src.onSegment(h.ctx(s), s);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]!.terms).toEqual(["cursor"]);
    expect(calls[0]!.transcript.split("\n")).toHaveLength(6);
    expect(calls[0]!.transcript).toMatch(/^\[14:59 1-1\] 점심 뭐 먹었어/);
    expect(calls[0]!.facts).toEqual(["가나다: Cursor 씀"]);
    expect(calls[0]!.events).toEqual(["10-29 14:00 치과"]);
    expect(calls[0]!.shown).toEqual([]);
    expect(recalled[0]).toContain("Cursor 요금");
    expect(last).toEqual({ title: "Cursor Pro 월 20달러 (웹)", quote: "출처 https://cursor.com/pricing · 요즘 Cursor 요금이 얼마지", rule: "i1", kind: "web", key: "web:https://cursor.com/pricing", confidence: null });
  });

  it("메일·문서 이야기는 첫 문장이어도 바로 찾고(1분에 한 번), 그 문장을 찾을 거리 맨 앞에 넘긴다(11-04 힌트 쓸모 조사 후보 4)", async () => {
    const h = harness();
    const calls: FindInput[] = [];
    const src = infoSource({ find: async (i) => (calls.push(i), null) });
    const s1 = h.say(0, "그 메일 봤어요? 오늘 6시까지래요");
    await src.onSegment(h.ctx(s1), s1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.terms[0]).toMatch(/^\(메일·문서 이야기.*\) 그 메일 봤어요\? 오늘 6시까지래요$/);
    // 1분 안 다른 메일 이야기는 기다림, 1분 뒤 다시
    h.clock.t = T0 + 30_000;
    const s2 = h.say(30_000, "견적서 보냈다고 하던데");
    await src.onSegment(h.ctx(s2), s2);
    expect(calls).toHaveLength(1);
    h.clock.t = T0 + MAIL_EVERY_MS;
    const s3 = h.say(MAIL_EVERY_MS, "견적서 보냈다고 하던데");
    await src.onSegment(h.ctx(s3), s3);
    expect(calls).toHaveLength(2);
    expect(MAIL_RE.test("점심 뭐 먹었어")).toBe(false);
  });

  it("3분에 한 번, 지난번 찾기 때 본 낱말만이면 안 찾음, 새 낱말이 오면 다시(이미 띄운 정보를 넘김)", async () => {
    const h = harness();
    const calls: FindInput[] = [];
    const src = infoSource({ find: async (i) => (calls.push(i), { text: `${i.terms[0]} 정보`, src: "memory", ref: null }) });
    const feed = async (ms: number, text: string) => {
      h.clock.t = T0 + ms;
      const s = h.say(ms, text);
      return src.onSegment(h.ctx(s), s);
    };
    for (let i = 0; i < 5; i++) await feed(i * 10_000, CHAT[i]!);
    expect((await feed(50_000, "Cursor 어때"))?.key).toBe("memory:cursor 정보");
    // 3분 안 새 낱말 — 안 찾음
    expect(await feed(60_000, "Vercel 은?")).toBeNull();
    expect(calls).toHaveLength(1);
    // 3분 뒤: 최근 3분 글에 Vercel(지난번에 못 본 것)이 있다 → 찾음
    for (let i = 0; i < 5; i++) await feed(ASK_EVERY_MS + 40_000 + i * 5000, CHAT[i]!);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.terms).toEqual(["vercel"]);
    expect(calls[1]!.shown).toEqual(["cursor 정보"]);
    // 또 3분 뒤: 본 낱말(Cursor·Vercel)만 → 안 찾음
    for (let i = 0; i < 6; i++) await feed(2 * ASK_EVERY_MS + 60_000 + i * 5000, i === 0 ? "Cursor 랑 Vercel" : CHAT[i]!);
    expect(calls).toHaveLength(2);
    // 30분 지나면 본 낱말을 잊는다
    for (let i = 0; i < 6; i++) await feed(TERM_KEEP_MS + 60_000 + i * 5000, i === 0 ? "Cursor 다시" : CHAT[i]!);
    expect(calls).toHaveLength(3);
    // 못 찾은 것은 글 없이 기록
    const h2 = harness();
    const none = infoSource({ find: async () => null });
    for (let i = 0; i < 6; i++) {
      const s = h2.say(i * 1000, i === 0 ? "Cursor 써" : CHAT[i]!);
      await none.onSegment(h2.ctx(s), s);
    }
    expect(h2.logs).toEqual(["찾아봄 없음(새 낱말 1개)"]);
  });

  it("찾는 동안 새 문장이 와도 겹쳐 부르지 않음, 찾기 오류는 던지고 다음엔 다시", async () => {
    const h = harness();
    let calls = 0;
    let release: (v: InfoFound | null) => void = () => {};
    const src = infoSource({ find: () => (calls++, new Promise((r) => (release = r))), now: () => h.clock.t });
    for (let i = 0; i < 5; i++) {
      const s = h.say(i * 1000, CHAT[i]!);
      await src.onSegment(h.ctx(s), s);
    }
    const s6 = h.say(5000, "Cursor 어때");
    const p = src.onSegment(h.ctx(s6), s6);
    // 3분이 지나도 찾는 중이면 안 부름
    h.clock.t = T0 + ASK_EVERY_MS + 10_000;
    const s7 = h.say(ASK_EVERY_MS + 10_000, "Vercel 은");
    expect(await src.onSegment(h.ctx(s7), s7)).toBeNull();
    expect(calls).toBe(1);
    release(null);
    expect(await p).toBeNull();
    // 오류: 던진다(공통 장치가 error 로 셈), finding 은 풀린다
    const h2 = harness();
    let n = 0;
    const bad = infoSource({ find: async () => (n++, Promise.reject(new Error("x"))), now: () => h2.clock.t });
    for (let i = 0; i < 5; i++) {
      const s = h2.say(i * 1000, CHAT[i]!);
      await bad.onSegment(h2.ctx(s), s);
    }
    const e = h2.say(5000, "Cursor 써");
    await expect(bad.onSegment(h2.ctx(e), e)).rejects.toThrow("x");
    h2.clock.t = T0 + ASK_EVERY_MS + 6000;
    for (let i = 0; i < 6; i++) {
      const s = h2.say(ASK_EVERY_MS + i * 1000, i === 0 ? "Vercel 은" : CHAT[i]!);
      await bad.onSegment(h2.ctx(s), s).catch(() => {});
    }
    expect(n).toBe(2);
  });

  it("공통 장치에 꽂으면 「찾아봄」 머리글로 저장·안경(kind = 출처)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: ListenSuggestion[] = [];
    const judge = new SuggestionJudge({ repo, ask: null, now: () => clock.t, show: (s) => (sent.push(s), true), sources: [infoSource({ find: async () => ({ text: "Cursor Pro 월 20달러", src: "web", ref: "https://cursor.com/pricing" }) })] });
    expect(judge.headOf("info")).toBe("찾아봄");
    const conv = repo.createConversation("g2", iso(-120_000));
    for (let i = 0; i < 6; i++) {
      clock.t = T0 + i * 5000;
      await judge.handle("g2", repo.addSegment(conv.id, { startAt: iso(i * 5000 - 2000), endAt: iso(i * 5000), text: i === 3 ? "Cursor 요금 얼마야" : CHAT[i]!, speaker: "1", stream: 1, lang: "ko" }));
    }
    expect(sent.map((s) => [s.scene, s.kind, s.title, s.quote, s.rule])).toEqual([["info", "web", "Cursor Pro 월 20달러 (웹)", "출처 https://cursor.com/pricing · Cursor 요금 얼마야", "i1"]]);
  });
});

describe("makeFinder", () => {
  /** 가짜 SDK: 도구 결과 user 메시지 + 마지막 result */
  let seen: { canUseTool: (n: string, i: Record<string, unknown>) => Promise<{ behavior: string }>; tools: string[]; systemPrompt: string }[] = [];
  const fake = (result: string, tool?: string, extra?: Record<string, unknown>) =>
    ((o: { options: (typeof seen)[number] }) => {
      seen.push(o.options);
      async function* gen() {
        if (tool) yield { type: "user", message: { content: [{ type: "tool_result", content: [{ type: "text", text: tool }] }] } };
        yield { type: "result", subtype: "success", result, ...extra };
      }
      return Object.assign(gen(), { close: () => {} });
    }) as never;
  const fi: FindInput = { transcript, terms: ["deepseek"], facts: [], events: [], shown: [] };

  it("도구 결과에 있는 메일 인용이면 띄움, 없으면 버리고 까닭을 알림. 허용 도구는 웹 검색·쪽 열기·Google 읽기만", async () => {
    seen = [];
    const rejects: string[] = [];
    const ans = JSON.stringify({ text: "예산 1.2억 확정", src: "mail", ref: "예산 안내", quote: "예산은 1.2억으로 확정" });
    const ok = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake(ans, "본문: 예산은 1.2억으로 확정"), google: () => ({}), onReject: (w) => rejects.push(w) });
    expect(await ok(fi)).toEqual({ text: "예산 1.2억 확정", src: "mail", ref: "예산 안내" });
    expect(seen[0]!.tools).toEqual(["WebSearch", "WebFetch"]);
    expect(seen[0]!.systemPrompt).toBe(findSystem("사용자"));
    expect((await seen[0]!.canUseTool("mcp__google__gmail_search", {})).behavior).toBe("allow");
    expect((await seen[0]!.canUseTool("WebFetch", {})).behavior).toBe("allow");
    expect((await seen[0]!.canUseTool("mcp__google__gmail_send", {})).behavior).toBe("deny");
    expect((await seen[0]!.canUseTool("Bash", {})).behavior).toBe("deny");
    // Google 서버가 없으면 Google 도구도 deny
    const noG = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake('{"none": true}') });
    expect(await noG(fi)).toBeNull();
    expect((await seen.at(-1)!.canUseTool("mcp__google__gmail_search", {})).behavior).toBe("deny");
    const bad = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake(ans, "본문: 다른 이야기"), onReject: (w) => rejects.push(w) });
    expect(await bad(fi)).toBeNull();
    expect(rejects).toEqual(["인용이 출처에 없음"]);
  });

  it("뒷받침 확인: 모델이 false 면 버림, 묻기 실패도 버림, true 면 띄움", async () => {
    const rejects: string[] = [];
    const ans = JSON.stringify({ text: "예산 1.2억 확정", src: "mail", ref: "예산 안내", quote: "예산은 1.2억으로 확정" });
    const asked: string[] = [];
    const strict = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake(ans, "본문: 예산은 1.2억으로 확정"), check: async (sys, p) => (asked.push(p), sys === SUPPORT_SYSTEM ? '{"supported": false}' : ""), onReject: (w) => rejects.push(w) });
    expect(await strict(fi)).toBeNull();
    expect(asked[0]).toBe("한 줄 글: 예산 1.2억 확정\n출처 인용: 예산은 1.2억으로 확정");
    expect(rejects.at(-1)).toBe("인용이 글을 다 뒷받침하지 않음");
    const broken = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake(ans, "본문: 예산은 1.2억으로 확정"), check: async () => Promise.reject(new Error("x")) });
    expect(await broken(fi)).toBeNull();
    const fine = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake(ans, "본문: 예산은 1.2억으로 확정"), check: async () => '{"supported": true}' });
    expect(await fine(fi)).toMatchObject({ src: "mail" });
  });

  it("웹은 ref 쪽을 직접 받아 확인, 구독 토큰 실패(is_error)는 글을 담아 던짐", async () => {
    const ans = JSON.stringify({ text: "DeepSeek 입력 $0.44", src: "web", ref: "https://example.com/p", quote: "Input price: $0.44 per million tokens" });
    const urls: string[] = [];
    const f = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake(ans), fetchPage: async (u) => (urls.push(u.href), "<p>Input price: $0.44 per million tokens</p>") });
    expect(await f(fi)).toEqual({ text: "DeepSeek 입력 $0.44", src: "web", ref: "https://example.com/p" });
    expect(urls).toEqual(["https://example.com/p"]);
    const e = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: fake("Failed to authenticate", undefined, { is_error: true }) });
    await expect(e(fi)).rejects.toThrow("모델 실패: Failed to authenticate");
  });

  it("한도 시간이 지나면 닫고 null", async () => {
    let closed = false;
    const slow = (() => {
      let stop: () => void = () => {};
      async function* gen() {
        await new Promise<void>((r) => (stop = r));
      }
      return Object.assign(gen(), { close: () => ((closed = true), stop()) });
    }) as never;
    const f = makeFinder({ model: "m", cwd: "/tmp", env: {}, queryFn: slow, timeoutMs: 20 });
    expect(await f(fi)).toBeNull();
    expect(closed).toBe(true);
  });
});

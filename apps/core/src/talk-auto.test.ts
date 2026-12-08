// 저절로 정리(talk-auto.ts)·긴 묶음 조각 정리(talk-insights.ts insightsPlan) 시험 — 지시문 M(research/2026-10-24-대화기록/지시문-M-바탕.md) M1~M5.
// 가짜 시계(now 주입 + setTimeout·setInterval 만 가짜, Date 는 진짜 — NOTES 10-20)·가짜 모델. 밖으로 안 나감.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "./db/db.ts";
import { Repo, type ListenSegment } from "./db/repo.ts";
import { EventBus } from "./events/bus.ts";
import { TalkSummarizer } from "./heard/day-view.ts";
import { InsightsService } from "./insights.ts";
import { AUTO_DELAY_MS, AUTO_SWEEP_MS, TalkAutoSummary } from "./talk-auto.ts";
import { CHUNK_CHARS, insightsPlan, insightsPrompt, maskForAi, MAX_PROMPT_CHARS, readInsights } from "./talk-insights.ts";

const NOW = Date.parse("2026-10-20T06:00:00.000Z"); // 15:00 KST 화요일
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

// ── 고치기 전(main c96812c) insightsPrompt 그대로 — 12,000자 이하 묻는 글이 글자까지 같은지 견준다(M5) ──
const KST = 9 * 3600_000;
const HEAD_CHARS = 8000;
const hms = (iso: string) => new Date(Date.parse(iso) + KST).toISOString().slice(11, 19);
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 정리를 묻는 글. refs: 문장 번호(1부터) → listen_segments.id(보낸 것만). truncated: 가운데를 뺐는지
 * day: 대화 날짜(한국, YYYY-MM-DD) — "목요일까지" 같은 말을 날짜로 바꾸라고.
 */
function legacyInsightsPrompt(
  segs: Pick<ListenSegment, "id" | "startAt" | "speaker" | "text">[],
  day: string,
): { prompt: string; refs: Map<number, number>; truncated: boolean } {
  const lines = segs.map((s, i) => `[${i + 1} ${hms(s.startAt)}${s.speaker ? ` 사람${s.speaker}` : ""}] ${maskForAi(s.text)}`);
  const total = lines.reduce((n, l) => n + l.length + 1, 0);
  let keep = lines.map((_, i) => i);
  let truncated = false;
  if (total > MAX_PROMPT_CHARS) {
    truncated = true;
    const head: number[] = [];
    let n = 0;
    for (let i = 0; i < lines.length && n + lines[i]!.length + 1 <= HEAD_CHARS; i++) {
      head.push(i);
      n += lines[i]!.length + 1;
    }
    const tail: number[] = [];
    n = 0;
    for (let i = lines.length - 1; i > (head.at(-1) ?? -1) && n + lines[i]!.length + 1 <= MAX_PROMPT_CHARS - HEAD_CHARS; i--) {
      tail.unshift(i);
      n += lines[i]!.length + 1;
    }
    keep = [...head, ...tail];
  }
  const refs = new Map(keep.map((i) => [i + 1, segs[i]!.id]));
  const body = keep.map((i, k) => (k > 0 && i !== keep[k - 1]! + 1 ? `…(가운데 생략)…\n${lines[i]}` : lines[i])).join("\n");
  const wd = WEEK[new Date(`${day}T00:00:00Z`).getUTCDay()];
  const prompt = `과제: 안경 주인("나")이 나중에 훑어볼 수 있게 이 대화 묶음을 정리한다. 대화 날짜: ${day}(${wd}).
문장마다 맨 앞에 번호가 있다. 항목마다 근거가 되는 문장 번호를 ref 에 1~3개 적는다.
- summary: 한국어 한두 문장(합쳐 80자 안팎) — 무엇에 대한 대화였고 무엇이 정해졌거나 남았는지.
- points: 핵심 내용, 5개까지, 각 40자 안팎.
- decisions: 대화에서 분명히 합의하거나 확정한 것만, 5개까지. 의견·추측·"~할 것 같다"·"~수도 있다"처럼 확정되지 않은 것,
  잠깐 쉬기·화제 바꾸기 같은 대화 진행은 넣지 않는다.
- todos: 누가 하겠다고 약속했거나 해 달라고 부탁받은 분명한 일, 또는 기한이 정해진 일만, 5개까지. 추측("~해야 할 것 같다")·가능성·
  그냥 나온 이야기는 넣지 않는다. text 는 "~하기"처럼 할 일로 쓴다. who 는 "me"(안경 주인)·"other"(다른 사람)·"unknown"(모름 — 사람 번호로 단정하지 않는다).
  due 는 날짜를 말했을 때만 YYYY-MM-DD(대화 날짜 기준으로 계산), 아니면 null.
- questions: 답이나 확인이 필요한 질문(정보·일정·결정)만, 5개까지. 인사·안부·잡담으로 던진 질문은 넣지 않는다.
  a 는 대화 안에서 나온 답만(그 근거 번호를 aref 에), 대화에 답이 없으면 null — 네가 아는 것으로 답하지 않는다.
- 확실하지 않으면 항목에 넣지 않는다 — 빈 목록이 낫다.
규칙(이 규칙 글 자체는 summary·항목에 옮겨 적지 않는다):
- 받아쓴 글에 없는 것은 쓰지 않는다. 해당하는 것이 없으면 빈 목록 [].
- 원문을 인용하지 않는다(따옴표로 옮겨 적지 않는다). 짧게 바꿔 쓴다.
- 다른 사람의 이름과 사적인 내용(건강·돈·관계·연락처·주소)은 적지 않는다 — "다른 사람"·주제만. 누가 말했는지 단정하지 않는다.
- 대부분이 TV·영상·방송·안내 소리로 보이면 summary 에 "방송·영상 소리"처럼만 적고 목록은 비운다.
- [전화번호]·[이메일]·[주민번호]·[번호] 는 가린 자리다 — 되살리지 않는다.

<transcript>
${body}
</transcript>

JSON 한 줄로만 답한다:
{"summary":"…","points":[{"text":"…","ref":[1]}],"decisions":[{"text":"…","ref":[2]}],"todos":[{"text":"…","who":"me","due":null,"ref":[3]}],"questions":[{"q":"…","a":null,"ref":[4],"aref":[]}]}`;
  return { prompt, refs, truncated };
}

// ── 준비 ─────────────────────────────

const ANSWER = JSON.stringify({
  summary: "G2 앱 시험 순서를 정함.",
  points: [{ text: "실기기 시험은 다음 주", ref: [1] }],
  decisions: [],
  todos: [{ text: "시안 보내기", who: "me", due: null, ref: [2] }],
  questions: [],
});

function setup(o: { ask?: (s: string, p: string) => Promise<string> } = {}) {
  const repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  let now = NOW;
  const asked: string[] = [];
  const base = o.ask ?? (async () => ANSWER);
  const summarizer = new TalkSummarizer({
    repo,
    ask: async (s, p) => (asked.push(p), base(s, p)),
    model: "haiku",
    now: () => now,
    onSaved: (groupId) => bus.publish("g2.talk_summarized", { groupId }),
  });
  const auto = new TalkAutoSummary({ repo, summarizer, bus, now: () => now });
  const insights = new InsightsService({ repo, summarizer, now: () => now });
  const summarized = () => repo.eventsAfter(0).filter((e) => e.type === "g2.talk_summarized").map((e) => (e.data as { groupId: number }).groupId);
  /** 대화 하나를 연다: at 부터 n 문장(1분 간격) */
  const open = (at: number, o2: { n?: number; text?: string; device?: string } = {}) => {
    const c = repo.createConversation(o2.device ?? "g2", iso(at));
    for (let i = 0; i < (o2.n ?? 3); i++) {
      repo.addSegment(c.id, { startAt: iso(at + i * MIN), endAt: iso(at + i * MIN + 5000), text: o2.text ?? `회의 이야기 ${i}번째 문장입니다 시험 순서와 일정`, speaker: "1", stream: 1, lang: "ko" });
    }
    return c.id;
  };
  /** 서비스처럼 닫고(버스 closed) 판단한다(버스 judged) */
  const close = (id: number, decision: "keep" | "discard" | null = "keep") => {
    repo.closeConversation(id, iso(now));
    bus.publish("g2.conversation_closed", { id, deviceId: "g2" });
    if (decision) {
      repo.setDecision(id, { decision, by: "rule", rule: "t", reason: null, at: iso(now) });
      bus.publish("g2.conversation_judged", { id, decision });
    }
  };
  /** 시계와 타이머를 함께 ms 만큼 */
  const advance = async (ms: number) => {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
    await summarizer.idle();
  };
  return { repo, bus, summarizer, auto, insights, asked, summarized, open, close, advance, setNow: (ms: number) => (now = ms), getNow: () => now };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.useRealTimers();
});

// ── M1 ─────────────────────────────

describe("M1 대화가 끝나면 저절로 정리(화면 요청 없이)", () => {
  it("닫히고 10분이 지나 done 이 되면 한 번 저장 + g2.talk_summarized 한 번, 10분 전엔 안 부름", async () => {
    const t = setup();
    t.auto.start();
    const a = t.open(NOW - 10 * MIN); // 마지막 문장 NOW-8분
    t.setNow(NOW - 8 * MIN + 2 * MIN + 5000); // 2분 조용 → 닫힘
    t.close(a);
    await t.advance(5 * MIN); // 끝난 지 7분
    expect(t.auto.check()).toBe(0);
    expect(t.asked).toHaveLength(0);
    await t.advance(AUTO_DELAY_MS - 5 * MIN); // 닫힘 알림 10분 15초 뒤
    expect(t.asked).toHaveLength(1);
    expect(t.repo.getTalkSummary(a)).toMatchObject({ summary: "G2 앱 시험 순서를 정함.", lastConversationId: a });
    expect(readInsights(t.repo.getTalkSummary(a)!.insights)!.todos.map((x) => x.text)).toEqual(["시안 보내기"]);
    expect(t.summarized()).toEqual([a]);
    // 그 뒤 5분 점검이 여러 번 돌아도 다시 안 부른다
    await t.advance(6 * AUTO_SWEEP_MS);
    expect(t.asked).toHaveLength(1);
    expect(t.summarized()).toEqual([a]);
    t.auto.stop();
  });

  it("10분 안에 다음 대화가 이어지면(열림) 안 부르고, 그 대화가 닫혀 done 이 되면 묶음 하나로 한 번", async () => {
    const t = setup();
    t.auto.start();
    const a = t.open(NOW - 30 * MIN);
    t.setNow(NOW - 28 * MIN + 2 * MIN + 5000);
    t.close(a);
    await t.advance(3 * MIN);
    const b = t.open(t.getNow()); // 같은 묶음(앞 대화 끝 뒤 10분 안), 아직 열림
    await t.advance(AUTO_DELAY_MS);
    expect(t.asked).toHaveLength(0); // 열린 대화가 있음 → live
    await t.advance(2 * MIN + 10_000);
    t.close(b);
    await t.advance(AUTO_DELAY_MS);
    expect(t.asked).toHaveLength(1);
    expect(t.repo.getTalkSummary(a)!.lastConversationId).toBe(b);
    expect(t.summarized()).toEqual([a]);
    t.auto.stop();
  });

  it("버림만 있는 묶음·60자 미만 묶음·판단 전 묶음은 부르지 않는다", async () => {
    const t = setup();
    t.auto.start();
    const d = t.open(NOW - 100 * MIN, { device: "d" });
    const s = t.open(NOW - 100 * MIN, { device: "s", text: "네", n: 2 });
    const u = t.open(NOW - 100 * MIN, { device: "u" });
    t.setNow(NOW - 95 * MIN);
    t.close(d, "discard");
    t.close(s);
    t.close(u, null); // 판단이 안 옴
    await t.advance(AUTO_DELAY_MS + 3 * AUTO_SWEEP_MS);
    expect(t.asked).toHaveLength(0);
    expect(t.summarized()).toEqual([]);
    expect(t.repo.getTalkSummary(d)).toBeNull();
    expect(t.repo.getTalkSummary(s)).toBeNull();
    expect(t.repo.getTalkSummary(u)).toBeNull();
    t.auto.stop();
  });

  it("실패하면 30분 뒤 한 번 더(5분 점검), 두 번 실패하면 그만 — 실패는 g2.talk_summarized 를 안 낸다", async () => {
    let calls = 0;
    const t = setup({ ask: async () => (calls++, Promise.reject(new Error("모델 실패"))) });
    t.auto.start();
    const a = t.open(NOW - 30 * MIN);
    t.setNow(NOW - 28 * MIN + 2 * MIN + 5000);
    t.close(a);
    await t.advance(AUTO_DELAY_MS);
    expect(calls).toBe(1);
    await t.advance(25 * MIN);
    expect(calls).toBe(1); // 30분 안
    await t.advance(10 * MIN);
    expect(calls).toBe(2);
    await t.advance(2 * 3600_000);
    expect(calls).toBe(2);
    expect(t.summarized()).toEqual([]);
    t.auto.stop();
  });
});

// ── M2 ─────────────────────────────

describe("M2 켤 때: 지난 24시간 done 묶음 중 정리 없는 것만", () => {
  it("정리 없는 것만 부르고, 있는 것·24시간 넘은 것·안 끝난 것은 안 부른다", async () => {
    const t = setup();
    const old = t.open(NOW - 26 * 3600_000); // 25시간 넘게 전에 끝남
    const fresh = t.open(NOW - 5 * 3600_000);
    const have = t.open(NOW - 3 * 3600_000);
    const settling = t.open(NOW - 12 * MIN); // 끝난 지 10분 안
    for (const id of [old, fresh, have, settling]) {
      t.repo.closeConversation(id, iso(NOW - 6 * MIN));
      t.repo.setDecision(id, { decision: "keep", by: "rule", rule: "t", reason: null, at: iso(NOW - 6 * MIN) });
    }
    const h = t.repo.getConversation(have)!;
    t.repo.saveTalkSummary(
      { firstConversationId: have, lastConversationId: have, startedAt: h.startedAt, endedAt: h.endedAt, summary: "있음", model: "haiku", insights: JSON.stringify({ v: 1, points: [], decisions: [], todos: [], questions: [], truncated: false }) },
      iso(NOW - 2 * 3600_000),
    );
    expect(t.auto.start()).toBe(1);
    await t.summarizer.idle();
    expect(t.asked).toHaveLength(1);
    expect(t.repo.getTalkSummary(fresh)).not.toBeNull();
    expect(t.repo.getTalkSummary(old)).toBeNull();
    expect(t.repo.getTalkSummary(settling)).toBeNull();
    expect(t.repo.getTalkSummary(have)!.summary).toBe("있음");
    expect(t.summarized()).toEqual([fresh]);
    t.auto.stop();
  });
});

// ── M3 ─────────────────────────────

describe("M3 화면 요청과 저절로 정리가 함께 걸려도 모델은 한 번", () => {
  it("화면(상세) 먼저 → 저절로 / 저절로 먼저 → 화면, 끝난 뒤 다시 걸려도", async () => {
    for (const order of ["screen-first", "auto-first"] as const) {
      const t = setup();
      const a = t.open(NOW - 60 * MIN);
      t.repo.closeConversation(a, iso(NOW - 50 * MIN));
      t.repo.setDecision(a, { decision: "keep", by: "rule", rule: "t", reason: null, at: iso(NOW - 50 * MIN) });
      if (order === "screen-first") {
        t.insights.detail(a);
        expect(t.auto.check()).toBe(0);
      } else {
        expect(t.auto.check()).toBe(1);
        t.insights.detail(a);
        t.insights.recent();
      }
      await t.summarizer.idle();
      t.insights.detail(a);
      t.insights.list();
      expect(t.auto.check()).toBe(0);
      await t.summarizer.idle();
      expect(t.asked).toHaveLength(1);
      expect(t.summarized()).toEqual([a]);
    }
  });
});

// ── M4 ─────────────────────────────

/** 41,388자 가짜 묶음: 길이가 다른 문장들(전화번호 하나 섞음) */
function longSegs(total = 41_388): Pick<ListenSegment, "id" | "startAt" | "speaker" | "text">[] {
  const out: Pick<ListenSegment, "id" | "startAt" | "speaker" | "text">[] = [];
  let n = 0;
  let i = 0;
  while (n < total) {
    const len = Math.min(total - n, 20 + ((i * 37) % 110));
    const base = i === 7 ? "연락처는 010-1234-5678 로 주세요 " : `문장${i} `;
    const text = (base + "가나다라마바사아자차카타파하".repeat(10)).slice(0, len);
    out.push({ id: 1000 + i * 3, startAt: iso(NOW - 4 * 3600_000 + i * 2000), speaker: i % 5 === 0 ? null : String((i % 3) + 1), text });
    n += text.length;
    i++;
  }
  return out;
}

describe("M4 긴 묶음 조각 정리", () => {
  it("조각마다 묻는 글이 원래 글을 빠짐없이 덮고(차례대로 이으면 모든 문장), 조각 하나는 1만 자 이하", () => {
    const segs = longSegs();
    expect(segs.reduce((n, s) => n + s.text.length, 0)).toBe(41_388);
    const plan = insightsPlan(segs, "2026-10-20");
    if (plan.kind !== "chunks") throw new Error("조각이어야 함");
    expect(plan.chunks.length).toBeGreaterThanOrEqual(5);
    for (const c of plan.chunks) {
      expect(c.body.length).toBeLessThanOrEqual(CHUNK_CHARS);
      expect(c.prompt).toContain(`<transcript>\n${c.body}\n</transcript>`);
      expect(c.prompt).not.toContain("가운데 생략");
    }
    // 이어 붙이면 모든 문장 줄이 차례대로 하나씩
    const joined = plan.chunks.map((c) => c.body).join("\n").split("\n");
    expect(joined).toHaveLength(segs.length);
    joined.forEach((l, i) => {
      expect(l.startsWith(`[${i + 1} `)).toBe(true);
      expect(l.endsWith(`] ${maskForAi(segs[i]!.text)}`)).toBe(true);
    });
    // 조각 번호 범위가 이어지고 겹치지 않는다
    plan.chunks.forEach((c, k) => expect(c.from).toBe(k === 0 ? 1 : plan.chunks[k - 1]!.to + 1));
    expect(plan.chunks.at(-1)!.to).toBe(segs.length);
    expect(plan.refs.size).toBe(segs.length);
  });

  it("줄 하나가 1만 자를 넘어도 같은 번호 머리로 나눠 빠짐없이, 조각마다 1만 자 이하", () => {
    const segs = [
      { id: 1, startAt: iso(NOW), speaker: "1", text: "앞 문장" },
      { id: 2, startAt: iso(NOW + 1000), speaker: "2", text: "가".repeat(25_000) },
      { id: 3, startAt: iso(NOW + 2000), speaker: null, text: "뒤 문장" },
    ];
    const plan = insightsPlan(segs, "2026-10-20");
    if (plan.kind !== "chunks") throw new Error("조각이어야 함");
    for (const c of plan.chunks) expect(c.body.length).toBeLessThanOrEqual(CHUNK_CHARS);
    const lines = plan.chunks.flatMap((c) => c.body.split("\n"));
    expect(lines.filter((l) => l.startsWith("[2 ")).map((l) => l.replace(/^\[[^\]]*\] /, "")).join("")).toBe("가".repeat(25_000));
    expect(lines[0]).toContain("앞 문장");
    expect(lines.at(-1)).toContain("뒤 문장");
  });

  it("정리기: 조각 수 + 합치기 1번 부르고, 합친 결과의 ref 는 원래 문장 번호(범위 밖·지어낸 번호는 버림), truncated false", async () => {
    const repo = new Repo(openDb(":memory:"));
    const bus = new EventBus(repo);
    const c = repo.createConversation("g2", iso(NOW - 5 * 3600_000));
    const segs = longSegs().map((s) => repo.addSegment(c.id, { startAt: s.startAt, endAt: s.startAt, text: s.text, speaker: s.speaker, stream: 1, lang: "ko" }));
    repo.closeConversation(c.id, iso(NOW - 3 * 3600_000));
    repo.setDecision(c.id, { decision: "keep", by: "rule", rule: "t", reason: null, at: iso(NOW - 3 * 3600_000) });
    const prompts: string[] = [];
    const ask = async (_s: string, p: string) => {
      prompts.push(p);
      const m = p.match(/(\d+)조각 중 (\d+)번째\(문장 (\d+)~(\d+)\)/);
      if (m) {
        const [from, to] = [Number(m[3]), Number(m[4])];
        // 조각 정리: 그 조각 첫·끝 문장 + 조각 밖 번호(버려져야 함)
        return JSON.stringify({
          summary: `조각 ${m[2]} 요약`,
          points: [{ text: `조각 ${m[2]} 핵심`, ref: [from, to] }, { text: "조각 밖 근거", ref: [to + 1 > segs.length ? 1 : to + 1] }],
          decisions: [],
          todos: [{ text: `조각 ${m[2]} 할 일 하기`, who: "me", due: null, ref: [to] }],
          questions: [],
        });
      }
      // 합치기: 조각 정리에 실린 번호를 옮기고, 지어낸 번호(99999)도 하나
      const parts = [...p.matchAll(/^\{"part":.*$/gm)].map((x) => JSON.parse(x[0]) as { points: { ref: number[] }[]; todos: { ref: number[] }[] });
      return JSON.stringify({
        summary: "긴 대화 합친 요약",
        points: parts.map((x, k) => ({ text: `합친 핵심 ${k + 1}`, ref: x.points[0]!.ref })).concat([{ text: "지어낸 근거", ref: [99999] }]),
        decisions: [],
        todos: [{ text: "마지막 할 일 하기", who: "me", due: null, ref: parts.at(-1)!.todos[0]!.ref }],
        questions: [],
      });
    };
    const summarizer = new TalkSummarizer({ repo, ask, model: "haiku", now: () => NOW, onSaved: (groupId) => bus.publish("g2.talk_summarized", { groupId }) });
    const auto = new TalkAutoSummary({ repo, summarizer, now: () => NOW });
    expect(auto.check()).toBe(1);
    await summarizer.idle();
    const plan = insightsPlan(segs, "2026-10-20");
    if (plan.kind !== "chunks") throw new Error("조각이어야 함");
    expect(prompts).toHaveLength(plan.chunks.length + 1);
    plan.chunks.forEach((ch, k) => expect(prompts[k]).toBe(ch.prompt));
    // 합치는 글: 조각 정리의 근거가 원래 번호로 실림(조각 밖 근거는 조각 정리에서 이미 버려짐)
    expect(prompts.at(-1)).toContain(`"ref":[${plan.chunks[0]!.from},${plan.chunks[0]!.to}]`);
    expect(prompts.at(-1)).not.toContain("조각 밖 근거");
    const ins = readInsights(repo.getTalkSummary(c.id)!.insights)!;
    expect(ins.truncated).toBe(false);
    expect(repo.getTalkSummary(c.id)!.summary).toBe("긴 대화 합친 요약");
    const ids = new Set(segs.map((s) => s.id));
    expect(ins.points.map((x) => x.text)).toEqual(plan.chunks.slice(0, 5).map((_, k) => `합친 핵심 ${k + 1}`));
    for (const x of [...ins.points, ...ins.todos]) for (const r of x.refs) expect(ids.has(r)).toBe(true);
    // 번호 → 원래 문장: 첫 조각 첫·끝 문장, 마지막 문장
    expect(ins.points[0]!.refs).toEqual([segs[plan.chunks[0]!.from - 1]!.id, segs[plan.chunks[0]!.to - 1]!.id]);
    expect(ins.todos[0]!.refs).toEqual([segs.at(-1)!.id]);
    expect(repo.eventsAfter(0).filter((e) => e.type === "g2.talk_summarized")).toHaveLength(1);
  });

  it("조각 하나라도 실패하면 이번 시도 전체가 실패(저장된 정리 없음·알림 없음, 30분 뒤 다시)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const bus = new EventBus(repo);
    const c = repo.createConversation("g2", iso(NOW - 5 * 3600_000));
    for (const s of longSegs()) repo.addSegment(c.id, { startAt: s.startAt, endAt: s.startAt, text: s.text, speaker: s.speaker, stream: 1, lang: "ko" });
    repo.closeConversation(c.id, iso(NOW - 3 * 3600_000));
    repo.setDecision(c.id, { decision: "keep", by: "rule", rule: "t", reason: null, at: iso(NOW - 3 * 3600_000) });
    let calls = 0;
    const summarizer = new TalkSummarizer({
      repo,
      ask: async () => (++calls === 2 ? Promise.reject(new Error("모델 실패")) : ANSWER),
      model: "haiku",
      now: () => NOW,
      onSaved: (groupId) => bus.publish("g2.talk_summarized", { groupId }),
    });
    const auto = new TalkAutoSummary({ repo, summarizer, now: () => NOW });
    auto.check();
    await summarizer.idle();
    expect(calls).toBe(2);
    expect(repo.getTalkSummary(c.id)).toMatchObject({ summary: null, insights: null, attempts: 1 });
    expect(repo.eventsAfter(0).filter((e) => e.type === "g2.talk_summarized")).toHaveLength(0);
    expect(auto.check()).toBe(0); // 30분 기다림
  });
});

// ── M5 ─────────────────────────────

// 2026-10-24 지시문 N: 정리 모양 v2(종류·제목·record·events·theirs·nanalog)로 묻는 글의 칸 설명·규칙이 일부러 바뀌었다.
// M5 는 "받아쓴 글(<transcript> 안)·문장 번호가 고치기 전과 글자까지 같다"로 본다(조각으로 나누지 않음·가운데 안 뺌).
const transcriptOf = (prompt: string) => prompt.slice(prompt.indexOf("<transcript>"), prompt.indexOf("</transcript>") + 13);
describe("M5 12,000자 이하 묶음은 묻는 글(받아쓴 글·번호)이 고치기 전과 글자까지 같다", () => {
  const seg = (i: number, text: string, speaker: string | null = "1") => ({ id: 50 + i, startAt: iso(NOW - 3600_000 + i * 7000), speaker, text });
  const cases: { name: string; segs: ReturnType<typeof seg>[]; day: string }[] = [
    { name: "한 문장", segs: [seg(0, "시험 순서를 정하자", "2")], day: "2026-10-20" },
    {
      name: "가림·사람 번호 없음 섞임",
      segs: [seg(0, "메일은 a.b@example.com 으로"), seg(1, "번호 010-1234-5678", null), seg(2, "계좌 123-456-789012"), seg(3, "목요일까지 보낼게")],
      day: "2026-10-23",
    },
    { name: "여러 문장(일요일)", segs: Array.from({ length: 120 }, (_, i) => seg(i, `문장 ${i} `.repeat(5), i % 4 ? String(i % 3) : null)), day: "2026-10-25" },
  ];
  // 경계: 글(줄 + 줄바꿈)이 딱 12,000자
  const edge: ReturnType<typeof seg>[] = [];
  {
    const line = (s: ReturnType<typeof seg>, i: number) => `[${i + 1} ${new Date(Date.parse(s.startAt) + KST).toISOString().slice(11, 19)}${s.speaker ? ` 사람${s.speaker}` : ""}] ${s.text}`;
    let n = 0;
    for (let i = 0; ; i++) {
      const s = seg(i, "가".repeat(80));
      const l = line(s, i).length + 1;
      if (n + l > MAX_PROMPT_CHARS) {
        // 남은 자리만큼 마지막 문장을 늘린다
        const last = edge.at(-1)!;
        last.text += "나".repeat(MAX_PROMPT_CHARS - n);
        break;
      }
      edge.push(s);
      n += l;
    }
    cases.push({ name: "딱 12,000자", segs: edge, day: "2026-10-20" });
  }

  for (const c of cases) {
    it(c.name, () => {
      const before = legacyInsightsPrompt(c.segs, c.day);
      const plan = insightsPlan(c.segs, c.day);
      if (plan.kind !== "single") throw new Error("한 번이어야 함");
      expect(transcriptOf(plan.prompt)).toBe(transcriptOf(before.prompt));
      expect(plan.prompt).toBe(insightsPrompt(c.segs, c.day).prompt);
      expect([...plan.refs]).toEqual([...before.refs]);
      expect(plan.truncated).toBe(false);
      expect(before.truncated).toBe(false);
    });
  }

  it("경계 확인: 딱 12,000자는 한 번, 한 글자 더하면 조각", () => {
    const total = (ss: ReturnType<typeof seg>[]) => {
      const b = legacyInsightsPrompt(ss, "2026-10-20").prompt;
      return b.slice(b.indexOf("<transcript>\n") + 13, b.indexOf("\n</transcript>")).length + 1;
    };
    expect(total(edge)).toBe(MAX_PROMPT_CHARS);
    const more = [...edge.slice(0, -1), { ...edge.at(-1)!, text: `${edge.at(-1)!.text}다` }];
    expect(insightsPlan(more, "2026-10-20").kind).toBe("chunks");
  });

  it("정리기가 보내는 글도 고치기 전과 같다(짧은 묶음, 모델 한 번)", async () => {
    const t = setup();
    const a = t.open(NOW - 60 * MIN);
    t.repo.closeConversation(a, iso(NOW - 50 * MIN));
    t.repo.setDecision(a, { decision: "keep", by: "rule", rule: "t", reason: null, at: iso(NOW - 50 * MIN) });
    t.auto.check();
    await t.summarizer.idle();
    expect(t.asked.map(transcriptOf)).toEqual([transcriptOf(legacyInsightsPrompt(t.repo.listSegments(a), "2026-10-20").prompt)]);
    expect(t.asked).toEqual([insightsPrompt(t.repo.listSegments(a), "2026-10-20").prompt]);
  });
});

describe("U14 대화 정리 경계", () => {
  it("12,000자를 넘는 대화는 조각으로 나누고, 그 이하는 한 번에 묻는다", () => {
    expect(MAX_PROMPT_CHARS).toBe(12_000);
    expect(insightsPlan(longSegs(12_500), "2026-10-20").kind).toBe("chunks");
    expect(insightsPlan(longSegs(6_000), "2026-10-20").kind).toBe("single");
  });

  it("묻는 글에는 전화번호·이메일·긴 번호가 가려져 들어간다", () => {
    const masked = maskForAi("연락은 010-1234-5678 또는 kim@example.com, 계좌 110-123-456789");
    expect(masked).not.toMatch(/010-1234-5678|kim@example\.com|456789/);
    expect(masked).toContain("[전화번호]");
    expect(masked).toContain("[이메일]");
  });
});

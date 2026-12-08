import { DatabaseSync } from "node:sqlite";
import { planLike } from "./schedule.ts";
import { describe, expect, it } from "vitest";
import { migrate, MIGRATIONS, openDb } from "../db/db.ts";
import { Repo, type ListenSegment, type ListenSuggestion } from "../db/repo.ts";
import {
  showMsFor,
  ACCEPT_MS,
  CARD_GAP_MS,
  type HintSource,
  ANSWER_MAX,
  clipAnswer,
  curiousPrompt,
  DUP_MS,
  hintShowMs,
  JUDGE_BURST,
  KEEP_MS,
  KEEP_SCORED_MS,
  LATE_MS,
  normalizeHintSettings,
  parseCurious,
  parseSuggest,
  SHOW_SEC,
  pickQuote,
  LIVE_SCENES,
  SuggestionJudge,
  suggestPrompt,
  type SkipReason,
} from "./suggestions.ts";

/** 장면 공통 규칙을 재려고 약속·기한도 켠 판단기(운영은 궁금증 답만 — LIVE_SCENES, 2026-10-27) */
const ALL_SCENES = ["commitment", "curious"] as const;

/** 예전 안경 카드 빈도 기본값(3분) — 이제 기본은 제한 없음, 설정으로 고를 수 있다 */
const LIMIT_MS = 3 * 60_000;

// 2026-10-20(화) 15:00 KST — "목요일"은 10/22
const T0 = Date.parse("2026-10-20T06:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const ANSWER = '{"kind": "task", "title": "시안 보내기", "due": "2026-10-22", "time": null, "quote": "목요일까지 시안 보내기로 했어", "confidence": 0.9}';

/** 시험 판: 시계(clock.t)를 손으로 움직이고, 모델은 모의(묻는 글을 모아 둔다). 안경은 glasses.live 가 true 일 때 붙어 있다 */
function setup(answer: string | ((p: string) => string | Promise<string>) = ANSWER, o: { defaults?: boolean; mine?: (d: string, q: string, c: string) => Promise<string | null> } = {}) {
  const repo = new Repo(openDb(":memory:"));
  // 약속·기한 장면은 운영에서 없앴다 — 이 장면을 보는 시험들은 판단기에서 켠 채로(defaults: true 면 운영 장면 그대로)
  const clock = { t: T0 };
  const prompts: string[] = [];
  const skipped: SkipReason[] = [];
  const glasses = { live: true, sent: [] as ListenSuggestion[] };
  const judge = new SuggestionJudge({
    repo,
    now: () => clock.t,
    ask: async (_s, p) => (prompts.push(p), typeof answer === "string" ? answer : answer(p)),
    show: (s) => glasses.live && (glasses.sent.push(s), true),
    onSkipped: (r) => skipped.push(r),
    ...(o.defaults ? {} : { scenes: ALL_SCENES }),
    ...(o.mine ? { mine: o.mine } : {}),
  });
  const conv = repo.createConversation("g2", iso(-120_000));
  /** endMs 에 끝난 문장(3초 길이)을 대화에 넣는다 */
  const say = (endMs: number, text: string, convId = conv.id): ListenSegment =>
    repo.addSegment(convId, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
  return { repo, clock, prompts, skipped, judge, conv, say, glasses };
}

/** 시험용 기록 한 줄(모델 없이) */
const addHint = (repo: Repo, atMs: number, title = "할 일") =>
  repo.addSuggestion({
    scene: "commitment", deviceId: "g2", conversationId: 1, segmentId: 1, kind: "task", title, due: null, dueTime: null, confidence: 0.9,
    quote: "인용", rule: "v1:deadline", saidAt: iso(atMs), createdAt: iso(atMs), lagMs: 1000,
  });

describe("들은 제안 — 감지", () => {
  it("약속·기한 문장은 haiku(모의)로 판단해 저장하고, 잡담은 모델에 묻지도 않는다", async () => {
    const { repo, prompts, judge, say } = setup();
    await judge.handle("g2", say(-1000, "오늘 날씨 진짜 좋다"));
    await judge.handle("g2", say(-500, "점심 뭐 먹을까"));
    expect(prompts).toHaveLength(0);
    expect(repo.listSuggestions()).toHaveLength(0);

    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("말한 날(한국 날짜): 2026-10-20 (화)");
    expect(repo.listSuggestions()).toEqual([
      expect.objectContaining({ kind: "task", title: "시안 보내기", due: "2026-10-22", confidence: 0.9, quote: "목요일까지 시안 보내기로 했어", rule: "v1:deadline+promise+todo", score: null }),
    ]);
    expect(repo.listAudit()[0]).toMatchObject({ actor: "core", action: "g2.suggestion_created", detail: { kind: "task" } });
  });

  it("모델이 아님·확신 낮음·엉뚱한 답·실패면 저장하지 않는다", async () => {
    const answers = ['{"kind": "none", "title": "", "confidence": 0.9}', '{"kind": "task", "title": "보내기", "confidence": 0.3}', "모르겠어요", new Error("시간 초과")];
    const { repo, clock, skipped, judge, say } = setup(() => {
      const a = answers.shift()!;
      if (a instanceof Error) throw a;
      return a;
    });
    const texts = ["목요일까지 시안 보내기로 했어", "금요일까지 보고서 내기로 했어", "토요일까지 사진 정리하기로 했어", "일요일까지 짐 싸기로 했어"];
    for (let i = 0; i < 4; i++) {
      clock.t = T0 + i * 1000;
      await judge.handle("g2", say(i * 1000, texts[i]!));
    }
    expect(skipped).toEqual(["none", "low", "error", "error"]);
    expect(repo.listSuggestions()).toHaveLength(0);
  });

  it("모델이 없으면 규칙만으로 저장하지 않는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const judge = new SuggestionJudge({ repo, ask: null, now: () => T0 });
    const c = repo.createConversation("g2", iso(-3000));
    await judge.handle("g2", repo.addSegment(c.id, { startAt: iso(-3000), endAt: iso(0), text: "목요일까지 시안 보내기로 했어", speaker: null, stream: null, lang: "ko" }));
    expect(repo.listSuggestions()).toHaveLength(0);
  });
});

describe("들은 제안 — 밖으로 보내는 범위: 걸린 문장 + 같은 대화의 앞 60초만", () => {
  it("60초보다 앞 문장·다른 대화·걸린 문장 뒤에 온 문장은 보내지 않는다", async () => {
    const { repo, prompts, judge, conv, say } = setup();
    say(-90_000, "구십초전 문장");
    say(-65_000, "육십오초전 문장"); // 시작 -68초, 끝 -65초 → 걸린 문장 시작(-3초) 기준 60초 밖
    say(-50_000, "오십초전 문장");
    say(-10_000, "십초전 문장");
    const other = repo.createConversation("g2-other", iso(-20_000));
    say(-5000, "다른기기 문장", other.id);
    const hit = say(0, "목요일까지 시안 보내기로 했어");
    say(2000, "걸린뒤 문장"); // 판단이 밀려 그 사이 들어온 문장
    await judge.handle("g2", hit);
    expect(prompts).toHaveLength(1);
    const p = prompts[0]!;
    for (const s of ["오십초전 문장", "십초전 문장", "목요일까지 시안 보내기로 했어"]) expect(p).toContain(s);
    for (const s of ["구십초전 문장", "육십오초전 문장", "다른기기 문장", "걸린뒤 문장"]) expect(p).not.toContain(s);
    expect(conv.id).not.toBe(other.id);
  });
});

describe("들은 제안 — 저장 범위: 인용 1문장만", () => {
  it("앞 문맥은 저장하지 않고, 모델이 여러 문장을 인용해도 한 문장만", async () => {
    const { repo, judge, say } = setup(
      '{"kind": "task", "title": "시안 보내기", "due": "2026-10-22", "quote": "그럼 목요일까지 시안 보내 드릴게요. 감사합니다.", "confidence": 0.8}',
    );
    say(-20_000, "디자인 시안 언제 받을 수 있을까요?");
    await judge.handle("g2", say(0, "아 네. 그럼 목요일까지 시안 보내 드릴게요. 감사합니다."));
    const [s] = repo.listSuggestions();
    expect(s!.quote).toBe("그럼 목요일까지 시안 보내 드릴게요.");
    const row = JSON.stringify(s);
    expect(row).not.toContain("언제 받을 수");
    expect(row).not.toContain("감사합니다");
    // 감사 로그엔 글이 없다
    expect(JSON.stringify(repo.listAudit())).not.toContain("시안");
  });

  it("모델 인용이 받아쓴 글에 없으면(지어냄) 규칙이 걸린 곳의 문장", () => {
    const seg = { id: 1, conversationId: 1, startAt: iso(0), endAt: iso(0), text: "음. 목요일까지 보낼게요. 네.", speaker: null, stream: null, lang: null };
    expect(pickQuote("목요일까지 꼭 보내겠습니다", [seg], seg, 3)).toBe("목요일까지 보낼게요.");
    expect(pickQuote(null, [seg], seg, 3)).toBe("목요일까지 보낼게요.");
  });
});

describe("들은 제안 — 늦음·빈도·중복·폭주", () => {
  it("말 끝에서 30초 넘게 늦은 문장은 모델에 묻지 않고 제외", async () => {
    const { repo, clock, prompts, skipped, judge, say } = setup();
    clock.t = T0 + LATE_MS + 1000;
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"), clock.t);
    expect(prompts).toHaveLength(0);
    expect(skipped).toEqual(["late"]);
    expect(repo.listSuggestions()).toHaveLength(0);
  });

  it("폰 시계로는 안 늦어 보여도 맥에 온 뒤 30초 넘게 밀렸으면 제외", async () => {
    const { clock, prompts, skipped, judge, say } = setup();
    const seg = say(0, "목요일까지 시안 보내기로 했어");
    const receivedAt = clock.t - LATE_MS - 1000;
    await judge.handle("g2", seg, receivedAt);
    expect(prompts).toHaveLength(0);
    expect(skipped).toEqual(["late"]);
  });

  it("모델이 오래 걸려 30초를 넘기면 기록만 하고 안경엔 안 띄운다(late)", async () => {
    const box: { clock?: { t: number } } = {};
    const { repo, skipped, judge, say, clock, glasses } = setup(() => {
      box.clock!.t += LATE_MS;
      return ANSWER;
    });
    box.clock = clock;
    await judge.handle("g2", say(-2000, "목요일까지 시안 보내기로 했어"));
    expect(skipped).toEqual([]);
    expect(glasses.sent).toHaveLength(0);
    expect(repo.listSuggestions()).toEqual([expect.objectContaining({ shown: "late", shownAt: null })]);
  });

  it("기본은 빈도 제한 없음 — 연달아 감지한 힌트도 모두 안경에 띄우고 모두 기록(점수 매길 수 있게)", async () => {
    const { repo, clock, prompts, skipped, judge, say, glasses } = setup();
    expect(judge.settings()).toEqual({ glasses: true, intervalMin: 0, showSec: 10 });
    const texts = ["목요일까지 시안 보내기로 했어", "내일 오전에 엄마한테 전화해야 돼", "금요일까지 보고서 내기로 했어"];
    for (let i = 0; i < texts.length; i++) {
      clock.t = T0 + i * 2000;
      await judge.handle("g2", say(i * 2000, texts[i]!));
    }
    expect(skipped).toEqual([]);
    expect(prompts).toHaveLength(3);
    expect(glasses.sent).toHaveLength(3);
    expect(repo.listSuggestions().map((s) => [s.shown, s.score])).toEqual([
      ["glasses", null],
      ["glasses", null],
      ["glasses", null],
    ]);
    expect(judge.score(repo.listSuggestions().map((s) => s.id), "ok", "me")).toBe(3);
  });

  it("빈도를 3분으로 고르면 예전처럼: 그 안의 걸린 문장은 모델에 묻지 않는다, 3분 지나면 다시", async () => {
    const { repo, clock, prompts, skipped, judge, say, glasses } = setup();
    judge.setSettings({ intervalMin: 3 }, "me");
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    clock.t = T0 + 60_000;
    await judge.handle("g2", say(60_000, "내일 오전에 엄마한테 전화해야 돼"));
    clock.t = T0 + LIMIT_MS - 1;
    await judge.handle("g2", say(LIMIT_MS - 1, "금요일까지 보고서 내기로 했어"));
    expect(prompts).toHaveLength(1);
    expect(skipped).toEqual(["limit", "limit"]);
    clock.t = T0 + LIMIT_MS + 1000;
    await judge.handle("g2", say(LIMIT_MS + 1000, "금요일까지 보고서 내기로 했어"));
    expect(prompts).toHaveLength(2);
    expect(repo.listSuggestions()).toHaveLength(2);
    expect(glasses.sent).toHaveLength(2);
  });

  it("빈도는 설정으로: 1분으로 줄이면 1분 뒤 다시 띄운다(1~60분으로 맞춤)", async () => {
    const { clock, prompts, skipped, judge, say } = setup();
    expect(judge.setSettings({ intervalMin: 1 }, "me")).toEqual({ glasses: true, intervalMin: 1, showSec: 10 });
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    clock.t = T0 + 59_000;
    await judge.handle("g2", say(59_000, "금요일까지 보고서 내기로 했어"));
    clock.t = T0 + 61_000;
    await judge.handle("g2", say(61_000, "토요일까지 사진 정리하기로 했어"));
    expect(skipped).toEqual(["limit"]);
    expect(prompts).toHaveLength(2);
    expect(normalizeHintSettings({ glasses: "네", intervalMin: 0 })).toEqual({ glasses: true, intervalMin: 0, showSec: 10 });
    expect(normalizeHintSettings({ glasses: true, intervalMin: -5 })).toEqual({ glasses: true, intervalMin: 0, showSec: 10 });
    expect(normalizeHintSettings({ glasses: false, intervalMin: 999.4 })).toEqual({ glasses: false, intervalMin: 60, showSec: 10 });
    expect(normalizeHintSettings(null)).toEqual({ glasses: true, intervalMin: 0, showSec: 10 });
    // 1분 → 0(제한 없음)으로 되돌리면 바로 다음 문장도
    judge.setSettings({ intervalMin: 0 }, "me");
    clock.t = T0 + 62_000;
    await judge.handle("g2", say(62_000, "일요일까지 짐 싸기로 했어"));
    expect(prompts).toHaveLength(3);
  });

  it("같은 문장(띄어쓰기·문장부호만 다름)이 10분 안에 또 오면 묻지 않아 힌트가 두 번 안 뜬다, 10분 지나면 다시", async () => {
    const { repo, clock, prompts, skipped, judge, say, glasses } = setup();
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    clock.t = T0 + 5000;
    await judge.handle("g2", say(5000, "목요일까지  시안 보내기로 했어."));
    // 다른 기기의 같은 문장은 따로 본다
    await judge.handle("g2-b", say(5000, "목요일까지 시안 보내기로 했어"));
    expect(skipped).toEqual(["dup"]);
    expect(prompts).toHaveLength(2);
    expect(glasses.sent.map((s) => s.deviceId)).toEqual(["g2", "g2-b"]);
    clock.t = T0 + DUP_MS + 1000;
    await judge.handle("g2", say(DUP_MS + 1000, "목요일까지 시안 보내기로 했어"));
    expect(prompts).toHaveLength(3);
    expect(repo.listSuggestions()).toHaveLength(3);
  });

  it("판단 폭주 막기: 기기마다 10분에 20번까지만 모델에 묻는다", async () => {
    const { clock, prompts, skipped, judge, say } = setup('{"kind": "none", "title": "", "confidence": 0.9}');
    for (let i = 0; i < JUDGE_BURST.max + 2; i++) {
      clock.t = T0 + i * 1000;
      await judge.handle("g2", say(i * 1000, `${i + 1}일까지 보내기로 했어`));
    }
    expect(prompts).toHaveLength(JUDGE_BURST.max);
    expect(skipped.filter((r) => r === "burst")).toHaveLength(2);
    clock.t = T0 + JUDGE_BURST.windowMs + 1000;
    await judge.handle("g2", say(JUDGE_BURST.windowMs + 1000, "내일까지 사진 보내기로 했어"));
    expect(prompts).toHaveLength(JUDGE_BURST.max + 1);
  });
});

describe("힌트 — 안경에 바로 띄우기", () => {
  it("감지하면 1단계의 '웹에만 기록'을 건너뛰고 바로 안경에 보낸다(띄운 시각을 기록)", async () => {
    const { repo, judge, say, glasses } = setup();
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    expect(glasses.sent).toEqual([expect.objectContaining({ kind: "task", title: "시안 보내기", due: "2026-10-22" })]);
    expect(repo.listSuggestions()).toEqual([expect.objectContaining({ scene: "commitment", shown: "glasses", shownAt: iso(0), score: null })]);
  });

  it("설정에서 끄면 안경엔 안 보내고 기록만(off), 안경이 안 붙어 있으면 offline", async () => {
    const { repo, clock, judge, say, glasses } = setup();
    judge.setSettings({ glasses: false }, "me");
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    expect(glasses.sent).toHaveLength(0);
    judge.setSettings({ glasses: true }, "me");
    glasses.live = false;
    clock.t = T0 + LIMIT_MS + 1;
    await judge.handle("g2", say(LIMIT_MS + 1, "금요일까지 보고서 내기로 했어"));
    expect(repo.listSuggestions().map((s) => s.shown)).toEqual(["offline", "off"]);
    expect(repo.listAudit().find((a) => a.action === "g2.hints_settings")).toMatchObject({ actor: "me", detail: { glasses: true, intervalMin: 0 } });
  });

  it("안경에서 눌러 담기: 띄운 그 기기에서 1분 안에 한 번만", async () => {
    const { repo, clock, judge, say } = setup();
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    const [s] = repo.listSuggestions();
    expect(judge.accept(s!.id, "다른기기")).toBe(false);
    clock.t = T0 + 5000;
    expect(judge.accept(s!.id, "g2")).toBe(true);
    expect(judge.accept(s!.id, "g2")).toBe(false);
    expect(repo.getSuggestion(s!.id)!.acceptedAt).toBe(iso(5000));
    expect(repo.listAudit()[0]).toMatchObject({ actor: "g2:g2", action: "g2.hint_accepted", target: String(s!.id) });
    // 늦게 온 누름·안경에 안 띄운 것은 받지 않는다
    const late = addHint(repo, 0);
    repo.markSuggestionShown(late.id, "glasses", iso(0));
    clock.t = T0 + ACCEPT_MS + 1;
    expect(judge.accept(late.id, "g2")).toBe(false);
    const off = addHint(repo, ACCEPT_MS);
    repo.markSuggestionShown(off.id, "off", null);
    expect(judge.accept(off.id, "g2")).toBe(false);
  });
});

describe("힌트 — 나중에 점수(잘했다/보통/못했다)", () => {
  it("여러 개를 한꺼번에 매기고, 다시 매기거나 지울 수 있다. 안 매긴 것도 그대로 둔다", () => {
    const { repo, judge } = setup();
    const ids = [0, 1, 2, 3].map((i) => addHint(repo, i * 1000).id);
    expect(judge.score([ids[0]!, ids[1]!, 9999], "good", "me")).toBe(2);
    expect(judge.score([ids[2]!], "bad", "me")).toBe(1);
    expect(judge.score([ids[1]!], "ok", "me")).toBe(1);
    expect(repo.listSuggestions().map((s) => s.score)).toEqual([null, "bad", "ok", "good"]);
    expect(judge.list({ score: "none" }).map((s) => s.id)).toEqual([ids[3]]);
    expect(judge.score([ids[2]!], null, "me")).toBe(1);
    expect(repo.getSuggestion(ids[2]!)).toMatchObject({ score: null, scoredAt: null });
    expect(repo.listAudit()[0]).toMatchObject({ action: "g2.hints_scored", detail: { score: null, count: 1 } });
  });

  it("점수별 예시: 점수마다 최근 것 먼저 per 개", () => {
    const { repo, judge } = setup();
    const ids = [0, 1, 2, 3, 4].map((i) => addHint(repo, i * 1000, `할 일 ${i}`).id);
    judge.score([ids[0]!, ids[1]!, ids[2]!], "bad", "me");
    judge.score([ids[3]!], "good", "me");
    const ex = judge.examples(2);
    expect(ex.bad.map((s) => s.title)).toEqual(["할 일 2", "할 일 1"]);
    expect(ex.good.map((s) => s.title)).toEqual(["할 일 3"]);
    expect(ex.ok).toEqual([]);
  });

  it("점수를 아무리 매겨도 판단 기준(규칙·모델 지시·확신 기준·빈도)은 저절로 바뀌지 않는다", async () => {
    const { repo, clock, prompts, judge, say } = setup();
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    const before = { prompt: prompts[0], settings: judge.settings() };
    judge.score(
      repo.listSuggestions().map((s) => s.id),
      "bad",
      "me",
    );
    for (let i = 0; i < 40; i++) judge.score([addHint(repo, -i * 1000).id], "bad", "me");
    // 같은 문장이라 중복 막기(10분) 뒤에
    clock.t = T0 + DUP_MS + 1;
    const seg = say(DUP_MS + 1, "목요일까지 시안 보내기로 했어");
    await judge.handle("g2", seg);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]!.replace(/\[[^\]]*\]/g, "")).toBe(before.prompt!.replace(/\[[^\]]*\]/g, ""));
    expect(judge.settings()).toEqual(before.settings);
    expect(repo.listSuggestions({ limit: 1 })[0]).toMatchObject({ title: "시안 보내기", shown: "glasses" });
    expect(suggestPrompt([], seg)).toContain("JSON 한 줄로만 답한다");
  });
});

describe("힌트 — 보관 기한과 기간별 집계", () => {
  it("점수 없는 기록도 점수를 매겼거나 담은 기록도 30일 뒤 지운다(2026-10-26 7일 → 30일) — 셈은 날짜별로 이어 간다", () => {
    expect(KEEP_MS).toBe(30 * 86_400_000);
    expect(KEEP_MS).toBe(KEEP_SCORED_MS);
    const { repo, clock, judge } = setup();
    const bare = addHint(repo, 0, "안 매김");
    const scored = addHint(repo, 1000, "매김");
    const accepted = addHint(repo, 2000, "담음");
    judge.score([scored.id], "good", "me");
    repo.markSuggestionShown(accepted.id, "glasses", iso(2000));
    clock.t = T0 + 3000;
    expect(judge.accept(accepted.id, "g2")).toBe(true);

    clock.t = T0 + KEEP_MS - 1;
    expect(judge.sweep()).toBe(0);
    clock.t = T0 + KEEP_MS + 500;
    expect(judge.sweep()).toBe(1);
    expect(repo.listSuggestions().map((s) => s.title)).toEqual(["담음", "매김"]);
    // 지운 것도 그날 셈에 남는다(점수 없는 것은 30일째 가장 먼저 — 만든 시각 순)
    expect(judge.stats({ by: "day", from: "2026-10-20", to: "2026-10-20" }).total).toMatchObject({ total: 3, good: 1, unscored: 2, shown: 1, accepted: 1 });

    clock.t = T0 + KEEP_SCORED_MS - 1;
    expect(judge.sweep()).toBe(0);
    clock.t = T0 + KEEP_SCORED_MS + 3000;
    expect(judge.sweep()).toBe(2);
    expect(repo.listSuggestions()).toEqual([]);
    expect(judge.stats({ by: "day", from: "2026-10-20", to: "2026-10-20" }).total).toMatchObject({ total: 3, good: 1, ok: 0, bad: 0, unscored: 2 });
    expect(repo.listAudit()[0]).toMatchObject({ action: "g2.suggestions_expired", detail: { count: 2 } });
    // kv 에는 수만(글 없음)
    expect(repo.getKv("g2.hints.tally")).not.toContain("매김");
  });

  it("기간별: 날(최근 14일)·주(월요일 시작, 최근 8주)로 잘했다/보통/못했다/안 매김 수", () => {
    const { repo, clock, judge } = setup();
    const day = 86_400_000;
    // 10-20(화) 둘, 10-19(월) 하나, 10-18(일) 하나 — 10-18 은 지난주
    const a = addHint(repo, 0);
    const b = addHint(repo, 1000);
    const c = addHint(repo, -day);
    const d = addHint(repo, -2 * day);
    judge.score([a.id], "good", "me");
    judge.score([b.id, c.id], "ok", "me");
    judge.score([d.id], "bad", "me");
    clock.t = T0 + 1000;
    const byDay = judge.stats({ by: "day" });
    expect(byDay.buckets).toHaveLength(14);
    expect(byDay.to).toBe("2026-10-20");
    expect(byDay.buckets.at(-1)).toMatchObject({ start: "2026-10-20", end: "2026-10-20", total: 2, good: 1, ok: 1 });
    expect(byDay.buckets.at(-3)).toMatchObject({ start: "2026-10-18", bad: 1 });
    const byWeek = judge.stats();
    expect(byWeek.by).toBe("week");
    expect(byWeek.buckets).toHaveLength(8);
    expect(byWeek.buckets.at(-1)).toMatchObject({ start: "2026-10-19", end: "2026-10-20", total: 3, good: 1, ok: 2, bad: 0 });
    expect(byWeek.buckets.at(-2)).toMatchObject({ start: "2026-10-12", end: "2026-10-18", total: 1, bad: 1 });
    expect(byWeek.total).toMatchObject({ total: 4, good: 1, ok: 2, bad: 1, unscored: 0 });
  });
});

describe("DB v11 — 1단계 들은 제안 표를 넓힘", () => {
  it("맞음 → 잘했다, 틀림 → 못했다로 옮기고, 장면은 commitment·안경 표시는 off", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(MIGRATIONS.slice(0, 10).join("\n"));
    db.exec("PRAGMA user_version = 10");
    const ins = db.prepare(
      `INSERT INTO listen_suggestions (device_id, conversation_id, segment_id, kind, title, due, due_time, confidence, quote, rule, said_at, created_at, lag_ms, label, labeled_at)
       VALUES ('g2', 1, 1, 'task', ?, NULL, NULL, 0.8, '인용', 'v1:deadline', ?, ?, 900, ?, ?)`,
    );
    ins.run("맞음", iso(0), iso(0), "right", iso(10));
    ins.run("틀림", iso(1), iso(1), "wrong", iso(11));
    ins.run("없음", iso(2), iso(2), null, null);
    migrate(db);
    const repo = new Repo(db);
    expect(repo.listSuggestions().map((s) => [s.title, s.scene, s.shown, s.score, s.scoredAt])).toEqual([
      ["없음", "commitment", "off", null, null],
      ["틀림", "commitment", "off", "bad", iso(11)],
      ["맞음", "commitment", "off", "good", iso(10)],
    ]);
    // 새 줄은 이어진 번호로
    expect(addHint(repo, 5).id).toBe(4);
  });
});

describe("모델 답 읽기", () => {
  it("코드 울타리·앞뒤 말 허용, 날짜·시각 모양이 틀리면 null, 확신은 0~1", () => {
    expect(parseSuggest('```json\n{"kind":"event","title":"미팅","due":"2026-10-27","time":"15:00","quote":"q","confidence":0.7}\n```')).toEqual({
      kind: "event", title: "미팅", due: "2026-10-27", time: "15:00", quote: "q", confidence: 0.7,
    });
    expect(parseSuggest('판단: {"kind":"task","title":"x","due":"목요일","time":"3시","confidence":"2"}')).toMatchObject({ due: null, time: null, confidence: 1 });
    expect(parseSuggest('{"kind":"maybe"}')).toBeNull();
    expect(parseSuggest("잘 모르겠습니다")).toBeNull();
  });
});

describe("궁금증 답 — 혼잣말 궁금증에 일반 지식으로 한두 줄", () => {
  const CURIOUS = '{"kind": "answer", "question": "광합성 뜻", "answer": "식물이 빛으로 양분을 만드는 일", "confidence": 0.95}';
  /** 묻는 글로 장면을 가려 답하는 모의 모델 */
  const byScene = (curious: string) => (p: string) => (p.includes("<question>") ? curious : ANSWER);

  it("규칙에 걸린 물음만 묻고, 답을 저장해 안경에 띄운다(장면·물음 문장·답)", async () => {
    const { repo, prompts, skipped, judge, say, glasses } = setup(byScene(CURIOUS));
    await judge.handle("g2", say(-2000, "오늘 날씨 진짜 좋다"));
    await judge.handle("g2", say(-1000, "오늘 뭐 먹을까?"));
    expect(prompts).toHaveLength(0);

    await judge.handle("g2", say(0, "아 그 광합성이 뭐더라? 학교에서 배웠는데."));
    expect(prompts).toHaveLength(1);
    expect(skipped).toEqual([]);
    const [s] = repo.listSuggestions();
    expect(s).toMatchObject({
      scene: "curious",
      kind: "answer",
      title: "식물이 빛으로 양분을 만드는 일",
      quote: "아 그 광합성이 뭐더라?",
      due: null,
      confidence: 0.95,
      rule: "q3:recall+term",
      shown: "glasses",
    });
    expect(glasses.sent.map((x) => [x.scene, x.title])).toEqual([["curious", "식물이 빛으로 양분을 만드는 일"]]);
    expect(repo.listAudit()[0]).toMatchObject({ action: "g2.suggestion_created", detail: { scene: "curious", kind: "answer" } });
    expect(JSON.stringify(repo.listAudit())).not.toContain("광합성");
  });

  it("「내 일」 혼잣말 물음(kind mine)은 내 기록 찾기로 답을 받아 띄우고(늦음 75초 한도), 못 찾거나 찾기가 없으면 안 띄운다(11-04)", async () => {
    const MINE = '{"kind": "mine", "question": "마지막 미용실 간 날", "answer": "", "confidence": 0.9}';
    const asked: [string, string][] = [];
    const clock0 = { t: T0 };
    const { repo, clock, skipped, judge, say, glasses } = setup(byScene(MINE), {
      // 찾는 데 50초 걸려도(늦음 한도 75초) 띄운다
      mine: async (_d, q, c) => (asked.push([q, c]), (clock0.t = clock.t = T0 + 50_000), q.includes("미용실") ? "마지막 미용실 10/16(금) · 18일 전" : null),
    });
    say(-5000, "머리가 많이 길었네");
    await judge.handle("g2", say(0, "미용실 간 지 얼마나 됐지?"));
    expect(asked[0]![0]).toBe("마지막 미용실 간 날");
    expect(asked[0]![1]).toContain("머리가 많이 길었네");
    expect(repo.listSuggestions()[0]).toMatchObject({ scene: "curious", kind: "mine", title: "마지막 미용실 10/16(금) · 18일 전", shown: "glasses" });
    expect(glasses.sent).toHaveLength(1);
    // 찾기가 없는 판단기면 지금처럼 버림
    const plain = setup(byScene(MINE));
    await plain.judge.handle("g2", plain.say(0, "그거 얼마에 팔았더라"));
    expect(plain.skipped).toEqual(["unknown"]);
    expect(skipped).toEqual([]);
  });

  it("밖으로: 앞 60초 + 물음 문장까지만(받아쓴 덩어리의 물음 뒤 말·60초 전 말은 안 보냄)", async () => {
    const { prompts, judge, say } = setup(byScene(CURIOUS));
    say(-90_000, "구십초전 문장");
    say(-10_000, "십초전 문장");
    await judge.handle("g2", say(0, "음. 광합성이 뭐더라? 물음뒤 문장."));
    const p = prompts[0]!;
    expect(p).toContain("<question>");
    expect(p).toContain("십초전 문장");
    expect(p).toContain("음. 광합성이 뭐더라?");
    expect(p).not.toContain("구십초전 문장");
    expect(p).not.toContain("물음뒤 문장");
  });

  it("모르거나(unknown)·대상 아님(none)·확신 낮음·엉뚱한 답·실패면 저장도 표시도 안 한다(지어내기 금지)", async () => {
    const answers = [
      '{"kind": "unknown", "question": "그 사람 이름", "answer": "", "confidence": 0.2}',
      '{"kind": "none", "question": "", "answer": "", "confidence": 0.9}',
      '{"kind": "answer", "question": "뜻", "answer": "아마 이런 뜻", "confidence": 0.6}',
      '{"kind": "answer", "question": "뜻", "answer": "", "confidence": 0.9}',
      "모르겠어요",
      new Error("시간 초과"),
    ];
    const { repo, clock, skipped, judge, say, glasses } = setup(() => {
      const a = answers.shift()!;
      if (a instanceof Error) throw a;
      return a;
    });
    const texts = ["그 사람 누구였더라", "왜 이렇게 뜨지?", "MCP가 뭔데", "광합성이 뭐더라", "아 그 단어가 뭐였지?", "그 영화 이름이 뭐였지?"];
    for (let i = 0; i < texts.length; i++) {
      clock.t = T0 + i * 1000;
      await judge.handle("g2", say(i * 1000, texts[i]!));
    }
    expect(skipped).toEqual(["unknown", "none", "low", "unknown", "error", "error"]);
    expect(repo.listSuggestions()).toHaveLength(0);
    expect(glasses.sent).toHaveLength(0);
  });

  it("말 끝에서 30초 넘게 늦은 답은 띄우지 않는다(묻기 전이면 묻지도 않음)", async () => {
    const box: { clock?: { t: number } } = {};
    const { repo, prompts, skipped, judge, say, clock, glasses } = setup(() => {
      box.clock!.t += LATE_MS;
      return CURIOUS;
    });
    box.clock = clock;
    await judge.handle("g2", say(-2000, "광합성이 뭐더라"));
    expect(glasses.sent).toHaveLength(0);
    expect(repo.listSuggestions()).toEqual([expect.objectContaining({ scene: "curious", shown: "late", shownAt: null })]);

    clock.t += LATE_MS + 1000;
    await judge.handle("g2", say(clock.t - T0 - LATE_MS - 1000, "MCP가 뭔데"));
    expect(prompts).toHaveLength(1);
    expect(skipped).toEqual(["late"]);
  });

  it("전체 '안경에 띄우기'를 끄면 기록만", async () => {
    const { repo, judge, say, glasses } = setup(byScene(CURIOUS));
    judge.setSettings({ glasses: false }, "me");
    await judge.handle("g2", say(0, "MCP가 뭔데"));
    expect(repo.listSuggestions()[0]).toMatchObject({ scene: "curious", shown: "off" });
    expect(glasses.sent).toHaveLength(0);
    expect(judge.settings()).toEqual({ glasses: false, intervalMin: 0, showSec: 10 });
  });

  it("운영 장면(2026-10-27): 할 일·일정 제안(약속·기한)은 판단하지 않고(모델 안 부름·기록 없음), 궁금증 답만. 저장된 옛 장면 설정은 무시", async () => {
    const { repo, clock, prompts, skipped, judge, say, glasses } = setup(byScene(CURIOUS), { defaults: true });
    expect(LIVE_SCENES).toEqual(["curious"]);
    // 예전에 저장한 장면 켬/끔이 남아 있어도 설정에 안 나오고 판단에도 안 쓴다
    repo.setKv("g2.hints", JSON.stringify({ scenes: { commitment: true, curious: false } }));
    expect(judge.settings()).toEqual({ glasses: true, intervalMin: 0, showSec: 10 });
    await judge.handle("g2", say(0, "목요일까지 시안 보내기로 했어"));
    await judge.handle("g2", say(500, "네, 교환해 드릴게요."));
    expect(prompts).toHaveLength(0);
    expect(glasses.sent).toHaveLength(0);
    expect(repo.listSuggestions()).toHaveLength(0);
    expect(skipped).toEqual([]);
    clock.t = T0 + 1000;
    await judge.handle("g2", say(1000, "광합성이 뭐더라"));
    expect(prompts).toHaveLength(1);
    expect(repo.listSuggestions().map((s) => s.scene)).toEqual(["curious"]);
  });

  it("약속·기한 규칙에도 걸리면 약속 장면으로 한 번만 판단한다", async () => {
    const { prompts, judge, say } = setup(byScene(CURIOUS));
    await judge.handle("g2", say(0, "무슨 날에 같이 하기로 했는데 뭐였지?"));
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain("<question>");
  });

  it("같은 물음 중복·판단 폭주 막기는 장면을 가리지 않고 기기마다 한 셈", async () => {
    const { clock, prompts, skipped, judge, say } = setup(byScene(CURIOUS));
    await judge.handle("g2", say(0, "광합성이 뭐더라?"));
    clock.t = T0 + 5000;
    await judge.handle("g2", say(5000, "광합성이 뭐더라"));
    expect(skipped).toEqual(["dup"]);
    for (let i = 1; i < JUDGE_BURST.max; i++) {
      clock.t = T0 + 6000 + i * 1000;
      await judge.handle("g2", say(6000 + i * 1000, i % 2 ? `${i}번 낱말이 뭐더라` : `${i}일까지 보내기로 했어`));
    }
    expect(prompts).toHaveLength(JUDGE_BURST.max);
    clock.t = T0 + 60_000;
    await judge.handle("g2", say(60_000, "마지막 낱말이 뭐더라"));
    expect(skipped.at(-1)).toBe("burst");
    expect(prompts).toHaveLength(JUDGE_BURST.max);
  });

  it("점수를 장면별로 매기고 셀 수 있다", async () => {
    const { repo, clock, judge, say } = setup(byScene(CURIOUS));
    await judge.handle("g2", say(0, "광합성이 뭐더라"));
    clock.t = T0 + 1000;
    await judge.handle("g2", say(1000, "목요일까지 시안 보내기로 했어"));
    const curious = repo.listSuggestions({ scene: "curious" });
    expect(curious).toHaveLength(1);
    expect(judge.score([curious[0]!.id], "good", "me")).toBe(1);
    expect(judge.stats({ by: "day", scene: "curious" }).total).toMatchObject({ total: 1, good: 1, shown: 1 });
    expect(judge.stats({ by: "day", scene: "commitment" }).total).toMatchObject({ total: 1, good: 0, unscored: 1 });
    expect(judge.examples(5, "curious").good.map((h) => h.quote)).toEqual(["광합성이 뭐더라"]);
  });

  it("답 읽기·길이 맞추기·카드 시간", () => {
    expect(parseCurious('```json\n{"kind":"answer","question":"q","answer":"짧은 답","confidence":"0.9"}\n```')).toEqual({
      kind: "answer",
      question: "q",
      answer: "짧은 답",
      confidence: 0.9,
    });
    expect(parseCurious('{"kind":"maybe"}')).toBeNull();
    expect(parseCurious("몰라")).toBeNull();
    const long = "첫 문장은 이렇게 짧다. 두 번째 문장은 안경 두 줄을 넘길 만큼 아주 길게 이어지는 설명이라서 잘려야 한다.";
    expect(clipAnswer(long)).toBe("첫 문장은 이렇게 짧다.");
    const run = "가".repeat(80);
    expect(clipAnswer(run)).toHaveLength(ANSWER_MAX);
    expect(clipAnswer(run).endsWith("…")).toBe(true);
    expect(hintShowMs({ showSec: SHOW_SEC })).toBe(10_000);
    expect(normalizeHintSettings({ showSec: 1 }).showSec).toBe(3);
    expect(normalizeHintSettings({ showSec: 15.4 }).showSec).toBe(15);
    expect(normalizeHintSettings({ showSec: 999 }).showSec).toBe(60);
    // 예전에 저장된 설정(showSec 없음)은 기본 10초
    expect(normalizeHintSettings({ glasses: true, intervalMin: 0 }, { glasses: true, intervalMin: 0 } as never).showSec).toBe(10);
    const seg = { id: 1, conversationId: 1, startAt: iso(0), endAt: iso(0), text: "광합성이 뭐더라", speaker: "1", stream: 1, lang: "ko" };
    const p = curiousPrompt([], seg);
    expect(p).toContain("실시간 정보");
    expect(p).toContain("남에게 묻거나");
  });

  it("점수를 매겨도 궁금증 판단 규칙·지시는 그대로", async () => {
    const { repo, clock, prompts, judge, say } = setup(byScene(CURIOUS));
    await judge.handle("g2", say(0, "광합성이 뭐더라"));
    judge.score(repo.listSuggestions().map((s) => s.id), "bad", "me");
    clock.t = T0 + DUP_MS + 1000;
    await judge.handle("g2", say(DUP_MS + 1000, "광합성이 뭐더라"));
    expect(prompts).toHaveLength(2);
    expect(prompts[1]!.replace(/\[[^\]]*\]/g, "")).toBe(prompts[0]!.replace(/\[[^\]]*\]/g, ""));
  });
});

describe("일정 확인 — 날짜·시각 말에 받아 둔 일정을 모델 없이 바로", () => {
  // T0 = 2026-10-20(화) 15:00 KST. 가짜 일정: 목 10/22 14:00 치과
  const CAL = [{ summary: "치과", start: { dateTime: "2026-10-22T14:00:00+09:00" }, end: { dateTime: "2026-10-22T15:00:00+09:00" } }];
  function setupCal(o: { ask?: null; cal?: () => { items: typeof CAL; at: number } | null; accepts?: boolean; allScenes?: boolean } = {}) {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const skipped: [SkipReason, string][] = [];
    const glasses = { live: true, sent: [] as ListenSuggestion[] };
    let asked = 0;
    const judge = new SuggestionJudge({
      repo,
      now: () => clock.t,
      // 모델은 끝나지 않는다 — 일정 확인이 모델 줄을 기다리지 않는지 보려고
      ask: o.ask === null ? null : () => (asked++, new Promise<string>(() => {})),
      show: (s) => glasses.live && (glasses.sent.push(s), true),
      onSkipped: (r, rule) => skipped.push([r, rule]),
      calendar: o.cal ?? (() => ({ items: CAL, at: clock.t })),
      accepts: () => o.accepts ?? true,
      ...(o.allScenes ? { scenes: ALL_SCENES } : {}),
    });
    const conv = repo.createConversation("g2", iso(-120_000));
    const say = (endMs: number, text: string): ListenSegment =>
      repo.addSegment(conv.id, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
    return { repo, clock, skipped, glasses, judge, say, asked: () => asked };
  }

  it("확정 자막을 받은 그 자리에서(기다림 없이) 안경에 보내고 기록한다 — 모델이 끝나지 않아도", async () => {
    const { repo, glasses, judge, say, asked } = setupCal({ allScenes: true });
    // await 하지 않는다: handle 이 돌아온 바로 뒤에 이미 안경에 가 있어야 한다
    void judge.handle("g2", say(0, "목요일 2시 반까지 시안 보내기로 했어."));
    expect(glasses.sent).toHaveLength(1);
    expect(glasses.sent[0]).toMatchObject({ scene: "schedule", kind: "busy", title: "목 10/22 14:30에 14:00 치과 일정이 겹칩니다.", due: "2026-10-22", dueTime: "14:30" });
    expect(asked()).toBe(0); // 모델은 아직 불리지도 않았다(약속·기한 장면은 따로 줄에)
    expect(repo.listSuggestions({ scene: "schedule" })).toEqual([
      expect.objectContaining({ scene: "schedule", confidence: null, quote: "목요일 2시 반까지 시안 보내기로 했어.", rule: "s2:weekday+time", shown: "glasses" }),
    ]);
    await new Promise((r) => setTimeout(r, 0));
    expect(asked()).toBe(1); // 약속·기한 판단은 그 뒤 모델 줄에서(이 시험에선 끝나지 않음)
  });

  it("모델이 없어도(ask 없음) 일정 확인은 돈다, 안경을 꺼 두면 기록만", () => {
    const { repo, glasses, judge, say } = setupCal({ ask: null });
    void judge.handle("g2", say(0, "내일 오후에 갈게"));
    expect(glasses.sent.map((s) => s.title)).toEqual(["수 10/21 오후는 비어 있습니다."]);
    judge.setSettings({ glasses: false }, "me");
    void judge.handle("g2", say(1000, "모레 2시는?"));
    expect(glasses.sent).toHaveLength(1);
    expect(repo.listSuggestions({ scene: "schedule" })[0]).toMatchObject({ title: "목 10/22 14:00에 14:00 치과 일정이 겹칩니다.", shown: "off" });
  });

  it("앞으로 날짜·시간을 정하거나 묻는 말일 때만(운영 기록의 엉뚱한 걸림 빼기)", () => {
    const { skipped, glasses, judge, say, clock } = setupCal({ ask: null });
    // 운영 10-26~10-27 에 걸렸던 말: 지난 일·약속 아닌 미래
    for (const t of ["그래가지고 일요일에 대기를 하다가 너무 잠이 와서 이제 한 4시쯤에 이제 잠을 잤는", "이 종목 몇 점, 내일 오를 거 같은 종목."]) void judge.handle("g2", say(0, t));
    expect(glasses.sent).toHaveLength(0);
    expect(skipped.map(([r]) => r)).toEqual(["notplan", "notplan"]);
    // 약속·물음은 그대로
    const ok = ["내일 오후에 갈게", "목요일 3시 어때?", "금요일 점심에 볼까", "일요일 시간 돼요?", "토요일에 보기로 했어"];
    for (const [i, t] of ok.entries()) {
      clock.t = T0 + (i + 1) * CARD_GAP_MS;
      void judge.handle("g2", say((i + 1) * CARD_GAP_MS, t));
    }
    expect(glasses.sent).toHaveLength(ok.length);
    expect(planLike("어제 회의 어땠어?")).toBe(true); // 물음 뒤 과거는 보지 않음 — 날짜가 지난 날이면 앞 단계(past)에서 빠진다
    expect(planLike("수요일에 갔었어")).toBe(false);
  });

  it("새 장면 모듈(HintSource): 머리글·같은 key 30분·카드 간격 15초는 줄 세워 차례로·오류·늦음", async () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: ListenSuggestion[] = [];
    const skipped: SkipReason[] = [];
    let n = 0;
    const src: HintSource = {
      scene: "keypoint",
      head: "요점",
      onSegment: async (ctx, seg) => {
        if (seg.text.includes("오류")) throw new Error("x");
        if (seg.text.includes("없음")) return null;
        expect(ctx.recent(60_000).at(-1)!.id).toBe(seg.id);
        return { title: `요점 ${seg.text}`, quote: seg.text, rule: "k1", kind: "point", key: seg.text.includes("같은") ? "same" : `k${++n}` };
      },
    };
    const timers: number[] = [];
    const judge = new SuggestionJudge({ repo, ask: null, now: () => clock.t, show: (s) => (sent.push(s), true), onSkipped: (r) => skipped.push(r), sources: [src], setTimer: (_f, ms) => timers.push(ms) });
    expect(judge.headOf("keypoint")).toBe("요점");
    expect(judge.headOf("curious")).toBe("궁금증 답");
    expect(judge.headOf("모름")).toBeUndefined();
    const conv = repo.createConversation("g2", iso(-120_000));
    const say = (endMs: number, text: string) => repo.addSegment(conv.id, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
    await judge.handle("g2", say(0, "같은 것 하나"));
    expect(sent.map((s) => [s.scene, s.title])).toEqual([["keypoint", "요점 같은 것 하나"]]);
    // 15초 안 새 카드는 버리지 않고 줄 세운다(기록은 띄울 때 — 11-05), 간격이 끝나는 때에 깨어난다
    clock.t = T0 + 5000;
    await judge.handle("g2", say(5000, "다른 것"));
    expect(skipped).toEqual([]);
    expect(repo.listSuggestions()).toHaveLength(1);
    expect(judge.waitingCount("g2")).toBe(1);
    expect(timers).toEqual([CARD_GAP_MS - 5000 + 50]);
    // 간격이 끝나면 줄 맨 앞을 띄운다(기다린 시간은 늦음으로 안 침)
    clock.t = T0 + CARD_GAP_MS + 5000;
    judge.drain("g2");
    expect(sent.at(-1)!.title).toBe("요점 다른 것");
    expect(judge.waitingCount("g2")).toBe(0);
    // 같은 key 는 30분 안 다시 안 띄움
    clock.t = T0 + 2 * CARD_GAP_MS + 5000;
    await judge.handle("g2", say(2 * CARD_GAP_MS + 5000, "같은 것 둘"));
    expect(skipped.at(-1)).toBe("dup");
    await judge.handle("g2", say(2 * CARD_GAP_MS + 5000, "오류"));
    expect(skipped.at(-1)).toBe("error");
    await judge.handle("g2", say(2 * CARD_GAP_MS + 5000, "없음"));
    expect(skipped).toHaveLength(2);
    // 말 끝 30초 넘으면 모듈을 부르지도 않음
    await judge.handle("g2", say(0, "늦은 것"));
    expect(skipped.at(-1)).toBe("late");
    await judge.handle("g2", say(2 * CARD_GAP_MS + 5000, "새 것"));
    expect(sent.map((s) => s.title)).toEqual(["요점 같은 것 하나", "요점 다른 것", "요점 새 것"]);
  });

  it("띄우는 방식(11-05): 보통 힌트는 개수 제한 없이 온 차례로 15초마다 하나씩, 우선 장면은 바로(줄은 그 뒤로 밀림), 줄의 같은 글은 하나로, 보임 시간은 길이·우선에 맞춤", async () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: ListenSuggestion[] = [];
    const timers: { f: () => void; at: number }[] = [];
    const src = (scene: string, priority = false): HintSource => ({ scene, head: scene, priority, parallel: true, onSegment: async (_c, seg) => ({ title: `${scene} ${seg.text}`, quote: seg.text, rule: "t", kind: "x", key: `${scene}${seg.id}` }) });
    const judge = new SuggestionJudge({ repo, ask: null, now: () => clock.t, show: (s) => (sent.push(s), true), setTimer: (f, ms) => timers.push({ f, at: clock.t + ms }), sources: [src("keypoint")] });
    const conv = repo.createConversation("g2", iso(-120_000));
    const say = (endMs: number, text: string) => repo.addSegment(conv.id, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
    // 1초마다 10개가 몰려도 버리지 않는다: 첫 것은 바로, 나머지 9개는 줄
    for (let i = 0; i < 10; i++) {
      clock.t = T0 + i * 1000;
      await judge.handle("g2", say(i * 1000, `말 ${i}`));
    }
    expect(sent.map((s) => s.title)).toEqual(["keypoint 말 0"]);
    expect(judge.waitingCount("g2")).toBe(9);
    // 우선 장면(「오토야」 답)은 줄을 건너뛰어 바로 — 줄은 그 카드 간격 뒤로
    clock.t = T0 + 12_000;
    expect(judge.offer("g2", "otto", { title: "오토 답", quote: "", rule: "m1", kind: "answer", key: "m" }, iso(12_000), { force: true })).toBe("ok");
    expect(sent.at(-1)!.title).toBe("오토 답");
    // 줄에 있는 것과 같은 글은 하나로(노래 같은 offer 도 줄 끝에)
    expect(judge.offer("g2", "song", { title: "keypoint 말 3", quote: "", rule: "a", kind: "song", key: "s1" }, iso(12_000), { noLimit: true })).toBe("ok");
    expect(judge.offer("g2", "song", { title: "노래 하나", quote: "", rule: "a", kind: "song", key: "s2" }, iso(12_000), { noLimit: true })).toBe("ok");
    expect(judge.waitingCount("g2")).toBe(10);
    // 타이머를 시각 차례로 돌리면 15초마다 하나씩, 온 차례대로 모두 뜬다
    const shownAt: number[] = [];
    while (timers.length) {
      timers.sort((a, b) => a.at - b.at);
      const x = timers.shift()!;
      clock.t = Math.max(clock.t, x.at);
      const n = sent.length;
      x.f();
      if (sent.length > n) shownAt.push(clock.t);
    }
    expect(sent.slice(2).map((s) => s.title)).toEqual([...Array.from({ length: 9 }, (_, i) => `keypoint 말 ${i + 1}`), "노래 하나"]);
    expect(shownAt[0]).toBe(T0 + 12_000 + CARD_GAP_MS + 50);
    for (let i = 1; i < shownAt.length; i++) expect(shownAt[i]! - shownAt[i - 1]!).toBe(CARD_GAP_MS + 50);
    // 오래 기다린 것도 「늦음」이 아니라 안경에
    expect(repo.listSuggestions().filter((s) => s.shown !== "glasses")).toHaveLength(0);
    judge.close();
    const st = { showSec: 10 };
    expect(showMsFor(st, { scene: "keypoint", title: "짧은 요점" })).toBe(6000);
    expect(showMsFor(st, { scene: "keypoint", title: "가".repeat(40) })).toBe(10_000);
    expect(showMsFor(st, { scene: "command", title: "짧음" })).toBe(15_000);
  });

  it("문장 없는 장면(offer — 음악 찾기): 머리글 「노래」, 대화·문장 번호 없이 저장·안경, 같은 key 30분·카드 간격은 줄·늦음", () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: ListenSuggestion[] = [];
    const skipped: SkipReason[] = [];
    const judge = new SuggestionJudge({ repo, ask: null, now: () => clock.t, show: (s) => (sent.push(s), true), onSkipped: (r) => skipped.push(r), setTimer: () => 0 });
    expect(judge.headOf("song")).toBe("노래");
    const d = (t: string) => ({ title: t, quote: "AudD · https://lis.tn/x", rule: "audd1", kind: "song", key: t });
    expect(judge.offer("g2", "song", d("아이유 — 밤편지"), iso(-3000))).toBe("ok");
    expect(sent.map((s) => [s.scene, s.title, s.conversationId, s.segmentId, s.lagMs])).toEqual([["song", "아이유 — 밤편지", null, null, 3000]]);
    clock.t = T0 + 5000;
    // 카드 간격 안: 버리지 않고 줄(11-05)
    expect(judge.offer("g2", "song", d("뉴진스 — Ditto"), iso(5000))).toBe("ok");
    expect(judge.freeAt("g2")).toBe(T0 + CARD_GAP_MS);
    expect(skipped).toEqual([]);
    expect(judge.waitingCount("g2")).toBe(1);
    clock.t = T0 + CARD_GAP_MS + 5000;
    expect(judge.offer("g2", "song", d("아이유 — 밤편지"), iso(CARD_GAP_MS))).toBe("dup");
    expect(skipped.at(-1)).toBe("dup");
    // 소리가 끝난 지 30초 넘었으면 줄 세우지 않고 기록만(안경엔 늦음)
    expect(judge.offer("g2", "song", d("BTS — Dynamite"), iso(CARD_GAP_MS + 5000 - LATE_MS - 1000))).toBe("ok");
    expect(repo.listSuggestions().map((s) => [s.title, s.shown])).toEqual([
      ["BTS — Dynamite", "late"],
      ["아이유 — 밤편지", "glasses"],
    ]);
    // 빈도 설정(분당 하나)이 있어도 noLimit 이면 띄운다
    judge.setSettings({ glasses: true, intervalMin: 10, showSec: 10 }, "me");
    clock.t += CARD_GAP_MS;
    expect(judge.offer("g2", "song", d("이적 — 거짓말"), iso(CARD_GAP_MS * 2))).toBe("limit");
    expect(judge.offer("g2", "song", d("이적 — 거짓말"), iso(CARD_GAP_MS * 2), { noLimit: true })).toBe("ok");
  });

  it("장면별 늦음 한도(lateMs)와 줄 안 세우기(parallel)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: ListenSuggestion[] = [];
    let release: () => void = () => {};
    const calls: string[] = [];
    const slow: HintSource = {
      scene: "info",
      head: "찾아봄",
      lateMs: 75_000,
      parallel: true,
      onSegment: async (_ctx, seg) => {
        calls.push(seg.text);
        if (seg.text === "첫") await new Promise<void>((r) => (release = r));
        return seg.text === "첫" ? { title: "찾은 것", quote: seg.text, rule: "i1", kind: "web", key: "a" } : null;
      },
    };
    const judge = new SuggestionJudge({ repo, ask: null, now: () => clock.t, show: (s) => (sent.push(s), true), sources: [slow] });
    const conv = repo.createConversation("g2", iso(-120_000));
    const say = (endMs: number, text: string) => repo.addSegment(conv.id, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
    const first = judge.handle("g2", say(0, "첫"));
    // 첫 찾기가 끝나기 전에 온 문장도 바로 불린다(줄에서 기다리지 않음)
    await judge.handle("g2", say(1000, "둘"));
    expect(calls).toEqual(["첫", "둘"]);
    // 말 끝 40초 뒤 찾기가 끝나도 장면 한도(75초) 안이라 띄운다
    clock.t = T0 + 40_000;
    release();
    await first;
    expect(sent.map((s) => s.title)).toEqual(["찾은 것"]);
    expect(repo.listSuggestions()[0]).toMatchObject({ shown: "glasses" });
  });

  it("priority 장면(안경에 대고 하는 부탁)은 카드 간격·빈도 설정을 보지 않고 바로 띄운다, 아닌 장면은 막힌다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: ListenSuggestion[] = [];
    const src = (scene: string, priority: boolean): HintSource => ({
      scene,
      head: scene,
      priority,
      parallel: true,
      onSegment: async (_ctx, seg) => ({ title: `${scene} ${seg.text}`, quote: seg.text, rule: "t", kind: "x", key: `${scene}:${seg.id}` }),
    });
    const judge = new SuggestionJudge({ repo, ask: null, now: () => clock.t, show: (s) => (sent.push(s), true), sources: [src("plain", false), src("command", true)] });
    judge.setSettings({ glasses: true, intervalMin: 10, showSec: 10 }, "me");
    const conv = repo.createConversation("g2", iso(-120_000));
    const say = (endMs: number, text: string) => repo.addSegment(conv.id, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
    await judge.handle("g2", say(0, "하나"));
    clock.t = T0 + 5000;
    await judge.handle("g2", say(5000, "둘"));
    expect(sent.map((s) => s.title).sort()).toEqual(["command 둘", "command 하나", "plain 하나"]);
  });

  it("같은 날짜는 2분에 한 번", () => {
    const { clock, skipped, glasses, judge, say } = setupCal({ ask: null });
    void judge.handle("g2", say(0, "목요일 3시 어때"));
    void judge.handle("g2", say(1000, "목요일 오후 4시는 어때"));
    expect(glasses.sent).toHaveLength(1);
    expect(skipped.map(([r]) => r)).toEqual(["dup"]);
    // 다른 날짜는 앞 카드 간격(CARD_GAP_MS) 뒤 바로
    clock.t = T0 + CARD_GAP_MS;
    void judge.handle("g2", say(CARD_GAP_MS, "내일은?"));
    expect(glasses.sent).toHaveLength(2);
    clock.t = T0 + 2 * 60_000;
    void judge.handle("g2", say(2 * 60_000, "목요일 4시 어때"));
    expect(glasses.sent).toHaveLength(3);
  });

  it("지난·60일 밖·애매는 기록하지 않고, 받아 둔 일정이 없거나 옛 플러그인이면 안 띄운다", () => {
    const a = setupCal({ ask: null });
    for (const t of ["어제 갔어", "1월 26일에 보자", "화요일에 보자", "다음 주에 보자", "언제 한번 봐"]) void a.judge.handle("g2", a.say(0, t));
    expect(a.repo.listSuggestions()).toHaveLength(0);
    expect(a.skipped.map(([r]) => r)).toEqual(["past", "far", "vague"]);

    const b = setupCal({ ask: null, cal: () => null });
    void b.judge.handle("g2", b.say(0, "목요일 3시 어때"));
    expect(b.repo.listSuggestions()).toHaveLength(0);
    expect(b.skipped.map(([r]) => r)).toEqual(["nocal"]);

    const c = setupCal({ ask: null, accepts: false });
    void c.judge.handle("g2", c.say(0, "목요일 3시 어때"));
    expect(c.repo.listSuggestions()).toHaveLength(0);
    expect(c.glasses.sent).toHaveLength(0);
    expect(c.skipped.map(([r]) => r)).toEqual(["old"]);
  });

  it("일정 연결이 없으면(calendar 없음) 일정 확인을 아예 안 본다 — 예전 판과 같음", async () => {
    const { repo, prompts, judge, say } = setup();
    await judge.handle("g2", say(0, "목요일 3시 어때"));
    expect(prompts).toHaveLength(0);
    expect(repo.listSuggestions()).toHaveLength(0);
  });
});

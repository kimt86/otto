// 「지금 상황」(O-30): 가드(모름 말·부호·없는 숫자·이름), 규칙 문장, 캐시(받아 둔 것 먼저 · 1시간 · 다시 쓰기), 재료 글.
import { describe, expect, it } from "vitest";
import { BriefService, briefKey, briefPrompt, cleanBrief, koDate, REFRESH_MIN_MS, ruleBrief, type BriefMaterial } from "./brief.ts";

const NOW = Date.parse("2026-12-11T05:20:00Z"); // 한국 14:20

const MAT: BriefMaterial = {
  name: "가짜앱",
  doc: { name: "CURRENT.md", text: "## 요약\n- 1~6편 대본 승인. U42a 단위 끝.\n## 진행 중\n- 2026-12-10 영상 착수 대기\n- 가짜사용자 확인 필요", mtime: "2026-12-10T03:00:00Z" },
  sessions: [
    { name: "영상 만들기", state: "working", at: "2026-12-11T04:00:00Z", prompt: "1편 영상 뽑아 줘", last: null, task: "장면 3 그리는 중", did: null, wait: null },
    { name: "대본", state: "done", at: "2026-12-09T04:00:00Z", prompt: "6편 대본 다듬어 줘", last: "다듬었어요", task: null, did: "6편 대본을 다듬음", wait: null },
  ],
  tasks: [{ title: "참고 영상 찾기", status: "done", at: "2026-12-08T00:00:00Z" }],
  commits: [{ repo: "gajja", lines: [{ subject: "6편 대본 승인 반영", date: "2026-12-10T10:00:00+09:00" }] }],
  notes: [],
};

describe("재료 글", () => {
  it("날짜는 「12월 10일」, 사용자 이름은 「사용자」로, 재료는 <재료> 안", () => {
    const p = briefPrompt(MAT, NOW, "가짜사용자");
    expect(p).toContain("오늘: 12월 11일");
    expect(p).toContain("12월 10일 영상 착수 대기");
    expect(p).not.toContain("2026-12-10");
    expect(p).not.toContain("가짜사용자");
    expect(p).toContain("사용자 확인 필요");
    expect(p).toMatch(/^<재료>[^]*<\/재료>/);
    expect(p).toContain("마지막 지시: 1편 영상 뽑아 줘");
    expect(p).toContain("12월 10일 6편 대본 승인 반영");
  });
  it("koDate 는 한국 날짜", () => {
    expect(koDate("2026-12-10T16:00:00Z")).toBe("12월 11일");
  });
});

describe("가드(cleanBrief)", () => {
  const material = briefPrompt(MAT, NOW);
  it("좋은 글은 문장마다 한 줄로 받는다(머리표·따옴표 뗌)", () => {
    const out = cleanBrief("- 짧은 영상 시리즈를 만드는 프로젝트예요.\n6편까지 대본이 승인됐어요.\n지금은 1편 영상을 그리고 있어요.", material);
    expect(out).toEqual(["짧은 영상 시리즈를 만드는 프로젝트예요.", "6편까지 대본이 승인됐어요.", "지금은 1편 영상을 그리고 있어요."]);
  });
  it("모르겠다는 말·내부 부호·경로·해시·재료에 없는 숫자·이름이 든 문장은 버리고, 둘 아래로 남으면 null", () => {
    expect(cleanBrief("이름만 보고는 무엇을 하는 프로젝트인지 알 수 없어요.", material)).toBeNull();
    const out = cleanBrief(
      [
        "짧은 영상 시리즈를 만드는 프로젝트예요.",
        "U42a 단위를 끝냈어요.",
        "docs/plan.md 를 고쳤어요.",
        "커밋 a28a8b4 를 올렸어요.",
        "대본 9편이 남았어요.",
        "가짜사용자가 골라야 해요.",
        "지금은 1편 영상을 그리고 있어요.",
      ].join("\n"),
      material,
      "가짜사용자",
    );
    expect(out).toEqual(["짧은 영상 시리즈를 만드는 프로젝트예요.", "지금은 1편 영상을 그리고 있어요."]);
    expect(cleanBrief("짧은 영상 시리즈예요.\nO-29 결정.", material)).toBeNull();
  });
  it("한 줄에 여러 문장이면 나눈다, 다섯 문장까지", () => {
    const out = cleanBrief("영상 시리즈 프로젝트예요. 대본이 승인됐어요. 지금 1편을 그려요. 다음은 2편이에요. 영상 착수를 기다려요. 하나 더 있어요.", material);
    expect(out).toHaveLength(5);
  });
});

describe("규칙 문장(ruleBrief)", () => {
  it("사실만: 최근 3일 세션 수 · 도는 중 · 마지막 지시 · 마지막 커밋", () => {
    const r = ruleBrief(MAT, NOW);
    expect(r[0]).toBe("최근 3일 동안 세션 2개가 움직였어요.");
    expect(r).toContain("지금 도는 세션이 1개예요.");
    expect(r).toContain("마지막 지시: 「1편 영상 뽑아 줘」");
    expect(r.join(" ")).toContain("마지막 커밋(12월 10일): 「6편 대본 승인 반영」");
    expect(r.join(" ")).not.toMatch(/알 수 없|내 차례/);
  });
  it("세션이 없으면 그렇다고", () => {
    expect(ruleBrief({ ...MAT, sessions: [], commits: [], tasks: [] }, NOW)).toEqual(["아직 이 프로젝트에서 돈 세션이 없어요."]);
  });
});

describe("BriefService 캐시", () => {
  const GOOD = "짧은 영상 시리즈를 만드는 프로젝트예요.\n6편까지 대본이 승인됐어요.\n지금은 1편 영상을 그리고 있어요.";
  function setup(answer: string | null | (() => Promise<string | null>) = GOOD) {
    const kv = new Map<string, string>();
    let now = NOW;
    let asks = 0;
    const svc = new BriefService({
      getKv: (k) => kv.get(k),
      setKv: (k, v) => void kv.set(k, v),
      ask: async () => {
        asks++;
        return typeof answer === "function" ? answer() : answer;
      },
      now: () => now,
    });
    return { svc, kv, asks: () => asks, tick: (ms: number) => (now += ms) };
  }
  const mat = (m: BriefMaterial = MAT) => async () => m;
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("처음엔 규칙 문장을 바로 주고(refreshing) 뒤에서 모델 글을 받아 둔다, 그다음엔 받아 둔 것", async () => {
    const s = setup();
    const v1 = await s.svc.view("p1", mat());
    expect(v1).toMatchObject({ from: "rule", refreshing: true });
    await settle();
    const v2 = await s.svc.view("p1", mat());
    expect(v2).toMatchObject({ from: "otto", refreshing: false, sentences: GOOD.split("\n") });
    expect(s.svc.peekFirst("p1")).toBe("짧은 영상 시리즈를 만드는 프로젝트예요.");
    expect(s.asks()).toBe(1);
  });
  it("재료가 바뀌어도 1시간 안이면 다시 쓰지 않는다, 1시간이 지나면 뒤에서 다시", async () => {
    const s = setup();
    await s.svc.view("p1", mat());
    await settle();
    const changed = { ...MAT, sessions: [{ ...MAT.sessions[0]!, prompt: "2편도 뽑아 줘" }] };
    s.tick(REFRESH_MIN_MS - 1000);
    expect(await s.svc.view("p1", mat(changed))).toMatchObject({ from: "otto", refreshing: false });
    expect(s.asks()).toBe(1);
    s.tick(2000);
    expect(await s.svc.view("p1", mat(changed))).toMatchObject({ from: "otto", refreshing: true });
    await settle();
    expect(s.asks()).toBe(2);
  });
  it("다시 쓰기(force)는 시간 제한 없이 기다려 준다", async () => {
    const s = setup();
    await s.svc.view("p1", mat());
    await settle();
    const v = await s.svc.view("p1", mat(), { force: true });
    expect(v).toMatchObject({ from: "otto", refreshing: false });
    expect(s.asks()).toBe(2);
  });
  it("모델이 모르겠다고 하면 그 글을 보이지 않고 규칙 문장(지난 모델 글이 있으면 그것)", async () => {
    const s = setup("이름만 보고는 무엇을 하는 프로젝트인지 알 수 없어요.");
    await s.svc.view("p1", mat());
    await settle();
    const v = await s.svc.view("p1", mat());
    expect(v.from).toBe("rule");
    expect(v.sentences.join(" ")).not.toContain("알 수 없");
    expect(JSON.parse(s.kv.get(briefKey("p1"))!).from).toBe("rule");
    expect(s.svc.peekFirst("p1")).toBeNull();
  });
  it("모델이 없으면 규칙 문장만(뒤에서 쓰지 않음)", async () => {
    const svc = new BriefService({ getKv: () => undefined, setKv: () => {}, ask: null, now: () => NOW });
    expect(await svc.view("p1", mat())).toMatchObject({ from: "rule", refreshing: false });
  });
});

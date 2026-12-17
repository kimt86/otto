// 목소리 알아보기(O-63): 특징 계산 모양, 장부의 판단(확실할 때만)·무리·합치기·고치기·지우기, 화자별 모으기. 특징은 가짜 벡터.
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type ListenSegment } from "../db/repo.ts";
import { RATE } from "./segmenter.ts";
import { VoiceBook, VoiceTracker } from "./voice-id.ts";
import { cosine, fbank, unit, VOICE_DIM } from "./voiceprint.ts";

const T0 = Date.parse("2026-12-15T01:00:00Z");
/** 축 i 쪽 벡터에 다른 축을 조금 섞음 */
const vec = (i: number, mix = 0, j = 200) => unit(new Float32Array(VOICE_DIM).map((_, k) => (k === i ? 1 : k === j ? mix : 0)));
const pcm = (ms: number) => new Int16Array((ms * RATE) / 1000).fill(100);

function setup() {
  const repo = new Repo(openDb(":memory:"));
  const dir = mkdtempSync(path.join(tmpdir(), "otto-voiceid-"));
  const clock = { t: T0 };
  const book = new VoiceBook(repo.db, dir, () => clock.t);
  const conv = repo.createConversation("d", new Date(T0).toISOString());
  let n = 0;
  const seg = (ms = 4000, speaker = "1", stream = 1, c = conv.id): ListenSegment => {
    const at = T0 + n++ * 10_000;
    return repo.addSegment(c, { startAt: new Date(at).toISOString(), endAt: new Date(at + ms).toISOString(), text: `가짜 말 ${n}`, speaker, stream, lang: "ko" });
  };
  const put = (v: Float32Array, secs = 5, s = seg()) => ({ s, id: book.assign({ vec: v, secs, segmentIds: [s.id], pcm: pcm(1000), text: s.text, at: s.endAt }) });
  return { repo, book, conv, seg, put, clock, of: (id: number) => book.ofSegments([conv.id]).get(id) };
}

describe("목소리 특징 앞단", () => {
  it("프레임 수는 10ms 마다, 칸마다 평균 0, 소리 크기를 바꿔도 같다", () => {
    const a = Int16Array.from({ length: RATE }, (_, i) => Math.round(3000 * Math.sin(i / 7) * Math.sin(i / 900)));
    const f = fbank(a);
    expect(f.frames).toBe(100);
    let m = 0;
    for (let i = 0; i < f.frames; i++) m += f.data[i * 80 + 10]!;
    expect(Math.abs(m / f.frames)).toBeLessThan(1e-3);
    const loud = fbank(a.map((x) => x * 4));
    expect(cosine(f.data, loud.data)).toBeGreaterThan(0.999);
  });
});

describe("목소리 장부", () => {
  it("이름표로 만든 사람은 확실할 때만 붙고, 애매하면 안 붙이고, 처음 듣는 목소리는 새 무리", () => {
    const { book, put, of } = setup();
    book.seed(new Map([["가짜갑", { vecs: [vec(0), vec(0)], secs: 9 }], ["가짜을", { vecs: [vec(1), vec(1)], secs: 9 }]]));
    const a = put(vec(0, 0.5));
    expect(of(a.s.id)).toMatchObject({ name: "가짜갑" });
    expect(put(vec(0, 1.7)).id).toBeNull(); // cos 0.5 — 애매
    const both = unit(vec(0).map((x, i) => x + vec(1)[i]!));
    expect(put(both).id).toBeNull(); // 두 사람에게 똑같이 가까움
    const n = put(vec(5));
    expect(of(n.s.id)).toEqual({ id: n.id, name: null });
    expect(existsSync(book.clipPath(n.id!))).toBe(true);
    expect(put(vec(7), 3.2).id).toBeNull(); // 너무 짧으면 새 무리를 만들지 않음
  });

  it("자주 들린 모르는 목소리만 묻고, 이름을 붙이면 지난 문장에도 붙는다. 「모름」은 다시 묻지 않는다", () => {
    const { book, put, of } = setup();
    const xs = [put(vec(5), 8), put(vec(5, 0.2), 8)];
    expect(book.unknown()).toEqual([]);
    xs.push(put(vec(5, 0.1), 8));
    expect(book.unknown()).toMatchObject([{ id: xs[0]!.id, turns: 3 }]);
    expect(book.setName(xs[0]!.id!, " 가짜병 ")).toBe(true);
    expect(book.unknown()).toEqual([]);
    for (const x of xs) expect(of(x.s.id)?.name).toBe("가짜병");
    const ys = [1, 2, 3].map(() => put(vec(9), 8));
    book.setName(ys[0]!.id!, "모름");
    expect(book.unknown()).toEqual([]);
    expect(of(ys[0]!.s.id)).toBeUndefined();
    expect(book.setName(999, "x")).toBe(false);
  });

  it("커 가며 비슷해진 모르는 무리 둘은 합친다", () => {
    const { book, put, of } = setup();
    const a = put(vec(5), 20);
    const b = put(vec(5, 1.6), 5); // cos 0.53 — 처음엔 다른 무리
    expect(b.id).not.toBe(a.id);
    put(vec(5, 0.7), 5);
    expect(of(b.s.id)?.id).toBe(of(a.s.id)?.id);
    expect(book.get(of(a.s.id)!.id)?.turns).toBe(3);
  });

  it("대화에서 고치면 그 대화 문장만 옮기고, 다음부터 그 소리는 고친 사람으로 안다", () => {
    const { repo, book, put, of, conv, seg } = setup();
    book.seed(new Map([["가짜갑", { vecs: [vec(0), vec(0)], secs: 9 }]]));
    const wrong = put(vec(0, 1.3)); // cos 0.61
    const c2 = repo.createConversation("d2", new Date(T0).toISOString());
    const other = put(vec(0), 5, seg(4000, "1", 1, c2.id));
    expect(book.correct(of(wrong.s.id)!.id, [conv.id], "가짜을")).toBe(true);
    expect(of(wrong.s.id)?.name).toBe("가짜을");
    expect(book.ofSegments([c2.id]).get(other.s.id)?.name).toBe("가짜갑");
    expect(of(put(vec(0, 1.3)).s.id)?.name).toBe("가짜을");
    // 빈 이름: 그 문장에서 뗀다
    expect(book.correct(of(wrong.s.id)!.id, [conv.id], "")).toBe(true);
    expect(of(wrong.s.id)).toBeUndefined();
  });

  it("스친 모르는 목소리는 7일, 자주 들린 것은 30일 뒤 지우고 이름 있는 것은 남긴다", () => {
    const { book, put, clock } = setup();
    const brief = put(vec(5)).id!;
    const often = [1, 2, 3].map(() => put(vec(6), 8))[0]!.id!;
    const named = put(vec(7)).id!;
    book.setName(named, "가짜정");
    clock.t = T0 + 8 * 86_400_000;
    expect(book.sweep()).toBe(1);
    expect(book.get(brief)).toBeNull();
    expect(existsSync(book.clipPath(brief))).toBe(false);
    clock.t = T0 + 31 * 86_400_000;
    book.sweep();
    expect([book.get(often), book.get(named)?.name]).toEqual([null, "가짜정"]);
  });
});

describe("소리 조각에 든 말(2026-12-17 사용자 「음성이랑 자막이 안 맞아」)", () => {
  it("처음 판단한 묶음의 문장을 8초까지 — 넘친 문장은 잘림 표시, 다음 판단의 문장은 넣지 않는다", () => {
    const { book, seg } = setup();
    const [a, b, c] = [seg(4000, "3"), seg(3000, "3"), seg(4000, "3")];
    const id = book.assign({ vec: vec(9), secs: 11, segmentIds: [a.id, b.id, c.id], pcm: pcm(11_000), text: c.text, at: c.endAt })!;
    expect(book.clipText(id)).toEqual({ text: `${a.text} ${b.text} ${c.text}`, cut: true });
    const d = seg(4000, "3");
    book.assign({ vec: vec(9, 0.01), secs: 4, segmentIds: [d.id], pcm: pcm(4000), text: d.text, at: d.endAt });
    expect(book.clipText(id)?.text).not.toContain(d.text);
    expect(book.clipText(9999)).toBeNull();
  });
});

describe("화자별로 모아 판단", () => {
  it("짧은 말은 모아서 3초가 넘어야 판단하고, 판단한 화자의 짧은 뒷말은 같은 목소리로", async () => {
    const { book, seg, of, clock } = setup();
    book.seed(new Map([["가짜갑", { vecs: [vec(0), vec(0)], secs: 9 }]]));
    const heard: number[] = [];
    const t = new VoiceTracker(book, { embed: async (p) => (heard.push(p.length / RATE), vec(0)) }, { now: () => clock.t });
    const [a, b, c, d] = [seg(), seg(), seg(), seg(4000, "2")];
    t.add("d", a, pcm(2000));
    t.add("d", b, pcm(1500));
    t.add("d", d, pcm(1000));
    t.tick();
    await t.idle();
    expect(heard).toEqual([]); // 아직 말하는 중
    clock.t += 9000;
    t.tick();
    await t.idle();
    expect(heard).toEqual([3.5]);
    expect([of(a.id)?.name, of(b.id)?.name, of(d.id)]).toEqual(["가짜갑", "가짜갑", undefined]);
    t.add("d", c, pcm(500));
    clock.t += 9000;
    t.tick();
    await t.idle();
    expect(of(c.id)?.name).toBe("가짜갑");
    // 10초가 모이면 기다리지 않는다. 닫은 뒤에는 쓰지 않는다
    t.add("d", seg(), pcm(10_000));
    await t.idle();
    expect(heard).toHaveLength(2);
    t.add("d", seg(), pcm(10_000));
    t.close();
    await t.idle();
    expect(heard).toHaveLength(2);
  });
});

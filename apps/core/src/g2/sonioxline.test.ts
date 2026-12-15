import { describe, expect, it } from "vitest";
import type { Caption } from "./captions.ts";
import { OMI_GATE } from "./segmenter.ts";
import type { Region } from "./silero.ts";
import { SonioxLine, type SttCallbacks, type SttStream, type VadStream } from "./sonioxline.ts";
import type { ShadowEvent } from "./vadshadow.ts";

const RATE = 16_000;
const loud = (ms: number) => Int16Array.from({ length: (RATE * ms) / 1000 }, (_, i) => Math.round(9000 * Math.sin(i / 3) * (0.6 + 0.4 * Math.sin(i / 900))));
const quiet = (ms: number) => new Int16Array((RATE * ms) / 1000);
const tick = () => new Promise((r) => setTimeout(r, 0));

/** 가짜 Soniox: 받은 소리 길이를 세고, end() 하면 서버가 닫은 것처럼 */
class FakeStream implements SttStream {
  // 시험용: 하위 클래스가 end 를 바꾼다
  sentMs = 0;
  ended = false;
  readonly cb: SttCallbacks;
  private readonly failOpen: boolean;
  constructor(cb: SttCallbacks, failOpen = false) {
    this.cb = cb;
    this.failOpen = failOpen;
  }
  async open() {
    if (this.failOpen) throw new Error("연결 실패");
  }
  send(pcm: Buffer) {
    this.sentMs += pcm.length / 32;
  }
  end() {
    this.ended = true;
    this.cb.onClose();
  }
  close() {}
}

async function feed(line: SonioxLine, t: { at: number }, pcm: Int16Array) {
  for (let i = 0; i < pcm.length; i += 1600) {
    line.push(pcm.subarray(i, i + 1600), t.at);
    t.at += 100;
    await tick();
  }
}

describe("Soniox 자막 줄(말할 때만 연결)", () => {
  it("기기별 기준(gate): 작은 말은 Omi 기준에서만 연결을 연다", async () => {
    const soft = Int16Array.from({ length: RATE }, (_, i) => Math.round(500 * Math.sin(i / 3)));
    for (const [gate, opened] of [[undefined, 0], [OMI_GATE, 1]] as const) {
      const streams: FakeStream[] = [];
      const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: () => {} }, gate ? { gate } : {});
      await feed(line, { at: 1_000_000 }, soft);
      expect(streams).toHaveLength(opened);
    }
  });

  it("조용하면 연결하지 않는다", async () => {
    const streams: FakeStream[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: () => {} });
    await feed(line, { at: 1_800_000_000_000 }, quiet(8000));
    expect(streams).toHaveLength(0);
  });

  // 2026-10-29 바꿈(research/2026-10-29-자막-성능/보고.md 「고치는 법」 2): 예전엔 2초 넘는 끊김마다 연결을 새로 열었다(이 시험이 「새로 열되 다시 안 보냄」을 봤다).
  // 끊김 구간의 짧은 차가운 연결이 한국어를 영어로 잡거나 없는 말을 지어내서, KEEP_GAP_MS(10초) 안의 끊김은 연결을 두고 무음으로 채운다.
  it("말하는 중 2.1초 끊김이 되풀이돼도(폰이 몰아 보냄) 연결 하나로, 빈 곳은 무음으로 채워 보낸 길이 = 흐른 시각", async () => {
    const streams: FakeStream[] = [];
    const usage: [number, number][] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: () => {}, usage: (ms, fill) => void usage.push([ms, fill]) });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(3000));
    for (let i = 0; i < 4; i++) {
      t.at += 2100;
      await feed(line, t, loud(1000));
    }
    expect(streams).toHaveLength(1);
    // 링 앞 0.5초(말 시작 전) + 소리 3초 + (2.1초 무음 + 1초 소리) × 4
    expect(streams[0]!.sentMs).toBe(500 + 3000 + 4 * 3100);
    line.flush();
    expect(usage).toEqual([[15_900, 500 + 4 * 2100]]);
  });

  /** 말 3초 → gap ms 끊김 → 말 1초 → 조용 6초. 보낸 샘플을 그대로 모은다 */
  async function gapRun(gap: number) {
    class Rec extends FakeStream {
      chunks: Int16Array[] = [];
      override send(pcm: Buffer) {
        super.send(pcm);
        this.chunks.push(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)));
      }
      get pcm() {
        const out = new Int16Array(this.chunks.reduce((n, c) => n + c.length, 0));
        let o = 0;
        for (const c of this.chunks) (out.set(c, o), (o += c.length));
        return out;
      }
    }
    const streams: Rec[] = [];
    const usage: [number, number][] = [];
    const out: Caption[] = [];
    const line = new SonioxLine((cb) => (streams.push(new Rec(cb)), streams.at(-1)!), null, {
      emit: (c) => void out.push(c),
      usage: (ms, fill) => void usage.push([ms, fill]),
    });
    const T = 1_800_000_000_000;
    const t = { at: T };
    await feed(line, t, quiet(2000));
    await feed(line, t, loud(3000));
    const gapFrom = t.at;
    t.at += gap;
    const back = t.at;
    await feed(line, t, loud(1000));
    // 끊긴 뒤 첫 소리 0.3초 지점의 토큰 — 지금 연결의 시각으로
    const last = streams.at(-1)!;
    const lastFrom = (() => {
      // 지금 연결이 보낸 첫 샘플의 녹음 시각: 첫 연결은 말 시작 0.5초 전(T+1500), 다시 연 연결은 끊긴 뒤 첫 소리
      return streams.length === 1 ? T + 1500 : back;
    })();
    last.cb.onTokens([
      { text: "네", start_ms: back + 300 - lastFrom, end_ms: back + 500 - lastFrom, is_final: true },
      { text: "<end>", is_final: true },
    ]);
    await feed(line, t, quiet(6000));
    return { streams, usage, out, T, gapFrom, back };
  }

  it("끊김 3초·9초: 연결을 그대로 두고 빈 시간만큼 0 샘플 — 끊긴 뒤 소리·토큰 시각이 실제 시각과 맞는다", async () => {
    for (const gap of [3000, 9000]) {
      const { streams, usage, out, T, gapFrom, back } = await gapRun(gap);
      expect(streams).toHaveLength(1);
      const s = streams[0]!;
      const from = T + 1500; // 말 시작(2초) 0.5초 전
      const pcm = s.pcm;
      // 보낸 샘플 수 = 연결 시작부터 닫을 때까지 흐른 시각(무음 채움 포함)
      expect(pcm.length).toBe(Math.round((usage[0]![0] * RATE) / 1000));
      // 끊긴 자리(gapFrom~back)는 모두 0, 바로 앞뒤는 소리
      const i0 = ((gapFrom - from) * RATE) / 1000;
      const i1 = ((back - from) * RATE) / 1000;
      expect(pcm.subarray(i0, i1).every((v) => v === 0)).toBe(true);
      expect(pcm.subarray(i0 - 1600, i0).some((v) => v !== 0)).toBe(true);
      expect(pcm.subarray(i1, i1 + 1600).some((v) => v !== 0)).toBe(true);
      // 끊긴 뒤 소리의 첫 샘플 = 그 조각의 첫 샘플(밀리지 않음)
      expect(pcm[i1 + 1]).toBe(loud(100)[1]);
      expect(usage).toEqual([[usage[0]![0], gap]]);
      // 끊긴 시간은 「조용함」이 아니다: 끊긴 뒤 말 1초 + 뒤 4초쯤에서 닫힘(조용 6초 넣음)
      expect(usage[0]![0]).toBeGreaterThanOrEqual(500 + 3000 + gap + 1000 + 4000);
      expect(usage[0]![0]).toBeLessThanOrEqual(500 + 3000 + gap + 1000 + 4000 + 1000);
      // 토큰 시각 = 실제 시각
      expect(Date.parse(out.find((c) => c.final && c.text === "네")!.at)).toBe(back + 300);
    }
  });

  it("끊김 12초(KEEP_GAP_MS 넘음): 예전처럼 닫고 새로 열며, 새 연결은 앞 연결이 보낸 소리·끊긴 곳을 보내지 않는다", async () => {
    const { streams, usage, out, back } = await gapRun(12_000);
    expect(streams).toHaveLength(2);
    expect(streams[0]!.ended).toBe(true);
    // 앞 연결: 0.5초 + 말 3초, 채운 무음 0
    expect(usage[0]).toEqual([3500, 0]);
    // 새 연결: 끊긴 뒤 첫 소리부터(무음 없음) — 말 1초 + 조용 4초쯤
    expect(usage[1]![1]).toBe(0);
    expect(streams[1]!.sentMs).toBe(usage[1]![0]);
    expect(streams[1]!.sentMs).toBeGreaterThanOrEqual(5000);
    expect(streams[1]!.sentMs).toBeLessThanOrEqual(6000);
    expect(streams[1]!.pcm[1]).toBe(loud(100)[1]);
    expect(Date.parse(out.find((c) => c.final && c.text === "네")!.at)).toBe(back + 300);
  });

  it("연결을 여는 동안 12초 넘게 끊기면 끊긴 뒤부터 보낸다(무음으로 채우지 않음)", async () => {
    let release: () => void = () => {};
    class SlowOpen extends FakeStream {
      override open() {
        return new Promise<void>((r) => (release = r));
      }
    }
    const streams: SlowOpen[] = [];
    const usage: [number, number][] = [];
    const line = new SonioxLine((cb) => (streams.push(new SlowOpen(cb)), streams.at(-1)!), null, { emit: () => {}, usage: (ms, fill) => void usage.push([ms, fill]) });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(1000));
    expect(streams).toHaveLength(1);
    t.at += 12_000;
    const back = t.at;
    await feed(line, t, loud(500));
    release();
    await tick();
    await feed(line, t, loud(500));
    expect(streams).toHaveLength(1);
    line.flush();
    expect(usage).toEqual([[t.at - back, 0]]);
    expect(streams[0]!.sentMs).toBe(t.at - back);
  });

  it("조용한 방에서 작게 한 말도 연결을 연다(2026-10-20 기준 낮춤). 아주 작은 잡음으로는 열지 않는다", async () => {
    /** 크기 amp(RMS)의 약 500Hz 소리 — 150Hz 걸러 내기를 지나도 크기가 그대로 */
    const soft = (ms: number, amp: number) => Int16Array.from({ length: (RATE * ms) / 1000 }, (_, i) => Math.round(amp * Math.SQRT2 * Math.sin(i / 5)));
    const streams: FakeStream[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: () => {} });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, soft(5000, 150));
    expect(streams).toHaveLength(0);
    await feed(line, t, soft(1000, 700));
    expect(streams).toHaveLength(1);
    expect(streams[0]!.sentMs).toBeGreaterThan(0);
  });

  it("우리가 닫지 않았는데 연결이 닫히면 로그 한 줄(11-26 — stream reconnect 를 붙일지 보려고), 조용해서 닫은 것은 안 남긴다", async () => {
    const streams: FakeStream[] = [];
    const logs: string[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: () => {}, log: (m) => void logs.push(m) });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(3000));
    streams[0]!.cb.onClose(1006);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^Soniox 연결 1 이 중간에 닫힘\(code 1006, \d+\.\d초 보낸 뒤\)$/);
    // 말이 이어지면 새 연결을 열고, 조용해서 닫을 때는 남기지 않는다
    await feed(line, t, loud(1000));
    expect(streams).toHaveLength(2);
    await feed(line, t, quiet(5000));
    expect(streams[1]!.ended).toBe(true);
    expect(logs).toHaveLength(1);
  });

  it("말이 시작되면 직전 소리까지 보내고, 토큰을 중간·확정 자막(화자·언어·실제 시각)으로, 4초 넘게 조용하면 닫고 쓴 시간을 알린다", async () => {
    const streams: FakeStream[] = [];
    const out: Caption[] = [];
    const usage: number[] = [];
    const logs: string[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, {
      emit: (c) => void out.push(c),
      usage: (ms) => void usage.push(ms),
      log: (m) => void logs.push(m),
    });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, quiet(2000));
    await feed(line, t, loud(3000));
    expect(streams).toHaveLength(1);
    const s = streams[0]!;
    // 말 시작(2초) 직전 0.5초부터 지금까지 → 3.5초쯤
    expect(s.sentMs).toBeGreaterThanOrEqual(3000);
    s.cb.onTokens([
      { text: "안녕", start_ms: 600, end_ms: 900, is_final: true, speaker: "1", language: "ko" },
      { text: "하세", start_ms: 900, end_ms: 1100, is_final: false, speaker: "1", language: "ko" },
    ]);
    expect(out.at(-1)).toMatchObject({ id: 1, final: false, text: "안녕하세" });
    s.cb.onTokens([
      { text: "하세요", start_ms: 900, end_ms: 1300, is_final: true, speaker: "1", language: "ko" },
      { text: "<end>", is_final: true },
    ]);
    const fin = out.at(-1)!;
    expect(fin).toMatchObject({ id: 1, final: true, text: "안녕하세요", speaker: "1", lang: "ko" });
    expect(logs).toEqual([]);
    // ko·en 아닌 말(일본어)이 오면 문장마다 한 번만 기록(11-05), 확정 자막 lang 은 ja
    s.cb.onTokens([{ text: "ありが", start_ms: 1400, end_ms: 1600, is_final: false, speaker: "1", language: "ja" }]);
    s.cb.onTokens([{ text: "ありがとう", start_ms: 1400, end_ms: 1800, is_final: true, speaker: "1", language: "ja" }, { text: "<end>", is_final: true }]);
    expect(logs).toEqual(["Soniox ko·en 아닌 말 lang ja(연결 1·자막 2): ありが"]);
    expect(out.at(-1)).toMatchObject({ id: 2, final: true, text: "ありがとう", lang: "ja" });
    // 실제 시각 = 스트림 시작(말 시작 2초 - 0.5초) + 600ms
    expect(Date.parse(fin.at)).toBe(1_800_000_000_000 + 1500 + 600);
    await feed(line, t, quiet(5000));
    expect(s.ended).toBe(true);
    expect(usage).toHaveLength(1);
    expect(usage[0]!).toBeGreaterThan(3000);
    // 다음 말은 새 연결, 다음 번호
    await feed(line, t, loud(2000));
    expect(streams).toHaveLength(2);
    streams[1]!.cb.onTokens([
      { text: "네", start_ms: 0, end_ms: 200, is_final: true },
      { text: "<end>", is_final: true },
    ]);
    expect(out.at(-1)).toMatchObject({ final: true, text: "네" });
    expect(out.at(-1)!.id).toBeGreaterThan(1);
  });

  it("닫힌 연결의 늦은 확정이 새 연결과 섞이지 않는다(새 연결이 열린 뒤 와도 제 시각·제 번호로)", async () => {
    // 가짜: end() 해도 바로 닫히지 않는 연결(서버가 남은 확정을 늦게 보냄)
    class SlowClose extends FakeStream {
      override end() {
        this.ended = true;
      }
    }
    const streams: SlowClose[] = [];
    const out: Caption[] = [];
    const line = new SonioxLine((cb) => (streams.push(new SlowClose(cb)), streams.at(-1)!), null, { emit: (c) => void out.push(c) });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(2000));
    const first = streams[0]!;
    first.cb.onTokens([{ text: "보시면 제가", start_ms: 100, end_ms: 900, is_final: false }]);
    await feed(line, t, quiet(5000)); // 닫힘(end)
    expect(first.ended).toBe(true);
    await feed(line, t, loud(1500)); // 새 연결
    expect(streams).toHaveLength(2);
    // 이제야 옛 연결의 확정이 도착
    first.cb.onTokens([
      { text: "보시면 제가 그 뭐죠", start_ms: 100, end_ms: 1200, is_final: true },
      { text: "<end>", is_final: true },
    ]);
    streams[1]!.cb.onTokens([
      { text: "네", start_ms: 0, end_ms: 200, is_final: true },
      { text: "<end>", is_final: true },
    ]);
    const finals = out.filter((c) => c.final);
    expect(finals.map((c) => c.text)).toEqual(["보시면 제가 그 뭐죠", "네"]);
    // 옛 연결 확정은 옛 연결 시작 기준 시각(말 시작 0 - 0.5초 + 100ms)
    expect(Date.parse(finals[0]!.at)).toBe(1_800_000_000_000 - 500 + 100);
    expect(finals[0]!.id).not.toBe(finals[1]!.id);
  });

  it("키 오류(401)면 바로, 연결이 세 번 실패하면 맥북 Qwen3(대체 줄)로 넘긴다", async () => {
    const fb = {
      pushed: 0,
      push() {
        this.pushed++;
      },
      flush() {},
    };
    const streams: FakeStream[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), fb, { emit: () => {} });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(1500));
    streams[0]!.cb.onError({ code: 401, message: "Incorrect API key" });
    expect(line.usingFallback).toBe(true);
    await feed(line, t, loud(500));
    expect(fb.pushed).toBe(5);

    const fb2 = {
      pushed: 0,
      push() {
        this.pushed++;
      },
      flush() {},
    };
    const line2 = new SonioxLine((cb) => new FakeStream(cb, true), fb2, { emit: () => {} });
    const t2 = { at: 1_800_000_000_000 };
    for (let i = 0; i < 3 && !line2.usingFallback; i++) {
      await feed(line2, t2, loud(1000));
      await tick();
    }
    expect(line2.usingFallback).toBe(true);
  });

  it("확정 없이 연결이 끝나면 화면의 중간 자막을 빈 확정으로 지운다", async () => {
    const streams: FakeStream[] = [];
    const out: Caption[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: (c) => void out.push(c) });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(1500));
    streams[0]!.cb.onTokens([{ text: "음", start_ms: 0, end_ms: 100, is_final: false }]);
    line.flush();
    expect(out.at(-1)).toMatchObject({ id: 1, final: true, text: "" });
  });

  it("Silero 로 여닫기: 소리가 커도 Silero 가 말이 아니라면 열지 않고, 말이면 그 시작 0.5초 전부터 보내고 마지막 말 4초 뒤 닫는다", async () => {
    // 가짜 Silero: speech 구간을 시험이 정한다(판단은 바로 따라온다)
    const speech: Region[] = [];
    let until = 0;
    const vad: VadStream = {
      push: (pcm, at) => void (until = at + pcm.length / 16),
      flush() {},
      get isSpeaking() {
        return speech.some((r) => r.from <= until && until <= r.to);
      },
      get speechStartAt() {
        return speech.find((r) => r.from <= until && until <= r.to)?.from ?? 0;
      },
      get lastSpeechAt() {
        return Math.max(0, ...speech.filter((r) => r.from <= until).map((r) => Math.min(r.to, until)));
      },
      get processedUntil() {
        return until;
      },
    };
    const streams: FakeStream[] = [];
    const usage: number[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: () => {}, usage: (ms) => void usage.push(ms) }, { vad: { make: () => vad, mode: "silero" } });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(3000)); // 크지만(걷는 소리 등) Silero 는 말 아님
    expect(streams).toHaveLength(0);
    speech.push({ from: t.at + 1000, to: t.at + 2000 });
    await feed(line, t, quiet(3000)); // 작은 말소리
    expect(streams).toHaveLength(1);
    await feed(line, t, quiet(4000));
    expect(streams[0]!.ended).toBe(true);
    // 말 1초 + 앞 0.5초 + 뒤 4초쯤
    expect(usage[0]!).toBeGreaterThanOrEqual(5000);
    expect(usage[0]!).toBeLessThanOrEqual(5800);
  });

  it("판단만 기록: 여닫기는 소리 크기 그대로, Silero 구간·놓친 말을 알린다", async () => {
    let onRegion: (r: Region) => void = () => {};
    let until = 0;
    const vad: VadStream = {
      push: (pcm, at) => void (until = at + pcm.length / 16),
      flush() {},
      isSpeaking: false,
      speechStartAt: 0,
      lastSpeechAt: 0,
      get processedUntil() {
        return until;
      },
    };
    const streams: FakeStream[] = [];
    const ev: ShadowEvent[] = [];
    const line = new SonioxLine((cb) => (streams.push(new FakeStream(cb)), streams.at(-1)!), null, { emit: () => {}, shadow: (e) => void ev.push(e) }, {
      vad: {
        make: (cb) => ((onRegion = cb), vad),
        mode: "shadow",
      },
    });
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, quiet(1000));
    await feed(line, t, loud(2000)); // 소리 크기로 연결
    expect(streams).toHaveLength(1);
    onRegion({ from: t.at - 1800, to: t.at - 1200 }); // Silero 는 앞쪽 0.6초만 말
    // Soniox 는 연결 시작(0.5초 전) 기준 300~600ms(Silero 안), 1600~1900ms(Silero 로는 안 보냈을 곳 아님: 뒤 4초 안)
    streams[0]!.cb.onTokens([
      { text: "음", start_ms: 300, end_ms: 600, is_final: true },
      { text: "<end>", is_final: true },
    ]);
    await feed(line, t, quiet(10_000));
    expect(ev.filter((e) => e.kind === "region")).toHaveLength(1);
    expect(ev.filter((e) => e.kind === "silero_miss")).toHaveLength(0);
  });
});

// 폰 마이크로 듣기(2026-11-14): 프레임 모양(플러그인과 같음)·16kHz 로 바꾸기·단추 줄
import { mulawDecode } from "@otto/shared/mulaw";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhoneMicNote } from "./heard/heard.tsx";
import { StatusLine, type StatusLineProps } from "./heard/paper.tsx";
import { AutoGain, encodeMicFrame, floatToPcm16, FrameQueue, FRAME_MS, MAX_QUEUE_MS, GAIN_MAX, GAIN_TARGET, micElapsed, micErrorText, MIC_RATE, Resampler, rms } from "./phone-mic.ts";

describe("프레임(core g2/stream.ts decodeFrame 이 읽는 모양)", () => {
  it("['G2U1'] + 녹음 시각(float64 LE) + μ-law(샘플당 1바이트)", () => {
    const pcm = floatToPcm16(Float32Array.from({ length: (MIC_RATE * FRAME_MS) / 1000 }, (_, i) => Math.sin(i / 5) * 0.5));
    expect(pcm.length).toBe(3200);
    const f = encodeMicFrame(1_794_600_000_123, pcm);
    expect(new TextDecoder().decode(f.subarray(0, 4))).toBe("G2U1");
    expect(new DataView(f.buffer).getFloat64(4, true)).toBe(1_794_600_000_123);
    expect(f.length).toBe(4 + 8 + 1600);
    // μ-law 를 풀면 원래 소리와 가깝다(손실 압축)
    const back = new DataView(mulawDecode(f.subarray(12)).buffer);
    const orig = new DataView(pcm.buffer);
    let worst = 0;
    for (let i = 0; i < 1600; i++) worst = Math.max(worst, Math.abs(back.getInt16(i * 2, true) - orig.getInt16(i * 2, true)));
    expect(worst).toBeLessThan(700);
  });
  it("Float32 → s16le: −1·0·1 과 넘치는 값", () => {
    const v = new DataView(floatToPcm16(Float32Array.from([-1, 0, 1, 2, -2, 0.5])).buffer);
    expect([0, 1, 2, 3, 4, 5].map((i) => v.getInt16(i * 2, true))).toEqual([-32768, 0, 32767, 32767, -32768, 16384]);
  });
});

describe("16kHz 로 바꾸기", () => {
  it("48kHz 조각들을 이어 넣으면 길이가 1/3 이고 조각 경계에서 샘플을 잃지 않는다", () => {
    const r = new Resampler(48_000);
    let n = 0;
    for (const len of [4096, 4096, 4096, 1000]) n += r.push(new Float32Array(len)).length;
    expect(Math.abs(n - (4096 * 3 + 1000) / 3)).toBeLessThanOrEqual(1);
  });
  it("44.1kHz 1초 → 16000 샘플(±1), 느린 사인은 모양이 유지된다", () => {
    const r = new Resampler(44_100);
    const src = Float32Array.from({ length: 44_100 }, (_, i) => Math.sin((2 * Math.PI * 100 * i) / 44_100));
    const out = r.push(src);
    expect(Math.abs(out.length - 16_000)).toBeLessThanOrEqual(1);
    // 100Hz 사인의 1/4 주기 자리(2.5ms = 40번째 샘플)는 1 에 가깝다
    expect(out[40]!).toBeGreaterThan(0.99);
  });
  it("이미 16kHz 면 그대로", () => {
    const a = Float32Array.from([0.1, 0.2]);
    expect(new Resampler(16_000).push(a)).toBe(a);
  });
});

describe("자동 증폭(11-23: 폰 마이크 소리가 작아 core 가 말로 안 치던 것)", () => {
  const tone = (amp: number, n = 1600) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / MIC_RATE));
  const peak = (f: Float32Array) => f.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  it("작은 소리(가장 큰 값 0.04)는 GAIN_TARGET 근처까지 키운다", () => {
    const g = new AutoGain();
    let out = g.push(tone(0.04));
    for (let i = 0; i < 5; i++) out = g.push(tone(0.04));
    expect(peak(out)).toBeGreaterThan(GAIN_TARGET * 0.95);
    expect(peak(out)).toBeLessThanOrEqual(GAIN_TARGET * 1.001);
  });
  it("아주 작은 소리는 GAIN_MAX 배까지만, 이미 큰 소리는 그대로", () => {
    const g = new AutoGain();
    expect(peak(g.push(tone(0.001)))).toBeCloseTo(0.001 * GAIN_MAX, 4);
    const h = new AutoGain();
    expect(peak(h.push(tone(0.8)))).toBeCloseTo(0.8, 2);
  });
  it("조용하다가 큰 소리가 오면 그 조각부터 줄여 1 을 넘지 않는다", () => {
    const g = new AutoGain();
    for (let i = 0; i < 50; i++) g.push(tone(0.002));
    expect(g.now).toBe(GAIN_MAX);
    expect(peak(g.push(tone(0.6)))).toBeLessThan(0.601);
  });
});

describe("끊긴 동안 모아 두기(11-26 — 예전엔 다시 붙는 동안 소리를 버렸다)", () => {
  const fr = (n: number) => Uint8Array.from([n]);
  it("다시 붙으면 모은 순서대로 보내고 비운다", () => {
    const q = new FrameQueue();
    for (let i = 0; i < 5; i++) q.push(fr(i));
    expect(q.queuedMs).toBe(5 * FRAME_MS);
    const sent: number[] = [];
    q.flush(() => true, (f) => sent.push(f[0]!));
    expect(sent).toEqual([0, 1, 2, 3, 4]);
    expect(q.length).toBe(0);
    expect(q.queuedMs).toBe(0);
  });
  it("보내다 연결이 또 끊기면 남은 것은 그대로 둔다", () => {
    const q = new FrameQueue();
    for (let i = 0; i < 4; i++) q.push(fr(i));
    const sent: number[] = [];
    q.flush(() => sent.length < 2, (f) => sent.push(f[0]!));
    expect(sent).toEqual([0, 1]);
    expect(q.length).toBe(2);
    q.flush(() => true, (f) => sent.push(f[0]!));
    expect(sent).toEqual([0, 1, 2, 3]);
  });
  it("3분을 넘으면 오래된 것부터 버린다", () => {
    expect(MAX_QUEUE_MS).toBe(180_000);
    const q = new FrameQueue(100, 300);
    for (let i = 0; i < 5; i++) q.push(fr(i));
    expect(q.queuedMs).toBe(300);
    expect(q.droppedMs).toBe(200);
    const sent: number[] = [];
    q.flush(() => true, (f) => sent.push(f[0]!));
    expect(sent).toEqual([2, 3, 4]);
  });
});

describe("글", () => {
  it("소리 크기·경과·오류 글", () => {
    expect(rms(new Float32Array(10))).toBe(0);
    expect(rms(Float32Array.from([0.5, -0.5]))).toBeCloseTo(0.5);
    expect([micElapsed(0), micElapsed(187_000), micElapsed(3_727_000)]).toEqual(["0:00", "3:07", "1:02:07"]);
    expect(micErrorText({ name: "NotAllowedError" })).toContain("허용");
    expect(micErrorText({ name: "NotFoundError" })).toContain("찾지 못했습니다");
    expect(micErrorText(new Error("x"))).toBe("x");
  });
});

describe("듣기 단추와 폰 마이크 알림(heard/heard.tsx)", () => {
  const note = (st: Parameters<typeof PhoneMicNote>[0]["s"]) => renderToStaticMarkup(<PhoneMicNote s={st} onTakeover={() => {}} onCancel={() => {}} onRetry={() => {}} />);
  it("상태 줄 낱말(O-59 — 듣기 단추를 대신): 쉬는 중 「듣기」, 켜는 중엔 못 누름, 듣는 중 「듣는 중」", () => {
    const line = (state: StatusLineProps["state"]) =>
      renderToStaticMarkup(
        <StatusLine now={0} state={state} src="" since={null} last="" guide="" folded pending={[]} asks={[]} onMics={() => {}} onListen={() => {}} onApprove={() => {}} onAcceptMeeting={() => {}} onDismissMeeting={() => {}} />,
      );
    expect(line("idle")).toContain(">듣기</span>");
    expect(line("starting")).toMatch(/disabled=""[^>]*><span class="d-word__text">켜는 중/);
    expect(line("listening")).toContain("듣는 중");
  });
  it("오류는 「확인 필요」 + 까닭 + 다시(role alert), 꺼짐·켜짐에는 알림 없음", () => {
    const bad = note({ kind: "error", message: "마이크 쓰기를 허락하지 않았습니다." });
    expect(bad).toContain('role="alert"');
    expect(bad).toContain("확인 필요");
    expect(bad).toContain("마이크 쓰기를 허락하지 않았습니다.");
    expect(bad).toContain(">다시<");
    expect(note({ kind: "off" })).toBe("");
    expect(note({ kind: "on", since: 0, link: "ready", level: 0.4 })).toBe("");
  });
  it("경과 시각은 m:ss(듣는 중 판 위)", () => {
    expect(micElapsed(187_000)).toBe("3:07");
  });
});

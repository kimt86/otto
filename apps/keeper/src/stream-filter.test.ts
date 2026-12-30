import { describe, expect, it } from "vitest";
import { MAX_HELD, StreamFilter } from "./stream-filter.ts";
import { cut, noise, rng } from "./test-util.ts";

const all = (chunks: Iterable<Buffer | string>) => {
  const f = new StreamFilter();
  const outs: Buffer[] = [];
  const queries: string[] = [];
  for (const c of chunks) {
    const r = f.push(typeof c === "string" ? Buffer.from(c) : c);
    outs.push(r.out);
    queries.push(...r.queries.map((q) => q.bytes.toString()));
  }
  return { outs, text: Buffer.concat(outs).toString(), queries, holding: f.holding };
};

describe("출력 거름", () => {
  it("한 바이트씩 와도 프레임마다 온전한 글자·제어 문자열만 나간다", () => {
    const s = "한글🙂\x1b[31m빨강\x1b]0;제목\x07\x1bP1;2|abc\x1b\\끝";
    const r = all([...Buffer.from(s)].map((b) => Buffer.from([b])));
    expect(r.text).toBe(s);
    expect(r.outs.filter((o) => o.length).map(String)).toEqual(["한", "글", "🙂", "\x1b[31m", "빨", "강", "\x1b]0;제목\x07", "\x1bP1;2|abc\x1b\\", "끝"]);
  });

  it("되묻는 말은 빼고 따로 돌려준다. 되묻지 않는 것은 그대로", () => {
    const q = ["\x1b[c", "\x1b[>c", "\x1b[0c", "\x1b[6n", "\x1b[?6n", "\x1b[?2026$p", "\x1b[>0q", "\x1b[?u", "\x1b[18t", "\x1bP$qm\x1b\\", "\x1bP+q544e\x1b\\", "\x1b]11;?\x07", "\x1b]10;?\x1b\\", "\x1b]4;1;?\x07", "\x1b]52;c;?\x07", "\x1b]52;c;aGk=\x07", "\x05", "\x1bZ"];
    const keep = ["\x1b[?25h", "\x1b[2 q", "\x1b[>4;2m", "\x1b[>1u", "\x1b[u", "\x1b[8;24;80t", "\x1b]11;#ffffff\x07", "\x1b]0;정말?\x07", "\x1b[!p", "\x1b[1S", "\x1b]8;;https://a/?\x07", "\x1b[>4n"];
    for (const x of q) expect(all([`a${x}b`]), JSON.stringify(x)).toMatchObject({ text: "ab", queries: [x] });
    for (const x of keep) expect(all([`a${x}b`]), JSON.stringify(x)).toMatchObject({ text: `a${x}b`, queries: [] });
    for (const x of q) expect(all([...Buffer.from(`가${x}b`)].map((b) => Buffer.from([b]))), JSON.stringify(x)).toMatchObject({ text: "가b", queries: [x] });
  });

  it("깨진 UTF-8 도 바이트를 잃지 않는다", () => {
    const bytes = Buffer.from([0xea, 0xb0, 0x41, 0xff, 0x80, 0xc2, 0x1b, 0x5b, 0x6d, 0xf0, 0x9f, 0x42]);
    for (let n = 1; n <= bytes.length; n++) {
      const cs: Buffer[] = [];
      for (let i = 0; i < bytes.length; i += n) cs.push(bytes.subarray(i, i + n));
      expect(Buffer.concat(all(cs).outs).equals(bytes)).toBe(true);
    }
  });

  it("자르는 자리가 달라도 나가는 바이트가 같다", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const b = Buffer.from(noise(rng(seed), 200));
      const whole = all([b]);
      const parts = all(cut(rng(seed + 9999), b, 7));
      expect(parts.text).toBe(whole.text);
      expect(parts.queries).toEqual(whole.queries);
    }
  });

  it("끝나지 않는 문자열은 1MB 에서 버리고, 끝나면 다시 이어진다", () => {
    const f = new StreamFilter();
    f.push(Buffer.from("앞\x1b]1337;File=:"));
    for (let i = 0; i < 40; i++) f.push(Buffer.alloc(64 * 1024, 0x41));
    expect(f.holding).toBeLessThanOrEqual(MAX_HELD);
    expect(f.push(Buffer.from("AA\x07뒤")).out.toString()).toBe("뒤");
  });
});

import { describe, expect, it } from "vitest";
import { Screen } from "./screen.ts";
import { StreamFilter } from "./stream-filter.ts";
import { cut, dump, noise, rng } from "./test-util.ts";

const run = (data: string, cols = 40, rows = 12) => {
  const s = new Screen(cols, rows);
  s.write(Buffer.from(data));
  return s;
};
const copy = (s: Screen) => {
  const c = new Screen(s.cols, s.rows);
  c.write(s.snapshot());
  return c;
};

describe("스냅숏", () => {
  const cases: Record<string, string> = {
    "셸 줄": "$ ls\r\n한글.txt 🙂\r\n$ ",
    "줄 끝에 걸린 커서": "x".repeat(40),
    "줄 끝에 걸린 한글": "가".repeat(20),
    "색이 켜진 채": "\x1b[1;31;44mred",
    "스크롤 구역": "\x1b[3;8r\x1b[5;2Habc",
    "원점 모드": "\x1b[3;8r\x1b[?6h\x1b[2;2Habc",
    "커서 숨김·모양": "\x1b[?25l\x1b[4 q",
    "마우스 SGR": "\x1b[?1003h\x1b[?1006h",
    "줄 긋기 문자 집합": "\x1b(0lqqk",
    "대체 화면": "before\x1b[32m\r\nline\x1b[?1049h\x1b[44m\x1b[2Jalt\x1b[5;5H한",
    "저장된 커서": "\x1b[5;7H\x1b[33m\x1b7\x1b[0m\x1b[1;1Hx",
    "탭 자리": "\x1b[3g\x1b[5G\x1bH\r",
    "지난 줄": Array.from({ length: 50 }, (_, i) => `줄 ${i}`).join("\r\n"),
  };
  for (const [name, data] of Object.entries(cases)) {
    it(name, () => {
      const s = run(data);
      const c = copy(s);
      expect(dump(c, true)).toBe(dump(s, true));
      // 이어지는 출력도 같은 자리에 그려진다
      const more = "Z가\r\n\t탭\x1b8저장\n\n\x1b[?1049l끝";
      s.write(more);
      c.write(more);
      expect(dump(c)).toBe(dump(s));
    });
  }

  /** 덩어리 경계를 아무 데나 두고, 그 가운데 한 곳에서 스냅숏을 떠 이어 그린다. 어긋난 씨앗들을 돌려준다 */
  const fuzz = (seeds: number, marks: boolean) => {
    const bad: number[] = [];
    let first = "";
    const diff = (seed: number, a: string, b: string): void => {
      if (a === b) return;
      bad.push(seed);
      const bl = b.split("\n");
      first ||= `seed ${seed}\n${a.split("\n").flatMap((l, i) => (l === bl[i] ? [] : [`${i} 원본 ${l}`, `${i} 사본 ${bl[i]}`])).join("\n")}`;
    };
    for (let seed = 1; seed <= seeds; seed++) {
      const r = rng(seed);
      const f = new StreamFilter();
      const src = new Screen(40, 12);
      const outs: Buffer[] = [];
      let client: Screen | null = null;
      const chunks = [...cut(r, Buffer.from(noise(r, 120, 40, 12, marks)))];
      const when = Math.floor(r() * chunks.length);
      chunks.forEach((ch, i) => {
        const { out, clean } = f.push(ch);
        outs.push(out);
        if (i >= when && !client && clean >= 0) {
          src.write(out.subarray(0, clean));
          client = new Screen(40, 12);
          client.write(src.snapshot());
          diff(-seed, dump(src, true), dump(client, true));
          src.write(out.subarray(clean));
          client.write(out.subarray(clean));
        } else {
          expect(src.write(out)).toBeNull();
          client?.write(out);
        }
      });
      if (client) diff(seed, dump(src, false, false), dump(client, false, false));
    }
    return { n: new Set(bad.map(Math.abs)).size, first };
  };

  it("무작위 출력 1,500벌: 언제 스냅숏을 떠도 이어 그린 화면이 원본과 같다", () => {
    expect(fuzz(1500, false)).toEqual({ n: 0, first: "" });
  }, 120_000);

  // 결합 글자(자모·ZWJ)가 앞 글자를 잃고 줄 끝에 홀로 남은 칸은 ANSI 로 다시 만들 수 없다. 무작위로 덮어쓸 때만 생긴다(3만 벌에 30벌쯤)
  it("결합 글자까지 섞어도 거의 다 같다", () => {
    expect(fuzz(1500, true).n).toBeLessThanOrEqual(8);
  }, 120_000);

  it("xterm 이 던지던 CSI 1 J(맨 아랫줄 끝)에도 던지지 않고 지운다", () => {
    const s = run(`가나다\r\n\x1b[12;1H${"x".repeat(40)}`);
    expect(s.write("\x1b[1J끝")).toBeNull();
    expect(s.text().trim()).toBe("끝");
  });

  it("화면 쓰기가 던져도 그다음 출력은 그려진다", () => {
    const s = run("a");
    const d = s.term.parser.registerCsiHandler({ final: "z" }, () => {
      throw new Error("일부러");
    });
    expect(s.write("b\x1b[z")).toBeInstanceOf(Error);
    d.dispose();
    expect(s.write("c")).toBeNull();
    expect(s.text().trim()).toBe("abc");
  });

  it("밑줄 모양·색과 링크도 옮긴다", () => {
    const s = run("\x1b[4:3;58:2::1:2:3mx\x1b[0m \x1b]8;id=a;https://example.com/\x07링크\x1b]8;;\x07.");
    expect(copy(s).snapshot()).toBe(s.snapshot());
    expect(s.snapshot()).toContain("4:3;58:2::1:2:3");
    expect(s.snapshot()).toContain("\x1b]8;id=a;https://example.com/\x1b\\링크\x1b]8;;\x1b\\");
  });

  it("글: 지금 화면과 끝에서 몇 줄, 색 든 글은 커서를 옮기지 않는다", () => {
    const s = run(Array.from({ length: 30 }, (_, i) => `줄${i}`).join("\r\n") + "\x1b[31m\x1b[3C빨강");
    expect(s.text().split("\n")).toHaveLength(12);
    expect(s.text(3)).toBe("줄27\n줄28\n줄29   빨강");
    expect(s.ansi(1)).toBe("줄29   \x1b[0;31m빨강\x1b[0m");
  });
});

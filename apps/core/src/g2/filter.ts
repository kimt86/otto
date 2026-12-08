// 낮은 소리 걸러 내기(고역 통과 필터). 걸을 때 글라스 마이크에 들어오는 진동·바람 소리는 거의 다 150Hz 아래다
// (2026-10-19 실측: 사무실에서 나와 걷는 동안 소리 에너지의 75~95% 가 150Hz 아래, 말 대역 300~3400Hz 는 1~16%).
// 이게 남아 있으면 소리 크기로 말을 찾는 Segmenter 가 계속 "말하는 중"으로 보고(15초씩 억지로 자름), 소리 키우기(normalize)도
// 진동 봉우리에 맞춰져 말이 작게 남고, whisper 가 지어낸 말을 쓴다. 말 받아쓰기에는 150Hz 아래가 거의 필요 없다.
// 4차 버터워스(2차 두 단, RBJ 쿡북 계수). 조각이 이어져 들어오므로 상태를 들고 있는다. 저장하는 원본 PCM 에는 쓰지 않는다.

const RATE = 16_000;
/** 4차 버터워스의 두 단 Q */
const QS = [0.5412, 1.3066];

interface Stage {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

export class HighPass {
  private readonly stages: Stage[];

  constructor(cutHz = 150, rate = RATE) {
    const w0 = (2 * Math.PI * cutHz) / rate;
    const cos = Math.cos(w0);
    this.stages = QS.map((q) => {
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha;
      return { b0: (1 + cos) / 2 / a0, b1: -(1 + cos) / a0, b2: (1 + cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
    });
  }

  /** 조각 하나를 걸러 새 배열로(앞 조각과 이어서) */
  process(pcm: Int16Array): Int16Array {
    const out = new Int16Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      let v = pcm[i]!;
      for (const s of this.stages) {
        const y = s.b0 * v + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
        s.x2 = s.x1;
        s.x1 = v;
        s.y2 = s.y1;
        s.y1 = y;
        v = y;
      }
      out[i] = Math.max(-32768, Math.min(32767, Math.round(v)));
    }
    return out;
  }

  /** 끊긴 뒤(다시 연결 등)엔 앞 소리와 이어지지 않으니 상태를 비운다 */
  reset(): void {
    for (const s of this.stages) s.x1 = s.x2 = s.y1 = s.y2 = 0;
  }
}

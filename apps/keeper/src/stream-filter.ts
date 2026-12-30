// pty 출력을 화면들에 나눠 주기 전에 한 번 거른다.
//  1) 제어 문자열·UTF-8 글자를 온전한 것만 내보낸다. 끝이 잘렸으면 붙들었다가 다음 덩어리와 함께 낸다
//     → 스냅숏을 언제 떠도 「반쯤 온 색 바꾸기」가 글자로 새지 않는다. 덜 온 제어 문자열은 화면을 바꾸지 않으므로 붙들어도 늦어 보이지 않는다.
//  2) 터미널에 되묻는 말(커서 자리·장치 종류·색·판)과 OSC 52 는 화면들에 보내지 않고 따로 돌려준다
//     → 붙은 화면이 저마다 답하면 입력에 답이 겹쳐 들어간다. 아무도 안 붙어 있을 때도 답은 있어야 한다. 그래서 지킴이가 혼자 답한다.
//  3) 1MB 를 넘는 제어 문자열(그림·큰 클립보드)은 버린다. 끝없이 붙들 수 없고, 반만 내보내면 1)이 깨진다.

const GROUND = 0;
const UTF8 = 1;
const ESC = 2;
const CSI = 3;
/** OSC·DCS·SOS·PM·APC */
const STR = 4;

export const MAX_HELD = 1024 * 1024;

export interface Filtered {
  /** 화면들에 보낼 바이트 */
  out: Buffer;
  /** 되묻는 말: out 의 어느 자리에 있었나 */
  queries: { at: number; bytes: Buffer }[];
  /**
   * out 안에서 「방금 제어 문자를 마친」 가장 뒤 자리(없으면 -1).
   * 여기서 스냅숏을 뜨면 뒤이어 오는 결합 글자(자모·ZWJ)나 되풀이(REP)가 앞 글자를 잃지 않는다.
   */
  clean: number;
}

/** 화면들에 보내지 않을 것인가(되묻는 말·클립보드) */
export function isQuery(s: Buffer): boolean {
  if (s[0] === 0x05) return true; // ENQ
  const c1 = s[0] === 0xc2;
  const kind = c1 ? s[1]! - 0x40 : s[1]!;
  if (kind === 0x5a) return true; // ESC Z (DECID)
  if (kind === 0x5b) {
    const m = /^([<=>?]?)([0-9;:]*)([ -/]*)([@-~])$/.exec(s.toString("latin1", 2));
    if (!m) return false;
    const [, pre, params, mid, fin] = m;
    if (mid === "$") return fin === "p";
    if (mid === "*") return fin === "y";
    if (mid) return false;
    switch (fin) {
      case "c":
        return pre !== "?";
      case "n":
        return pre === "" || pre === "?";
      case "q":
        return pre === ">";
      case "u":
      case "S":
        return pre === "?";
      case "x":
        return pre === "";
      case "t":
        return pre === "" && /^(11|13|14|15|16|18|19|20|21)(;|$)/.test(params!);
      default:
        return false;
    }
  }
  if (kind === 0x50) return /^[0-9;]*[$+]q/.test(s.toString("latin1", 2, 40));
  if (kind === 0x5d) {
    // OSC 52(클립보드)는 묻는 것도 쓰는 것도 전하지 않는다: 세션 안 프로그램이 보는 사람의 클립보드에 닿지 않게
    if (/^52;/.test(s.toString("latin1", 2, 5))) return true;
    if (s.length > 4096) return false;
    const body = oscBody(s);
    return /^(4|5|1[0-9]);(.*;)?\?(;|$)/.test(body) || /^21;(.*;)?[^;=]+=\?(;|$)/.test(body);
  }
  return false;
}

/** OSC 본문(앞머리와 끝맺음을 뗌) */
export function oscBody(s: Buffer): string {
  let end = s.length;
  if (s[end - 1] === 0x07) end -= 1;
  else if (end >= 4) end -= 2; // ESC \ 또는 C2 9C
  return s.toString("utf8", 2, end);
}

export class StreamFilter {
  private state = GROUND;
  /** 앞 덩어리에서 잘려 붙들어 둔 앞부분 */
  private held: Buffer[] = [];
  private heldLen = 0;
  private dropping = false;
  private utf8Left = 0;
  /** 문자열 안에서 ESC 를 봤다(다음이 \ 면 끝) */
  private strEsc = false;
  private prev = 0;

  /** 붙들고 있는 바이트 수(시험·진단) */
  get holding(): number {
    return this.heldLen;
  }

  push(chunk: Buffer): Filtered {
    const parts: Buffer[] = [];
    let outLen = 0;
    const queries: Filtered["queries"] = [];
    let clean = -1;
    /** 아직 내보내지 않은 구간의 시작 */
    let pass = 0;
    /** 지금 읽는 문자열의 시작(앞 덩어리에서 이어졌으면 0) */
    let start = 0;

    const emit = (from: number, to: number): void => {
      if (to <= from) return;
      parts.push(chunk.subarray(from, to));
      outLen += to - from;
    };
    /** 문자열이 end(그 다음 자리)에서 끝났다 */
    const done = (end: number, control: boolean): void => {
      this.state = GROUND;
      if (this.dropping) {
        this.dropping = false;
        pass = end;
        return;
      }
      const first = chunk[start];
      const maybe = this.heldLen > 0 || first === 0x1b || first === 0xc2 || first === 0x05;
      if (control && maybe) {
        const seq = this.heldLen ? Buffer.concat([...this.held, chunk.subarray(0, end)]) : chunk.subarray(start, end);
        if (isQuery(seq)) {
          if (!this.heldLen) emit(pass, start);
          queries.push({ at: outLen, bytes: seq });
          this.held = [];
          this.heldLen = 0;
          pass = end;
          return;
        }
      }
      if (this.heldLen) {
        for (const h of this.held) parts.push(h);
        outLen += this.heldLen;
        this.held = [];
        this.heldLen = 0;
      }
      if (control) clean = outLen + (end - pass);
    };

    const n = chunk.length;
    let i = 0;
    while (i < n) {
      const b = chunk[i]!;
      switch (this.state) {
        case GROUND:
          if (b >= 0x20 && b < 0x80) break;
          start = i;
          if (b === 0x1b) this.state = ESC;
          else if (b < 0x20) done(i + 1, true);
          else if (b >= 0xc2 && b <= 0xf4) {
            this.state = UTF8;
            this.utf8Left = b < 0xe0 ? 1 : b < 0xf0 ? 2 : 3;
          }
          // 그 밖(홀로 온 이어지는 바이트)은 깨진 글자 — 그대로 지나간다
          break;
        case UTF8:
          if ((b & 0xc0) !== 0x80) {
            done(i, false); // 깨진 글자: 여기까지 내보내고 이 바이트를 처음부터 다시 읽는다
            continue;
          }
          // U+0080–U+009F 는 한 글자짜리 제어 문자(C1)
          if (this.prev === 0xc2 && this.utf8Left === 1 && b < 0xa0) {
            if (b === 0x9b) this.state = CSI;
            else if (b === 0x90 || b === 0x98 || b >= 0x9d) this.enterStr();
            else done(i + 1, true);
          } else if (--this.utf8Left === 0) done(i + 1, false);
          break;
        case ESC:
          if (b === 0x5b) this.state = CSI;
          else if (b === 0x5d || b === 0x50 || b === 0x58 || b === 0x5e || b === 0x5f) this.enterStr();
          else if (b === 0x1b) {
            done(i, true); // 앞 ESC 는 버려진 것 — 새로 시작
            continue;
          } else if (b === 0x18 || b === 0x1a || (b >= 0x30 && b < 0x7f)) done(i + 1, true);
          else if (b >= 0x80) {
            done(i, true);
            continue;
          }
          // 0x20–0x2f 중간 글자·C0 는 이어진다
          break;
        case CSI:
          if (b === 0x1b) {
            done(i, true);
            continue;
          }
          if (b === 0x18 || b === 0x1a || (b >= 0x40 && b < 0x7f)) done(i + 1, true);
          else if (b >= 0x80) {
            done(i, true);
            continue;
          }
          break;
        case STR:
          if (this.strEsc) {
            this.strEsc = false;
            if (b === 0x5c) {
              done(i + 1, true);
              break;
            }
            // 끝맺음 없이 새 ESC: 문자열은 ESC 에서 끝났고, 이 바이트는 그 ESC 의 다음 글자다. 한 덩이로 붙들어 둔 채 이어 읽는다
            this.state = ESC;
            continue;
          }
          if (b === 0x1b) this.strEsc = true;
          else if (b === 0x07 || b === 0x18 || b === 0x1a || (b === 0x9c && this.prev === 0xc2)) done(i + 1, true);
          break;
      }
      this.prev = b;
      i++;
    }

    if (this.state === GROUND) emit(pass, n);
    else {
      const from = this.heldLen || this.dropping ? 0 : start;
      if (!this.heldLen && !this.dropping) emit(pass, start);
      if (!this.dropping) {
        this.held.push(Buffer.from(chunk.subarray(from)));
        this.heldLen += n - from;
        if (this.heldLen > MAX_HELD) {
          this.held = [];
          this.heldLen = 0;
          this.dropping = true;
        }
      }
    }
    return { out: parts.length === 1 ? parts[0]! : Buffer.concat(parts, outLen), queries, clean };
  }

  private enterStr(): void {
    this.state = STR;
    this.strEsc = false;
  }
}

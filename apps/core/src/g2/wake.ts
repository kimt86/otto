// 「오토야 …」 부름 알아보기(듣는 기기 아무것이나 — 안경·폰 마이크·Omi 등): 확정 문장에서 「오토」를 부른 말을 찾아 OTTO 대화로 넘긴다.
// 옛 힌트 장면 「안경에 대고 하는 부탁」(hint-command.ts)에서 부름 판별만 떼어 왔다(2026-12-17 힌트 전부 없앰 — 부탁 답 카드·가르기는 없앰).
//   - 「오토(야)」를 부른 문장은 onWake(deviceId, 말한 그대로)로(g2 모듈이 말 명령 서비스 → OTTO 대화 「음성 대화」 — otto-bridge.ts).
//   - 「오토야.」 부름만 있는 문장 뒤 WAKE_FOLLOW_MS 안에 끝난 다음 문장을 부탁으로 붙인다(11-04 조사).
//   - 말 끝에서 LATE_MS 넘게 지나 들어온 문장(밀린 받아쓰기)은 버린다.
import type { ListenSegment } from "../db/repo.ts";

/** 「오토야.」 부름만 있는 문장 뒤 이 안에 온 다음 문장을 부탁으로 붙인다 */
export const WAKE_FOLLOW_MS = 8_000;
/** 말 끝에서 이만큼 넘으면 넘기지 않는다 */
export const LATE_MS = 60_000;

/**
 * 「오토」 부름 — 받아쓰기가 「오토야」를 일본어(オトヤ·オートヤ)·로마자(otto ya)로 적을 때도(모모 때 11-04 조사: 「모모야」가 `ももや。`로 받아써져 놓침).
 * 「모모」는 부름이 아니다(O-14: 이름을 바꿈).
 * 「오토」는 흔한 앞말이라(오토캠핑·오토매틱, 일본어 オート=자동) 호격이 붙은 꼴만 부름으로 친다:
 *   - VOCATIVE: 「오토야·오토아·오토님」(뒤에 한글이 이어지지 않을 때), オトヤ·オートヤ, otto ya.
 *   - 맨 「오토」는 그 말만 있거나 쉼표·마침표 따위가 바로 뒤따를 때만 부름(「오토.」「오토, 일정 알려 줘」). 「오토 캠핑장 …」·「オートで …」·맨 「otto」는 부름 아님.
 * startsWithWake(O-14: 확인 없이 쓰기를 실행하는 문 — U29)는 VOCATIVE 로 시작할 때만. 맨 「오토,」로 시작한 말은 wake 이되 startsWithWake=false.
 */
const VOCATIVE = String.raw`(?<![가-힣])오토(?:\s*야|아|\s*님)(?![가-힣])|オー?ト\s*ヤ|\botto\s*ya\b`;
const WAKE_WORD = String.raw`${VOCATIVE}|(?<![가-힣])오토(?=\s*$|[,.!?~…。、，])`;
const WAKE = new RegExp(WAKE_WORD, "i");
/** 문장 맨 앞(군말 「어」 하나까지는 허용)의 호격 부름 — startsWithWake */
const WAKE_HEAD = new RegExp(String.raw`^\s*(?:어\s*)?(?:${VOCATIVE})`, "i");
/** 문장 맨 앞의 부름(맨 「오토,」 포함) — 「부름만 있는 문장」을 가를 때·부름을 뗄 때 */
export const WAKE_LEAD = new RegExp(String.raw`^\s*(?:어\s*)?(?:${WAKE_WORD})`, "i");
/** 부탁 끝맺음(문장 끝) */
const REQUEST_END =
  /(해\s?줘|해\s?줄래|해\s?봐|해\s?주세요|알려\s?줘|알려\s?줄래|알려\s?주세요|찾아\s?줘|찾아\s?봐|보여\s?줘|읽어\s?줘|말해\s?줘|확인해|확인\s?좀|확인\s?부탁|체크해|정리해|검색해|봐\s?줘|줘\s?봐|넣어|추가해|등록해|예약해|잡아\s?줘)\s*(줘|주라|봐|요)?\s*[.?!~…]*$/;

/**
 * 부탁 꼴인가: 끝맺음이 부탁이거나 「오토」를 불렀나. 아니면 null.
 * wake = 부름이 들어 있다, startsWithWake = 부름으로 시작한다(O-14: 「오토야」로 시작한 말만 쓰기도 바로 실행하는 예외 — 그 처리는 U29, 여기선 표시만).
 */
export function commandLike(text: string): { wake: boolean; startsWithWake: boolean } | null {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 3) return null;
  const wake = WAKE.test(t);
  if (wake || REQUEST_END.test(t)) return { wake, startsWithWake: WAKE_HEAD.test(t) };
  return null;
}

/** 확정 문장을 보고 「오토」를 부른 말만 넘긴다(기기마다 「부름만 들은」 때를 기억) */
export class WakeRouter {
  /** 부름만 들은 기기 → 그 문장이 끝난 때 */
  private readonly wakeOnly = new Map<string, number>();
  private readonly d: {
    onWake: (deviceId: string, text: string) => void;
    now?: () => number;
    log?: (m: string) => void;
  };
  constructor(d: WakeRouter["d"]) {
    this.d = d;
  }

  handle(deviceId: string, seg: Pick<ListenSegment, "id" | "text" | "startAt" | "endAt">): void {
    const log = this.d.log ?? (() => {});
    const text = seg.text.trim();
    if (!text) return;
    if ((this.d.now ?? Date.now)() - Date.parse(seg.endAt) > LATE_MS) return;
    const hit = commandLike(text);
    // 앞 문장이 「오토야」뿐이었으면 이 문장을 부탁으로(부름이 다시 들어 있으면 아래에서 그대로)
    const woke = this.wakeOnly.get(deviceId);
    if (woke !== undefined && !hit?.wake) {
      this.wakeOnly.delete(deviceId);
      if (Date.parse(seg.startAt) - woke <= WAKE_FOLLOW_MS) {
        log(`오토 대화로 — 부름 다음 문장(문장 ${seg.id})`);
        this.d.onWake(deviceId, text);
        return;
      }
    }
    if (!hit?.wake) return;
    // 부름만 있는 짧은 문장(「오토야.」)이면 다음 문장을 기다린다
    const rest = text.replace(WAKE_LEAD, "").replace(/[\s,.~!?。、]/g, "");
    if (rest.length < 2) {
      this.wakeOnly.set(deviceId, Date.parse(seg.endAt));
      log(`오토 부름만 — 다음 문장 기다림(문장 ${seg.id})`);
      return;
    }
    log(`오토 대화로(문장 ${seg.id})`);
    this.d.onWake(deviceId, text);
  }
}

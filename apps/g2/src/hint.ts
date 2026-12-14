// 실시간 비서 힌트(docs/realtime-assistant-design.md §3.2) — 0.2.0~ 글로만(2026-10-27 사용자: 상자·전구를 버림).
// 화면 가운데 칸(screen.ts BOXES.mid)에 주제 한 줄 / 빈 줄 / 내용:
//   궁금증 답
//
//   식물이 빛으로 양분을 만드는 일
// 보이는 시간은 core 가 보낸 showMs(플러그인 설정 시트 「힌트 보이는 시간」 — 0.2.x 는 웹 설정, 기본 10초), 없으면 HINT_MS.
// 누르기: 담기(hint.accept)는 2026-10-28 사용자 「힌트담기 기능은 없애자」로 없앴다 — 한 번 누름은 위쪽 줄 켜기.
import { getTextWidth } from "@evenrealities/pretext";
import { t } from "./i18n.ts";

/** OTTO가 보내는 힌트(core g2/suggestions.ts) */
export interface Hint {
  id: number;
  /** 장면 종류(commitment = 약속·기한, curious = 궁금증 답, schedule = 일정 확인) */
  scene: string;
  /** commitment: task·event, curious: answer, schedule: free·busy */
  kind: string;
  /** 약속·기한은 할 일 제목, 궁금증 답은 답 글, 일정 확인은 「월 10/26 15:00 · 비어 있음」 */
  title: string;
  /** YYYY-MM-DD */
  due: string | null;
  /** HH:MM */
  time: string | null;
  /** 보이는 시간(ms) — 없으면 HINT_MS */
  showMs?: number;
  /** 머리글(0.2.7~, core 가 정함 — 「지난 이야기」「찾아봄」「요점」 등). 없으면 장면 이름으로 */
  head?: string;
  /** 근거(받아쓴 문장 — 찾아봄은 「출처 <주소> · 문장」, 0.3.0~ 폰 화면에만) */
  detail?: string;
}

export const HINT_MS = 10_000;

const weekday = (i: number) => t("g2Hud.weekdays").split(" ")[i]!;
type Measure = (s: string) => number;

/** 2026-10-22 + 15:00 → "목 10/22 15:00" */
export function whenText(due: string | null, time: string | null): string {
  const parts: string[] = [];
  if (due) {
    const d = new Date(`${due}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) parts.push(`${weekday(d.getUTCDay())} ${d.getUTCMonth() + 1}/${d.getUTCDate()}`);
  }
  if (time) parts.push(time);
  return parts.join(" ");
}

/**
 * 글을 칸 폭에 맞춰 max 줄까지 나눈다(띄어쓰기에서 끊기를 좋아함). 넘치면 마지막 줄 끝을 "…"로.
 * measure: 글라스 글꼴 폭(pretext).
 */
export function wrapText(text: string, width: number, max: number, measure: Measure = getTextWidth): string[] {
  const out: string[] = [];
  let rest = text.replace(/\s+/g, " ").trim();
  while (rest && out.length < max) {
    if (measure(rest) <= width) {
      out.push(rest);
      break;
    }
    if (out.length === max - 1) {
      let m = rest.length - 1;
      while (m > 0 && measure(`${rest.slice(0, m).trimEnd()}…`) > width) m--;
      out.push(`${rest.slice(0, m).trimEnd()}…`);
      break;
    }
    let n = 1;
    while (n < rest.length && measure(rest.slice(0, n + 1)) <= width) n++;
    // 띄어쓰기가 줄 뒤쪽에 있으면 거기서 끊는다(낱말이 두 줄로 갈리지 않게)
    const sp = rest.lastIndexOf(" ", n);
    const cut = sp > n * 0.6 ? sp : n;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return out;
}

/** 주제 한 줄: core 가 보낸 머리글(head), 없으면 약속·기한은 「할 일?」(일정이면 「일정?」), 궁금증은 「궁금증 답」, 일정 확인은 「일정 확인」 */
export function hintTopic(h: Hint): string {
  if (h.head) return h.head;
  if (h.scene === "curious") return t("g2Hud.topicCurious");
  if (h.scene === "schedule") return t("g2Hud.topicSchedule");
  if (h.scene === "commitment") return h.kind === "event" ? t("g2Hud.topicEvent") : t("g2Hud.topicTask");
  return t("g2Hud.topicHint");
}

/** 내용 글: 약속·기한은 「제목 · 목 10/22까지」(일정은 「· 화 10/27 15:00」), 나머지는 제목 그대로 */
export function hintContent(h: Hint): string {
  const title = h.title.replace(/\s+/g, " ").trim();
  if (h.scene !== "commitment") return title;
  const when = whenText(h.due, h.time);
  return when ? `${title} · ${h.kind === "task" && h.due ? t("g2Hud.dueBy", { when }) : when}` : title;
}


/**
 * 힌트 칸 글 줄들(0.3.13~, 2026-11-03 사용자 「머리글을 OTTO 아이콘으로, 힌트 종류를 알릴 필요 없이 아이콘에 바로 내용」):
 * 내용만 lines 줄까지(넘치면 끝 「…」), 줄마다 앞에 indent(OTTO 아이콘 자리 띄어쓰기 — 둘째 줄부터도 같은 만큼 들여 써 글 시작이 맞는다).
 * 아이콘은 main 이 그림 칸(MOMO_BAND)으로 첫 줄 앞에 그린다. 0.3.11~0.3.12 는 「◆ 주제」 / 내용, 0.3.10 까지는 주제 / 빈 줄 / 내용.
 */
export function hintBlock(h: Hint, width: number, lines: number, measure: Measure = getTextWidth, indent = ""): string[] {
  return wrapText(hintContent(h), width - measure(indent), Math.max(1, lines), measure).map((l) => `${indent}${l}`);
}

/**
 * 지금 대화 요점 칸 글 줄들(core g2/recap.ts): 요점 하나에 한 줄(넘치면 끝 「…」, lines 개까지), 줄마다 앞에 indent(OTTO 아이콘 자리).
 * 0.3.13~ 힌트와 같은 모양 — 첫 줄 앞에 OTTO 아이콘 하나(main 그림 칸), 둘째 줄부터는 들여쓰기만(2026-11-03 사용자 「대화 요약도 새로운 방식」·「꽃은 항상 1개만」).
 * 0.3.11~0.3.12 는 「◇ 지금까지」 / 「· 요점」.
 */
export function recapBlock(points: readonly string[], width: number, lines: number, measure: Measure = getTextWidth, indent = ""): string[] {
  return points.slice(0, Math.max(1, lines)).map((p) => `${indent}${wrapText(p, width - measure(indent), 1, measure)[0] ?? ""}`);
}

/** 지금 떠 있는 카드 하나(새 카드가 오면 앞 카드를 바꾼다 — 앞 것은 OTTO 웹 기록에 남아 있다). 담기(누름)는 2026-10-28 없앴다 */
export class HintCard {
  private cur: { hint: Hint; until: number } | null = null;

  show(h: Hint, now: number): void {
    this.cur = { hint: h, until: now + (h.showMs && h.showMs > 0 ? h.showMs : HINT_MS) };
  }

  private settle(now: number): void {
    if (this.cur && now >= this.cur.until) this.cur = null;
  }

  /** 지금 보일 힌트 칸 글 줄들(없으면 null) */
  lines(now: number, width: number, lines: number, measure?: Measure, indent = ""): string[] | null {
    this.settle(now);
    return this.cur ? hintBlock(this.cur.hint, width, lines, measure, indent) : null;
  }

  /** 지금 떠 있는 카드 번호(core 힌트 id) — 없으면 null */
  currentId(now: number): number | null {
    this.settle(now);
    return this.cur ? this.cur.hint.id : null;
  }

  /** 다음에 화면이 바뀔 시각(카드가 사라질 때) — 없으면 null */
  nextChange(now: number): number | null {
    this.settle(now);
    return this.cur ? this.cur.until : null;
  }
}

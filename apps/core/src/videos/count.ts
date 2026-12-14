// 영상 글 편수 집계(U25): 기간 안에 만든 글 수 — 계획 셈(U26 source 「영상 글 편수」)이 쓴다.
// 「만든 날」은 머리말 created(로컬 시각 ISO)의 날짜 부분, 없으면(아카디브가 만든 옛 글) published 를 쓴다.
// from·to 는 YYYY-MM-DD 이고 양 끝을 포함한다(주는 월~일 — 기간 계산은 U26).
import { t as tr } from "../i18n.ts";
import type { PostMeta } from "./library.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 글을 만든 날(YYYY-MM-DD). 모르면 null */
export function postDay(p: Pick<PostMeta, "created" | "published">): string | null {
  const c = p.created.slice(0, 10);
  if (DAY.test(c)) return c;
  const d = p.published.slice(0, 10);
  return DAY.test(d) ? d : null;
}

export function countPostsBetween(posts: Pick<PostMeta, "created" | "published">[], from: string, to: string): number {
  if (!DAY.test(from) || !DAY.test(to)) throw new Error(tr("coreWork.workVideoBadRange"));
  let n = 0;
  for (const p of posts) {
    const d = postDay(p);
    if (d !== null && d >= from && d <= to) n++;
  }
  return n;
}

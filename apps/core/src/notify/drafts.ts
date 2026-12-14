// 오늘 띠·리듬 알림의 초안 제공자(U30). 스케줄러와 /api/today/strip 은 이 인터페이스만 부른다.
// 브리핑·정리 내용은 U31 이 제 제공자로 바꾼다(rhythm 서비스 setDraftProvider). 그 전까지는 할 일 수만 세는 기본 제공자.
import type { Todo } from "../todos/store.ts";
import { t } from "../i18n.ts";
import type { RhythmKind } from "./policy.ts";

export interface RhythmDraft {
  title: string;
  /** 푸시 한 줄·띠 본문 */
  body: string;
  /** 띠에 줄로 보일 것(예: 오늘 할 일 제안) */
  items?: string[];
  /** 브리핑·정리 전체(U31 — 재료·제안 번호·닿은/안 닿은 일·후보·빈 곳·돌아보기 자리). 띠 화면(U35a)이 읽는다 */
  briefing?: unknown;
}

export interface DraftProvider {
  /** 그 날짜의 초안. 낼 것이 없으면 null(예: 늦어지는 목표가 없는 주 중반 점검) */
  draft(kind: RhythmKind, day: string): RhythmDraft | null | Promise<RhythmDraft | null>;
  /**
   * 정한 시각에 낼 때(스케줄러 fire)만 부른다 — 모델(코치 턴)을 써서 그날 글을 확정한다(U31). 없으면 draft 를 쓴다.
   * 띠 API 는 draft 만 부른다(볼 때마다 모델을 부르지 않게).
   */
  compose?(kind: RhythmKind, day: string): RhythmDraft | null | Promise<RhythmDraft | null>;
}

export interface TodoReadPort {
  listToday(o?: { date?: string }): Todo[];
  listFinished(o?: { status?: "done" | "dropped"; from?: string; to?: string; limit?: number }): Todo[];
}

/** 기본 제공자: 할 일 수만(모델 없음). todos 서비스가 없으면 빈 글 */
export function defaultDraftProvider(todos: () => TodoReadPort | undefined): DraftProvider {
  return {
    draft(kind, day) {
      const td = todos();
      if (kind === "midweek") return null;
      if (kind === "briefing") {
        const list = td?.listToday({ date: day }) ?? [];
        return {
          title: t("coreNotify.rhythmBriefing"),
          body: list.length ? t("coreNotify.draftTodayCount", { count: list.length }) : t("coreNotify.draftTodayNone"),
          items: list.slice(0, 3).map((x) => x.title),
        };
      }
      const done = td?.listFinished({ status: "done", from: day, to: day, limit: 200 }) ?? [];
      const left = td?.listToday({ date: day }) ?? [];
      return { title: t("coreNotify.rhythmWrap"), body: t("coreNotify.draftWrap", { done: done.length, left: left.length }), items: done.slice(0, 3).map((x) => x.title) };
    },
  };
}

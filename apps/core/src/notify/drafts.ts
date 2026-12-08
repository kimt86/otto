// 오늘 띠·리듬 알림의 초안 제공자(U30). 스케줄러와 /api/today/strip 은 이 인터페이스만 부른다.
// 브리핑·정리 내용은 U31 이 제 제공자로 바꾼다(rhythm 서비스 setDraftProvider). 그 전까지는 할 일 수만 세는 기본 제공자.
import type { Todo } from "../todos/store.ts";
import type { RhythmKind } from "./policy.ts";

export interface RhythmDraft {
  title: string;
  /** 푸시 한 줄·띠 본문 */
  body: string;
  /** 띠에 줄로 보일 것(예: 오늘 할 일 제안) */
  items?: string[];
}

export interface DraftProvider {
  /** 그 날짜의 초안. 낼 것이 없으면 null(예: 늦어지는 목표가 없는 주 중반 점검) */
  draft(kind: RhythmKind, day: string): RhythmDraft | null | Promise<RhythmDraft | null>;
}

export interface TodoReadPort {
  listToday(o?: { date?: string }): Todo[];
  listFinished(o?: { status?: "done" | "dropped"; from?: string; to?: string; limit?: number }): Todo[];
}

/** 기본 제공자: 할 일 수만(모델 없음). todos 서비스가 없으면 빈 글 */
export function defaultDraftProvider(todos: () => TodoReadPort | undefined): DraftProvider {
  return {
    draft(kind, day) {
      const t = todos();
      if (kind === "midweek") return null;
      if (kind === "briefing") {
        const list = t?.listToday({ date: day }) ?? [];
        return {
          title: "아침 브리핑",
          body: list.length ? `오늘 할 일 ${list.length}개예요.` : "오늘 정한 할 일이 없어요.",
          items: list.slice(0, 3).map((x) => x.title),
        };
      }
      const done = t?.listFinished({ status: "done", from: day, to: day, limit: 200 }) ?? [];
      const left = t?.listToday({ date: day }) ?? [];
      return { title: "저녁 정리", body: `오늘 끝낸 할 일 ${done.length}개, 남은 할 일 ${left.length}개예요.`, items: done.slice(0, 3).map((x) => x.title) };
    },
  };
}

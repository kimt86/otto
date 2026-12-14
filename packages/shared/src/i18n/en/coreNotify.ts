// 자리 「coreNotify」(core) 영어 글 — ko/coreNotify.ts 와 열쇠가 같아야 한다(빠지거나 남으면 typecheck 가 깨진다).
import type { Shape } from "../index.ts";
import type ko from "../ko/coreNotify.ts";

export default {
  rhythmBriefing: "Morning briefing",
  rhythmWrap: "Evening wrap-up",
  rhythmMidweek: "Midweek check-in",
  deferredMore: { one: " There's also {count} postponed suggestion.", other: " There are also {count} postponed suggestions." },
  todoTitle: "To-do · {title}",
  todoBody: "It's time{when}.",
  todoDue: " · due {due}",
} satisfies Shape<typeof ko>;

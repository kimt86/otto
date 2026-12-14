// 자리 「common」(web) 영어 글 — ko/common.ts 와 열쇠가 같아야 한다(빠지거나 남으면 typecheck 가 깨진다).
import type { Shape } from "../index.ts";
import type ko from "../ko/common.ts";

export default {
  close: "Close",
  needsCheck: "Needs a look",
  notice: "Notice",
} satisfies Shape<typeof ko>;

// 자리 「plan」(web) 영어 글 — ko/plan.ts 와 열쇠가 같아야 한다(빠지거나 남으면 typecheck 가 깨진다).
import type { Shape } from "../index.ts";
import type ko from "../ko/plan.ts";

export default {} satisfies Shape<typeof ko>;

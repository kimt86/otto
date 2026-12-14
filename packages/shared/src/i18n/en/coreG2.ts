// 자리 「coreG2」(core) 영어 글 — ko/coreG2.ts 와 열쇠가 같아야 한다(빠지거나 남으면 typecheck 가 깨진다).
import type { Shape } from "../index.ts";
import type ko from "../ko/coreG2.ts";

export default {} satisfies Shape<typeof ko>;

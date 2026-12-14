// 자리 「relay」(relay) 영어 글 — ko/relay.ts 와 열쇠가 같아야 한다(빠지거나 남으면 typecheck 가 깨진다).
import type { Shape } from "../index.ts";
import type ko from "../ko/relay.ts";

export default {} satisfies Shape<typeof ko>;

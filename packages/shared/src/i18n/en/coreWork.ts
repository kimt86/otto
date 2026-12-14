// 자리 「coreWork」(core) 영어 글 — ko/coreWork.ts 와 열쇠가 같아야 한다(빠지거나 남으면 typecheck 가 깨진다). 갈래 파일은 en/coreWork/*.ts.
import type { Shape } from "../index.ts";
import type ko from "../ko/coreWork.ts";
import cc from "./coreWork/cc.ts";
import planChat from "./coreWork/planChat.ts";
import planData from "./coreWork/planData.ts";
import records from "./coreWork/records.ts";
import work from "./coreWork/work.ts";

export default { ...cc, ...planChat, ...planData, ...records, ...work } satisfies Shape<typeof ko>;

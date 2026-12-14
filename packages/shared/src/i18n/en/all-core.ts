// core 이 쓰는 자리 모음(en). 새 자리는 areas.ts 와 여기 한 줄씩(ko·en 둘 다).
import type { BundleShape } from "../index.ts";
import type ko from "../ko/all-core.ts";
import coreApi from "./coreApi.ts";
import coreNotify from "./coreNotify.ts";
import coreAgent from "./coreAgent.ts";
import coreG2 from "./coreG2.ts";
import coreWork from "./coreWork.ts";
import coreMisc from "./coreMisc.ts";

export default { coreApi, coreNotify, coreAgent, coreG2, coreWork, coreMisc } satisfies BundleShape<typeof ko>;

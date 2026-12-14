// relay 이 쓰는 자리 모음(en). 새 자리는 areas.ts 와 여기 한 줄씩(ko·en 둘 다).
import type { BundleShape } from "../index.ts";
import type ko from "../ko/all-relay.ts";
import relay from "./relay.ts";

export default { relay } satisfies BundleShape<typeof ko>;

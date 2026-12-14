// connectors 이 쓰는 자리 모음(en). 새 자리는 areas.ts 와 여기 한 줄씩(ko·en 둘 다).
import type { BundleShape } from "../index.ts";
import type ko from "../ko/all-connectors.ts";
import connectors from "./connectors.ts";

export default { connectors } satisfies BundleShape<typeof ko>;

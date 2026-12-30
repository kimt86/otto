// web 이 쓰는 자리 모음(en). 새 자리는 areas.ts 와 여기 한 줄씩(ko·en 둘 다).
import type { BundleShape } from "../index.ts";
import type ko from "../ko/all-web.ts";
import setup from "./setup.ts";
import shell from "./shell.ts";
import common from "./common.ts";
import today from "./today.ts";
import plan from "./plan.ts";
import records from "./records.ts";
import boards from "./boards.ts";
import errands from "./errands.ts";
import workshop from "./workshop.ts";
import session from "./session.ts";
import heard from "./heard.ts";
import otto from "./otto.ts";
import me from "./me.ts";
import tools from "./tools.ts";
import terminal from "./terminal.ts";
import voice from "./voice.ts";
import webMisc from "./webMisc.ts";

export default { setup, shell, common, today, plan, records, boards, errands, workshop, session, heard, otto, me, tools, terminal, voice, webMisc } satisfies BundleShape<typeof ko>;

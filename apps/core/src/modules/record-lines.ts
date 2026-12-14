// 한 줄 갈라 넣기 모듈(U28): 서비스 "records.line"(LineService)을 내주고, 도구 묶음 "records"(record_line·record_line_undo)를 agent 레지스트리에,
// 후보함 kind=record 넣기(candidates.setRecordSink)를 이 서비스에 잇는다. 경로 /api/records/line* 는 records 모듈이 /records/:app 앞에 붙인다.
// records·workout·custom-apps·candidates·agent 서비스를 쓰므로 그 뒤(modules/index.ts).
// light 모델은 구독 토큰이 있을 때만 단다(없으면 규칙이 못 읽은 줄은 failed). 모델은 줄이 들어올 때만 부른다(setup 에서 바깥을 건드리지 않음).
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { CandidateError } from "../candidates/store.ts";
import type { OttoModule } from "../core.ts";
import { LineService } from "../records/line.ts";
import { sdkLineModel } from "../records/line-model.ts";
import { RECORDS_READ_GUIDE, recordsReadAgentTool } from "../plan/tools.ts";
import { recordLineTools, RECORDS_GROUP, RECORDS_GUIDE } from "../records/line-tools.ts";
import { scheduleReadTool, SCHEDULE_READ_GUIDE } from "../records/schedule-tool.ts";
import { hasBrain } from "../brain/router.ts";
import { t } from "../i18n.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 한 줄 갈라 넣기·되돌리기(U28) */
    "records.line": LineService;
  }
}

export const recordLinesModule: OttoModule = {
  name: "record-lines",
  setup(ctx) {
    const records = ctx.services.get("records");
    const registry = ctx.services.get("records.registry");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!records || !registry) throw new Error("record-lines 모듈은 records 모듈 뒤에 와야 한다");
    const { cfg } = ctx;
    const dirs = agentDirs(cfg);
    const model = hasBrain(cfg, "light") ? sdkLineModel({ model: modelFor(cfg, "classify"), cwd: dirs.workDir, env: () => childEnv(cfg, dirs.configDir) }) : null;
    const lines = new LineService({
      repo: ctx.repo,
      records,
      registry,
      workout: ctx.services.get("workout"),
      custom: ctx.services.get("custom-apps"),
      model,
      bus: ctx.bus,
      log: ctx.log,
    });
    ctx.services.provide("records.line", lines);
    // 기록 읽기 records_read(F1-3 — MCP 와 같은 몸)는 같은 묶음에 addTools. 보관함은 레지스트리 앱이 아니라 읽히지 않는다
    const tools = ctx.services.get("agent")?.tools;
    if (tools) {
      tools.registerTools(RECORDS_GROUP, recordLineTools(lines), { guide: `${RECORDS_GUIDE} ${RECORDS_READ_GUIDE} ${SCHEDULE_READ_GUIDE}` });
      tools.addTools(RECORDS_GROUP, [recordsReadAgentTool(records, registry), scheduleReadTool(ctx.services)]);
    }
    // 후보함 kind=record 넣기 → 한 줄 갈라 넣기(들은 대화에서 나온 것이라 via voice). 못 읽으면 후보는 pending 그대로(400)
    ctx.services.get("candidates")?.setRecordSink(async (text, o) => {
      const r = await lines.submit(text, { via: "voice", actor: o.actor, candidateId: o.candidateId });
      if (r.line.status !== "applied") throw new CandidateError("invalid", t("coreApi.lineNotice", { notice: r.notice, id: r.line.id }));
      return { lineId: r.line.id, undo: (actor) => void lines.undo(r.line.id, actor) };
    }, (lineId, actor) => {
      // 후보 넣기 되돌리기(G1-5): 이미 손으로 되돌린 줄이면 그대로 둔다
      if (records.getLine(lineId)?.status === "applied") lines.undo(lineId, actor);
    });
  },
};

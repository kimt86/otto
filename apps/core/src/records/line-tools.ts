// 한 줄 갈라 넣기 도구(U28): 레지스트리 묶음 "records" — record_line(한 줄 → 기록)·record_line_undo(되돌리기).
// 기록은 OTTO 자신의 DB(O-15)이고 결과 알림 + 되돌리기가 안전장치라 승인 카드 없이 바로(direct — 기억 도구와 같은 종류). 감사 로그 actor agent.
// 바깥(Google 등)에 닿지 않는다. 뒤 단위(U45 records_read)는 registry.addTools("records", …) 로 더한다.
import { z } from "zod";
import { fail, ottoTool, text, type OttoTool } from "../agent/registry.ts";
import { t } from "../i18n.ts";
import { LineError, type LineService } from "./line.ts";

export const RECORDS_GROUP = "records";

export const RECORDS_GUIDE = [
  // i18n-ignore — 모델 지시문
  "사용자가 먹은 것·쓴 돈·운동·몸무게 같은 하루 기록을 말하면 record_line 에 그 말 한 줄을 그대로 넘겨요(OTTO 가 가계부·식사·운동 등에 갈라 넣어요).",
  // i18n-ignore — 모델 지시문
  "결과로 어디에 넣었는지와 줄 번호가 와요 — 사용자에게 그대로 짧게 알려 줘요. 잘못 넣었다고 하면 record_line_undo 로 그 줄을 되돌려요(그 줄로 만든 기록이 모두 지워져요).",
].join(" ");

export function recordLineTools(lines: LineService): OttoTool[] {
  return [
    ottoTool({
      kind: "direct",
      name: "record_line",
      description:
        // i18n-ignore — 도구 설명(모델 지시문)
        "말·글 한 줄을 기록에 갈라 넣는다(예: '점심 김치찌개 12,000원' → 가계부 지출 + 식사, '5km 32분 뛰었어' → 러닝). 바로 넣고, 되돌리기는 record_line_undo. 사용자가 한 말을 고치지 말고 그대로 넘긴다.",
      // i18n-ignore — 입력 설명(모델 지시문)
      input: { text: z.string().trim().min(1).max(2000).describe("기록할 한 줄(사용자 말 그대로)") },
      run: async ({ text: line }) => {
        const r = await lines.submit(line, { via: "text", actor: "agent" });
        if (r.line.status !== "applied") return fail(t("coreWork.recordsToolLine", { id: r.line.id, notice: r.notice }));
        return text(t("coreWork.recordsToolLineUndoHint", { id: r.line.id, notice: r.notice }));
      },
    }),
    ottoTool({
      kind: "direct",
      name: "record_line_undo",
      // i18n-ignore — 도구 설명(모델 지시문)
      description: "record_line 으로 넣은 한 줄을 되돌린다 — 그 줄로 만든 기록을 모두 지운다. line_id 는 record_line 결과의 [줄 N].",
      input: { line_id: z.number().int().positive() },
      run: async ({ line_id }) => {
        try {
          return text(lines.undo(line_id, "agent").notice);
        } catch (e) {
          if (e instanceof LineError) return fail(e.message);
          throw e;
        }
      },
    }),
  ];
}

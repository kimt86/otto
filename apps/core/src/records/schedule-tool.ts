// 비서 일정 읽기 도구(H4-3): 기록 캘린더(rec_calendar)의 반복·기간 일정을 날마다 펼쳐 시작 순으로 내준다.
// 펼침 규칙은 records/calendar-items.ts recordItemsIn 한 곳 — 여기서 다시 쓰지 않는다. 읽기만(DB), 바깥 호출 없음.
// 일정 질문은 Google 일정 도구(calendar_list_events)와 이 도구를 함께 본다(SCHEDULE_READ_GUIDE).
import { localHm, zonedMs } from "@otto/shared/tz";
import { z } from "zod";
import { fail, ottoTool, text, type OttoTool } from "../agent/registry.ts";
import { addDays, kstDate } from "../calendar-pick.ts";
import type { Services } from "../core.ts";
import { t } from "../i18n.ts";
import { byStart, recordItemsIn, type RecordCalItem } from "./calendar-items.ts";

/** 한 번에 읽는 기간 상한(일, 양 끝 포함) */
export const SCHEDULE_MAX_DAYS = 31;

export const SCHEDULE_READ_GUIDE =
  // i18n-ignore — 모델 지시문
  "일정 질문(오늘·내일·이번 주 일정)은 Google 일정 도구와 schedule_read 를 함께 봐요 — schedule_read 는 OTTO 기록 캘린더의 매주 반복·여러 날 일정을 날마다 펼쳐 줘요(from·to 는 YYYY-MM-DD, 최대 31일).";

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const hm = (iso: string) => localHm(Date.parse(iso));

function lineOf(it: RecordCalItem, day: string): string {
  const wd = t("coreWork.recordsWeekdays").split(",")[new Date(`${day}T00:00:00Z`).getUTCDay()];
  const head = `${day} (${wd})`;
  const title = it.summary ?? t("coreWork.recordsNoTitle");
  const s = it.start?.dateTime;
  if (!s) {
    const first = it.start?.date ?? day;
    const last = it.end?.date ? addDays(it.end.date, -1) : first;
    return `${head} ${t("coreWork.recordsAllDay")}  ${title}${last > first ? ` (${first} ~ ${last})` : ""}`;
  }
  const e = it.end?.dateTime;
  const sd = kstDate(Date.parse(s));
  const ed = e ? kstDate(Date.parse(e)) : sd;
  return `${head} ${hm(s)}${e ? ` ~ ${hm(e)}` : ""}  ${title}${ed > sd ? ` (${sd} ~ ${ed})` : ""}`;
}

export function scheduleReadTool(services: Services): OttoTool {
  return ottoTool({
    kind: "read",
    name: "schedule_read",
    // i18n-ignore — 도구 설명(모델 지시문)
    description: `OTTO 기록 캘린더의 일정을 from..to(YYYY-MM-DD, 한국 날짜, 최대 ${SCHEDULE_MAX_DAYS}일)로 읽는다 — 매주 반복·여러 날 일정을 날마다 펼쳐 날짜·시작 순으로 준다(읽기만). Google 일정은 Google 일정 도구로 따로 본다. 기록 캘린더가 없으면 빈 결과.`,
    // i18n-ignore — 입력 설명(모델 지시문)
    input: { from: z.string().describe("첫날 YYYY-MM-DD"), to: z.string().optional().describe("끝날 YYYY-MM-DD(없으면 첫날 하루)") },
    run: async ({ from, to }) => {
      const end = to ?? from;
      if (!isDay(from) || !isDay(end)) return fail(t("coreWork.recordsSchedErrDay"));
      if (end < from) return fail(t("coreWork.recordsSchedErrOrder"));
      const n = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
      if (n > SCHEDULE_MAX_DAYS) return fail(t("coreWork.recordsSchedErrMax", { max: SCHEDULE_MAX_DAYS }));
      const lines: string[] = [];
      for (let i = 0; i < n; i++) {
        const day = addDays(from, i);
        const ms = zonedMs(day, "12:00");
        for (const it of byStart(recordItemsIn(services, ms, ms))) lines.push(lineOf(it, day));
      }
      return text(lines.length ? lines.join("\n") : t("coreWork.recordsSchedEmpty"));
    },
  });
}

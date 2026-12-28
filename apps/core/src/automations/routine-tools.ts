// 자동화 도구 묶음 "automations"(O-118) — 등록·고치기·지우기를 대화로 한다. i18n-ignore-file — 도구 설명·결과(모델이 읽는 글)
// 사용자가 방금 시킨 말이 있어야 바꾼다. 자동화가 스스로 도는 차례와 바깥 앱을 거친 말에서는 묶음을 닫는다(registry automationBlock·externalBlock).
import { localDay, localHm } from "@otto/shared/tz";
import { z } from "zod";
import { fail, ottoTool, text, type OttoTool, type ToolResult } from "../agent/registry.ts";
import type { Registered } from "../approvals/service.ts";
import { ASKED_MS } from "../screen/tools.ts";
import { t } from "../i18n.ts";
import { EVERY_MIN, RoutineError, type Routine, type RoutineService, type When } from "./routines.ts";
import { AutomationError, type AutomationService } from "./service.ts";

export const AUTO_GROUP = "automations";
export const ACTION_AUTO_MODE = "automation.no_ask";
export const AUTO_GUIDE = [
  "자동화 — 때가 되거나 알림이 오면 OTTO 가 스스로 도는 일. 등록·고치기·끄기·지우기는 이 대화에서만 하고, 사용자는 OTTO 화면 입력 줄 위 「자동화」에서 본다.",
  "사용자가 「매일 …해 줘」「…오면 알려 줘」처럼 되풀이되거나 조건이 있는 일을 시키면 auto_save 로 등록한다. 시각이 정해진 할 일 하나를 잊지 않게 해 달라는 것이면 할 일로 넣는다.",
  "때나 할 일이 정말 모호할 때만 한 번 묻는다. 등록했으면 이름·언제·무엇을 한다는 것을 한두 문장으로 말한다.",
  "ask 에는 그때 처음 보는 사람도 할 수 있게 다 적는다: 어디서 무엇을 읽고, 무엇을 만들어, 어떤 때는 조용히 넘어갈지. 방·사람 이름은 사용자가 말한 그대로 적는다.",
  "카카오톡 방 글로 깨우려면 when.kind=notice, app=카카오톡, from=방이나 사람 이름. 이것은 아이폰 알림으로 오는 것만 본다(알림을 끈 방은 안 온다). 알림이 안 오는 방은 every 나 time 으로 kakao_read_messages 를 읽게 한다. 그러면 그 방이 읽음 처리된다고 알려 준다.",
  "카카오톡·메일 보내기 같은 바깥 쓰기는 자동화가 돌 때도 승인 카드로 묻는다. 사용자가 저절로 보내지기를 바라면 그렇게는 안 된다고 말한다.",
  "id 는 도구에만 쓰고 답에는 이름만 적는다. id 가 meetup·cancel·coach 인 셋은 만들어 둔 테니스 자동화다. auto_builtin 으로 켜고 끄고, 지워 달라면 끈다. 묻지 않고 하게 바꾸는 것만 auto_builtin_no_ask(승인 카드).",
].join("\n- ");

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM");
export const whenInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("time"),
    times: z.array(hm).min(1).max(12),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional().describe("요일. 0=일 … 6=토. 없으면 매일"),
    monthday: z.number().int().min(1).max(31).optional().describe("매달 며칠"),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), "없는 날짜").optional().describe("한 번만 할 날짜"),
  }),
  z.object({ kind: z.literal("every"), minutes: z.number().int().min(EVERY_MIN).max(1440), from: hm.optional(), to: hm.optional() }),
  z.object({
    kind: z.literal("notice"),
    app: z.string().trim().min(1).max(40).optional().describe("알림을 낸 앱 이름(카카오톡·메시지·Gmail·토스 …)"),
    from: z.string().trim().min(1).max(100).optional().describe("보낸 사람이나 방 이름"),
    words: z.array(z.string().trim().min(1).max(60)).max(10).optional().describe("글에 이 가운데 하나가 있을 때만"),
  }),
]);

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
export function whenKo(w: When): string {
  if (w.kind === "every") return `${w.from || w.to ? `${w.from ?? "00:00"}~${w.to ?? "24:00"} ` : ""}${w.minutes}분마다`;
  if (w.kind === "notice") return `알림이 오면(${[w.app, w.from, w.words?.length ? `글에 ${w.words.join("·")}` : ""].filter(Boolean).join(" · ")})`;
  const at = w.times.join("·");
  return w.date ? `${w.date} ${at} 한 번` : w.monthday ? `매달 ${w.monthday}일 ${at}` : w.days?.length ? `매주 ${w.days.map((d) => DAYS[d]).join("·")} ${at}` : `매일 ${at}`;
}
const stamp = (iso: string) => `${localDay(Date.parse(iso))} ${localHm(Date.parse(iso))}`;
const lineOf = (r: Routine) =>
  [
    `${r.id} · 「${r.name}」 · ${whenKo(r.when)} · ${r.on ? "켜짐" : "꺼짐"}`,
    `  할 일: ${r.ask}`,
    `  ${[r.nextAt && `다음 ${stamp(r.nextAt)}`, r.last && `지난번 ${stamp(r.last.at)} ${r.last.ok ? "" : "안 됨 "}${r.last.text}`, r.pending && "곧 돎"].filter(Boolean).join(" · ") || "아직 안 돎"}`,
  ].join("\n");

const BUILTIN = { meetup: "모임 등록", cancel: "인원 확인과 취소", coach: "코치님 요청" } as const;
const builtinId = z.enum(["meetup", "cancel", "coach"]);

export interface AutoToolsDeps {
  routines: RoutineService;
  builtin: AutomationService;
  /** 그 대화의 마지막 사용자 말 시각(시킨 일인지 확인) */
  lastUserAt(threadId: string): string | null;
  now?: (() => number) | undefined;
}

export function autoTools(d: AutoToolsDeps): OttoTool[] {
  const change = (threadId: string, run: () => ToolResult): ToolResult => {
    const at = d.lastUserAt(threadId);
    if (at === null || (d.now?.() ?? Date.now()) - Date.parse(at) > ASKED_MS) return fail("사용자가 방금 시킨 일이 아니라 자동화를 바꿀 수 없다");
    try {
      return run();
    } catch (e) {
      if (e instanceof RoutineError || e instanceof AutomationError) return fail(e.message);
      throw e;
    }
  };
  const builtins = () => {
    const v = d.builtin.view();
    const s = v.settings;
    return [
      ...(["meetup", "cancel", "coach"] as const).map(
        (k) => `${k} · 「${BUILTIN[k]}」 · ${s.on[k] ? "켜짐" : "꺼짐"} · ${k === "coach" ? `대화 「${s.coach}」` : `방 「${s.room}」 · ${s.mode[k] === "auto" ? "묻지 않고 함" : "카드로 물음"}`}`,
      ),
      ...v.meetups.filter((m) => !m.over).map((m) => `  모임 ${m.title} · ${m.courtText} · ${m.stage}${m.attending === null ? "" : ` · 참석 ${m.attending}명`}${m.blocked ? ` · ${m.blocked}` : ""}`),
    ];
  };
  return [
    ottoTool({
      kind: "read",
      name: "auto_list",
      description: "등록된 자동화 전부(id·이름·때·할 일·다음·지난번 결과)와 만들어 둔 테니스 자동화 셋의 상태.",
      input: {},
      run: async () => text([...(d.routines.all().map(lineOf).length ? d.routines.all().map(lineOf) : ["(말로 등록한 자동화 없음)"]), "", "만들어 둔 것:", ...builtins()].join("\n")),
    }),
    ottoTool({
      kind: "direct",
      name: "auto_save",
      description: "자동화를 등록하거나(id 없이 name·ask·when 모두) 고친다(id 와 바꿀 칸만). 끄고 켜기는 on.",
      input: {
        id: z.string().max(20).optional(),
        name: z.string().trim().min(1).max(40).optional().describe("짧은 이름(「아침 날씨」)"),
        ask: z.string().trim().min(1).max(2000).optional().describe("돌 때마다 할 일"),
        when: whenInput.optional(),
        on: z.boolean().optional(),
      },
      run: async (a, ctx) =>
        change(ctx.threadId, () => {
          const w = a.when as When | undefined;
          if (w?.kind === "notice" && !w.app && !w.from && !w.words?.length) return fail("알림을 고를 조건이 하나는 있어야 한다(app·from·words)");
          if (w?.kind === "every" && w.from && w.to && w.from >= w.to) return fail("from 은 to 보다 앞이어야 한다");
          return text(`${a.id ? "고쳤다" : "등록했다"}:\n${lineOf(d.routines.save({ ...a, when: w }))}`);
        }),
    }),
    ottoTool({
      kind: "direct",
      name: "auto_remove",
      description: "말로 등록한 자동화 하나를 지운다. 사용자가 지워 달라고 한 것만.",
      input: { id: z.string().max(20) },
      run: async ({ id }, ctx) => change(ctx.threadId, () => text(`지웠다:\n${lineOf(d.routines.remove(id))}`)),
    }),
    ottoTool({
      kind: "direct",
      name: "auto_run",
      description: "말로 등록한 자동화를 지금 한 번 돌린다(시험해 보기). 이 답이 끝난 뒤 바로 돌고, 결과는 다음 말로 나온다.",
      input: { id: z.string().max(20) },
      run: async ({ id }, ctx) => change(ctx.threadId, () => text(`이 답이 끝나면 돈다: 「${d.routines.runNow(id).name}」`)),
    }),
    ottoTool({
      kind: "direct",
      name: "auto_builtin",
      description: "만들어 둔 테니스 자동화의 켬/끔, 방(room)·코치 대화(coach), 카드로 묻기로 되돌리기(ask:true). 방을 바꾸면 등록·취소는 다시 카드로 묻는다.",
      input: { id: builtinId, on: z.boolean().optional(), ask: z.literal(true).optional(), room: z.string().trim().min(1).max(200).optional(), coach: z.string().trim().min(1).max(200).optional() },
      run: async (a, ctx) =>
        change(ctx.threadId, () => {
          const mode = a.room ? { meetup: "ask" as const, cancel: "ask" as const } : a.ask && a.id !== "coach" ? { [a.id]: "ask" as const } : undefined;
          d.builtin.setSettings({ room: a.room, coach: a.coach, on: a.on === undefined ? undefined : { [a.id]: a.on }, mode });
          return text(["바꿨다:", ...builtins()].join("\n"));
        }),
    }),
    ottoTool({
      kind: "write",
      name: "auto_builtin_no_ask",
      action: ACTION_AUTO_MODE,
      description: "테니스 모임 등록(meetup)이나 취소·환불(cancel)을 앞으로 카드 없이 하게 바꾼다. 사용자가 그렇게 해 달라고 했을 때만. 승인 카드로 한 번 확인받는다.",
      input: { id: z.enum(["meetup", "cancel"]) },
      propose: ({ id }) => ({ summary: t("coreNotify.autoNoAskSummary", { name: BUILTIN[id] }), detail: t(id === "meetup" ? "coreNotify.autoNoAskMeetup" : "coreNotify.autoNoAskCancel"), payload: { id } }),
    }),
  ];
}

export const autoModeAction = (builtin: AutomationService): Registered => ({
  id: ACTION_AUTO_MODE,
  kind: "write",
  alwaysAsk: true,
  get label() {
    return t("coreNotify.autoNoAskLabel");
  },
  execute: async (p) => {
    const { id } = p as { id: "meetup" | "cancel" };
    builtin.setSettings({ mode: { [id]: "auto" } });
    return { text: t("coreNotify.autoNoAskDone", { name: BUILTIN[id] }) };
  },
});

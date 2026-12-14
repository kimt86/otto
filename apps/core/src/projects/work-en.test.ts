// 영어판(O-51 ②-2b) 갈래 「work」: 프로젝트·맡긴 일·보관함·영상 쪽 core 글이 주인 언어 en 이면 영어, ko 면 지금 글 그대로.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.ts";
import { errandNotice, type Errand } from "../tasks/errand.ts";
import { replResult } from "../tasks/aside-cli.ts";
import { whenText } from "../tasks/routines.ts";
import { ruleBrief, type BriefMaterial } from "./brief.ts";
import { classifyByRule } from "./dispatch-rules.ts";

const at = "DTSTART;TZID=Asia/Seoul:20261208T085400\nRRULE:";
const NOW = Date.parse("2026-12-11T05:20:00Z");
const MAT: BriefMaterial = {
  name: "fake",
  doc: null,
  sessions: [
    { name: "a", state: "working", at: "2026-12-11T04:00:00Z", prompt: "make the video", last: null, task: null, did: null, wait: null },
    { name: "b", state: "needs_attention", at: "2026-12-10T04:00:00Z", prompt: null, last: null, task: null, did: null, wait: null },
  ],
  tasks: [{ title: "find refs", status: "running", at: "2026-12-08T00:00:00Z" }],
  commits: [{ repo: "r", lines: [{ subject: "fix", date: "2026-12-10T10:00:00+09:00" }] }],
  notes: [],
};
const ERRAND: Errand = {
  id: "c1",
  asideId: "s",
  account: null,
  source: "otto",
  title: "Weekend spots",
  status: "failed",
  error: null,
  progress: null,
  projectId: null,
  pinnedAt: null,
  turnAt: "2026-12-11T01:00:00Z",
  createdAt: "",
  updatedAt: "",
  state: "check",
  settled: false,
  why: "consent",
  ask: "OK to book?",
  result: null,
};

afterEach(() => {
  setLanguage("ko");
});

describe("work 갈래 en", () => {
  it("루틴 때 글(RRULE)", () => {
    setLanguage("en");
    expect(whenText(`${at}FREQ=WEEKLY;BYDAY=TU`)).toBe("Every week on Tue 08:54");
    expect(whenText(`${at}FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=7;BYMINUTE=5`)).toBe("Weekdays 07:05");
    expect(whenText(`${at}FREQ=MONTHLY`)).toBe("Every month on day 8 08:54");
    expect(whenText(`${at}FREQ=HOURLY;INTERVAL=2`)).toBe("Every 2 hours");
    expect(whenText(`${at}FREQ=DAILY;COUNT=1`)).toBe("Once");
  });

  it("「지금 상황」 규칙 문장 — 셈 꼴, 날짜, 맡긴 일 상태", () => {
    setLanguage("en");
    const r = ruleBrief(MAT, NOW);
    expect(r[0]).toBe("2 sessions were active in the last 3 days.");
    expect(r).toContain("1 session is running now.");
    expect(r).toContain("1 session is waiting for approval.");
    expect(r).toContain('Last commit (Dec 10): "fix"');
    expect(r.join(" ")).not.toMatch(/[가-힣]/);
  });

  it("심부름 알림·대본 시간 넘김·보낼 곳 까닭", () => {
    setLanguage("en");
    expect(errandNotice(ERRAND)?.title).toBe("Errand · Needs your approval");
    expect(replResult({ code: null, stdout: "", stderr: "", timedOut: true }, 1).error).toBe("Stopped after hitting the time limit");
    expect(classifyByRule("hello there", { hasCodePlace: true }).reason).toBe("No rule keywords");
  });

  it("ko 는 지금 글 그대로(바이트 같음)", () => {
    expect(whenText(`${at}FREQ=WEEKLY;INTERVAL=2;BYDAY=SA`)).toBe("2주마다 토요일 08:54");
    expect(errandNotice(ERRAND)?.title).toBe("심부름 · 승인이 필요해요");
    expect(ruleBrief({ ...MAT, commits: [] }, NOW)).toContain("맡긴 일 「find refs」 — 하는 중.");
    expect(classifyByRule("버그 고쳐줘", { hasCodePlace: false }).reason).toBe("코드 일로 보이지만(고쳐·버그) 이 프로젝트에 저장소·세션이 없습니다");
  });
});

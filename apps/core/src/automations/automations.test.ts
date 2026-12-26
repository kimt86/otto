// 자동화(O-116) 시험: 문자 읽기·셈(rules)과, 가짜 카카오톡·Aside 로 등록 → 확인 → 취소·공지 → 환불의 길. 사람·방 이름은 지어낸 것.
import { DatabaseSync } from "node:sqlite";
import { zonedMs } from "@otto/shared/tz";
import { beforeEach, describe, expect, it } from "vitest";
import { ApprovalService } from "../approvals/service.ts";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { KakaoError, type KakaoEvent } from "../kakaotalk/tools.ts";
import { PolicyFile } from "../policy/policy.ts";
import { coachAnswer, countAttend, parseBooking } from "./rules.ts";
import { AutomationService, KV } from "./service.ts";
import { asideResult } from "./texts.ts";

const ROOM = "테니스 모임방";
const COACH = "코치";
const at = (day: string, hm: string) => zonedMs(day, hm, "Asia/Seoul");
const sms = (what: string) => ({ app: "메시지", title: "스포원 스포츠센터", subtitle: "", body: `[Web발신]\n부산시설공단-${what} 예약이 완료되었습니다.` });
// 2027-01-09 은 토요일
const APPLY = "[실외]테니스/실외테니스장(10번) 2027/01/09 14:00~16:00";
const PAID = "실외테니스장(10번) 2027/01/09 14:00~16:00";

describe("읽기와 셈", () => {
  it("신청 문자와 결제 뒤 문자를 가른다", () => {
    expect(parseBooking(sms(APPLY))).toEqual({ date: "2027-01-09", start: "14:00", end: "16:00", court: "10번", indoor: false, paid: false });
    expect(parseBooking(sms(PAID))?.paid).toBe(true);
    expect(parseBooking(sms("[실내]테니스/실내테니스장(4번) 2027/01/02 06:00~08:00"))).toMatchObject({ court: "4번", indoor: true, paid: false });
    expect(parseBooking({ ...sms(APPLY), app: "카카오톡" })).toBeNull();
  });
  it("답하지 않은 본인은 세고, 불참을 누른 본인은 세지 않는다", () => {
    expect(countAttend([{ me: true }, { attend: 1 }, { attend: 2 }, { attend: 3 }])).toEqual({ count: 2, known: true });
    expect(countAttend([{ me: true, attend: 2 }, { attend: 1 }]).count).toBe(1);
    expect(countAttend(undefined)).toEqual({ count: 1, known: false });
  });
  it("Aside 답은 마지막 결과 줄만 믿는다", () => {
    expect(asideResult("했어요\n**결과: 접수됨 (100001)**")).toEqual({ ok: true, text: "접수됨 (100001)" });
    expect(asideResult("결과: 접수됨\n다시 보니\n결과: 못함 (위약금 800원)")?.ok).toBe(false);
    expect(asideResult("환불신청이 접수됐어요")).toBeNull();
  });
  it("코치 답의 꼴이 틀리면 null, 할 일이 아니면 none", () => {
    expect(coachAnswer('{"kind":"none"}')).toBe("none");
    expect(coachAnswer("모르겠어요")).toBeNull();
    expect(coachAnswer('{"kind":"court","date":"2027-01-09","start":"14:00","end":"12:00","court":"1번","summary":"코트"}')).toMatchObject({ kind: "court", end: null, court: "1번" });
  });
});

function world() {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const repo = new Repo(db);
  const bus = new EventBus(repo);
  const approvals = new ApprovalService({ repo, bus, policy: new PolicyFile("/none/policy.yaml") });
  const w = {
    now: at("2027-01-02", "09:00"),
    events: [] as KakaoEvent[],
    login: true,
    sent: [] as string[],
    created: 0,
    sendFails: false,
    notes: [] as string[],
    answer: "",
    asideStatus: "running",
    prompts: [] as string[],
    model: '{"kind":"none"}',
    asked: 0,
    reads: 0,
  };
  const make = () =>
    new AutomationService({
      repo, bus, approvals,
      kakao: () => ({
        events: async (d) => (w.reads++, w.login ? w.events.filter((e) => e.start.startsWith(d)) : null),
        event: async (id) => {
          if (!w.login) throw new KakaoError(401, "expired");
          const e = w.events.find((x) => x.id === id);
          if (!e) throw new KakaoError(404, "gone");
          return e;
        },
        roomCalendars: async () => {
          if (!w.login) throw new KakaoError(401, "expired");
          return [{ id: "c1", name: ROOM }, { id: "c2", name: "다른 방" }];
        },
        createRoomEvent: async (e) => {
          const made: KakaoEvent = { id: `e${++w.created}`, title: e.title, start: e.start, end: e.end, team: true, editable: true, chat: ROOM, members: [{ me: true }] };
          w.events.push(made);
          return made;
        },
        deleteRoomEvent: async (id) => void (w.events = w.events.filter((e) => e.id !== id)),
        send: async (chat, text) => {
          if (w.sendFails) throw new Error("닿지 않음");
          w.sent.push(`${chat}|${text}`);
          return { ok: true, chat };
        },
        calendarLogin: async () => ({ state: "done" }),
      }),
      aside: () => ({
        start: (text: string) => (w.prompts.push(text), { id: "a1" }) as never,
        chat: () => ({ id: "a1", status: w.asideStatus, error: null }) as never,
        messages: () => [{ role: "aside", kind: "answer", text: w.answer }] as never,
        quiet: () => {},
      }),
      ask: async () => (w.asked++, w.model),
      notify: async (n) => void w.notes.push(n.title),
      seed: { room: ROOM, coach: COACH },
      now: () => w.now,
    });
  const s = make();
  let n = 0;
  const phone = (x: { app: string; title: string; subtitle: string; body: string }) =>
    db.prepare("INSERT INTO phone_notifications (app, title, subtitle, body, received_at, source, hash, created_at) VALUES (?,?,?,?,?,?,?,?)").run(x.app, x.title, x.subtitle, x.body, new Date(w.now).toISOString(), "t", String(++n), new Date(w.now).toISOString());
  const pending = () => repo.listApprovals({ status: "pending" });
  const m = () => s.view().meetups[0]!;
  return { w, repo, approvals, s, make, phone, pending, m };
}
type World = ReturnType<typeof world>;

describe("모임 등록 → 확인 → 취소 → 환불", () => {
  let x: World;
  beforeEach(() => void (x = world()));
  const post = async () => {
    x.phone(sms(APPLY));
    x.phone(sms(PAID));
    await x.s.tick();
    await x.approvals.approve(x.pending()[0]!.id);
    await x.s.tick();
  };

  it("결제 뒤 문자가 오면 카드로 묻고, 승인하면 한 번만 올린다", async () => {
    x.phone(sms(APPLY));
    await x.s.tick();
    expect(x.pending()).toHaveLength(0);
    x.phone(sms(PAID));
    await x.s.tick();
    await x.s.tick();
    expect(x.pending()).toHaveLength(1);
    expect(x.w.created).toBe(0);
    await x.approvals.approve(x.pending()[0]!.id);
    await x.s.tick();
    expect(x.w.created).toBe(1);
    expect(x.m()).toMatchObject({ stage: "posted", attending: 1, adopted: false });
  });
  it("결제를 못 본 예약은 한 시간 뒤 그 사실을 적어 묻는다. 평일 예약은 올리지 않는다", async () => {
    x.phone(sms(APPLY));
    x.phone(sms("[실외]테니스/실외테니스장(서브코트) 2027/01/08 08:00~10:00"));
    x.w.now += 61 * 60_000;
    await x.s.tick();
    expect(x.s.view().meetups).toHaveLength(1);
    expect(x.pending()[0]!.detail).toContain("결제가 끝났는지 확인하지 못했어요");
  });
  it("결제를 기다리는 예약이 둘이면 토스 알림을 어느 쪽에도 붙이지 않는다", async () => {
    x.phone(sms(APPLY));
    x.phone(sms("[실외]테니스/실외테니스장(서브코트) 2027/01/08 08:00~10:00"));
    x.phone({ app: "토스", title: "8,000원 결제", subtitle: "", body: "카드 | 부산시설공단" });
    await x.s.tick();
    expect(x.m().courts[0]!.paid).toBe(false);
  });
  it("방에 이미 있는 일정은 새로 올리지 않고 이어받는다", async () => {
    x.w.events.push({ id: "mine", title: "모임", start: "2027-01-09T14:00", end: "2027-01-09T16:00", team: true, editable: true, chat: ROOM, members: [{ me: true }] });
    x.phone(sms(PAID));
    await x.s.tick();
    expect(x.pending()).toHaveLength(0);
    expect(x.m()).toMatchObject({ stage: "posted", adopted: true });
  });
  it("정오에 2명이면 그대로 둔다", async () => {
    await post();
    x.w.events[0]!.members!.push({ attend: 1 });
    x.w.now = at("2027-01-08", "11:59");
    await x.s.tick();
    expect(x.m().stage).toBe("posted");
    x.w.now = at("2027-01-08", "12:00");
    await x.s.tick();
    expect(x.m()).toMatchObject({ stage: "kept", attending: 2 });
    expect(x.pending()).toHaveLength(0);
  });
  it("모자라면 취소·공지를 묻고, 그다음 환불을 따로 묻고, 결과 줄이 있어야 접수로 본다", async () => {
    await post();
    x.w.now = at("2027-01-08", "12:00");
    await x.s.tick();
    expect(x.w.events).toHaveLength(1);
    await x.approvals.approve(x.pending()[0]!.id);
    await x.s.tick();
    expect(x.w.events).toHaveLength(0);
    expect(x.w.sent).toHaveLength(1);
    expect(x.w.prompts).toHaveLength(0);
    await x.approvals.approve(x.pending()[0]!.id);
    await x.s.tick();
    expect(x.w.prompts[0]).toContain("실외 10번 코트");
    expect(x.m().stage).toBe("refunding");
    x.w.asideStatus = "done";
    x.w.answer = "결과: 접수됨 (100001)";
    await x.s.tick();
    expect(x.m().stage).toBe("refund_requested");
    x.phone({ app: "메시지", title: "스포원", subtitle: "", body: "대관 결제취소가 처리완료되었습니다[부산시설공단]" });
    await x.s.tick();
    expect(x.m().stage).toBe("refunded");
  });
  it("카드를 기다리는 사이 2명이 되면 승인해도 취소하지 않는다", async () => {
    await post();
    x.w.now = at("2027-01-08", "12:00");
    await x.s.tick();
    x.w.events[0]!.members!.push({ attend: 1 });
    await x.approvals.approve(x.pending()[0]!.id);
    await x.s.tick();
    expect(x.w.events).toHaveLength(1);
    expect(x.w.sent).toHaveLength(0);
    expect(x.m().stage).toBe("kept");
  });
  it("캘린더 로그인이 끊기면 취소하지 않고 한 번 알린다", async () => {
    await post();
    x.w.login = false;
    x.w.now = at("2027-01-08", "12:00");
    await x.s.tick();
    expect(x.pending()).toHaveLength(0);
    expect(x.m()).toMatchObject({ stage: "posted", blocked: "톡캘린더 로그인이 끊겨 있어요." });
    expect(x.s.view().calendarOk).toBe(false);
    x.w.login = true;
    await x.s.login(false);
    await x.s.tick();
    expect(x.pending()).toHaveLength(1);
  });
  it("로그인이 끊긴 것을 안 뒤에는 일정을 다시 읽지 않고 로그인만 본다", async () => {
    x.w.login = false;
    x.phone(sms(PAID));
    await x.s.tick();
    x.w.now += 6 * 60_000;
    await x.s.tick();
    expect(x.w.reads).toBe(1);
    x.w.login = true;
    x.w.now += 6 * 60_000;
    await x.s.tick();
    expect(x.pending()).toHaveLength(1);
  });
  it("공지가 안 가도 환불은 이어서 묻고, 못 보낸 것을 알린다", async () => {
    await post();
    x.w.now = at("2027-01-08", "12:00");
    await x.s.tick();
    x.w.sendFails = true;
    await x.approvals.approve(x.pending()[0]!.id);
    await x.s.tick();
    expect(x.w.notes).toContain("취소 공지를 보내지 못했어요");
    expect(x.m().stage).toBe("refund_asking");
  });
  it("거절하면 멈추고, 다시 하면 그 단계부터 묻는다", async () => {
    x.phone(sms(PAID));
    await x.s.tick();
    x.approvals.deny(x.pending()[0]!.id);
    await x.s.tick();
    expect(x.m().stage).toBe("declined");
    x.s.retry(x.m().id);
    await x.s.tick();
    expect(x.m().stage).toBe("asking");
    expect(x.pending()).toHaveLength(1);
  });
  it("core 를 다시 켜도 kv 에서 이어진다", async () => {
    await post();
    expect(JSON.parse(x.repo.getKv(KV)!).meetups[0].stage).toBe("posted");
  });
  it("묻지 않기면 바로 하되, 정오를 한 시간 넘겨 알아챈 취소는 묻는다", async () => {
    x.s.setSettings({ mode: { meetup: "auto", cancel: "auto" } });
    x.phone(sms(PAID));
    await x.s.tick();
    expect(x.w.created).toBe(1);
    expect(x.pending()).toHaveLength(0);
    x.w.now = at("2027-01-08", "13:30");
    await x.s.tick();
    expect(x.w.events).toHaveLength(1);
    expect(x.pending()).toHaveLength(1);
  });
  it("2주 동안 틀린 것이 없으면 묻지 않기로 바꾸고, 해 보지 않은 일은 계속 묻는다", async () => {
    await post();
    x.w.now += 15 * 86_400_000;
    await x.s.tick();
    expect(x.s.view().settings.mode).toEqual({ meetup: "auto", cancel: "ask" });
  });
  it("한 번이라도 거절했으면 2주 뒤에도 묻는다", async () => {
    x.phone(sms(PAID));
    await x.s.tick();
    x.approvals.deny(x.pending()[0]!.id);
    await x.s.tick();
    x.w.now += 15 * 86_400_000;
    await x.s.tick();
    expect(x.s.view().settings.mode.meetup).toBe("ask");
  });
});

describe("코치 요청", () => {
  const talk = (body: string) => ({ app: "카카오톡", title: COACH, subtitle: "", body });
  it("3분 조용해지면 한 묶음으로 읽고, 모임이 올라가면 답할 글만 준비한다", async () => {
    const x = world();
    x.phone(talk("담주 토 14~16시 코트예약 하셔서 모임 올려 주세요"));
    x.phone(talk("10번 코트요"));
    await x.s.tick();
    expect(x.w.asked).toBe(0);
    x.w.now += 3 * 60_000;
    x.w.model = '{"kind":"court","date":"2027-01-09","start":"14:00","end":"16:00","court":"10번","post_meetup":true,"summary":"코트 예약","reply":null,"notice":null}';
    await x.s.tick();
    await x.s.tick();
    expect(x.w.asked).toBe(1);
    expect(x.s.view().coach[0]).toMatchObject({ kind: "court", status: "open", quotes: expect.arrayContaining(["10번 코트요"]) });
    x.phone(sms(PAID));
    await x.s.tick();
    await x.approvals.approve(x.pending()[0]!.id);
    expect(x.s.view().coach[0]!.reply).toContain("예약했습니다");
    expect(x.w.sent).toHaveLength(0);
  });
  it("할 일이 아닌 이야기는 남기지 않는다", async () => {
    const x = world();
    x.phone(talk("정산 완료입니다"));
    x.w.now += 3 * 60_000;
    await x.s.tick();
    expect(x.s.view().coach).toHaveLength(0);
    expect(x.w.notes).toHaveLength(0);
  });
});

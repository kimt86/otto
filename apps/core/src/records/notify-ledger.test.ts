// iPhone 알림 → 가계부 시험(O-57 N6·N7·N8). 알림 원문은 실제 꼴을 본떠 지어낸 값(가맹점·금액·이름·끝자리 모두 가짜).
// 모델은 가짜 MoneyModel 만 쓴다(실제 모델 호출 없음). 시각 고정 2026-12-16 12:00 한국 시각.
import { beforeEach, describe, expect, it } from "vitest";
import { CandidateStore } from "../candidates/store.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import type { NotifyInput } from "../notify/engine.ts";
import { PhoneNotifyStore } from "../phone-notify/store.ts";
import { TodoStore } from "../todos/store.ts";
import { LineService } from "./line.ts";
import { sanitizeMoneyAnswer, type MoneyModel } from "./notify-ledger-model.ts";
import { NotifyLedgerService } from "./notify-ledger-service.ts";
import { dateFrom, readNotification, similarMerchant, type NotifyText } from "./notify-ledger.ts";
import { RecordRegistry } from "./registry.ts";
import { RecordStore } from "./store.ts";

const NOW = Date.parse("2026-12-16T12:00:00+09:00");
const at = (kst: string) => new Date(Date.parse(`2026-12-16T${kst}:00+09:00`)).toISOString();
const n = (app: string, title: string, body: string, receivedAt = at("12:00")): NotifyText => ({ app, title, subtitle: "", body, receivedAt });

// 지어낸 꼴(실제 앱 꼴을 본뜸)
const CARD = (amt: string, merchant: string, hm = "12:05", word = "승인", plan = "일시불") => `홍길동 님, 가나 Platinum ${word} \r\n${amt}원 ${plan}, 12/16 ${hm} \r\n${merchant} \r\n누적123,456원`;

describe("결제 읽기 규칙(N6)", () => {
  it("카드사 앱 꼴: 승인·할부·취소 — 금액·가맹점·카드·날짜·시각", () => {
    expect(readNotification(n("가나카드", "", CARD("12,300", "가나다식당")))).toEqual({
      status: "read",
      read: { op: "spend", amount: 12300, merchant: "가나다식당", method: "가나 Platinum", date: "2026-12-16", time: "12:05", source: "card", rule: "card-app" },
    });
    const r = readNotification(n("가나카드", "", CARD("450,000", "라마바전자", "12:07", "승인", "3개월")));
    expect(r.status === "read" && [r.read.amount, r.read.merchant]).toEqual([450000, "라마바전자"]);
    const c = readNotification(n("가나카드", "", CARD("12,300", "가나다식당", "12:20", "승인취소")));
    expect(c.status === "read" && c.read.op).toBe("cancel");
  });

  it("토스 꼴: 「N원 결제 취소」·「N원 결제」, 토스뱅크 카드는 카드사 순위·다른 카드는 간편결제 순위", () => {
    const c = readNotification(n("토스", "8,000원 결제 취소", "토스뱅크 체크카드 | 사아자분식 잔액 100,000원"));
    expect(c).toMatchObject({ status: "read", read: { op: "cancel", amount: 8000, merchant: "사아자분식", method: "토스뱅크 체크카드", source: "card" } });
    const p = readNotification(n("토스", "8,000원 결제", "다라카드 | 사아자분식"));
    expect(p).toMatchObject({ status: "read", read: { op: "spend", amount: 8000, merchant: "사아자분식", source: "pay" } });
  });

  it("은행 꼴 ①(제목 출금·입금): 출금은 지출, 카드 대금은 이체, 입금은 입금", () => {
    const body = (amt: string, who: string) => `${amt}원 ${who} 생활비(9876)\r\n12.16 11:40`;
    expect(readNotification(n("가나 뱅크앱", "출금", body("3,500", "가나구청")))).toMatchObject({
      status: "read",
      read: { op: "spend", amount: 3500, merchant: "가나구청", method: "가나 생활비", date: "2026-12-16", time: "11:40", rule: "bank-title" },
    });
    expect(readNotification(n("가나 뱅크앱", "출금", body("300,000", "다라카드대금")))).toMatchObject({ status: "read", read: { op: "transfer", to: "신용카드" } });
    expect(readNotification(n("가나 뱅크앱", "입금", body("50,000", "김가짜")))).toMatchObject({ status: "read", read: { op: "income" } });
  });

  it("은행 꼴 ②(본문 머리 출금): 잔액은 금액이 아니다", () => {
    const r = readNotification(n("라마은행", "", "출금 2,100원 가짜페이먼츠 잔액 77,700원\n12/16 07:10 000-******-00000"));
    expect(r).toMatchObject({ status: "read", read: { op: "spend", amount: 2100, merchant: "가짜페이먼츠", method: "라마은행", time: "07:10", rule: "bank-line" } });
  });

  it("승인 문자 꼴: [카드승인] 이름(끝자리) 날짜 (금액)N원 가맹점 — 앱 이름과 상관없이", () => {
    const r = readNotification(n("메시지", "", "[Web발신]\n[가나체크승인] 홍*동(0000) 12/16 12:05 (금액)12,300원 가나다식당"));
    expect(r).toMatchObject({ status: "read", read: { op: "spend", amount: 12300, merchant: "가나다식당", method: "가나체크", source: "sms", rule: "sms" } });
  });

  it("결제 안내 메일: 금액이 없으면 hint(줄 만들지 않음), 있으면 메일 순위로 읽음", () => {
    expect(readNotification(n("메일", "가짜PG", "가나다몰에서 [신용카드]결제하신 내역입니다"))).toMatchObject({ status: "hint", read: { merchant: "가나다몰", amount: null, source: "mail" } });
    expect(readNotification(n("메일", "가짜PG", "가나다몰에서 [신용카드]결제하신 내역입니다 결제금액 12,300원"))).toMatchObject({ status: "read", read: { amount: 12300, source: "mail", rule: "mail-pg" } });
    expect(readNotification(n("메일", "가짜페이", "가짜페이 결제하신 내역을 안내해드립니다."))).toMatchObject({ status: "ignore" });
    expect(readNotification(n("메일", "가나몰", "주문하신 내역을 확인해주세요"))).toMatchObject({ status: "hint", read: { merchant: "가나몰", rule: "mail-order" } });
  });

  it("광고·혜택·적립·캐시백·청구 예정·개인정보 안내·일반 대화는 결제가 아니다", () => {
    for (const x of [
      n("토스", "33원 적립", "가짜 결제 혜택"),
      n("토스", "60원 캐시백 취소", "체크카드 결제 취소로 받았던 캐시백이 출금됐어요."),
      n("가나카드", "결제 예정 금액", "12/25 결제 예정 금액은 300,000원입니다"),
      n("메일", "(광고) 가나몰", "12,000원 할인 쿠폰 결제하신 내역"),
      n("메일", "가나몰", "개인정보 이용내역 안내 12/16 12:00 결제 1,000원"),
      n("카카오톡", "김가짜", "어제 5만원 보냈어"),
      n("카카오톡", "김가짜", "점심 12,000원 결제했어"),
    ])
      expect(readNotification(x).status).toBe("ignore");
  });

  it("공통 꼴: 모르는 앱도 금액·움직임 말·날짜 시각·가맹점이 있으면 읽고, 금액이 여럿이면 unsure", () => {
    expect(readNotification(n("가짜증권", "", "체크카드 승인 8,000원\n12/16 13:10\n사아자분식"))).toMatchObject({ status: "read", read: { op: "spend", amount: 8000, merchant: "사아자분식", rule: "common" } });
    expect(readNotification(n("가짜페이", "", "결제 8,000원 / 2,000원 12/16 13:10 사아자분식"))).toEqual({ status: "unsure" });
    expect(readNotification(n("가짜페이", "결제 완료", "8,000원 결제했어요 카드"))).toEqual({ status: "unsure" }); // 날짜 시각 없음
  });

  it("날짜: 받은 날보다 뒤인 MM/DD 는 지난해", () => {
    expect(dateFrom("12", "31", "2027-01-01T00:10:00Z")).toBe("2026-12-31");
    expect(dateFrom("1", "2", "2027-01-01T15:10:00Z")).toBe("2027-01-02");
  });

  it("가맹점 비슷함: (주)·지점 꼬리·빈칸을 떼고 품거나 앞 두 글자", () => {
    expect(similarMerchant("가나다마트 라마점", "(주)가나다마트")).toBe(true);
    expect(similarMerchant("가나다식당", "사아자분식")).toBe(false);
  });

  it("모델 답 꼴 검사", () => {
    expect(sanitizeMoneyAnswer({ payment: true, op: "spend", amount: 1000, merchant: " 가 ", method: "", confident: true })).toEqual({ payment: true, op: "spend", amount: 1000, merchant: "가", method: "", confident: true });
    expect(sanitizeMoneyAnswer({ op: "spend" })).toBeNull();
    expect(sanitizeMoneyAnswer({ payment: true, amount: -5 })?.amount).toBeNull();
  });
});

// ── 서비스 ─────────────────────────────

let repo: Repo;
let records: RecordStore;
let phone: PhoneNotifyStore;
let candidates: CandidateStore;
let pushes: NotifyInput[];
let registry: RecordRegistry;

beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  registry = new RecordRegistry();
  records = new RecordStore(repo, registry, bus);
  phone = new PhoneNotifyStore(repo, null, () => NOW);
  candidates = new CandidateStore({ repo, todos: new TodoStore({ repo, bus, now: () => NOW }), bus, now: () => NOW });
  pushes = [];
});

function service(model: MoneyModel | null = null) {
  return new NotifyLedgerService({ repo, records, phone, candidates: () => candidates, model, notify: async (i) => void pushes.push(i), now: () => NOW });
}

/** 알림 하나 받기 → 번호 */
function recv(app: string, title: string, body: string, kst = "12:00"): number {
  phone.ingest({ app, title, body, at: at(kst) });
  return (repo.db.prepare("SELECT MAX(id) AS id FROM phone_notifications").get() as { id: number }).id;
}
const ledger = () => repo.db.prepare("SELECT id, date, kind, amount, category, method, memo, note, ext_id FROM rec_ledger ORDER BY id").all() as Record<string, unknown>[];

describe("확인 길(N8)", () => {
  it("확신 → 줄 하나(ext_id notify:<해시>) + 푸시 「가계부에 … 넣었어요」·되돌리기, 되돌리면 줄이 사라지고 두 번은 안 된다", async () => {
    const s = service();
    const id = recv("가나카드", "", CARD("9,000", "가나다식당"));
    expect(await s.handle(id)).toMatch(/^ledger:created:\d+$/);
    expect(ledger()).toMatchObject([{ date: "2026-12-16", kind: "expense", amount: 9000, category: "식비", method: "가나 Platinum", memo: "가나다식당" }]);
    expect(String(ledger()[0]!.ext_id)).toBe(`notify:${phone.get(id)!.hash}`);
    expect(pushes[0]).toMatchObject({ kind: "command", title: "가계부에 가나다식당 9,000원 넣었어요", actions: [{ action: "undo", post: `/api/notify-ledger/${id}/undo` }] });
    expect(await s.handle(id)).toBeNull(); // 같은 알림 두 번 → 한 번
    await s.undo(id);
    expect(ledger()).toEqual([]);
    expect(phone.get(id)!.result).toMatch(/^undone:created:/);
    await expect(s.undo(id)).rejects.toMatchObject({ code: "conflict" });
    expect(s.spentOn("2026-12-16")).toEqual({ count: 0, total: 0 });
  });

  it("규칙이 못 읽으면 모델 한 번: 확신이면 넣고, 낮으면 후보함, 모델이 없으면 바로 후보함", async () => {
    const body = "결제 8,000원 / 2,000원 12/16 13:10 사아자분식";
    const sure: MoneyModel = { read: async () => ({ payment: true, op: "spend", amount: 8000, merchant: "사아자분식", method: "가짜페이", confident: true }) };
    expect(await service(sure).handle(recv("가짜페이", "", body, "13:10"))).toMatch(/^ledger:created:/);
    const unsure: MoneyModel = { read: async () => ({ payment: true, op: "spend", amount: 2000, merchant: "사아자분식", method: "", confident: false }) };
    expect(await service(unsure).handle(recv("가짜페이", "", `${body} `, "13:11"))).toMatch(/^candidate:\d+$/);
    expect(await service(null).handle(recv("가짜페이", "", `${body}  다시`, "13:12"))).toMatch(/^candidate:/);
    const list = candidates.list({ status: "pending" });
    expect(list.map((c) => c.kind)).toEqual(["record", "record"]);
    expect(list.map((c) => c.text)).toContain("가계부에 지출 2,000원 사아자분식");
    const no: MoneyModel = { read: async () => ({ payment: false, op: "spend", amount: null, merchant: "", method: "", confident: true }) };
    expect(await service(no).handle(recv("가짜페이", "", `${body} 셋`, "13:13"))).toBe("ignored:model");
    expect(ledger()).toHaveLength(1);
  });

  it("입금은 넣지 않고 후보함, 광고는 버림(모델에 안 보냄)", async () => {
    let asked = 0;
    const s = service({ read: async () => (asked++, null) });
    expect(await s.handle(recv("가나 뱅크앱", "입금", "50,000원 김가짜 생활비(9876)\r\n12.16 11:40"))).toMatch(/^candidate:/);
    expect(candidates.list({ status: "pending" })[0]!.text).toBe("가계부에 입금 50,000원 김가짜");
    expect(await s.handle(recv("토스", "33원 적립", "가짜 결제 혜택"))).toBe("ignored:promo");
    expect(asked).toBe(0);
    expect(ledger()).toEqual([]);
  });

  it("취소 알림은 같은 금액·비슷한 가맹점 승인 줄을 지우고(감사 로그), 되돌리면 다시 만든다. 짝이 없으면 아무것도 안 지운다", async () => {
    const s = service();
    await s.handle(recv("가나카드", "", CARD("9,000", "가나다식당", "12:05"), "12:05"));
    await s.handle(recv("가나카드", "", CARD("9,000", "사아자분식", "12:06"), "12:06"));
    const c = recv("가나카드", "", CARD("9,000", "가나다식당", "12:30", "승인취소"), "12:30");
    expect(await s.handle(c)).toMatch(/^ledger:cancel:\d+$/);
    expect(ledger().map((l) => l.memo)).toEqual(["사아자분식"]);
    expect(repo.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'notify_ledger.cancel'").get()).toEqual({ n: 1 });
    expect(pushes.at(-1)!.title).toContain("뺐어요");
    await s.undo(c);
    expect(ledger().map((l) => l.memo).sort()).toEqual(["가나다식당", "사아자분식"]);
    expect(await s.handle(recv("토스", "70,000원 결제 취소", "토스뱅크 체크카드 | 없는가게", "12:40"))).toBe("ledger:cancel-none");
    expect(ledger()).toHaveLength(2);
  });

  it("저녁 정리 셈: 그날 알림으로 넣은 지출 수·합", async () => {
    const s = service();
    await s.handle(recv("가나카드", "", CARD("9,000", "가나다식당", "12:05"), "12:05"));
    await s.handle(recv("가나카드", "", CARD("1,500", "가짜주차장", "12:50"), "12:50"));
    expect(s.spentOn("2026-12-16")).toEqual({ count: 2, total: 10500 });
  });
});

describe("겹침 맞추기(N7)", () => {
  it("토스가 알린 다른 카드 결제 + 카드사 알림 → 한 줄, 카드사 알림이 기준(결제 수단·내용)", async () => {
    const s = service();
    const toss = recv("토스", "9,000원 결제", "다라카드 | 가나다식당(라마점)", "12:05");
    expect(await s.handle(toss)).toMatch(/^ledger:created:/);
    const card = recv("가나카드", "", CARD("9,000", "가나다식당 라마점", "12:05"), "12:06");
    expect(await s.handle(card)).toMatch(/^ledger:overlap:\d+$/);
    expect(ledger()).toMatchObject([{ amount: 9000, method: "가나 Platinum", memo: "가나다식당 라마점" }]);
    expect(pushes).toHaveLength(1); // 겹침은 푸시하지 않음
  });

  it("카드사 알림·승인 문자·PG 메일 넷까지 → 한 줄(카드사가 기준이면 아래 원천은 바꾸지 않음), 3분 넘으면 따로", async () => {
    const s = service();
    await s.handle(recv("가나카드", "", CARD("12,300", "가짜PG*가나다몰", "12:05"), "12:05"));
    expect(await s.handle(recv("메시지", "", "[Web발신]\n[가나체크승인] 홍*동(0000) 12/16 12:05 (금액)12,300원 가짜PG", "12:06"))).toMatch(/^ledger:overlap:/);
    expect(await s.handle(recv("메일", "가짜PG", "가나다몰에서 [신용카드]결제하신 내역입니다 결제금액 12,300원", "12:15"))).toMatch(/^ledger:overlap:/);
    expect(ledger()).toMatchObject([{ method: "가나 Platinum", memo: "가짜PG*가나다몰" }]);
    // 같은 금액이라도 3분 넘게 떨어진 다른 앱 카드 알림은 다른 결제
    expect(await s.handle(recv("메시지", "", "[Web발신]\n[가나체크승인] 홍*동(0000) 12/16 12:30 (금액)12,300원 가짜PG", "12:30"))).toMatch(/^ledger:created:/);
    expect(ledger()).toHaveLength(2);
  });

  it("같은 앱의 같은 금액 두 알림은 두 결제(겹침 아님)", async () => {
    const s = service();
    await s.handle(recv("가나카드", "", CARD("4,500", "가짜카페", "12:05"), "12:05"));
    await s.handle(recv("가나카드", "", CARD("4,500", "가짜카페", "12:06"), "12:06"));
    expect(ledger()).toHaveLength(2);
  });

  it("금액 없는 결제 메일은 줄을 만들지 않고 같은 때 줄의 비고만 채운다", async () => {
    const s = service();
    await s.handle(recv("가나카드", "", CARD("12,300", "가짜PG", "12:05"), "12:05"));
    expect(await s.handle(recv("메일", "가짜PG", "가나다몰에서 [신용카드]결제하신 내역입니다", "12:08"))).toMatch(/^ledger:hint:/);
    expect(ledger()).toMatchObject([{ memo: "가짜PG", note: "가나다몰" }]);
    expect(await s.handle(recv("메일", "가짜PG", "마바사몰에서 [신용카드]결제하신 내역입니다", "15:00"))).toBe("ignored:hint");
    expect(ledger()).toHaveLength(1);
  });

  it("손으로 적은 같은 지출이 있으면 새 줄 대신 빈 칸만 채우고, 되돌리면 채운 칸·ext_id 만 뗀다", async () => {
    const hand = records.create("ledger", { date: "2026-12-16", kind: "expense", amount: 9000, memo: "점심" }, { actor: "me" });
    const s = service();
    const id = recv("가나카드", "", CARD("9,000", "가나다식당"));
    expect(await s.handle(id)).toMatch(new RegExp(`^ledger:merged:${hand.id}:`));
    expect(ledger()).toMatchObject([{ id: hand.id, memo: "점심", category: "식비", method: "가나 Platinum", note: "가나다식당" }]);
    expect(pushes[0]!.title).toContain("맞췄어요");
    await s.undo(id);
    expect(ledger()).toMatchObject([{ id: hand.id, memo: "점심", category: "", method: "", note: "", ext_id: null }]);
  });

  it("반대 방향: 알림 줄이 먼저 있고 「점심 9천원」을 적으면 새 줄 대신 그 줄에 맞추고, 한 줄 되돌리기는 채운 칸만 비운다", async () => {
    const s = service();
    await s.handle(recv("가나카드", "", CARD("9,000", "가짜상회")));
    const lines = new LineService({ repo, records, registry, now: () => NOW });
    const r = await lines.submit("점심 9천원");
    expect(r.made.find((m) => m.app === "ledger")?.matched).toBe(true);
    expect(r.notice).toContain("알림으로 들어온 가계부 줄에 맞췄어요");
    expect(ledger()).toHaveLength(1);
    expect(ledger()[0]).toMatchObject({ memo: "가짜상회", category: "식비" });
    lines.undo(r.line.id);
    expect(ledger()).toMatchObject([{ memo: "가짜상회", category: "" }]);
  });
});

describe("켤 때 따라잡기", () => {
  it("result 가 빈 옛 알림을 받은 차례로 처리하고(푸시 없음), 다시 돌려도 같다", async () => {
    recv("가나카드", "", CARD("9,000", "가나다식당", "09:05"), "09:05");
    recv("토스", "33원 적립", "가짜 결제 혜택", "09:06");
    recv("라마은행", "", "출금 2,100원 가짜페이먼츠 잔액 77,700원\n12/16 09:10 000-******-00000", "09:10");
    const s = service();
    expect(await s.backfill()).toEqual({ processed: 3, results: { "ledger:created": 2, "ignored:promo": 1 } });
    expect(await s.backfill()).toEqual({ processed: 0, results: {} });
    expect(ledger()).toHaveLength(2);
    expect(pushes).toEqual([]);
  });
});

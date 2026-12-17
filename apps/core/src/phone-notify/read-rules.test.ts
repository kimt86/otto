// 알림 읽기 규칙 시험(O-65 P0) — 알림 원문은 모두 지어낸 값(실제 이름·방·회사·금액 없음).
import { describe, expect, it } from "vitest";
import { expiryDate, payFromLedger, roomOf, ruleRead, type NotifyLike } from "./read-rules.ts";

const AT = "2030-03-04T01:00:00.000Z"; // 주인 시간대(서울) 2030-03-04 10:00
const n = (o: Partial<NotifyLike>): NotifyLike => ({ app: "카카오톡", title: "", subtitle: "", body: "", receivedAt: AT, result: "ignored:not-payment", ...o });
const read = (o: Partial<NotifyLike>, owner = "") => {
  const x = n(o);
  return ruleRead(x, roomOf(x), { ownerName: owner });
};

describe("방 가르기", () => {
  it("카카오톡: 부제가 있으면 단톡방(보낸 이 = 제목), 없으면 1:1, 알림톡은 사람이 아님", () => {
    expect(roomOf(n({ title: "홍길동", subtitle: "가짜 동호회", body: "안녕" }))).toMatchObject({ key: "가짜 동호회", isGroup: true, sender: "홍길동", person: true, channel: "chat" });
    expect(roomOf(n({ title: "김가짜", body: "밥 먹었어?" }))).toMatchObject({ key: "김가짜", isGroup: false, person: true });
    expect(roomOf(n({ title: "가짜카드", body: "[가짜카드] 김*수님, 안내드립니다" }))).toMatchObject({ person: false });
    expect(roomOf(n({ title: "메일 알리미", body: "새메일이 도착했어요." }))).toMatchObject({ person: false });
  });

  it("Gmail 의 Google Chat: 「보낸 이 • 공간 • 방」은 단톡, 「보낸 이 • 채팅」은 1:1, (앱)은 봇", () => {
    expect(roomOf(n({ app: "Gmail", title: "Alex(가) 가나다 ​ • 공간 • 가짜팀 방", body: "확인했습니다" }))).toMatchObject({ key: "space:가짜팀 방", isGroup: true, sender: "Alex(가) 가나다", person: true });
    expect(roomOf(n({ app: "Gmail", title: "Alex(가) 가나다 • 채팅", body: "네" }))).toMatchObject({ key: "dm:Alex(가) 가나다", isGroup: false, person: true });
    expect(roomOf(n({ app: "Gmail", title: "가짜-ALARM(앱) • 공간 • 가짜 경보", body: "정상" }))).toMatchObject({ person: false });
  });

  it("메일·문자·앱", () => {
    expect(roomOf(n({ app: "Gmail", title: "가짜회사", subtitle: "제목", body: "본문" }))).toMatchObject({ key: "mail:가짜회사", channel: "mail" });
    expect(roomOf(n({ app: "네이버 메일", body: "가짜쇼핑 주문 안내" }))).toMatchObject({ key: "네이버 메일", channel: "mail" });
    expect(roomOf(n({ app: "메시지", title: "+82 10-0000-0000", body: "[Web발신] 안내" }))).toMatchObject({ channel: "sms", person: false });
    expect(roomOf(n({ app: "가짜은행", title: "입금", body: "…" }))).toMatchObject({ key: "가짜은행", channel: "app" });
  });
});

describe("종류", () => {
  it("결제는 가계부 읽기 결과를 그대로(다시 가르지 않는다)", () => {
    expect(payFromLedger("ledger:created:3")).toBe(true);
    expect(payFromLedger("candidate:9")).toBe(true);
    expect(payFromLedger("ignored:mail-no-amount")).toBe(true);
    expect(payFromLedger("ignored:not-payment")).toBe(false);
    const x = n({ app: "가짜카드", body: "승인 9,000원", result: "ledger:created:7" });
    expect(ruleRead(x, roomOf(x), { ledgerAmount: (id) => (id === 7 ? 9000 : null) })).toMatchObject({ kind: "pay", amount: 9000, settled: true });
  });

  it("보안·광고·개인정보 안내는 규칙으로 끝(모델에 안 감)", () => {
    expect(read({ app: "Gmail", title: "로그인을 시도하는 사람이 본인인지 확인", body: "fake@example.com" })).toMatchObject({ kind: "security", settled: true });
    expect(read({ app: "메시지", title: "가짜폰가게", body: "[Web발신] (광고)가짜 특가 무료거부 080" })).toMatchObject({ kind: "ad", settled: true });
    expect(read({ app: "네이버 메일", body: "가짜몰 [가짜몰] 개인정보 이용내역 안내" })).toMatchObject({ kind: "notice", settled: true });
    expect(read({ app: "네이버 메일", body: "Fake Studio Get your FREE pack" })).toMatchObject({ kind: "ad", settled: true });
  });

  it("단톡방의 「당첨」·놀이 줄은 광고가 아니라 대화", () => {
    expect(read({ title: "홍길동", subtitle: "가짜 동호회", body: "당첨 뽑기 시작! 지금 바로 결과를 확인해주세요.", result: "ignored:promo" })).toMatchObject({ kind: "chat", settled: true });
    expect(read({ title: "홍길동", subtitle: "가짜 동호회", body: "사다리 게임 시작! 지금 바로 사다리를 타고 결과를 확인해 주세요." })).toMatchObject({ kind: "chat", settled: true });
  });

  it("구독·만료: 날짜가 읽히면 규칙으로 끝", () => {
    expect(read({ app: "네이버 메일", body: "Fake Browser Reminder: Fake is sunsetting in 7 days" })).toMatchObject({ kind: "expiry", dueDate: "2030-03-11", settled: true });
    expect(read({ app: "메시지", title: "+82 1500-0000", body: "[Web발신] [가짜증권] 계좌 만기 안내 만기일 2030.05.01" })).toMatchObject({ kind: "expiry", dueDate: "2030-05-01" });
    expect(read({ title: "가짜보험", body: "[가짜보험] 보험계약이 만료됨에 따라 사진 등록이 필요합니다" })).toMatchObject({ kind: "expiry", dueDate: null, settled: false });
  });

  it("사람이 보낸 대화: 약속 말·부탁 말·물음·맞장구", () => {
    expect(read({ title: "김가짜", body: "내일 저녁 7시 어때?" })).toMatchObject({ kind: "meeting", asksMe: true, dueDate: "2030-03-05", dueTime: "19:00", settled: false });
    expect(read({ title: "홍길동", subtitle: "가짜 동호회", body: "토요일 점심 같이 먹을 사람?" })).toMatchObject({ kind: "meeting", asksMe: false });
    expect(read({ app: "Gmail", title: "가나 • 공간 • 가짜팀", body: "@가짜팀장 팀장님, 품의 결재 부탁 드립니다" })).toMatchObject({ kind: "request", asksMe: false });
    expect(read({ app: "Gmail", title: "가나 • 공간 • 가짜팀", body: "@모두 금일까지 의견 회신 부탁드립니다" })).toMatchObject({ kind: "request", asksMe: true, dueDate: "2030-03-04" });
    expect(read({ app: "Gmail", title: "가나 • 공간 • 가짜팀", body: "김주인님 자료 확인해 주세요" }, "김주인")).toMatchObject({ kind: "request", asksMe: true });
    expect(read({ title: "김가짜", body: "그 책 다 읽었어?" })).toMatchObject({ kind: "chat", asksMe: true, settled: false });
    expect(read({ title: "홍길동", subtitle: "가짜 동호회", body: "감사합니다 잘부탁드립니당" })).toMatchObject({ kind: "chat", settled: true });
    expect(read({ title: "홍길동", subtitle: "가짜 동호회", body: "이모티콘을 보냈습니다." })).toMatchObject({ kind: "chat", settled: true });
  });

  it("메일: 부탁 말은 요청(공지 머리표가 있으면 공지), 그 밖은 공지", () => {
    expect(read({ app: "Gmail", title: "가짜팀장", subtitle: "[가짜팀] 계획 회신 요청", body: "여러분 금일까지 회신 부탁드립니다" })).toMatchObject({ kind: "request", asksMe: true, dueDate: "2030-03-04" });
    expect(read({ app: "Gmail", title: "가짜보안", subtitle: "[보안공지] 가짜 피싱 주의", body: "링크를 확인해 주세요" })).toMatchObject({ kind: "notice" });
    expect(read({ app: "Gmail", title: "Fake Service", subtitle: "Your dashboard looks new", body: "the new layout is ready" })).toMatchObject({ kind: "notice", settled: false });
  });
});

describe("만료 날짜", () => {
  it("적힌 날짜·월일·남은 날·주", () => {
    expect(expiryDate("만기일 2030-04-02", AT)).toBe("2030-04-02");
    expect(expiryDate("체험이 4월 2일에 끝나요", AT)).toBe("2030-04-02");
    expect(expiryDate("체험이 2월 2일에 끝나요", AT)).toBe("2031-02-02");
    expect(expiryDate("3일 후 자동 갱신", AT)).toBe("2030-03-07");
    expect(expiryDate("2 weeks left", AT)).toBe("2030-03-18");
    expect(expiryDate("D-5", AT)).toBe("2030-03-09");
    expect(expiryDate("곧 끝나요", AT)).toBeNull();
  });
});

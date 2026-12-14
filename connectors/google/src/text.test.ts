import { setOwnerTimeZone } from "@otto/shared/tz";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildRawMessage,
  decodeBody,
  encodeAddressList,
  encodeHeaderValue,
  eventTime,
  formatEventRange,
  htmlToText,
  taskDue,
  toRfc3339,
} from "./text.ts";

describe("htmlToText", () => {
  it("문단·줄바꿈·목록·링크를 남기고 스타일·스크립트는 버린다", () => {
    const html = `<html><head><style>p{color:red}</style><title>x</title></head><body>
      <p>안녕하세요,&nbsp;가나님.</p><div>견적서를<br>보내 드립니다.</div>
      <ul><li>항목 1</li><li>항목 &amp; 2</li></ul>
      <a href="https://ex.com/q?a=1&amp;b=2">견적서 보기</a> <a href="https://ex.com">https://ex.com</a>
      <script>alert(1)</script><!-- 숨김 --></body></html>`;
    expect(htmlToText(html)).toBe(
      "안녕하세요, 가나님.\n\n견적서를\n보내 드립니다.\n\n- 항목 1\n- 항목 & 2\n\n견적서 보기 (https://ex.com/q?a=1&b=2) https://ex.com",
    );
  });

  it("숫자 엔티티와 빈 줄 정리", () => {
    expect(htmlToText("<p>&#54620;&#xAE00;</p><p></p><p></p><p>끝</p>")).toBe("한글\n\n끝");
  });
});

describe("decodeBody", () => {
  it("UTF-8 과 EUC-KR(ks_c_5601-1987) 을 모두 읽는다", () => {
    expect(decodeBody(Buffer.from("한글 메일", "utf8").toString("base64url"))).toBe("한글 메일");
    // "한글" 의 EUC-KR 바이트
    const euckr = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]).toString("base64url");
    expect(decodeBody(euckr, "ks_c_5601-1987")).toBe("한글");
    expect(decodeBody(euckr, '"EUC-KR"')).toBe("한글");
  });
});

describe("메일 헤더 인코딩", () => {
  it("ASCII 는 그대로, 한글은 RFC 2047 encoded-word", () => {
    expect(encodeHeaderValue("Hello")).toBe("Hello");
    const enc = encodeHeaderValue("견적 요청드립니다");
    expect(enc).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    expect(Buffer.from(enc.slice(10, -2), "base64").toString("utf8")).toBe("견적 요청드립니다");
  });

  it("긴 한글 제목은 75자 이하 encoded-word 여러 개로 나뉘고 글자가 깨지지 않는다", () => {
    const subject = "아주 긴 한글 제목입니다 ".repeat(5).trim();
    const words = encodeHeaderValue(subject).split(" ");
    expect(words.length).toBeGreaterThan(1);
    for (const w of words) expect(w.length).toBeLessThanOrEqual(75);
    const decoded = words.map((w) => Buffer.from(w.slice(10, -2), "base64").toString("utf8")).join("");
    expect(decoded).toBe(subject);
  });

  it("주소 목록: 표시 이름만 인코딩하고 잘못된 주소는 거부", () => {
    expect(encodeAddressList("a@b.com, Kim <k@x.co>")).toBe('a@b.com, "Kim" <k@x.co>');
    expect(encodeAddressList("홍길동 <h@x.co>")).toMatch(/^=\?UTF-8\?B\?.+\?= <h@x\.co>$/);
    expect(() => encodeAddressList("홍길동")).toThrow(/주소 형식/);
    expect(() => encodeAddressList("")).toThrow(/받는 사람/);
  });
});

describe("buildRawMessage", () => {
  it("base64url 로 인코딩된 RFC 5322 메시지 — 답장 헤더 포함", () => {
    const raw = buildRawMessage({
      to: "a@b.com",
      subject: "Re: 견적",
      body: "확인했습니다.\n감사합니다.",
      inReplyTo: "<m1@x>",
      references: "<m0@x> <m1@x>",
    });
    expect(raw).not.toMatch(/[+/=]/);
    const text = Buffer.from(raw, "base64url").toString("utf8");
    const [head, body] = text.split("\r\n\r\n");
    expect(head).toContain("To: a@b.com");
    expect(head).toContain("In-Reply-To: <m1@x>");
    expect(head).toContain("References: <m0@x> <m1@x>");
    expect(head).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(head).not.toMatch(/^From:/m);
    expect(Buffer.from(body!.replace(/\r\n/g, ""), "base64").toString("utf8")).toBe("확인했습니다.\r\n감사합니다.");
  });
});

describe("KST 시간 변환", () => {
  it("시간대 없는 입력은 KST 로 본다", () => {
    expect(toRfc3339("2026-10-20T15:00")).toBe("2026-10-20T15:00:00+09:00");
    expect(toRfc3339("2026-10-20 15:00:30")).toBe("2026-10-20T15:00:30+09:00");
    expect(toRfc3339("2026-10-20")).toBe("2026-10-20T00:00:00+09:00");
    expect(toRfc3339("2026-10-20", { endOfDay: true })).toBe("2026-10-21T00:00:00+09:00");
    expect(toRfc3339("2026-10-31", { endOfDay: true })).toBe("2026-11-01T00:00:00+09:00");
    expect(toRfc3339("2026-10-20T06:00:00Z")).toBe("2026-10-20T06:00:00Z");
    expect(() => toRfc3339("내일 3시")).toThrow(/시각 형식/);
  });

  it("이벤트 시간: 날짜만이면 종일, 아니면 KST dateTime", () => {
    expect(eventTime("2026-10-20")).toEqual({ date: "2026-10-20" });
    expect(eventTime("2026-10-20T09:30")).toEqual({ dateTime: "2026-10-20T09:30:00+09:00", timeZone: "Asia/Seoul" });
  });

  it("할 일 마감은 날짜만 (KST 기준 날짜)", () => {
    expect(taskDue("2026-10-20")).toBe("2026-10-20T00:00:00.000Z");
    // KST 10/21 01:00 = UTC 10/20 16:00 → KST 날짜는 21일
    expect(taskDue("2026-10-21T01:00")).toBe("2026-10-21T00:00:00.000Z");
  });

  it("표시: 같은 날은 끝 시각만, 종일 일정의 배타적 end 는 하루 뺀다", () => {
    expect(formatEventRange({ dateTime: "2026-10-20T15:00:00+09:00" }, { dateTime: "2026-10-20T16:30:00+09:00" })).toBe(
      "10월 20일 (화) 15:00 ~ 16:30",
    );
    expect(formatEventRange({ date: "2026-10-20" }, { date: "2026-10-21" })).toBe("2026년 10월 20일 (화) 종일");
    expect(formatEventRange({ date: "2026-10-20" }, { date: "2026-10-23" })).toBe("2026년 10월 20일 (화) ~ 2026년 10월 22일 (목) 종일");
    // UTC 로 와도 KST 로 보여 준다
    expect(formatEventRange({ dateTime: "2026-10-20T06:00:00Z" }, undefined)).toBe("10월 20일 (화) 15:00");
  });
});

describe("주인 시간대가 뉴욕이면(O-51 ②-2a)", () => {
  afterEach(() => void setOwnerTimeZone(null));
  it("시간대 없는 입력·날짜·표시가 뉴욕 기준(서머타임 앞뒤)", () => {
    setOwnerTimeZone("America/New_York");
    expect(toRfc3339("2026-07-01T09:00")).toBe("2026-07-01T09:00:00-04:00");
    expect(toRfc3339("2026-12-01")).toBe("2026-12-01T00:00:00-05:00");
    expect(toRfc3339("2026-11-01", { endOfDay: true })).toBe("2026-11-02T00:00:00-05:00");
    expect(eventTime("2026-12-01T09:30")).toEqual({ dateTime: "2026-12-01T09:30:00-05:00", timeZone: "America/New_York" });
    // 2026-10-21 01:00 UTC = 뉴욕 10/20 21:00
    expect(taskDue("2026-10-21T01:00:00Z")).toBe("2026-10-20T00:00:00.000Z");
    expect(formatEventRange({ dateTime: "2026-10-21T01:00:00Z" }, undefined)).toBe("10월 20일 (화) 21:00");
  });
});

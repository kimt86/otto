// 순수 변환 함수: 메일 HTML→텍스트, MIME 메시지 만들기, 주인 시간대(기본 KST) 시간 변환. 모두 단위 테스트 대상.
import { isoOffset, ownerTimeZone, wallClock, zonedMs } from "@otto/shared/tz";
import { language, t } from "./i18n.ts";

/** 옛 고정 시간대 이름(기본값). 실제로 쓰는 것은 calendarTimeZone() — 주인 시간대(O-51 ②-1, @otto/shared/tz) */
export const TZ = "Asia/Seoul";
/** 지금 주인 시간대(기본 Asia/Seoul) — 일정 만들기·조회의 timeZone 칸 */
export const calendarTimeZone = (): string => ownerTimeZone();

// ── HTML → 텍스트 ─────────────────────────────

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, name: string) => {
    const n = name.toLowerCase();
    if (n.startsWith("#x")) return String.fromCodePoint(parseInt(n.slice(2), 16));
    if (n.startsWith("#")) return String.fromCodePoint(Number(n.slice(1)));
    return ENTITIES[n] ?? m;
  });
}

/** 메일 HTML 을 읽을 수 있는 텍스트로. 표·서식은 버리고 문단·줄바꿈·목록·링크 주소만 남긴다. */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\s*\n\s*/g, " ");
  s = s.replace(/<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, _q, href: string, inner: string) => {
    const label = inner.replace(/<[^>]+>/g, "").trim();
    const url = decodeEntities(href).trim();
    if (!label) return url;
    if (!/^https?:/i.test(url) || decodeEntities(label) === url) return label;
    return `${label} (${url})`;
  });
  // 블록 경계는 표식으로 남겼다가 한꺼번에 정리한다: 문단 경계(\u0002)는 빈 줄, 그 외(\u0001)는 줄바꿈.
  s = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\u0001- ")
    .replace(/<\/?(p|h[1-6]|ul|ol|table|blockquote)\b[^>]*>/gi, "\u0002")
    .replace(/<\/?(div|tr|li|section|article|header|footer)\b[^>]*>/gi, "\u0001")
    .replace(/<\/t[dh]\s*>/gi, " ")
    .replace(/<[^>]+>/g, "");
  s = decodeEntities(s).replace(/[ \t\u00a0]*[\u0001\u0002][\s\u0001\u0002]*/g, (m) => (m.includes("\u0002") ? "\n\n" : "\n"));
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ── 메일 본문 디코딩 ─────────────────────────────

/** Gmail API 의 body.data(base64url)를 charset 에 맞게 문자열로. 한국 메일은 EUC-KR 이 아직 흔하다. */
export function decodeBody(data: string, charset = "utf-8"): string {
  const bytes = Buffer.from(data, "base64url");
  let cs = charset.toLowerCase().replace(/^["']|["']$/g, "");
  if (cs === "ks_c_5601-1987" || cs === "cp949" || cs === "ks_c_5601") cs = "euc-kr";
  try {
    return new TextDecoder(cs).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export function charsetOf(contentType: string | undefined): string {
  return contentType?.match(/charset\s*=\s*"?([^";\s]+)/i)?.[1] ?? "utf-8";
}

// ── MIME 메시지 만들기 ─────────────────────────────

const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);

/** RFC 2047 encoded-word. ASCII 면 그대로. */
export function encodeHeaderValue(s: string): string {
  if (isAscii(s)) return s;
  // 한 encoded-word 는 75자 이하여야 하므로 UTF-8 경계를 지키며 잘라 여러 개로 잇는다.
  const words: string[] = [];
  let chunk = "";
  for (const ch of s) {
    if (Buffer.byteLength(chunk + ch, "utf8") > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join(" ");
}

/** "홍길동 <a@b.com>, c@d.com" → 표시 이름만 인코딩. 주소 형식이 아니면 오류. */
export function encodeAddressList(list: string): string {
  const parts = splitAddresses(list);
  if (parts.length === 0) throw new Error("받는 사람이 없음"); // i18n-ignore — 준비 단계 오류: 모델이 읽고 고쳐 다시 부른다
  return parts
    .map((p) => {
      const m = p.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/);
      if (m) {
        const name = m[1]!.replace(/^"|"$/g, "").trim();
        if (!name) return `<${m[2]}>`;
        return `${isAscii(name) ? `"${name.replace(/"/g, "")}"` : encodeHeaderValue(name)} <${m[2]}>`;
      }
      if (/^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(p)) return p;
      throw new Error(`메일 주소 형식이 아님: ${p}`); // i18n-ignore — 준비 단계 오류: 모델이 읽는다
    })
    .join(", ");
}

export function splitAddresses(list: string): string[] {
  return list
    .split(/[,;](?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface OutgoingMail {
  to: string;
  cc?: string | undefined;
  bcc?: string | undefined;
  subject: string;
  body: string;
  inReplyTo?: string | undefined;
  references?: string | undefined;
}

/** Gmail API `raw` (base64url) 용 RFC 5322 메시지. From 은 Gmail 이 계정 주소로 채운다. */
export function buildRawMessage(m: OutgoingMail): string {
  const headers = [
    `To: ${encodeAddressList(m.to)}`,
    m.cc ? `Cc: ${encodeAddressList(m.cc)}` : "",
    m.bcc ? `Bcc: ${encodeAddressList(m.bcc)}` : "",
    `Subject: ${encodeHeaderValue(m.subject)}`,
    m.inReplyTo ? `In-Reply-To: ${m.inReplyTo}` : "",
    m.references ? `References: ${m.references}` : "",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ].filter(Boolean);
  const body = Buffer.from(m.body.replace(/\r?\n/g, "\r\n"), "utf8")
    .toString("base64")
    .replace(/.{76}/g, "$&\r\n");
  return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${body}`, "utf8").toString("base64url");
}

// ── 시간 (주인 시간대, 기본 KST) ─────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?$/;
const ZONED_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export const isDateOnly = (s: string) => DATE_RE.test(s);

/**
 * 모모가 넘긴 시각을 RFC 3339 로. 시간대가 없으면 주인 시간대(서울이면 +09:00)로 본다.
 * 날짜만 오면 그날 00:00 주인 시간대 (`endOfDay` 면 다음 날 00:00 — 조회 구간의 끝으로 쓴다).
 */
export function toRfc3339(input: string, opts: { endOfDay?: boolean } = {}): string {
  const s = input.trim();
  if (DATE_RE.test(s)) {
    const day = opts.endOfDay ? addDays(s, 1) : s;
    return `${day}T00:00:00${isoOffset(zonedMs(day))}`;
  }
  const local = s.match(LOCAL_RE);
  if (local) return `${local[1]}T${local[2]}${local[3] ?? ":00"}${isoOffset(zonedMs(local[1]!, `${local[2]}${local[3] ?? ":00"}`))}`;
  if (ZONED_RE.test(s)) return s;
  throw new Error(`시각 형식이 아님: ${input} (예: 2026-10-20, 2026-10-20T15:00)`); // i18n-ignore — 준비 단계 오류: 모델이 읽는다
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Calendar 이벤트 시작/끝 필드. 날짜만이면 종일 일정. */
export function eventTime(input: string): { date: string } | { dateTime: string; timeZone: string } {
  const s = input.trim();
  if (DATE_RE.test(s)) return { date: s };
  return { dateTime: toRfc3339(s), timeZone: calendarTimeZone() };
}

/** Tasks 의 due 는 날짜만 의미가 있다(시각은 API 가 버린다). */
export function taskDue(input: string): string {
  const s = input.trim();
  const date = DATE_RE.test(s) ? s : kstDate(new Date(toRfc3339(s)));
  return `${date}T00:00:00.000Z`;
}

export function kstDate(d: Date): string {
  return d.toLocaleDateString("sv-SE", { timeZone: calendarTimeZone() });
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"]; // i18n-ignore — 한국어 날짜 글(영어는 아래 EN_*)
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 주인 시간대 기준 연·월·일·요일·시·분 */
function kstParts(d: Date) {
  const k = wallClock(d.getTime());
  return {
    y: k.getUTCFullYear(),
    mo: k.getUTCMonth() + 1,
    d: k.getUTCDate(),
    wd: WEEKDAYS[k.getUTCDay()]!,
    wdEn: EN_WEEKDAYS[k.getUTCDay()]!,
    hm: `${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`,
  };
}

/** "10월 20일 (화) 15:00" — 주인 시간대. 영어는 "Tue, Oct 20 15:00"(O-51 ②-2b) */
export function formatDateTime(iso: string): string {
  const p = kstParts(new Date(iso));
  if (language() === "en") return `${p.wdEn}, ${EN_MONTHS[p.mo - 1]} ${p.d} ${p.hm}`;
  return `${p.mo}월 ${p.d}일 (${p.wd}) ${p.hm}`; // i18n-ignore — 한국어 날짜 글
}

const formatTime = (iso: string) => kstParts(new Date(iso)).hm;

/** "2026년 10월 20일 (화)" — 날짜만(종일 일정, 할 일 마감). 영어는 "Tue, Oct 20, 2026" */
export function formatDate(date: string): string {
  const [y, mo, d] = date.slice(0, 10).split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  if (language() === "en") return `${EN_WEEKDAYS[day]}, ${EN_MONTHS[mo - 1]} ${d}, ${y}`;
  return `${y}년 ${mo}월 ${d}일 (${WEEKDAYS[day]!})`; // i18n-ignore — 한국어 날짜 글
}

export interface EventTimeField {
  date?: string | null;
  dateTime?: string | null;
  /** Google 응답에 붙어 오는 시간대(되돌리기가 그대로 다시 씀 — G1-5) */
  timeZone?: string | null;
}

/** 이벤트 시작~끝을 한 줄로. 종일 일정의 end.date 는 다음 날(배타적)이므로 하루 빼서 보여 준다. */
export function formatEventRange(start: EventTimeField | undefined, end: EventTimeField | undefined): string {
  if (start?.date) {
    const last = end?.date ? addDays(end.date, -1) : start.date;
    return last === start.date ? t("connectors.allDay", { date: formatDate(start.date) }) : t("connectors.allDayRange", { from: formatDate(start.date), to: formatDate(last) });
  }
  if (!start?.dateTime) return t("connectors.noTime");
  const s = formatDateTime(start.dateTime);
  if (!end?.dateTime) return s;
  const sameDay = kstDate(new Date(start.dateTime)) === kstDate(new Date(end.dateTime));
  return `${s} ~ ${sameDay ? formatTime(end.dateTime) : formatDateTime(end.dateTime)}`;
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}\n${t("connectors.truncated", { count: s.length - max })}`;
}

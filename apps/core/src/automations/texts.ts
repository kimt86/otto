// 자동화(O-116)가 바깥으로 내보내는 글: 카카오톡 방에 올리는 모임 일정·취소 공지, Aside 에 맡기는 지시, 코치 요청을 가르는 모델 지시.
// i18n-ignore-file — 받는 사람·모델이 한국어로 읽는 글이라 앱 언어를 따르지 않는다
import type { Court, Meetup } from "./types.ts";

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
export const dayName = (date: string) => DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const hour = (hm: string) => (hm.endsWith(":00") ? String(Number(hm.slice(0, 2))) : hm);
export const whenText = (m: Pick<Meetup, "date" | "start" | "end">) => `${md(m.date)}(${dayName(m.date)}) ${hour(m.start)}~${hour(m.end)}시`;
export const courtText = (c: Pick<Court, "name" | "indoor">) => `${c.indoor ? "실내" : "실외"} ${/^\d+번$/.test(c.name) ? `${Number(c.name.slice(0, -1))}번 코트` : c.name}`;
export const courtsText = (cs: readonly Court[]) => cs.map(courtText).join(", ");

export const eventTitle = (m: Meetup) => `${whenText(m)} 테니스 모임`;
export const eventPlace = (m: Meetup) => ["스포원", courtsText(m.courts)].filter(Boolean).join(" ");
export const eventNote = "참석 여부를 눌러 주세요. 하루 전 정오까지 참석이 2명 미만이면 취소됩니다.";
export const cancelNotice = (m: Meetup) => `${whenText(m)} 테니스 모임은 참석 인원이 모자라 취소합니다. 다음 모임에서 봬요!`;

const SPOONE = [
  "스포원 예약 사이트는 https://nrsv.spo1.or.kr 이다. 로그인은 Aside Vault 에 저장된 spo1.or.kr 항목으로만 한다.",
  "사이트가 빠른 요청을 막으므로 한 번에 하나씩, 요청 사이를 몇 초 띄운다.",
].join("\n");

export function refundPrompt(m: Meetup): string {
  return [
    `스포원 테니스 코트 예약의 환불신청을 접수해 주세요. 사용자가 이 예약들의 환불신청을 승인했습니다.`,
    "",
    `대상: ${m.date} ${m.start}~${m.end}`,
    ...m.courts.map((c) => `- ${courtText(c)}`),
    "",
    SPOONE,
    "예약이 어느 계정에 있는지는 모른다. Vault 에 있는 스포원 계정의 내예약관리(/fmcs/7)에서 날짜·시간·코트가 모두 같은 예약을 찾는다.",
    "",
    "지킬 것:",
    "- 날짜·시간·코트가 모두 같은 예약만 신청한다. 다른 예약은 건드리지 않는다.",
    "- 같은 예약이 없거나 어느 것인지 정해지지 않으면 신청하지 않고 멈춘다.",
    "- 이미 환불신청이나 취소가 된 예약이면 다시 신청하지 않고 그 상태를 적는다.",
    "- 신청 전 화면에 위약금이나 공제 금액이 0원이 아니게 나오면 신청하지 않고 금액을 적고 멈춘다.",
    "- 사유는 「개인사정」. 미리 채워진 환불 계좌는 바꾸지 않는다. 비어 있으면 채우지 말고 멈춘다.",
    "",
    "답의 마지막 줄은 아래 셋 가운데 하나로 쓴다:",
    "결과: 접수됨 (코트마다 접수번호)",
    "결과: 이미됨 (상태)",
    "결과: 못함 (까닭)",
  ].join("\n");
}

export function courtPrompt(r: { date: string; start: string; end: string; court: string }): string {
  return [
    "스포원 테니스 코트를 찾아 예약 신청서를 채워 주세요. 신청은 사용자가 직접 마칩니다.",
    "",
    `때: ${r.date} ${r.start}~${r.end}`,
    `코트: ${r.court || "정하지 않음 — 빈 실외 코트"}`,
    "",
    SPOONE,
    "",
    "지킬 것:",
    "- 말한 코트가 차 있으면 같은 때 빈 코트를 알려 주고, 다른 코트로 마음대로 바꾸지 않는다.",
    "- 신청서를 채운 뒤 자동입력 방지 문자 앞에서 멈춘다. 그 문자는 읽거나 풀지 않는다.",
    "- 신청·결제 단추를 누르지 않는다. 채운 탭은 닫지 않고 열어 둔다.",
    "",
    "답의 마지막 줄은 둘 가운데 하나로 쓴다:",
    "결과: 준비됨 (코트와 계정)",
    "결과: 못함 (까닭)",
  ].join("\n");
}

/** Aside 답의 마지막 「결과:」 줄. 없으면 null(됐다고 보지 않는다) */
export function asideResult(answer: string): { ok: boolean; text: string } | null {
  const hits = [...answer.matchAll(/^[\s*_>-]*결과\s*[:：]\s*[*_]*\s*(접수됨|이미됨|준비됨|못함)(.*)$/gm)];
  const m = hits.at(-1);
  return m ? { ok: m[1] !== "못함", text: `${m[1]}${m[2]!.replace(/[*_]+/g, "")}`.trim().slice(0, 300) } : null;
}

export const COACH_SYSTEM = [
  "너는 테니스 코치가 주인에게 보낸 카카오톡 메시지를 읽고, 주인이 할 일이 있는지 가른다.",
  "kind: court(코트를 예약해 달라. 「코트 예약해서 모임 올려 주세요」처럼 예약과 모임을 함께 부탁하면 meetup 이 아니라 court), meetup(예약해 달라는 말 없이 모임 일정만 올려 달라), notice(방에 공지·안내를 전해 달라), question(때를 바꿀 수 있는지·되는지 묻는 것처럼 주인의 답이 필요한 테니스 일정 물음), none(그 밖의 이야기 — 안부·정산·날씨·감사·이미 정한 일의 확인).",
  "확실하지 않으면 none.",
  "date: YYYY-MM-DD. 「담주 토」는 받은 날이 든 주의 다음 주 토요일(월요일이 주의 처음). start·end: HH:MM. 읽히지 않으면 null.",
  "오전·오후를 안 적은 시각은 코트 운영 시간(06~22시)에 맞게 읽는다.",
  "court: 코트를 말했으면 그 이름, 아니면 null. post_meetup: 모임도 올려 달라고 했으면 true.",
  "summary: 할 일 한 줄 40자 안.",
  "reply: 코치에게 보낼 짧고 공손한 답. 아직 하지 않은 일을 했다고 쓰지 않는다. question 이면 주인이 정할 일이므로 null.",
  "notice: notice 일 때 방에 올릴 글, 아니면 null.",
  '답은 JSON 하나만: {"kind":"...","date":string|null,"start":string|null,"end":string|null,"court":string|null,"post_meetup":bool,"summary":string,"reply":string|null,"notice":string|null}',
].join("\n");

export const coachDone = (m: Meetup) => `코치님, ${whenText(m)} ${courtsText(m.courts)} 예약했습니다. 방에 모임도 올려 두었어요!`;

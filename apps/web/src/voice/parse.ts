// i18n-ignore-file — 한국어 말 명령을 읽는 규칙(낱말·정규식). 영어 말은 아직 규칙이 없고 모델 묻기(core)로 간다(open-items O-51 ②-2b).
// 음성 조작 말 읽기(O-37 V2 — 규칙 먼저): 말 한 마디 → 화면에 할 일. 모델을 부르지 않는 순수 함수.
// 받아쓰기는 띄어쓰기가 들쭉날쭉해서(「오늘탭」·「오늘 탭으로 가 줘」) 빈칸·문장 부호를 뺀 꼴로 읽는다.
//   - 끄기: 「그만」·「말로 조작 꺼」·「음성 조작 끝」
//   - 뒤로: 「뒤로」·「뒤로 가」·「이전」·「돌아가」
//   - 스크롤: 「위로」·「올려」·「아래로」·「내려」(「조금」이면 조금) · 「맨 위」·「처음으로」·「맨 아래」·「끝까지」
//   - 자리 가기: 자리 이름(오늘·계획·기록·심부름·작업실·들은 것·도구·자료실·알림함) 뒤에 탭·화면·으로·가·열어·보여 줘 …
//     「심부름 눌러」처럼 누르기 꼴이어도 이름이 자리면 가기로 본다(목차 단·자리 줄 둘 다 있어도 헷갈리지 않게)
//   - 누르기: 「<이름> 눌러·클릭·선택·열어」 → 보이는 단추·링크 중 그 이름
//   - 번호(V3): 「번호 보여 줘」(보이는 누를 것 모두에 번호) · 「번호 지워」 · 「2번」·「두 번째」·「3번 눌러」(띄운 번호 고르기)
//   - 확인(V4): 「응」·「네」·「눌러」(위험 단추 물음에 답) · 「아니」·「취소」(물음·번호 거두기)
//   - 치기(V4): 「세션에 테스트 돌려 줘라고 쳐 줘」·「…라고 써 줘」 → 입력칸에 그 글 · 「보내」·「전송」 → 보내기 · 「입력 지워」 → 비우기
//   - 그 밖은 null — 「오토야」로 부른 말이면 OTTO 에게 넘기고, 아니면 core /api/voice/interpret 로 모델에 묻는다(act.ts)
import { GO_KEYS, type GoTarget } from "../shell/keys.ts";

export type ScrollHow = "up" | "down" | "top" | "bottom";

export type VoiceIntent =
  | { kind: "stop" }
  | { kind: "back" }
  | { kind: "scroll"; how: ScrollHow; small: boolean }
  | { kind: "go"; label: string; to: GoTarget }
  | { kind: "click"; name: string; say: string }
  | { kind: "numbers" }
  | { kind: "hideNumbers" }
  | { kind: "pick"; n: number }
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "type"; text: string; session: boolean }
  | { kind: "send" }
  | { kind: "clearText" }
  | { kind: "session" };

/** 「오토야」로 부른 말인가 — 부름을 뗀 나머지(없으면 null) */
export function calledOtto(said: string): string | null {
  const m = /^\s*오토(?:야|아|[\s,.!~])[\s,.!~]*(.*)$/s.exec(said.normalize("NFC"));
  const rest = m?.[1]?.trim();
  return m && rest ? rest : null;
}

/**
 * 「…라고 쳐 줘」(순수, 빈칸 살린 원래 말에서): 칠 글과 세션을 집었는지. 아니면 null.
 * 「세션에(게)」·「입력창에」·「여기에」는 앞에서 뗀다. 칠 글 끝의 문장 부호는 둔다(받아쓰기가 붙인 것만 뗌).
 */
export function parseType(said: string): { text: string; session: boolean } | null {
  const s = said.normalize("NFC").trim().replace(/^오토(?:야|아)?[\s,]*/, "");
  const m = /^(?:(세션|입력창|입력칸|여기)(?:에게|에|한테)\s*)?(.+?)\s*(?:이?라고|하고)\s*(?:쳐|써|적어|입력해|넣어)\s*(?:줘|줘요|주세요|봐)?[.!?。]*$/s.exec(s);
  if (!m) return null;
  const text = m[2]!.trim().replace(/^["'「『]|["'」』]$/g, "").trim();
  return text ? { text, session: m[1] === "세션" } : null;
}

const SINO: Record<string, number> = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
const NATIVE: Record<string, number> = { 한: 1, 하나: 1, 첫: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9 };

/** 수 말 → 수(1~99). 숫자·한자어(이십삼)·고유어(열두·스물은 안 받음) */
export function numberOf(w: string): number | null {
  if (/^\d{1,2}$/.test(w)) return Number(w) || null;
  const sino = /^(?:([이삼사오육칠팔구])?십)?([일이삼사오육칠팔구])?$/.exec(w);
  if (sino && w) {
    const tens = w.includes("십") ? (sino[1] ? SINO[sino[1]]! : 1) : 0;
    const ones = sino[2] ? SINO[sino[2]]! : 0;
    const n = tens * 10 + ones;
    return n > 0 ? n : null;
  }
  const native = /^(열)?(한|하나|첫|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉)?$/.exec(w);
  if (native && w) {
    const n = (native[1] ? 10 : 0) + (native[2] ? NATIVE[native[2]]! : 0);
    return n > 0 ? n : null;
  }
  return null;
}

/** 빈칸·문장 부호를 뺀 꼴(견주기용). 「오토야」 부름은 뗀다 */
export function compact(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\s.,!?~…。、，'"「」『』()[\]-]+/g, "")
    .replace(/^오토(야|아)?/, "")
    .toLowerCase();
}

/** 자리 이름 — 단축키 가기 표(GO_KEYS)와 같은 것 + 「들은거」 같은 받아쓰기 변형 */
// 큰 메뉴는 이름이 영어다(O-78): 받아쓰기가 한글로 적은 꼴과 예전 이름(core voice/interpret.ts VOICE_PLACES 도 이 이름을 쓴다)을 함께 받는다
const ALSO: Partial<Record<string, string[]>> = {
  records: ["기록"], // i18n-ignore — 예전 이름(O-81)
  errands: ["심부름", "어사이드", "에이사이드", "aside"], // i18n-ignore — 받아쓴 말
  workshop: ["작업실", "워크", "웍", "work"], // i18n-ignore — 받아쓴 말
  heard: ["들은것", "들은거", "라이브", "live"], // i18n-ignore — 받아쓴 말
  "#/tools": ["도구", "툴", "tool"], // i18n-ignore — 받아쓴 말
};
const PLACES: { names: string[]; label: string; to: GoTarget }[] = GO_KEYS.map((g) => ({
  names: [compact(g.label), ...(ALSO["tab" in g.to ? g.to.tab : g.to.hash] ?? [])],
  label: g.label,
  to: g.to,
}));

export function placeOf(name: string): { label: string; to: GoTarget } | null {
  const c = compact(name).replace(/(탭|화면|자리|칸|메뉴)$/, "");
  const p = PLACES.find((x) => x.names.includes(c));
  return p ? { label: p.label, to: p.to } : null;
}

const POLITE = "(줘|줘요|주세요|봐|봐줘|라|자)?";
const GO_TAIL = new RegExp(`^(.+?)(탭|화면|자리|칸|메뉴)?(으로|로|에)?(가|가줘|가자|이동|이동해|열어|열기|보여|보여줘|띄워|띄워줘|켜|켜줘)?${POLITE}$`);
const SESSION_GO = new RegExp(
  `^(그|이)?(코드)?세션(창|화면)?(((으로|로|에|을|를)?(가|가줘|가자|이동|이동해|열어|열기|들어가|들어가줘|보여|보여줘|띄워|띄워줘))|으로|로)${POLITE}(요)?$`,
);
const CLICK_TAIL = new RegExp(`^(.+?)(을|를)?(눌러|누르기|눌|클릭|클릭해|선택|선택해|탭해|열어)${POLITE}$`);

/** 보여 줄 이름: 말한 그대로에서 부름·끝 부호·누르기 말끝만 뗀다(빈칸은 둔다) */
function sayName(said: string): string {
  return said
    .trim()
    .replace(/^오토(야|아)?[\s,]*/, "")
    .replace(/[\s.,!?~…。]+$/, "")
    .replace(/\s*(을|를)?\s*(눌러|누르기|눌|클릭|클릭해|선택|선택해|탭해|열어)\s*(줘|줘요|주세요|봐|봐줘|라|자)?$/, "")
    .trim();
}

export function parseVoice(said: string): VoiceIntent | null {
  const s = compact(said);
  if (!s) return null;
  const typed = parseType(said);
  if (typed) return { kind: "type", ...typed };
  if (/^(응|네|예|그래|좋아|맞아|눌러|눌러줘|확인|오케이|ok|yes)(요)?$/.test(s)) return { kind: "yes" };
  if (/^(아니|아니야|아니요|아뇨|아냐|취소|취소해|됐어|안눌러|누르지마|하지마|노|no)$/.test(s)) return { kind: "no" };
  if (/^(보내|보내줘|보내요|보내기|전송|전송해|엔터)$/.test(s)) return { kind: "send" };
  if (/^(입력|글|입력창|입력칸|쓴거|친거)(다)?(지워|지워줘|비워|비워줘)$/.test(s)) return { kind: "clearText" };
  if (/^(그만|그만해|그만듣기|듣기그만|(말로|음성)조작(꺼|끄기|그만|끝|종료)(줘|해)?)$/.test(s)) return { kind: "stop" };
  if (/^(뒤로|뒤로가|뒤로가기|이전|이전화면|전화면|돌아가|돌아가기)(줘|자)?$/.test(s)) return { kind: "back" };

  const small = /조금|살짝|약간/.test(s);
  const rest = s.replace(/조금|살짝|약간/g, "").replace(/^(화면|스크롤)/, "");
  if (/^(맨위|맨위로|처음|처음으로|맨처음|꼭대기|위로끝까지)(가|가줘|올려|올려줘)?$/.test(rest)) return { kind: "scroll", how: "top", small: false };
  if (/^(맨아래|맨아래로|맨밑|맨밑으로|끝까지|끝으로|맨끝|아래로끝까지)(가|가줘|내려|내려줘)?$/.test(rest)) return { kind: "scroll", how: "bottom", small: false };
  if (/^(위로|위|올려|올려줘|위로올려|위로가|스크롤업|업)(줘)?$/.test(rest)) return { kind: "scroll", how: "up", small };
  if (/^(아래로|아래|밑으로|내려|내려줘|아래로내려|아래로가|스크롤다운|다운)(줘)?$/.test(rest)) return { kind: "scroll", how: "down", small };

  if (/^(번호|숫자)(보여|보여줘|띄워|띄워줘|켜|켜줘|붙여|붙여줘|달아|달아줘)?$/.test(s)) return { kind: "numbers" };
  if (/^(번호|숫자)(지워|지워줘|숨겨|숨겨줘|꺼|꺼줘|없애|없애줘|치워|치워줘)$/.test(s)) return { kind: "hideNumbers" };
  const pick = new RegExp(`^(\\d{1,2}|[가-힣]{1,4}?)(번째|번꺼|번거|번것|번)(을|를|이|가)?(눌러|클릭|클릭해|선택|선택해|열어)?${POLITE}$`).exec(s) ?? /^(\d{1,2})$/.exec(s);
  if (pick) {
    const n = numberOf(pick[1]!);
    if (n) return { kind: "pick", n };
  }

  // 「세션으로 이동해」·「세션 열어」·「그 세션 들어가」: 화면의 세션 링크로(하나면 열고 여럿이면 번호). 맨 「세션」 한 낱말은 누르기 이름으로 둔다
  if (SESSION_GO.test(s)) return { kind: "session" };

  const click = CLICK_TAIL.exec(s);
  if (click) {
    const name = click[1]!;
    const place = placeOf(name);
    if (place) return { kind: "go", ...place };
    return { kind: "click", name, say: sayName(said) || name };
  }
  const go = GO_TAIL.exec(s);
  if (go) {
    const place = placeOf(go[1]!);
    if (place) return { kind: "go", ...place };
  }
  return null;
}

// 음성 조작 말 읽기(O-37 V2 — 규칙 먼저): 말 한 마디 → 화면에 할 일. 모델을 부르지 않는 순수 함수.
// 받아쓰기는 띄어쓰기가 들쭉날쭉해서(「오늘탭」·「오늘 탭으로 가 줘」) 빈칸·문장 부호를 뺀 꼴로 읽는다.
//   - 끄기: 「그만」·「말로 조작 꺼」·「음성 조작 끝」
//   - 뒤로: 「뒤로」·「뒤로 가」·「이전」·「돌아가」
//   - 스크롤: 「위로」·「올려」·「아래로」·「내려」(「조금」이면 조금) · 「맨 위」·「처음으로」·「맨 아래」·「끝까지」
//   - 자리 가기: 자리 이름(오늘·계획·기록·심부름·작업실·들은 것·도구·자료실·알림함) 뒤에 탭·화면·으로·가·열어·보여 줘 …
//     「심부름 눌러」처럼 누르기 꼴이어도 이름이 자리면 가기로 본다(목차 단·자리 줄 둘 다 있어도 헷갈리지 않게)
//   - 누르기: 「<이름> 눌러·클릭·선택·열어」 → 보이는 단추·링크 중 그 이름
//   - 그 밖은 null(V3 에서 모델에 묻는다)
import { GO_KEYS, type GoTarget } from "../shell/keys.ts";

export type ScrollHow = "up" | "down" | "top" | "bottom";

export type VoiceIntent =
  | { kind: "stop" }
  | { kind: "back" }
  | { kind: "scroll"; how: ScrollHow; small: boolean }
  | { kind: "go"; label: string; to: GoTarget }
  | { kind: "click"; name: string; say: string };

/** 빈칸·문장 부호를 뺀 꼴(견주기용). 「오토야」 부름은 뗀다 */
export function compact(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\s.,!?~…。、，'"「」『』()[\]-]+/g, "")
    .replace(/^오토(야|아)?/, "")
    .toLowerCase();
}

/** 자리 이름 — 단축키 가기 표(GO_KEYS)와 같은 것 + 「들은거」 같은 받아쓰기 변형 */
const PLACES: { names: string[]; label: string; to: GoTarget }[] = GO_KEYS.map((g) => ({
  names: g.label === "들은 것" ? ["들은것", "들은거"] : [compact(g.label)],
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
  if (/^(그만|그만해|그만듣기|듣기그만|(말로|음성)조작(꺼|끄기|그만|끝|종료)(줘|해)?)$/.test(s)) return { kind: "stop" };
  if (/^(뒤로|뒤로가|뒤로가기|이전|이전화면|전화면|돌아가|돌아가기)(줘|자)?$/.test(s)) return { kind: "back" };

  const small = /조금|살짝|약간/.test(s);
  const rest = s.replace(/조금|살짝|약간/g, "").replace(/^(화면|스크롤)/, "");
  if (/^(맨위|맨위로|처음|처음으로|맨처음|꼭대기|위로끝까지)(가|가줘|올려|올려줘)?$/.test(rest)) return { kind: "scroll", how: "top", small: false };
  if (/^(맨아래|맨아래로|맨밑|맨밑으로|끝까지|끝으로|맨끝|아래로끝까지)(가|가줘|내려|내려줘)?$/.test(rest)) return { kind: "scroll", how: "bottom", small: false };
  if (/^(위로|위|올려|올려줘|위로올려|위로가|스크롤업|업)(줘)?$/.test(rest)) return { kind: "scroll", how: "up", small };
  if (/^(아래로|아래|밑으로|내려|내려줘|아래로내려|아래로가|스크롤다운|다운)(줘)?$/.test(rest)) return { kind: "scroll", how: "down", small };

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

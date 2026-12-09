// 내가 만든 렌즈 — 한 문장에서 칸 초안 만들기(D2-5, docs/design.md §5.3 「+ 또는 OTTO 줄에 『커피 잔 수를 기록하고 싶어』 → OTTO 가 칸 초안을 권하고 확인받는다」).
// 지금은 화면 규칙(낱말 표)으로 만든다. 모델 초안(core)은 뒤 단위 몫(docs/open-items/D2-5.md). 순수 함수라 시험한다.
import type { CustomColDef, CustomSpecInfo } from "../../extra-api.ts";
import { josa } from "../../writing/lens-kit.ts";

export interface LensDraft {
  name: string;
  /** 세는 칸 단위(「잔」) — 별점이면 null */
  unit: string | null;
  kind: "number" | "rating";
  spec: CustomSpecInfo;
  /** OTTO 가 하는 말 */
  say: string;
}

/** 낱말 → 단위·칸 이름(먼저 맞는 것) */
const KNOWN: [RegExp, { unit: string | null; kind: "number" | "rating"; header: string }][] = [
  [/커피|라떼|아메리카노|에스프레소|카페인/, { unit: "잔", kind: "number", header: "잔 수" }],
  [/맥주|와인|소주|술|위스키|막걸리/, { unit: "잔", kind: "number", header: "잔 수" }],
  [/물|^차$|녹차|보리차/, { unit: "ml", kind: "number", header: "양" }],
  [/담배/, { unit: "개비", kind: "number", header: "개비 수" }],
  [/영양제|비타민|약/, { unit: "알", kind: "number", header: "알 수" }],
  [/잠|수면/, { unit: "시간", kind: "number", header: "시간" }],
  [/명상|산책|낮잠|공부|연습|스트레칭|요가|독서|게임|유튜브|스크린/, { unit: "분", kind: "number", header: "시간" }],
  [/계단/, { unit: "층", kind: "number", header: "층 수" }],
  [/팔굽혀|푸시업|스쿼트|턱걸이|플랭크|윗몸/, { unit: "회", kind: "number", header: "횟수" }],
  [/걸음/, { unit: "걸음", kind: "number", header: "걸음 수" }],
  [/체온/, { unit: "℃", kind: "number", header: "체온" }],
  [/기분|컨디션|스트레스|집중|기운|만족|행복|피로/, { unit: null, kind: "rating", header: "점수" }],
];

/** 글에 단위가 바로 있으면 그것(「하루 몇 잔」 「몇 분」) */
const UNIT_IN_TEXT = /(잔|ml|mL|리터|분|시간|km|킬로|회|번|개비|개|장|쪽|알|층|kg|원|걸음)(?:\s*수|\s*씩)?/;

const TAIL =
  /\s*(?:(?:을|를)\s*)?(?:(?:하루|매일|날마다)\s*)?(?:몇\s*(?:잔|번|분|시간|개|회|알|장|쪽|층|ml)?\s*)?(?:마신|먹은|피운|한|본|읽은|쓴|걸은)?\s*(?:양|수|횟수|시간|점수)?\s*(?:을|를)?\s*(?:기록|적|세|재|남기|모으|추적|체크|관리)\w*.*$/;

/** 문장에서 세는 것의 이름(「커피 잔 수를 기록하고 싶어」 → 「커피」) */
export function subjectOf(text: string): string {
  let t = text.trim().replace(/^(?:오토야|OTTO)[,\s]*/i, "").replace(/[.!?。]+$/, "");
  t = t.replace(TAIL, "");
  t = t.replace(/\s+(?:잔|ml|분|시간|회|번|개비|개|장|쪽|알|층|걸음)\s*(?:수)?$/, "");
  t = t.replace(/\s*(?:마신|먹은|피운|한|본|읽은|걸은)\s*$/, "");
  t = t.replace(/\s*(?:양|수|횟수|점수)$/, "");
  t = t.replace(/(?:을|를|은|는|이|가|의)$/, "").trim();
  return t.slice(0, 20);
}

/** 한 문장 → 렌즈 초안(이름·칸·OTTO 의 말) */
export function draftLens(text: string): LensDraft | null {
  const raw = text.trim();
  if (!raw) return null;
  const name = subjectOf(raw) || raw.slice(0, 12);
  const known = KNOWN.find(([re]) => re.test(name) || re.test(raw))?.[1];
  const inText = UNIT_IN_TEXT.exec(raw.replace(name, ""))?.[1];
  const kind = known?.kind ?? "number";
  // 「명상한 시간」의 시간처럼 단위가 아니라 이름일 수 있는 낱말은 아는 단위가 이긴다
  const unit = kind === "rating" ? null : known && (!inText || inText === "시간" || inText === "번") ? known.unit : (inText ?? "번");
  const header = kind === "rating" ? "점수" : unit === "번" || unit === "회" ? "횟수" : (known?.header ?? unit ?? "횟수");
  const main: CustomColDef = kind === "rating" ? { key: "score", header, kind: "rating", max: 5 } : { key: "amount", header, kind: "number", ...(unit ? { unit } : {}) };
  const cols: CustomColDef[] = [
    { key: "date", header: "날짜", kind: "date", required: true },
    { key: "time", header: "시각", kind: "time" },
    main,
    { key: "note", header: "메모", kind: "text" },
  ];
  const spec: CustomSpecInfo = { format: 1, cols, date: "date", record: { title: `${name} {${main.key}}`, sub: "{note}" } };
  const say = kind === "rating" ? `‘${name}’${josa(name, "을", "를")} 하루 다섯 점으로 적을게요. 시각과 메모 칸도 둘게요.` : `‘${name}’${josa(name, "을", "를")} ${unit === "번" ? "한 번씩" : `${unit} 단위로`} 셀게요. 날짜·시각과 메모 칸도 둘게요.`;
  return { name, unit, kind, spec, say };
}

// 기록장 렌즈의 약속 — docs/design.md §5.3 「구현 구조」(D1-F2 가 만든다).
// 렌즈 하나 = records/lenses/<id>/lens.tsx 가 LensDef 를 export default 한다.
// 등록은 import.meta.glob("./lenses/*/lens.tsx", { eager: true }) 로 해서 공유 등록 파일을 두지 않는다(단위끼리 겹치지 않게).
import type { FC } from "react";
import { language } from "../i18n.ts";

/** 날짜 구간(양 끝 포함, YYYY-MM-DD) */
export interface DateRange {
  from: string;
  to: string;
}

/** 흐름에 놓이는 기록 한 줄 */
export interface Entry {
  id: string;
  /** 렌즈 id(LensDef.id) */
  lens: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time?: string;
  title: string;
  amount?: number;
  /** 렌즈가 제 꼴로 읽는 원본 */
  raw: unknown;
  /** 한 입력이 둘로 갈린 것(같은 값이면 점 둘을 가는 선으로 잇는다) */
  pairId?: string;
}

export interface LensDef {
  /** "money" | "body" | "food" | "words" | "read" | "photo" | "place" | "vault" | 내가 만든 렌즈 id */
  id: string;
  /** 렌즈 줄에 쓰는 낱말 */
  label: string;
  /** 삶의 결 CSS 변수 이름(예 "--grain-money") */
  grain: string;
  order: number;
  load(range: DateRange): Promise<Entry[]>;
  /** 대표 자리 */
  Head?: FC<{ range: DateRange; entries: Entry[] }>;
  /** 줄 조판 */
  Line: FC<{ entry: Entry }>;
  /** 펼친 칸 — 조작 줄(저장·지우기·접기)은 Editor 가 그린다(펼침 틀은 Editor 가 있으면 조작 줄을 붙이지 않는다).
   *  onDelete 를 받으면 지우기는 그것으로(장부의 4초 되돌리기 대기열 + 데스크 영수증) */
  Editor?: FC<{ entry: Entry; onDone(): void; onDelete?(): void }>;
  /** 옛 표시(지금은 Editor 가 있으면 늘 Editor 가 조작 줄을 그린다) */
  editorOwnsActs?: boolean;
  /** 달·해 줌의 농담 */
  dayValue?(entries: Entry[]): number;
  /** 날 머리 요약 낱말 — 그날 이 렌즈 줄들로(「지출 34,500」「세 끼」「달리기 7.7km」). 없으면 렌즈 이름 */
  summary?(entries: Entry[]): string;
  /** 같은 날 이 렌즈의 한 줄짜리가 셋 이상일 때 접은 한 줄(「물 마시기 다섯 번 · 1,600ml」). 접지 않으면 null */
  fold?(entries: Entry[]): string | null;
  /** 줄이 하나도 없으면(대표 자리 구간 — 지난달부터 오늘) 대표 자리 대신 장부의 빈 상태(한 문장 + 예시 줄)를 쓴다 — 「0 원」과 빈 막대를 그리지 않게 */
  quietWhenEmpty?: boolean;
  /** 이 날까지 가장 늦은 줄의 날짜(대표 자리 구간이 비었을 때 「마지막 10월 26일」). 없으면 장부가 한 해를 읽어 찾는다 */
  latest?(before: string): Promise<string | null>;
  /** 보관함: 전부 렌즈에 섞지 않음 */
  hidden?: boolean;
}

/** 렌즈 모듈 꼴(import.meta.glob 결과의 값) */
export interface LensModule {
  default: LensDef;
  /** 렌즈를 더 낸다 — DB 에서 오는 렌즈(내가 만든 렌즈, D2-5 lenses/custom). 렌즈 줄을 그릴 때 부르고, 실패하면 없는 셈 */
  more?: () => Promise<LensDef[]>;
}

/** glob 결과의 more() 를 모두 불러 한 목록으로(순서는 order). 하나가 실패해도 나머지는 낸다 */
export async function moreLenses(mods: Record<string, LensModule>): Promise<LensDef[]> {
  const lists = await Promise.all(Object.values(mods).map((m) => (typeof m?.more === "function" ? m.more().catch(() => []) : Promise.resolve([]))));
  return lists.flat().sort((a, b) => a.order - b.order);
}

/** glob 결과 → 순서대로 놓인 렌즈 목록(순수). 같은 id 가 둘이면 앞 것 */
export function lensList(mods: Record<string, LensModule>): LensDef[] {
  const seen = new Set<string>();
  const out: LensDef[] = [];
  for (const m of Object.values(mods)) {
    const d = m?.default;
    if (!d || typeof d.id !== "string" || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push(d);
  }
  return out.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "ko"));
}

/** 여러 렌즈의 줄을 날짜(새 날 먼저)·시각(늦은 것 먼저) 차례로 합친다(순수). hidden 렌즈는 「전부」에 섞지 않는다 */
export function mergeEntries(byLens: { lens: LensDef; entries: Entry[] }[], all = true): Entry[] {
  return byLens
    .filter((x) => !(all && x.lens.hidden))
    .flatMap((x) => x.entries)
    .sort((a, b) => (a.date === b.date ? (b.time ?? "").localeCompare(a.time ?? "") : b.date.localeCompare(a.date)));
}

const KO_COUNT = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"]; // i18n-ignore — 한국어 셈 낱말(영어는 숫자)
/** 세는 말 「세 끼」「다섯 번」의 앞 낱말(열 넘으면 숫자). 영어는 숫자 */
export const koCount = (n: number): string => (language() === "en" ? String(n) : (KO_COUNT[n] ?? String(n)));

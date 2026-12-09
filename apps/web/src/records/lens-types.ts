// 기록장 렌즈의 약속 — docs/design.md §5.3 「구현 구조」(D1-F2 가 만든다).
// 렌즈 하나 = records/lenses/<id>/lens.tsx 가 LensDef 를 export default 한다.
// 등록은 import.meta.glob("./lenses/*/lens.tsx", { eager: true }) 로 해서 공유 등록 파일을 두지 않는다(단위끼리 겹치지 않게).
import type { FC } from "react";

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
  /** "money" | "body" | "food" | "words" | "read" | "photo" | "place" | "seen" | "vault" | 내가 만든 렌즈 id */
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
  /** 펼친 칸 */
  Editor?: FC<{ entry: Entry; onDone(): void }>;
  /** Editor 가 제 낱말 줄(지우기 · 날짜 옮기기 · 접기)을 그린다 — 펼침 틀이 「지우기 · 접기」를 또 붙이지 않는다(돈·몸·먹은 것의 LineEditor) */
  editorOwnsActs?: boolean;
  /** 달·해 줌의 농담 */
  dayValue?(entries: Entry[]): number;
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

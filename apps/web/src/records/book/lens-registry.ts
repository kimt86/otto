// 렌즈 모음 — docs/design.md §5.3 「구현 구조」.
// 렌즈 폴더(records/lenses/<id>/lens.tsx)를 import.meta.glob 로 모은다(공유 등록 파일 없음). 같은 id 면 렌즈 폴더가 기본 렌즈(base-lenses.ts)를 이긴다.
// 렌즈가 Line 을 주지 않으면 기본 줄(line.tsx DefaultLine)을 쓴다.
// 내가 만든 렌즈(직접 만드는 기록)는 core 목록(GET /api/custom-apps)에서 늘어난다 — 렌즈 폴더에 custom 이 있으면 그쪽에 맡긴다.
import { useEffect, useMemo, useState } from "react";
import { lensList, type LensDef, type LensModule } from "../lens-types.ts";
import { recordsApi } from "../records-api.ts";
import { BASE_LENSES, customLens } from "./base-lenses.ts";
import { DefaultLine } from "./line.tsx";

const FOLDER: Record<string, LensModule> = import.meta.glob<LensModule>("../lenses/*/lens.tsx", { eager: true });

/** 렌즈 폴더 + 기본 렌즈 → 순서대로 놓인 렌즈 목록(순수). 폴더 렌즈가 같은 id 의 기본 렌즈를 이긴다 */
export function mergeLenses(folder: Record<string, LensModule>, base: LensDef[] = BASE_LENSES, extra: LensDef[] = []): LensDef[] {
  const own = lensList(folder).map((l) => ((l.Line as LensDef["Line"] | undefined) ? l : { ...l, Line: DefaultLine }));
  const ids = new Set(own.map((l) => l.id));
  const customOwned = own.some((l) => l.id === "custom" || l.id.startsWith("custom-"));
  const rest = [...base, ...(customOwned ? [] : extra)].filter((l) => !ids.has(l.id));
  return [...own, ...rest].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "ko"));
}

/** 렌즈 폴더에서 온 렌즈 id(시험·화면 확인용) */
export const folderLensIds = () => lensList(FOLDER).map((l) => l.id);

let customCache: LensDef[] | null = null;

/** 장부가 쓰는 렌즈 목록. 내가 만든 렌즈는 읽히면 더해진다 */
export function useLenses(): LensDef[] {
  const [extra, setExtra] = useState<LensDef[]>(customCache ?? []);
  useEffect(() => {
    let live = true;
    recordsApi
      .customApps()
      .then(({ apps }) => {
        customCache = apps.filter((a) => !a.archivedAt).map(customLens);
        if (live) setExtra(customCache);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => mergeLenses(FOLDER, BASE_LENSES, extra), [extra]);
}

/** 삶의 결 변수 이름(「--grain-money」) → GrainDot 이름(「money」). 모르는 것은 그대로(점은 ink-3) */
export const grainName = (grain: string) => grain.replace(/^--grain-/, "");

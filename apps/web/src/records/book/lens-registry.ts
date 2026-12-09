// 렌즈 모음 — docs/design.md §5.3 「구현 구조」.
// 렌즈 폴더(records/lenses/<id>/lens.tsx)를 import.meta.glob 로 모은다(공유 등록 파일 없음). 같은 id 면 렌즈 폴더가 기본 렌즈(base-lenses.ts)를 이긴다.
// 렌즈가 Line 을 주지 않으면 기본 줄(line.tsx DefaultLine)을 쓴다.
// 내가 만든 렌즈(직접 만드는 기록)는 core 목록(GET /api/custom-apps)에서 늘어난다 — 렌즈 폴더에 custom 이 있으면 그쪽에 맡긴다.
import { useEffect, useMemo, useState } from "react";
import { lensList, moreLenses, type LensDef, type LensModule } from "../lens-types.ts";
import { LENS_CHANGED } from "../writing/lens-kit.ts";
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

/** 렌즈 폴더가 more() 로 내가 만든 렌즈를 직접 돌려주는가(D2-5 lenses/custom) */
const FOLDER_MORE = Object.values(FOLDER).some((m) => typeof m?.more === "function");

/** more() 가 돌려준 렌즈를 목록에 더한다(순수) — 같은 id 는 앞의 것이 이기고, Line 이 없으면 기본 줄 */
export function withMore(list: LensDef[], more: LensDef[]): LensDef[] {
  const ids = new Set(list.map((l) => l.id));
  const add = more.filter((l) => !ids.has(l.id)).map((l) => ((l.Line as LensDef["Line"] | undefined) ? l : { ...l, Line: DefaultLine }));
  return [...list, ...add].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "ko"));
}

let customCache: LensDef[] | null = null;

/** 장부가 쓰는 렌즈 목록. 내가 만든 렌즈는 읽히면 더해지고, 렌즈가 otto:lens-changed 를 보내면 다시 읽는다 */
export function useLenses(): LensDef[] {
  const [extra, setExtra] = useState<LensDef[]>(customCache ?? []);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    const bump = () => setRev((r) => r + 1);
    window.addEventListener(LENS_CHANGED, bump);
    return () => window.removeEventListener(LENS_CHANGED, bump);
  }, []);
  useEffect(() => {
    let live = true;
    const load = FOLDER_MORE ? moreLenses(FOLDER) : recordsApi.customApps().then(({ apps }) => apps.filter((a) => !a.archivedAt).map(customLens));
    load
      .then((list) => {
        customCache = list;
        if (live) setExtra(list);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [rev]);
  return useMemo(() => (FOLDER_MORE ? withMore(mergeLenses(FOLDER, BASE_LENSES), extra) : mergeLenses(FOLDER, BASE_LENSES, extra)), [extra]);
}

/** 삶의 결 변수 이름(「--grain-money」) → GrainDot 이름(「money」). 모르는 것은 그대로(점은 ink-3) */
export const grainName = (grain: string) => grain.replace(/^--grain-/, "");

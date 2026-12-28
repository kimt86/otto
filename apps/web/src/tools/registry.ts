// 도구 모음(O-39, docs/design.md §5.10) — OTTO 안에서 만든 작은 앱(「유튜브 → 글」 …)을 한 곳에 꽂는다.
// 약속: 도구 하나 = 폴더 하나 tools/<id>/tool.ts 가 ToolDef 를 default export. 여기서 import.meta.glob 로 모은다(공유 등록 파일 없음).
// 도구 첫 화면(#/tools) 줄·목차 단·폰 전체 메뉴·⌘K 가 모두 이 목록을 읽는다. 화면(Screen)은 lazy 로 두어 첫 화면이 도구 코드를 받지 않게 한다.
import type { ComponentType, LazyExoticComponent } from "react";
import type { IconName } from "../ui/icon.tsx";

export interface ToolScreenProps {
  /** 도구 주소 뒤 조각 — #/tools/youtube/p/a/b → ["p", "a", "b"] */
  path: string[];
  now: number;
  onError: (e: unknown) => void;
}

/** 도구가 최근에 만든 것 하나 */
export interface ToolRecent {
  id: string;
  title: string;
  meta: string;
  href: string;
  /** 그림 주소(16:9) — 없으면 빈 상자 */
  img?: string | null;
}

export interface ToolDef {
  /** 주소 조각(#/tools/<id>) — 소문자·숫자·- */
  id: string;
  /** 이름(「유튜브 → 글」) */
  name: string;
  /** 무엇을 하는지 한 줄 */
  description: string;
  /** ⌘K 숨은 낱말 */
  keywords?: string;
  /** ⌘K 줄 아이콘 */
  icon?: IconName;
  /** 첫 화면 차례(작은 것이 위) */
  order: number;
  /**
   * 살아 있는 사실 한 줄(「채널 9개 · 이번 주 글 3편」). 도구 첫 화면이 열 때 부른다. 못 읽으면 null(줄은 그대로 선다).
   * busy 면 그 줄 앞에 OTTO 점(생각 중) — 도구가 지금 일하는 중.
   */
  fact?: (now: number) => Promise<{ text: string; busy?: boolean } | null>;
  /** 최근에 만든 것(넓은 화면 첫 화면에서 도구들 아래 한 줄, O-117). 못 읽거나 없으면 도구 줄만 */
  recent?: { label: string; load: () => Promise<ToolRecent[]> };
  /** 도구 화면 — 깊이 1 지면 안에 그린다(뒤로 줄 「‹ 도구」는 틀이 그린다) */
  Screen: ComponentType<ToolScreenProps> | LazyExoticComponent<ComponentType<ToolScreenProps>>;
}

export interface ToolModule {
  default?: ToolDef;
}

const FOLDER: Record<string, ToolModule> = import.meta.glob<ToolModule>("./*/tool.ts", { eager: true });

/** 폴더 모듈 → 도구 목록(순수 — id 꼴이 틀리거나 겹치면 뺀다, order 순) */
export function toolList(folder: Record<string, ToolModule>): ToolDef[] {
  const seen = new Set<string>();
  const out: ToolDef[] = [];
  for (const m of Object.values(folder)) {
    const t = m?.default;
    if (!t || !/^[a-z0-9-]+$/.test(t.id) || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "ko"));
}

export const TOOLS: ToolDef[] = toolList(FOLDER);
export const toolById = (id: string | undefined): ToolDef | null => (id ? (TOOLS.find((t) => t.id === id) ?? null) : null);

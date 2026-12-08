// 기록 공간의 앱 목록과 주소 조각(U37a — 모모 nanalog/apps.ts 를 옮김).
// 모모는 나날로그 APPS(기본 10개, 할 일 포함) + 드라이브 정의서의 만든 앱을 드라이브 「앱 배치」 순서로 보였다.
// OTTO 는 core 레지스트리(GET /api/records/apps — 등록 순서 = 화면 순서, open-items U22)가 앱 목록의 원본이다. 할 일 앱은 OTTO 할 일(O-15)이라 없다.
// 레지스트리 밖 기록 앱: 비밀 보관함(/api/vault — U24, 화면 U39)은 여기서 덧붙이고, 직접 만드는 앱(/api/custom-apps — U23)은 `u-<번호>`.
// 앱 배치(순서·숨김) 설정은 옮기지 않았다(나날로그 설정 화면이 안 옮김 목록 — 필요하면 뒤에 kv 로).
import type { IconName } from "../ui/icon.tsx";
import { customIcon } from "./custom/icons.ts";
import type { CustomAppInfo, RecordAppInfo } from "./records-api.ts";

export interface RecApp {
  /** 주소 조각(#/records/<key>) — 레지스트리 앱 이름, 보관함 vault, 직접 만드는 앱 u-<번호> */
  key: string;
  name: string;
  desc: string;
  icon: IconName;
  /** 앱 색 — records-space.css 의 --hue-<key>(직접 만드는 앱은 --hue-c-<이름>) */
  hue: string;
  /** 레지스트리 정의(레지스트리 앱만) */
  info?: RecordAppInfo;
  /** 직접 만드는 앱 정의 */
  custom?: CustomAppInfo;
}

/** 레지스트리 아이콘 낱말 → 웹 아이콘 한 벌 이름 */
const ICON_OF: Record<string, IconName> = {
  wallet: "wallet",
  "book-open": "diary",
  calendar: "calendar",
  utensils: "utensils",
  book: "book",
  plane: "plane",
  "sticky-note": "note",
  dumbbell: "dumbbell",
  video: "play",
  key: "key",
};
export const iconOf = (name: string): IconName => ICON_OF[name] ?? "grid";

/** 앱 설명(나날로그 APPS 설명을 OTTO 에 맞게 — 구글 시트·문서 말은 뺐다) */
export const APP_DESC: Record<string, string> = {
  ledger: "지출·수입을 한 줄씩",
  diary: "하루 한 편",
  calendar: "일정과 모든 기록을 한 달력에",
  workout: "러닝, 체성분, 웨이트",
  meal: "무엇을 얼마나 먹었나",
  reading: "읽는 책, 읽은 책",
  travel: "다녀온 곳의 기록",
  memo: "떠오른 것을 그냥 적어 두는 곳",
  vault: "계정·번호·비밀값",
  photos: "올린 사진, 기록에 붙이기",
  videos: "구독 채널 새 영상, 영상 글",
};

/** 비밀 보관함 — 레지스트리 밖(/api/vault) */
export const VAULT_APP: RecApp = { key: "vault", name: "비밀 보관함", desc: APP_DESC.vault!, icon: "key", hue: "var(--hue-vault)" };

/** 사진 — 레지스트리 밖(/api/photos — U24, 화면 U39) */
export const PHOTOS_APP: RecApp = { key: "photos", name: "사진", desc: APP_DESC.photos!, icon: "image", hue: "var(--hue-photos, var(--accent))" };

/** 레지스트리를 못 읽을 때 보일 기본 목록(core CORE_APPS·운동·영상 글 순서) — 앱 화면은 레지스트리가 와야 열린다 */
export const FALLBACK_APPS: RecApp[] = [
  ["ledger", "가계부", "wallet"],
  ["diary", "일기", "book-open"],
  ["calendar", "캘린더", "calendar"],
  ["meal", "식사", "utensils"],
  ["reading", "독서", "book"],
  ["travel", "여행", "plane"],
  ["memo", "메모", "sticky-note"],
  ["workout", "운동", "dumbbell"],
  ["videos", "영상 글", "video"],
].map(([key, name, icon]) => ({ key: key!, name: name!, desc: APP_DESC[key!] ?? "", icon: iconOf(icon!), hue: `var(--hue-${key}, var(--accent))` }));

/** 레지스트리 → 앱 목록(등록 순서 그대로) + 보관함(레지스트리에 없으면 끝에) */
export function registryApps(infos: RecordAppInfo[]): RecApp[] {
  const apps: RecApp[] = infos.map((info) => ({
    key: info.app,
    name: info.label,
    desc: APP_DESC[info.app] ?? "",
    icon: iconOf(info.icon),
    hue: `var(--hue-${info.app}, var(--accent))`,
    info,
  }));
  const withVault = apps.some((a) => a.key === VAULT_APP.key) ? apps : [...apps, VAULT_APP];
  return [...withVault, PHOTOS_APP];
}

const HUE_NAME = /^[a-z]+$/;
/** 직접 만드는 앱 → 목록 줄(보관한 앱은 빠진다). 색은 정의서 hue(--hue-c-<이름>), 아이콘은 지금은 격자 하나(아이콘 고르기는 U39) */
export function customApps(list: CustomAppInfo[]): RecApp[] {
  return list
    .filter((c) => !c.archivedAt)
    .map((c) => {
      const hue = typeof c.spec.hue === "string" && HUE_NAME.test(c.spec.hue) ? c.spec.hue : null;
      return {
        key: `u-${c.id}`,
        name: c.name,
        desc: typeof c.spec.desc === "string" ? c.spec.desc : "직접 만든 앱",
        icon: customIcon(typeof c.spec.icon === "string" ? c.spec.icon : ""),
        hue: hue ? `var(--hue-c-${hue}, var(--accent))` : "var(--accent)",
        custom: c,
      };
    });
}

/** 앱 key → 앱 */
export const findApp = (key: string, apps: RecApp[]): RecApp | null => apps.find((a) => a.key === key) ?? null;

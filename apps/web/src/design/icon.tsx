// 아이콘 한 벌 — docs/design.md §2.6. 20px 격자, 선 1.5px, 둥근 끝, 채움 없음, 색은 글자색(currentColor).
// 이 열넷 밖은 낱말로 쓴다. 기록 종류·기기·설정 묶음에는 아이콘을 붙이지 않는다.
// 자리 여섯과 「메뉴」만 따로 PlaceIcon 한 벌을 둔다(O-73 — 2026-12-20 폰 자리 줄에 아이콘, 사용자 「A부터 E까지 다 적용해」).
import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  // 마이크
  mic: (
    <>
      <rect x="7.25" y="2.75" width="5.5" height="9.5" rx="2.75" />
      <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.25" />
    </>
  ),
  // 보내기(↑)
  send: <path d="M10 16V4.5M5 9.25 10 4.25l5 5" />,
  // 뒤로(←)
  back: <path d="M16 10H4.5M9.25 5 4.25 10l5 5" />,
  // 닫기
  close: <path d="M5 5l10 10M15 5 5 15" />,
  // 더하기
  plus: <path d="M10 4v12M4 10h12" />,
  // 더보기(⋯) — 점은 길이 0 의 둥근 끝 선
  more: <path d="M4.5 10h.01M10 10h.01M15.5 10h.01" strokeWidth="2.25" />,
  // 찾기
  search: (
    <>
      <circle cx="8.75" cy="8.75" r="5" />
      <path d="M12.5 12.5 16.25 16.25" />
    </>
  ),
  // 잠금
  lock: (
    <>
      <rect x="4.25" y="8.75" width="11.5" height="8" rx="1.5" />
      <path d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.5 0v2.25" />
    </>
  ),
  // 사진
  photo: (
    <>
      <rect x="2.75" y="4.25" width="14.5" height="11.5" rx="1.5" />
      <circle cx="7.25" cy="8.25" r="1.25" />
      <path d="M17.25 12.75 13 8.75 5 15.75" />
    </>
  ),
  // 첨부
  attach: <path d="M15.75 9.5 10 15.25a3.75 3.75 0 0 1-5.3-5.3l6-6a2.5 2.5 0 0 1 3.55 3.53l-6 6a1.25 1.25 0 0 1-1.77-1.77L12 6.25" />,
  // 되돌리기
  undo: <path d="M7 4.75 3.75 8 7 11.25M3.75 8h8a4.25 4.25 0 0 1 0 8.5H8.5" />,
  // 재생
  play: <path d="M6.5 4.25v11.5L15.5 10z" />,
  // 멈춤
  pause: <path d="M7 4.75v10.5M13 4.75v10.5" />,
  // 끌기 손잡이
  grip: <path d="M7.25 5.5h.01M12.75 5.5h.01M7.25 10h.01M12.75 10h.01M7.25 14.5h.01M12.75 14.5h.01" strokeWidth="2" />,
};

export const ICON_SET = ["mic", "send", "back", "close", "plus", "more", "search", "lock", "photo", "attach", "undo", "play", "pause", "grip"] as const;
export type IconId = (typeof ICON_SET)[number];

/** 아이콘 하나. label 을 주면 화면 읽기에 그 이름, 아니면 꾸밈(옆 낱말이 이름을 맡는다) */
export function Icon({ name, size = 20, label, className }: { name: IconId; size?: number; label?: string; className?: string }) {
  return (
    <svg
      className={`d-icon${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {P[name]}
    </svg>
  );
}

// ── 자리 아이콘(O-73): 자리 줄(폰)·메뉴 시트에서 낱말 위에. 같은 격자·선 ──
const PLACE: Record<string, ReactNode> = {
  // 오늘 — 해
  today: (
    <>
      <circle cx="10" cy="10" r="3.25" />
      <path d="M10 2.75v1.5M10 15.75v1.5M2.75 10h1.5M15.75 10h1.5M4.87 4.87l1.06 1.06M14.07 14.07l1.06 1.06M4.87 15.13l1.06-1.06M14.07 5.93l1.06-1.06" />
    </>
  ),
  // 계획 — 깃발
  plan: <path d="M5.25 17.25V3.25M5.25 4h9.5l-2.25 3.25 2.25 3.25h-9.5" />,
  // 기록 — 책
  records: <path d="M4.5 15.5V4.75A1.75 1.75 0 0 1 6.25 3h9.25v11.25H6.25a1.75 1.75 0 0 0 0 3.5h9.25" />,
  // 심부름 — 체크 목록
  errands: (
    <>
      <rect x="4.25" y="3.25" width="11.5" height="13.5" rx="1.5" />
      <path d="M7.25 8.25 8.75 9.75l3.25-3.25M7.25 13h5.5" />
    </>
  ),
  // 작업실 — 단말
  workshop: (
    <>
      <rect x="2.75" y="4" width="14.5" height="12" rx="1.5" />
      <path d="M6 8.25 8.25 10.25 6 12.25M10.5 12.5h3.5" />
    </>
  ),
  // 들은 것 — 소리 물결
  heard: <path d="M3.25 9.25v1.5M6.25 6.75v6.5M9.25 4.25v11.5M12.25 7.25v5.5M15.25 5.75v8.5" />,
  // 도구 — 조각 셋과 더하기
  tools: (
    <>
      <rect x="3.25" y="3.25" width="5.75" height="5.75" rx="1.75" />
      <rect x="3.25" y="11.25" width="5.75" height="5.75" rx="1.75" />
      <rect x="11.25" y="11.25" width="5.75" height="5.75" rx="1.75" />
      <path d="M14.1 3v6M11.1 6h6" />
    </>
  ),
  // 메뉴(자리 시트 열기)
  menu: <path d="M3.75 5.5h12.5M3.75 10h12.5M3.75 14.5h12.5" />,
};
export type PlaceIconId = "today" | "plan" | "records" | "errands" | "workshop" | "heard" | "tools" | "menu";

/** 자리 아이콘 하나(꾸밈 — 옆·아래 낱말이 이름을 맡는다) */
export function PlaceIcon({ name, size = 20, className }: { name: PlaceIconId; size?: number; className?: string }) {
  return (
    <svg className={`d-icon${className ? ` ${className}` : ""}`} width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden={true} focusable="false">
      {PLACE[name]}
    </svg>
  );
}

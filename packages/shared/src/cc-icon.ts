// 프로젝트 대표 이미지 찾는 규칙(2026-12-03 리디자인 7 — 사용자 「프로필 사진 쓸거면 각 세션에서 대표적인 이미지로(컨텐츠 채널 프로필 이미지나 앱 아이콘 등)」).
// relay 가 세션 저장소의 추적 파일 목록(git ls-files — 무시 파일·node_modules 는 원래 없다)을 이 규칙으로 줄 세워 맨 앞 하나의 경로만 알려 준다(docs.icon).
// 그림 자체는 예전 원본 길(docs.raw — 레포 안·`.git` 밖·비밀 이름 아님·링크 재검사)로 내려간다. 이 파일은 zod 를 쓰지 않는다.
//
// 순서(앞 단계에 맞는 파일이 있으면 뒤 단계는 보지 않는다. 같은 단계 안에서는 얕은 경로 → 짧은 경로 → 이름 순):
//   0) `.momo/icon.(png|jpg|jpeg|webp)` — 프로젝트가 직접 정한 대표 이미지(콘텐츠 채널 프로필 사진을 여기 두면 된다)
//   1) apple-touch-icon*.png            2) icon-180·icon-192(.png — `icon_192`·`icon192` 도)
//   3) AppIcon.appiconset/ 안 png(이름에 128·180·192·256 이 든 것 먼저)
//   4) icon·app-icon·appicon(-숫자)     5) favicon*(png 등)      6) logo
//   7) profile·avatar·channel — 저장소에 든 채널 프로필 사진
// 확장자는 png·jpg·jpeg·webp 만(svg 는 원본 길이 막고 ico 는 브라우저가 형식을 못 맞춘다). 6단계보다 깊은 경로와
// node_modules·vendor·시험·견본·문서 폴더(ICON_SKIP_DIRS) 아래는 보지 않는다. 크기 상한 ICON_MAX_BYTES 는 relay 가 잰다.

/** 대표 이미지 파일 하나 상한(넘으면 다음 후보) */
export const ICON_MAX_BYTES = 512 * 1024;
/** 경로 조각 수 상한(apps/web/public/icons/icon-192.png 가 5) */
export const ICON_MAX_DEPTH = 7;
/** relay 가 크기·실제 경로를 확인해 볼 후보 수 */
export const ICON_MAX_TRIES = 8;
export const ICON_EXTS = ["png", "jpg", "jpeg", "webp"] as const;
const SKIP_DIRS = new Set(["node_modules", "vendor", "third_party", "test", "tests", "__tests__", "fixtures", "mock", "mocks", "research", "worklog", "docs", "doc", "kb", "examples", "example", "dist", "build", ".git"]);

/** 경로 하나의 단계(작을수록 먼저). 대표 이미지가 아니면 null */
export function iconRank(rel: string): number | null {
  const parts = rel.split("/");
  if (parts.length > ICON_MAX_DEPTH || parts.some((p) => p === "" || p === "..")) return null;
  const file = parts[parts.length - 1]!.toLowerCase();
  const dot = file.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = file.slice(dot + 1);
  const stem = file.slice(0, dot);
  if (!(ICON_EXTS as readonly string[]).includes(ext)) return null;
  const dirs = parts.slice(0, -1).map((p) => p.toLowerCase());
  if (dirs.length === 1 && dirs[0] === ".momo" && stem === "icon") return 0;
  if (dirs.some((d) => SKIP_DIRS.has(d))) return null;
  if (ext === "png" && stem.startsWith("apple-touch-icon")) return 1;
  if (ext === "png" && /^icon[-_]?(180|192)$/.test(stem)) return 2;
  if (ext === "png" && dirs[dirs.length - 1] === "appicon.appiconset") return /(128|180|192|256)/.test(stem) ? 3 : 3.5;
  if (/^(icon|app-?icon)([-_]?\d+(x\d+)?)?$/.test(stem)) return 4;
  if (/^favicon([-_]?\d+(x\d+)?)?$/.test(stem)) return 5;
  if (stem === "logo") return 6;
  if (stem === "profile" || stem === "avatar" || stem === "channel") return 7;
  return null;
}

/** 추적 파일 경로들(레포 뿌리 기준) → 대표 이미지 후보를 먼저 볼 순서로 */
export function iconCandidates(paths: readonly string[]): string[] {
  const got: { rel: string; rank: number; depth: number }[] = [];
  for (const rel of paths) {
    const rank = iconRank(rel);
    if (rank !== null) got.push({ rel, rank, depth: rel.split("/").length });
  }
  got.sort((a, b) => a.rank - b.rank || a.depth - b.depth || a.rel.length - b.rel.length || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return got.map((g) => g.rel);
}

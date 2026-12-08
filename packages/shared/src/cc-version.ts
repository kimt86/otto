// Claude Code 판 번호(2026-11-12 세션 업데이트 — 사용자 「모모앱에서는 업데이트를 못하니 페이블 5.2 모델을 고를 수가 없어」):
// 세션이 쓰는 판(상태줄 JSON version)과 호스트에 설치된 판(`claude --version`)·npm 최신판을 견준다. 「2.1.322」 꼴만(앞에 v·뒤 글은 떼고).

/** "2.1.322" / "v2.1.322" / "2.1.322 (Claude Code)" → [2,1,322]. 모양이 아니면 null */
export function parseVersion(v: string | null | undefined): number[] | null {
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)/.exec(v ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** a < b 면 -1, 같으면 0, 크면 1. 한쪽이라도 모양이 아니면 null */
export function compareVersions(a: string | null | undefined, b: string | null | undefined): -1 | 0 | 1 | null {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) {
    if (x[i]! < y[i]!) return -1;
    if (x[i]! > y[i]!) return 1;
  }
  return 0;
}

/** 세션 판(have)이 설치된 판(installed)보다 낮은가 — 둘 다 알 때만 true */
export const isOlder = (have: string | null | undefined, installed: string | null | undefined): boolean => compareVersions(have, installed) === -1;

/** `claude --version` 출력 → "2.1.322"(모양이 아니면 null) */
export function cleanVersion(out: string | null | undefined): string | null {
  const p = parseVersion(out);
  return p ? p.join(".") : null;
}

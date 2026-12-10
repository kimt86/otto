// 프로젝트 대표 이미지(2026-12-03 리디자인 7 — 「프로필 사진 쓸거면 각 세션에서 대표적인 이미지로(컨텐츠 채널 프로필 이미지나 앱 아이콘 등)」).
// 예전 글자 얼굴(이름 해시 색 원 + 첫 글자)은 정보가 없어 없앴다. 대표 이미지가 있는 프로젝트만 작은 그림을 그리고, 없으면 아무것도 그리지 않는다.
// 찾는 규칙은 @otto/shared cc-icon.ts(relay 가 저장소의 추적 파일에서 고른다): core GET …/icon → { path } → 그림은 파일 탭 원본 길(docRawUrl → …/files/raw).
// 경로는 호스트·세션 폴더마다 이 기기에 기억한다(localStorage otto.projectIcons — 찾은 것 24시간, 없는 것 6시간). 실패(옛 core·옛 relay·끊김)는 10분 동안 다시 묻지 않는다.
import { useEffect, useState } from "react";
import { api, docRawUrl, type CcSession } from "../api.ts";

const KEY = "otto.projectIcons";
export const ICON_FOUND_MS = 24 * 3600_000;
export const ICON_NONE_MS = 6 * 3600_000;
const FAIL_MS = 10 * 60_000;
const MAX_KEPT = 60;

type Kept = { p: string | null; t: number };
type Who = Pick<CcSession, "host" | "sessionId" | "cwd" | "state">;

let mem: Map<string, Kept> | null = null;
const failed = new Map<string, number>();
const asking = new Map<string, Promise<string | null>>();

function kept(): Map<string, Kept> {
  if (mem) return mem;
  mem = new Map();
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Kept>;
    for (const [k, x] of Object.entries(v)) if (x && (typeof x.p === "string" || x.p === null) && typeof x.t === "number") mem.set(k, x);
  } catch {
    // 개인 정보 보호 모드·깨진 값
  }
  return mem;
}
function save() {
  const m = kept();
  // 오래된 것부터 버린다
  const rows = [...m.entries()].sort((a, b) => b[1].t - a[1].t).slice(0, MAX_KEPT);
  mem = new Map(rows);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(rows)));
  } catch {
    // 개인 정보 보호 모드 등
  }
}

/** 기억한 값이 아직 쓸 만한가(순수) */
export const iconFresh = (k: Kept, now: number) => now >= k.t && now - k.t < (k.p ? ICON_FOUND_MS : ICON_NONE_MS);
const keyOf = (s: Who) => `${s.host}\n${s.cwd}`;
/** 대표 이미지를 물을 수 있는 세션(끝나지 않았고 폴더를 앎) */
export const iconAskable = (s: Who | null | undefined): s is Who => !!s && s.state !== "ended" && !!s.cwd;

/** 시험용: 기억을 비운다 */
export function resetProjectIcons() {
  mem = null;
  failed.clear();
  asking.clear();
}

/** 이 세션 프로젝트의 대표 이미지 주소(없거나 아직 모르면 null). 같은 폴더는 한 번만 묻는다 */
export function useProjectIcon(s: Who | null | undefined): string | null {
  const ok = iconAskable(s);
  const key = ok ? keyOf(s) : "";
  const [, bump] = useState(0);
  useEffect(() => {
    if (!ok) return;
    const now = Date.now();
    const hit = kept().get(key);
    if (hit && iconFresh(hit, now)) return;
    if (now - (failed.get(key) ?? 0) < FAIL_MS) return;
    let live = true;
    let p = asking.get(key);
    if (!p) {
      p = api
        .ccIcon(s.host, s.sessionId)
        .then((r) => {
          kept().set(key, { p: r.path, t: Date.now() });
          save();
          return r.path;
        })
        .catch(() => {
          failed.set(key, Date.now());
          return null;
        })
        .finally(() => asking.delete(key));
      asking.set(key, p);
    }
    void p.then(() => live && bump((n) => n + 1));
    return () => {
      live = false;
    };
    // s 는 key(호스트·폴더)가 같으면 어느 세션이든 같다
  }, [key, ok]);
  if (!ok) return null;
  const path = kept().get(key)?.p;
  return path ? docRawUrl(s.host, s.sessionId, path) : null;
}

/** 작은 대표 이미지. 없으면 아무것도 그리지 않는다. 그림을 못 받으면(파일이 사라짐 등) 숨기고 기억을 지운다 */
export function ProjectIcon({ s, className = "" }: { s: Who | null | undefined; className?: string }) {
  const src = useProjectIcon(s);
  const [bad, setBad] = useState<string | null>(null);
  if (!src || bad === src) return null;
  return (
    <img
      className={`pico${className ? ` ${className}` : ""}`}
      src={src}
      alt=""
      decoding="async"
      onError={() => {
        if (iconAskable(s)) {
          kept().delete(keyOf(s));
          failed.set(keyOf(s), Date.now());
          save();
        }
        setBad(src);
      }}
    />
  );
}

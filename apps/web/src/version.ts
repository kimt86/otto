// 앱 버전: 빌드 때 넣은 값(__APP_BUILD__)과 서버에 올라간 dist/version.json 을 비교한다.
// 다르면 새 버전이 올라간 것 → 화면 위에 "업데이트" 안내. PWA(서비스 워커)가 옛 껍데기를 들고 있을 때 쓴다.
// "완전히 새로 받기"는 캐시를 지우고 다시 받는다. 서비스 워커 등록은 그대로 둔다(지우면 웹 푸시 구독도 사라진다).

export interface Build {
  sha: string;
  dirty: boolean;
  builtAt: string;
}

export const LOCAL: Build = __APP_BUILD__;

/** 같은 빌드인가(커밋이 같아도 다시 빌드했으면 다르다) */
export const sameBuild = (a: Pick<Build, "sha" | "builtAt">, b: Pick<Build, "sha" | "builtAt">) => a.sha === b.sha && a.builtAt === b.builtAt;

/** "950c999 · 10월 19일 11:50" (고친 채 빌드했으면 커밋 뒤에 +) */
export function versionLabel(b: Build): string {
  const d = new Date(b.builtAt);
  const when = Number.isNaN(d.getTime())
    ? ""
    : `, ${d.toLocaleDateString("ko-KR", { month: "long", day: "numeric" })} ${d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  return `${b.sha}${b.dirty ? "+" : ""}${when}`;
}

/** 서버에 올라간 버전(못 읽으면 null) */
export async function serverBuild(): Promise<Build | null> {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const b = (await r.json()) as Partial<Build>;
    return typeof b.sha === "string" && typeof b.builtAt === "string" ? { sha: b.sha, dirty: !!b.dirty, builtAt: b.builtAt } : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── 업데이트 표시 ──
// 「업데이트」를 누르면 노리는 서버 버전을 이 기기에 적어 두고 다시 연다. 다시 연 화면이 그 버전이 아니면
// 한 번만 스스로 「완전히 새로 받기」를 한다. 맥 Dock 앱에서 「업데이트」를 10번 눌러도 그대로였고
// 「완전히 새로 받기」로 풀린 적이 있다(2026-10-23, 원인은 안 봄).

/** 표시를 믿는 시간. 이보다 오래된 표시는 지운다 */
export const MARK_TTL = 10 * 60_000;
const MARK_KEY = "otto.updateMark";

/** 노리는 버전과 적은 시각, 자동 「완전히 새로 받기」를 이미 했나 */
export interface UpdateMark {
  sha: string;
  builtAt: string;
  at: number;
  hard: boolean;
}

/** 표시가 아직 믿을 만한가(시계가 뒤로 간 것도 오래된 것으로) */
const fresh = (m: UpdateMark, now: number) => now - m.at >= 0 && now - m.at <= MARK_TTL;

/**
 * 다시 연 뒤 할 일(순수 판단).
 * none: 표시 없음 · clear: 표시를 지움(맞는 버전이거나 오래됨) · hard: 자동 「완전히 새로 받기」 · stuck: 이미 한 번 했는데도 그대로
 */
export type AfterReload = "none" | "clear" | "hard" | "stuck";
export function afterReload(mark: UpdateMark | null, local: Pick<Build, "sha" | "builtAt">, now: number): AfterReload {
  if (!mark) return "none";
  if (!fresh(mark, now)) return "clear";
  if (sameBuild(local, mark)) return "clear";
  return mark.hard ? "stuck" : "hard";
}

/** 「업데이트」를 누를 때 적을 표시. 같은 버전에 대해 이미 자동으로 한 번 했으면(아직 안 오래됨) 그대로 둔다 — 자동은 버전마다 1번 */
export function nextMark(prev: UpdateMark | null, target: Pick<Build, "sha" | "builtAt">, now: number): UpdateMark {
  if (prev && prev.hard && sameBuild(prev, target) && fresh(prev, now)) return prev;
  return { sha: target.sha, builtAt: target.builtAt, at: now, hard: false };
}

export function parseMark(raw: string | null): UpdateMark | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<UpdateMark> | null;
    return v && typeof v.sha === "string" && typeof v.builtAt === "string" && typeof v.at === "number" && typeof v.hard === "boolean"
      ? { sha: v.sha, builtAt: v.builtAt, at: v.at, hard: v.hard }
      : null;
  } catch {
    return null;
  }
}

export type MarkStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** 이 기기 저장소(막힌 브라우저면 null) */
function store(): MarkStore | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
function readMark(s: MarkStore | null): UpdateMark | null {
  try {
    return s ? parseMark(s.getItem(MARK_KEY)) : null;
  } catch {
    return null;
  }
}
function writeMark(s: MarkStore | null, m: UpdateMark): boolean {
  try {
    if (!s) return false;
    s.setItem(MARK_KEY, JSON.stringify(m));
    return true;
  } catch {
    return false;
  }
}
function clearMark(s: MarkStore | null): void {
  try {
    s?.removeItem(MARK_KEY);
  } catch {
    // 개인 정보 보호 모드 등
  }
}

let stuck = false;
/** 자동 「완전히 새로 받기」까지 했는데도 화면 버전이 그대로인가(이번 실행) */
export const updateStuck = () => stuck;

/**
 * 앱을 열 때 한 번(main.tsx): 표시를 보고 할 일을 한다. 실제로 한 일을 돌려준다.
 * 자동 「완전히 새로 받기」 전에 「했음」을 먼저 적는다. 못 적으면 되풀이될 수 있어 하지 않는다(none — 지금까지와 같은 동작).
 */
export function checkAfterReload(
  s: MarkStore | null = store(),
  local: Pick<Build, "sha" | "builtAt"> = LOCAL,
  now: number = Date.now(),
  hard: () => Promise<void> = hardRefresh,
): AfterReload {
  const mark = readMark(s);
  let r = afterReload(mark, local, now);
  if (r === "clear") clearMark(s);
  if (r === "hard" && mark) {
    if (writeMark(s, { ...mark, hard: true }) && readMark(s)?.hard) void hard().catch(() => {});
    else r = "none";
  }
  stuck = r === "stuck";
  return r;
}

/** 노리는 버전을 적는다(모르면 서버에 묻는다). 지금 화면과 같으면 적지 않는다 */
async function markTarget(target: Build | null | undefined): Promise<void> {
  const t = target ?? (await serverBuild());
  if (!t || sameBuild(LOCAL, t)) return;
  const s = store();
  writeMark(s, nextMark(readMark(s), t, Date.now()));
}

/**
 * 새 서비스 워커가 설치를 마치고 켜질 때까지 기다리는 최대 시간. 설치는 앱 파일(2026-11-12 빌드 49개·2.2MB)을 모두 새로 받는다.
 * 예전엔 4초만 기다려 느린 망에서는 설치 도중에 다시 열었고, 옛 워커가 자기 캐시의 옛 index.html 을 내줘 「업데이트」가 또 떴다
 * (사용자 11-12 「항상 2번 눌러야 적용」 — 헤드리스 Chrome 재현). 이제 다시 열 땐 FRESH_PARAM 으로 워커를 건너뛰므로 설치가 덜 끝나도 새 화면이 뜬다.
 */
export const INSTALL_WAIT = 8_000;

/**
 * 「업데이트」 뒤 다시 열 주소에 붙이는 표지. 서비스 워커가 이 표지가 있는 화면 열기는 캐시(옛 index.html)로 답하지 않고 서버로 넘긴다
 * (vite.config.ts navigateFallbackDenylist). 앱을 열 때 주소에서 지운다(dropFreshParam).
 */
export const FRESH_PARAM = "fresh";

/** 지금 주소에 표지를 붙인 주소(다른 검색어·# 경로는 그대로) */
export function freshUrl(loc: Pick<Location, "pathname" | "search" | "hash">, now: number = Date.now()): string {
  const q = new URLSearchParams(loc.search);
  q.set(FRESH_PARAM, String(now));
  return `${loc.pathname}?${q.toString()}${loc.hash}`;
}

/** 앱을 열 때(main.tsx): 주소의 표지를 지운다 — 남아 있으면 다음에 다시 열 때도 캐시를 건너뛴다 */
export function dropFreshParam(): void {
  try {
    const q = new URLSearchParams(location.search);
    if (!q.has(FRESH_PARAM)) return;
    q.delete(FRESH_PARAM);
    const rest = q.toString();
    history.replaceState(history.state, "", `${location.pathname}${rest ? `?${rest}` : ""}${location.hash}`);
  } catch {
    // 주소를 못 바꿔도 앱은 그대로 돈다
  }
}

/** 워커가 켜지거나(activated) 버려질(redundant) 때까지 */
const settled = (sw: ServiceWorker) =>
  new Promise<void>((r) => {
    const done = () => (sw.state === "activated" || sw.state === "redundant") && r();
    done();
    sw.addEventListener("statechange", done);
  });

/** 새 서비스 워커를 받아 켜지기를 기다린다. 단계마다 상한이 있다(확인 3초 · 받기 확인 3초 · 설치 INSTALL_WAIT) */
async function swUpdate(): Promise<void> {
  const reg = await Promise.race([navigator.serviceWorker?.getRegistration().catch(() => undefined), sleep(3000).then(() => undefined)]);
  if (!reg) return;
  const changed = new Promise<void>((r) => navigator.serviceWorker.addEventListener("controllerchange", () => r(), { once: true }));
  await Promise.race([reg.update().catch(() => {}), sleep(3000)]);
  const next = reg.installing ?? reg.waiting;
  if (!next) return; // 새 판 워커가 없다(또는 확인이 끝나지 않음) — 바로 다시 연다
  next.postMessage({ type: "SKIP_WAITING" });
  await Promise.race([changed, settled(next), sleep(INSTALL_WAIT)]);
}

/** 일이 끝나면 서비스 워커를 건너뛰는 주소로 다시 연다(일의 단계마다 상한이 있어 끝없이 기다리지 않는다) */
async function reloadAfter(work: Promise<unknown>): Promise<void> {
  await work.catch(() => {});
  location.replace(freshUrl(location));
}

/**
 * 새 서비스 워커를 받아 켜지기를 기다린 뒤 다시 연다. 서비스 워커 확인(getRegistration·update)은 3초씩만 기다린다:
 * 맥 Safari 의 Dock 앱에서 그 확인이 끝나지 않아 버튼이 눌린 채 아무 일도 안 일어났다(2026-10-19).
 * 새 워커가 설치 중이면 설치가 끝날 때까지 INSTALL_WAIT 까지 기다린다. 다시 열 땐 FRESH_PARAM 으로 워커 캐시를 건너뛴다.
 * target: 노리는 서버 버전(모르면 생략 — 서버에 묻는다). 다시 연 뒤 checkAfterReload 가 이 표시를 본다.
 */
export async function updateAndReload(target?: Build | null): Promise<void> {
  await reloadAfter(Promise.allSettled([markTarget(target), swUpdate()]));
}

/** 문제가 있을 때: 저장해 둔 앱 파일(캐시)을 다 지우고 서버에서 새로 받는다 */
export async function hardRefresh(): Promise<void> {
  const clear = (async () => {
    for (const k of await caches.keys()) await caches.delete(k);
  })();
  // 캐시를 못 쓰거나 멈춰도 3초 뒤엔 넘어간다
  await Promise.race([clear.catch(() => {}), sleep(3000)]);
  await reloadAfter(swUpdate());
}

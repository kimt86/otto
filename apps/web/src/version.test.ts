import { afterEach, describe, expect, it, vi } from "vitest";
import {
  afterReload,
  checkAfterReload,
  freshUrl,
  INSTALL_WAIT,
  LOCAL,
  MARK_TTL,
  nextMark,
  parseMark,
  sameBuild,
  updateAndReload,
  updateStuck,
  versionLabel,
  type MarkStore,
  type UpdateMark,
} from "./version.ts";

describe("앱 버전", () => {
  const a = { sha: "950c999", dirty: false, builtAt: "2026-10-19T02:50:00.000Z" };
  it("커밋과 빌드 시각이 다 같아야 같은 빌드", () => {
    expect(sameBuild(a, { ...a })).toBe(true);
    expect(sameBuild(a, { ...a, builtAt: "2026-10-19T03:00:00.000Z" })).toBe(false);
    expect(sameBuild(a, { ...a, sha: "1234567" })).toBe(false);
  });
  it("보이는 글자: 커밋(고친 채면 +)과 빌드 시각", () => {
    expect(versionLabel(a)).toMatch(/^950c999, .+/);
    expect(versionLabel({ ...a, dirty: true })).toMatch(/^950c999\+, /);
    expect(versionLabel({ ...a, builtAt: "x" })).toBe("950c999");
  });
});

describe("새로고침", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it("서비스 워커 확인이 끝나지 않아도(맥 Safari Dock 앱) 3초쯤에 다시 연다", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    vi.stubGlobal("location", { reload, replace: reload, pathname: "/", search: "", hash: "#/today" });
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: () => new Promise(() => {}), addEventListener: () => {} } });
    const p = updateAndReload();
    await vi.advanceTimersByTimeAsync(2900);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(reload).toHaveBeenCalledOnce();
  });
  /** 설치 중인 새 워커: activateAt 밀리초 뒤 activated(없으면 끝나지 않음) */
  const installingWorker = (activateAt?: number) => {
    const ls: (() => void)[] = [];
    const w = { state: "installing", postMessage: vi.fn(), addEventListener: (_: string, f: () => void) => ls.push(f) };
    if (activateAt !== undefined)
      setTimeout(() => {
        w.state = "activated";
        for (const f of ls) f();
      }, activateAt);
    return w;
  };
  it("새 워커가 설치 중이면 4초가 지나도 다시 열지 않고 켜질 때까지 기다린다(느린 망 — 11-12 「2번 눌러야」)", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    vi.stubGlobal("location", { reload, replace: reload, pathname: "/", search: "", hash: "#/today" });
    const w = installingWorker(6_000);
    const reg = { update: async () => {}, waiting: null, installing: w };
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => reg, addEventListener: () => {} } });
    const p = updateAndReload();
    await vi.advanceTimersByTimeAsync(5_900);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(reload).toHaveBeenCalledOnce();
    expect(w.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });
  it("설치가 끝나지 않아도 INSTALL_WAIT 뒤엔 다시 연다", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    vi.stubGlobal("location", { reload, replace: reload, pathname: "/", search: "", hash: "#/today" });
    const reg = { update: async () => {}, waiting: null, installing: installingWorker() };
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => reg, addEventListener: () => {} } });
    const p = updateAndReload();
    await vi.advanceTimersByTimeAsync(INSTALL_WAIT - 100);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(reload).toHaveBeenCalledOnce();
  });
  it("update() 가 멈춰도 다시 연다", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    vi.stubGlobal("location", { reload, replace: reload, pathname: "/", search: "", hash: "#/today" });
    const reg = { update: () => new Promise(() => {}), waiting: null, installing: null };
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => reg, addEventListener: () => {} } });
    const p = updateAndReload();
    await vi.advanceTimersByTimeAsync(4000);
    await p;
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe("다시 열 주소(서비스 워커 캐시 건너뛰기)", () => {
  it("표지 fresh 를 붙이고 다른 검색어·# 경로는 그대로", () => {
    expect(freshUrl({ pathname: "/", search: "", hash: "#/cc/s/1" }, 42)).toBe("/?fresh=42#/cc/s/1");
    expect(freshUrl({ pathname: "/", search: "?mock=full&fresh=1", hash: "" }, 42)).toBe("/?mock=full&fresh=42");
  });
  it("업데이트는 reload 가 아니라 표지 붙은 주소로 다시 연다", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    const replace = vi.fn();
    vi.stubGlobal("location", { reload, replace, pathname: "/", search: "", hash: "#/today" });
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => undefined, addEventListener: () => {} } });
    await updateAndReload(LOCAL);
    expect(reload).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledOnce();
    expect(replace.mock.calls[0]![0]).toMatch(/^\/\?fresh=\d+#\/today$/);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("업데이트 뒤 화면 버전 확인", () => {
  const local = { sha: "aaaaaaa", builtAt: "2026-10-23T01:00:00.000Z" };
  const target = { sha: "bbbbbbb", builtAt: "2026-10-23T02:00:00.000Z" };
  const now = 1_800_000_000_000;
  const mark = (o: Partial<UpdateMark> = {}): UpdateMark => ({ ...target, at: now - 5_000, hard: false, ...o });
  /** 메모리 저장소. fail 을 주면 그 동작에서 예외 */
  const memStore = (init: UpdateMark | null, fail: "get" | "set" | null = null) => {
    const m = new Map<string, string>();
    if (init) m.set("otto.updateMark", JSON.stringify(init));
    const s: MarkStore = {
      getItem: (k) => {
        if (fail === "get") throw new Error("막힘");
        return m.get(k) ?? null;
      },
      setItem: (k, v) => {
        if (fail === "set") throw new Error("막힘");
        m.set(k, v);
      },
      removeItem: (k) => void m.delete(k),
    };
    return { s, get: () => parseMark(m.get("otto.updateMark") ?? null) };
  };

  it("판단: 표시 없음 / 같음 / 다름(첫 번) / 다름(이미 한 번) / 오래된 표시", () => {
    expect(afterReload(null, local, now)).toBe("none");
    expect(afterReload(mark(), target, now)).toBe("clear");
    expect(afterReload(mark(), local, now)).toBe("hard");
    expect(afterReload(mark({ hard: true }), local, now)).toBe("stuck");
    expect(afterReload(mark({ at: now - MARK_TTL - 1 }), local, now)).toBe("clear");
    expect(afterReload(mark({ at: now - MARK_TTL - 1, hard: true }), local, now)).toBe("clear");
    expect(afterReload(mark({ at: now + 60_000 }), local, now)).toBe("clear"); // 시계가 뒤로 감
  });

  it("같음: 표시를 지우고 아무것도 안 한다", () => {
    const st = memStore(mark());
    const hard = vi.fn(async () => {});
    expect(checkAfterReload(st.s, target, now, hard)).toBe("clear");
    expect(st.get()).toBeNull();
    expect(hard).not.toHaveBeenCalled();
    expect(updateStuck()).toBe(false);
  });

  it("다름(첫 번): 「했음」을 먼저 적고 한 번 완전히 새로 받는다", () => {
    const st = memStore(mark());
    let markedBefore: boolean | undefined;
    const hard = vi.fn(async () => {
      markedBefore = st.get()?.hard;
    });
    expect(checkAfterReload(st.s, local, now, hard)).toBe("hard");
    expect(hard).toHaveBeenCalledOnce();
    expect(markedBefore).toBe(true);
    expect(st.get()).toMatchObject({ ...target, hard: true });
  });

  it("다름(이미 한 번): 다시 하지 않고 그대로(띠 안내)", () => {
    const st = memStore(mark({ hard: true }));
    const hard = vi.fn(async () => {});
    expect(checkAfterReload(st.s, local, now, hard)).toBe("stuck");
    expect(hard).not.toHaveBeenCalled();
    expect(updateStuck()).toBe(true);
    // 다시 열어도 같은 버전엔 또 하지 않는다
    expect(checkAfterReload(st.s, local, now + 1_000, hard)).toBe("stuck");
    expect(hard).not.toHaveBeenCalled();
  });

  it("오래된 표시: 지우고 아무것도 안 한다", () => {
    const st = memStore(mark({ at: now - MARK_TTL - 1 }));
    const hard = vi.fn(async () => {});
    expect(checkAfterReload(st.s, local, now, hard)).toBe("clear");
    expect(st.get()).toBeNull();
    expect(hard).not.toHaveBeenCalled();
  });

  it("저장소 예외: 지금처럼(아무것도 안 함)", () => {
    const hard = vi.fn(async () => {});
    expect(checkAfterReload(memStore(mark(), "get").s, local, now, hard)).toBe("none");
    // 「했음」을 못 적으면 되풀이될 수 있어 하지 않는다
    expect(checkAfterReload(memStore(mark(), "set").s, local, now, hard)).toBe("none");
    expect(checkAfterReload(null, local, now, hard)).toBe("none");
    expect(hard).not.toHaveBeenCalled();
    expect(updateStuck()).toBe(false);
  });

  it("표시 읽기: 모양이 틀리면 없음", () => {
    expect(parseMark(null)).toBeNull();
    expect(parseMark("{")).toBeNull();
    expect(parseMark(JSON.stringify({ sha: "x", builtAt: "y", at: "1", hard: false }))).toBeNull();
    expect(parseMark(JSON.stringify(mark()))).toEqual(mark());
  });

  it("다시 누를 때: 같은 버전에 이미 자동으로 했으면 그 표시를 그대로(자동은 버전마다 1번)", () => {
    const done = mark({ hard: true });
    expect(nextMark(done, target, now)).toBe(done);
    expect(nextMark(mark({ hard: true, at: now - MARK_TTL - 1 }), target, now)).toEqual({ ...target, at: now, hard: false });
    const other = { sha: "ccccccc", builtAt: "2026-10-23T03:00:00.000Z" };
    expect(nextMark(done, other, now)).toEqual({ ...other, at: now, hard: false });
    expect(nextMark(null, target, now)).toEqual({ ...target, at: now, hard: false });
  });
});

describe("업데이트 누름", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it("다시 열기 전에 노리는 버전을 적는다", async () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
    let markAtReload: UpdateMark | null = null;
    const reload = vi.fn(() => {
      markAtReload = parseMark(m.get("otto.updateMark") ?? null);
    });
    vi.stubGlobal("location", { reload, replace: reload, pathname: "/", search: "", hash: "#/today" });
    vi.stubGlobal("navigator", {});
    await updateAndReload({ sha: "bbbbbbb", dirty: false, builtAt: "2026-10-23T02:00:00.000Z" });
    expect(reload).toHaveBeenCalledOnce();
    expect(markAtReload).toMatchObject({ sha: "bbbbbbb", hard: false });
  });
  it("지금 화면과 같은 버전이면 적지 않는다", async () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
    vi.stubGlobal("location", { reload: vi.fn(), replace: vi.fn(), pathname: "/", search: "", hash: "" });
    vi.stubGlobal("navigator", {});
    await updateAndReload(LOCAL);
    expect(m.size).toBe(0);
  });
  it("저장소가 막혀도 다시 연다", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("막힘");
      },
      setItem: () => {
        throw new Error("막힘");
      },
      removeItem: () => {},
    });
    const reload = vi.fn();
    vi.stubGlobal("location", { reload, replace: reload, pathname: "/", search: "", hash: "#/today" });
    vi.stubGlobal("navigator", {});
    await updateAndReload({ sha: "bbbbbbb", dirty: false, builtAt: "2026-10-23T02:00:00.000Z" });
    expect(reload).toHaveBeenCalledOnce();
  });
});

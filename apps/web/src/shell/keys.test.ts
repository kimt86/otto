// 단축키(O-38): 열쇠 이름(물리 자리 — 한글 입력기) · G 차례 시간 · 글칸·터미널 거름 · Esc 차례 · 등록(N·[ ]).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createKeymap, decide, goKeyOf, isEditable, inTerminal, keyName, registerAction, SEQ_MS, sheetGroups, stepIndex, type ElLike, type KeyEnv, type KeyEventLike } from "./keys.ts";

const ev = (code: string, o: Partial<KeyEventLike> = {}): KeyEventLike & { prevented: boolean } => {
  const e = {
    code,
    key: o.key ?? code,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    isComposing: false,
    target: null as unknown,
    defaultPrevented: false,
    prevented: false,
    preventDefault() {
      e.prevented = true;
    },
    ...o,
  };
  return e;
};

/** 가짜 요소: 고르개에 낱말이 들어 있으면 맞는다고 본다 */
const el = (kind: "textarea" | "input" | "checkbox" | "xterm" | "div" | "editable" | "overlay"): ElLike => {
  const self: ElLike = {
    closest(sel: string) {
      if (kind === "textarea" && sel.includes("textarea")) return self;
      if ((kind === "input" || kind === "checkbox") && sel === "input") return self;
      if (kind === "xterm" && sel === ".xterm") return self;
      if (kind === "overlay" && sel.includes("aria-modal")) return self;
      return null;
    },
    isContentEditable: kind === "editable",
    getAttribute: (n: string) => (n === "type" ? (kind === "checkbox" ? "checkbox" : "text") : null),
  };
  return self;
};

function env(o: Partial<KeyEnv> = {}) {
  let t = 1_000_000;
  const log: string[] = [];
  let sheet = false;
  const e: KeyEnv & { log: string[]; tick(ms: number): void } = {
    log,
    tick: (ms) => void (t += ms),
    now: () => t,
    go: (to) => void log.push(`go:${"tab" in to ? to.tab : to.hash}`),
    back: () => (log.push("back"), true),
    sheetOpen: () => sheet,
    setSheet: (v) => {
      sheet = v;
      log.push(`sheet:${v}`);
    },
    setPending: (v) => void log.push(`pending:${v}`),
    overlayOpen: () => false,
    inOverlay: () => false,
    blur: () => void log.push("blur"),
    move: (by) => (log.push(`move:${by}`), true),
    open: () => (log.push("open"), true),
    focusLine: () => (log.push("line"), true),
    fallbackNew: () => (log.push("fallbackNew"), true),
    voice: () => (log.push("voice"), true),
    ...o,
  };
  return e;
}

afterEach(() => vi.useRealTimers());

describe("열쇠 이름 — 물리 자리", () => {
  it("한글 입력기가 켜져 e.key 가 「ㅎ」여도 code 로 g", () => {
    expect(keyName(ev("KeyG", { key: "ㅎ" }))).toBe("g");
    expect(keyName(ev("KeyO", { key: "ㅐ" }))).toBe("o");
    expect(keyName(ev("KeyJ", { key: "ㅓ" }))).toBe("j");
  });
  it("Shift+/ 는 ?, / 는 /, 괄호·Enter·Esc", () => {
    expect(keyName(ev("Slash", { shiftKey: true, key: "?" }))).toBe("?");
    expect(keyName(ev("Slash", { key: "/" }))).toBe("/");
    expect(keyName(ev("BracketLeft"))).toBe("[");
    expect(keyName(ev("BracketRight"))).toBe("]");
    expect(keyName(ev("Enter"))).toBe("enter");
    expect(keyName(ev("Escape"))).toBe("escape");
  });
  it("⌘·Ctrl·Alt 와 함께, Shift+글자는 받지 않는다", () => {
    expect(keyName(ev("KeyK", { metaKey: true }))).toBeNull();
    expect(keyName(ev("KeyG", { ctrlKey: true }))).toBeNull();
    expect(keyName(ev("KeyG", { altKey: true }))).toBeNull();
    expect(keyName(ev("KeyJ", { shiftKey: true }))).toBeNull();
    expect(keyName(ev("Digit1"))).toBeNull();
  });
});

describe("G 차례", () => {
  it("G 다음 1.2초 안 글자는 그 자리로", () => {
    const a = decide("g", null, 0);
    expect(a.cmd).toEqual({ type: "pending" });
    expect(decide("o", a.gAt, SEQ_MS).cmd).toEqual({ type: "go", to: { tab: "today" } });
    expect(decide("t", a.gAt, 10).cmd).toEqual({ type: "go", to: { hash: "#/tools" } });
    expect(decide("d", a.gAt, 10).cmd).toEqual({ type: "go", to: { hash: "#/workshop/drafts" } });
    expect(decide("i", a.gAt, 10).cmd).toEqual({ type: "go", to: { hash: "#/inbox" } });
  });
  it("시간이 지나면 다음 글자는 홀로 — o 는 아무것도 아니고 j 는 줄 옮기기", () => {
    expect(decide("o", 0, SEQ_MS + 1).cmd).toBeNull();
    expect(decide("j", 0, SEQ_MS + 1).cmd).toEqual({ type: "move", by: 1 });
  });
  it("G 뒤 표에 없는 글자는 기다림만 끝낸다", () => {
    expect(decide("j", 0, 100)).toEqual({ cmd: { type: "cancel" }, gAt: null });
  });
  it("목차 단 title 의 글: 오늘 G O, 도구 G T", () => {
    expect(goKeyOf("today")).toBe("G O");
    expect(goKeyOf("heard")).toBe("G L");
    expect(goKeyOf("#/tools")).toBe("G T");
    expect(goKeyOf("settings")).toBeNull();
  });
});

describe("받기(createKeymap)", () => {
  it("G → O 로 오늘, 한글 입력기 꼴 열쇠로도", () => {
    const e = env();
    const on = createKeymap(e);
    const g = ev("KeyG", { key: "ㅎ" });
    on(g);
    expect(g.prevented).toBe(true);
    e.tick(400);
    on(ev("KeyO", { key: "ㅐ" }));
    expect(e.log).toEqual(["pending:true", "pending:false", "go:today"]);
  });
  it("G 뒤 1.2초가 넘으면 가지 않는다", () => {
    vi.useFakeTimers();
    const e = env();
    const on = createKeymap(e);
    on(ev("KeyG"));
    e.tick(SEQ_MS + 50);
    on(ev("KeyO"));
    expect(e.log.filter((x) => x.startsWith("go:"))).toEqual([]);
  });
  it("G… 표시는 1.2초 뒤 저절로 꺼진다", () => {
    vi.useFakeTimers();
    const e = env();
    createKeymap(e)(ev("KeyG"));
    vi.advanceTimersByTime(SEQ_MS + 1);
    expect(e.log).toEqual(["pending:true", "pending:false"]);
  });
  it("글칸(textarea·글 input·contenteditable) 안에서는 받지 않는다 — 체크 상자는 글칸이 아니다", () => {
    expect(isEditable(el("textarea"))).toBe(true);
    expect(isEditable(el("input"))).toBe(true);
    expect(isEditable(el("editable"))).toBe(true);
    expect(isEditable(el("checkbox"))).toBe(false);
    expect(isEditable(el("div"))).toBe(false);
    const e = env();
    const on = createKeymap(e);
    for (const code of ["KeyG", "KeyJ", "Slash", "KeyN", "BracketLeft"]) {
      const x = ev(code, { target: el("textarea") });
      on(x);
      expect(x.prevented).toBe(false);
    }
    expect(e.log).toEqual([]);
  });
  it("터미널(.xterm) 안에서는 Esc 도 셸 것", () => {
    expect(inTerminal(el("xterm"))).toBe(true);
    const e = env();
    const on = createKeymap(e);
    on(ev("KeyJ", { target: el("xterm") }));
    on(ev("Escape", { target: el("xterm") }));
    expect(e.log).toEqual([]);
  });
  it("한글 조합 중(isComposing)은 받지 않는다", () => {
    const e = env();
    createKeymap(e)(ev("KeyJ", { isComposing: true, keyCode: 229 }));
    expect(e.log).toEqual([]);
  });
  it("글칸 밖 keyCode 229(조합 아님)는 받는다 — 가설: macOS 한글 입력기", () => {
    const e = env();
    createKeymap(e)(ev("KeyJ", { key: "ㅓ", keyCode: 229 }));
    expect(e.log).toEqual(["move:1"]);
  });
  it("다른 곳이 이미 처리한 열쇠(preventDefault — 세션 입력칸 중지·슬래시 목록 닫기)는 손대지 않는다", () => {
    const e = env();
    createKeymap(e)(ev("Escape", { target: el("textarea"), defaultPrevented: true }));
    expect(e.log).toEqual([]);
  });
  it("Esc 차례: G 기다림 → 표 닫기 → 덮개는 덮개가 → 글칸 벗어나기 → 뒤로", () => {
    const e = env();
    const on = createKeymap(e);
    on(ev("KeyG"));
    on(ev("Escape"));
    expect(e.log).toEqual(["pending:true", "pending:false"]);
    e.log.length = 0;
    on(ev("Slash", { shiftKey: true }));
    on(ev("Escape"));
    expect(e.log).toEqual(["sheet:true", "sheet:false"]);
    e.log.length = 0;
    on(ev("Escape", { target: el("textarea") }));
    expect(e.log).toEqual(["blur"]);
    e.log.length = 0;
    on(ev("Escape"));
    expect(e.log).toEqual(["back"]);

    const covered = env({ overlayOpen: () => true });
    createKeymap(covered)(ev("Escape", { target: el("textarea") }));
    createKeymap(covered)(ev("KeyJ"));
    expect(covered.log).toEqual([]);
    const inside = env({ inOverlay: () => true });
    createKeymap(inside)(ev("Escape", { target: el("overlay") }));
    expect(inside.log).toEqual([]);
  });
  it("뒤로 갈 데가 없으면 Esc 를 그대로 둔다", () => {
    const e = env({ back: () => false });
    const x = ev("Escape");
    createKeymap(e)(x);
    expect(x.prevented).toBe(false);
  });
  it("표가 떠 있으면 ? 만 받아 닫는다", () => {
    const e = env();
    const on = createKeymap(e);
    on(ev("Slash", { shiftKey: true }));
    on(ev("KeyJ"));
    on(ev("Slash", { shiftKey: true }));
    expect(e.log).toEqual(["sheet:true", "sheet:false"]);
  });
  it("/ 는 OTTO 줄, Enter 는 고른 줄 열기 — 못 하면 기본 동작 그대로", () => {
    const e = env({ open: () => false });
    const on = createKeymap(e);
    const s = ev("Slash");
    on(s);
    expect(s.prevented).toBe(true);
    const n = ev("Enter");
    on(n);
    expect(n.prevented).toBe(false);
    expect(e.log).toEqual(["line"]);
  });
  it("N 과 [ ] 는 나중에 등록한 것이 받고, 없으면 기본", () => {
    const e = env();
    const on = createKeymap(e);
    on(ev("KeyN"));
    expect(e.log).toEqual(["fallbackNew"]);
    const got: string[] = [];
    const off1 = registerAction("new", () => got.push("room"));
    const off2 = registerAction("new", () => got.push("errand"));
    const off3 = registerAction("nextSession", () => got.push("next"));
    on(ev("KeyN"));
    off2();
    on(ev("KeyN"));
    on(ev("BracketRight"));
    const p = ev("BracketLeft");
    on(p);
    expect(p.prevented).toBe(false);
    off1();
    off3();
    expect(got).toEqual(["errand", "room", "next"]);
  });
});

describe("줄 옮기기 · 표", () => {
  it("처음 J 는 첫 줄, 처음 K 는 끝 줄, 끝에서 돌지 않는다", () => {
    expect(stepIndex(-1, 5, 1)).toBe(0);
    expect(stepIndex(-1, 5, -1)).toBe(4);
    expect(stepIndex(4, 5, 1)).toBe(4);
    expect(stepIndex(0, 5, -1)).toBe(0);
    expect(stepIndex(2, 5, 1)).toBe(3);
    expect(stepIndex(-1, 0, 1)).toBeNull();
  });
  it("표에 가기 열·목록·어디서나가 모두", () => {
    const g = sheetGroups("⌘K");
    expect(g.map((x) => x.title)).toEqual(["가기", "목록", "어디서나"]);
    expect(g[0]!.rows.map((r) => r.keys.join(""))).toEqual(["GC", "GO", "GP", "GR", "GE", "GW", "GL", "GT", "GD", "GI"]);
    expect(g.flatMap((x) => x.rows.flatMap((r) => r.keys))).toEqual(expect.arrayContaining(["J", "K", "Enter", "Esc", "/", "N", "[", "]", "⌘K", "?"]));
    // V(말로 조작)는 그 브라우저에서 쓸 수 있을 때만 표에(O-43)
    expect(g.flatMap((x) => x.rows.flatMap((r) => r.keys))).not.toContain("V");
    expect(sheetGroups("⌘K", true)[2]!.rows.some((r) => r.keys.join("") === "V")).toBe(true);
  });
  it("V 는 말로 조작 켜기·끄기 — 못 쓰는 브라우저(false)면 열쇠를 막지 않는다, Shift+V 는 받지 않는다(O-43)", () => {
    const e = env();
    const on = createKeymap(e);
    const v = ev("KeyV", { key: "ㅍ" });
    on(v);
    expect(v.prevented).toBe(true);
    expect(e.log).toEqual(["voice"]);
    const off = env({ voice: () => false });
    const v2 = ev("KeyV");
    createKeymap(off)(v2);
    expect(v2.prevented).toBe(false);
    expect(keyName(ev("KeyV", { shiftKey: true }))).toBeNull();
  });
});

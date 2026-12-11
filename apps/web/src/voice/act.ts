// 음성 조작 하기(O-37 V2): 읽은 말(parse.ts)을 지금 화면에 한다. 손으로 누를 때와 같은 길 — 보이는 링크·단추를 누른다.
//   - 가기: 보이는 자리 링크(목차 단·자리 줄 — href 가 그 자리)를 누르고, 없으면 주소를 바꾼다.
//   - 뒤로: 지면의 「← 자리」 줄을 누르고, 없으면 브라우저 뒤로.
//   - 스크롤: 본문 단(.shell-main), 없으면 화면에서 가장 큰 스크롤 칸.
//   - 누르기: 보이는 누를 것 목록(덮개가 떠 있으면 덮개 안만)에서 이름으로 고른다. 여럿이면 그것들에 번호를 띄우고 「2번」을 기다린다(V3).
//   - 번호(V3): 「번호 보여 줘」는 보이는 누를 것 모두에, 번호는 다른 말·손 스크롤·자리 옮김에서 지운다.
//   - 규칙이 못 읽은 말(V3)은 core /api/voice/interpret 가 가벼운 모델에 묻는다 — 답(가기·누르기 번호·스크롤·뒤로)도 같은 길로 한다.
//   - 위험 단추(승인·보내기·지우기·결제 …)는 누르지 않는다 — 말 확인은 V4.
// 판단(고르기·위험 가리기·한 일 글)은 순수, DOM 을 읽고 누르는 것은 domEnv 하나.
import type { VoiceInterpreted } from "../api.ts";
import { OVERLAY_SELECTOR } from "../shell/keys.ts";
import { tabHash } from "../nav.ts";
import { compact, parseVoice, placeOf, type ScrollHow, type VoiceIntent } from "./parse.ts";

/** 누를 것 하나 */
export interface Target {
  label: string;
  /** a 의 href(자리 링크 찾기) */
  href?: string | null;
  /** 화면 세로 가운데(px) — 같은 줄 겹침 가리기 */
  y?: number;
}

/**
 * 같은 일을 하는 단추 겹침 빼기(순수): 같은 줄(세로 가운데 차 16px 안)에 있고 이름이 「누르면」·「—」만 다르면 앞 것만 둔다.
 * 할 일 줄의 동그라미(「… 끝냄」)와 줄 전체(「… — 누르면 끝냄」)에 번호가 둘씩 붙던 것(미리 보기에서 찾음).
 * 돌려주는 것은 남길 차례들.
 */
export function dedupeTargets(items: Target[]): number[] {
  const key = (t: Target) => compact(t.label).replace(/[—–]/g, "").replace(/누르면/g, "");
  const kept: number[] = [];
  items.forEach((t, i) => {
    const k = key(t);
    const dup = kept.some((j) => key(items[j]!) === k && k !== "" && Math.abs((items[j]!.y ?? -999) - (t.y ?? 999)) < 16);
    if (!dup) kept.push(i);
  });
  return kept;
}

/** 위험 단추 — 잘못 들으면 되돌리기 어려운 것 */
const DANGER = /(승인|허용|보내|전송|발송|지우|지워|삭제|버리|폐기|결제|구매|주문|송금|이체|로그아웃|초기화|해지|거절|중지|멈추|강제|approve|allow|send|delete|remove|pay|reject)/i;
/**
 * 위험 단추인가: 짧은 이름(빈칸 빼고 16자 이하 — 단추 글)은 전체를, 긴 이름(카드·줄 — 상태 글이 섞인다)은 끝 8자만 본다.
 * 「OTTO 새 화면 · 승인 기다림 · 세션 3」 같은 프로젝트 카드가 「승인」 때문에 위험으로 잡히지 않게(미리 보기 목록에서 찾음).
 */
export function isDanger(label: string): boolean {
  const c = label.replace(/\s+/g, "");
  return DANGER.test(c.length <= 16 ? c : c.slice(-8));
}

export type Pick = { kind: "one"; index: number } | { kind: "many"; count: number; indices: number[] } | { kind: "none" };
/** 번호는 이만큼까지(넘는 것은 번호 없이) */
export const NUMBER_MAX = 60;

/**
 * 이름으로 고르기(순수): 같은 이름(빈칸 빼고) → 그것들, 없으면 이름으로 시작하는 것, 없으면 이름을 품은 것.
 * 그 단계에서 하나면 one, 여럿이면 many. 같은 이름표가 여러 번 나와도(목차 단 + 자리 줄처럼) 같은 href 면 하나로 본다.
 */
export function pickByName(items: Target[], name: string): Pick {
  const n = compact(name);
  if (!n) return { kind: "none" };
  const keys = items.map((t) => compact(t.label));
  const stages = [(k: string) => k === n, (k: string) => k.startsWith(n), (k: string) => k.includes(n)];
  for (const ok of stages) {
    const hit = keys.flatMap((k, i) => (k && ok(k) ? [i] : []));
    if (!hit.length) continue;
    const distinct = new Map<string, number>();
    for (const i of hit) {
      const key = items[i]!.href ? `href:${items[i]!.href}` : `i:${i}`;
      if (!distinct.has(key)) distinct.set(key, i);
    }
    if (distinct.size === 1) return { kind: "one", index: hit[0]! };
    return { kind: "many", count: distinct.size, indices: [...distinct.values()] };
  }
  return { kind: "none" };
}

/** 쪽지에 보일 짧은 이름 */
const short = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 16 ? `${t.slice(0, 15)}…` : t;
};

export interface VoiceEnv {
  /** 보이는 누를 것(덮개가 있으면 그 안만) */
  targets(): Target[];
  click(index: number): void;
  go(hash: string, label: string): void;
  back(): boolean;
  scroll(how: ScrollHow, small: boolean): boolean;
  stop(): void;
  /** 지금 목록의 그 차례들에 1부터 번호를 띄운다 */
  number(indices: number[]): void;
  /** 띄운 번호 n 의 이름(없으면 null) */
  numbered(n: number): string | null;
  /** 띄운 번호 n 을 누른다 */
  clickNumbered(n: number): void;
  hasNumbers(): boolean;
  clearNumbers(): void;
  /** 모델에 묻기(core) — 실패면 null */
  interpret(text: string, items: Target[]): Promise<VoiceInterpreted | null>;
}

const SCROLL_DID: Record<ScrollHow, string> = { up: "위로 올림", down: "아래로 내림", top: "맨 위로", bottom: "맨 아래로" };

/** 읽은 할 일을 한다. 돌려주는 글 = 쪽지의 「→ 한 일」 */
export function runIntent(intent: VoiceIntent, env: VoiceEnv): string {
  switch (intent.kind) {
    case "stop":
      env.stop();
      return "말로 조작 끔";
    case "back":
      return env.back() ? "뒤로 감" : "더 뒤로 갈 곳이 없어요";
    case "scroll":
      return env.scroll(intent.how, intent.small) ? (intent.small ? `조금 ${SCROLL_DID[intent.how]}` : SCROLL_DID[intent.how]) : "움직일 곳이 없어요";
    case "go": {
      const hash = "tab" in intent.to ? tabHash(intent.to.tab) : intent.to.hash;
      env.go(hash, intent.label);
      return `${intent.label}${jong(intent.label) && jong(intent.label) !== 8 ? "으로" : "로"} 감`;
    }
    case "click": {
      const items = env.targets();
      const p = pickByName(items, intent.name);
      const name = short(intent.say);
      if (p.kind === "none") return `「${name}」${josa(name, "을", "를")} 못 찾았어요`;
      if (p.kind === "many") {
        env.number(p.indices.slice(0, NUMBER_MAX));
        return `「${name}」${josa(name, "이", "가")} ${p.count}개예요 — 번호를 말해 주세요`;
      }
      return tap(items, p.index, env);
    }
    case "numbers": {
      const items = env.targets();
      if (!items.length) return "누를 것이 없어요";
      const idx = items.map((_, i) => i).slice(0, NUMBER_MAX);
      env.number(idx);
      return `번호 ${idx.length}개 — 「2번」처럼 말해 주세요`;
    }
    case "hideNumbers":
      env.clearNumbers();
      return "번호 지움";
    case "pick": {
      if (!env.hasNumbers()) return "번호가 없어요 — 「번호 보여 줘」라고 말해 주세요";
      const label = env.numbered(intent.n);
      if (label === null) return `${intent.n}번은 없어요`;
      if (isDanger(label)) return dangerText(label);
      env.clickNumbered(intent.n);
      env.clearNumbers();
      return `${intent.n}번 「${short(label)}」 누름`;
    }
  }
}

const dangerText = (label: string) => `「${short(label)}」${josa(short(label), "은", "는")} 확인이 필요해요 — 손으로 눌러 주세요`;

/** 목록의 그 차례를 누른다(위험이면 안 누름) */
function tap(items: Target[], index: number, env: VoiceEnv): string {
  const label = items[index]?.label;
  if (label === undefined) return "못 알아들었어요";
  if (isDanger(label)) return dangerText(label);
  env.click(index);
  return `「${short(label)}」 누름`;
}

/** 끝 글자 받침 번호(0 = 없음, 8 = ㄹ). 한글이 아니면 0 */
function jong(word: string): number {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c < 0 || c > 11171 ? 0 : c % 28;
}
/** 받침 있으면 a, 없으면 b(한글이 아니면 b) */
export const josa = (word: string, a: string, b: string): string => (jong(word) ? a : b);

/**
 * 말 한 마디 → 한 일. 번호 고르기·번호 띄우기가 아닌 말이면 띄운 번호를 먼저 지운다.
 * 규칙이 못 읽거나, 누르기 꼴인데 그 이름이 화면에 없으면 모델에 묻는다(그때만 Promise — 「러닝 크루 거 열어」처럼 줄여 말한 이름).
 * 모델도 모르면 「못 알아들었어요」(누르기였으면 「못 찾았어요」).
 */
export function handleUtterance(text: string, env: VoiceEnv): string | Promise<string> {
  const intent = parseVoice(text);
  if (!intent || (intent.kind !== "pick" && intent.kind !== "numbers")) env.clearNumbers();
  if (!intent) return askModel(text, env);
  if (intent.kind === "click" && pickByName(env.targets(), intent.name).kind === "none") {
    const name = short(intent.say);
    return askModel(text, env, `「${name}」${josa(name, "을", "를")} 못 찾았어요`);
  }
  return runIntent(intent, env);
}

async function askModel(text: string, env: VoiceEnv, miss = "못 알아들었어요"): Promise<string> {
  const items = env.targets();
  const r = await env.interpret(text, items).catch(() => null);
  if (!r) return miss;
  switch (r.do) {
    case "go": {
      const p = placeOf(r.place);
      return p ? runIntent({ kind: "go", ...p }, env) : miss;
    }
    case "click":
      return tap(items, r.i, env);
    case "choose": {
      const is = r.is.filter((i) => items[i]);
      if (is.length === 0) return miss;
      if (is.length === 1) return tap(items, is[0]!, env);
      env.number(is);
      return `${is.length}개 가운데 어느 것인지 번호를 말해 주세요`;
    }
    case "scroll":
      return runIntent({ kind: "scroll", how: r.how, small: false }, env);
    case "back":
      return runIntent({ kind: "back" }, env);
    case "none":
      return r.why && miss === "못 알아들었어요" ? `못 알아들었어요(${r.why})` : miss;
  }
}

// ── DOM ─────────────────────────────

const CLICKABLE = 'a[href], button, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="radio"], [role="checkbox"], [role="switch"], [role="option"], summary, input[type="checkbox"], input[type="radio"]';

function visible(el: Element): boolean {
  if (el.closest('[aria-hidden="true"], [inert], .voice-slip-host')) return false;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
}

function labelOf(el: Element): string {
  const a = el.getAttribute("aria-label")?.trim();
  if (a) return a;
  const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (t) return t;
  return el.getAttribute("title")?.trim() ?? "";
}

/** 맨 위에 떠 있는 덮개(있으면 그 안만 누른다) */
function scope(): ParentNode {
  const overs = [...document.querySelectorAll(OVERLAY_SELECTOR)].filter((el) => visible(el) || el.getBoundingClientRect().height > 0);
  return overs.at(-1) ?? document;
}

function scroller(): HTMLElement | null {
  const main = document.querySelector<HTMLElement>(".shell-main");
  if (main && main.scrollHeight > main.clientHeight + 4) return main;
  let best: HTMLElement | null = null;
  let area = 0;
  for (const el of document.querySelectorAll<HTMLElement>("*")) {
    if (el.scrollHeight <= el.clientHeight + 4) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== "auto" && oy !== "scroll") continue;
    const r = el.getBoundingClientRect();
    const a = r.width * r.height;
    if (a > area && visible(el)) {
      area = a;
      best = el;
    }
  }
  return best ?? (document.scrollingElement as HTMLElement | null);
}

/** 번호 딱지 — .shell 안(없으면 body)에 고정 자리로. 손 스크롤·자리 옮김·창 크기 바뀜에서 지운다 */
class Numbers {
  private els: HTMLElement[] = [];
  private box: HTMLElement | null = null;
  show(els: HTMLElement[]) {
    this.clear();
    this.els = els;
    const box = document.createElement("div");
    box.className = "voice-nums";
    box.setAttribute("aria-hidden", "true");
    els.forEach((el, k) => {
      const r = el.getBoundingClientRect();
      const tag = document.createElement("span");
      tag.className = "voice-num";
      tag.textContent = String(k + 1);
      tag.style.left = `${Math.max(2, Math.min(innerWidth - 30, r.left - 6))}px`;
      tag.style.top = `${Math.max(2, Math.min(innerHeight - 26, r.top - 8))}px`;
      box.appendChild(tag);
    });
    (document.querySelector(".shell") ?? document.body).appendChild(box);
    this.box = box;
    addEventListener("scroll", this.onMove, { capture: true, passive: true });
    addEventListener("hashchange", this.onMove);
    addEventListener("resize", this.onMove);
  }
  private onMove = () => this.clear();
  get(n: number): HTMLElement | null {
    const el = this.els[n - 1];
    return el && el.isConnected ? el : null;
  }
  get on(): boolean {
    return this.els.length > 0;
  }
  clear() {
    removeEventListener("scroll", this.onMove, { capture: true });
    removeEventListener("hashchange", this.onMove);
    removeEventListener("resize", this.onMove);
    this.box?.remove();
    this.box = null;
    this.els = [];
  }
}

export function domEnv(stop: () => void, ask: (text: string, where: string, targets: { i: number; label: string }[]) => Promise<VoiceInterpreted>): VoiceEnv {
  let els: HTMLElement[] = [];
  const nums = new Numbers();
  const press = (el: HTMLElement) => {
    el.focus({ preventScroll: true });
    el.click();
  };
  return {
    targets() {
      const all = [...scope().querySelectorAll<HTMLElement>(CLICKABLE)].filter(visible);
      const items = all.map((el) => {
        const r = el.getBoundingClientRect();
        return { label: labelOf(el), href: el.getAttribute("href"), y: Math.round(r.top + r.height / 2) };
      });
      const keep = dedupeTargets(items);
      els = keep.map((i) => all[i]!);
      return keep.map((i) => items[i]!);
    },
    click(i) {
      const el = els[i];
      if (el) press(el);
    },
    number(indices) {
      nums.show(indices.flatMap((i) => (els[i] ? [els[i]!] : [])));
    },
    numbered(n) {
      const el = nums.get(n);
      return el ? labelOf(el) : null;
    },
    clickNumbered(n) {
      const el = nums.get(n);
      if (el) press(el);
    },
    hasNumbers: () => nums.on,
    clearNumbers: () => nums.clear(),
    async interpret(text, items) {
      return ask(text, location.hash, items.map((t, i) => ({ i, label: t.label })).filter((t) => t.label));
    },
    go(hash, label) {
      const want = compact(label);
      const link = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].find((a) => visible(a) && a.getAttribute("href")?.startsWith(hash) && compact(labelOf(a)).startsWith(want));
      if (link) link.click();
      else location.hash = hash;
    },
    back() {
      const link = document.querySelector<HTMLElement>(".shell-back__link");
      if (link && visible(link)) {
        link.click();
        return true;
      }
      if (history.length > 1) {
        history.back();
        return true;
      }
      return false;
    },
    scroll(how, small) {
      const el = scroller();
      if (!el) return false;
      const page = el.clientHeight * (small ? 0.35 : 0.8);
      const before = el.scrollTop;
      const top = how === "top" ? 0 : how === "bottom" ? el.scrollHeight : before + (how === "down" ? page : -page);
      el.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return how === "up" || how === "top" ? before > 0 : before + el.clientHeight < el.scrollHeight - 1;
    },
    stop: () => {
      nums.clear();
      stop();
    },
  };
}

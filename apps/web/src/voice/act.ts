// 음성 조작 하기(O-37 V2): 읽은 말(parse.ts)을 지금 화면에 한다. 손으로 누를 때와 같은 길 — 보이는 링크·단추를 누른다.
//   - 가기: 보이는 자리 링크(목차 단·자리 줄 — href 가 그 자리)를 누르고, 없으면 주소를 바꾼다.
//   - 뒤로: 지면의 「← 자리」 줄을 누르고, 없으면 브라우저 뒤로.
//   - 스크롤: 본문 단(.shell-main), 없으면 화면에서 가장 큰 스크롤 칸.
//   - 누르기: 보이는 누를 것 목록(덮개가 떠 있으면 덮개 안만)에서 이름으로 고른다. 여럿이면 그것들에 번호를 띄우고 「2번」을 기다린다(V3).
//   - 번호(V3): 「번호 보여 줘」는 보이는 누를 것 모두에, 번호는 다른 말·손 스크롤·자리 옮김에서 지운다.
//   - 규칙이 못 읽은 말(V3)은 core /api/voice/interpret 가 가벼운 모델에 묻는다 — 답(가기·누르기 번호·스크롤·뒤로)도 같은 길로 한다.
//   - 위험 단추(승인·보내기·지우기·결제·제출 …)는 바로 누르지 않고 「누를까요?」로 묻는다 — CONFIRM_MS 안에 「응」이면 누르고, 다른 말이면 안 누른다(V4).
//   - 치기(V4): 「…라고 쳐 줘」는 세션 화면이면 세션 입력칸, 아니면 OTTO 줄에 글을 넣는다(보내지 않음). 「보내」면 그 줄을 보낸다.
//   - 「오토야 …」로 부른 말이 화면 조작이 아니면 OTTO 줄로 그대로 보낸다(V4 — 말 명령·대화가 맡는다). 부르지 않은 말은 모델에 묻기까지만.
// 판단(고르기·위험 가리기·한 일 글)은 순수, DOM 을 읽고 누르는 것은 domEnv 하나.
import type { VoiceInterpreted } from "../api.ts";
import { OVERLAY_SELECTOR } from "../shell/keys.ts";
import { SESSION_HASH_PREFIX, tabHash } from "../nav.ts";
import { calledOtto, compact, parseVoice, placeOf, type ScrollHow, type VoiceIntent } from "./parse.ts";
import { language, t } from "../i18n.ts";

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
  const key = (x: Target) => compact(x.label).replace(/[—–]/g, "").replace(/누르면/g, ""); // i18n-ignore — 단추 이름 견주기
  const kept: number[] = [];
  items.forEach((t, i) => {
    const k = key(t);
    const dup = kept.some((j) => key(items[j]!) === k && k !== "" && Math.abs((items[j]!.y ?? -999) - (t.y ?? 999)) < 16);
    if (!dup) kept.push(i);
  });
  return kept;
}

/** 위험 단추 — 잘못 들으면 되돌리기 어려운 것 */
// 영어판(O-51 ②-2b): 영어 화면의 단추 글도 막는다(sign out·reset·discard …).
const DANGER = /(승인|허락|허용|보내|전송|발송|지우|지워|삭제|버리|폐기|결제|구매|주문|송금|이체|로그아웃|초기화|해지|해제|거절|중지|중단|멈추|종료|끝내|덮어쓰|되돌리|잊기|휴지통|대체|강제|제출|approve|allow|send|delete|remove|pay|reject|submit|purchase|order|transfer|signout|logout|reset|revoke|disconnect|deny|decline|cancel|stop|discard|erase|forget|trash|overwrite|revert|restore|replace|force)/i; // i18n-ignore — 단추 글 낱말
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
/** 번호를 띄워 두는 시간(그 뒤 저절로 지움 — 다른 세션 판 12초보다 길게: 57개를 훑을 시간) */
export const NUMBER_MS = 20_000;
/** 위험 단추 「누를까요?」를 기다리는 시간 */
export const CONFIRM_MS = 10_000;

/** 확인을 기다리는 위험 단추 하나 */
export interface Pending {
  label: string;
  run: () => void;
}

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
  /** 그 차례가 데스크 밑·화면 밖이면 보이게 굴린다(굴렸으면 true — 목록을 다시 읽을 것) */
  bring(i: number): boolean;
  /** 띄운 번호 n 의 이름(없으면 null) */
  numbered(n: number): string | null;
  /** 띄운 번호 n 을 누른다 */
  clickNumbered(n: number): void;
  hasNumbers(): boolean;
  clearNumbers(): void;
  /** 모델에 묻기(core) — 실패면 null */
  interpret(text: string, items: Target[]): Promise<VoiceInterpreted | null>;
  /** 확인을 기다리는 위험 단추(CONFIRM_MS 지나면 저절로 null) */
  pending(): Pending | null;
  setPending(p: Pending | null): void;
  /** 입력칸에 글을 잇는다 — session 이면 세션 입력칸만. 넣은 곳(없으면 null) */
  typeText(text: string, session: boolean): "session" | "line" | null;
  /** 글이 든 입력칸을 보낸다. 보낸 곳(없으면 null) */
  sendTyped(): "session" | "line" | null;
  /** 입력칸 비우기. 비운 곳(없으면 null) */
  clearTyped(): "session" | "line" | null;
  /** OTTO 줄로 보내기(말 명령·대화) */
  handoff(text: string): void;
  /** 지금 주소(#/…) */
  here(): string;
}

const SCROLL_DID: Record<ScrollHow, () => string> = { up: () => t("voice.scrollUp"), down: () => t("voice.scrollDown"), top: () => t("voice.scrollTop"), bottom: () => t("voice.scrollBottom") };

// 이름 조각: 한국어는 「이름」+조사(받침 따라), 영어는 “name”. 글 묶음의 {obj}·{subj}·{place} 자리에 넣는다.
const quoted = (name: string) => (language() === "ko" ? `「${name}」` : `“${name}”`);
const obj = (name: string) => (language() === "ko" ? `「${name}」${josa(name, "을", "를")}` : quoted(name)); // i18n-ignore — 조사
const subj = (name: string) => (language() === "ko" ? `「${name}」${josa(name, "이", "가")}` : quoted(name)); // i18n-ignore — 조사
const toward = (label: string) => (language() === "ko" ? `${label}${jong(label) && jong(label) !== 8 ? "으로" : "로"}` : label); // i18n-ignore — 조사

/** 읽은 할 일을 한다. 돌려주는 글 = 쪽지의 「→ 한 일」 */
export function runIntent(intent: VoiceIntent, env: VoiceEnv): string {
  switch (intent.kind) {
    case "stop":
      env.stop();
      return t("voice.stopped");
    case "back":
      return env.back() ? t("voice.wentBack") : t("voice.noBack");
    case "scroll":
      return env.scroll(intent.how, intent.small) ? (intent.small ? t("voice.scrollSmall", { did: SCROLL_DID[intent.how]() }) : SCROLL_DID[intent.how]()) : t("voice.noScroll");
    case "session":
      return goSession(env);
    case "go": {
      const hash = "tab" in intent.to ? tabHash(intent.to.tab) : intent.to.hash;
      env.go(hash, intent.label);
      return t("voice.went", { place: toward(intent.label) });
    }
    case "click": {
      const items = env.targets();
      const p = pickByName(items, intent.name);
      const name = short(intent.say);
      if (p.kind === "none") return t("voice.notFound", { obj: obj(name) });
      if (p.kind === "many") {
        env.number(p.indices.slice(0, NUMBER_MAX));
        return t("voice.manyMatches", { subj: subj(name), n: p.count });
      }
      return tap(items, p.index, env);
    }
    case "numbers": {
      const items = env.targets();
      if (!items.length) return t("voice.nothingToPress");
      const idx = items.map((_, i) => i).slice(0, NUMBER_MAX);
      env.number(idx);
      return t("voice.numbersShown", { n: idx.length });
    }
    case "hideNumbers":
      env.clearNumbers();
      return t("voice.numbersCleared");
    case "pick": {
      if (!env.hasNumbers()) return t("voice.noNumbers");
      const label = env.numbered(intent.n);
      if (label === null) return t("voice.noSuchNumber", { n: intent.n });
      const n = intent.n;
      const run = () => {
        env.clickNumbered(n);
        env.clearNumbers();
      };
      if (isDanger(label)) return hold(label, run, env);
      run();
      return t("voice.pressedNumbered", { n, label: short(label) });
    }
    case "yes":
      return t("voice.nothingToConfirm");
    case "no":
      if (!env.hasNumbers()) return t("voice.nothingToDismiss");
      env.clearNumbers();
      return t("voice.numbersCleared");
    case "type": {
      const where = env.typeText(intent.text, intent.session);
      if (!where) return intent.session ? t("voice.typeOnSession") : t("voice.nowhereToType");
      return where === "session" ? t("voice.typedSession") : t("voice.typedLine");
    }
    case "send": {
      const where = env.sendTyped();
      return where ? (where === "session" ? t("voice.sentSession") : t("voice.sentOtto")) : t("voice.nothingToSend");
    }
    case "clearText": {
      const where = env.clearTyped();
      return where ? (where === "session" ? t("voice.clearedSession") : t("voice.clearedLine")) : t("voice.nothingToClear");
    }
  }
}

/** 위험 단추: 누르지 않고 묻는다(「응」이면 handleUtterance 가 누른다) */
function hold(label: string, run: () => void, env: VoiceEnv): string {
  env.setPending({ label, run });
  const n = short(label);
  return t("voice.confirmPress", { obj: obj(n) });
}

/** 목록의 그 차례를 누른다(위험이면 안 누름) */
function tap(items: Target[], index: number, env: VoiceEnv): string {
  const label = items[index]?.label;
  if (label === undefined) return t("voice.notUnderstood");
  if (isDanger(label)) return hold(label, () => env.click(index), env);
  env.click(index);
  return t("voice.pressed", { label: short(label) });
}

/**
 * 「세션으로 이동해」: 화면에 보이는 세션 링크(지금 연 세션은 빼고)가 하나면 열고, 여럿이면 번호를 띄운다.
 * 없으면 세션 화면이면 그대로, 아니면 세션 첫 자리(#/workshop/sessions)로 간다.
 */
function goSession(env: VoiceEnv): string {
  // 세션 하나 = #/workshop/session/<호스트>/<세션> — 그 아래 파일 탭 링크는 같은 세션
  const key = (h: string) => (h.startsWith(SESSION_HASH_PREFIX) ? h.split(/[/?]/).slice(0, 5).join("/") : null);
  const mine = key(env.here());
  const read = () => {
    const items = env.targets();
    const seen = new Set<string>();
    const is: number[] = [];
    items.forEach((x, i) => {
      const k = key(x.href ?? "");
      if (!k || k === mine || seen.has(k)) return;
      seen.add(k);
      is.push(i);
    });
    return { items, is };
  };
  let { items, is } = read();
  // 여럿이면 첫 세션을 보이게 굴린 뒤 다시 읽는다(굴려서 새로 보인 세션까지 번호)
  if (is.length > 1 && env.bring(is[0]!)) ({ items, is } = read());
  if (is.length === 1) {
    env.click(is[0]!);
    return t("voice.openedSession", { label: short(items[is[0]!]!.label) });
  }
  if (is.length > 1) {
    env.number(is);
    return t("voice.sessionsMany", { n: is.length });
  }
  if (mine) return t("voice.alreadySession");
  env.go("#/workshop/sessions", t("voice.sessionsLabel"));
  return t("voice.wentSessions");
}

/** 숫자 끝의 읽는 소리 받침(영·일·이·삼·사·오·육·칠·팔·구) */
const DIGIT_JONG = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0];
/** 끝 글자 받침 번호(0 = 없음, 8 = ㄹ). 숫자는 읽는 소리로, 그 밖에 한글이 아니면 0 */
function jong(word: string): number {
  const last = word.at(-1) ?? "";
  if (/\d/.test(last)) return DIGIT_JONG[Number(last)]!;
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
  // 위험 단추 물음에 답: 「응」이면 누르고, 「아니」·「그만」이면 안 누른다. 다른 말이면 안 누르고 그 말을 한다
  const held = env.pending();
  if (held) {
    env.setPending(null);
    if (intent?.kind === "yes") {
      held.run();
      return t("voice.pressed", { label: short(held.label) });
    }
    if (intent?.kind === "no" || intent?.kind === "stop") return t("voice.notPressed", { label: short(held.label) });
  }
  // 번호가 떠 있을 때 「그만」은 번호만 거둔다(한 번 더 말하면 끈다)
  if (intent?.kind === "stop" && env.hasNumbers()) {
    env.clearNumbers();
    return t("voice.numbersCleared");
  }
  if (!intent || (intent.kind !== "pick" && intent.kind !== "numbers" && intent.kind !== "no")) env.clearNumbers();
  if (!intent) {
    const asked = calledOtto(text);
    if (asked) {
      env.handoff(asked);
      return t("voice.sentOtto");
    }
    return askModel(text, env);
  }
  if (intent.kind === "click" && pickByName(env.targets(), intent.name).kind === "none") {
    const name = short(intent.say);
    return askModel(text, env, t("voice.notFound", { obj: obj(name) }));
  }
  return runIntent(intent, env);
}

async function askModel(text: string, env: VoiceEnv, miss = t("voice.notUnderstood")): Promise<string> {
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
      return t("voice.chooseNumber", { n: is.length });
    }
    case "scroll":
      return runIntent({ kind: "scroll", how: r.how, small: false }, env);
    case "back":
      return runIntent({ kind: "back" }, env);
    case "none":
      return r.why && miss === t("voice.notUnderstood") ? t("voice.notUnderstoodWhy", { why: r.why }) : miss;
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
    // 방금 굴린 스크롤(bring)의 scroll 사건이 다음 프레임에 와서 번호를 바로 지우지 않게, 스크롤 듣기는 두 프레임 뒤부터
    const arm = () => {
      if (this.box === box) addEventListener("scroll", this.onMove, { capture: true, passive: true });
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(arm));
    else arm();
    addEventListener("hashchange", this.onMove);
    addEventListener("resize", this.onMove);
    this.timer = setTimeout(this.onMove, NUMBER_MS);
  }
  private timer: ReturnType<typeof setTimeout> | null = null;
  private onMove = () => this.clear();
  get(n: number): HTMLElement | null {
    const el = this.els[n - 1];
    return el && el.isConnected ? el : null;
  }
  get on(): boolean {
    return this.els.length > 0;
  }
  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    removeEventListener("scroll", this.onMove, { capture: true });
    removeEventListener("hashchange", this.onMove);
    removeEventListener("resize", this.onMove);
    this.box?.remove();
    this.box = null;
    this.els = [];
  }
}

/** 말로 쓸 입력칸: 세션 화면이면 세션 입력칸, 아니면 OTTO 줄(보이는 것만) */
function fieldOf(session: boolean): { el: HTMLTextAreaElement; where: "session" | "line" } | null {
  const cc = document.querySelector<HTMLTextAreaElement>(".ccs-composer textarea");
  if (cc && visible(cc)) return { el: cc, where: "session" };
  if (session) return null;
  const line = [...document.querySelectorAll<HTMLTextAreaElement>("textarea.shell-line__input")].find(visible);
  return line ? { el: line, where: "line" } : null;
}

/** React 가 받는 길로 값을 바꾼다(제어 입력칸 — value 만 바꾸면 상태가 안 바뀐다) */
function setField(el: HTMLTextAreaElement, v: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function domEnv(stop: () => void, ask: (text: string, where: string, targets: { i: number; label: string }[]) => Promise<VoiceInterpreted>, handoff: (text: string) => void): VoiceEnv {
  let els: HTMLElement[] = [];
  const nums = new Numbers();
  let held: { p: Pending; until: number } | null = null;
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
    bring(i) {
      const el = els[i];
      if (!el) return false;
      // 데스크(OTTO 줄)·말로 조작 쪽지 밑에 깔렸거나 화면 밖이면 가운데로(번호가 데스크 위에 떠서 OTTO 줄을 가리키는 것처럼 보였다)
      const floor = Math.min(innerHeight, ...[".shell-desk__card", ".voice-slip"].flatMap((q) => [...document.querySelectorAll<HTMLElement>(q)].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect().top)));
      const r = el.getBoundingClientRect();
      if (r.bottom <= floor && r.top >= 0) return false;
      el.scrollIntoView({ block: "center", behavior: "instant" });
      return true;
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
    pending: () => (held && Date.now() < held.until ? held.p : null),
    setPending(p) {
      held = p ? { p, until: Date.now() + CONFIRM_MS } : null;
    },
    typeText(text, session) {
      const f = fieldOf(session);
      if (!f) return null;
      const cur = f.el.value;
      setField(f.el, cur && !/\s$/.test(cur) ? `${cur} ${text}` : `${cur}${text}`);
      return f.where;
    },
    sendTyped() {
      const f = fieldOf(false);
      if (!f || !f.el.value.trim()) return null;
      const form = f.el.closest("form");
      if (!form) return null;
      form.requestSubmit();
      return f.where;
    },
    clearTyped() {
      const f = fieldOf(false);
      if (!f || !f.el.value) return null;
      setField(f.el, "");
      return f.where;
    },
    handoff,
    here: () => location.hash,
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

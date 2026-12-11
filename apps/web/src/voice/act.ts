// 음성 조작 하기(O-37 V2): 읽은 말(parse.ts)을 지금 화면에 한다. 손으로 누를 때와 같은 길 — 보이는 링크·단추를 누른다.
//   - 가기: 보이는 자리 링크(목차 단·자리 줄 — href 가 그 자리)를 누르고, 없으면 주소를 바꾼다.
//   - 뒤로: 지면의 「← 자리」 줄을 누르고, 없으면 브라우저 뒤로.
//   - 스크롤: 본문 단(.shell-main), 없으면 화면에서 가장 큰 스크롤 칸.
//   - 누르기: 보이는 누를 것 목록(덮개가 떠 있으면 덮개 안만)에서 이름으로 고른다. 여럿이면 고르지 않는다(번호는 V3).
//   - 위험 단추(승인·보내기·지우기·결제 …)는 누르지 않는다 — 말 확인은 V4.
// 판단(고르기·위험 가리기·한 일 글)은 순수, DOM 을 읽고 누르는 것은 domEnv 하나.
import { OVERLAY_SELECTOR } from "../shell/keys.ts";
import { tabHash } from "../nav.ts";
import { compact, parseVoice, type ScrollHow, type VoiceIntent } from "./parse.ts";

/** 누를 것 하나 */
export interface Target {
  label: string;
  /** a 의 href(자리 링크 찾기) */
  href?: string | null;
}

/** 위험 단추 — 잘못 들으면 되돌리기 어려운 것 */
const DANGER = /(승인|허용|보내|전송|발송|지우|지워|삭제|버리|폐기|결제|구매|주문|송금|이체|로그아웃|초기화|해지|거절|중지|멈추|강제|approve|allow|send|delete|remove|pay|reject)/i;
export const isDanger = (label: string): boolean => DANGER.test(label.replace(/\s+/g, ""));

export type Pick = { kind: "one"; index: number } | { kind: "many"; count: number } | { kind: "none" };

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
    return { kind: "many", count: distinct.size };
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
      if (p.kind === "many") return `「${name}」${josa(name, "이", "가")} ${p.count}개예요 — 더 길게 말해 주세요`;
      const label = items[p.index]!.label;
      if (isDanger(label)) return `「${short(label)}」${josa(short(label), "은", "는")} 확인이 필요해요 — 손으로 눌러 주세요`;
      env.click(p.index);
      return `「${short(label)}」 누름`;
    }
  }
}

/** 끝 글자 받침 번호(0 = 없음, 8 = ㄹ). 한글이 아니면 0 */
function jong(word: string): number {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c < 0 || c > 11171 ? 0 : c % 28;
}
/** 받침 있으면 a, 없으면 b(한글이 아니면 b) */
export const josa = (word: string, a: string, b: string): string => (jong(word) ? a : b);

/** 말 한 마디 → 한 일(못 읽으면 「못 알아들었어요」) */
export function handleUtterance(text: string, env: VoiceEnv): string {
  const intent = parseVoice(text);
  return intent ? runIntent(intent, env) : "못 알아들었어요";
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

export function domEnv(stop: () => void): VoiceEnv {
  let els: HTMLElement[] = [];
  return {
    targets() {
      els = [...scope().querySelectorAll<HTMLElement>(CLICKABLE)].filter(visible);
      return els.map((el) => ({ label: labelOf(el), href: el.getAttribute("href") }));
    },
    click(i) {
      const el = els[i];
      if (!el) return;
      el.focus({ preventScroll: true });
      el.click();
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
    stop,
  };
}

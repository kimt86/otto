// 폰 화면(0.3.0~, research/2026-10-28-g2-앱-다시/계획.md) — Even 앱 안에서 플러그인을 열면 보이는 화면.
// 회의 때 폰을 옆에 켜 두고 보는 화면: 위 한 줄(연결·글라스 배터리·착용) → 실시간 자막 → 힌트 카드 → 오늘·내일 일정, 맨 아래 진단(접힘).
// 설정은 톱니 → 시트(core 값을 받아 그리고, 바꾸면 settings.set). 마이크 단추·자동 끔 스위치는 없다(2026-10-28 사용자 「마이크 멈춤 완전히 없앰」).
// 칸마다 그릴 글(HTML)을 만들어 지난번과 다를 때만 바꾼다 — 자막 스크롤·힌트 펼침·진단 접힘·시트 고르기가 다시 그리기에 깨지지 않게.
// 글 만들기는 순수 함수(이 파일 아래쪽)라 ui.test.ts 가 DOM 없이 본다.
import { localDay, ownerTimeZone, zonedMs } from "@otto/shared/tz";
import { hintContent, hintTopic, type Hint } from "./hint.ts";
import { language, t } from "./i18n.ts";
import type { AgendaItem, Caption, G2Build, G2Settings, G2SettingsPatch, LinkState } from "./link.ts";
import type { LocStatus } from "./location.ts";

/** 자막 한 줄. ko: 한국어 번역(0.3.6~ — main 이 외국어 말에만 붙여 넘긴다) */
export type Line = Caption & { refined?: boolean; ko?: string };

/** 폰 화면에 쌓는 힌트(받은 시각·안경에서 담았나) */
export type ShownHint = Hint & { at: number };

export type WakeState = "on" | "off" | "unsupported" | "error";

export interface View {
  now: number;
  build: G2Build;
  finals: Line[];
  partial: Line | null;
  link: LinkState;
  micOn: boolean;
  /** 마이크 켜기가 잇따라 실패한 횟수 */
  micFails: number;
  since: number | null;
  frames: number;
  audioMs: number;
  bufferedMs: number;
  droppedMs: number;
  /** 올리기가 밀려 건너뛴 소리 */
  skippedMs: number;
  rttMs: number | null;
  /** 마이크를 켠 뒤 글라스 소리가 마지막으로 온 뒤 지난 ms(없으면 null) */
  audioAgeMs: number | null;
  device: {
    battery?: number | undefined;
    wearing?: boolean | undefined;
    charging?: boolean | undefined;
    glasses?: string | undefined;
    inCase?: boolean | undefined;
  };
  deviceId: string;
  created: number;
  /** 「버전」 줄 꼬리(0.4.3~ version-line.ts — 서버에서 받은 최신인지·설치 판) */
  versionNote?: string;
  /** 서버에 지금 도는 것보다 새 판이 있음(0.4.7~ update.ts) — 없으면 null·생략 */
  update?: { version: string; sha: string } | null;
  hints: ShownHint[];
  /** 오늘·내일 일정 — null 이면 core 가 안 보냄(옛 core: 칸을 숨긴다) */
  agenda: AgendaItem[] | null;
  /** 지금 상황 한 줄(0.3.7~, 없거나 오래되면 null) */
  situation: string | null;
  /** core 설정 — null 이면 아직 못 받음(옛 core 면 끝내 안 온다) */
  settings: G2Settings | null;
  wake: WakeState;
  loc: LocStatus & { sent: number; buffered: number };
  /** 소리를 받는 마이크(0.5.1~ 「폰 마이크로 듣기」) — 플러그인 안에만 저장, core 설정 아님 */
  micSource?: MicSource;
  /** 마지막으로 들어온 소리 조각의 출처(SDK audioEvent.source) — 실기 확인용 */
  heardSource?: string | null;
}

export type MicSource = "glasses" | "phone";

let root: HTMLElement | null = null;
const el: Record<string, HTMLElement> = {};
/** 칸마다 마지막으로 그린 글 — 같으면 건드리지 않는다 */
const drawn = new Map<string, string>();
/** 펼친 힌트 id */
const openHints = new Set<number>();
let lastView: View | null = null;
let sheetOpen = false;

let settingsChange: (p: G2SettingsPatch) => void = () => {};
/** 설정 시트에서 값을 바꿈 — main.ts 가 settings.set 으로 보낸다 */
export const onSettingsChange = (fn: (p: G2SettingsPatch) => void) => void (settingsChange = fn);
let reload: () => void = () => {};
/** 「새로 불러오기」를 누름(0.4.7~) — main.ts 가 페이지를 새로 불러 껍데기가 서버 판을 다시 받게 한다 */
export const onReload = (fn: () => void) => void (reload = fn);
let micSourceChange: (src: MicSource) => void = () => {};
/** 「폰 마이크로 듣기」를 켜고 끔(0.5.1~) — main.ts 가 저장하고 마이크를 바꿔 켠다 */
export const onMicSource = (fn: (src: MicSource) => void) => void (micSourceChange = fn);

export function mountUi(): void {
  const app = document.querySelector<HTMLElement>("#app")!;
  app.innerHTML = `
    <header class="bar">
      <div class="bar__status" id="status"></div>
      <button type="button" class="icon-btn" data-act="settings" data-i18n-label="settings" aria-label="${t("g2Hud.settings")}" aria-haspopup="dialog">${GEAR}</button>
    </header>
    <main class="page">
      <div id="notice"></div>
      <p class="now-line" id="situation" hidden></p>
      <div class="grid">
        <section class="caps-wrap" data-i18n-label="liveCaptions" aria-label="${t("g2Hud.liveCaptions")}">
          <div class="caps" id="caps" aria-live="polite"></div>
          <button type="button" class="jump" data-act="jump" data-i18n="jumpNew" hidden>${t("g2Hud.jumpNew")}</button>
        </section>
        <div class="side">
          <section class="sec" id="hints-sec" data-i18n-label="hints" aria-label="${t("g2Hud.hints")}"></section>
          <section class="sec" id="agenda-sec" data-i18n-label="agendaTitle" aria-label="${t("g2Hud.agendaTitle")}"></section>
          <details class="diag" id="diag">
            <summary data-i18n="diag">${t("g2Hud.diag")}</summary>
            <div id="diag-body"></div>
          </details>
        </div>
      </div>
    </main>
    <div class="sheet" id="sheet" hidden>
      <div class="sheet__backdrop" data-act="close"></div>
      <div class="sheet__panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div class="sheet__head">
          <h2 id="sheet-title" data-i18n="settings">${t("g2Hud.settings")}</h2>
          <button type="button" class="text-btn" data-act="close" data-i18n="close">${t("g2Hud.close")}</button>
        </div>
        <div id="sheet-body"></div>
        <div class="sheet__foot">
          <button type="button" class="text-btn" data-act="reload" data-i18n="reloadPlugin">${t("g2Hud.reloadPlugin")}</button>
          <p class="help" data-i18n="reloadHelp">${t("g2Hud.reloadHelp")}</p>
        </div>
      </div>
    </div>`;
  root = app;
  for (const id of ["status", "notice", "situation", "caps", "hints-sec", "agenda-sec", "diag", "diag-body", "sheet", "sheet-body"]) el[id] = app.querySelector<HTMLElement>(`#${id}`)!;
  el.jump = app.querySelector<HTMLElement>(".jump")!;

  app.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "settings") setSheet(true);
    else if (act === "close") setSheet(false);
    else if (act === "reload") reload();
    else if (act === "jump") {
      el.caps!.scrollTop = el.caps!.scrollHeight;
      el.jump!.hidden = true;
    }
    // 힌트 카드: 누르면 근거·출처 펼침/접음(링크를 누른 것은 빼고)
    const btn = t.closest<HTMLElement>(".hint__btn");
    const card = btn?.closest<HTMLElement>("[data-hint]");
    if (card) {
      const id = Number(card.dataset.hint);
      if (openHints.has(id)) openHints.delete(id);
      else openHints.add(id);
      if (lastView) render(lastView);
    }
  });
  app.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    // 폰 마이크로 듣기(0.5.1~) — core 와 상관없이 플러그인 안에서
    if (t.dataset?.mic !== undefined && t instanceof HTMLInputElement) {
      micSourceChange(t.checked ? "phone" : "glasses");
      return;
    }
    // 들릴 수 있는 언어(0.5.0~ 여러 개 고름)
    const lang = t.dataset?.lang;
    if (lang && t instanceof HTMLInputElement) {
      const s = lastView?.settings;
      const p = s ? langPatch(s, lang, t.checked) : null;
      if (p) settingsChange(p);
      else {
        t.checked = true; // 마지막 하나는 못 끈다
        drawn.delete("sheet-body");
      }
      return;
    }
    const key = t.dataset?.set;
    if (!key) return;
    const p = patchOf(key, t instanceof HTMLInputElement && t.type === "checkbox" ? t.checked : Number(t.value));
    if (p) settingsChange(p);
  });
  // 손으로 위로 올려 읽는 중이면 따라가지 않는다 — 맨 아래로 오면 다시 따라간다
  el.caps!.addEventListener("scroll", () => {
    if (atBottom(el.caps!)) el.jump!.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sheetOpen) setSheet(false);
  });

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  langStyle = document.createElement("style");
  document.head.appendChild(langStyle);
  relabelUi();
}

let langStyle: HTMLStyleElement | null = null;
/** 틀의 data-i18n 열쇠(자리표 없는 글만 붙인다) */
const tAny = (key: string) => (t as (k: string) => string)(key);
/** 언어에 따라 바뀌는 CSS 글(진단 펼치기·접기) */
export const diagCss = () =>
  `.diag summary::after { content: ${JSON.stringify(t("g2Hud.diagOpen"))}; } .diag[open] summary::after { content: ${JSON.stringify(t("g2Hud.diagClose"))}; }`;

/**
 * 언어가 바뀌었을 때(O-51 ②-2b — core settings 의 language): 고정 틀 글(data-i18n·data-i18n-label)과 언어 CSS 를 다시 쓰고,
 * 칸 글은 지난번 것을 잊어 다음 render 가 새 언어로 다시 그리게 한다.
 */
export function relabelUi(): void {
  document.documentElement.lang = language();
  if (langStyle) langStyle.textContent = diagCss();
  if (!root) return;
  for (const n of root.querySelectorAll<HTMLElement>("[data-i18n]")) n.textContent = tAny(`g2Hud.${n.dataset.i18n}`);
  for (const n of root.querySelectorAll<HTMLElement>("[data-i18n-label]")) n.setAttribute("aria-label", tAny(`g2Hud.${n.dataset.i18nLabel}`));
  drawn.clear();
  if (lastView) render(lastView);
}

function setSheet(open: boolean) {
  sheetOpen = open;
  el.sheet!.hidden = !open;
  document.body.classList.toggle("locked", open);
  if (open && lastView) render(lastView);
  if (open) el.sheet!.querySelector<HTMLElement>(".sheet__head button")?.focus();
}

/** 바꾼 칸 하나 → settings.set 모양. 범위 밖이면 null */
export function patchOf(key: string, v: number | boolean): G2SettingsPatch | null {
  const inRange = (n: unknown, lo: number, hi: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
  if (key === "screenSec") return inRange(v, 3, 60) ? { screenSec: v } : null;
  if (key === "screenAlways") return typeof v === "boolean" ? { screenAlways: v } : null;
  if (key === "glasses") return typeof v === "boolean" ? { hints: { glasses: v } } : null;
  if (key === "intervalMin") return inRange(v, 0, 60) ? { hints: { intervalMin: v } } : null;
  if (key === "showSec") return inRange(v, 3, 60) ? { hints: { showSec: v } } : null;
  return null;
}

/** 바꾼 칸을 지금 설정에 합친다(core 답을 기다리지 않고 바로 그린다 — core 가 settings 로 다시 보내 맞춘다) */
export function applyPatch(s: G2Settings, p: G2SettingsPatch): G2Settings {
  return {
    ...s,
    screenSec: p.screenSec ?? s.screenSec,
    screenAlways: p.screenAlways ?? s.screenAlways,
    hints: { ...s.hints, ...p.hints },
    ...(p.langs ? { langs: p.langs } : {}),
  };
}

/** 언어 하나를 켜고/끈 patch(0.5.0~). 마지막 하나는 못 끈다(null — 다시 그려 체크가 돌아옴) */
export function langPatch(s: G2Settings, code: string, on: boolean): G2SettingsPatch | null {
  const opts = s.langOptions ?? [];
  if (!opts.some((o) => o.code === code)) return null;
  const cur = new Set(s.langs ?? []);
  if (on) cur.add(code);
  else cur.delete(code);
  const langs = opts.map((o) => o.code).filter((c) => cur.has(c));
  return langs.length ? { langs } : null;
}

const atBottom = (e: HTMLElement) => e.scrollHeight - e.scrollTop - e.clientHeight < 48;

/** 칸 글이 바뀌었을 때만 바꾼다 */
function put(id: string, html: string): boolean {
  if (drawn.get(id) === html) return false;
  drawn.set(id, html);
  el[id]!.innerHTML = html;
  return true;
}

export function render(v: View): void {
  lastView = v;
  if (!root) return;
  put("status", statusHtml(v));
  put("notice", noticeHtml(v));
  el.situation!.hidden = !v.situation;
  put("situation", v.situation ? `<span class="now-line__k">${t("g2Hud.nowLabel")}</span>${esc(v.situation)}` : "");

  // 자막: 맨 아래에 있었으면 새 글을 따라 내려간다
  const caps = el.caps!;
  const follow = !drawn.has("caps") || atBottom(caps);
  if (put("caps", capsHtml(v.finals, v.partial))) {
    if (follow) caps.scrollTop = caps.scrollHeight;
    else el.jump!.hidden = false;
  }

  put("hints-sec", hintsHtml(v.hints, openHints, v.now));
  const agenda = agendaHtml(v.agenda, v.now);
  el["agenda-sec"]!.hidden = agenda === "";
  put("agenda-sec", agenda);
  if ((el.diag as HTMLDetailsElement).open || !drawn.has("diag-body")) put("diag-body", diagHtml(v));
  if (sheetOpen) {
    // iOS 고르기 창이 떠 있는 동안 다시 그리면 창이 닫힌다 — 고르는 중이면 미룬다
    const a = document.activeElement;
    if (!(a instanceof HTMLSelectElement && el["sheet-body"]!.contains(a))) put("sheet-body", sheetHtml(v.settings, v.link.kind === "ready", v.micSource === "phone"));
  }
}

// ── 글 만들기(순수) ──

// 시각은 주인 시간대(core settings 메시지의 timeZone — main.ts 가 setOwnerTimeZone, 옛 core 면 기본 Asia/Seoul)
const hm = (ms: number) => new Date(ms).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ownerTimeZone() });
const min = (ms: number) => t("g2Hud.minSec", { m: Math.floor(ms / 60_000), s: Math.floor((ms % 60_000) / 1000) });
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 위 한 줄: 연결 점·글라스 배터리·착용(작게) */
export function statusHtml(v: Pick<View, "link" | "micOn" | "micFails" | "device" | "rttMs" | "audioAgeMs" | "micSource">): string {
  const [tone, text] = connOf(v);
  const d = v.device;
  const parts: string[] = [`<span class="conn conn--${tone}"><i class="dot" aria-hidden="true"></i>${esc(text)}</span>`];
  // 폰 마이크로 듣는 중이면 늘 보이게 — 켜 둔 걸 잊으면 안경 마이크를 안 쓴다
  if (v.micSource === "phone") parts.push(`<span class="warn">${t("g2Hud.phoneMic")}</span>`);
  if (d.glasses === "disconnected" || d.glasses === "connectionFailed") parts.push(`<span class="warn">${t("g2Hud.glassesDown")}</span>`);
  else if (d.glasses === "connected") {
    if (d.battery !== undefined) parts.push(`<span>${t("g2Hud.glassesBattery", { pct: d.battery })}${d.charging ? t("g2Hud.charging") : ""}</span>`);
    // 착용 false 는 「모름」일 수 있다(SDK 가 안 온 값을 false 로 채움 — NOTES) — 확실한 것만
    const wear = d.inCase ? t("g2Hud.inCase") : d.wearing ? t("g2Hud.wearing") : "";
    if (wear) parts.push(`<span>${wear}</span>`);
  }
  return parts.join(`<span class="sep" aria-hidden="true">·</span>`);
}

function connOf(v: Pick<View, "link" | "micOn" | "micFails" | "rttMs" | "audioAgeMs" | "micSource">): ["ok" | "warn" | "bad", string] {
  if (v.link.kind === "pair") return ["warn", t("g2Hud.waitPair")];
  if (v.link.kind === "connecting") return ["warn", t("g2Hud.connecting")];
  if (v.link.kind === "down") return ["bad", t("g2Hud.downRetrying")];
  if (v.link.kind === "replaced") return ["bad", t("g2Hud.replaced")];
  if (!v.micOn) return v.micFails > 3 ? ["bad", t("g2Hud.micFailed")] : ["warn", t("g2Hud.micStarting")];
  if (v.rttMs !== null && v.rttMs >= 800) return ["warn", t("g2Hud.slow")];
  if (v.audioAgeMs !== null && v.audioAgeMs > 5000) return ["warn", v.micSource === "phone" ? t("g2Hud.phoneNoAudio") : t("g2Hud.glassesNoAudio")];
  return ["ok", t("g2Hud.listening")];
}

/** 연결 번호·새 버전 안내 */
export function noticeHtml(v: Pick<View, "link" | "update">): string {
  if (v.link.kind === "pair")
    return `<div class="pair"><p class="pair__lead">${t("g2Hud.pairLead")}</p><p class="pair__code">${esc(v.link.code)}</p></div>`;
  // 다른 기기로 넘어감(12-07 한 번에 하나): 다시 붙지 않는다 — 앱을 다시 열면 안경이 가져온다
  if (v.link.kind === "replaced")
    return `<p class="banner">${t("g2Hud.replacedBanner", { to: v.link.by === "phone" ? t("g2Hud.toPhone") : v.link.by === "external" ? t("g2Hud.toExternal") : t("g2Hud.toOther") })}</p>`;
  if (v.update)
    return `<div class="banner banner--act"><span>${t("g2Hud.updateReady", { version: esc(v.update.version), sha: esc(v.update.sha) })}</span><button type="button" class="text-btn" data-act="reload">${t("g2Hud.updateNow")}</button></div>`;
  if (v.link.kind === "ready" && v.link.newer) return `<p class="banner">${t("g2Hud.newerBuild", { build: esc(label(v.link.newer)) })}</p>`;
  return "";
}

/** 화자 색(어두운 바탕에서 읽히는 6가지) — 「1」→ 첫째 */
const SPEAKER_COLORS = ["#a8a0ff", "#3ccf8e", "#f2b44c", "#6b9bff", "#ee8fb8", "#5fd4d4"];
export function speakerColor(speaker: string | undefined): string {
  const n = Number.parseInt(speaker ?? "", 10);
  return Number.isFinite(n) && n > 0 ? SPEAKER_COLORS[(n - 1) % SPEAKER_COLORS.length]! : "#8a8a95";
}

/**
 * 자막: 화자(와 연결)가 같은 말은 한 덩어리로 — 덩어리마다 「화자 1」(색)·시각, 말하는 중 글은 흐리게.
 * 화자를 모르는 말(다듬은 문단·맥북 받아쓰기)은 이름 없이.
 * 번역(ko)이 붙은 말이 있으면 덩어리 원문 아래에 그 번역들을 작게(0.3.6~ — 안경엔 번역만, 폰은 회의 때 원문 확인용).
 */
export function capsHtml(finals: readonly Line[], partial: Line | null): string {
  type Item = Line & { live?: boolean };
  const items: Item[] = [...finals.filter((c) => c.text.trim()), ...(partial?.text.trim() ? [{ ...partial, live: true }] : [])];
  if (!items.length) return `<p class="empty">${t("g2Hud.capsEmpty")}</p>`;
  const out: string[] = [];
  let ko: string[] = [];
  const close = () => {
    out.push(`</p>${ko.length ? `<p class="utt__ko">${ko.join(" ")}</p>` : ""}</div>`);
    ko = [];
  };
  let prev: Item | null = null;
  for (const c of items) {
    const same = prev !== null && (prev.speaker ?? "") === (c.speaker ?? "") && prev.stream === c.stream && !prev.refined && !c.refined;
    if (!same) {
      if (prev) close();
      const at = Date.parse(c.at);
      const who = c.speaker ? `<span class="who">${t("g2Hud.speaker", { n: esc(c.speaker) })}</span>` : c.refined ? `<span class="who who--plain">${t("g2Hud.refined")}</span>` : "";
      out.push(`<div class="utt" style="--c:${speakerColor(c.speaker)}"><p class="utt__meta">${who}${Number.isFinite(at) ? `<time>${hm(at)}</time>` : ""}</p><p class="utt__text">`);
    } else out.push(" ");
    out.push(c.live ? `<span class="live">${esc(c.text)}</span>` : esc(c.text));
    const k = c.ko?.trim();
    if (k) ko.push(c.live ? `<span class="live">${esc(k)}</span>` : esc(k));
    prev = c;
  }
  close();
  return out.join("");
}

/** 글 속 주소를 누를 수 있는 링크로(http·https 만) */
export function linkify(text: string): string {
  const re = /https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]」』]/g;
  let out = "";
  let i = 0;
  for (const m of text.matchAll(re)) {
    out += esc(text.slice(i, m.index));
    const url = m[0];
    out += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url.replace(/^https?:\/\//, ""))}</a>`;
    i = m.index + url.length;
  }
  return out + esc(text.slice(i));
}

/** 힌트 카드: 새 것이 위. 누르면 근거·출처가 펼쳐진다 */
export function hintsHtml(hints: readonly ShownHint[], open: ReadonlySet<number>, now: number): string {
  const head = `<h2 class="sec__title">${t("g2Hud.hints")}</h2>`;
  if (!hints.length) return `${head}<p class="empty">${t("g2Hud.hintsEmpty")}</p>`;
  const cards = [...hints].reverse().map((h, i) => {
    const isOpen = open.has(h.id);
    const fresh = i === 0 && now - h.at < (h.showMs ?? 10_000);
    return `<article class="hint${fresh ? " hint--fresh" : ""}" data-hint="${h.id}">
        <button type="button" class="hint__btn" aria-expanded="${isOpen}">
          <span class="hint__head">${esc(hintTopic(h))}</span>
          <time class="hint__at">${hm(h.at)}</time>
          <span class="hint__body">${esc(hintContent(h))}</span>
          <span class="hint__more" aria-hidden="true">${isOpen ? t("g2Hud.hideDetail") : t("g2Hud.showDetail")}</span>
        </button>
        ${isOpen ? `<div class="hint__detail">${h.detail ? `<p>${linkify(h.detail)}</p>` : `<p class="muted">${t("g2Hud.noDetail")}</p>`}</div>` : ""}
      </article>`;
  });
  return head + cards.join("");
}

const kstDay = (ms: number) => localDay(ms);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** 일정 시각(ms) — 날짜만 온 것은 주인 시간대 0시 */
const atMs = (s: string) => (DATE_ONLY.test(s) ? zonedMs(s) : Date.parse(s));

export type AgendaRow = AgendaItem & { s: number; e: number; day: "today" | "tomorrow" | "other"; state: "now" | "next" | "ended" | "later" };

/** 일정에 오늘/내일·지금 진행 중/다음/끝남을 매긴다. 다음 = 아직 시작 안 한 시간 일정 중 가장 이른 것 */
export function agendaRows(items: readonly AgendaItem[], now: number): AgendaRow[] {
  const today = kstDay(now);
  const tomorrow = kstDay(now + 86_400_000);
  const rows = items.map((it): AgendaRow => {
    const s = atMs(it.start);
    const e = it.end ? atMs(it.end) : it.allDay ? s + 86_400_000 : s;
    const d = it.allDay && DATE_ONLY.test(it.start) ? it.start : kstDay(s);
    const live = s <= now && now < e;
    // 오늘 전에 시작해 아직 진행 중이면 오늘 칸
    const day = live || d === today ? "today" : d === tomorrow ? "tomorrow" : "other";
    const state = live ? "now" : e <= now && s <= now ? "ended" : "later";
    return { ...it, s, e, day, state };
  });
  const next = rows.filter((r) => !r.allDay && r.state === "later" && r.day !== "other").sort((a, b) => a.s - b.s)[0];
  if (next) next.state = "next";
  return rows;
}

const untilText = (ms: number) => {
  const m = Math.round(ms / 60_000);
  if (m < 1) return t("g2Hud.soon");
  if (m < 60) return t("g2Hud.inMin", { m });
  const h = Math.floor(m / 60);
  return m % 60 ? t("g2Hud.inHourMin", { h, m: m % 60 }) : t("g2Hud.inHour", { h });
};

/** 오늘·내일 일정. null(옛 core)이면 빈 글 — 칸을 숨긴다 */
export function agendaHtml(items: readonly AgendaItem[] | null, now: number): string {
  if (items === null) return "";
  const head = `<h2 class="sec__title">${t("g2Hud.agendaTitle")}</h2>`;
  const rows = agendaRows(items, now).filter((r) => r.day !== "other");
  if (!rows.length) return `${head}<p class="empty">${t("g2Hud.agendaEmpty")}</p>`;
  const group = (day: "today" | "tomorrow", name: string) => {
    const rs = rows.filter((r) => r.day === day);
    if (!rs.length) return "";
    return `<h3 class="day">${name}</h3><ul class="agenda">${rs
      .map((r) => {
        const time = r.allDay ? t("g2Hud.allDay") : `${hm(r.s)}${r.e > r.s ? `–${hm(r.e)}` : ""}`;
        // 종일 일정은 「지금」으로 칠하지 않는다(하루 내내 강조되면 진행 중 회의가 묻힌다)
        const state = r.allDay && r.state === "now" ? "allday" : r.state;
        const badge =
          state === "now"
            ? `<span class="tag tag--now">${t("g2Hud.nowUntil", { time: hm(r.e) })}</span>`
            : r.state === "next"
              ? `<span class="tag tag--next">${t("g2Hud.nextIn", { until: untilText(r.s - now) })}</span>`
              : r.state === "ended"
                ? `<span class="tag tag--ended">${t("g2Hud.ended")}</span>`
                : "";
        return `<li class="ev ev--${state}"><span class="ev__time">${time}</span><span class="ev__title">${esc(r.title)}</span>${badge}</li>`;
      })
      .join("")}</ul>`;
  };
  return head + group("today", t("g2Hud.today")) + group("tomorrow", t("g2Hud.tomorrowFull"));
}

const INTERVALS = [0, 1, 2, 3, 5, 10, 15, 30, 60];
const SECS = [3, 5, 8, 10, 15, 20, 30, 45, 60];
const secs = (n: number) => t("g2Hud.secs", { n });
const intervalText = (m: number) => (m <= 0 ? t("g2Hud.noLimit") : t("g2Hud.perMin", { count: m }));
function select(key: string, value: number, choices: number[], text: (n: number) => string, disabled: boolean): string {
  const all = choices.includes(value) ? choices : [...choices, value].sort((a, b) => a - b);
  return `<select data-set="${key}" id="set-${key}"${disabled ? " disabled" : ""}>${all.map((n) => `<option value="${n}"${n === value ? " selected" : ""}>${esc(text(n))}</option>`).join("")}</select>`;
}
const toggle = (key: string, on: boolean, disabled: boolean) =>
  `<input type="checkbox" role="switch" class="switch" data-set="${key}" id="set-${key}"${on ? " checked" : ""}${disabled ? " disabled" : ""}>`;

/** 옛 core 안내(시험이 이 글로 찾는다 — 언어마다 다르니 함수) */
export const oldCoreText = () => t("g2Hud.oldCore");

/** 설정 시트 몸통. settings 가 없으면 안내 글 */
export function sheetHtml(s: G2Settings | null, ready: boolean, phoneMic = false): string {
  const help = `<p class="help">${t("g2Hud.glassesHelp")}</p>`;
  const mic = micHtml(phoneMic);
  if (!s) return `${mic}<p class="sheet__note">${ready ? oldCoreText() : t("g2Hud.notConnected")}</p>${help}`;
  const off = !ready;
  const row = (key: string, name: string, desc: string, control: string) =>
    `<label class="row" for="set-${key}"><span class="row__text"><span class="row__name">${name}</span>${desc ? `<span class="row__desc">${desc}</span>` : ""}</span>${control}</label>`;
  return `
    <h3 class="group">${t("g2Hud.groupScreen")}</h3>
    ${row("screenSec", t("g2Hud.screenSecName"), t("g2Hud.screenSecDesc"), select("screenSec", s.screenSec, SECS, secs, off))}
    ${row("screenAlways", t("g2Hud.screenAlwaysName"), t("g2Hud.screenAlwaysDesc"), toggle("screenAlways", s.screenAlways, off))}
    <h3 class="group">${t("g2Hud.groupHints")}</h3>
    ${row("glasses", t("g2Hud.hintGlassesName"), t("g2Hud.hintGlassesDesc"), toggle("glasses", s.hints.glasses, off))}
    ${row("intervalMin", t("g2Hud.hintIntervalName"), "", select("intervalMin", s.hints.intervalMin, INTERVALS, intervalText, off))}
    ${row("showSec", t("g2Hud.hintShowName"), "", select("showSec", s.hints.showSec, SECS, secs, off))}
    ${langsHtml(s, off)}
    ${mic}
    ${off ? `<p class="sheet__note">${t("g2Hud.offNote")}</p>` : ""}
    ${help}`;
}

/**
 * 폰 마이크로 듣기(0.5.1~, 11-09 사용자 「추천대로 만들기」): 화상회의 소리를 TV 스피커로 틀면 안경 마이크 소리는 받아쓰기가 못 알아들었다
 * (research/2026-11-09-회의-자막-안뜸/메모.md). 그럴 때 폰을 스피커 가까이 두고 폰 마이크로. core 와 끊겨 있어도 바꿀 수 있다.
 */
export function micHtml(phoneMic: boolean): string {
  return `
    <h3 class="group">${t("g2Hud.groupMic")}</h3>
    <label class="row" for="set-mic"><span class="row__text"><span class="row__name">${t("g2Hud.phoneMicName")}</span><span class="row__desc">${t("g2Hud.phoneMicDesc")}</span></span><input type="checkbox" role="switch" class="switch" data-mic id="set-mic"${phoneMic ? " checked" : ""}></label>`;
}

/** 들릴 수 있는 언어(0.5.0~): 여러 개 고르는 칩. 옛 core(후보 없음)면 칸 없음 */
export function langsHtml(s: G2Settings, disabled: boolean): string {
  const opts = s.langOptions ?? [];
  if (!opts.length) return "";
  const on = new Set(s.langs ?? []);
  const chips = opts
    .map(
      (o) =>
        `<label class="chip"><input type="checkbox" data-lang="${esc(o.code)}"${on.has(o.code) ? " checked" : ""}${disabled ? " disabled" : ""}><span>${esc(o.name)}</span></label>`,
    )
    .join("");
  return `
    <h3 class="group">${t("g2Hud.groupLangs")}</h3>
    <p class="chips__help">${t("g2Hud.langsHelp")}</p>
    <div class="chips">${chips}</div>`;
}

// 언어가 바뀔 수 있어 부를 때마다 만든다
const GLASSES = (): Record<string, string> => ({ connected: t("g2Hud.gConnected"), connecting: t("g2Hud.gConnecting"), disconnected: t("g2Hud.gDisconnected"), connectionFailed: t("g2Hud.gFailed"), none: "-" });
const WAKE = (): Record<WakeState, string> => ({ on: t("g2Hud.wakeOn"), off: t("g2Hud.wakeOff"), unsupported: t("g2Hud.wakeUnsupported"), error: t("g2Hud.wakeError") });
const LOC_START = (): Record<string, string> => ({ none: t("g2Hud.locNone"), ok: t("g2Hud.locOk"), refused: t("g2Hud.locRefused"), error: t("g2Hud.locError") });
const label = (b: G2Build) => `${b.version} (${b.sha}${b.dirty ? "+" : ""})`;

/** 진단: 0.2.x 폰 화면의 숫자를 그대로 */
export function diagHtml(v: View): string {
  const rows: [string, string][] = [
    [t("g2Hud.dListenSince"), v.since ? new Date(v.since).toLocaleTimeString(language() === "ko" ? "ko-KR" : "en-US", { hour12: false, timeZone: ownerTimeZone() }) : "-"],
    [t("g2Hud.dMic"), `${v.micOn ? t("g2Hud.on") : v.micFails ? t("g2Hud.micFailedN", { count: v.micFails }) : t("g2Hud.starting")} · ${v.micSource === "phone" ? t("g2Hud.phone") : t("g2Hud.glasses")}${v.heardSource ? t("g2Hud.heardFrom", { src: v.heardSource === "phone" ? t("g2Hud.phone") : v.heardSource === "glasses" ? t("g2Hud.glasses") : v.heardSource }) : ""}`],
    [t("g2Hud.dAudio"), t("g2Hud.frames", { time: min(v.audioMs), n: v.frames })],
    [t("g2Hud.dBuffered"), `${min(v.bufferedMs)}${v.droppedMs ? t("g2Hud.dropped", { time: min(v.droppedMs) }) : ""}`],
    [t("g2Hud.dSkipped"), min(v.skippedMs)],
    [t("g2Hud.dRtt"), v.rttMs === null ? "-" : `${v.rttMs}ms`],
    [t("g2Hud.dLink"), v.link.kind === "ready" ? t("g2Hud.gConnected") : v.link.kind === "down" ? t("g2Hud.downReason", { reason: v.link.reason }) : v.link.kind === "replaced" ? t("g2Hud.replaced") : v.link.kind === "pair" ? t("g2Hud.waitPair") : t("g2Hud.connecting")],
    [t("g2Hud.dGlasses"), `${GLASSES()[v.device.glasses ?? ""] ?? v.device.glasses ?? "-"}${v.device.inCase ? t("g2Hud.inCaseTail") : ""}`],
    [t("g2Hud.dBattery"), v.device.battery === undefined ? "-" : `${v.device.battery}%${v.device.charging ? t("g2Hud.chargingTail") : ""}`],
    [t("g2Hud.dWearing"), v.device.wearing === undefined ? "-" : v.device.wearing ? t("g2Hud.yes") : t("g2Hud.no")],
    [t("g2Hud.dWake"), WAKE()[v.wake]],
    [
      t("g2Hud.dLocation"),
      `${t("g2Hud.locLine", { start: LOC_START()[v.loc.start] ?? v.loc.start, fixes: v.loc.fixes, empty: v.loc.empty, sent: v.loc.sent, buffered: v.loc.buffered })}${v.loc.lastFixAt ? t("g2Hud.locLast", { time: hm(v.loc.lastFixAt) }) : ""}${v.loc.err ? ` · ${v.loc.err}` : ""}`,
    ],
    [t("g2Hud.dDevice"), v.deviceId.slice(0, 11)],
    [t("g2Hud.dVersion"), `${label(v.build)}${v.versionNote ? ` · ${v.versionNote}` : ""}${v.link.kind === "ready" && v.link.newer ? t("g2Hud.newerInstall", { build: label(v.link.newer) }) : ""}`],
  ];
  if (v.created !== 0) rows.push([t("g2Hud.dScreenErrors"), String(v.created)]);
  return `<dl>${rows.map(([k, x]) => `<dt>${esc(k)}</dt><dd>${esc(x)}</dd>`).join("")}</dl>`;
}

const GEAR = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;

// 색은 OTTO 웹 어두운 토큰(apps/web/src/styles.css)과 같게 — 안경과 함께 쓰는 화면이라 어두운 바탕만.
// 스위치(.switch): 눌림 칸은 56×44, 그림은 가운데 52×32. 가로로 돌리면(@media landscape) 자막 왼쪽, 힌트·일정 오른쪽.
// 진단 접기 글(펼치기·접기)은 언어를 따라 diagCss() 가 따로 넣는다.
const CSS = `
  :root {
    color-scheme: dark;
    --bg: #0c0c10; --surface: #141419; --surface-2: #1a1a20; --surface-3: #23232b;
    --border: #26262f; --border-strong: #363641;
    --text: #ececf1; --text-2: #a3a3ae; --text-3: #8a8a95;
    --accent: #7e72ff; --accent-soft: #221f45; --accent-ink: #a8a0ff;
    --green: #3ccf8e; --amber: #f2b44c; --amber-soft: #2e2311; --red: #ee6358;
    --font: "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
  }
  * { box-sizing: border-box; }
  body { background: var(--bg); color: var(--text); font: 16px/1.5 var(--font); -webkit-font-smoothing: antialiased; }
  body.locked { overflow: hidden; }
  button, select, input { font: inherit; color: inherit; }
  button { cursor: pointer; -webkit-tap-highlight-color: transparent; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .bar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 8px; min-height: 52px;
    padding: env(safe-area-inset-top) 6px 0 16px; background: var(--bg); border-bottom: 1px solid var(--border); }
  .bar__status { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 14px; color: var(--text-2); }
  .sep { color: var(--text-3); }
  .conn { display: inline-flex; align-items: center; gap: 6px; color: var(--text); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--text-3); flex: none; }
  .conn--ok .dot { background: var(--green); }
  .conn--warn .dot { background: var(--amber); }
  .conn--bad .dot { background: var(--red); }
  .conn--bad, .warn { color: var(--red); }
  .icon-btn { width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 10px; background: transparent; color: var(--text-2); flex: none; }
  .icon-btn:active { background: var(--surface-3); }
  .page { max-width: 1100px; margin: 0 auto; padding: 12px 16px 32px; }
  .grid { display: flex; flex-direction: column; gap: 20px; }
  .side { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
  .sec[hidden] { display: none; }
  .caps-wrap { position: relative; min-width: 0; }
  .caps { height: max(240px, 46vh); overflow-y: auto; overscroll-behavior: contain; padding: 14px 16px; border-radius: 14px;
    background: var(--surface); border: 1px solid var(--border); font-size: 18px; line-height: 1.6; word-break: keep-all; overflow-wrap: anywhere; }
  .utt { margin: 0 0 12px; }
  .utt:last-child { margin-bottom: 0; }
  .utt__meta { display: flex; align-items: baseline; gap: 8px; margin: 0 0 2px; font-size: 14px; line-height: 1.4; color: var(--text-3); font-variant-numeric: tabular-nums; }
  .who { color: var(--c); font-weight: 600; }
  .who--plain { color: var(--text-3); font-weight: 500; }
  .utt__text { margin: 0; border-left: 3px solid var(--c); padding-left: 10px; }
  .utt__ko { margin: 2px 0 0; border-left: 3px solid var(--c); padding-left: 10px; font-size: 16px; line-height: 1.5; color: var(--text-2); }
  .live { color: var(--text-3); }
  .jump { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); min-height: 44px; padding: 0 18px; border: 0; border-radius: 22px;
    background: var(--accent); color: #fff; font-size: 16px; font-weight: 600; box-shadow: 0 2px 10px rgb(0 0 0 / .45); }
  .jump[hidden] { display: none; }
  .sec__title { margin: 0 0 10px; font-size: 16px; font-weight: 600; color: var(--text-2); }
  .empty { margin: 0; color: var(--text-3); font-size: 16px; }
  .muted { color: var(--text-3); }
  .hint { margin: 0 0 10px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); overflow: hidden; }
  .hint--fresh { border-color: var(--accent); }
  .hint__btn { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; width: 100%; min-height: 44px; padding: 12px 16px; border: 0; background: transparent; text-align: left; }
  .hint__btn:active { background: var(--surface-2); }
  .hint__head { font-size: 14px; font-weight: 600; color: var(--accent-ink); display: flex; align-items: center; gap: 8px; min-width: 0; }
  .hint__at { font-size: 14px; color: var(--text-3); font-variant-numeric: tabular-nums; }
  .hint__body { grid-column: 1 / -1; font-size: 17px; line-height: 1.5; word-break: keep-all; overflow-wrap: anywhere; }
  .hint__more { grid-column: 1 / -1; font-size: 14px; color: var(--text-3); }
  .hint__detail { padding: 0 16px 14px; font-size: 16px; color: var(--text-2); word-break: keep-all; overflow-wrap: anywhere; }
  .hint__detail p { margin: 0; padding: 10px 12px; border-radius: 10px; background: var(--surface-2); line-height: 1.6; }
  .hint__detail a { color: var(--accent-ink); display: inline-block; min-height: 44px; padding: 10px 0; }
  .tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 14px; font-weight: 600; line-height: 1.6; background: var(--accent-soft); color: var(--accent-ink); white-space: nowrap; }
  .tag--now { background: var(--accent); color: #fff; }
  .tag--next { background: var(--amber-soft); color: var(--amber); }
  .tag--ended { background: transparent; color: var(--text-3); padding: 0; }
  .day { margin: 14px 0 6px; font-size: 14px; font-weight: 600; color: var(--text-3); }
  .sec__title + .day { margin-top: 0; }
  .now-line { margin: 0 0 12px; padding: 10px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); font-size: 16px; line-height: 1.45; }
  .now-line__k { margin-right: 8px; color: var(--text-3); font-size: 14px; }
  .agenda { list-style: none; margin: 0; padding: 0; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); overflow: hidden; }
  .ev { display: grid; grid-template-columns: 7.4em minmax(0, 1fr); gap: 2px 12px; align-items: baseline; min-height: 44px; padding: 10px 16px; border-top: 1px solid var(--border); font-size: 16px; }
  .ev:first-child { border-top: 0; }
  .ev__time { color: var(--text-2); font-variant-numeric: tabular-nums; font-size: 16px; }
  .ev__title { word-break: keep-all; overflow-wrap: anywhere; }
  .ev .tag { grid-column: 2; justify-self: start; }
  .ev--now { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
  .ev--now .ev__title, .ev--next .ev__title { font-weight: 600; }
  .ev--next { box-shadow: inset 3px 0 0 var(--amber); }
  .ev--ended, .ev--ended .ev__time { color: var(--text-3); }
  .pair { margin: 0 0 16px; padding: 18px 16px; border-radius: 14px; background: var(--accent-soft); text-align: center; }
  .pair__lead { margin: 0; font-size: 16px; }
  .pair__code { margin: 6px 0 0; font-size: 52px; letter-spacing: .2em; font-variant-numeric: tabular-nums; color: #fff; }
  .banner { margin: 0 0 16px; padding: 12px 14px; border-radius: 12px; background: var(--accent-soft); font-size: 16px; }
  .banner--act { display: flex; align-items: center; gap: 12px; justify-content: space-between; }
  .sheet__foot { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border); }
  .diag { border-radius: 14px; background: var(--surface); border: 1px solid var(--border); }
  .diag summary { min-height: 48px; display: flex; align-items: center; padding: 0 16px; font-size: 16px; color: var(--text-2); cursor: pointer; list-style: none; }
  .diag summary::-webkit-details-marker { display: none; }
  .diag summary::after { margin-left: auto; font-size: 14px; color: var(--text-3); }
  .diag dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; margin: 0; padding: 0 16px 16px; font-size: 14px; }
  .diag dt { color: var(--text-3); }
  .diag dd { margin: 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .sheet { position: fixed; inset: 0; z-index: 20; }
  .sheet[hidden] { display: none; }
  .sheet__backdrop { position: absolute; inset: 0; background: rgb(0 0 0 / .6); }
  .sheet__panel { position: absolute; left: 0; right: 0; bottom: 0; max-height: 88vh; overflow-y: auto; margin: 0 auto; max-width: 560px;
    padding: 8px 16px calc(20px + env(safe-area-inset-bottom)); border-radius: 18px 18px 0 0; background: var(--surface); border-top: 1px solid var(--border-strong); }
  .sheet__head { display: flex; align-items: center; min-height: 52px; }
  .sheet__head h2 { flex: 1; margin: 0; font-size: 18px; }
  .text-btn { min-width: 44px; min-height: 44px; padding: 0 14px; border: 0; border-radius: 10px; background: var(--surface-3); font-size: 16px; }
  .group { margin: 16px 0 4px; font-size: 14px; font-weight: 600; color: var(--text-3); }
  .chips__help { margin: 0; font-size: 14px; color: var(--text-3); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 0 12px; border-bottom: 1px solid var(--border); }
  .chip { position: relative; display: inline-flex; }
  .chip input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .chip span { display: inline-flex; align-items: center; min-height: 44px; padding: 0 16px; border-radius: 22px; border: 1px solid var(--border-strong); background: var(--surface-2); color: var(--text-2); font-size: 16px; cursor: pointer; }
  .chip input:checked + span { background: var(--accent-soft); border-color: var(--accent); color: var(--text); }
  .chip input:checked + span::before { content: "✓ "; white-space: pre; color: var(--accent-ink); }
  .chip input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 2px; }
  .chip input:disabled + span { opacity: .5; }
  .row { display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 8px 0; border-bottom: 1px solid var(--border); cursor: pointer; }
  .row__text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .row__name { font-size: 16px; }
  .row__desc { font-size: 14px; color: var(--text-3); }
  .row select { min-height: 44px; min-width: 7.5em; padding: 0 12px; border-radius: 10px; border: 1px solid var(--border-strong); background: var(--surface-2); font-size: 16px; }
  .row select:disabled, .switch:disabled { opacity: .5; }
  .switch { -webkit-appearance: none; appearance: none; position: relative; flex: none; width: 56px; height: 44px; margin: 0; background: transparent; border: 0; cursor: pointer; }
  .switch::before { content: ""; position: absolute; left: 2px; top: 6px; width: 52px; height: 32px; border-radius: 16px; background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--border-strong); transition: background .15s; }
  .switch::after { content: ""; position: absolute; left: 6px; top: 10px; width: 24px; height: 24px; border-radius: 50%; background: var(--text-2); transition: transform .15s; }
  .switch:checked::before { background: var(--accent); box-shadow: none; }
  .switch:checked::after { transform: translateX(20px); background: #fff; }
  .sheet__note { margin: 8px 0; padding: 12px 14px; border-radius: 12px; background: var(--amber-soft); color: var(--amber); font-size: 16px; }
  .help { margin: 16px 0 0; font-size: 14px; color: var(--text-3); line-height: 1.55; }
  @media (orientation: landscape) and (min-width: 600px) {
    .grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: start; }
    .caps-wrap { position: sticky; top: 64px; }
    .caps { height: calc(100vh - 88px); min-height: 200px; }
  }
`;

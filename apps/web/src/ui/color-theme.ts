// 색 테마(2026-12-03 사용자 — 다섯 중 고르기, 기본 별색): 모래 · 파란 잉크 · 자두 · 별색 · 물빛, 각각 밝은·어두운 화면 한 벌씩(10벌).
// <html data-color-theme="…"> 로 고르고 밝게·어둡게(data-theme, ui/theme.ts)와 곱해진다. 고른 값은 이 기기 localStorage['otto.colorTheme'](테마와 같은 방식).
// 첫 그리기 전에는 public/theme.js 가 같은 일을 한다. 「명령 팔레트」(palette.ts)와 헷갈리지 않게 이름은 color-theme.
// 값의 원본은 아래 RAW(시안 토큰 32개) — colorThemesCss() 가 앱의 기존 토큰 이름(--bg·--accent·--amber …)으로 옮겨 color-themes.css 를 만든다
// (node scripts/gen-color-themes.ts — 시험이 파일과 이 함수의 출력이 같은지 본다. RAW 를 고치면 다시 만들 것).
// 글자 대비: 옮긴 값이 그 바탕에서 4.5 에 못 미치면 조금씩 어둡게·밝게 옮긴다(ensure) — 시험이 10벌 모두 4.5 이상인지 잰다.

export type ColorThemeId = "sand" | "ink" | "plum" | "spot" | "aqua";
export const COLOR_THEME_KEY = "otto.colorTheme";
export const DEFAULT_COLOR_THEME: ColorThemeId = "spot";

type Raw = Record<string, string>;
const mk = (s: string): Raw => Object.fromEntries(s.trim().split(/\s+/).map((p) => p.split("=") as [string, string]));

export const COLOR_THEMES: { id: ColorThemeId; name: string; light: Raw; dark: Raw }[] = [
  { id: "sand", name: "모래",
    light: mk("bg=#E6E0D4 surface=#FBFAF6 list=#FBFAF6 panel=#E6E0D4 rail=#D9D2C4 on-rail=#5E574B rail-cur=#33302A on-rail-cur=#FFFFFF sel=#EFEBE2 line=#DDD6C9 text=#26231E text-2=#6A6358 bubble-me=#33302A on-bubble-me=#FFFFFF bubble-cl=#FBFAF6 on-bubble-cl=#26231E attach=#F4F0E7 ask=#FBFAF6 accent=#33302A on-accent=#FFFFFF attn=#B4233C on-attn=#FFFFFF attn-text=#A81F37 work=#1F5FA8 done=#566B2A err=#A6380F face-a=#3F6FA0 face-b=#5F7335 face-c=#8E5572 face-d=#7A6F60 on-face=#FFFFFF"),
    dark: mk("bg=#1E1C19 surface=#2A2723 list=#24211E panel=#1E1C19 rail=#171613 on-rail=#A39B8C rail-cur=#DCD3BF on-rail-cur=#26231E sel=#35312B line=#3A362F text=#EDE8DE text-2=#A39B8C bubble-me=#DCD3BF on-bubble-me=#26231E bubble-cl=#2F2B26 on-bubble-cl=#EDE8DE attach=#26231F ask=#2F2B26 accent=#DCD3BF on-accent=#26231E attn=#F07A8C on-attn=#2A0B12 attn-text=#F28C9B work=#7FB2E8 done=#A8BF78 err=#F08A6C face-a=#3F6FA0 face-b=#5F7335 face-c=#8E5572 face-d=#7A6F60 on-face=#FFFFFF") },
  { id: "ink", name: "파란 잉크",
    light: mk("bg=#EEF1F6 surface=#FFFFFF list=#FFFFFF panel=#EEF1F6 rail=#1450E0 on-rail=#C9D8FF rail-cur=#FFFFFF on-rail-cur=#1450E0 sel=#E8EEFB line=#DFE4EC text=#111827 text-2=#5B6474 bubble-me=#1450E0 on-bubble-me=#FFFFFF bubble-cl=#FFFFFF on-bubble-cl=#111827 attach=#F7F9FC ask=#FFFFFF accent=#1450E0 on-accent=#FFFFFF attn=#D92D20 on-attn=#FFFFFF attn-text=#C4281C work=#1450E0 done=#4B5A72 err=#8F1D14 face-a=#1450E0 face-b=#0B7A7A face-c=#B4470F face-d=#6B7280 on-face=#FFFFFF"),
    dark: mk("bg=#131722 surface=#1C2230 list=#171C28 panel=#131722 rail=#0E121B on-rail=#9AA5B8 rail-cur=#2A62F0 on-rail-cur=#FFFFFF sel=#263048 line=#2A3244 text=#EEF2F8 text-2=#9AA5B8 bubble-me=#2A62F0 on-bubble-me=#FFFFFF bubble-cl=#232B3B on-bubble-cl=#EEF2F8 attach=#1A2030 ask=#232B3B accent=#2A62F0 on-accent=#FFFFFF attn=#FF6B5E on-attn=#2B0906 attn-text=#FF8478 work=#7CA4FF done=#9AA5B8 err=#FF9B90 face-a=#2A62F0 face-b=#0B7A7A face-c=#B4470F face-d=#6B7280 on-face=#FFFFFF") },
  { id: "plum", name: "자두",
    light: mk("bg=#EFE1E3 surface=#FFFBFA list=#FFFBFA panel=#EFE1E3 rail=#E5D2D6 on-rail=#75606B rail-cur=#6B2F55 on-rail-cur=#FFFFFF sel=#F6EAEB line=#E8D6DA text=#2E1F28 text-2=#75606B bubble-me=#6B2F55 on-bubble-me=#FFFFFF bubble-cl=#FFFBFA on-bubble-cl=#2E1F28 attach=#FAF0F0 ask=#FFFBFA accent=#6B2F55 on-accent=#FFFFFF attn=#C2255C on-attn=#FFFFFF attn-text=#B01F52 work=#3F5F9A done=#5F6F4A err=#B5341F face-a=#4F6FA5 face-b=#5E6E3C face-c=#A1486B face-d=#7A6A70 on-face=#FFFFFF"),
    dark: mk("bg=#261C24 surface=#33262F list=#2C2029 panel=#261C24 rail=#1D151B on-rail=#B39CA8 rail-cur=#EDB7CC on-rail-cur=#2E1425 sel=#3E2F3A line=#45343F text=#F3E7EC text-2=#B39CA8 bubble-me=#EDB7CC on-bubble-me=#2E1425 bubble-cl=#3A2C36 on-bubble-cl=#F3E7EC attach=#2F232C ask=#3A2C36 accent=#EDB7CC on-accent=#2E1425 attn=#FF7FA6 on-attn=#33081A attn-text=#FF93B3 work=#9DB7EA done=#B5C596 err=#FF9A85 face-a=#4F6FA5 face-b=#5E6E3C face-c=#A1486B face-d=#7A6A70 on-face=#FFFFFF") },
  { id: "spot", name: "별색",
    light: mk("bg=#EBEBEB surface=#FFFFFF list=#FFFFFF panel=#EBEBEB rail=#000000 on-rail=#B3B3B3 rail-cur=#FFFFFF on-rail-cur=#000000 sel=#F0F0F0 line=#D9D9D9 text=#000000 text-2=#595959 bubble-me=#000000 on-bubble-me=#FFFFFF bubble-cl=#FFFFFF on-bubble-cl=#000000 attach=#FFFFFF ask=#FFFFFF accent=#D4006A on-accent=#FFFFFF attn=#D4006A on-attn=#FFFFFF attn-text=#C40062 work=#000000 done=#595959 err=#C40062 face-a=#000000 face-b=#4D4D4D face-c=#666666 face-d=#767676 on-face=#FFFFFF"),
    dark: mk("bg=#2A2A2A surface=#161616 list=#161616 panel=#2A2A2A rail=#0D0D0D on-rail=#8F8F8F rail-cur=#FFFFFF on-rail-cur=#000000 sel=#333333 line=#3D3D3D text=#FFFFFF text-2=#ABABAB bubble-me=#FFFFFF on-bubble-me=#000000 bubble-cl=#161616 on-bubble-cl=#FFFFFF attach=#161616 ask=#161616 accent=#FF4FA0 on-accent=#000000 attn=#FF4FA0 on-attn=#000000 attn-text=#FF6BB0 work=#FFFFFF done=#ABABAB err=#FF6BB0 face-a=#F2F2F2 face-b=#BDBDBD face-c=#9A9A9A face-d=#808080 on-face=#000000") },
  { id: "aqua", name: "물빛",
    light: mk("bg=#D3E7EA surface=#FFFFFF list=#F7FBFB panel=#D3E7EA rail=#0E5661 on-rail=#A9D3D8 rail-cur=#FFFFFF on-rail-cur=#0E5661 sel=#E3F0F2 line=#CFE0E3 text=#10282D text-2=#4F676C bubble-me=#0E5661 on-bubble-me=#FFFFFF bubble-cl=#FFFFFF on-bubble-cl=#10282D attach=#F2F8F9 ask=#FFFFFF accent=#0E5661 on-accent=#FFFFFF attn=#D63A52 on-attn=#FFFFFF attn-text=#C22F46 work=#1B6FA8 done=#4F676C err=#B3321E face-a=#1B6FA8 face-b=#A65A1E face-c=#8E4A7E face-d=#5F7478 on-face=#FFFFFF"),
    dark: mk("bg=#0F2B31 surface=#173A42 list=#13333A panel=#0F2B31 rail=#0A2025 on-rail=#9DBDC2 rail-cur=#8EDDE3 on-rail-cur=#082A2F sel=#1F4852 line=#24505A text=#E6F3F4 text-2=#9DBDC2 bubble-me=#8EDDE3 on-bubble-me=#082A2F bubble-cl=#1B424B on-bubble-cl=#E6F3F4 attach=#14363D ask=#1B424B accent=#8EDDE3 on-accent=#082A2F attn=#FF8394 on-attn=#3A0A14 attn-text=#FF97A5 work=#8CC4F2 done=#9DBDC2 err=#FFA58F face-a=#1B6FA8 face-b=#A65A1E face-c=#8E4A7E face-d=#5F7478 on-face=#FFFFFF") },
];

export const isColorTheme = (v: unknown): v is ColorThemeId => COLOR_THEMES.some((t) => t.id === v);

/* ── 색 계산(WCAG 2 상대 휘도) ── */
const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c: number[]): string => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export function luminance(h: string): number {
  const [r, g, b] = rgb(h).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
const mix = (a: string, b: string, t: number): string => hex(rgb(a).map((v, i) => v * (1 - t) + rgb(b)[i]! * t));
const nudge = (h: string, darker: boolean): string => hex(rgb(h).map((v) => (darker ? v * 0.96 : v + (255 - v) * 0.05)));
/** fg 를 others 모두와 min 이상이 될 때까지 옮긴다(첫 상대보다 어두우면 더 어둡게, 밝으면 더 밝게) */
function ensure(fg: string, others: string[], min = 4.5): string {
  const darker = luminance(fg) < luminance(others[0]!);
  let c = fg;
  for (let i = 0; i < 120 && others.some((o) => contrast(c, o) < min); i++) c = nudge(c, darker);
  return c;
}
const best = (on: string, candidates: string[]): string => candidates.reduce((a, b) => (contrast(b, on) > contrast(a, on) ? b : a));

/** 시안 토큰 한 벌 → 앱 토큰(styles.css :root 의 이름). 여기 없는 토큰(그림자·터미널·모서리 …)은 styles.css 값 그대로 */
export function appTokens(t: Raw, dark: boolean, night: Raw = t): Record<string, string> {
  const g = (k: string): string => t[k]!.toLowerCase();
  // 터미널·사진 위 띠는 밝은 화면에서도 어두운 면 — 그 테마의 어두운 화면 값(night)에서 가져온다(12-04)
  const n = (k: string): string => night[k]!.toLowerCase();
  const [bg, surface, sel, text, accent, onAccent] = [g("bg"), g("surface"), g("sel"), g("text"), g("accent"), g("on-accent")];
  const faces = [surface, bg, sel];
  const surface3 = mix(sel, text, 0.07);
  const accentSoft = mix(sel, accent, 0.08);
  // 글자·테두리로 쓰는 주 색(바탕 위에서 읽혀야 한다)과 꽉 찬 바탕으로 쓰는 주 색(그 위 글자가 읽혀야 한다)을 나눈다
  const accentInk = ensure(accent, [...faces, accentSoft]);
  const onInk = best(accentInk, ["#ffffff", onAccent, bg, text]);
  const soft = (c: string): string => mix(surface, c, dark ? 0.2 : 0.12);
  const tone = (c: string): [string, string] => {
    const s = soft(c);
    return [ensure(c, [...faces, s]), s];
  };
  const [blue, blueSoft] = tone(g("work"));
  const [green, greenSoft] = tone(g("done"));
  const [amber, amberSoft] = tone(g("attn-text"));
  const [red, redSoft] = tone(g("err"));
  const text3 = ensure(g("text-2"), [...faces, surface3]);
  return {
    "--bg": bg,
    "--surface": surface,
    "--surface-2": sel,
    "--surface-3": surface3,
    "--border": g("line"),
    "--border-strong": mix(g("line"), text, 0.22),
    "--text": text,
    "--text-2": ensure(mix(g("text-2"), text, 0.4), faces),
    "--text-3": text3,
    "--accent": accentInk,
    "--accent-hover": mix(accentInk, dark ? "#ffffff" : "#000000", 0.14),
    "--accent-soft": accentSoft,
    "--accent-text": onInk,
    "--accent-ink": accentInk,
    "--accent-fill": ensure(accent, [onAccent]),
    "--amber-fill": ensure(g("attn"), [onAccent]),
    "--red-fill": ensure(g("err"), [onAccent]),
    "--on-fill": onAccent,
    "--blue": blue,
    "--blue-soft": blueSoft,
    "--green": green,
    "--green-soft": greenSoft,
    "--amber": amber,
    "--amber-soft": amberSoft,
    "--red": red,
    "--red-soft": redSoft,
    "--gray": text3,
    "--gray-soft": sel,
    "--code-bg": sel,
    "--code-head": mix(sel, text, 0.05),
    "--on-plum": onInk,
    "--term-bg": n("rail"),
    "--term-bar": n("bg"),
    "--term-line": n("line"),
    "--term-text": n("text"),
    "--term-dim": ensure(n("text-2"), [n("rail"), n("bg")]),
    "--term-hover": n("sel"),
    "--overlay": dark ? "rgb(0 0 0 / 0.6)" : `color-mix(in srgb, ${text} 42%, transparent)`,
    "--shadow-sm": dark ? "0 1px 2px rgb(0 0 0 / 0.4)" : `0 1px 2px color-mix(in srgb, ${text} 6%, transparent)`,
    "--shadow": dark ? "0 2px 10px rgb(0 0 0 / 0.45), 0 1px 2px rgb(0 0 0 / 0.3)" : `0 2px 8px color-mix(in srgb, ${text} 9%, transparent), 0 1px 2px color-mix(in srgb, ${text} 5%, transparent)`,
    "--shadow-lg": dark ? "0 14px 36px rgb(0 0 0 / 0.6), 0 2px 6px rgb(0 0 0 / 0.4)" : `0 12px 32px color-mix(in srgb, ${text} 17%, transparent), 0 2px 6px color-mix(in srgb, ${text} 7%, transparent)`,
    // 다음 단계(대화방 구조)가 쓸 토큰 — 지금 화면은 아직 안 쓴다
    "--bubble-me": g("bubble-me"),
    "--on-bubble-me": g("on-bubble-me"),
    "--bubble-cl": g("bubble-cl"),
    "--on-bubble-cl": g("on-bubble-cl"),
    "--attach": g("attach"),
    "--ask": g("ask"),
    "--face-a": g("face-a"),
    "--face-b": g("face-b"),
    "--face-c": g("face-c"),
    "--face-d": g("face-d"),
    "--on-face": g("on-face"),
    ...recordTokens(t, dark),
  };
}

// ── 기록 색(나날로그 — 12-04 리디자인 4단위) ─────────────────────────
// 종류를 구별하는 색이라 테마마다 색상(빨강·초록 …)은 그대로 두고, 그 테마의 바탕(surface·bg·sel) 위에서 글자로 읽히게(4.5) 밝기만 옮긴다.
// 메모 색은 그 테마의 카드 바탕(surface)에 색을 옅게 섞은 종이 색 — 글자(--text)가 그 위에서 읽혀야 한다.
// [밝은 화면 바탕값, 어두운 화면 바탕값] — 나날로그 design/tokens.css 값에서 출발
export const RECORD_HUES: Record<string, [string, string]> = {
  ledger: ["#1f8a5b", "#4cc28d"],
  diary: ["#6750d6", "#9d8cff"],
  workout: ["#e0533d", "#ff7a63"],
  meal: ["#e08a2c", "#f2a24e"],
  // 독서는 원래 파랑(#3b74d0)이었는데 캘린더 파랑과 거의 같아(거리 7~23) 연두로 옮겼다
  reading: ["#6f9a1c", "#a5cc55"],
  travel: ["#12939a", "#3cc1c7"],
  // 메모는 원래 호박색(#b38712)인데 글자로 읽히게 어둡게 하면 식사 주황과 같은 갈색이 되어 노랑 쪽으로 옮겼다
  memo: ["#a39000", "#e2d24a"],
  vault: ["#59616e", "#98a1ae"],
  calendar: ["#2f6fdf", "#6c9cf5"],
  todo: ["#d1477a", "#f07aa5"],
  "c-red": ["#d6404a", "#f07178"],
  "c-orange": ["#e0703a", "#f5915c"],
  "c-amber": ["#c98a12", "#e8b54a"],
  "c-lime": ["#6f9a1c", "#a5cc55"],
  "c-green": ["#2f9a5e", "#5cc98c"],
  "c-teal": ["#12939a", "#3cc1c7"],
  "c-sky": ["#1f8fc9", "#5bb8ea"],
  "c-blue": ["#3b6fd8", "#79a2f2"],
  "c-indigo": ["#5156c9", "#8e93ef"],
  "c-purple": ["#8a4fd0", "#b48af0"],
  "c-pink": ["#d1477a", "#f07aa5"],
  "c-brown": ["#8d6545", "#c29a7a"],
  "c-slate": ["#5f6875", "#9aa3b0"],
};
/** 메모 종이 색의 물감(카드 바탕에 섞는다) */
export const MEMO_INKS: Record<string, string> = { yellow: "#e2b400", green: "#2fa24f", blue: "#2f7fe0", purple: "#a24fd6", red: "#dc4a45", gray: "#6e6e6e" };

/** 기록 색 한 벌(--hue-* · --memo-*) — 테마 한 벌(밝은 또는 어두운)에 맞춘 값 */
export function recordTokens(t: Raw, dark: boolean): Record<string, string> {
  const g = (k: string): string => t[k]!.toLowerCase();
  const faces = [g("surface"), g("bg"), g("sel")];
  const out: Record<string, string> = {};
  for (const [k, [l, d]] of Object.entries(RECORD_HUES)) out[`--hue-${k}`] = ensure(dark ? d : l, faces);
  for (const [k, ink] of Object.entries(MEMO_INKS)) out[`--memo-${k}`] = mix(g("surface"), ink, 0.22);
  return out;
}

/** 주소창·상태 막대 색 = 그 테마의 앱 바탕(--bg) */
export function colorThemeBg(id: ColorThemeId): { light: string; dark: string } {
  const t = COLOR_THEMES.find((x) => x.id === id)!;
  return { light: t.light.bg!.toLowerCase(), dark: t.dark.bg!.toLowerCase() };
}

const block = (sel: string, vars: Record<string, string>, pad = ""): string =>
  `${pad}${sel} {\n${Object.entries(vars).map(([k, v]) => `${pad}  ${k}: ${v};`).join("\n")}\n${pad}}\n`;

/** color-themes.css 내용. styles.css 뒤에 불러와야 한다(같은 무게의 선택자는 뒤가 이긴다) */
export function colorThemesCss(): string {
  let out =
    "/* 색 테마 다섯 × 밝은·어두운 화면 — ui/color-theme.ts 의 colorThemesCss() 가 만든 파일(손으로 고치지 말 것: node scripts/gen-color-themes.ts).\n" +
    "   어두운 값은 styles.css 와 같은 방식으로 두 곳(시스템 다크 · 손으로 고른 다크)에 같은 값. */\n";
  for (const t of COLOR_THEMES) {
    const at = `:root[data-color-theme="${t.id}"]`;
    const dark = appTokens(t.dark, true, t.dark);
    out += `\n/* ${t.name} */\n` + block(at, appTokens(t.light, false, t.dark));
    out += `@media (prefers-color-scheme: dark) {\n${block(`${at}:not([data-theme="light"])`, dark, "  ")}}\n`;
    out += block(`${at}[data-theme="dark"]`, dark);
  }
  return out;
}

export function readColorTheme(): ColorThemeId {
  try {
    const v = localStorage.getItem(COLOR_THEME_KEY);
    return isColorTheme(v) ? v : DEFAULT_COLOR_THEME;
  } catch {
    return DEFAULT_COLOR_THEME;
  }
}

// OTTO U47: 모모 apps/web/src/nanalog/lib/custom/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 만든 앱의 정의서 — 순수 함수(구글도 화면도 모른다). 나날이는 코드를 쓰지 않고 이 정의서만 쓴다(2026-10-30 사용자 결정).
// 정의서는 미리 만든 부품(칸 종류·보기 종류·모으기)을 고른 것뿐이고, 실행기(CustomApp)가 읽어 시트·입력·보기를 그린다.
// 부품 밖의 것(모르는 칸 종류·보기·식·코드)은 검사기가 거절한다 — 오류 문장은 모델에게 그대로 돌려줄 수 있게 쓴다.

import { ID_HEADER, SETTINGS_SHEET, type Col, type ColKind, type FileSpec, type TabSpec } from '../store/schema.ts';

export const FORMAT = 1;

/** 만든 앱이 쓸 수 있는 칸 종류. 사진(files)·본문(doc)은 2026-10-30 4단계부터. 비밀(secret)은 받지 않는다(비밀은 비밀 보관함으로). */
export const CUSTOM_KINDS: ColKind[] = ['date', 'time', 'text', 'longtext', 'number', 'duration', 'select', 'list', 'rating', 'check', 'url', 'files', 'doc'];
export const VIEW_TYPES = ['list', 'stats', 'chart', 'habit', 'checklist', 'board', 'cards'] as const;
export const OPS = ['sum', 'avg', 'count', 'min', 'max', 'last'] as const;
export const PERS = ['day', 'week', 'month'] as const;
export const GROUPS = ['day', 'week', 'month', 'none'] as const;
/** 아이콘(lucide 이름) — custom/icons.ts 가 같은 이름을 그림으로 잇는다. */
export const ICONS = [
  'GlassWater', 'Coffee', 'Pill', 'Stethoscope', 'HeartPulse', 'Moon', 'Sun', 'Smile', 'Brain', 'Leaf', 'Sprout', 'Flower2',
  'Dog', 'Cat', 'Baby', 'Car', 'Bike', 'Footprints', 'Timer', 'Clock', 'GraduationCap', 'Languages', 'Music', 'Film',
  'Gamepad2', 'Camera', 'Palette', 'PenLine', 'Briefcase', 'PiggyBank', 'CreditCard', 'ShoppingBag', 'Gift', 'Wrench',
  'House', 'Target', 'Trophy', 'Star', 'Flame', 'Droplets', 'Salad', 'Apple', 'Wine', 'Users', 'Phone', 'Sparkle',
] as const;
/** 앱 색 — design/tokens.css 의 --hue-c-<이름>(밝게·어둡게 둘 다 있다). */
export const HUES = ['red', 'orange', 'amber', 'lime', 'green', 'teal', 'sky', 'blue', 'indigo', 'purple', 'pink', 'brown', 'slate'] as const;

export const LIMITS = { tabs: 5, cols: 20, views: 6, options: 30, name: 20, desc: 40, header: 30, hint: 200, template: 80 } as const;

export type Op = (typeof OPS)[number];
export type Per = (typeof PERS)[number];
export type Group = (typeof GROUPS)[number];

/** 모으기 하나 — 칸(count 는 없어도 된다)·방법·거르기(select/check 칸 값 하나). */
export interface Measure {
  col?: string;
  op: Op;
  where?: { col: string; is: string | boolean };
}

/**
 * 보기. `by`(stats·chart) = 드롭다운·체크 칸 값으로 나눠 보기 — 과목별·종류별(2026-10-30 3단계, 측정 3번 "과목별로 주마다").
 * habit = 날마다 했나 잔디(최근 weeks 주) + 연속 일수. `where` 로 맞는 줄만 센다.
 */
export type View =
  | { type: 'list'; title?: string; tab: number; group?: Group; total?: Measure }
  | { type: 'stats'; title?: string; tab: number; per: Per; items: (Measure & { label: string })[]; by?: string }
  | { type: 'chart'; title?: string; tab: number; per: Per; value: Measure; chart?: 'line' | 'bar'; goal?: number; by?: string }
  | { type: 'habit'; title?: string; tab: number; weeks: number; where?: Measure['where'] }
  /** 할 일 모양 — check 칸을 눌러 바로 저장, 안 한 것 먼저. */
  | { type: 'checklist'; title?: string; tab: number; check: string }
  /** 칸반 — 드롭다운 칸 값마다 열, 카드에서 값을 바꾼다. */
  | { type: 'board'; title?: string; tab: number; by: string }
  /** 카드 격자 — photo(사진 칸)가 있으면 첫 사진을 크게. */
  | { type: 'cards'; title?: string; tab: number; photo?: string };

export interface CustomCol {
  key: string;
  header: string;
  kind: ColKind;
  options?: string[];
  unit?: string;
  max?: number;
  required?: boolean;
  /** 지운 칸 — 시트에는 남고 화면·AI 에서만 빠진다(열 순서를 지키려고 칸은 지우지 않는다). */
  hidden?: boolean;
}

export interface CustomTab {
  title: string;
  cols: CustomCol[];
  /** 기록 하나를 부를 때의 모양 — `{칸 key}` 를 값으로 바꾼다(그 밖의 식은 없다). */
  record: { title: string; sub?: string };
  /** 날짜로 묶고 모을 때 쓰는 칸(date 칸의 key). 없으면 목록은 넣은 순서, 통계·차트는 못 쓴다. */
  date?: string;
}

export interface AppSpec {
  format: number;
  id: string;
  revision: number;
  name: string;
  desc: string;
  icon: string;
  hue: string;
  tabs: CustomTab[];
  views: View[];
  ai: { hint: string; defaults?: Record<string, string | number | boolean> };
}

/** 정의서 = 사람이 고칠 수도 있는 JSON. 검사를 지난 것만 실행기에 들어간다. */
export interface Checked {
  spec: AppSpec | null;
  errors: string[];
}

const KEY_RE = /^[a-z][a-z0-9_]{0,30}$/;
export const ID_RE = /^[a-z0-9]{6,16}$/;
const TEMPLATE_RE = /\{([^{}]*)\}/g;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** 새 앱의 id — 소문자·숫자 10자. */
export const newAppId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

/**
 * 정의서 검사. 통과하면 정리한 정의서(모르는 키는 버린다)를, 아니면 오류 문장들을 준다.
 * `builtIn` 은 기본 앱 이름들(같은 이름의 만든 앱을 막는다). `lenient` 는 드라이브에서 읽을 때 — 모르는 보기 종류는
 * 오류 대신 빼고(새 버전 앱이 쓴 정의서를 옛 버전이 읽어도 열리게) 그 사실을 errors 에 남긴다.
 */
export function checkSpec(raw: unknown, o: { builtIn?: string[]; lenient?: boolean } = {}): Checked {
  const errors: string[] = [];
  const err = (s: string) => errors.push(s);
  if (!isObj(raw)) return { spec: null, errors: ['정의서가 JSON 객체가 아니에요'] };

  const format = raw.format ?? FORMAT;
  if (format !== FORMAT) err(`format 은 ${FORMAT} 이어야 해요`);
  const id = text(raw.id);
  if (!ID_RE.test(id)) err('id 는 소문자·숫자 6~16자예요');
  const revision = typeof raw.revision === 'number' && Number.isInteger(raw.revision) && raw.revision > 0 ? raw.revision : 1;
  const name = text(raw.name);
  if (!name) err('name(앱 이름)이 비었어요');
  else if (name.length > LIMITS.name) err(`name 은 ${LIMITS.name}자까지예요`);
  else if (o.builtIn?.includes(name)) err(`"${name}" 은 기본 앱 이름이에요 — 다른 이름을 쓰거나 기본 앱을 쓰세요`);
  if (/[\\/:*?"<>|']/.test(name)) err('name 에 \\ / : * ? " < > | \' 는 못 써요');
  const desc = text(raw.desc);
  if (desc.length > LIMITS.desc) err(`desc 는 ${LIMITS.desc}자까지예요`);
  const icon = text(raw.icon);
  if (!(ICONS as readonly string[]).includes(icon)) err(`icon 은 다음 중 하나예요: ${ICONS.join(', ')}`);
  const hue = text(raw.hue);
  if (!(HUES as readonly string[]).includes(hue)) err(`hue 는 다음 중 하나예요: ${HUES.join(', ')}`);

  const tabs: CustomTab[] = [];
  if (!Array.isArray(raw.tabs) || !raw.tabs.length) err('tabs 에 탭이 하나는 있어야 해요');
  else if (raw.tabs.length > LIMITS.tabs) err(`탭은 ${LIMITS.tabs}개까지예요`);
  else raw.tabs.forEach((t, i) => tabs.push(checkTab(t, i, err)));
  const titles = tabs.map((t) => t.title);
  titles.forEach((t, i) => t && titles.indexOf(t) !== i && err(`탭 이름 "${t}" 이 겹쳐요`));

  const views: View[] = [];
  if (!Array.isArray(raw.views) || !raw.views.length) err('views 에 보기가 하나는 있어야 해요');
  else if (raw.views.length > LIMITS.views) err(`보기는 ${LIMITS.views}개까지예요`);
  else
    raw.views.forEach((v, i) => {
      const type = isObj(v) ? v.type : undefined;
      if (o.lenient && !(VIEW_TYPES as readonly unknown[]).includes(type)) return void errors.push(`보기 ${i + 1}: 이 버전이 모르는 보기(${String(type)})라 뺐어요`);
      const got = checkView(v, i, tabs, err);
      if (got) views.push(got);
    });

  const ai = isObj(raw.ai) ? raw.ai : {};
  const hint = text(ai.hint);
  if (!hint) err('ai.hint(언제 이 앱에 기록하는지)가 비었어요');
  else if (hint.length > LIMITS.hint) err(`ai.hint 는 ${LIMITS.hint}자까지예요`);
  const defaults: Record<string, string | number | boolean> = {};
  if (ai.defaults != null) {
    if (!isObj(ai.defaults)) err('ai.defaults 는 {칸 key: 값} 이에요');
    else
      for (const [k, v] of Object.entries(ai.defaults)) {
        const c = tabs[0]?.cols.find((x) => x.key === k);
        if (!c) err(`ai.defaults: 첫 탭에 "${k}" 칸이 없어요`);
        else if (v === 'today' && c.kind !== 'date') err(`ai.defaults.${k}: "today" 는 날짜 칸에만 써요`);
        else if (!['string', 'number', 'boolean'].includes(typeof v)) err(`ai.defaults.${k}: 글자·숫자·참거짓만 돼요`);
        else defaults[k] = v as string | number | boolean;
      }
  }

  const hard = errors.filter((e) => !e.includes('이 버전이 모르는 보기'));
  if (hard.length) return { spec: null, errors };
  return {
    spec: { format: FORMAT, id, revision, name, desc, icon, hue, tabs, views, ai: { hint, ...(Object.keys(defaults).length ? { defaults } : {}) } },
    errors,
  };
}

function checkTab(raw: unknown, i: number, err: (s: string) => void): CustomTab {
  const at = `탭 ${i + 1}`;
  const t = isObj(raw) ? raw : {};
  const title = text(t.title);
  if (!title) err(`${at}: title 이 비었어요`);
  else if (title.length > LIMITS.header) err(`${at}: title 은 ${LIMITS.header}자까지예요`);
  if (title === SETTINGS_SHEET || /['!]/.test(title)) err(`${at}: "${title}" 은 탭 이름으로 못 써요(' ! 와 ${SETTINGS_SHEET} 금지)`);
  const cols: CustomCol[] = [];
  if (!Array.isArray(t.cols) || !t.cols.length) err(`${at}: cols 에 칸이 하나는 있어야 해요`);
  else if (t.cols.length > LIMITS.cols) err(`${at}: 칸은 ${LIMITS.cols}개까지예요`);
  else t.cols.forEach((c, j) => cols.push(checkCol(c, `${at} 칸 ${j + 1}`, err)));
  const keys = cols.map((c) => c.key);
  keys.forEach((k, j) => k && keys.indexOf(k) !== j && err(`${at}: 칸 key "${k}" 가 겹쳐요`));
  const heads = cols.map((c) => c.header);
  heads.forEach((h, j) => h && heads.indexOf(h) !== j && err(`${at}: 머리글 "${h}" 이 겹쳐요`));
  if (cols.length && cols.every((c) => c.hidden)) err(`${at}: 보이는 칸이 하나는 있어야 해요`);
  if (cols.filter((c) => c.kind === 'doc').length > 1) err(`${at}: 본문(doc) 칸은 탭마다 하나까지예요`);

  const rec = isObj(t.record) ? t.record : {};
  const record = { title: text(rec.title), ...(text(rec.sub) ? { sub: text(rec.sub) } : {}) };
  if (!record.title) err(`${at}: record.title(기록을 부를 모양, 예: "{name} {amount}ml")이 비었어요`);
  for (const s of [record.title, record.sub ?? '']) {
    if (s.length > LIMITS.template) err(`${at}: record 글은 ${LIMITS.template}자까지예요`);
    for (const m of s.matchAll(TEMPLATE_RE)) {
      const c = cols.find((x) => x.key === m[1]);
      if (!c) err(`${at}: record 의 {${m[1]}} — 그런 칸이 없어요`);
      else if (c.kind === 'files' || c.kind === 'doc') err(`${at}: record 에 사진·본문 칸({${m[1]}})은 못 써요`);
    }
  }
  const date = text(t.date);
  if (date && cols.find((c) => c.key === date)?.kind !== 'date') err(`${at}: date 는 날짜(date) 칸의 key 여야 해요`);
  return { title, cols, record, ...(date ? { date } : {}) };
}

function checkCol(raw: unknown, at: string, err: (s: string) => void): CustomCol {
  const c = isObj(raw) ? raw : {};
  const key = text(c.key);
  if (!KEY_RE.test(key)) err(`${at}: key 는 영어 소문자로 시작하는 소문자·숫자·_ 31자까지예요`);
  const header = text(c.header);
  if (!header) err(`${at}: header(시트 머리글)가 비었어요`);
  else if (header.length > LIMITS.header) err(`${at}: header 는 ${LIMITS.header}자까지예요`);
  if (header === ID_HEADER) err(`${at}: "${ID_HEADER}" 는 앱이 쓰는 머리글이에요`);
  const kind = c.kind as ColKind;
  if (!CUSTOM_KINDS.includes(kind)) err(`${at}: kind 는 다음 중 하나예요: ${CUSTOM_KINDS.join(', ')}`);
  const out: CustomCol = { key, header, kind };
  if (kind === 'select') {
    const options = Array.isArray(c.options) ? c.options.map(text).filter(Boolean) : [];
    if (!options.length) err(`${at}: select 칸엔 options(고를 값)가 있어야 해요`);
    else if (options.length > LIMITS.options) err(`${at}: options 는 ${LIMITS.options}개까지예요`);
    if (new Set(options).size !== options.length) err(`${at}: options 가 겹쳐요`);
    out.options = options;
  }
  if (kind === 'rating') {
    const max = c.max ?? 5;
    if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > 10) err(`${at}: rating 의 max 는 1~10 정수예요`);
    else out.max = max;
  }
  const unit = text(c.unit);
  if (unit) {
    if (kind !== 'number') err(`${at}: unit 은 숫자(number) 칸에만 써요`);
    else if (unit.length > 10) err(`${at}: unit 은 10자까지예요`);
    else out.unit = unit;
  }
  // 숨긴 칸은 꼭 채울 칸이 될 수 없다(화면·AI 에서 빠져 채울 길이 없다).
  if (c.hidden === true) out.hidden = true;
  else if (c.required === true) out.required = true;
  return out;
}

function checkMeasure(raw: unknown, at: string, tab: CustomTab | undefined, err: (s: string) => void): Measure | null {
  if (!isObj(raw)) return err(`${at}: {col, op} 모양이어야 해요`), null;
  const op = raw.op as Op;
  if (!OPS.includes(op)) return err(`${at}: op 는 다음 중 하나예요: ${OPS.join(', ')}`), null;
  const col = text(raw.col);
  const c = tab?.cols.find((x) => x.key === col);
  if (op === 'count' ? col && !c : !c) err(`${at}: col "${col}" — 그런 칸이 없어요`);
  else if (op !== 'count' && op !== 'last' && !['number', 'duration', 'rating'].includes(c!.kind)) err(`${at}: ${op} 는 숫자·시간·별점 칸에만 써요`);
  const out: Measure = { op, ...(col ? { col } : {}) };
  if (raw.where != null) {
    const w = isObj(raw.where) ? raw.where : {};
    const wc = tab?.cols.find((x) => x.key === text(w.col));
    if (!wc || !['select', 'check'].includes(wc.kind)) err(`${at}: where.col 은 드롭다운(select)·체크(check) 칸이어야 해요`);
    else if (wc.kind === 'check' ? typeof w.is !== 'boolean' : !wc.options?.includes(text(w.is))) err(`${at}: where.is 는 그 칸의 값이어야 해요`);
    else out.where = { col: wc.key, is: wc.kind === 'check' ? (w.is as boolean) : text(w.is) };
  }
  return out;
}

function checkView(raw: unknown, i: number, tabs: CustomTab[], err: (s: string) => void): View | null {
  const at = `보기 ${i + 1}`;
  if (!isObj(raw)) return err(`${at}: 객체여야 해요`), null;
  const tabIx = raw.tab ?? 0;
  const tab = typeof tabIx === 'number' ? tabs[tabIx] : undefined;
  if (!tab) return err(`${at}: tab 은 탭 번호(0부터)예요`), null;
  const title = text(raw.title) || undefined;
  const per = raw.per as Per;
  const needsDate = () => !tab.date && err(`${at}: ${String(raw.type)} 보기는 탭에 date(날짜 칸)가 있어야 해요`);
  // 나눠 보기 — 드롭다운·체크 칸만(값이 몇 개로 정해진 칸).
  const by = text(raw.by);
  if (by && !['select', 'check'].includes(tab.cols.find((c) => c.key === by)?.kind ?? '')) err(`${at}: by 는 드롭다운(select)·체크(check) 칸의 key 여야 해요`);
  const split = by ? { by } : {};
  switch (raw.type) {
    case 'list': {
      const group = (raw.group ?? (tab.date ? 'day' : 'none')) as Group;
      if (!GROUPS.includes(group)) err(`${at}: group 은 ${GROUPS.join(', ')} 중 하나예요`);
      if (group !== 'none') needsDate();
      const total = raw.total == null ? null : checkMeasure(raw.total, `${at} total`, tab, err);
      return { type: 'list', tab: tabIx as number, group, ...(title ? { title } : {}), ...(total ? { total } : {}) };
    }
    case 'stats': {
      if (!PERS.includes(per)) err(`${at}: per 는 ${PERS.join(', ')} 중 하나예요`);
      needsDate();
      const items: (Measure & { label: string })[] = [];
      if (!Array.isArray(raw.items) || !raw.items.length || raw.items.length > 6) err(`${at}: items 는 1~6개예요`);
      else
        raw.items.forEach((m, j) => {
          const got = checkMeasure(m, `${at} 항목 ${j + 1}`, tab, err);
          const label = text(isObj(m) ? m.label : '');
          if (!label) err(`${at} 항목 ${j + 1}: label 이 비었어요`);
          if (got) items.push({ ...got, label });
        });
      return { type: 'stats', tab: tabIx as number, per, items, ...(title ? { title } : {}), ...split };
    }
    case 'chart': {
      if (!PERS.includes(per)) err(`${at}: per 는 ${PERS.join(', ')} 중 하나예요`);
      needsDate();
      const value = checkMeasure(raw.value, `${at} value`, tab, err);
      const chart = raw.chart ?? 'bar';
      if (chart !== 'line' && chart !== 'bar') err(`${at}: chart 는 line·bar 중 하나예요`);
      const goal = raw.goal;
      if (goal != null && (typeof goal !== 'number' || !Number.isFinite(goal))) err(`${at}: goal 은 숫자예요`);
      return value
        ? { type: 'chart', tab: tabIx as number, per, value, chart: chart as 'line' | 'bar', ...(title ? { title } : {}), ...(typeof goal === 'number' ? { goal } : {}), ...split }
        : null;
    }
    case 'habit': {
      needsDate();
      const weeks = raw.weeks ?? 12;
      if (typeof weeks !== 'number' || !Number.isInteger(weeks) || weeks < 4 || weeks > 26) err(`${at}: weeks 는 4~26 정수예요`);
      const m = raw.where == null ? null : checkMeasure({ op: 'count', where: raw.where }, `${at} where`, tab, err);
      return { type: 'habit', tab: tabIx as number, weeks: weeks as number, ...(title ? { title } : {}), ...(m?.where ? { where: m.where } : {}) };
    }
    case 'checklist': {
      const check = text(raw.check);
      if (tab.cols.find((c) => c.key === check)?.kind !== 'check') return err(`${at}: checklist 의 check 는 체크(check) 칸의 key 여야 해요`), null;
      return { type: 'checklist', tab: tabIx as number, check, ...(title ? { title } : {}) };
    }
    case 'board': {
      if (tab.cols.find((c) => c.key === by)?.kind !== 'select') return err(`${at}: board 의 by 는 드롭다운(select) 칸의 key 여야 해요`), null;
      return { type: 'board', tab: tabIx as number, by, ...(title ? { title } : {}) };
    }
    case 'cards': {
      const photo = text(raw.photo);
      if (photo && tab.cols.find((c) => c.key === photo)?.kind !== 'files') err(`${at}: cards 의 photo 는 사진(files) 칸의 key 여야 해요`);
      return { type: 'cards', tab: tabIx as number, ...(title ? { title } : {}), ...(photo ? { photo } : {}) };
    }
    default:
      return err(`${at}: type 은 다음 중 하나예요: ${VIEW_TYPES.join(', ')}`), null;
  }
}

// ---------- 정의서 → 시트 모양 ----------

/** 만든 앱 주소·앱 key(`#/u-<id>`). */
export const appKey = (id: string) => `u-${id}`;
/** 드라이브 시트 표시(appProperties.nanalog). */
export const sheetProp = (id: string) => `app:${id}`;

/** 탭의 시트 id 는 순서 그대로(첫 탭 0) — 탭은 지우거나 옮기지 않으니 바뀌지 않는다. */
export const tabSpecOf = (t: CustomTab, i: number): TabSpec => ({
  sheetId: i,
  title: t.title,
  cols: t.cols.map((c): Col => ({ ...c })),
  idCheck: true,
});

/** 정의서 → 시트 층의 FileSpec. 같은 정의서(같은 객체)면 같은 FileSpec 을 준다 — 화면이 다시 읽지 않게. */
const fileSpecs = new WeakMap<AppSpec, FileSpec>();
export function toFileSpec(spec: AppSpec): FileSpec {
  const hit = fileSpecs.get(spec);
  if (hit) return hit;
  const f: FileSpec = { prop: sheetProp(spec.id), name: `나날로그 ${spec.name}`, app: `nanalog 만든 앱 ${spec.id}`, version: spec.revision, tabs: spec.tabs.map(tabSpecOf) };
  fileSpecs.set(spec, f);
  return f;
}

/** 화면·AI 에 보이는 칸(숨긴 칸 빼고). */
export const shownCols = (t: { cols: Col[] }) => t.cols.filter((c) => !c.hidden);

/** 본문 문서·사진이 사는 곳 — `나날로그/<앱 이름>/<연도>`·`나날로그/<앱 이름>/사진`. 이름이 바뀌어도 표시(app-<id>-folder)로 찾는다. */
export const docHomeOf = (spec: AppSpec) => ({ key: `app-${spec.id}`, path: [[spec.name, `app-${spec.id}-folder`]] as [string, string][] });
/** 탭의 본문 칸·첫 사진 칸. */
export const docColOf = (t: { cols: { key: string; kind: ColKind; hidden?: boolean }[] }) => t.cols.find((c) => c.kind === 'doc' && !c.hidden);
export const photoColOf = (t: { cols: { key: string; kind: ColKind; hidden?: boolean }[] }) => t.cols.find((c) => c.kind === 'files' && !c.hidden);

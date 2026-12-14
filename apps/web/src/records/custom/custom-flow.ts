// 직접 만드는 앱 화면의 데이터 흐름(U39 — 모모 nanalog/custom/custom-app.tsx·lib custom/spec.ts 의 칸 정의 편집·줄 입력을 OTTO API 로).
// 정의(spec) = {format:1, cols:[{key, header, kind, options?, unit?, max?, required?, hidden?}], date?, record?} + 그 밖 열쇠(icon·hue·desc·views·ai)는 그대로 둔다.
// 규칙(core records/custom.ts 와 같다): 칸 key 는 영어 소문자로 시작하는 소문자·숫자·_ 31자까지(화면은 c1·c2… 를 만들어 준다), 있던 칸은 지우지 않고 숨김(hidden)으로,
//   종류는 만든 뒤 못 바꾼다, 칸은 20개까지, select 는 고를 값 1~30개, 본문(doc) 칸은 하나까지. 줄 입력의 doc 칸은 입력 판에서 긴 글(longtext)로 쓴다.
// 화면 밖 함수로 떼어 가짜 API 로 시험한다.
import { changedValues, missing, tidy } from "../record-save.ts";
import { customApi, type CustomApi, type CustomAppFull, type CustomColDef, type CustomData, type CustomKind, type CustomRowData, type CustomSpecInfo } from "../extra-api.ts";
import { localToday, type Col, type ColKind, type Row, type Values } from "../model.ts";
import { t } from "../../i18n.ts";

export const KIND_LABELS: Record<CustomKind, string> = {
  get text() {
    return t("records.customKindText");
  },
  get longtext() {
    return t("records.customKindLongtext");
  },
  get number() {
    return t("records.customKindNumber");
  },
  get date() {
    return t("records.customKindDate");
  },
  get time() {
    return t("records.customKindTime");
  },
  get duration() {
    return t("records.customKindDuration");
  },
  get select() {
    return t("records.customKindSelect");
  },
  get list() {
    return t("records.customKindList");
  },
  get rating() {
    return t("records.customKindRating");
  },
  get check() {
    return t("records.customKindCheck");
  },
  get url() {
    return t("records.customKindUrl");
  },
  get doc() {
    return t("records.customKindDoc");
  },
};
export const KIND_ORDER = Object.keys(KIND_LABELS) as CustomKind[];
export const MAX_COLS = 20;

/** 정의 칸 → 화면 칸(doc 은 입력 판이 못 그려서 긴 글로) */
export function colOfDef(c: CustomColDef): Col {
  const col: Col = { key: c.key, header: c.header, kind: (c.kind === "doc" ? "longtext" : c.kind) as ColKind };
  if (c.options?.length) col.options = c.options;
  if (c.unit) col.unit = c.unit;
  if (c.max) col.max = c.max;
  if (c.required) col.required = true;
  if (c.hidden) col.hidden = true;
  return col;
}
export const colsOfSpec = (spec: CustomSpecInfo): Col[] => spec.cols.map(colOfDef);

/** API 줄 → 화면 줄(정의에 있는 칸만 — 값 없는 칸은 null) */
export function rowOfCustom(spec: CustomSpecInfo, r: CustomRowData): Row {
  const values: Values = {};
  for (const c of spec.cols) values[c.key] = r.data[c.key] ?? null;
  return { id: String(r.id), values, problems: [], sourceLineId: null, createdAt: r.createdAt, updatedAt: r.updatedAt };
}

/** 새 줄 처음 값 — 날짜 칸(spec.date)은 오늘 */
export function initialCustom(spec: CustomSpecInfo, today = localToday()): Values {
  const v: Values = {};
  if (spec.date) v[spec.date] = today;
  return v;
}

/** 줄 제목 — spec.record.title 의 `{칸}` 을 값으로, 없으면 보이는 칸 앞의 값들 */
export function rowText(spec: CustomSpecInfo, r: Row): string {
  const cols = colsOfSpec(spec);
  const show = (c: Col) => {
    const v = r.values[c.key];
    if (v == null || v === "") return "";
    if (Array.isArray(v)) return v.join(", ");
    if (typeof v === "boolean") return v ? t("records.customYes") : t("records.customNoO");
    return c.unit ? `${v}${c.unit}` : String(v);
  };
  // 틀이 단위를 이미 적었으면(「{amount}ml」) 값에 단위를 또 붙이지 않는다
  const fill = (tpl: string) =>
    tpl
      .replace(/\{([^{}]*)\}/g, (m: string, k: string, off: number) => {
        const c = cols.find((x) => x.key === k) ?? ({ key: k, header: k, kind: "text" } as Col);
        const s = show(c);
        return c.unit && s.endsWith(c.unit) && tpl.startsWith(c.unit, off + m.length) ? s.slice(0, -c.unit.length) : s;
      })
      .replace(/\s+/g, " ")
      .trim();
  if (spec.record?.title) {
    const s = fill(spec.record.title);
    if (s) return s;
  }
  const first = cols.filter((c) => !c.hidden && c.kind !== "doc").map(show).filter(Boolean);
  return first.slice(0, 3).join(" · ") || t("records.customEmptyRow");
}

/** 줄 덧글 — spec.record.sub 의 `{칸}` 을 값으로(빈 칸을 지운 뒤 남은 구분점은 정리), 없으면 빈 글 */
export function rowSub(spec: CustomSpecInfo, r: Row): string {
  const tpl = spec.record?.sub;
  if (!tpl) return "";
  const cols = colsOfSpec(spec);
  const out = tpl.replace(/\{([^{}]*)\}/g, (m: string, k: string, off: number) => {
    const c = cols.find((x) => x.key === k);
    const v = r.values[k];
    if (!c || v == null || v === "") return "";
    if (Array.isArray(v)) return v.join(", ");
    if (typeof v === "boolean") return v ? t("records.customYes") : "";
    return c.unit && !tpl.startsWith(c.unit, off + m.length) ? `${v}${c.unit}` : String(v);
  });
  return out
    .replace(/\s+/g, " ")
    .replace(/(^[\s·,/-]+)|([\s·,/-]+$)/g, "")
    .replace(/\s*·\s*(·\s*)+/g, " · ")
    .trim();
}

// ── 보기에서 칸 하나 바로 고치기(G2-2 — 모모 체크리스트·칸반 setField: 그 칸 하나만 PATCH) ──

/** 체크리스트 동그라미 — 그 줄의 check 칸을 뒤집어 PATCH {data:{[check]: true|false}}. 고친 줄을 돌려준다 */
export async function toggleCheck(appId: number, row: Row, check: string, api: Pick<CustomApi, "patchRow"> = customApi): Promise<CustomRowData> {
  return (await api.patchRow(appId, row.id, { [check]: row.values[check] !== true })).row;
}

/** 칸반 옮기기 — 그 줄의 select 칸을 다른 열 값으로 PATCH {data:{[by]: 값}}(빈 열이면 null = 칸 지움). 같은 열이면 안 부르고 null */
export async function moveToLane(appId: number, row: Row, by: string, lane: string, api: Pick<CustomApi, "patchRow"> = customApi): Promise<CustomRowData | null> {
  const to = lane.trim();
  const now = typeof row.values[by] === "string" ? (row.values[by] as string).trim() : "";
  if (to === now) return null;
  return (await api.patchRow(appId, row.id, { [by]: to || null })).row;
}

/** 줄 입력 저장 — 꼭 채울 칸이 비었으면 까닭 글, 아니면 서버에 쓰고 null(있던 줄은 바뀐 칸만 PATCH) */
export async function saveCustomRow(appId: number, spec: CustomSpecInfo, row: Row | null, values: Values, api: Pick<CustomApi, "addRow" | "patchRow"> = customApi): Promise<string | null> {
  const cols = colsOfSpec(spec);
  const v = tidy(cols, values);
  const why = missing(cols, v);
  if (why.length) return why[0]!;
  if (row) {
    const changed = changedValues(row.values, v, cols);
    if (Object.keys(changed).length) await api.patchRow(appId, row.id, changed);
    return null;
  }
  const data: CustomData = {};
  for (const c of cols) {
    const x = v[c.key];
    if (x != null && x !== "" && !(Array.isArray(x) && !x.length)) data[c.key] = x as CustomData[string];
  }
  await api.addRow(appId, data);
  return null;
}

/** 칸 정의 편집 판의 한 칸(글자로 다룬다) */
export interface ColDraft {
  /** 있던 칸의 key(바꿀 수 없다). 새 칸은 없음 — 저장할 때 c1·c2… 를 붙인다 */
  key?: string;
  header: string;
  kind: CustomKind;
  /** select 의 고를 값(쉼표로 나눔) */
  optionsText: string;
  unit: string;
  required: boolean;
  hidden: boolean;
  max?: number;
}

export const blankDraft = (): ColDraft => ({ header: "", kind: "text", optionsText: "", unit: "", required: false, hidden: false });
export const draftOf = (c: CustomColDef): ColDraft => ({ key: c.key, header: c.header, kind: c.kind, optionsText: (c.options ?? []).join(", "), unit: c.unit ?? "", required: !!c.required, hidden: !!c.hidden, ...(c.max ? { max: c.max } : {}) });

const splitOptions = (t: string) => [...new Set(t.split(",").map((s) => s.trim()).filter(Boolean))];

/** 새 칸 key — 쓰인 key 와 안 겹치는 c<번호> */
export function nextKey(used: string[]): string {
  let n = used.length + 1;
  while (used.includes(`c${n}`)) n++;
  return `c${n}`;
}

/** 편집 판 → 정의(base 의 그 밖 열쇠·date·record 는 그대로). 틀린 데가 있으면 까닭 글 목록 */
export function buildSpec(base: CustomSpecInfo | null, drafts: ColDraft[]): { spec: CustomSpecInfo; errors: string[] } {
  const errors: string[] = [];
  const used = drafts.flatMap((d) => (d.key ? [d.key] : []));
  const cols: CustomColDef[] = drafts.map((d, i) => {
    const key = d.key ?? nextKey(used);
    if (!d.key) used.push(key);
    const header = d.header.trim();
    const at = t("records.customColAt", { n: i + 1 });
    if (!header) errors.push(t("records.customErrName", { at }));
    const c: CustomColDef = { key, header, kind: d.kind };
    if (d.kind === "select") {
      const options = splitOptions(d.optionsText);
      if (!options.length) errors.push(t("records.customErrOptions", { at, header: header || t("records.customNoName") }));
      c.options = options;
    }
    if (d.kind === "rating" && d.max) c.max = d.max;
    if (d.kind === "number" && d.unit.trim()) c.unit = d.unit.trim();
    if (d.hidden) c.hidden = true;
    else if (d.required) c.required = true;
    return c;
  });
  if (!cols.length) errors.push(t("records.customErrNoCols"));
  if (cols.length > MAX_COLS) errors.push(t("records.customErrMaxCols", { max: MAX_COLS }));
  const heads = cols.map((c) => c.header);
  for (const h of new Set(heads.filter((x, j) => x && heads.indexOf(x) !== j))) errors.push(t("records.customErrDupName", { name: h }));
  if (cols.length && cols.every((c) => c.hidden)) errors.push(t("records.customErrNoVisible"));
  if (cols.filter((c) => c.kind === "doc").length > 1) errors.push(t("records.customErrOneDoc"));
  // date·record 는 있던 칸을 가리킬 때만 남긴다(칸 정의 편집이 그 칸을 지우지는 않는다)
  const { format: _f, cols: _c, ...rest } = base ?? { format: 1, cols: [] };
  return { spec: { ...rest, format: 1, cols }, errors };
}

/** 새 앱 만들기 — 정의 검사 후 POST. 까닭 글이 있으면 그대로 돌려준다 */
export async function createCustomApp(name: string, drafts: ColDraft[], api: Pick<CustomApi, "create"> = customApi): Promise<{ errors: string[]; app?: CustomAppFull }> {
  const n = name.trim();
  const { spec, errors } = buildSpec(null, drafts);
  if (!n) errors.unshift(t("records.customErrAppName"));
  else if (n.length > 20) errors.unshift(t("records.customErrAppNameLen"));
  if (errors.length) return { errors };
  return { errors: [], app: (await api.create(n, spec)).app };
}

/** 칸 정의·이름 고치기 — 바뀐 것만(이름이 같으면 name 은 안 보낸다). 있던 칸을 빼면 hidden 으로 남긴다(OTTO 는 칸을 못 지운다) */
export async function saveCustomSpec(app: CustomAppFull, name: string, drafts: ColDraft[], api: Pick<CustomApi, "update"> = customApi): Promise<{ errors: string[]; app?: CustomAppFull }> {
  const kept = new Set(drafts.flatMap((d) => (d.key ? [d.key] : [])));
  const dropped = app.spec.cols.filter((c) => !kept.has(c.key)).map((c) => ({ ...draftOf(c), hidden: true, required: false }));
  const { spec, errors } = buildSpec(app.spec, [...drafts, ...dropped]);
  const n = name.trim();
  if (!n) errors.unshift(t("records.customErrAppName"));
  else if (n.length > 20) errors.unshift(t("records.customErrAppNameLen"));
  if (errors.length) return { errors };
  return { errors: [], app: (await api.update(app.id, { ...(n !== app.name ? { name: n } : {}), spec })).app };
}

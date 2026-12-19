// 줄 펼침 틀 — docs/design.md §5.3 「고치기」.
// 줄을 누르면 그 자리에서 펼쳐진다. 렌즈가 Editor 를 주면 그것을, 아니면 기본 칸(레지스트리 칸 정의 → 밑줄 Field·낱말 고르기)을 그린다.
// 아래 낱말 `지우기 · 날짜 옮기기 · 접기`(왼쪽 밀기 = 지우기와 같은 일 — 원칙 7). 렌즈 Editor 가 있으면 조작 줄은 Editor 만 그린다(두 번 나오지 않게).
// 고치기는 바뀐 칸만 PATCH(record-save.ts saveChanged).
import { RecordPageChips } from "../../pages/page-sheet.tsx";
import { useEffect, useMemo, useState } from "react";
import { Field, WordLink, WordLinks } from "../../design/index.ts";
import type { Entry, LensDef } from "../lens-types.ts";
import { colsOf, errText, optLabel, optValue, rowOf, type Col, type Value, type Values } from "../model.ts";
import { recordsApi, type RecordAppInfo, type RecordData } from "../records-api.ts";
import { saveChanged } from "../record-save.ts";
import { lineRaw } from "./line.tsx";
import { useT } from "../../i18n.ts";

let registry: Promise<RecordAppInfo[]> | null = null;
/** 레지스트리(칸 정의) — 한 번 읽어 둔다 */
export function registryApps(): Promise<RecordAppInfo[]> {
  registry ??= recordsApi.apps().then((r) => r.apps).catch((e: unknown) => {
    registry = null;
    throw e;
  });
  return registry;
}

/** 펼친 줄에서 고칠 칸: 숨김·본문·잇기·날짜 칸은 빼고 앞에서 6개 */
export function editableCols(info: RecordAppInfo): Col[] {
  return colsOf(info)
    .filter((c) => !c.hidden && c.kind !== "doc" && c.kind !== "ref" && c.key !== info.dateField && ["text", "longtext", "number", "time", "select", "duration"].includes(c.kind))
    .filter((c) => c.key !== "currency")
    .slice(0, 6);
}

const asText = (v: Value | undefined) => (v == null ? "" : Array.isArray(v) ? v.join(", ") : String(v));

function ColEdit({ col, value, onChange }: { col: Col; value: Value | undefined; onChange: (v: Value) => void }) {
  if (col.kind === "select" && col.options?.length && col.options.length <= 6) {
    return (
      <div className="book-expand__pick">
        <span className="t-label book-expand__label">{col.header}</span>
        <span className="d-words">
          {col.options.map((o, i) => (
            <span key={optValue(o)} className="book-expand__opt">
              {i > 0 && <span className="d-words__sep" aria-hidden="true"> · </span>}
              <button type="button" className="d-word" aria-pressed={value === optValue(o)} onClick={() => onChange(optValue(o))}>
                <span className="d-word__text">{optLabel(o)}</span>
              </button>
            </span>
          ))}
        </span>
      </div>
    );
  }
  const num = col.kind === "number";
  return (
    <Field
      label={col.unit ? `${col.header} (${col.unit})` : col.header}
      value={asText(value)}
      type={col.kind === "time" ? "time" : "text"}
      {...(num ? { inputMode: "decimal" as const } : {})}
      multiline={col.kind === "longtext"}
      onChange={(t) => onChange(num ? (t.trim() === "" ? null : Number(t.replace(/,/g, "")) || 0) : t)}
    />
  );
}

export function RowExpand({ entry, lens, onClose, onDelete, onSaved }: { entry: Entry; lens: LensDef | undefined; onClose: () => void; onDelete: () => void; onSaved: () => void }) {
  const raw = lineRaw(entry);
  const t = useT();
  const [apps, setApps] = useState<RecordAppInfo[] | null>(null);
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    registryApps()
      .then((a) => live && setApps(a))
      .catch(() => live && setApps([]));
    return () => {
      live = false;
    };
  }, []);
  const info = apps?.find((a) => a.app === raw.app && a.table);
  const record = raw.record as RecordData | undefined;
  const before = useMemo<Values>(() => (info && record ? rowOf(info, record).values : {}), [info, record]);
  const [after, setAfter] = useState<Values>({});
  useEffect(() => setAfter(before), [before]);
  const cols = info ? editableCols(info) : [];
  const dirty = cols.some((c) => JSON.stringify(after[c.key] ?? null) !== JSON.stringify(before[c.key] ?? null));
  const date = info?.dateField ? asText(after[info.dateField]) : "";

  const save = async (extra: Values = {}) => {
    if (!info || !record) return;
    setBusy(true);
    setNote(null);
    try {
      const next = { ...after, ...extra };
      const all = colsOf(info);
      await saveChanged(info.app, String(record.id), before, next, all);
      onSaved();
      onClose();
    } catch (e) {
      setNote(t("records.editFailed", { why: errText(e) }));
    } finally {
      setBusy(false);
    }
  };

  if (lens?.Editor)
    return (
      <div className="book-expand">
        <lens.Editor entry={entry} onDone={onClose} onDelete={onDelete} />
        {record && raw.app && <RecordPageChips app={raw.app} id={record.id} />}
      </div>
    );

  return (
    <div className="book-expand">
      {cols.length > 0 && (
        <div className="book-expand__fields">
          {cols.map((c) => (
            <ColEdit key={c.key} col={c} value={after[c.key]} onChange={(v) => setAfter((a) => ({ ...a, [c.key]: v }))} />
          ))}
        </div>
      )}
      {moving && info?.dateField && (
        <div className="book-expand__fields">
          <Field label={t("records.date")} type="date" value={date} autoFocus onChange={(v) => setAfter((a) => ({ ...a, [info.dateField!]: v }))} />
        </div>
      )}
      {note && <p className="t-caption t-seal book-expand__note">{note}</p>}
      {record && raw.app && <RecordPageChips app={raw.app} id={record.id} />}
      <div className="book-expand__acts">
        {(dirty || (moving && date !== asText(before[info?.dateField ?? ""]))) && <WordLink label={busy ? t("records.editing") : t("records.writingEdit")} seal disabled={busy} onClick={() => void save()} />}
        <WordLinks
          items={[
            { label: t("records.writingDelete"), onClick: onDelete },
            ...(info?.dateField && !moving ? [{ label: t("records.moveDate"), onClick: () => setMoving(true) }] : []),
            { label: t("records.collapse"), onClick: onClose },
          ]}
        />
      </div>
    </div>
  );
}

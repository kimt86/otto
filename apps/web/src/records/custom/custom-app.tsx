// 직접 만드는 앱 화면(U39 — 모모 nanalog/custom/custom-app.tsx 를 OTTO API 로 다시 짬). #/records/u-<번호> · 새 앱 #/records/custom-new.
// 줄 목록(찾기·보기 판·새 줄·고치기는 바뀐 칸만 PATCH·밀어 지우기 6초 되돌리기) + 「칸 정의」 편집 판(이름·칸 추가·칸 이름·고르기 값·필수·숨김) + 새 앱 만들기.
// 정의서 views 의 막대·선·도넛·통계·잔디 보기는 목록 위 카드로(G1-4·G2-2 chart.tsx·summary.tsx·views.ts), 목록·체크리스트·칸반·카드 보기는 목록 자리에(G2-2 bodies.tsx —
// 보기 고르기 + 「찾기」 = 지금 찾기 목록). 체크리스트 체크·칸반 옮기기는 그 칸 하나만 PATCH(custom-flow toggleCheck·moveToLane). 가져온 정의서의 views 를 그리기만, 편집 화면은 없음.
// views 가 없으면 지금 화면 그대로.
// 모모에서 뺀 것: 구글 시트 탭·views 편집·아이콘 고르기·AI 힌트(ai)·사진 칸(files) — 정의의 views·ai·icon·hue·desc 는 저장할 때 그대로 둔다(open-items U39·G1-4·G2-2).
import { useCallback, useEffect, useMemo, useState } from "react";
import { AuthError } from "../../api.ts";
import { tabPathHash } from "../../nav.ts";
import { Button } from "../../ui/button.tsx";
import { Banner, Empty } from "../../ui/notice.tsx";
import { Sheet } from "../../ui/sheet.tsx";
import { toast } from "../../ui/toast.tsx";
import { customApi, type CustomAppFull, type CustomKind, type CustomRowData } from "../extra-api.ts";
import { Busy, errText, Fab, Field, PageHead, SheetActions } from "../kit.tsx";
import { useRecordsLive } from "../app-flow.ts";
import { localToday, type Row, type Values } from "../model.ts";
import { DeleteScope, SelectButton, useRecordDelete } from "../record-delete.tsx";
import { RecordList, ViewFirst } from "../record-list.tsx";
import type { VaultScreenProps } from "../space.tsx";
import { loadSpace } from "../space-store.ts";
import { blankDraft, colsOfSpec, createCustomApp, draftOf, initialCustom, KIND_LABELS, KIND_ORDER, MAX_COLS, moveToLane, rowOfCustom, rowText, saveCustomRow, saveCustomSpec, toggleCheck, type ColDraft } from "./custom-flow.ts";
import { CustomBody } from "./bodies.tsx";
import { CustomViews } from "./chart.tsx";
import { customViewsOf, isBodyView } from "./views.ts";
import "./custom.css";

/** 칸 정의 편집 목록 — 있던 칸은 종류·key 를 못 바꾸고(숨기기만), 새 칸은 뺄 수 있다 */
export function ColsEditor({ drafts, onChange }: { drafts: ColDraft[]; onChange: (d: ColDraft[]) => void }) {
  const set = (i: number, patch: Partial<ColDraft>) => onChange(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <div className="nlcu-cols">
      {drafts.map((d, i) => (
        <fieldset className="nlcu-col" key={d.key ?? `new-${i}`}>
          <legend>칸 {i + 1}</legend>
          <div className="nlk-grid">
            <Field label="이름">
              <input value={d.header} placeholder="물 마신 양" aria-label={`칸 ${i + 1} 이름`} onChange={(e) => set(i, { header: e.target.value })} />
            </Field>
            <Field label="종류">
              <select value={d.kind} disabled={!!d.key} aria-label={`칸 ${i + 1} 종류`} onChange={(e) => set(i, { kind: e.target.value as CustomKind })}>
                {KIND_ORDER.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {d.kind === "select" && (
            <Field label="고를 값" hint="쉼표로 나눠요">
              <input value={d.optionsText} placeholder="아침, 점심, 저녁" aria-label={`칸 ${i + 1} 고를 값`} onChange={(e) => set(i, { optionsText: e.target.value })} />
            </Field>
          )}
          {d.kind === "number" && (
            <Field label="단위">
              <input value={d.unit} placeholder="ml" aria-label={`칸 ${i + 1} 단위`} onChange={(e) => set(i, { unit: e.target.value })} />
            </Field>
          )}
          <div className="nlcu-col__flags">
            <label>
              <input type="checkbox" checked={d.required && !d.hidden} disabled={d.hidden} onChange={(e) => set(i, { required: e.target.checked })} /> 꼭 채우기
            </label>
            {d.key ? (
              <label>
                <input type="checkbox" checked={d.hidden} onChange={(e) => set(i, { hidden: e.target.checked, ...(e.target.checked ? { required: false } : {}) })} /> 숨기기
              </label>
            ) : (
              <Button variant="ghost" size="sm" icon="trash" title="이 칸 빼기" onClick={() => onChange(drafts.filter((_, j) => j !== i))} />
            )}
          </div>
        </fieldset>
      ))}
      <Button icon="plus" disabled={drafts.length >= MAX_COLS} onClick={() => onChange([...drafts, blankDraft()])}>
        칸 추가
      </Button>
    </div>
  );
}

/** 새 앱 만들기 — 이름 + 칸(처음에 두 칸) */
export function CustomCreate({ onError }: VaultScreenProps) {
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<ColDraft[]>([blankDraft(), blankDraft()]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const r = await createCustomApp(name, drafts);
      if (!r.app) return setErrors(r.errors);
      await loadSpace(true, onError);
      window.location.hash = tabPathHash("records", `u-${r.app.id}`);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setErrors([errText(e)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead title="새 앱 만들기" icon="grid" />
      <div className="nls__pad">
        <form
          className="nlk-form nlcu-form"
          onSubmit={(e) => {
            e.preventDefault();
            void make();
          }}
        >
          <Field label="앱 이름 *">
            <input value={name} maxLength={20} placeholder="물 마시기" aria-label="앱 이름" autoFocus onChange={(e) => setName(e.target.value)} />
          </Field>
          <ColsEditor drafts={drafts} onChange={setDrafts} />
          {errors.length > 0 && <Banner tone="red">{errors.join(" / ")}</Banner>}
          <div className="nlcu-actions">
            <Button variant="primary" busy={busy} onClick={() => void make()}>
              앱 만들기
            </Button>
          </div>
          <button type="submit" hidden />
        </form>
      </div>
    </>
  );
}

/** 칸 정의 편집 판 */
function SpecSheet({ app, onClose, onSaved, onGone }: { app: CustomAppFull; onClose: () => void; onSaved: (a: CustomAppFull) => void; onGone: () => void }) {
  const [name, setName] = useState(app.name);
  const [drafts, setDrafts] = useState<ColDraft[]>(() => app.spec.cols.map(draftOf));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      setErrors([errText(e)]);
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      const r = await saveCustomSpec(app, name, drafts);
      if (!r.app) return setErrors(r.errors);
      onSaved(r.app);
    });
  return (
    <Sheet
      open
      onClose={onClose}
      title="칸 정의"
      size="lg"
      footer={
        <>
          <Button variant="danger-ghost" icon="trash" disabled={busy} onClick={sure ? () => void run(async () => (await customApi.remove(app.id), onGone())) : () => setSure(true)}>
            {sure ? "앱과 줄 모두 지우기" : "앱 지우기"}
          </Button>
          <Button disabled={busy} onClick={() => void run(async () => (await customApi.archive(app.id), onGone()))}>
            보관
          </Button>
          <span className="nlk-spacer" />
          <Button onClick={onClose}>닫기</Button>
          <Button variant="primary" busy={busy} onClick={() => void save()}>
            저장
          </Button>
        </>
      }
    >
      <div className="nlk-form">
        <Field label="앱 이름">
          <input value={name} maxLength={20} aria-label="앱 이름" onChange={(e) => setName(e.target.value)} />
        </Field>
        <ColsEditor drafts={drafts} onChange={setDrafts} />
        {errors.length > 0 && <Banner tone="red">{errors.join(" / ")}</Banner>}
        <p className="nlk-field__hint">있던 칸은 지울 수 없고 숨기기만 돼요(줄의 값은 그대로 남아요). 종류는 만든 뒤 못 바꿔요.</p>
      </div>
    </Sheet>
  );
}

export default function CustomApp({ app, onError }: VaultScreenProps) {
  const id = app.custom?.id ?? 0;
  const [def, setDef] = useState<CustomAppFull | null>(null);
  const [raw, setRaw] = useState<CustomRowData[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [editSpec, setEditSpec] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setReading(true);
    try {
      const [a, r] = await Promise.all([customApi.get(id), customApi.rows(id)]);
      setDef(a.app);
      setRaw(r.rows);
      setError(null);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setError(errText(e));
    } finally {
      setReading(false);
    }
  }, [id, onError]);
  useEffect(() => {
    void load();
  }, [load]);
  // 열려 있는 동안 이 앱의 기록·칸 정의가 바뀌면 다시 읽기(G3-2 — core 는 records.changed {app:"custom:<id>"})
  useRecordsLive(`custom:${id}`, load);
  const spec = def?.spec ?? null;
  const cols = useMemo(() => (spec ? colsOfSpec(spec) : []), [spec]);
  const rows = useMemo(() => (spec && raw ? raw.map((r) => rowOfCustom(spec, r)).sort((a, b) => Number(b.id) - Number(a.id)) : null), [spec, raw]);
  const bodyViews = useMemo(() => (spec ? customViewsOf(spec).filter(isBodyView) : []), [spec]);
  const [busyRow, setBusyRow] = useState<string | null>(null);
  /** 보기에서 칸 하나 바로 고치기 — 고친 줄로 바꿔 끼운다(다시 읽지 않음) */
  const patchOne = async (r: Row, f: () => Promise<CustomRowData | null>) => {
    setBusyRow(r.id);
    try {
      const got = await f();
      if (got && typeof got.id === "number") setRaw((xs) => (xs ? xs.map((x) => (x.id === got.id ? got : x)) : xs));
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setBusyRow(null);
    }
  };
  const del = useRecordDelete<Row>({
    noun: app.name,
    unit: "줄",
    keyOf: (r) => r.id,
    commit: async (items) => {
      for (const r of items) await customApi.removeRow(id, r.id);
    },
    reload: load,
  });
  const gone = async () => {
    await loadSpace(true, onError);
    window.location.hash = tabPathHash("records");
  };
  const save = async (v: Values) => {
    if (!spec || !open) return;
    setSaving(true);
    try {
      const why = await saveCustomRow(id, spec, open.row, v);
      if (why) return toast("저장하지 못했어요", { body: why, tone: "error" });
      setOpen(null);
      await load();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setSaving(false);
    }
  };
  const shown = del.shown(rows ?? []);
  return (
    <>
      <PageHead
        title={app.name}
        icon={app.icon}
        sub={rows ? `${shown.length}줄` : undefined}
        actions={
          <>
            <SelectButton del={del} />
            <Button variant="primary" icon="plus" className="nlk-wide" disabled={!spec} onClick={() => setOpen({ row: null })}>
              새 줄
            </Button>
            <Button icon="settings" className="nlk-wide" disabled={!spec} onClick={() => setEditSpec(true)}>
              칸 정의
            </Button>
            <SheetActions onReload={load} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        {error && <Banner tone="red">{error}</Banner>}
        {rows === null && !error ? (
          <Busy label={`${app.name} 줄을 읽는 중`} />
        ) : spec && rows ? (
          <DeleteScope del={del}>
            <CustomViews spec={spec} rows={shown} />
            <CustomBody
              spec={spec}
              views={bodyViews}
              rows={shown}
              today={localToday()}
              busyId={busyRow}
              onOpen={(r) => setOpen({ row: r })}
              onToggle={(r, check) => void patchOne(r, () => toggleCheck(id, r, check))}
              onMove={(r, by, lane) => void patchOne(r, () => moveToLane(id, r, by, lane))}
            >
              <RecordList rows={shown} cols={cols} placeholder={`${app.name}에서 찾기`} title={(r) => rowText(spec, r)} sub={(r) => (spec.date ? String(r.values[spec.date] ?? "") : "")} onOpen={(r) => setOpen({ row: r })} empty="아직 줄이 없어요. + 로 새로 적어 보세요." />
            </CustomBody>
          </DeleteScope>
        ) : (
          !error && (
            <Empty icon="grid" title="앱 정의를 못 읽었어요">
              다시 읽어 보세요.
            </Empty>
          )
        )}
      </div>
      {spec && <Fab label={`새 ${app.name} 줄`} onClick={() => setOpen({ row: null })} />}
      {spec && open && (
        <ViewFirst
          noun={app.name}
          cols={cols}
          row={open.row}
          initial={initialCustom(spec)}
          busy={saving}
          onClose={() => setOpen(null)}
          onSave={(v) => void save(v)}
          {...(open.row
            ? {
                onDelete: () => {
                  del.remove([open.row!]);
                  setOpen(null);
                },
              }
            : {})}
        />
      )}
      {def && editSpec && (
        <SpecSheet
          app={def}
          onClose={() => setEditSpec(false)}
          onSaved={(a) => {
            setDef(a);
            setEditSpec(false);
            void loadSpace(true, onError);
          }}
          onGone={() => void gone()}
        />
      )}
    </>
  );
}

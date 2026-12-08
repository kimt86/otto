// 칸 목록으로 그리는 새로 쓰기·고치기 양식(U37a — 모모 nanalog/col-form.tsx 를 옮김. 나날로그 ui/ColForm.tsx 를 모모 부품으로 지은 것).
// 값은 처음부터 화면 칸 모양(model.ts Values)이다. Col kind 마다 입력: date·time·text·longtext·number·duration·select·list·rating·check·url·secret
// (doc 칸은 본문 문서 화면 doc-entry.tsx 가 맡고, ref 칸은 숨긴다). 숨긴 칸·본문 칸은 그리지 않지만 값은 그대로 돌려준다.
// 고치기는 바뀐 칸만 쓴다(changedValues → PATCH /api/records/:app/:id) — 모모 NOTES 21행 「고치기는 바뀐 칸만」 그대로.
// 바꾼 것: 저장은 구글 시트(lib updateFields) 대신 OTTO API(records-api.ts), 사진 칸(files — 드라이브 올리기)은 뺐다(사진은 rec_photos, U39).
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Banner } from "../ui/notice.tsx";
import { Sheet } from "../ui/sheet.tsx";
import { Field, NumberInput, Segmented, Stars, TagInput } from "./kit.tsx";
import { fmtDuration, optLabel, optValue, parseDuration, type Col, type Value, type Values } from "./model.ts";
import { recordsApi } from "./records-api.ts";
import { Dictate } from "../dictate-button.tsx";

export const blank = (v: Value | undefined) => v == null || v === "" || (Array.isArray(v) && !v.length);

/** 꼭 채울 칸이 비었는지 — 숨긴 칸·본문 칸은 묻지 않는다 */
export function missing(cols: Col[], v: Values): string[] {
  return cols.filter((c) => c.required && !c.hidden && c.kind !== "doc" && blank(v[c.key])).map((c) => `${c.header}을(를) 채워 주세요`);
}

const same = (a: Value | undefined, b: Value | undefined) => (blank(a) && blank(b)) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** 고치기 전(읽은 값)과 고친 뒤를 맞대어 바뀐 칸만. 빈 값끼리(null·''·[])는 같다고 본다 */
export function changedValues(before: Values, after: Values, cols: Col[]): Values {
  const out: Values = {};
  for (const c of cols) if (c.key in after && !same(before[c.key], after[c.key])) out[c.key] = after[c.key] ?? null;
  return out;
}

/** 있던 기록 고치기 — 바뀐 칸만 PATCH(바뀐 게 없으면 서버에 가지 않는다). 쓴 칸 key 들을 돌려준다 */
export async function saveChanged(app: string, id: string, before: Values, after: Values, cols: Col[], api: Pick<typeof recordsApi, "patch"> = recordsApi): Promise<string[]> {
  const changed = changedValues(before, after, cols);
  const keys = Object.keys(changed);
  if (keys.length) await api.patch(app, id, changed);
  return keys;
}

/** 새 기록 만들기 — 칸 정의에 있는 값 중 빈 것은 빼고 보낸다(서버가 기본값을 넣는다). 만든 기록 번호(글자) */
export async function createRecord(app: string, values: Values, cols: Col[], api: Pick<typeof recordsApi, "create"> = recordsApi): Promise<string> {
  const fields: Values = {};
  for (const c of cols) if (!blank(values[c.key])) fields[c.key] = values[c.key] ?? null;
  const r = await api.create(app, fields);
  return String(r.record.id);
}

/** 입력에서 글 칸의 앞뒤 빈칸 정리(비밀 값은 그대로 — 나날로그 vault 규칙) */
export function tidy(cols: Col[], v: Values): Values {
  const out: Values = { ...v };
  for (const c of cols) if (c.kind !== "secret" && typeof out[c.key] === "string") out[c.key] = (out[c.key] as string).trim() || null;
  return out;
}

/** 칸들의 입력 판(시트 창). 저장은 부르는 쪽이 — 새 기록이면 createRecord, 있던 기록이면 saveChanged */
export function ColForm(props: {
  title: string;
  cols: Col[];
  initial: Values;
  isNew: boolean;
  busy: boolean;
  problems?: string[];
  onClose: () => void;
  onSave: (v: Values) => void;
  onDelete?: () => void;
}) {
  const shown = props.cols.filter((c) => !c.hidden && c.kind !== "doc");
  const [values, setValues] = useState<Values>(props.initial);
  const [bad, setBad] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const submit = () => {
    const errs = [...Object.values(bad), ...missing(props.cols, values)];
    setErrors(errs);
    if (errs.length) return;
    props.onSave(tidy(shown, values));
  };
  return (
    <Sheet
      open
      onClose={props.onClose}
      title={props.title}
      footer={
        <>
          {props.onDelete && (
            <Button variant="danger-ghost" icon="trash" disabled={props.busy} onClick={props.onDelete}>
              지우기
            </Button>
          )}
          <span className="nlk-spacer" />
          <Button onClick={props.onClose}>닫기</Button>
          <Button variant="primary" busy={props.busy} onClick={submit}>
            저장
          </Button>
        </>
      }
    >
      <form
        className="nlk-form"
        data-nl-editing
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!!props.problems?.length && <Banner tone="amber">{props.problems.join(", ")}</Banner>}
        {shown.map((c, i) => (
          <ColInput
            key={c.key}
            col={c}
            value={values[c.key] ?? null}
            onChange={(v) => setValues((x) => ({ ...x, [c.key]: v }))}
            onBad={(why) =>
              setBad((b) => {
                const rest = { ...b };
                delete rest[c.key];
                return why ? { ...rest, [c.key]: why } : rest;
              })
            }
            autoFocus={props.isNew && i === 0}
          />
        ))}
        {errors.length > 0 && <Banner tone="red">{errors.join(", ")}</Banner>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

/** 칸 하나의 입력 — 값은 화면 칸 모양 그대로. 못 읽는 글(시간)은 onBad 로 알린다 */
export function ColInput(props: { col: Col; value: Value; onChange: (v: Value) => void; onBad?: (why: string | null) => void; autoFocus?: boolean }) {
  const { col: c, value, onChange, autoFocus } = props;
  const label = c.required ? `${c.header} *` : c.header;
  const str = typeof value === "string" ? value : value == null ? "" : String(value);
  switch (c.kind) {
    case "select": {
      const options = c.options ?? [];
      return options.length <= 6 ? (
        <div className="nlk-field">
          <span className="nlk-field__label">{label}</span>
          <Segmented label={c.header} options={options} value={str} onChange={(v) => onChange(v || null)} allowEmpty={!c.required} />
        </div>
      ) : (
        <Field label={label}>
          <select value={str} onChange={(e) => onChange(e.target.value || null)}>
            <option value="">고르기</option>
            {[...options, ...(str && !options.some((o) => optValue(o) === str) ? [str] : [])].map((o) => (
              <option key={optValue(o)} value={optValue(o)}>
                {optLabel(o)}
              </option>
            ))}
          </select>
        </Field>
      );
    }
    case "rating":
      return (
        <div className="nlk-field">
          <span className="nlk-field__label">{label}</span>
          <Stars value={typeof value === "number" ? value : null} max={c.max} onChange={onChange} label={c.header} />
        </div>
      );
    case "check":
      return (
        <label className="nlk-check">
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} autoFocus={autoFocus} /> {c.header}
        </label>
      );
    case "list":
      return (
        <Field label={label}>
          <TagInput value={Array.isArray(value) ? value : []} onChange={onChange} {...(c.suggestions ? { suggestions: c.suggestions } : {})} />
        </Field>
      );
    case "number":
      return (
        <Field label={label} unit={c.unit}>
          <NumberInput value={typeof value === "number" ? value : null} onChange={onChange} />
        </Field>
      );
    case "duration":
      return <DurationInput col={c} label={label} value={typeof value === "number" ? value : null} onChange={onChange} {...(props.onBad ? { onBad: props.onBad } : {})} {...(autoFocus ? { autoFocus } : {})} />;
    case "doc":
    case "ref":
      return null;
    case "longtext":
      return (
        <Field label={label}>
          <Dictate>
            <textarea value={str} rows={3} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} />
          </Dictate>
        </Field>
      );
    case "secret":
      return <SecretInput label={label} value={str} onChange={(v) => onChange(v === "" ? null : v)} />;
    default: {
      const type = c.kind === "date" ? "date" : c.kind === "time" ? "time" : "text";
      const list = c.suggestions?.length ? `nlk-sug-${c.key}` : undefined;
      return (
        <Field label={label}>
          <input
            type={type}
            inputMode={c.kind === "url" ? "url" : undefined}
            placeholder={c.kind === "url" ? "https://" : undefined}
            value={str}
            list={list}
            onChange={(e) => onChange(e.target.value || null)}
            autoFocus={autoFocus}
          />
          {list && (
            <datalist id={list}>
              {c.suggestions!.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          )}
        </Field>
      );
    }
  }
}

/** 비밀 값 — 가림/보기 토글, 자동 완성 끔, 앞뒤 빈칸 그대로 */
function SecretInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label}>
      <input type={show ? "text" : "password"} value={value} autoComplete="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} />
      <Button variant="ghost" size="sm" icon={show ? "eyeOff" : "eye"} title={show ? "가리기" : "보기"} onClick={() => setShow(!show)} />
    </Field>
  );
}

/** 시간 칸 — 글(1:30:00)을 받아 초로. 못 읽으면 값은 그대로 두고 onBad */
function DurationInput(props: { col: Col; label: string; value: number | null; onChange: (v: Value) => void; onBad?: (why: string | null) => void; autoFocus?: boolean }) {
  const [text, setText] = useState(props.value == null ? "" : fmtDuration(props.value));
  const onBad = useRef(props.onBad);
  onBad.current = props.onBad;
  useEffect(() => () => onBad.current?.(null), []);
  return (
    <Field label={props.label} hint="시:분:초 또는 분:초">
      <input
        value={text}
        placeholder="0:30:00"
        autoFocus={props.autoFocus}
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const [v, why] = parseDuration(props.col.header, t);
          props.onBad?.(why);
          if (!why) props.onChange(v);
        }}
      />
    </Field>
  );
}

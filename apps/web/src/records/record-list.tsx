// 기록 목록·찾기·보기 판(U37a — 모모 nanalog/record-list.tsx 를 옮김) — 앱 화면들(독서·식사·비밀 보관함·직접 만드는 앱 …)이 같이 쓸 공통 부품.
//   RecordList: 찾기 칸 + 「확인 필요」 띠 + 줄 목록(밀어 지우기·고르기 — record-delete.tsx). 찾는 글은 matchRow(보이는 칸 글자, 비밀 값은 빼고).
//   RecordView: 있던 기록을 누르면 읽기 좋은 보기 판(빈 칸은 빠짐) → 「편집」을 눌러야 입력 칸(col-form.tsx). 새 기록은 바로 편집(ViewFirst).
// 바꾼 것: 줄 열쇠는 시트 행 번호 대신 DB 번호, select 칸은 화면 글(label)로 보이고, 사진 칸(files)·드라이브 사진 자리는 없다.
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { Sheet } from "../ui/sheet.tsx";
import { ColForm } from "./col-form.tsx";
import { fullDay, ProblemBanner, SearchBox, Stars } from "./kit.tsx";
import { fmtDuration, selectLabel, type Col, type Row, type Value, type Values } from "./model.ts";
import { Deletable } from "./record-delete.tsx";

/** 칸 값 → 보일 글(빈 값이면 null). 비밀 값은 가린다 */
export function cellText(c: Col, v: Value | undefined): string | null {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return null;
  switch (c.kind) {
    case "date":
      return fullDay(v) ?? String(v);
    case "duration":
      return typeof v === "number" ? fmtDuration(v) : String(v);
    case "check":
      return v === true ? "✓" : null;
    case "list":
      return Array.isArray(v) ? v.join(", ") : String(v);
    case "number":
      return typeof v === "number" ? `${v.toLocaleString("ko-KR")}${c.unit ? ` ${c.unit}` : ""}` : String(v);
    case "select":
      return selectLabel(c, String(v));
    case "doc":
      return "본문";
    case "ref":
      return `${String(v)}번`;
    case "secret":
      return "••••••••";
    default:
      return String(v);
  }
}

/** 찾기 — 보이는 칸의 글자에 낱말이 들었나(비밀 값·본문·잇기 칸은 찾지 않는다) */
export function matchRow(r: Row, cols: Col[], q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return cols.some((c) => {
    if (c.hidden || c.kind === "secret" || c.kind === "doc" || c.kind === "ref") return false;
    const t = cellText(c, r.values[c.key]);
    return !!t && t.toLowerCase().includes(needle);
  });
}

export function RecordList({
  rows,
  cols,
  placeholder,
  title,
  sub,
  onOpen,
  empty,
}: {
  rows: Row[];
  cols: Col[];
  placeholder: string;
  title: (r: Row) => ReactNode;
  sub?: (r: Row) => ReactNode;
  onOpen: (r: Row) => void;
  empty: ReactNode;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => rows.filter((r) => matchRow(r, cols, q)), [rows, cols, q]);
  return (
    <>
      <ProblemBanner rows={rows.filter((r) => r.problems.length)} />
      <SearchBox value={q} onChange={setQ} placeholder={placeholder} />
      {shown.length === 0 ? (
        <p className="nlr-empty">{q.trim() ? "찾는 기록이 없어요." : empty}</p>
      ) : (
        <ul className="nlr-list">
          {shown.map((r) => (
            <Deletable key={r.id} item={r} as="li">
              <button type="button" className={`nlr-row${r.problems.length ? " nlr-row--problem" : ""}`} onClick={() => onOpen(r)}>
                <span className="nlr-row__title">{title(r)}</span>
                {sub && <span className="nlr-row__sub">{sub(r)}</span>}
                {r.problems.length > 0 && <span className="nlr-row__problems">{r.problems.join(", ")}</span>}
              </button>
            </Deletable>
          ))}
        </ul>
      )}
    </>
  );
}

/** 보기 판 — 빈 칸은 빠진다. 「편집」 → 입력 판 */
export function RecordView({ title, cols, values, problems, onEdit, onClose, onDelete }: { title: string; cols: Col[]; values: Values; problems?: string[]; onEdit: () => void; onClose: () => void; onDelete?: () => void }) {
  const items = viewItems(cols, values);
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          {onDelete && <Button variant="danger-ghost" icon="trash" title="지우기" onClick={onDelete} />}
          <span className="nlk-spacer" />
          <Button onClick={onClose}>닫기</Button>
          <Button variant="primary" icon="pencil" onClick={onEdit}>
            편집
          </Button>
        </>
      }
    >
      {!!problems?.length && <p className="nlr-view__problems">{problems.join(", ")}</p>}
      <dl className="nlr-view">
        {items.map(({ c, node }) => (
          <div key={c.key} className="nlr-view__item">
            <dt>{c.header}</dt>
            <dd>{node}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}

/** 보기 판의 칸들(빈 칸·숨긴 칸·본문 칸은 빠짐) — 시험이 바로 본다(Sheet 는 dialog 라 정적 그림엔 열린 내용이 없다) */
export function viewItems(cols: Col[], values: Values): { c: Col; node: ReactNode }[] {
  return cols
    .filter((c) => !c.hidden && c.kind !== "doc")
    .flatMap((c) => {
      const v = values[c.key];
      if (c.kind === "rating" && typeof v === "number") return [{ c, node: (<Stars value={v} max={c.max} label={c.header} />) as ReactNode }];
      const t = cellText(c, v);
      return t ? [{ c, node: t as ReactNode }] : [];
    });
}

/** 있던 기록은 보기 판 먼저, 「편집」을 누르면 입력 판. 새 기록(row 없음)은 바로 입력 판 */
export function ViewFirst(props: { noun: string; cols: Col[]; row: Row | null; initial: Values; busy: boolean; onClose: () => void; onSave: (v: Values) => void; onDelete?: () => void }) {
  const [edit, setEdit] = useState(!props.row);
  const { row } = props;
  if (row && !edit)
    return <RecordView title={props.noun} cols={props.cols} values={row.values} problems={row.problems} onEdit={() => setEdit(true)} onClose={props.onClose} {...(props.onDelete ? { onDelete: props.onDelete } : {})} />;
  return (
    <ColForm
      title={row ? `${props.noun} 고치기` : `새 ${props.noun}`}
      cols={props.cols}
      initial={row ? row.values : props.initial}
      isNew={!row}
      busy={props.busy}
      {...(row?.problems.length ? { problems: row.problems } : {})}
      onClose={props.onClose}
      onSave={props.onSave}
      {...(props.onDelete ? { onDelete: props.onDelete } : {})}
    />
  );
}

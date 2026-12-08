// 독서 화면(U38 — 모모 nanalog/reading/reading-app.tsx 를 OTTO API 로 다시 짬). #/records/reading.
// 책 한 권 = 기록 한 줄. 상태 칩으로 거르고(칩마다 개수) 제목·저자로 찾고, 누르면 보기 판 → 「편집」. 저장은 바뀐 칸만 PATCH, 밀어 지우기는 6초 되돌리기.
// 모모와 다른 점: 시트 찾기·만들기 흐름이 없다(글은 /api/records/reading 한 곳), 상태는 영어 코드(reading·done …).
import { useMemo, useState } from "react";
import { AuthError } from "../../api.ts";
import { Button } from "../../ui/button.tsx";
import { Banner } from "../../ui/notice.tsx";
import { Tabs } from "../../design/legacy/legacy-ui.tsx";
import { toast } from "../../ui/toast.tsx";
import { saveForm, useAppDelete, useAppRows } from "../app-flow.ts";
import { Busy, errText, Fab, PageHead, SearchBox, SheetActions, Stars, useReloadOnReturn } from "../kit.tsx";
import { colsOf, initialValues, localToday, type Row, type Values } from "../model.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import { ViewFirst } from "../record-list.tsx";
import type { AppScreenProps } from "../space.tsx";
import { filterBooks, finishedIn, numOf, period, sortBooks, statusCounts, STATUS_LABEL, STATUS_ORDER, str } from "./reading-model.ts";
import "./reading.css";

/** 책 목록 몸(상태 없음 — 시험이 그대로 그린다) */
export function BookList({ rows, onOpen, emptyText }: { rows: Row[]; onOpen: (r: Row) => void; emptyText: string }) {
  if (rows.length === 0) return <p className="nlr-empty">{emptyText}</p>;
  return (
    <ul className="nlrd-grid">
      {rows.map((r) => {
        const rating = numOf(r, "rating");
        const status = str(r, "status");
        const when = period(str(r, "started"), str(r, "finished"));
        return (
          <Deletable key={r.id} item={r} as="li">
            <button type="button" className="nlrd-card" onClick={() => onOpen(r)}>
              <span className="nlrd-title">{str(r, "title") || "(제목 없음)"}</span>
              {str(r, "author") && <span className="nlrd-soft">{str(r, "author")}</span>}
              <span className="nlrd-meta">
                {status && <span className="nlk-chip">{STATUS_LABEL[status] ?? status}</span>}
                {when && <span className="nlrd-soft">{when}</span>}
              </span>
              {rating != null && <Stars value={rating} label="별점" />}
              {str(r, "note") && <span className="nlrd-note">{str(r, "note")}</span>}
            </button>
          </Deletable>
        );
      })}
    </ul>
  );
}

export default function ReadingApp({ app, info, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const { rows, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "책", "권", reload);
  useReloadOnReturn(reload);
  const all = del.shown(rows ?? []);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const counts = useMemo(() => statusCounts(all), [all]);
  const shown = useMemo(() => sortBooks(filterBooks(all, status, q)), [all, status, q]);
  const today = localToday();
  // 목록 밖 상태(가져온 옛 값)도 칩으로
  const statuses = [...STATUS_ORDER, ...Object.keys(counts).filter((s) => !STATUS_ORDER.includes(s))];

  const save = async (v: Values) => {
    if (!open) return;
    setSaving(true);
    try {
      const why = await saveForm(info, open.row, v, cols);
      if (why) return void toast("저장하지 못했어요", { body: why, tone: "error" });
      setOpen(null);
      await reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DeleteScope del={del}>
      <PageHead
        title={app.name}
        icon={app.icon}
        sub={rows ? `올해 완독 ${finishedIn(all, today.slice(0, 4))}권, 전체 ${all.length.toLocaleString("ko-KR")}권` : undefined}
        actions={
          <>
            {all.length > 0 && <SelectButton del={del} />}
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => setOpen({ row: null })}>
              책 추가
            </Button>
            <SheetActions onReload={reload} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        {error && <Banner tone="red">{error}</Banner>}
        <Tabs
          mode="filter"
          className="nlb-tabs"
          label="상태로 거르기"
          items={[{ id: "", label: "전체", n: all.length }, ...statuses.map((s) => ({ id: s, label: STATUS_LABEL[s] ?? s, n: counts[s] ?? 0 }))]}
          value={status}
          onChange={setStatus}
        />
        <SearchBox value={q} onChange={setQ} placeholder="제목·저자로 찾기" />
        {rows === null && !error ? <Busy label="독서 기록을 읽는 중" /> : <BookList rows={shown} onOpen={(r) => setOpen({ row: r })} emptyText={q.trim() ? "찾는 책이 없어요." : all.length ? "이 상태의 책이 없어요." : "아직 적은 책이 없어요."} />}
      </div>
      <Fab label="책 추가" onClick={() => setOpen({ row: null })} />
      {open && (
        <ViewFirst
          noun="책"
          cols={cols}
          row={open.row}
          initial={initialValues(info, today)}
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
    </DeleteScope>
  );
}

// 메모 화면(U37b — 모모 nanalog/memo-app.tsx 를 OTTO API 로 다시 짬). 주소: #/records/memo(카드) · /new(새 메모) · /e/<번호>(한 장).
// 목록·본문 모두 /api/records/memo 한 곳 — 본문은 DB 마크다운(bodyMd)이라 카드 미리보기도 목록 응답에서 바로 만든다(구글 문서를 따로 받지 않음).
// 저장은 DocEntry(doc-save.ts: 새 메모 POST, 있던 메모는 바뀐 칸만 PATCH). 고정 먼저·최신순·찾기·라벨 거르기·밀어 지우기(6초 되돌리기).
import { useMemo, useState } from "react";
import { Button } from "../../ui/button.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Banner } from "../../ui/notice.tsx";
import { tabPathHash } from "../../nav.ts";
import { useAppDelete, useAppRows } from "../app-flow.ts";
import { DocEntry } from "../doc-entry.tsx";
import { Busy, Fab, Field, fullDay, localToday, PageHead, SearchBox, SheetActions, TagInput } from "../kit.tsx";
import { colsOf, type Row } from "../model.ts";
import { previewLines } from "../preview.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import type { AppScreenProps } from "../space.tsx";
import { forgetDoc, useDocBlocks } from "../use-doc-blocks.ts";
import { cardColor, filterMemos, labelsOf, list, MEMO_COLOR_CODES, splitPinned, str } from "./memo-model.ts";

const go = (...parts: string[]) => {
  location.hash = tabPathHash("records", "memo", ...parts);
};
const COLOR_NAME: Record<string, string> = { yellow: "노랑", green: "초록", blue: "파랑", purple: "보라", red: "빨강", gray: "회색" };

export default function MemoApp({ app, info, path, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const { rows: all, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "메모", "개", reload);
  const rows = del.shown(all ?? []);
  const labels = useMemo(() => labelsOf(rows), [rows]);
  /** 방금 새로 저장한 메모(그 주소로 다시 열 때 「저장했어요」) */
  const [justSaved, setJustSaved] = useState<string | null>(null);

  const close = (changed: boolean) => {
    const md = path[0] === "e" ? str(rows.find((r) => r.id === path[1]) ?? ({ values: {} } as Row), "bodyMd") : "";
    if (changed && md) forgetDoc(md);
    go();
    if (changed) void reload();
  };

  if (path[0] === "new" || path[0] === "e") {
    if (all === null && !error) return <Busy label="메모를 읽는 중" />;
    const row = path[0] === "e" ? (rows.find((r) => r.id === path[1]) ?? null) : null;
    if (path[0] === "e" && !row)
      return (
        <>
          <PageHead title="메모" back={{ label: "목록", onClick: () => go() }} />
          <div className="nls__pad">
            <Banner tone="amber" action={<Button size="sm" onClick={() => go()}>목록으로</Button>}>
              {error ?? "그 메모를 찾을 수 없어요 — 지워졌거나 주소가 바뀌었을 수 있어요."}
            </Banner>
          </div>
        </>
      );
    const today = localToday();
    return (
      <DeleteScope del={del}>
        <DocEntry
          key={row?.id ?? "new"}
          app="memo"
          cols={cols}
          docKey="bodyMd"
          row={row}
          initial={() => ({ title: null, tags: [], color: null, pinned: false, date: today })}
          noun="메모"
          draftPrefix="otto-record-memo-draft"
          validate={() => []}
          note={row && justSaved === row.id ? "저장했어요." : null}
          onSaved={(id, isNew) => {
            if (!isNew) return;
            // 새 메모는 그 번호 주소로 다시 연다(목록을 다시 읽은 뒤)
            setJustSaved(id);
            void reload().then(() => go("e", id));
          }}
          onClose={close}
          {...(row
            ? {
                onRemove: () => {
                  go();
                  del.remove([row]);
                },
              }
            : {})}
          viewMeta={(v) => ({
            title: String(v.title ?? "").trim() || "제목 없는 메모",
            line: [fullDay(v.date), v.pinned === true && "고정됨"],
            tags: (v.tags as string[] | null) ?? [],
            tint: v.color ? cardColor(String(v.color)) : undefined,
          })}
          renderMeta={(v, set) => {
            const color = v.color ? String(v.color) : "";
            const pinned = v.pinned === true;
            return (
              <>
                <input className="nlk-title-input" value={String(v.title ?? "")} placeholder="제목" aria-label="제목" onChange={(e) => set("title", e.target.value)} />
                <div className="nlmm-meta">
                  <span className="nlmm-swatches" role="radiogroup" aria-label="색">
                    {["", ...MEMO_COLOR_CODES].map((c) => (
                      <button key={c || "none"} type="button" role="radio" aria-checked={color === c} aria-label={c ? (COLOR_NAME[c] ?? c) : "기본"} title={c ? (COLOR_NAME[c] ?? c) : "기본"} className={`nlmm-swatch${color === c ? " nlmm-swatch--on" : ""}`} style={{ background: cardColor(c) }} onClick={() => set("color", c || null)}>
                        {color === c && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </span>
                  <Button variant={pinned ? "primary" : "secondary"} icon="pin" aria-pressed={pinned} onClick={() => set("pinned", !pinned)}>
                    {pinned ? "고정됨" : "고정"}
                  </Button>
                </div>
                <div className="nlk-grid">
                  <Field label="라벨">
                    <TagInput value={(v.tags as string[] | null) ?? []} onChange={(x) => set("tags", x)} suggestions={labels} placeholder="할 일, 아이디어" />
                  </Field>
                  <Field label="날짜">
                    <input type="date" value={String(v.date ?? "")} onChange={(e) => set("date", e.target.value || null)} />
                  </Field>
                </div>
              </>
            );
          }}
        />
      </DeleteScope>
    );
  }

  return (
    <DeleteScope del={del}>
      <PageHead
        title="메모"
        icon={app.icon}
        sub={all ? `${rows.length.toLocaleString("ko-KR")}개의 메모` : undefined}
        actions={
          <>
            {rows.length > 0 && <SelectButton del={del} />}
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => go("new")}>
              새 메모
            </Button>
            <SheetActions onReload={reload} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        {error && <Banner tone="red">{error}</Banner>}
        {all === null && !error ? <Busy label="메모를 읽는 중" /> : <MemoBoard rows={rows} labels={labels} />}
      </div>
      <Fab onClick={() => go("new")} label="새 메모" />
    </DeleteScope>
  );
}

/** 메모 카드 판 — 찾기 · 라벨 거르기 · 고정됨/다른 메모(상태는 찾기·라벨뿐이라 시험이 그대로 그린다) */
export function MemoBoard({ rows, labels, q: q0 = "", label: label0 = null }: { rows: Row[]; labels: string[]; q?: string; label?: string | null }) {
  const [q, setQ] = useState(q0);
  const [label, setLabel] = useState<string | null>(label0);
  const { pinned, others } = useMemo(() => splitPinned(filterMemos(rows, q, label)), [rows, q, label]);
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="제목·내용·라벨로 찾기" />
      {labels.length > 0 && (
        <div className="ui-chips nlmm-labels" role="group" aria-label="라벨로 거르기">
          {labels.map((t) => (
            <button key={t} type="button" className="ui-chip" aria-pressed={label === t} onClick={() => setLabel(label === t ? null : t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {pinned.length + others.length === 0 ? (
        <p className="nlr-empty">{q.trim() || label ? "찾는 메모가 없어요." : "아직 메모가 없어요 — 떠오른 걸 그냥 적어 보세요."}</p>
      ) : (
        <>
          {pinned.length > 0 && (
            <>
              <h3 className="nlmm-group">
                고정됨 <span>{pinned.length}개</span>
              </h3>
              <MemoGrid rows={pinned} />
            </>
          )}
          {others.length > 0 && (
            <>
              {pinned.length > 0 && (
                <h3 className="nlmm-group">
                  다른 메모 <span>{others.length}개</span>
                </h3>
              )}
              <MemoGrid rows={others} />
            </>
          )}
        </>
      )}
    </>
  );
}

const MemoGrid = ({ rows }: { rows: Row[] }) => (
  <div className="nlmm-grid">
    {rows.map((r) => (
      <Deletable key={r.id} item={r}>
        <MemoCard row={r} />
      </Deletable>
    ))}
  </div>
);

function MemoCard({ row }: { row: Row }) {
  const [ref, blocks] = useDocBlocks<HTMLAnchorElement>(str(row, "bodyMd") || null);
  const lines = useMemo(() => previewLines(blocks), [blocks]);
  const title = str(row, "title");
  const tags = list(row, "tags");
  const color = str(row, "color");
  return (
    <a ref={ref} className={`nlmm-card${color ? " nlmm-card--tint" : ""}`} style={{ background: cardColor(color) }} href={tabPathHash("records", "memo", "e", row.id)}>
      {title && <h4 className="nlmm-card__title">{title}</h4>}
      {lines.length > 0 && <p className="nlmm-card__body">{lines.join("\n")}</p>}
      {!title && lines.length === 0 && <p className="nlmm-card__blank">빈 메모</p>}
      {tags.length > 0 && (
        <span className="nlmm-card__labels">
          {tags.map((t) => (
            <span key={t} className="nlk-chip">
              {t}
            </span>
          ))}
        </span>
      )}
    </a>
  );
}

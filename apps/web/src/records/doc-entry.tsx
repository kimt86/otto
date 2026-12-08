// 본문이 있는 기록 한 편(U37a — 모모 nanalog/doc-entry.tsx 를 옮김): 메모·일기·여행·직접 만드는 앱의 본문 칸.
// 위는 기록 한 줄의 칸들, 아래는 본문(마크다운 → 블록 — doc-blocks.ts). 저장은 doc-save.ts(새 기록 POST, 있던 기록은 바뀐 칸만 PATCH).
// 있던 기록은 보기로 열고(「편집」을 눌러야 칸과 글상자), 새 기록은 바로 편집. 저장하면 보기로, 고친 게 있으면 「취소」→「고친 것 버리기」 두 번.
// 저장 안 한 글은 이 브라우저에 작업 사본(<draftPrefix>:<기록 번호|new> — base 까지 함께)으로 남아 다음에 「이어 쓰기 / 버리기」, 창을 닫으려 하면 묻는다.
// 바꾼 것: 본문은 구글 문서를 받지 않고 기록의 마크다운 칸을 바로 읽는다(받는 중 단계 없음), 「구글 문서에서 열기」·문서 충돌 고르기는 없다,
// 사진 넣기는 사진 API(POST /api/photos)에 올리고 본문에 ![](/api/photos/<번호>/file) 로 둔다(기록에 붙이기 — record_kind·record_id — 는 U39 가 정한다).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { Banner } from "../ui/notice.tsx";
import { saveDocEntry } from "./doc-save.ts";
import { fromMarkdown, textBlock, toMarkdown, type Block } from "./doc-blocks.ts";
import { Editor, fromItems, toItems, type Item } from "./editor.tsx";
import { Busy, Chips, errText, PageHead } from "./kit.tsx";
import type { Col, Row, Value, Values } from "./model.ts";
import { photoUrl, recordsApi } from "./records-api.ts";
import { Viewer } from "./viewer.tsx";

export interface ViewMeta {
  title: string;
  /** 한 줄(날짜·장소 …) — 빈 것은 빠진다 */
  line: (string | null | undefined | false)[];
  tags?: string[];
  /** 보기 바탕색(메모 색) */
  tint?: string | undefined;
  media?: ReactNode;
}

export interface DocEntryProps {
  app: string;
  cols: Col[];
  docKey: string;
  row: Row | null;
  initial: () => Values;
  noun: string;
  draftPrefix: string;
  validate: (v: Values) => string[];
  renderMeta: (v: Values, set: (k: string, val: Value) => void) => ReactNode;
  viewMeta: (v: Values) => ViewMeta;
  /** 처음 띄울 알림(새 기록을 저장하고 그 기록 주소로 다시 열 때 「저장했어요」) */
  note?: string | null;
  onSaved?: (rowId: string, isNew: boolean) => void;
  onClose: (changed: boolean) => void;
  /** 있던 기록을 지운다 — 목록으로 돌아가 되돌리기를 띄운다 */
  onRemove?: () => void;
}

const sameMeta = (a: Values, b: Values) => JSON.stringify(a) === JSON.stringify(b);

export interface Draft {
  /** 열 때의 본문 마크다운 */
  base: string;
  /** 고친 본문 마크다운 */
  mine: string;
  meta: Values;
  at: string;
}
export const readDraft = (key: string): Draft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? "null") as Draft | null;
    return d && typeof d.base === "string" && typeof d.mine === "string" ? d : null;
  } catch {
    return null;
  }
};
export const writeDraft = (key: string, d: Draft | null) => {
  try {
    if (d) localStorage.setItem(key, JSON.stringify(d));
    else localStorage.removeItem(key);
  } catch {
    /* 저장 공간이 없어도 편집은 된다 */
  }
};
// 방금 고른 사진의 미리보기(blob:)는 다음 방문에 죽는다 — 사본엔 올린 주소로 둔다
const forDraft = (bs: Block[]) => bs.map((b) => (b.kind === "image" && b.upload ? { ...b, src: photoUrl(b.upload) } : b));

export function DocEntry(props: DocEntryProps) {
  const { row, docKey } = props;
  const metaOf = (r: Row): Values => {
    const v = { ...r.values };
    delete v[docKey];
    return v;
  };
  const rowMd = typeof row?.values[docKey] === "string" ? (row.values[docKey] as string) : "";
  const [meta, setMeta] = useState<Values>(row ? metaOf(row) : props.initial());
  const [savedMeta, setSavedMeta] = useState<Values | null>(row ? metaOf(row) : null);
  const [rowId, setRowId] = useState<string | null>(row?.id || null);
  /** 마지막으로 읽은·저장한 본문(바뀐 칸만 쓰려고) */
  const [base, setBase] = useState<string>(rowMd);
  // 새 기록은 빈 문단 하나에서 시작한다(편집기가 채우는 빈 칸을 「고침」으로 보지 않게 — 마크다운으로는 같은 "")
  const [items, setItems] = useState<Item[]>(() => toItems(row ? fromMarkdown(rowMd) : [textBlock()]));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(props.note ?? null);
  const [changed, setChanged] = useState(false);
  const [editing, setEditing] = useState(!row);
  const [discard, setDiscard] = useState(false);
  const draftKey = (id: string | null) => `${props.draftPrefix}:${id ?? "new"}`;

  // 기록이 바뀌면 다시 — 저장 안 한 작업 사본이 있으면 띄운다
  useEffect(() => {
    setBase(rowMd);
    setItems(toItems(row ? fromMarkdown(rowMd) : [textBlock()]));
    const d = readDraft(draftKey(row?.id || null));
    if (d && (d.base !== d.mine || !sameMeta(d.meta, row ? metaOf(row) : d.meta))) setDraft(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 기록이 바뀔 때만
  }, [row?.id, rowMd]);

  const mine = useMemo(() => fromItems(items), [items]);
  const mineMd = useMemo(() => toMarkdown(mine), [mine]);
  const dirty = mineMd !== base || !savedMeta || !sameMeta(meta, savedMeta);

  // 고칠 때마다 작업 사본을 남긴다
  useEffect(() => {
    if (draft) return;
    writeDraft(draftKey(rowId), dirty ? { base, mine: toMarkdown(forDraft(mine)), meta, at: new Date().toISOString() } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, mine, meta, dirty, draft, rowId]);

  // 저장 안 한 채 창을 닫으려 하면 묻는다
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run("저장하는 중", async () => {
      const errs = props.validate(meta);
      if (errs.length) throw new Error(errs.join(", "));
      const r = await saveDocEntry({ app: props.app, cols: props.cols, docKey, rowId, base, mine, meta, savedMeta });
      if (r.isNew) writeDraft(draftKey(null), null);
      setRowId(r.rowId);
      setSavedMeta(meta);
      setBase(r.md);
      setItems(toItems(r.fresh));
      setChanged(true);
      setEditing(false);
      setNote("저장했어요.");
      props.onSaved?.(r.rowId, r.isNew);
    });

  const addPhoto = (f: File, after: string | null) =>
    run("사진 올리는 중", async () => {
      const id = await recordsApi.uploadPhoto(f);
      const block: Block = { kind: "image", src: photoUrl(id), alt: "", upload: id };
      setItems((cur) => {
        const at = after ? cur.findIndex((i) => i.key === after) + 1 : cur.length;
        const out = [...cur];
        out.splice(at || cur.length, 0, ...toItems([block]));
        return out;
      });
    });

  const set = (k: string, v: Value) => setMeta((m) => ({ ...m, [k]: v }));
  const toEdit = () => {
    setNote(null);
    setEditing(true);
  };
  // 보기로 돌아가기 — 고친 게 있으면 한 번 더 눌러야 버린다
  const toView = () => {
    if (dirty && !discard) return setDiscard(true);
    if (dirty) {
      setItems(toItems(fromMarkdown(base)));
      if (savedMeta) setMeta(savedMeta);
      writeDraft(draftKey(rowId), null);
    }
    setDiscard(false);
    setError(null);
    setEditing(false);
  };
  const shown = props.viewMeta(meta);

  return (
    <div className="nlde">
      <PageHead
        back={{ label: "목록", onClick: () => props.onClose(changed) }}
        title={editing ? (rowId ? `${props.noun} 고치기` : `새 ${props.noun}`) : props.noun}
        actions={
          <>
            {!editing && rowId && props.onRemove && <Button variant="danger-ghost" icon="trash" title={`이 ${props.noun} 지우기`} disabled={!!busy} onClick={props.onRemove} />}
            {!editing ? (
              <Button variant="primary" icon="pencil" disabled={!!busy} onClick={toEdit}>
                편집
              </Button>
            ) : (
              <>
                {rowId && (
                  <Button variant={discard ? "danger" : "ghost"} disabled={!!busy} onClick={toView} onBlur={() => setDiscard(false)}>
                    {discard ? "고친 것 버리기" : dirty ? "취소" : "보기"}
                  </Button>
                )}
                <Button variant="primary" busy={busy === "저장하는 중"} disabled={!!busy || !dirty || !!draft} onClick={() => void save()}>
                  {dirty ? "저장" : "저장됨"}
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="nlde__body">
        {error && <Banner tone="red">{error}</Banner>}
        {note && <Banner tone="green">{note}</Banner>}
        <Busy label={busy} />
        {draft && (
          <Banner
            tone="amber"
            action={
              <span className="nlk-row">
                <Button
                  size="sm"
                  onClick={() => {
                    setBase(draft.base);
                    setItems(toItems(fromMarkdown(draft.mine)));
                    setMeta(draft.meta);
                    setDraft(null);
                    setEditing(true);
                  }}
                >
                  이어 쓰기
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    writeDraft(draftKey(rowId), null);
                    setDraft(null);
                  }}
                >
                  버리기
                </Button>
              </span>
            }
          >
            이 브라우저에 저장하지 않은 글이 있어요({new Date(draft.at).toLocaleString("ko-KR")}).
          </Banner>
        )}
        {editing ? (
          <div className="nlde__edit" data-nl-editing>
            <section className="nlde__meta">{props.renderMeta(meta, set)}</section>
            <section className="nlde__doc">
              <Editor items={items} onChange={setItems} onAddPhoto={(f, after) => void addPhoto(f, after)} disabled={!!busy || !!draft} />
            </section>
          </div>
        ) : (
          <article className={`nlde__read${shown.tint ? " nlde__read--tint" : ""}`} style={shown.tint ? { background: shown.tint } : undefined}>
            <header className="nlde__readhead">
              <h2 className="nlde__title">{shown.title}</h2>
              {shown.line.some(Boolean) && <p className="nlde__line">{shown.line.filter(Boolean).join(", ")}</p>}
              {!!shown.tags?.length && <Chips values={shown.tags} />}
            </header>
            {shown.media}
            <Viewer
              blocks={mine}
              empty={
                <>
                  본문이 없어요 — <b>편집</b>을 눌러 적어 보세요.
                </>
              }
            />
          </article>
        )}
      </div>
    </div>
  );
}

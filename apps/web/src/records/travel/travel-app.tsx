// 여행 화면(U38 — 모모 nanalog/travel/travel-app.tsx 를 OTTO API 로 다시 짬). 주소: #/records/travel(목록) · /new(새 여행) · /e/<번호>(한 여행).
// 목록·본문 모두 /api/records/travel 한 곳 — 본문은 DB 마크다운(bodyMd)이라 구글 문서를 따로 받지 않는다. 한 여행 화면은 공통 DocEntry(고칠 땐 바뀐 칸만 PATCH).
// 모모와 다른 점: 시트·드라이브 폴더 안내(FileGate)가 없고, 칸 이름이 OTTO 레지스트리(startDate·endDate·place·bodyMd)다.
import { useMemo, useState } from "react";
import { Button } from "../../ui/button.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Banner } from "../../ui/notice.tsx";
import { tabPathHash } from "../../nav.ts";
import { useAppDelete, useAppRows } from "../app-flow.ts";
import { DocEntry } from "../doc-entry.tsx";
import { Busy, Fab, Field, localToday, PageHead, SearchBox, SheetActions, TagInput } from "../kit.tsx";
import { colsOf, type Row } from "../model.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import type { AppScreenProps } from "../space.tsx";
import { forgetDoc } from "../use-doc-blocks.ts";
import { durationLabel, filterTrips, groupByYear, list, rangeLabel, str, tagsOf, validateTrip } from "./travel-model.ts";
import "./travel.css";

const go = (...parts: string[]) => {
  location.hash = tabPathHash("records", "travel", ...parts);
};
const date = (r: Row, k: string) => (r.values[k] as string | null | undefined) ?? null;

export default function TravelApp({ app, info, path, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const { rows: all, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "여행", "개", reload);
  const rows = del.shown(all ?? []);
  const tags = useMemo(() => tagsOf(rows), [rows]);
  /** 방금 새로 저장한 여행(그 주소로 다시 열 때 「저장했어요」) */
  const [justSaved, setJustSaved] = useState<string | null>(null);

  const close = (changed: boolean) => {
    const md = path[0] === "e" ? str(rows.find((r) => r.id === path[1]) ?? ({ values: {} } as Row), "bodyMd") : "";
    if (changed && md) forgetDoc(md);
    go();
    if (changed) void reload();
  };

  if (path[0] === "new" || path[0] === "e") {
    if (all === null && !error) return <Busy label="여행을 읽는 중" />;
    const row = path[0] === "e" ? (rows.find((r) => r.id === path[1]) ?? null) : null;
    if (path[0] === "e" && !row)
      return (
        <>
          <PageHead title="여행" back={{ label: "목록", onClick: () => go() }} />
          <div className="nls__pad">
            <Banner tone="amber" action={<Button size="sm" onClick={() => go()}>목록으로</Button>}>
              {error ?? "그 여행을 찾을 수 없어요 — 지워졌거나 주소가 바뀌었을 수 있어요."}
            </Banner>
          </div>
        </>
      );
    return (
      <DeleteScope del={del}>
        <DocEntry
          key={row?.id ?? "new"}
          app="travel"
          cols={cols}
          docKey="bodyMd"
          row={row}
          initial={() => ({ title: "", startDate: localToday(), endDate: null, place: "", tags: [], note: "" })}
          noun="여행"
          draftPrefix="otto-record-travel-draft"
          validate={validateTrip}
          note={row && justSaved === row.id ? "저장했어요." : null}
          onSaved={(id, isNew) => {
            if (!isNew) return;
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
            title: String(v.title ?? "").trim() || "여행",
            line: [rangeLabel((v.startDate as string) || null, (v.endDate as string) || null), String(v.place ?? ""), String(v.note ?? "")],
            tags: (v.tags as string[] | null) ?? [],
          })}
          renderMeta={(v, set) => {
            const start = String(v.startDate ?? "");
            const end = String(v.endDate ?? "");
            const hint = start ? (durationLabel(start, end || null) ?? (end ? "종료일이 시작일보다 앞이에요" : undefined)) : undefined;
            return (
              <>
                <input className="nlk-title-input" value={String(v.title ?? "")} placeholder="어디로 다녀왔나요" aria-label="여행" onChange={(e) => set("title", e.target.value)} />
                <div className="nlk-grid">
                  <Field label="시작일">
                    <input type="date" value={start} onChange={(e) => set("startDate", e.target.value || null)} />
                  </Field>
                  <Field label="종료일" {...(hint ? { hint } : {})}>
                    <input type="date" value={end} min={start || undefined} onChange={(e) => set("endDate", e.target.value || null)} />
                  </Field>
                </div>
                <Field label="장소">
                  <input value={String(v.place ?? "")} onChange={(e) => set("place", e.target.value)} placeholder="제주, 도쿄 …" />
                </Field>
                <Field label="태그">
                  <TagInput value={(v.tags as string[] | null) ?? []} onChange={(x) => set("tags", x)} suggestions={tags} placeholder="가족, 바다" />
                </Field>
                <Field label="비고">
                  <input value={String(v.note ?? "")} onChange={(e) => set("note", e.target.value)} placeholder="함께 간 사람, 숙소 …" />
                </Field>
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
        title={app.name}
        icon={app.icon}
        sub={all ? `${rows.length.toLocaleString("ko-KR")}개의 여행` : undefined}
        actions={
          <>
            {rows.length > 0 && <SelectButton del={del} />}
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => go("new")}>
              새 여행
            </Button>
            <SheetActions onReload={reload} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        {error && <Banner tone="red">{error}</Banner>}
        {all === null && !error ? <Busy label="여행을 읽는 중" /> : <TripList rows={rows} tags={tags} />}
      </div>
      <Fab onClick={() => go("new")} label="새 여행" />
    </DeleteScope>
  );
}

/** 여행 목록 — 찾기 · 태그 거르기 · 연도 묶음(상태는 찾기·태그뿐이라 시험이 그대로 그린다) */
export function TripList({ rows, tags, q: q0 = "", tag: tag0 = null }: { rows: Row[]; tags: string[]; q?: string; tag?: string | null }) {
  const [q, setQ] = useState(q0);
  const [tag, setTag] = useState<string | null>(tag0);
  const groups = useMemo(() => groupByYear(filterTrips(rows, q, tag)), [rows, q, tag]);
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="여행·장소·태그·비고로 찾기" />
      {tags.length > 0 && (
        <div className="nltr-tags" role="group" aria-label="태그로 거르기">
          {tags.map((t) => (
            <button key={t} type="button" className={`nltr-tag${tag === t ? " nltr-tag--on" : ""}`} aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>
              #{t}
            </button>
          ))}
        </div>
      )}
      {groups.length === 0 ? (
        <p className="nlr-empty">{q.trim() || tag ? "찾는 여행이 없어요." : "아직 여행이 없어요 — 다녀온 곳을 하나 적어 보세요."}</p>
      ) : (
        groups.map(([y, rs]) => (
          <section key={y} className="nltr-year" aria-label={y === "날짜 없음" ? y : `${y}년`}>
            <h3 className="nltr-group">
              {y === "날짜 없음" ? y : `${y}년`} <span>{rs.length}개</span>
            </h3>
            <ul className="nltr-list">
              {rs.map((r) => (
                <Deletable key={r.id} item={r} as="li">
                  <a className="nltr-row" href={tabPathHash("records", "travel", "e", r.id)}>
                    <span className="nltr-row__lead" aria-hidden="true">
                      <Icon name="plane" size={18} />
                    </span>
                    <span className="nltr-row__main">
                      <span className="nltr-row__title">{str(r, "title") || "(이름 없는 여행)"}</span>
                      <span className="nltr-row__range">{[rangeLabel(date(r, "startDate"), date(r, "endDate")), str(r, "place")].filter(Boolean).join(", ")}</span>
                      {(list(r, "tags").length > 0 || str(r, "note")) && (
                        <span className="nltr-row__extra">
                          {list(r, "tags").map((t) => (
                            <span key={t} className="nlk-chip">
                              #{t}
                            </span>
                          ))}
                          {str(r, "note") && <span className="nltr-row__note">{str(r, "note")}</span>}
                        </span>
                      )}
                    </span>
                    <Icon name="chevronRight" size={16} className="nltr-row__go" />
                  </a>
                </Deletable>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

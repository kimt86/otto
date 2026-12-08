// 코드 메뉴 「아티팩트」 칸 #/workshop/drafts(2026-11-02 — 원격에서 맥 화면을 못 보니 다른 세션이 만든 시안을 앱에서 보게.
// 11-03 「시안 → 자료로 이름 바꾸고 프로젝트별로 묶어」, 11-09 「자료 → 아티팩트」 — 주소는 그대로). 올리기는 이 맥의 세션이 scripts/draft.mjs 로(core 는 읽기만).
// 목록 = 프로젝트(올린 세션의 저장소)별 묶음 — 새로 고친 묶음 먼저, 묶음 안도 새로 고친 것 먼저, 프로젝트 없는 옛 것은 맨 끝 「그 밖」.
// 아티팩트 하나 = 판 고르기 + 파일(그림·영상·HTML·PDF·글).
// 11-09 빨리 뜨게(「너무 오래 걸려, 영상도 재생 버튼만 띡」): core 미리보기판(draft-previews.ts)이 있으면 목록 표지는 작은 그림(영상은 첫 장면),
// 본문 그림은 가벼운 판(누르면 원본), 영상은 포스터·길이·크기를 먼저 보이고 moov 를 앞으로 옮긴 판으로 재생. 받기는 늘 원본.
// HTML·SVG·글은 남이 만든 내용이라 sandbox iframe(allow-same-origin 없음 — 불투명 출처)으로만 띄운다. core 응답에도 CSP sandbox 가 붙는다.
import { useEffect, useState, type ReactNode } from "react";
import { api, AuthError, draftFileUrl, NotFoundError, type Draft, type DraftFile, type DraftSummary } from "../api.ts";
import { Empty, Icon, Skeleton } from "../ui/index.ts";
import { ago } from "../sessions.tsx";
import "./drafts.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** sandbox iframe 허용: 스크립트는 돌되 OTTO 출처·최상위 이동·sandbox 밖 창은 안 됨(allow-same-origin·allow-top-navigation·allow-popups-to-escape-sandbox 없음) */
export const DRAFT_IFRAME_SANDBOX = "allow-scripts allow-popups allow-forms allow-modals allow-downloads";
const sizeText = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
/** 영상 길이: 3:22 · 1:02:05 */
export const durText = (sec: number) => {
  const s = Math.round(sec);
  const hms = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  return hms[0] ? `${hms[0]}:${String(hms[1]).padStart(2, "0")}:${String(hms[2]).padStart(2, "0")}` : `${hms[1]}:${String(hms[2]).padStart(2, "0")}`;
};

export function DraftsPane({ draftId, refreshKey, now, onError }: { draftId: string | null; refreshKey: number; now: number; onError: (e: unknown) => void }) {
  return <div className="ccd">{draftId ? <DraftPage key={draftId} id={draftId} refreshKey={refreshKey} now={now} onError={onError} /> : <DraftList refreshKey={refreshKey} now={now} onError={onError} />}</div>;
}

function DraftList({ refreshKey, now, onError }: { refreshKey: number; now: number; onError: (e: unknown) => void }) {
  const [list, setList] = useState<DraftSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .drafts()
      .then((r) => {
        if (!alive) return;
        setList(r.drafts);
        setFailed(null);
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        else setFailed(e instanceof NotFoundError ? "OTTO 서버가 아직 옛 버전입니다" : errText(e));
      });
    return () => {
      alive = false;
    };
  }, [refreshKey, onError]);
  if (failed && !list)
    return (
      <Empty icon="alert" title="아티팩트를 못 불러왔습니다">
        {failed}
      </Empty>
    );
  if (!list) return <Skeleton height={180} label="아티팩트 불러오는 중" />;
  return <DraftListBody list={list} now={now} />;
}

/** 목록 그리기(서버 렌더 시험이 바로 부른다) */
export function DraftListBody({ list, now }: { list: DraftSummary[]; now: number }) {
  if (!list.length)
    return (
      <Empty icon="image" title="아직 올라온 아티팩트가 없습니다">
        Claude 세션이 시안·아티팩트를 올리면 프로젝트별로 여기에 보입니다.
      </Empty>
    );
  return (
    <>
      <h2 className="ccd__h">아티팩트</h2>
      {groupByProject(list).map((g) => (
        <section key={g.project ?? ""} className="ccd-group" aria-label={`${g.label} 아티팩트 ${g.items.length}개`}>
          <h3 className="ccd-group__h">
            <Icon name="folder" size={16} />
            {g.label}
            <span className="ccd-group__n">{g.items.length}</span>
          </h3>
          <ul className="ccd-grid">
            {g.items.map((d) => (
              <li key={d.id}>
                <a className="ccd-card" href={`#/workshop/drafts/${d.id}`}>
                  <span className="ccd-card__cover">
                    {d.cover?.thumb || d.cover?.kind === "image" ? (
                      // 미리보기판이 있으면 작은 그림(영상은 첫 장면), 없으면 그림 원본(옛 core·만드는 중)
                      <img src={draftFileUrl(d.id, d.cover.v, d.cover.name, d.cover.thumb ? "thumb" : undefined)} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <Icon name={d.cover?.kind === "video" ? "monitor" : "file"} size={28} />
                    )}
                    {d.cover?.kind === "video" && d.cover.thumb && (
                      <span className="ccd-card__play" aria-label="영상">
                        <Icon name="play" size={18} />
                      </span>
                    )}
                  </span>
                  <span className="ccd-card__title">{d.title}</span>
                  {d.desc && <span className="ccd-card__desc">{d.desc}</span>}
                  <span className="ccd-card__meta">
                    {d.from ? `${d.from}, ` : ""}v{d.versions}, {ago(d.updatedAt, now)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** 프로젝트별 묶음: 새로 고친 것이 있는 묶음 먼저(목록이 이미 새것 먼저라 처음 나온 차례), 프로젝트 없는 것은 맨 끝 「그 밖」 */
export function groupByProject(list: DraftSummary[]): { project: string | null; label: string; items: DraftSummary[] }[] {
  const sorted = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const groups = new Map<string | null, DraftSummary[]>();
  for (const d of sorted) {
    const key = d.project?.trim() || null;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const named = [...groups].filter(([k]) => k !== null).map(([k, items]) => ({ project: k, label: k!, items }));
  const rest = groups.get(null);
  return rest ? [...named, { project: null, label: "그 밖", items: rest }] : named;
}

function DraftPage({ id, refreshKey, now, onError }: { id: string; refreshKey: number; now: number; onError: (e: unknown) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .draft(id)
      .then((r) => {
        if (!alive) return;
        setDraft(r.draft);
        setFailed(null);
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        else setFailed(e instanceof NotFoundError ? "없는 아티팩트입니다" : errText(e));
      });
    return () => {
      alive = false;
    };
  }, [id, refreshKey, onError]);
  if (failed && !draft)
    return (
      <Empty icon="alert" title="아티팩트를 못 불러왔습니다" actions={<a href="#/workshop/drafts">아티팩트 목록으로</a>}>
        {failed}
      </Empty>
    );
  if (!draft) return <Skeleton height={320} label="아티팩트 불러오는 중" />;
  return <DraftBody draft={draft} now={now} />;
}

/** 시안 하나 그리기: 판을 고르면 그 판 파일. 처음엔 마지막 판 — 새 판이 오면 마지막 판을 따라간다(옛 판을 고른 동안은 그대로) */
export function DraftBody({ draft, now, back }: { draft: Draft; now: number; back?: ReactNode }) {
  const [picked, setPicked] = useState<number | null>(null);
  const last = draft.versions.at(-1)!;
  const v = draft.versions.find((x) => x.n === picked) ?? last;
  return (
    <article className="ccd-page">
      {back === undefined ? (
        <a className="ccd-page__back" href="#/workshop/drafts">
          <Icon name="chevronLeft" size={15} />
          아티팩트 목록
        </a>
      ) : (
        back
      )}
      <h2 className="ccd__h">{draft.title}</h2>
      {draft.desc && <p className="ccd-page__desc">{draft.desc}</p>}
      <p className="ccd-page__meta">
        {draft.from ? `${draft.from}, ` : ""}
        {ago(v.at, now)} 올림
      </p>
      {draft.versions.length > 1 && (
        <div className="ccd-versions" role="group" aria-label="판">
          {[...draft.versions].reverse().map((x) => (
            <button key={x.n} type="button" className="ccd-versions__opt" aria-pressed={x.n === v.n} onClick={() => setPicked(x.n === last.n ? null : x.n)}>
              v{x.n}
            </button>
          ))}
        </div>
      )}
      {v.note && <p className="ccd-page__note">{v.note}</p>}
      <div className="ccd-files">
        {v.files.map((f) => (
          <FileView key={`${v.n}/${f.name}`} id={draft.id} n={v.n} file={f} />
        ))}
        {v.files.length === 0 && <p className="ccd-page__note">이 판의 파일을 찾지 못했습니다.</p>}
      </div>
    </article>
  );
}

function FileView({ id, n, file }: { id: string; n: number; file: DraftFile }) {
  const url = draftFileUrl(id, n, file.name);
  const pv = file.preview ?? null;
  return (
    <section className="ccd-file" aria-label={file.name}>
      {file.kind === "image" ? (
        // 본문은 가벼운 판(있으면), 누르면 원본
        <a href={url} target="_blank" rel="noreferrer" title="누르면 원본">
          <img className="ccd-file__img" src={pv?.view ? draftFileUrl(id, n, file.name, "view") : url} alt={file.name} loading="lazy" decoding="async" />
        </a>
      ) : file.kind === "video" ? (
        // 포스터(첫 장면)를 먼저, 재생은 moov 를 앞으로 옮긴 판(있으면). width·height 로 자리를 먼저 잡는다.
        // 포스터가 있으면 미리 받지 않는다(preload none — 길이·크기는 미리보기 정보에 있고, 미리 받기가 포스터와 망을 나눠 써 포스터가 늦었다: 측정 11-09)
        <video
          className="ccd-file__video"
          src={pv?.play ? draftFileUrl(id, n, file.name, "play") : url}
          poster={pv?.poster ? draftFileUrl(id, n, file.name, "poster") : undefined}
          width={pv?.w || undefined}
          height={pv?.h || undefined}
          controls
          playsInline
          preload={pv?.poster ? "none" : "metadata"}
        />
      ) : file.kind === "pdf" ? (
        // 브라우저 PDF 뷰어는 sandbox 틀 안에서 뜨지 않는다. PDF 는 OTTO 출처의 스크립트로 돌지 않으니 sandbox 없이(core 도 PDF 엔 sandbox CSP 를 안 붙임)
        <iframe className="ccd-file__frame ccd-file__frame--pdf" src={url} title={file.name} loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <iframe className={`ccd-file__frame ccd-file__frame--${file.kind}`} src={url} title={file.name} sandbox={DRAFT_IFRAME_SANDBOX} loading="lazy" referrerPolicy="no-referrer" />
      )}
      <div className="ccd-file__bar">
        <span className="ccd-file__name">{file.name}</span>
        {file.kind === "video" && pv?.dur ? <span className="ccd-file__dur num">{durText(pv.dur)}</span> : null}
        {pv?.w && pv.h ? <span className="ccd-file__dim num">{`${pv.w}×${pv.h}`}</span> : null}
        <span className="ccd-file__size num">{sizeText(file.size)}</span>
        <a href={url} target="_blank" rel="noreferrer">
          새 창
        </a>
        <a href={`${url}?download=1`}>받기</a>
      </div>
    </section>
  );
}

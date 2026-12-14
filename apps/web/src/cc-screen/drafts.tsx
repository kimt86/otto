// 작업실 「자료실」 지면 #/workshop/drafts(J1-3 에서 「오늘호」 꼴로 새로 짬: 명조 표제 · 프로젝트마다 장 · 덮개 격자(테두리 없이 사진 모서리 4) · 시안 하나는 읽기 지면).
// J4-4: 좌우 여백은 작업실 지면(.ws-page)의 24 하나만 — 다른 칸과 표제 왼선이 같다. 덮개는 paper-sunk 바닥 + 모서리 4, 1px 테두리 없음.
// (처음: 2026-11-02 — 원격에서 맥 화면을 못 보니 다른 세션이 만든 시안을 앱에서 보게.
// 11-03 「시안 → 자료로 이름 바꾸고 프로젝트별로 묶어」, 11-09 「자료 → 아티팩트」 — 주소는 그대로). 올리기는 이 맥의 세션이 scripts/draft.mjs 로(core 는 읽기만).
// 목록 = 프로젝트(올린 세션의 저장소)별 묶음 — 새로 고친 묶음 먼저, 묶음 안도 새로 고친 것 먼저, 프로젝트 없는 옛 것은 맨 끝 「그 밖」.
// 자료 하나 = 판 고르기 + 파일(그림·영상·HTML·PDF·글).
// 11-09 빨리 뜨게(「너무 오래 걸려, 영상도 재생 버튼만 띡」): core 미리보기판(draft-previews.ts)이 있으면 목록 표지는 작은 그림(영상은 첫 장면),
// 본문 그림은 가벼운 판(누르면 원본), 영상은 포스터·길이·크기를 먼저 보이고 moov 를 앞으로 옮긴 판으로 재생. 받기는 늘 원본.
// HTML·SVG·글은 남이 만든 내용이라 sandbox iframe(allow-same-origin 없음 — 불투명 출처)으로만 띄운다. core 응답에도 CSP sandbox 가 붙는다.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useRovingList } from "../shell/key-layer.tsx";
import { api, AuthError, draftFileUrl, NotFoundError, type Draft, type DraftFile, type DraftSummary } from "../api.ts";
import { EmptyLine, Icon, WordLink } from "../design/index.ts";
import { ago } from "../sessions.tsx";
import { t, useT } from "../i18n.ts";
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

/** 덮개 없는 자료의 종류 낱말 */
export const KIND_WORD: Record<DraftFile["kind"], string> = {
  get image() { return t("session.draftsKindImage"); },
  get video() { return t("session.draftsKindVideo"); },
  get page() { return t("session.draftsKindPage"); },
  pdf: "PDF",
  get text() { return t("session.draftsKindText"); },
};

export function DraftsPane({ draftId, refreshKey, now, onError }: { draftId: string | null; refreshKey: number; now: number; onError: (e: unknown) => void }) {
  // J/K 로 자료 고르기(O-38)
  useRovingList(".sart-list", { items: "a.sart-tile__in", enabled: !draftId });
  return <div className="sart">{draftId ? <DraftPage key={draftId} id={draftId} refreshKey={refreshKey} now={now} onError={onError} /> : <DraftList refreshKey={refreshKey} now={now} onError={onError} />}</div>;
}

/** 기다리는 자리: 글자 대신 숨 쉬는 괘선(화면 읽기에는 이름) */
export function Wait({ label }: { label: string }) {
  return <div className="sart-wait" role="status" aria-label={label} />;
}

function DraftList({ refreshKey, now, onError }: { refreshKey: number; now: number; onError: (e: unknown) => void }) {
  useT();
  const [list, setList] = useState<DraftSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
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
        else setFailed(e instanceof NotFoundError ? t("session.draftsOldServer") : errText(e));
      });
    return () => {
      alive = false;
    };
  }, [refreshKey, tick, onError]);
  if (failed && !list) return <EmptyLine sentence={t("session.draftsListFailed", { error: failed })} action={<WordLink label={t("session.draftsReload")} onClick={() => setTick((n) => n + 1)} />} />;
  if (!list) return <Wait label={t("session.draftsLoadingList")} />;
  return <DraftListBody list={list} now={now} />;
}

/** 덮개: 작은 판이 있으면 그것(영상은 첫 장면 + 재생 표시), 그림이면 원본, 그 밖은 종류 낱말 */
export function Cover({ d, size = "card" }: { d: DraftSummary; size?: "card" | "thumb" }) {
  useT();
  const c = d.cover;
  const img = c && (c.thumb || c.kind === "image");
  return (
    <span className={`sart-cover sart-cover--${size}${img || c?.kind === "page" ? "" : " sart-cover--word"}`}>
      {img ? (
        // 미리보기판이 있으면 작은 그림(영상은 첫 장면), 없으면 그림 원본(옛 core·만드는 중)
        <img src={draftFileUrl(d.id, c.v, c.name, c.thumb ? "thumb" : undefined)} alt="" loading="lazy" decoding="async" />
      ) : c?.kind === "page" ? (
        // 견본 페이지: 그 페이지를 1/4 로 줄여 덮개로(격자 덮개·세션 옆 판 56px 줄 덮개 모두 — 한 목록 안에서 꼴이 갈리지 않게)(같은 sandbox — OTTO 출처를 주지 않는다). 누르기·초점은 받지 않는다
        <iframe className="sart-cover__page" src={draftFileUrl(d.id, c.v, c.name)} title="" tabIndex={-1} aria-hidden="true" sandbox={DRAFT_IFRAME_SANDBOX} loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span className="t-caption sart-cover__word">{c ? KIND_WORD[c.kind] : t("session.draftsEmptyVersion")}</span>
      )}
      {c?.kind === "video" && c.thumb && (
        <span className="sart-cover__play" aria-label={t("session.draftsKindVideo")}>
          <Icon name="play" size={size === "card" ? 18 : 14} />
        </span>
      )}
    </span>
  );
}

/** 목록 그리기(서버 렌더 시험이 바로 부른다): 표제 「자료실」 → 프로젝트마다 장(이름 명조) → 덮개 격자(덮개 + 제목 + 설명 + caption) */
export function DraftListBody({ list, now }: { list: DraftSummary[]; now: number }) {
  useT();
  if (!list.length)
    return (
      <div className="sart-list">
        <p className="t-label sart-list__eyebrow">{t("session.draftsWorkshop")}</p>
        <h2 className="t-display sart-list__title">{t("session.draftsLibrary")}</h2>
        <EmptyLine sentence={t("session.draftsNoneYet")} sub={t("session.draftsNoneYetSub")} />
      </div>
    );
  const groups = groupByProject(list);
  return (
    <div className="sart-list">
      <p className="t-label sart-list__eyebrow">{t("session.draftsWorkshopCount", { count: list.length })}</p>
      <h2 className="t-display sart-list__title">{t("session.draftsLibrary")}</h2>
      {groups.map((g) => (
        <section key={g.project ?? ""} className="sart-group" aria-label={t("session.draftsGroupAria", { label: g.label, count: g.items.length })}>
          <header className="sart-group__head">
            <h3 className="t-title sart-group__name">{g.label}</h3>
            <span className="t-caption sart-group__n">{t("session.draftsCount", { count: g.items.length })}</span>
          </header>
          <ul className="sart-grid">
            {g.items.map((d, i) => (
              <li key={d.id} className="sart-tile" style={{ "--i": Math.min(i, 8) } as CSSProperties}>
                <a className="sart-tile__in" href={`#/workshop/drafts/${d.id}`}>
                  <Cover d={d} />
                  <span className="t-body-strong sart-tile__title">{d.title}</span>
                  {d.desc && <span className="t-caption sart-tile__desc">{d.desc}</span>}
                  <span className="t-caption sart-tile__meta">
                    {d.from ? `${d.from} · ` : ""}
                    <span className="sart-tile__when">
                      v{d.versions} · {ago(d.updatedAt, now)}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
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
  return rest ? [...named, { project: null, label: t("session.draftsOther"), items: rest }] : named;
}

function DraftPage({ id, refreshKey, now, onError }: { id: string; refreshKey: number; now: number; onError: (e: unknown) => void }) {
  useT();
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
        else setFailed(e instanceof NotFoundError ? t("session.draftsNotFound") : errText(e));
      });
    return () => {
      alive = false;
    };
  }, [id, refreshKey, onError]);
  if (failed && !draft) return <EmptyLine sentence={t("session.draftsOpenFailed", { error: failed })} action={<WordLink label={t("session.draftsToLibrary")} href="#/workshop/drafts" />} />;
  if (!draft) return <Wait label={t("session.draftsLoading")} />;
  return <DraftBody draft={draft} now={now} />;
}

/** 「← 이름」 낱말(아이콘은 한 벌의 back 하나) */
export function BackLink({ href, label, onClick }: { href?: string; label: string; onClick?: () => void }) {
  const body = (
    <>
      <Icon name="back" size={18} />
      <span className="d-word__text">{label}</span>
    </>
  );
  return href !== undefined ? (
    <a className="d-word sart-back" href={href}>
      {body}
    </a>
  ) : (
    <button type="button" className="d-word sart-back" onClick={onClick}>
      {body}
    </button>
  );
}

/**
 * 시안 하나: 위 한 줄(← 자료실 — back 을 주면 그것) → label 프로젝트 → 명조 표제 → 설명(lead) → caption 올린 세션·때 → 판 낱말 줄 → 판 메모 → 파일들.
 * 처음엔 마지막 판 — 새 판이 오면 마지막 판을 따라간다(옛 판을 고른 동안은 그대로).
 */
export function DraftBody({ draft, now, back }: { draft: Draft; now: number; back?: ReactNode }) {
  useT();
  const [picked, setPicked] = useState<number | null>(null);
  const last = draft.versions.at(-1)!;
  const v = draft.versions.find((x) => x.n === picked) ?? last;
  return (
    <article className="sart-page">
      <div className="sart-page__bar">{back === undefined ? <BackLink href="#/workshop/drafts" label={t("session.draftsLibrary")} /> : back}</div>
      {draft.project && <p className="t-label sart-page__eyebrow">{draft.project}</p>}
      <h2 className="t-display sart-page__title">{draft.title}</h2>
      {draft.desc && <p className="t-lead sart-page__desc">{draft.desc}</p>}
      <p className="t-caption sart-page__meta">
        {draft.from ? `${draft.from} · ` : ""}
        {t("session.draftsPostedAt", { ago: ago(v.at, now) })}
      </p>
      {draft.versions.length > 1 && (
        <p className="d-words sart-versions" role="group" aria-label={t("session.draftsVersions")}>
          {[...draft.versions].reverse().map((x, i) => (
            <span key={x.n} className="d-words__item">
              {i > 0 && (
                <span className="d-words__sep" aria-hidden="true">
                  ·
                </span>
              )}
              <WordLink label={`v${x.n}`} current={x.n === v.n} onClick={() => setPicked(x.n === last.n ? null : x.n)} ariaLabel={x.n === last.n ? t("session.draftsVersionLast", { n: x.n }) : t("session.draftsVersionN", { n: x.n })} />
            </span>
          ))}
        </p>
      )}
      {v.note && <p className="t-body sart-page__note">{v.note}</p>}
      <div className="sart-files">
        {v.files.map((f) => (
          <FileView key={`${v.n}/${f.name}`} id={draft.id} n={v.n} file={f} />
        ))}
        {v.files.length === 0 && <EmptyLine sentence={t("session.draftsNoFiles")} />}
      </div>
    </article>
  );
}

function FileView({ id, n, file }: { id: string; n: number; file: DraftFile }) {
  useT();
  const url = draftFileUrl(id, n, file.name);
  const pv = file.preview ?? null;
  return (
    <figure className={`sart-file sart-file--${file.kind}`} aria-label={file.name}>
      {file.kind === "image" ? (
        // 본문은 가벼운 판(있으면), 누르면 원본
        <a href={url} target="_blank" rel="noreferrer" title={t("session.draftsOpenOriginal")}>
          <img className="sart-file__img" src={pv?.view ? draftFileUrl(id, n, file.name, "view") : url} alt={file.name} loading="lazy" decoding="async" />
        </a>
      ) : file.kind === "video" ? (
        // 포스터(첫 장면)를 먼저, 재생은 moov 를 앞으로 옮긴 판(있으면). width·height 로 자리를 먼저 잡는다.
        // 포스터가 있으면 미리 받지 않는다(preload none — 길이·크기는 미리보기 정보에 있고, 미리 받기가 포스터와 망을 나눠 써 포스터가 늦었다: 측정 11-09)
        <video
          className="sart-file__video"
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
        <iframe className="sart-file__frame sart-file__frame--pdf" src={url} title={file.name} loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <iframe className={`sart-file__frame sart-file__frame--${file.kind}`} src={url} title={file.name} sandbox={DRAFT_IFRAME_SANDBOX} loading="lazy" referrerPolicy="no-referrer" />
      )}
      <figcaption className="sart-file__cap">
        <span className="t-caption sart-file__meta">
          <span className="sart-file__name">{file.name}</span>
          {file.kind === "video" && pv?.dur ? ` · ${durText(pv.dur)}` : ""}
          {pv?.w && pv.h ? ` · ${pv.w}×${pv.h}` : ""}
          {` · ${sizeText(file.size)}`}
        </span>
        <span className="d-words sart-file__acts">
          <a className="d-word" href={url} target="_blank" rel="noreferrer">
            <span className="d-word__text">{t("session.draftsNewWindow")}</span>
          </a>
          <span className="d-words__item">
            <span className="d-words__sep" aria-hidden="true">
              ·
            </span>
            <a className="d-word" href={`${url}?download=1`}>
              <span className="d-word__text">{t("session.draftsDownload")}</span>
            </a>
          </span>
        </span>
      </figcaption>
    </figure>
  );
}

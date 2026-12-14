// 세션 「자료실」 지면(J1-3 에서 「오늘호」 꼴로 새로 짬: label 머리 + 줄(덮개 56 · 제목 · caption 판·때), 같은 프로젝트 것은 낱말 한 줄로 접음).
// (처음: 2026-11-26 「아티팩트도 우측 패널에 전용 탭 — 해당 세션에서 만든 자료 볼 수 있게」).
// 이 세션이 scripts/draft.mjs 로 올린 것(meta sessions 에 세션 ID — 11-26부터) + 그 전 것은 올린 이름(from)이 이 세션 이름과 같은 것.
// 아래에 같은 프로젝트의 다른 자료를 접어 둔다. 누르면 패널 안에서 열고(판 고르기·파일 보기는 코드 › 자료실 화면과 같은 부품), 「크게 보기」는 그 화면으로.
import { useEffect, useState } from "react";
import { api, AuthError, NotFoundError, type CcSession, type Draft, type DraftSummary } from "../api.ts";
import { workshopDraftHash } from "../nav.ts";
import { ago } from "../sessions.tsx";
import { EmptyLine, WordLink } from "../design/index.ts";
import { BackLink, Cover, DraftBody, Wait } from "./drafts.tsx";
import { sessionOwnName } from "@otto/shared/workspace";
import { useT } from "../i18n.ts";
import "./drafts.css";

/** 세션 폴더 → 프로젝트 이름(worktree 폴더 「momo-wt-x」는 원래 이름 「momo」로 — draft.mjs projectOf 는 원래 저장소 이름을 쓴다) */
export function projectOfCwd(cwd: string | null): string | null {
  const leaf = cwd?.replace(/\/+$/, "").split("/").pop() ?? "";
  return leaf ? leaf.replace(/-wt-[^/]+$/, "") : null;
}

/** 이 세션 것 · 같은 프로젝트의 다른 것(둘 다 새로 고친 것 먼저) */
export function sessionArtifacts(list: DraftSummary[], s: Pick<CcSession, "sessionId" | "name" | "title" | "cwd">): { mine: DraftSummary[]; project: DraftSummary[] } {
  const name = sessionOwnName(s);
  const proj = projectOfCwd(s.cwd);
  const sorted = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const isMine = (d: DraftSummary) => (d.sessions?.length ? d.sessions.includes(s.sessionId) : !!name && d.from === name);
  const mine = sorted.filter(isMine);
  const project = proj ? sorted.filter((d) => !isMine(d) && d.project === proj) : [];
  return { mine, project };
}

export function ArtifactsTab({ s, refreshKey, now, onError }: { s: CcSession; refreshKey: number; now: number; onError: (e: unknown) => void }) {
  const t = useT();
  const [list, setList] = useState<DraftSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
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
        else setFailed(e instanceof NotFoundError ? t("session.artifactsTabOldServer") : e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [refreshKey, tick, onError]);

  if (open) return <ArtifactView id={open} now={now} onBack={() => setOpen(null)} onError={onError} />;
  if (failed && !list)
    return (
      <div className="sart sart--side">
        <EmptyLine sentence={t("session.artifactsTabListFailed", { error: failed })} action={<WordLink label={t("session.artifactsTabReload")} onClick={() => setTick((n) => n + 1)} />} />
      </div>
    );
  if (!list)
    return (
      <div className="sart sart--side">
        <Wait label={t("session.artifactsTabLoadingList")} />
      </div>
    );
  return <ArtifactsList groups={sessionArtifacts(list, s)} now={now} onOpen={setOpen} onRefresh={() => setTick((n) => n + 1)} />;
}

/** 목록 그리기(서버 렌더 시험이 바로 부른다) */
export function ArtifactsList({ groups, now, onOpen, onRefresh }: { groups: { mine: DraftSummary[]; project: DraftSummary[] }; now: number; onOpen: (id: string) => void; onRefresh: () => void }) {
  const t = useT();
  const [more, setMore] = useState(false);
  const row = (d: DraftSummary) => (
    <li key={d.id}>
      <button type="button" className="sart-row" onClick={() => onOpen(d.id)}>
        <Cover d={d} size="thumb" />
        <span className="sart-row__text">
          <span className="t-body sart-row__title">{d.title}</span>
          <span className="t-caption sart-row__meta">
            v{d.versions} · {ago(d.updatedAt, now)}
          </span>
        </span>
      </button>
    </li>
  );
  return (
    <div className="sart sart--side">
      <div className="sart-side__head">
        <h3 className="t-label sart-side__label">
          {t("session.artifactsTabMine")}<span className="sdoc-num"> {groups.mine.length}</span>
        </h3>
        <WordLink label={t("session.artifactsTabReload")} onClick={onRefresh} />
      </div>
      {groups.mine.length ? (
        <ul className="sart-rows">{groups.mine.map(row)}</ul>
      ) : (
        <EmptyLine sentence={t("session.artifactsTabNoneYet")} sub={t("session.artifactsTabNoneYetSub")} action={<WordLink label={t("session.artifactsTabAllLibrary")} href="#/workshop/drafts" />} />
      )}
      {groups.project.length > 0 && (
        <section className="sart-more">
          <button type="button" className="d-word sart-more__toggle" aria-expanded={more} onClick={() => setMore((v) => !v)}>
            <span className="d-word__text">
              {t("session.artifactsTabSameProject", { count: groups.project.length })}
              {more ? t("session.artifactsTabCollapse") : ""}
            </span>
          </button>
          {more && <ul className="sart-rows">{groups.project.map(row)}</ul>}
        </section>
      )}
    </div>
  );
}

function ArtifactView({ id, now, onBack, onError }: { id: string; now: number; onBack: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .draft(id)
      .then((r) => alive && setDraft(r.draft))
      .catch((e) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        else setFailed(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [id, onError]);
  const back = (
    <p className="sart-bar">
      <BackLink label={t("session.artifactsTabBack")} onClick={onBack} />
      <WordLink label={t("session.artifactsTabOpenLarge")} href={workshopDraftHash(id)} />
    </p>
  );
  return (
    <div className="sart sart--side">
      {draft ? (
        <DraftBody draft={draft} now={now} back={back} />
      ) : failed ? (
        <>
          {back}
          <EmptyLine sentence={t("session.artifactsTabOpenFailed", { error: failed })} />
        </>
      ) : (
        <>
          {back}
          <Wait label={t("session.artifactsTabLoading")} />
        </>
      )}
    </div>
  );
}

// 세션 「아티팩트」 탭(2026-11-26 「아티팩트도 우측 패널에 전용 탭 — 해당 세션에서 만든 자료 볼 수 있게」).
// 이 세션이 scripts/draft.mjs 로 올린 것(meta sessions 에 세션 ID — 11-26부터) + 그 전 것은 올린 이름(from)이 이 세션 이름과 같은 것.
// 아래에 같은 프로젝트의 다른 아티팩트를 접어 둔다. 누르면 패널 안에서 열고(판 고르기·파일 보기는 코드 › 아티팩트 화면과 같은 부품), 「크게 보기」는 그 화면으로.
import { useEffect, useState } from "react";
import { api, AuthError, draftFileUrl, NotFoundError, type CcSession, type Draft, type DraftSummary } from "../api.ts";
import { workshopDraftHash } from "../nav.ts";
import { ago } from "../sessions.tsx";
import { Button, Empty, Icon, Skeleton } from "../ui/index.ts";
import { DraftBody } from "./drafts.tsx";
import { sessionOwnName } from "@otto/shared/workspace";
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
        else setFailed(e instanceof NotFoundError ? "OTTO 서버가 아직 옛 버전입니다" : e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [refreshKey, tick, onError]);

  if (open) return <ArtifactView id={open} now={now} onBack={() => setOpen(null)} onError={onError} />;
  if (failed && !list)
    return (
      <div className="cca">
        <Empty icon="alert" title="아티팩트를 못 불러왔습니다" actions={<Button icon="refresh" onClick={() => setTick((n) => n + 1)}>다시</Button>}>
          {failed}
        </Empty>
      </div>
    );
  if (!list)
    return (
      <div className="cca">
        <Skeleton height={160} label="아티팩트 불러오는 중" />
      </div>
    );
  return <ArtifactsList groups={sessionArtifacts(list, s)} now={now} onOpen={setOpen} onRefresh={() => setTick((n) => n + 1)} />;
}

/** 목록 그리기(서버 렌더 시험이 바로 부른다) */
export function ArtifactsList({ groups, now, onOpen, onRefresh }: { groups: { mine: DraftSummary[]; project: DraftSummary[] }; now: number; onOpen: (id: string) => void; onRefresh: () => void }) {
  const [more, setMore] = useState(false);
  const row = (d: DraftSummary) => (
    <li key={d.id}>
      <button type="button" className="cca-row" onClick={() => onOpen(d.id)}>
        <span className="cca-row__cover">
          {d.cover?.thumb || d.cover?.kind === "image" ? (
            <img src={draftFileUrl(d.id, d.cover.v, d.cover.name, d.cover.thumb ? "thumb" : undefined)} alt="" loading="lazy" decoding="async" />
          ) : (
            <Icon name={d.cover?.kind === "video" ? "monitor" : "file"} size={20} />
          )}
        </span>
        <span className="cca-row__text">
          <span className="cca-row__title">{d.title}</span>
          <span className="cca-row__meta">
            v{d.versions}, {ago(d.updatedAt, now)}
          </span>
        </span>
      </button>
    </li>
  );
  return (
    <div className="cca">
      <div className="cca-head">
        <h3 className="cca-head__h">이 세션이 만든 것</h3>
        <span className="cca-head__n">{groups.mine.length}</span>
        <Button size="sm" variant="ghost" icon="refresh" title="다시 읽기" onClick={onRefresh} />
      </div>
      {groups.mine.length ? (
        <ul className="cca-list">{groups.mine.map(row)}</ul>
      ) : (
        <p className="cca-empty">
          이 세션이 올린 아티팩트가 없습니다. 세션이 <code>scripts/draft.mjs</code> 로 시안·자료를 올리면 여기에 보입니다.
        </p>
      )}
      {groups.project.length > 0 && (
        <section className="cca-more">
          <button type="button" className="cca-more__head" aria-expanded={more} onClick={() => setMore((v) => !v)}>
            <Icon name={more ? "chevronDown" : "chevronRight"} size={14} />
            같은 프로젝트의 다른 아티팩트 {groups.project.length}
          </button>
          {more && <ul className="cca-list">{groups.project.map(row)}</ul>}
        </section>
      )}
    </div>
  );
}

function ArtifactView({ id, now, onBack, onError }: { id: string; now: number; onBack: () => void; onError: (e: unknown) => void }) {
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
    <div className="cca-back">
      <button type="button" className="ccd-page__back" onClick={onBack}>
        <Icon name="chevronLeft" size={15} />
        이 세션의 아티팩트
      </button>
      <a className="cca-back__big" href={workshopDraftHash(id)}>
        크게 보기
        <Icon name="external" size={13} />
      </a>
    </div>
  );
  return (
    <div className="cca ccd">
      {draft ? (
        <DraftBody draft={draft} now={now} back={back} />
      ) : failed ? (
        <>
          {back}
          <Empty icon="alert" title="아티팩트를 못 불러왔습니다">
            {failed}
          </Empty>
        </>
      ) : (
        <>
          {back}
          <Skeleton height={200} label="아티팩트 불러오는 중" />
        </>
      )}
    </div>
  );
}

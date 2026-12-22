// 폴더 고르기 칸 — 새 프로젝트 시트(workshop-list.tsx)와 프로젝트 수정 시트(edit-project.tsx)가 함께 쓴다.
// 경로 칸(직접 쓰기·찾기) + 「폴더 둘러보기」 + 맥이 아는 폴더 목록(최근 먼저) + 맥이 여럿이면 어느 맥.
import { Fragment, useEffect, useState } from "react";
import { api, type CcHost } from "../api.ts";
import { Field, WordLink, WordLinks } from "../design/index.ts";
import { FolderBrowser, browseStart } from "../folder-browser.tsx";
import { useT } from "../i18n.ts";
import { shortPath } from "../sessions.tsx";

/** 폴더 고르기: 찾기 글이 경로·줄인 경로에 든 것, 최근 먼저, limit 개까지 */
export function folderChoices(folders: { path: string; recent: boolean }[] | null, q: string, limit = 6): { path: string; recent: boolean }[] {
  const needle = q.trim().toLowerCase();
  const hit = (folders ?? []).filter((f) => !needle || f.path.toLowerCase().includes(needle) || shortPath(f.path).toLowerCase().includes(needle));
  return [...hit.filter((f) => f.recent), ...hit.filter((f) => !f.recent)].slice(0, limit);
}

/** 폴더 이름(경로 끝 칸) — 이름 칸이 비었을 때 채운다 */
export const baseName = (p: string) => p.replace(/\/+$/, "").split("/").pop() ?? "";

/** 칸에 쓴 경로를 절대 경로로: ~ 로 쓴 것은 그 맥의 홈으로 푼다(없는 폴더면 여기서 막힌다). 빈 칸이면 빈 글 */
export async function fullPath(host: string, dir: string): Promise<string> {
  const raw = dir.trim();
  return raw.startsWith("~") ? (await api.ccDirs(host, raw)).path : raw;
}

export function FolderPick({
  active,
  hosts,
  host,
  onHost,
  dir,
  onDir,
  onPick,
  browse,
  onBrowse,
  note,
  autoFocus = false,
}: {
  /** 시트가 열려 있을 때만 폴더 목록을 읽는다 */
  active: boolean;
  hosts: CcHost[];
  host: string;
  onHost: (h: string) => void;
  dir: string;
  onDir: (p: string) => void;
  /** 목록·둘러보기에서 고름 */
  onPick: (p: string) => void;
  browse: boolean;
  onBrowse: (v: boolean) => void;
  note?: string;
  autoFocus?: boolean;
}) {
  const t = useT();
  const [folders, setFolders] = useState<{ path: string; recent: boolean }[] | null>(null);
  useEffect(() => {
    if (!active || !host) return;
    let live = true;
    setFolders(null);
    api.ccFolders(host).then(
      (r) => live && setFolders(r.folders),
      () => live && setFolders([]),
    );
    return () => {
      live = false;
    };
  }, [active, host]);
  const picked = dir.trim();
  const choices = folderChoices(folders, folders?.some((f) => f.path === picked) ? "" : picked);
  return (
    <>
      <div>
        <Field label={t("workshop.workshopListRepoFolder")} value={dir} onChange={onDir} placeholder={t("workshop.workshopListSearch")} note={note} autoFocus={autoFocus} />
        <WordLinks items={[{ label: browse ? t("workshop.workshopBrowseClose") : t("workshop.workshopBrowseOpen"), onClick: () => onBrowse(!browse) }]} />
        {browse && host && <FolderBrowser host={host} start={browseStart(dir)} onPick={onPick} />}
        {!browse && choices.length > 0 && (
          <ul className="tasks-folders ws-form__folders" aria-label={t("workshop.workshopListFolders")}>
            {choices.map((f) => (
              <li key={f.path}>
                <button type="button" className="tasks-folder" aria-pressed={picked === f.path} onClick={() => onPick(f.path)}>
                  <span className="tasks-folder__path">{shortPath(f.path)}</span>
                  {f.recent && <span className="tasks-folder__tag t-caption">{t("workshop.workshopListRecent")}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {hosts.length > 1 && (
        <p className="ws-form__hosts" role="radiogroup" aria-label={t("workshop.workshopListWhichMac")}>
          {hosts.map((h, i) => (
            <Fragment key={h.name}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              <WordLink label={h.name} current={host === h.name} onClick={() => onHost(h.name)} />
            </Fragment>
          ))}
        </p>
      )}
    </>
  );
}

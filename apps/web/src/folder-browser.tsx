// 맥 폴더 둘러보기(2026-12-17): 새 프로젝트 시트·새 세션 시트가 함께 쓴다. 홈 아래만(relay dirs.browse 가 지킴).
import { useCallback, useEffect, useState } from "react";
import { api, type DirsView } from "./api.ts";
import { shortPath } from "./sessions.tsx";
import { Button, Field, WordLinks } from "./design/index.ts";
import { useT } from "./i18n.ts";
import "./tasks.css";
import "./projects/workshop.css";

/** 둘러보기 첫 폴더: 칸에 쓴 경로가 있으면 거기, 없으면 ~/Projects */
export const browseStart = (dir: string) => (/^(\/|~(\/|$))/.test(dir.trim()) ? dir.trim() : "~/Projects");

/**
 * 맥 폴더 둘러보기(2026-12-17 사용자 「경로 탐색기를 UI 에 보여주고 새 경로 추가도」): 홈 아래만(relay 가 지킴), 숨긴 폴더는 안 보임.
 * 폴더를 누르면 들어가고, 「이 폴더 고르기」로 칸에 넣고, 「새 폴더」는 지금 폴더 안에 하나 만들어 그것을 고른다.
 */
export function FolderBrowser({ host, start, onPick }: { host: string; start: string; onPick: (path: string) => void }) {
  const t = useT();
  const [cur, setCur] = useState<DirsView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const go = useCallback(
    (p: string, fallback?: string) => {
      setErr(null);
      api.ccDirs(host, p).then(setCur, (e: unknown) => (fallback !== undefined ? go(fallback) : setErr(msg(e))));
    },
    [host],
  );
  useEffect(() => go(start, "~"), [go, start]);
  const make = async () => {
    const n = newName.trim();
    if (!cur || !n || busy) return;
    setBusy(true);
    try {
      const r = await api.ccMakeDir(host, cur.path, n);
      setCur(r);
      setMaking(false);
      setNewName("");
      onPick(r.path);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ws-browse" aria-label={t("workshop.workshopBrowseTitle")}>
      <p className="ws-browse__where">{cur ? shortPath(cur.path) : t("workshop.workshopBrowseLoading")}</p>
      {cur && (
        <WordLinks
          items={[
            ...(cur.parent ? [{ label: t("workshop.workshopBrowseUp"), onClick: () => go(cur.parent!) }] : []),
            { label: t("workshop.workshopBrowsePick"), onClick: () => onPick(cur.path) },
            { label: t("workshop.workshopBrowseNew"), onClick: () => setMaking((v) => !v) },
          ]}
        />
      )}
      {making && cur && (
        <div className="ws-browse__new">
          <Field label={t("workshop.workshopBrowseNewName")} value={newName} onChange={setNewName} autoFocus note={t("workshop.workshopBrowseNewNote", { path: shortPath(cur.path) })} />
          <Button type="button" busy={busy} disabled={!newName.trim()} onClick={() => void make()}>
            {t("workshop.workshopBrowseMake")}
          </Button>
        </div>
      )}
      {err && <p className="ws-browse__err t-caption">{err}</p>}
      {cur && (
        <ul className="tasks-folders ws-browse__list" aria-label={t("workshop.workshopListFolders")}>
          {cur.dirs.length === 0 && <li className="tasks-folders__none t-caption">{t("workshop.workshopBrowseEmpty")}</li>}
          {cur.dirs.map((d) => (
            <li key={d.name}>
              <button type="button" className="tasks-folder" onClick={() => go(`${cur.path.replace(/\/+$/, "")}/${d.name}`)}>
                <span className="tasks-folder__path">{d.name}/</span>
                {d.repo && <span className="tasks-folder__tag t-caption">{t("workshop.workshopBrowseRepo")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

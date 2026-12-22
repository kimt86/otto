// 프로젝트 수정 시트 — 방 머리의 「수정」(2026-12-22 사용자 「프로젝트 경로 수정할 수 있게」). 이름과 폴더를 고치고 「저장」 한 번에 바뀐다.
// 폴더 줄마다 「바꾸기 · 떼기」, 아래 「+ 폴더 더하기」. 고르는 칸은 새 프로젝트 시트와 같다(folder-pick.tsx).
import { useEffect, useState, type FormEvent } from "react";
import type { CcHost } from "../api.ts";
import { Button, Field, Sheet, WordLink, WordLinks } from "../design/index.ts";
import { t as tt, useT } from "../i18n.ts";
import { shortPath } from "../sessions.tsx";
import { toast } from "../ui/toast.tsx";
import { FolderPick, fullPath } from "./folder-pick.tsx";
import { projectsApi, type ProjectEdit, type ProjectView } from "./projects-api.ts";

export interface FolderAt {
  host: string;
  path: string;
}
const trimEnd = (p: string) => p.trim().replace(/(.)\/+$/, "$1");
const same = (a: FolderAt, b: FolderAt) => a.host === b.host && trimEnd(a.path) === trimEnd(b.path);

/** 고친 것만 추린다(바뀐 것이 없으면 null) */
export function editOf(room: Pick<ProjectView, "name" | "repos">, name: string, folders: FolderAt[]): ProjectEdit | null {
  const out: ProjectEdit = {};
  const n = name.trim();
  if (n && n !== room.name) out.name = n;
  const add = folders.filter((f, i) => !room.repos.some((r) => same(r, f)) && folders.findIndex((x) => same(x, f)) === i);
  const gone = room.repos.filter((r) => !folders.some((f) => same(r, f)));
  if (add.length) out.addRepos = add.map((f) => ({ host: f.host, path: trimEnd(f.path) }));
  if (gone.length) out.removeRepos = gone.map((r) => ({ host: r.host, path: r.path }));
  return Object.keys(out).length ? out : null;
}

/** 폴더를 떼거나 바꾸면 이 프로젝트에서 빠지는 세션 수. 워크스페이스로 묶인 폴더의 세션은 워크스페이스를 따라 남는다 */
export function leavingSessions(room: Pick<ProjectView, "repos" | "sessions">, folders: FolderAt[]): number {
  const under = (s: { host: string; cwd: string | null }, f: FolderAt) => s.host === f.host && !!s.cwd && (s.cwd === trimEnd(f.path) || s.cwd.startsWith(`${trimEnd(f.path)}/`));
  const gone = room.repos.filter((r) => !r.workspace && !folders.some((f) => same(r, f)));
  return room.sessions.filter((s) => gone.some((r) => under(s, r)) && !folders.some((f) => under(s, f))).length;
}

export function EditProjectSheet({ open, room, hosts, onClose, onSaved, onError }: { open: boolean; room: ProjectView; hosts: CcHost[]; onClose: () => void; onSaved: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [name, setName] = useState(room.name);
  const [folders, setFolders] = useState<FolderAt[]>([]);
  /** 고르는 중인 줄: 번호 = 바꾸기, "new" = 더하기 */
  const [at, setAt] = useState<number | "new" | null>(null);
  const [host, setHost] = useState("");
  const [dir, setDir] = useState("");
  const [browse, setBrowse] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setAt(null);
    setBrowse(false);
  };
  // 열 때만 지금 값으로 채운다 — 열어 둔 사이 방을 다시 읽어도 고치던 것을 지우지 않는다
  useEffect(() => {
    if (!open) return;
    setName(room.name);
    setFolders(room.repos.map((r) => ({ host: r.host, path: r.path })));
    close();
  }, [open]);
  const pickAt = (i: number | "new") => {
    const f = i === "new" ? null : folders[i];
    setAt(i);
    setHost(f?.host ?? hosts[0]?.name ?? "");
    setDir(f?.path ?? "");
    setBrowse(false);
  };
  /** 고르던 칸의 경로를 목록에 넣은 새 목록(칸이 비었으면 그대로) */
  const withPick = async (): Promise<FolderAt[]> => {
    if (at === null || !dir.trim()) return folders;
    const f = { host, path: trimEnd(await fullPath(host, dir)) };
    return at === "new" ? [...folders, f] : folders.map((x, i) => (i === at ? f : x));
  };
  const put = async () => {
    try {
      setFolders(await withPick());
      close();
    } catch (e) {
      onError(e);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      // 고르던 칸을 「이 폴더로」 누르지 않고 저장해도 그 경로를 쓴다
      const edit = editOf(room, name, await withPick());
      if (edit) {
        const r = await projectsApi.edit(room.id, edit);
        toast(tt("workshop.editSaved"), { tone: "success", timeout: 4000, ...(r.movedFrom.length ? { body: tt("workshop.editMoved", { names: r.movedFrom.join(", ") }) } : {}) });
        onSaved();
      }
      onClose();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };
  // 고르던 칸의 경로로 바꾼다면 — 「이 폴더로」를 누르기 전에도 미리 알린다
  const leaving = leavingSessions(room, typeof at === "number" && dir.trim() ? folders.map((x, i) => (i === at ? { host, path: dir } : x)) : folders);
  const picker = (
    <div className="ws-edit__pick">
      <FolderPick active={open} hosts={hosts} host={host} onHost={setHost} dir={dir} onDir={setDir} onPick={setDir} browse={browse} onBrowse={setBrowse} autoFocus {...(hosts.length ? {} : { note: t("workshop.roomNoMac") })} />
      <WordLinks
        items={[
          { label: t("workshop.editUse"), onClick: () => void put() },
          { label: t("workshop.editCancel"), onClick: close },
        ]}
      />
    </div>
  );
  return (
    <Sheet open={open} onClose={onClose} eyebrow={t("workshop.workshopListEyebrow")} title={t("workshop.editTitle")} detent="full">
      <form className="ws-form" onSubmit={(e) => void submit(e)}>
        <Field label={t("workshop.workshopListName")} value={name} onChange={setName} serif />
        <div>
          <p className="t-label ws-upkeep__label">{t("workshop.editFolders")}</p>
          {folders.map((f, i) =>
            at === i ? (
              <div key={`${f.host}:${f.path}`}>{picker}</div>
            ) : (
              <div key={`${f.host}:${f.path}`} className="ws-upkeep__row">
                <span className="ws-upkeep__path">
                  {shortPath(f.path)}
                  {(hosts.length > 1 || !hosts.some((h) => h.name === f.host)) && <span className="t-caption"> {f.host}</span>}
                </span>
                <span className="ws-edit__acts">
                  <WordLink label={t("workshop.editChange")} ariaLabel={t("workshop.editChangeX", { x: f.path })} onClick={() => pickAt(i)} />
                  <WordLink
                    label={t("workshop.roomRemove")}
                    ariaLabel={t("workshop.roomRemoveX", { x: f.path })}
                    onClick={() => {
                      setFolders((l) => l.filter((_, k) => k !== i));
                      close();
                    }}
                  />
                </span>
              </div>
            ),
          )}
          {at === "new" ? picker : <WordLinks items={[{ label: t("workshop.editAddFolder"), onClick: () => pickAt("new") }]} />}
          {leaving > 0 && <p className="t-caption">{t("workshop.editLeaving", { n: leaving })}</p>}
        </div>
        <div className="ws-form__end">
          <Button type="submit" busy={busy} disabled={!name.trim()}>
            {t("workshop.editSave")}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

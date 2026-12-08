// 사진 화면(U39 — 모모 photo.tsx·media.tsx 는 드라이브 사진·첨부라 OTTO 사진 API 로 새로 짬). #/records/photos.
// 사진 고르기(여러 장) → POST /api/photos(multipart) → 썸네일 격자(GET /api/photos/:id/file). 사진을 누르면 보기 판: 캡션·붙은 기록·기록에 붙이기/떼기·지우기.
// 같은 사진을 두 번 올리면 서버가 있는 줄을 돌려준다(sha256). HEIC 는 브라우저가 못 그려 이름 자리만 보인다(변환은 이 단위 밖).
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthError } from "../../api.ts";
import { Button } from "../../ui/button.tsx";
import { Banner, Empty } from "../../ui/notice.tsx";
import { Sheet } from "../../ui/sheet.tsx";
import { toast } from "../../ui/toast.tsx";
import { photoFileUrl, photosApi, type PhotoInfo } from "../extra-api.ts";
import { Busy, errText, Field, PageHead, SheetActions } from "../kit.tsx";
import type { VaultScreenProps } from "../space.tsx";
import { useRecordsSpace } from "../space-store.ts";
import { attachableApps, attachedText, attachPhoto, canPreview, detachPhoto, loadRecordChoices, uploadNotice, uploadPhotos } from "./photos-flow.ts";
import "./photos.css";

/** 썸네일 격자(상태 없는 그림 — 시험이 그대로 그린다) */
export function PhotoGrid({ photos, onOpen, attached }: { photos: PhotoInfo[]; onOpen: (p: PhotoInfo) => void; attached?: (p: PhotoInfo) => string | null }) {
  return (
    <ul className="nlph-grid" aria-label="사진">
      {photos.map((p) => {
        const at = attached?.(p) ?? null;
        return (
          <li key={p.id}>
            <button type="button" className="nlph-cell" onClick={() => onOpen(p)} aria-label={p.caption || `사진 ${p.id}`}>
              {canPreview(p) ? <img className="nlph-img" src={photoFileUrl(p.id)} alt={p.caption} loading="lazy" /> : <span className="nlph-none">{p.ext.toUpperCase()}</span>}
              {at && <span className="nlph-tag">{at}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 보기 판 — 캡션 고치기 · 붙이기/떼기 · 지우기(두 번) */
function PhotoSheet({ photo, onClose, onChanged, onError }: { photo: PhotoInfo; onClose: () => void; onChanged: () => Promise<void>; onError: (e: unknown) => void }) {
  const space = useRecordsSpace();
  const apps = attachableApps(space.registry);
  const [caption, setCaption] = useState(photo.caption);
  const [app, setApp] = useState(photo.recordKind ?? apps[0]?.app ?? "");
  const [choices, setChoices] = useState<{ id: number; label: string }[] | null>(null);
  const [pick, setPick] = useState(photo.recordId != null ? String(photo.recordId) : "");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const info = apps.find((a) => a.app === app);
  useEffect(() => {
    if (!info) return setChoices([]);
    let alive = true;
    setChoices(null);
    loadRecordChoices(info).then(
      (c) => alive && setChoices(c),
      (e: unknown) => {
        if (e instanceof AuthError) onError(e);
        if (alive) setChoices([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [info, onError]);
  const run = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await f();
      if (done) toast(done);
      await onChanged();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("처리하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const where = attachedText(photo, space.registry);
  return (
    <Sheet
      open
      onClose={onClose}
      title="사진"
      subtitle={where ? `붙은 곳: ${where}` : "붙은 기록 없음"}
      footer={
        <>
          <Button variant="danger-ghost" icon="trash" disabled={busy} onClick={sure ? () => void run(() => photosApi.remove(photo.id).then(onClose), "사진을 지웠어요") : () => setSure(true)}>
            {sure ? "정말 지우기" : "지우기"}
          </Button>
          <span className="nlk-spacer" />
          <Button onClick={onClose}>닫기</Button>
        </>
      }
    >
      <div className="nlph-view">
        {canPreview(photo) ? <img className="nlp-img" src={photoFileUrl(photo.id)} alt={photo.caption} /> : <p className="nlp-missing">이 브라우저가 못 그리는 형식({photo.ext})이에요.</p>}
        <Field label="캡션">
          <input value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={() => caption !== photo.caption && void run(() => photosApi.patch(photo.id, { caption }))} />
        </Field>
        <div className="nlk-grid">
          <Field label="붙일 앱">
            <select value={app} onChange={(e) => (setApp(e.target.value), setPick(""))}>
              {apps.map((a) => (
                <option key={a.app} value={a.app}>
                  {a.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="기록">
            <select value={pick} disabled={!choices?.length} onChange={(e) => setPick(e.target.value)}>
              <option value="">{choices === null ? "읽는 중…" : choices.length ? "고르세요" : "기록이 없어요"}</option>
              {(choices ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="nlph-attach">
          <Button variant="primary" icon="check" disabled={busy || !pick} onClick={() => void run(() => attachPhoto(photo.id, app, Number(pick)), "기록에 붙였어요")}>
            이 기록에 붙이기
          </Button>
          {where && (
            <Button disabled={busy} onClick={() => void run(() => detachPhoto(photo.id), "떼었어요")}>
              떼기
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

export default function PhotosApp({ onError }: VaultScreenProps) {
  const space = useRecordsSpace();
  const [photos, setPhotos] = useState<PhotoInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    try {
      setPhotos((await photosApi.list({ limit: 500 })).photos);
      setError(null);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setError(errText(e));
    }
  }, [onError]);
  useEffect(() => {
    void load();
  }, [load]);
  const onPick = async (files: FileList | null) => {
    const list = files ? [...files] : [];
    if (input.current) input.current.value = "";
    if (!list.length) return;
    setBusy(`사진 ${list.length}장을 올리는 중`);
    try {
      const r = await uploadPhotos(list);
      toast(uploadNotice(r), r.failed.length ? { body: r.failed.map((f) => `${f.name}: ${f.message}`).join("\n"), tone: "error" } : {});
      await load();
    } finally {
      setBusy(null);
    }
  };
  const photo = photos?.find((p) => p.id === open) ?? null;
  return (
    <>
      <PageHead
        title="사진"
        icon="image"
        sub={photos ? `${photos.length}장` : undefined}
        actions={
          <>
            <Button variant="primary" icon="upload" className="nlk-wide" disabled={!!busy} onClick={() => input.current?.click()}>
              사진 올리기
            </Button>
            <SheetActions onReload={load} busy={!!busy} />
          </>
        }
      />
      <div className="nls__pad">
        <input ref={input} type="file" accept="image/*" multiple hidden aria-label="사진 고르기" onChange={(e) => void onPick(e.target.files)} />
        {error && <Banner tone="red">{error}</Banner>}
        <Busy label={busy} />
        {photos === null && !error ? (
          <Busy label="사진을 읽는 중" />
        ) : photos && photos.length === 0 ? (
          <Empty icon="image" title="아직 사진이 없어요">
            「사진 올리기」로 올리면 이 기기가 아니라 OTTO 의 data/photos 에 한 번만 저장돼요.
          </Empty>
        ) : (
          photos && <PhotoGrid photos={photos} onOpen={(p) => setOpen(p.id)} attached={(p) => attachedText(p, space.registry)} />
        )}
      </div>
      {photo && <PhotoSheet key={photo.id} photo={photo} onClose={() => setOpen(null)} onChanged={load} onError={onError} />}
    </>
  );
}

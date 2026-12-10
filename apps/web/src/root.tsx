// 맨 위(모모 root.tsx 그대로, docs/migration.md U17): 주소가 #/draft-view/<id> 면 시안 전용 보기(앱 틀 없음), #/file-window/… 면 파일 하나 창(O-24), 아니면 앱 틀(App.tsx).
// 앱을 띄운 동안은 문서 전체의 링크 누름을 먼저 보고(capture) OTTO 시안 링크면 전용 보기로 연다(draft-view.ts).
import { lazy, Suspense, useEffect, useState } from "react";
import { App } from "./App.tsx";
import { DraftWindow } from "./cc-screen/draft-window.tsx";
import { FileWindow } from "./cc-screen/files-tab.tsx";
import { fileWindowOf } from "./cc-screen/files-model.ts";
import { galleryAllowed } from "./design/gallery-gate.ts";
import { draftLinkId, draftViewId, openDraftView, plainClick } from "./draft-view.ts";

const VIEW_EVENT = "otto:draft-view";
// 부품 견본 지면(#/design): 시험 모드(127.0.0.1)에서만. 따로 떼어 받아 운영 첫 화면 묶음에는 들어가지 않는다.
const DesignGallery = lazy(() => import("./design/gallery.tsx").then((m) => ({ default: m.DesignGallery })));
const isGallery = () => location.hash.startsWith("#/design") && galleryAllowed(location.hostname);
// 렌즈 견본 지면(#/design/lens/<id> — D2-4): 같은 문(시험 모드에서만). 기록장 틀(records/book)이 서면 함께 지운다.
const LensPreview = lazy(() => import("./records/lenses/preview.tsx").then((m) => ({ default: m.LensPreview })));

export function Root() {
  const [viewId, setViewId] = useState<string | null>(() => draftViewId(location.hash));
  const [gallery, setGallery] = useState(isGallery);
  // 파일 탭 「새 창」(O-24): #/file-window/<호스트>/<세션>/<경로> — 목록 없이 그 파일만
  const [fileWin, setFileWin] = useState(() => fileWindowOf(location.hash));
  useEffect(() => {
    const sync = () => {
      setViewId(draftViewId(location.hash));
      setGallery(isGallery());
      setFileWin(fileWindowOf(location.hash));
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    window.addEventListener(VIEW_EVENT, sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
      window.removeEventListener(VIEW_EVENT, sync);
    };
  }, []);
  const inApp = viewId === null;
  useEffect(() => {
    if (!inApp) return;
    const onClick = (e: MouseEvent) => {
      if (!plainClick(e)) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      const id = draftLinkId(a?.getAttribute("href"), location.origin);
      if (!id) return;
      e.preventDefault();
      openDraftView(id, {
        origin: location.origin,
        // 넓은 화면은 따로 창. iOS 홈 화면 앱은 창을 띄우면 앱 밖 Safari(로그인 따로)로 가서 같은 창으로
        separate: matchMedia("(min-width: 900px)").matches && !(navigator as { standalone?: boolean }).standalone,
        open: (url, name, features) => window.open(url, name, features),
        push: (hash) => {
          history.pushState({ draftView: true }, "", hash);
          window.dispatchEvent(new Event(VIEW_EVENT));
        },
        screenW: screen.availWidth,
        screenH: screen.availHeight,
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [inApp]);
  if (fileWin) return <FileWindow key={`${fileWin.host}/${fileWin.sessionId}/${fileWin.path}`} {...fileWin} />;
  if (gallery)
    return (
      <Suspense fallback={null}>
        {location.hash.startsWith("#/design/lens") ? <LensPreview /> : <DesignGallery />}
      </Suspense>
    );
  return viewId ? <DraftWindow key={viewId} id={viewId} /> : <App />;
}

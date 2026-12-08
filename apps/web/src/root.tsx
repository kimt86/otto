// 맨 위(모모 root.tsx 그대로, docs/migration.md U17): 주소가 #/draft-view/<id> 면 시안 전용 보기(앱 틀 없음), 아니면 앱 틀(App.tsx).
// 앱을 띄운 동안은 문서 전체의 링크 누름을 먼저 보고(capture) OTTO 시안 링크면 전용 보기로 연다(draft-view.ts).
import { useEffect, useState } from "react";
import { App } from "./App.tsx";
import { DraftWindow } from "./cc-screen/draft-window.tsx";
import { draftLinkId, draftViewId, openDraftView, plainClick } from "./draft-view.ts";

const VIEW_EVENT = "otto:draft-view";

export function Root() {
  const [viewId, setViewId] = useState<string | null>(() => draftViewId(location.hash));
  useEffect(() => {
    const sync = () => setViewId(draftViewId(location.hash));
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
  return viewId ? <DraftWindow key={viewId} id={viewId} /> : <App />;
}

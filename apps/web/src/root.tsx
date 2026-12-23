// 맨 위(모모 root.tsx 그대로, docs/migration.md U17): 주소가 #/draft-view/<id> 면 시안 전용 보기(앱 틀 없음), #/file-window/… 면 파일 하나 창(O-24), 아니면 앱 틀(App.tsx).
// 앱을 띄운 동안은 문서 전체의 링크 누름을 먼저 보고(capture) OTTO 시안 링크면 전용 보기로 연다(draft-view.ts).
// 자체 로그인(O-51 ②-1): /api/auth/state 를 보고 주인이 없거나 마법사를 마치지 않았으면 마법사, 로그인 전이면 로그인 화면(setup/).
// Access 운영은 지난번에 본 길이 access 면 상태를 묻지 않고 앱을 바로 띄운다(첫 화면이 기다리지 않게 — 처음 한 번만 묻는다).
// 주인 언어·시간대(O-51 ②-2a): 상태의 language·timeZone 을 넣고 localStorage 에 둔다(다음에 열 때 기다리지 않게).
//   처음이라 둔 언어가 없으면 상태가 올 때까지 그리지 않는다(영어 브라우저의 한국어 주인에게 영어가 번쩍이지 않게). 서버에 닿지 않으면 브라우저 언어.
//   Access 운영(상태를 기다리지 않는 길)도 뒤에서 한 번 물어 바뀐 언어·시간대를 넣는다.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { App } from "./App.tsx";
import { DraftWindow } from "./cc-screen/draft-window.tsx";
import { FileWindow } from "./cc-screen/files-tab.tsx";
import { fileWindowHash, fileWindowOf } from "./cc-screen/files-model.ts";
import { fileLinkOf, openFileWindow, separateWindow } from "./cc-screen/file-window.ts";
import { galleryAllowed } from "./design/gallery-gate.ts";
import { draftLinkId, draftViewId, openDraftView, plainClick } from "./draft-view.ts";
import { doorFor, type Door } from "./setup/door.ts";
import { AUTH_MODE_KEY, isSetupHash, setupApi, type AuthState } from "./setup/setup-api.ts";
import { browserLang, cachedLang, switchLanguage } from "./i18n.ts";
import { applyOwnerTimeZone } from "./owner-tz.ts";

// 로그인·마법사는 그 화면이 필요할 때만 받는다(운영 첫 화면 묶음에 넣지 않음)
const LoginScreen = lazy(() => import("./setup/login.tsx").then((m) => ({ default: m.LoginScreen })));
const SetupWizard = lazy(() => import("./setup/wizard.tsx").then((m) => ({ default: m.SetupWizard })));

function cachedMode(): string | null {
  try {
    return localStorage.getItem(AUTH_MODE_KEY);
  } catch {
    return null;
  }
}

/** 상태의 주인 언어·시간대를 화면에 넣는다(글 묶음을 받은 뒤 돌아온다) */
async function applyOwner(s: Pick<AuthState, "language" | "timeZone">): Promise<void> {
  applyOwnerTimeZone(s.timeZone);
  await switchLanguage(s.language);
}

/** 언어 준비: 둔 언어가 있으면 그것(en 은 글 묶음을 받은 뒤), 없으면 상태(useDoor)를 기다린다 */
function useLangBoot(): [boolean, (ok: boolean) => void] {
  const [ready, setReady0] = useState(() => cachedLang() === "ko");
  // 상태가 언어를 정했으면 뒤늦은 브라우저 언어 타이머가 덮지 않게(함정: 정한 en 을 2.5초 뒤 ko 로 되돌렸다)
  const decided = useRef(false);
  const setReady = useCallback((ok: boolean) => {
    decided.current = true;
    setReady0(ok);
  }, []);
  useEffect(() => {
    const c = cachedLang();
    if (c === "en") void switchLanguage("en", false).then(() => setReady0(true));
    if (c) return;
    // 상태가 늦거나 오지 않으면 브라우저 언어로(2.5초)
    const timer = setTimeout(() => {
      if (!decided.current) void switchLanguage(browserLang(), false).then(() => setReady0(true));
    }, 2500);
    return () => clearTimeout(timer);
  }, []);
  return [ready, setReady];
}

function useDoor(onLang: (ok: boolean) => void): [Door, () => void] {
  const [door, setDoor] = useState<Door>(() => (cachedMode() === "builtin" || isSetupHash(location.hash) ? { kind: "wait" } : { kind: "app" }));
  const check = useCallback(
    (doorToo = true) => {
      void setupApi.state().then(async (r) => {
        if (!r.ok) {
          if (!cachedLang()) await switchLanguage(browserLang(), false);
          onLang(true);
          if (doorToo) setDoor({ kind: "app" });
          return;
        }
        try {
          localStorage.setItem(AUTH_MODE_KEY, r.value.mode);
        } catch {
          /* 저장 못 해도 다음에 다시 물을 뿐 */
        }
        await applyOwner(r.value);
        onLang(true);
        if (doorToo) setDoor(doorFor(r.value, isSetupHash(location.hash)));
      });
    },
    [onLang],
  );
  useEffect(() => {
    if (cachedMode() !== "access" || isSetupHash(location.hash)) check();
    else check(false);
    const onHash = () => {
      if (isSetupHash(location.hash)) check();
      else setDoor((d) => (d.kind === "setup" && !d.first ? { kind: "app" } : d));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [check]);
  return [door, check];
}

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
  const [langReady, setLangReady] = useLangBoot();
  const [door, recheck] = useDoor(setLangReady);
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
  const inFile = fileWin !== null;
  useEffect(() => {
    if (!inApp) return;
    const onClick = (e: MouseEvent) => {
      if (!plainClick(e)) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      // 위쪽 탭은 링크가 아니라 탭 고르기다. 파일이나 시안을 보던 탭의 주소도 파일·시안 주소라, 거르지 않으면 탭이 켜지지 않고 새 창만 뜬다
      if (a?.closest("[data-tab-link]")) return;
      // 파일 링크는 그 파일만 보이는 창으로(O-90). 세션 글의 경로(data-otto-path)는 relay 에 물어야 해서 path-links.tsx 가 연다
      const file = a && !a.closest("[data-otto-path], [data-files-stay]") ? fileLinkOf(a.getAttribute("href"), location.origin) : null;
      if (file && (inFile || separateWindow())) {
        e.preventDefault();
        // 파일 창 안의 링크는 그 창에서 넘어간다. tab-nav 등 뒤의 누름 처리로 가지 않게 여기서 끝낸다
        e.stopPropagation();
        if (inFile) location.hash = fileWindowHash(file.host, file.sessionId, file.path, file.line);
        else openFileWindow(file)?.go(file);
        return;
      }
      const id = draftLinkId(a?.getAttribute("href"), location.origin);
      if (!id) return;
      e.preventDefault();
      openDraftView(id, {
        origin: location.origin,
        // 넓은 화면은 따로 창. iOS 홈 화면 앱은 창을 띄우면 앱 밖 Safari(로그인 따로)로 가서 같은 창으로
        separate: separateWindow(),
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
  }, [inApp, inFile]);
  if (fileWin) return <FileWindow key={`${fileWin.host}/${fileWin.sessionId}/${fileWin.path}`} {...fileWin} />;
  if (gallery)
    return (
      <Suspense fallback={null}>
        {location.hash.startsWith("#/design/lens") ? <LensPreview /> : <DesignGallery />}
      </Suspense>
    );
  if (viewId) return <DraftWindow key={viewId} id={viewId} />;
  if (door.kind === "wait" || !langReady) return null;
  if (door.kind === "login")
    return (
      <Suspense fallback={null}>
        <LoginScreen state={door.state} onIn={recheck} />
      </Suspense>
    );
  if (door.kind === "setup")
    return (
      <Suspense fallback={null}>
        <SetupWizard
          state={door.state}
          onDone={() => {
            history.replaceState(null, "", "#/today");
            recheck();
          }}
          {...(door.first ? {} : { onClose: () => (location.hash = "#/settings") })}
        />
      </Suspense>
    );
  return <App />;
}

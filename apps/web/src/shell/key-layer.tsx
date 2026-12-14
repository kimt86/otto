// 단축키 층(O-38): window keydown 하나(keys.ts createKeymap) + 「G…」 표시 + 단축키 표(? · ⌘K 「단축키」 · 나와 OTTO).
// 자리는 useRovingList(J/K 목록)·useKeyAction(N·[ ])으로 등록한다. 폰(손가락만)에서는 표시를 숨긴다(keys.css).
import { voiceMode } from "../voice/voice-mode.ts";
import { toggleVoiceAnywhere } from "../voice/voice-toggle.tsx";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { createKeymap, domKeyEnv, KEYSHEET_EVENT, registerAction, registerList, sheetGroups, type GoTarget, type KeyActionName } from "./keys.ts";
import { useT } from "../i18n.ts";
import "./keys.css";

/**
 * J/K 로 움직일 목록 등록(화면이 떠 있는 동안). root = 그릇(ref 또는 고르개 — ref 를 내릴 수 없는 Page 꼴 화면),
 * items = 줄 고르개(그릇 안에서 찾는다), open = Enter 로 누를 줄 안 요소(줄이 a·button 이면 필요 없다)
 */
export function useRovingList(root: RefObject<HTMLElement | null> | string, o: { items: string; open?: string; enabled?: boolean }): void {
  const { items, open, enabled = true } = o;
  useEffect(() => {
    if (!enabled) return;
    const el = typeof root === "string" ? () => document.querySelector<HTMLElement>(root) : () => root.current;
    return registerList({ el, items, ...(open ? { open } : {}) });
  }, [root, items, open, enabled]);
}

/** N(새로)·[ ](옆 세션) 등록 — 나중에 등록한(더 깊은) 화면이 받는다. fn 이 null 이면 등록하지 않는다 */
export function useKeyAction(name: KeyActionName, fn: (() => void) | null): void {
  const ref = useRef(fn);
  ref.current = fn;
  const on = fn !== null;
  useEffect(() => {
    if (!on) return;
    return registerAction(name, () => ref.current?.());
  }, [name, on]);
}

export function KeyLayer({ go, back, fallbackNew, findKey }: { go: (to: GoTarget) => void; back: () => boolean; fallbackNew: () => boolean; findKey: string }) {
  const [pending, setPending] = useState(false);
  const [sheet, setSheet] = useState(false);
  const sheetRef = useRef(false);
  sheetRef.current = sheet;
  const p = useRef({ go, back, fallbackNew });
  p.current = { go, back, fallbackNew };
  useEffect(() => {
    const on = createKeymap(
      domKeyEnv({
        go: (to) => p.current.go(to),
        back: () => p.current.back(),
        fallbackNew: () => p.current.fallbackNew(),
        voice: toggleVoiceAnywhere,
        sheetOpen: () => sheetRef.current,
        setSheet: (o) => {
          sheetRef.current = o;
          setSheet(o);
        },
        setPending,
      }),
    );
    const open = () => {
      sheetRef.current = true;
      setSheet(true);
    };
    window.addEventListener("keydown", on);
    window.addEventListener(KEYSHEET_EVENT, open);
    return () => {
      window.removeEventListener("keydown", on);
      window.removeEventListener(KEYSHEET_EVENT, open);
    };
  }, []);
  return (
    <>
      {pending && (
        <div className="key-pending" role="status" aria-live="polite">
          <kbd>G</kbd>…
        </div>
      )}
      {sheet && <KeySheet findKey={findKey} onClose={() => setSheet(false)} />}
    </>
  );
}

/** 단축키 표: 가운데 뜨는 한 장. Esc·? 로 닫음(KeyLayer), 바깥을 누르거나 「닫기」 */
export function KeySheet({ findKey, onClose, portal = true }: { findKey: string; onClose: () => void; portal?: boolean }) {
  const t = useT();
  const groups = useMemo(() => sheetGroups(findKey, voiceMode.supported), [findKey]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  }, []);
  const node = (
    <div className="keysheet" onClick={onClose}>
      <div className="keysheet__box" role="dialog" aria-modal="true" aria-labelledby="keysheet-title" tabIndex={-1} ref={box} onClick={(e) => e.stopPropagation()}>
        <div className="keysheet__head">
          <h2 className="t-title keysheet__title" id="keysheet-title">
            {t("shell.shortcuts")}
          </h2>
          <button type="button" className="d-word" onClick={onClose}>
            {t("shell.close")}
          </button>
        </div>
        <p className="t-caption keysheet__note">{t("shell.shortcutsNote")}</p>
        <div className="keysheet__groups">
          {groups.map((g) => (
            <section key={g.title} className="keysheet__group" aria-label={g.title}>
              <p className="t-label keysheet__eyebrow">{g.title}</p>
              <ul>
                {g.rows.map((r) => (
                  <li key={r.label} className="keysheet__row">
                    <span className="keysheet__keys">
                      {r.keys.map((k, i) => (
                        <kbd key={i}>{k}</kbd>
                      ))}
                    </span>
                    <span className="t-ui keysheet__label">{r.label}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
  return portal && typeof document !== "undefined" ? createPortal(node, document.body) : node;
}

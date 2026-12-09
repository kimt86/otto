// 터미널 열쇠 줄 — 폰 자판에 없는 키. 낱말·괘선 꼴(docs/design.md §1 「글이 UI 다」): 상자 없이 키 이름만 늘어놓고
// 사이를 1px 세로 괘선으로 가른다. 「실행」은 많이 쓰니 밀리지 않게 오른쪽 끝에 고정, 인주 글.
// 키가 터미널의 입력 초점을 뺏지 않게 pointerdown 에서 기본 동작을 막는다(아이폰 자판이 닫히지 않게).
import type { PointerEvent } from "react";
import { KEYS } from "./terminal-screen.ts";

export interface TermKey {
  label: string;
  data: string;
  /** 화면 읽기용 이름(label 이 기호일 때) */
  aria?: string;
}

/** 왼쪽부터: 자주 쓰는 순. Ctrl 은 「자판」 바로 뒤가 아니라 Tab 묶음 뒤(실수로 켜지 않게) */
export const KEY_ROW: TermKey[] = [
  { label: "Esc", data: KEYS.esc },
  { label: "Tab", data: KEYS.tab },
  { label: "⇧Tab", data: KEYS.shiftTab, aria: "Shift+Tab" },
];
export const ARROWS: TermKey[] = [
  { label: "^C", data: KEYS.ctrlC, aria: "Ctrl+C" },
  { label: "←", data: KEYS.left, aria: "왼쪽" },
  { label: "↑", data: KEYS.up, aria: "위" },
  { label: "↓", data: KEYS.down, aria: "아래" },
  { label: "→", data: KEYS.right, aria: "오른쪽" },
];

export function TermKeys({
  onKey,
  onFocus,
  ctrl,
  onCtrl,
}: {
  onKey: (data: string) => void;
  onFocus: () => void;
  ctrl: boolean;
  onCtrl: (on: boolean) => void;
}) {
  const press = (data: string) => (e: PointerEvent) => {
    e.preventDefault();
    onKey(data);
  };
  return (
    <div className="tk" role="toolbar" aria-label="터미널 키">
      <div className="tk__scroll">
        <button type="button" className="tk__key tk__key--word" onPointerDown={(e) => (e.preventDefault(), onFocus())} aria-label="자판 열기">
          자판
        </button>
        {KEY_ROW.map((k) => (
          <button type="button" key={k.label} className="tk__key" onPointerDown={press(k.data)} aria-label={k.aria}>
            {k.label}
          </button>
        ))}
        <button
          type="button"
          className="tk__key tk__key--toggle"
          aria-pressed={ctrl}
          onPointerDown={(e) => {
            e.preventDefault();
            onCtrl(!ctrl);
            onFocus();
          }}
        >
          Ctrl
        </button>
        {ARROWS.map((k) => (
          <button type="button" key={k.label} className="tk__key" onPointerDown={press(k.data)} aria-label={k.aria}>
            {k.label}
          </button>
        ))}
      </div>
      <button type="button" className="tk__key tk__key--enter" onPointerDown={press(KEYS.enter)} aria-label="Enter">
        실행
      </button>
    </div>
  );
}

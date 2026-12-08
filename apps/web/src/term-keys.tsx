// 터미널 아래 키 줄 — 폰 자판에 없는 키. 세션 터미널과 OTTO 전용 셸이 같이 쓴다.
// 버튼이 터미널의 입력 초점을 뺏지 않게 pointerdown 에서 기본 동작을 막는다(아이폰 자판이 닫히지 않게).
import type { PointerEvent } from "react";
import { KEYS } from "./terminal-screen.ts";

const KEY_ROW: { label: string; data: string; aria?: string }[] = [
  { label: "Esc", data: KEYS.esc },
  { label: "Tab", data: KEYS.tab },
  { label: "⇧Tab", data: KEYS.shiftTab, aria: "Shift+Tab" },
];
const ARROWS: { label: string; data: string; aria: string }[] = [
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
    <div className="term__keys" role="toolbar" aria-label="터미널 키">
      <div className="term__scroll">
        <button className="term__key term__key--wide" onPointerDown={(e) => (e.preventDefault(), onFocus())} aria-label="자판 열기">
          ⌨
        </button>
        {KEY_ROW.map((k) => (
          <button key={k.label} className="term__key" onPointerDown={press(k.data)} aria-label={k.aria}>
            {k.label}
          </button>
        ))}
        <button
          className={`term__key ${ctrl ? "term__key--on" : ""}`}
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
          <button key={k.label} className="term__key" onPointerDown={press(k.data)} aria-label={k.aria}>
            {k.label}
          </button>
        ))}
      </div>
      {/* Enter 는 가장 많이 쓰니 밀리지 않게 오른쪽 끝에 고정 */}
      <button className="term__key term__key--enter" onPointerDown={press(KEYS.enter)} aria-label="Enter">
        ⏎
      </button>
    </div>
  );
}

// 폰 「글 고르기」 판 — 터미널 화면(term/term-view.tsx)을 길게 누르면 뜬다. xterm 은 터치 고르기가 없어서, 글을 브라우저가 고를 수 있게 펼친다.
import { useEffect, useRef } from "react";
import { WordLinks, type WordLinkProps } from "./design/index.ts";
import { t as tr, useT } from "./i18n.ts";
import { copyText } from "./shell-clipboard.ts";

/** 폰 「글 고르기」 판에 펼친 글(접힌 줄은 합침)과 누른 줄 */
interface Pick {
  lines: string[];
  at: number;
}

/**
 * 폰 「글 고르기」 판: 터미널 글을 브라우저가 고를 수 있는 글로 펼친다. 누른 줄을 골라 두고, 사용자가 손잡이로 넓혀 「복사」.
 * 단추를 누르는 순간 고른 것이 풀릴 수 있어(iOS) 고른 글은 selectionchange 때마다 적어 둔다.
 */
export function ShellPick({ pick, font, onClose, onCopied }: { pick: Pick; font: number; onClose: () => void; onCopied: () => void }) {
  useT();
  const body = useRef<HTMLDivElement>(null);
  const chosen = useRef("");
  useEffect(() => {
    const el = body.current;
    const line = el?.children[Math.min(pick.at, pick.lines.length - 1)];
    if (!el || !line) return;
    line.scrollIntoView?.({ block: "center" });
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(line);
    sel?.removeAllRanges();
    sel?.addRange(r);
    chosen.current = sel?.toString() ?? "";
    const onSel = () => {
      const s = window.getSelection();
      if (s && s.rangeCount && el.contains(s.anchorNode) && s.toString()) chosen.current = s.toString();
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, [pick]);
  const copy = (all: boolean) => {
    const text = all ? pick.lines.join("\n") : chosen.current;
    if (!text) return;
    void copyText(text).then((ok) => {
      if (!ok) return;
      onCopied();
      onClose();
    });
  };
  const words: WordLinkProps[] = [
    { label: tr("session.shellViewCopy"), seal: true, ariaLabel: tr("session.shellViewCopyAria"), onClick: () => copy(false) },
    { label: tr("session.shellViewCopyAll"), onClick: () => copy(true) },
    { label: tr("session.shellViewClose"), onClick: onClose },
  ];
  return (
    <div className="shv__pick" role="dialog" aria-label={tr("session.shellViewPick")} onClick={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      <div className="shv__pickbar">
        <span className="t-caption shv__pickhint">{tr("session.shellViewPickHint")}</span>
        <WordLinks items={words} className="shv__wordlist" />
      </div>
      <div className="shv__picktext" ref={body} style={{ fontSize: `${font}px` }}>
        {pick.lines.map((l, i) => (
          <div key={i} className="shv__pickline">
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

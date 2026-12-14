// 대화방 공통 부품(2026-12-04 리디자인 2단위): 세션 대화(cc-screen/turn.tsx) · OTTO 와의 대화(otto-chat.tsx)가 같이 쓴다.
//   MeBubble  내 말풍선(오른쪽, 옆에 보낸 시각)
//   ReplyRow  상대의 답 한 차례(얼굴 한 번 + 그 옆으로 말풍선·칩·카드가 쌓인다)
//   MdBubbles 답 글(마크다운): 글은 말풍선, 맨 앞 줄에서 시작하는 코드 블록·표는 말풍선 밖 첨부 카드 — 길어도 접지 않는다
//   ToolChip  도구 묶음 칩(접힌 details — 누르면 도구 줄)
//   CardDock  입력창 바로 위에 붙는 승인·질문 카드 자리
// 모양은 chat-parts.css(모모 cc-screen.css 의 「대화방 구조」 묶음 — ccs-req · ccs-reply · ccs-bubble · ccs-attach · ccs-tools · ccs-dock 을 옮김).
import type { ComponentProps, ReactNode } from "react";
import type { Components } from "react-markdown";
import Markdown from "react-markdown";
import { Icon } from "./ui/icon.tsx";
import { language, t } from "./i18n.ts";
import "./chat-parts.css";

export interface TextSeg {
  kind: "prose" | "code" | "table";
  text: string;
}

const FENCE = /^(`{3,}|~{3,})/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * 답 글(마크다운)을 말풍선에 들어갈 글과 말풍선 밖 첨부 카드(코드 블록·표)로 나눈다.
 * 줄 맨 앞(들여쓰기 없음)에서 시작하는 ``` 블록과, 빈 줄 뒤에 오는 표만 뗀다 — 목록 안에 들여쓴 코드·표는 글과 함께 말풍선 안에 남는다.
 * 닫히지 않은 ``` 는 글 끝까지 코드로 본다(마크다운 규칙과 같다). 나눈 조각을 차례로 이으면 원래 글의 내용이 빠짐없이 남는다.
 */
export function splitBlocks(md: string): TextSeg[] {
  const lines = md.split("\n");
  const out: TextSeg[] = [];
  let prose: string[] = [];
  const flush = () => {
    const t = prose.join("\n").replace(/^\n+|\s+$/g, "");
    if (t.trim()) out.push({ kind: "prose", text: t });
    prose = [];
  };
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!;
    const f = line.match(FENCE);
    if (f) {
      const mark = f[1]!;
      let j = i + 1;
      while (j < lines.length) {
        const l = lines[j]!.trimEnd();
        if (l[0] === mark[0] && /^(`+|~+)$/.test(l) && l.length >= mark.length) break;
        j++;
      }
      flush();
      out.push({ kind: "code", text: lines.slice(i, Math.min(j + 1, lines.length)).join("\n") });
      i = j + 1;
      continue;
    }
    const blankBefore = prose.length === 0 || prose.at(-1)!.trim() === "";
    if (blankBefore && line.includes("|") && !/^\s/.test(line) && i + 1 < lines.length && lines[i + 1]!.includes("-") && lines[i + 1]!.includes("|") && TABLE_SEP.test(lines[i + 1]!)) {
      let j = i + 2;
      while (j < lines.length && lines[j]!.trim() !== "" && !FENCE.test(lines[j]!)) j++;
      flush();
      out.push({ kind: "table", text: lines.slice(i, j).join("\n") });
      i = j;
      continue;
    }
    prose.push(line);
    i++;
  }
  flush();
  return out;
}

/** 말풍선 옆 시각(오전 10:42). 시각을 모르면 빈 글 */
export function bubbleTime(at: string): string {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const h = d.getHours();
  const p = { h: h % 12 === 0 ? 12 : h % 12, m: String(d.getMinutes()).padStart(2, "0") };
  return h < 12 ? t("otto.bubbleAm", p) : t("otto.bubblePm", p);
}

/** 내 말풍선: 오른쪽, 옆에 보낸 시각(at 을 모르면 없음) */
export function MeBubble({ at = "", title, className, children }: { at?: string; title?: string | undefined; className?: string | undefined; children: ReactNode }) {
  const time = bubbleTime(at);
  return (
    <div className={`ccs-req${className ? ` ${className}` : ""}`} title={title}>
      {time && (
        <time className="ccs-req__time" dateTime={at}>
          {time}
        </time>
      )}
      <div className="ccs-req__bubble">{children}</div>
    </div>
  );
}

/** 상대의 답 한 차례: 얼굴 한 번, 그 옆에 조각들. after 는 조각 아래 작은 글(출처·비용 등) */
export function ReplyRow({ avatar, className, after, live = false, children }: { avatar: ReactNode; className?: string | undefined; after?: ReactNode; live?: boolean; children: ReactNode }) {
  return (
    <div className={`ccs-reply${className ? ` ${className}` : ""}`} aria-live={live ? "polite" : undefined}>
      {avatar}
      <div className="ccs-reply__main">
        <div className="ccs-reply__body">{children}</div>
        {after}
      </div>
    </div>
  );
}

/** 답 글: 글은 말풍선(ccs-bubble), 코드 블록·표는 첨부 카드(ccs-attach — 대화 칸 폭, 카드 안에서 가로로 굴림) */
export function MdBubbles({ text, plugins, components }: { text: string; plugins: NonNullable<ComponentProps<typeof Markdown>["remarkPlugins"]>; components: Components }) {
  return (
    <>
      {splitBlocks(text).map((seg, i) => (
        <div key={i} className={seg.kind === "prose" ? "ccs-bubble" : `ccs-attach ccs-attach--${seg.kind}`}>
          {/* sd__reply: 마크다운 글꼴·여백(공용) */}
          <div className="ccs-reply__text sd__reply">
            <Markdown remarkPlugins={plugins} components={components}>
              {seg.text}
            </Markdown>
          </div>
        </div>
      ))}
    </>
  );
}

/** 도구 묶음 칩: 「도구 N개를 썼습니다」 + 도구 이름. 접힌 details 라 누르면 children(도구 줄들)이 보인다. aside 는 접혀 있어도 보일 것(링크·단추) */
export function ToolChip({ label, names, running = false, failed = false, aside, children }: { label: ReactNode; names?: string; running?: boolean; failed?: boolean; aside?: ReactNode; children: ReactNode }) {
  return (
    <details className={`ccs-tools${running ? " ccs-tools--running" : ""}${failed ? " ccs-tools--failed" : ""}`}>
      <summary className="ccs-tools__chip">
        <span className="ccs-tools__label">{label}</span>
        {names && <span className="ccs-tools__names">{names}</span>}
        {aside}
        <Icon name="chevronDown" size={13} className="ccs-tools__chev" />
      </summary>
      <div className="ccs-tools__rows">{children}</div>
    </details>
  );
}

/** 목적격 조사: 한글 끝 글자에 받침이 있으면 「을」, 없으면 「를」. 한글이 아니면 띄우고 「를」(「Bash 를」) */
function objectOf(name: string): string {
  const c = name.charCodeAt(name.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return `${name} 를`; // i18n-ignore — 한국어 조사(ko 에서만 부름)
  return `${name}${(c - 0xac00) % 28 ? "을" : "를"}`; // i18n-ignore
}

/**
 * 칩 글: 몇 개를 썼는지, 도는 것이 있으면 「쓰는 중」, 실패 수.
 * 하나뿐이면(one — 그 도구 이름) 수 대신 이름으로: 「Bash 를 썼습니다」 · 「Bash 를 쓰는 중」 · 「Bash 를 썼습니다, 실패」(12-04 6단위 — 하나도 칩으로 통일)
 */
export function toolChipLabel(total: number, running: boolean, failed: number, one?: string): string {
  if (total === 1 && one) {
    const obj = language() === "ko" ? objectOf(one) : one;
    return (running ? t("otto.toolOneRunning", { obj }) : t("otto.toolOneDone", { obj })) + (failed ? t("otto.toolFailed") : "");
  }
  return (running ? t("otto.toolsRunning", { count: total }) : t("otto.toolsDone", { count: total })) + (failed ? t("otto.toolsFailed", { count: failed }) : "");
}

/** 칩에 보일 도구 이름: 나온 차례, 겹치면 한 번, 셋까지 + 「외 n」. 도구가 하나뿐이면 이름이 칩 글에 있으므로 비운다 */
export function toolChipNames(all: string[]): string {
  if (all.length === 1) return "";
  const names = [...new Set(all)];
  return names.length > 3 ? t("otto.toolNamesMore", { names: names.slice(0, 3).join(", "), count: names.length - 3 }) : names.join(", ");
}

/** 입력창 바로 위 승인·질문 카드 자리(기록을 굴려도 그 자리). 카드가 없으면 그리지 않는다 */
export function CardDock({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <div className="ccs-top ccs-dock">{children}</div>;
}

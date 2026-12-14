// 슬래시 명령 목록 상자(2차 B, 원문 4.4절): 입력창 위에 뜨는 listbox. 줄마다 이름(맞은 곳 강조)·설명(한 줄 말줄임)·출처 배지·종류.
// 장비에서 온 글(이름·설명)은 React 글(textContent)로만 넣는다. 누르면(폰 포함) 넣기만 하고 보내지 않는다 — 입력창 초점은 지킨다.
import { useEffect } from "react";
import type { CommandsStatus } from "./use-commands.ts";
import { KIND_LABEL, SOURCE_LABEL, splitHit, type SlashMatch } from "./slash.ts";
import { t, useT } from "../i18n.ts";

export const SLASH_LIST_ID = "ccs-slash-list";
export const slashOptionId = (i: number) => `ccs-slash-opt-${i}`;

/** 목록 아래 한 줄: 받는 중·못 받음(내장만)·맞는 것 없음 */
export function slashNote(status: CommandsStatus, q: string, count: number): string | null {
  if (count === 0) return q ? t("session.slashListNoMatch", { q }) : t("session.slashListNone");
  if (status.kind === "loading") return t("session.slashListLoading");
  if (status.kind === "fallback") return t("session.slashListFallback", { reason: status.reason });
  return null;
}

export function SlashList({
  matches,
  active,
  status,
  q,
  onPick,
  onHover,
}: {
  matches: SlashMatch[];
  active: number;
  status: CommandsStatus;
  q: string;
  onPick: (m: SlashMatch) => void;
  onHover: (i: number) => void;
}) {
  const t = useT();
  // 고른 줄이 늘 보이게
  useEffect(() => {
    document.getElementById(slashOptionId(active))?.scrollIntoView?.({ block: "nearest" });
  }, [active, matches.length]);
  const note = slashNote(status, q, matches.length);
  return (
    <div className="ccs-slash">
      <div className="ccs-slash__list" role="listbox" id={SLASH_LIST_ID} aria-label={t("session.slashListAria")}>
        {matches.map((m, i) => {
          const [pre, hit, post] = splitHit(m);
          return (
            <button
              key={m.item.name}
              type="button"
              role="option"
              id={slashOptionId(i)}
              aria-selected={i === active}
              className={`ccs-slash__opt${i === active ? " ccs-slash__opt--on" : ""}`}
              data-name={m.item.name}
              tabIndex={-1}
              // 목록을 눌러도 입력창 초점(키보드)을 지킨다
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== active && onHover(i)}
              onClick={() => onPick(m)}
            >
              <span className="ccs-slash__top">
                <span className="ccs-slash__name">
                  {pre}
                  {hit && <mark className="ccs-slash__hit">{hit}</mark>}
                  {post}
                </span>
                <span className="ccs-slash__tags">
                  <span className={`ccs-slash__src ccs-slash__src--${m.item.source}`}>{SOURCE_LABEL[m.item.source]}</span>
                  <span className="ccs-slash__kind">{KIND_LABEL[m.item.kind]}</span>
                </span>
              </span>
              {m.item.description && (
                <span className="ccs-slash__desc" title={m.item.description}>
                  {m.item.description}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {note && <p className="ccs-slash__note">{note}</p>}
    </div>
  );
}

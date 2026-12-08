// 설정 화면의 접힘 칸(docs/settings-ia.md §2): `[>] 제목 · 요약`(펼치면 아이콘이 돈다 — 리디자인 S2c, 글자 ▸ 대신 아이콘). 처음 펼칠 때 안을 그리고(안 연 칸은 API 도 안 부름), 한 번 그린 뒤엔 접어도 그대로 둔다
// (편집 중인 글라스 배치·고른 힌트가 접었다 펴도 남게). `?open=<id>` 면 펼친 채 연다.
import { useState, type ReactNode } from "react";
import { Icon } from "./ui/icon.tsx";

export function Fold({
  id,
  title,
  sum,
  open: openAtStart = false,
  advanced = false,
  children,
}: {
  id: string;
  title: string;
  /** 접혀 있어도 보이는 요약 한 줄 */
  sum?: string | undefined;
  open?: boolean;
  /** 고급(드문 일·위험한 일) — 맨 아래, 옅게 */
  advanced?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(openAtStart);
  const [seen, setSeen] = useState(openAtStart);
  return (
    <details
      className={advanced ? "fold fold--adv" : "fold"}
      id={`fold-${id}`}
      open={open}
      onToggle={(e) => {
        const o = e.currentTarget.open;
        setOpen(o);
        if (o) setSeen(true);
      }}
    >
      <summary className="fold__sum">
        <Icon name="chevronRight" size={16} className="fold__chev" />
        <span className="fold__title">{title}</span>
        {sum && <span className="fold__note">{sum}</span>}
      </summary>
      {seen && <div className="fold__body">{children}</div>}
    </details>
  );
}

// OTTO 여백 단(넓은 화면 오른쪽 360px) — docs/design.md §4.3·§5.6.
// 대화가 늘 열려 있다: 위 맥락 눈썹 글(「오늘을 보며」), 가운데 대화와 영수증, 맨 아래 OTTO 줄.
// 대화 논리는 chat-sheet.tsx ChatSheetHost 를 그대로 꽂는다(variant "margin"). 비어 있으면 오늘 OTTO 가 먼저 한 말(브리핑·점검)과
// 지금 자리에 맞는 제안 문장 셋(누르면 OTTO 줄에 채워짐).
import { useEffect, useState } from "react";
import { api, type Message } from "../api.ts";
import type { Tab } from "../nav.ts";
import { OttoDot } from "../design/otto-dot.tsx";
import { fillLine } from "./line-events.ts";

/** 자리마다 제안 문장 셋(§5.6 빈 상태) */
export const SUGGEST: Record<Tab, string[]> = {
  today: ["오늘 뭐부터 할까요?", "밀린 것 정리해 줘", "오늘 일정 사이에 빈 시간은?"],
  plan: ["이번 주 목표 같이 잡자", "이번 달 어디까지 왔어?", "올해 목표 다시 보자"],
  records: ["이번 달 식비 얼마야?", "이번 주 운동 몇 번 했어?", "지난달 이맘때랑 비교해 줘"],
  errands: ["확인할 심부름 있어?", "어제 끝난 심부름 결과 모아 줘", "이번 주에 시킨 심부름 보여 줘"],
  workshop: ["승인 기다리는 세션 보여 줘", "어제 끝난 일 정리해 줘", "조용한 프로젝트 중 정리할 것은?"],
  heard: ["오늘 들은 것 요점만", "회의에서 나온 할 일은?", "어제 대화 다시 보여 줘"],
  settings: ["OTTO 가 나에 대해 아는 것은?", "브리핑 시각 바꾸고 싶어", "알림이 너무 많아"],
};

/** 마크다운 꾸밈을 걷어낸 첫 두세 문장(순수) */
export function plainLead(md: string, max = 3): string {
  const plain = md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*>]\s+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const parts = plain.match(/[^.!?。！？]+[.!?。！？]?/g) ?? [plain];
  return parts.slice(0, max).join("").trim();
}

/** 오늘(KST 날짜 같음) OTTO 가 먼저 한 말 — 새 것부터 셋 */
export function todaysWords(msgs: Message[], now: number): { id: string; at: string; text: string }[] {
  const day = (t: number) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
  const today = day(now);
  return msgs
    .filter((m) => m.role === "assistant" && m.status === "complete" && m.content.trim() && day(Date.parse(m.createdAt)) === today)
    .slice(-3)
    .reverse()
    .map((m) => ({ id: m.id, at: new Date(Date.parse(m.createdAt) + 9 * 3600_000).toISOString().slice(11, 16), text: plainLead(m.content) }));
}

/** 여백 단이 비었을 때 */
export function MarginEmpty({ tab, now }: { tab: Tab; now: number }) {
  const [words, setWords] = useState<{ id: string; at: string; text: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    api
      .otto()
      .then((r) => live && setWords(todaysWords(r.messages, Date.now())))
      .catch(() => live && setWords([]));
    return () => {
      live = false;
    };
  }, []);
  const said = words ?? [];
  return (
    <div className="shell-margin-empty">
      {said.length > 0 ? (
        <ol className="shell-margin-empty__said" aria-label="오늘 OTTO 가 한 말">
          {said.map((w, i) => (
            <li key={w.id} className="shell-said" style={{ "--i": i } as React.CSSProperties}>
              <span className="t-label shell-said__at">{w.at}</span>
              <p className="shell-said__text">
                {i === 0 && <OttoDot size={8} label="" />}
                {w.text}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        words !== null && (
          <p className="shell-said__text shell-said__text--quiet">
            <OttoDot size={8} label="" />
            {now ? "무엇이든 적거나 물어보세요. 지금 보는 화면을 같이 봅니다." : ""}
          </p>
        )
      )}
      <div className="shell-suggest" aria-label="이렇게 물어보세요">
        {SUGGEST[tab].map((s) => (
          <button key={s} type="button" className="shell-suggest__line" onClick={() => fillLine(s)}>
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

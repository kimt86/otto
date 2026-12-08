// G2 화면 → 대화 칸 아래 「받아쓴 원문」 #/heard/talks/raw(예전 설정 → G2 → 대화): 상시 청취로 받아쓴 문장을 대화(120초 조용하면 끊김)로 묶어 날짜별로 보여 준다(core g2/conversations.ts, 상시 청취 ③).
// 모모가 남길지 버릴지 판단한다(④, 지우지 않고 표시만). 사용자이 "남길 것/버릴 것"을 고르면 판단과 비교해 위에 어긋난 수를 보인다 —
// "남길 걸 버림"이 0 이어야 한다(Omi 검증 방식). 펼치면 문장마다 시각·말한 사람. 사람 번호는 Soniox 연결마다 새로 매겨져서(조용해 연결이 닫혔다 열리면) 같은 번호라도 다른 사람일 수 있다.
import { useCallback, useEffect, useState } from "react";
import { api, AuthError, type ListenConversation, type ListenSegment } from "./api.ts";
import { Icon } from "./ui/icon.tsx";

const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hm = (iso: string, sec = false) =>
  new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", ...(sec ? { second: "2-digit" } : {}), hour12: false });
const BY: Record<string, string> = { rule: "규칙", llm: "AI", fail_open: "판단 실패로" };
const verdictText = (c: ListenConversation) =>
  c.decision === null ? (c.status === "open" ? "" : "판단 중") : `${BY[c.decidedBy ?? ""] ?? ""} ${c.decision === "keep" ? "남김" : "버림"}`.trim();

const span = (a: string, b: string) => {
  const m = Math.round((Date.parse(b) - Date.parse(a)) / 60_000);
  return m < 1 ? "1분 안" : m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
};

export function G2Conversations({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  const [day, setDay] = useState(today);
  const [list, setList] = useState<ListenConversation[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [segs, setSegs] = useState<ListenSegment[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const fail = useCallback((e: unknown) => (e instanceof AuthError ? onError(e) : setProblem(e instanceof Error ? e.message : String(e))), [onError]);

  useEffect(() => {
    let alive = true;
    api
      .g2Conversations(day)
      .then((r) => alive && (setList(r.conversations), setProblem(null)))
      .catch(fail);
    return () => {
      alive = false;
    };
  }, [day, refreshKey, fail]);

  // 펼친 대화: 진행 중이면 새 문장이 올 때마다 다시
  const openConv = list?.find((c) => c.id === open);
  const openKey = openConv ? `${openConv.id}:${openConv.segments}` : "";
  useEffect(() => {
    if (open === null) return;
    let alive = true;
    api
      .g2Conversation(open)
      .then((r) => alive && setSegs(r.segments))
      .catch(fail);
    return () => {
      alive = false;
    };
  }, [open, openKey, fail]);

  const label = (c: ListenConversation, l: "keep" | "discard") => {
    const next = c.label === l ? null : l;
    setList((xs) => xs?.map((x) => (x.id === c.id ? { ...x, label: next } : x)) ?? xs);
    api.g2Label(c.id, next).catch(fail);
  };
  const judged = list?.filter((c) => c.decision) ?? [];
  const labeled = judged.filter((c) => c.label);
  const lostKeeps = labeled.filter((c) => c.label === "keep" && c.decision === "discard").length;
  const keptJunk = labeled.filter((c) => c.label === "discard" && c.decision === "keep").length;

  const toggle = (id: number) => {
    setSegs(null);
    setOpen(open === id ? null : id);
  };

  return (
    <div className="g2conv">
      <div className="g2conv__head">
        <h3>날짜별 원문</h3>
        <div className="row row--tight">
          <button className="link g2conv__nav" onClick={() => setDay(shiftDay(day, -1))} aria-label="전날">
            <Icon name="chevronLeft" size={18} />
          </button>
          <span className="g2conv__day">{day === today() ? "오늘" : day}</span>
          <button className="link g2conv__nav" onClick={() => setDay(shiftDay(day, 1))} disabled={day >= today()} aria-label="다음 날">
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </div>
      <p className="hint">받아쓴 문장을 2분 넘게 조용하면 끊어 대화 하나로 묶습니다.</p>
      {list?.length === 0 && <p className="hint">이날은 대화가 없습니다.</p>}
      {judged.length > 0 && (
        <p className="g2conv__score">
          OTTO 판단 {judged.length}개(버림 {judged.filter((c) => c.decision === "discard").length}), 내가 고른 것 {labeled.length}개
          {labeled.length > 0 && (
            <>
              {" "}
             , <span className={lostKeeps ? "g2conv__bad" : undefined}>남길 걸 버림 {lostKeeps}</span>, 버릴 걸 남김 {keptJunk}
            </>
          )}
        </p>
      )}
      <ul className="g2conv__list">
        {list?.map((c) => (
          <li key={c.id} className={[open === c.id ? "is-open" : "", c.decision === "discard" ? "is-discarded" : ""].join(" ").trim() || undefined}>
            <button className="g2conv__item" onClick={() => toggle(c.id)} aria-expanded={open === c.id}>
              <span className="g2conv__when">
                {hm(c.startedAt)}–{hm(c.endedAt)}, {span(c.startedAt, c.endedAt)}, {c.segments}문장
                {c.status === "open" && <em className="g2conv__live">이어지는 중</em>}
                {verdictText(c) && <em className={`g2conv__verdict g2conv__verdict--${c.decision ?? "wait"}`}>{verdictText(c)}</em>}
              </span>
              <span className="g2conv__preview">{c.preview}</span>
            </button>
            {c.decision && (
              <div className="g2conv__judge">
                {c.decisionReason && <span className="g2conv__reason">{c.decisionReason}</span>}
                <span className="g2conv__mine" role="group" aria-label="내 판단">
                  <button className={`tag${c.label === "keep" ? " is-on" : ""}`} aria-pressed={c.label === "keep"} onClick={() => label(c, "keep")}>
                    남길 것
                  </button>
                  <button className={`tag${c.label === "discard" ? " is-on" : ""}`} aria-pressed={c.label === "discard"} onClick={() => label(c, "discard")}>
                    버릴 것
                  </button>
                </span>
              </div>
            )}
            {open === c.id && (
              <div className="g2caps g2conv__body">
                {segs === null ? (
                  <p className="hint">불러오는 중</p>
                ) : (
                  segs.map((s, i) => {
                    const prev = segs[i - 1];
                    const turn = !!prev && (prev.stream !== s.stream || prev.speaker !== s.speaker);
                    return (
                      <p key={s.id} className={turn ? "g2conv__turn" : undefined}>
                        <time>{hm(s.startAt, true)}</time>
                        {s.speaker && <span className="g2conv__who">{s.speaker}</span>}
                        {s.text}
                      </p>
                    );
                  })
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {problem && <p className="flash flash--bad">{problem}</p>}
    </div>
  );
}

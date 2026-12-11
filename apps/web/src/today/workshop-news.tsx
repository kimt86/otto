// 작업실 소식 — docs/design.md §5.1-6. 장 「작업실」. 「그 밖」 한 줄이 맨 위, 프로젝트마다 이름(명조) + 요약 한 문장 + 세션 줄.
// 차례는 core 그대로(최근 활동). 승인·질문 카드를 기다리는 세션이 있으면 이름 앞 인주 점 + 줄 끝 「승인 기다림」, 누르면 그 세션이 바로 열린다
// (사실만 — O-30 「내 차례」 판단 없음).
// 24시간 조용한 것은 「조용한 프로젝트 4」 한 줄(누르면 이름만 펼친다). 프로젝트가 하나도 없으면 장을 그리지 않는다.
import { Chapter } from "../design/index.ts";
import type { BoardProject, TodayBoard } from "./today-api.ts";
import { boardOrder, boardSessionHash, othersHash, projectHash } from "./today-model.ts";

/** 「그 밖」 한 줄 글: 「맡긴 일 2 · 하는 중 1 · 확인 카드 1」 */
export function othersWords(o: NonNullable<TodayBoard["others"]>): string {
  const parts: string[] = [];
  if (o.approvals.count) parts.push(`확인 카드 ${o.approvals.count}`);
  if (o.aside.running) parts.push(`맡긴 일 도는 중 ${o.aside.running}`);
  else if (o.aside.total) parts.push(`맡긴 일 ${o.aside.total}`);
  if (o.aside.failed) parts.push(`확인 필요 ${o.aside.failed}`);
  return parts.join(" · ");
}

/** 세션 줄 caption: 「세션 3 · 승인 기다림 1 · 회의록 2」 — 세션 이름은 늘어놓지 않는다(한 줄에 잘리지 않게) */
export function sessionWords(p: BoardProject): string {
  const parts: string[] = [];
  if (p.sessions.length) parts.push(`세션 ${p.sessions.length}`);
  const asks = p.sessions.filter((s) => s.state === "needs_attention").length;
  if (asks) parts.push(`승인 기다림 ${asks}`);
  const working = p.sessions.filter((s) => s.state === "working").length;
  if (working) parts.push(`도는 중 ${working}`);
  const errors = p.sessions.filter((s) => s.state === "error").length;
  if (errors) parts.push(`오류 ${errors}`);
  if (p.notes) parts.push(p.notes.live ? "회의 중" : `회의록 ${p.notes.count}`);
  if (p.asideRunning) parts.push(`맡긴 일 ${p.asideRunning}`);
  return parts.join(" · ");
}

/** 승인을 기다리는 세션이 있으면 그 세션 주소, 아니면 프로젝트 방 */
export const projectTarget = (p: BoardProject): string => {
  const s = p.approvals ? p.sessions.find((x) => x.state === "needs_attention") : undefined;
  return s ? boardSessionHash(s) : projectHash(p.id);
};

function ProjectLine({ p }: { p: BoardProject }) {
  const mine = p.approvals > 0;
  const line = p.doing ?? p.summary;
  const sess = sessionWords(p);
  return (
    <li className={`today-ws__proj${mine ? " today-ws__proj--ask" : ""}`} data-project={p.id}>
      <a className="today-ws__link" href={projectTarget(p)}>
        <span className="today-ws__head">
          <span className="today-ws__name">
            {mine && <span className="today-ws__dot" aria-hidden="true" />}
            {p.name}
          </span>
          {mine && <span className="t-label t-seal today-ws__turn">승인 기다림</span>}
        </span>
        {line && <span className="t-body today-ws__summary">{line}</span>}
        {sess && <span className="t-caption today-ws__sessions">{sess}</span>}
      </a>
    </li>
  );
}

export function WorkshopNews({ board, quietOpen, onQuiet }: { board: TodayBoard; quietOpen: boolean; onQuiet: () => void }) {
  const ps = boardOrder(board.projects);
  const awake = ps.filter((p) => !p.folded || p.approvals > 0);
  const quiet = ps.filter((p) => p.folded && !p.approvals);
  const others = board.others ? othersWords(board.others) : "";
  if (!ps.length && !others) return null;
  return (
    <div className="today-ws" data-part="workshop">
      <Chapter title="작업실" link={{ label: "전부 보기", href: "#/workshop" }} className="today-ws__chapter">
        {others && board.others && (
          <a className="today-ws__others" href={othersHash(board.others)} data-block="others">
            <span className="t-label">그 밖</span>
            <span className="t-ui today-ws__others-text">{others}</span>
          </a>
        )}
        {awake.length > 0 && (
          <ul className="today-ws__list">
            {awake.map((p) => (
              <ProjectLine key={p.id} p={p} />
            ))}
          </ul>
        )}
        {quiet.length > 0 && (
          <div className="today-ws__quiet">
            <button type="button" className="today-ws__quiet-head" aria-expanded={quietOpen} onClick={onQuiet}>
              <span className="t-ui">조용한 프로젝트</span>
              <span className="today-ws__quiet-n">{quiet.length}</span>
            </button>
            {quietOpen && (
              <p className="today-ws__quiet-names">
                {quiet.map((p, i) => (
                  <span key={p.id}>
                    {i > 0 && <span aria-hidden="true"> · </span>}
                    <a href={projectHash(p.id)}>{p.name}</a>
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
      </Chapter>
    </div>
  );
}

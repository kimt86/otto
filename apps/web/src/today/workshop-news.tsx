// 작업실 소식 — docs/design.md §5.1-6. 장 「작업실」. 「그 밖」 한 줄이 맨 위, 프로젝트마다 이름(명조) + 요약 한 문장 + 세션 줄.
// 차례는 core 그대로(최근 활동). 질문·승인 카드를 기다리는 세션이 있으면 줄 강조 + 이름 옆 「질문」·「승인」(asking.tsx, O-68) + 줄 아래 「● 질문 · 세션 이름 →」(O-47, 누르면 그 세션),
// 줄 몸통은 프로젝트 방(사실만 — O-30 「내 차례」 판단 없음).
// 24시간 조용한 것은 「조용한 프로젝트 4」 한 줄(누르면 이름만 펼친다). 프로젝트가 하나도 없으면 장을 그리지 않는다.
import { Chapter } from "../design/index.ts";
import { t, useT } from "../i18n.ts";
import { AskRow, askRowFace, useSessionTitle } from "../projects/ask-row.tsx";
import { RunMark, runHl, useRunning } from "../running.tsx";
import { AskMark, askHl, useAsking } from "../asking.tsx";
import type { BoardProject, TodayBoard } from "./today-api.ts";
import { boardOrder, othersHash, projectHash } from "./today-model.ts";

/** 「그 밖」 한 줄 글: 「맡긴 일 2 · 하는 중 1 · 확인 카드 1」 */
export function othersWords(o: NonNullable<TodayBoard["others"]>): string {
  const parts: string[] = [];
  if (o.approvals.count) parts.push(t("today.approvalCards", { count: o.approvals.count }));
  if (o.aside.running) parts.push(t("today.errandsRunning", { count: o.aside.running }));
  else if (o.aside.total) parts.push(t("today.errandsCount", { count: o.aside.total }));
  if (o.aside.failed) parts.push(t("today.needsCheckCount", { count: o.aside.failed }));
  return parts.join(" · ");
}

/** 세션 줄 caption: 「세션 3 · 승인 기다림 1 · 회의록 2」 — 세션 이름은 늘어놓지 않는다(한 줄에 잘리지 않게) */
export function sessionWords(p: BoardProject): string {
  const parts: string[] = [];
  if (p.sessions.length) parts.push(t("today.sessionsCount", { count: p.sessions.length }));
  const asks = p.sessions.filter((s) => s.state === "needs_attention").length;
  if (asks) parts.push(t("today.awaitingCount", { count: asks }));
  const working = p.sessions.filter((s) => s.state === "working").length;
  if (working) parts.push(t("today.workingCount", { count: working }));
  const errors = p.sessions.filter((s) => s.state === "error").length;
  if (errors) parts.push(t("today.errorsCount", { count: errors }));
  if (p.notes) parts.push(p.notes.live ? t("today.meetingLive") : t("today.notes", { count: p.notes.count }));
  if (p.asideRunning) parts.push(t("today.errandsCount", { count: p.asideRunning }));
  return parts.join(" · ");
}

function ProjectLine({ p }: { p: BoardProject }) {
  const asks = useAsking();
  // 질문·승인 카드를 기다리는 세션이 있는 줄(O-68): 줄 강조 + 이름 옆 낱말 표 + 아래 한 줄
  const asking = asks.many(p.sessions);
  const mine = !!asking;
  const titleOf = useSessionTitle();
  const ask = mine ? askRowFace(p.sessions, titleOf, asks.of) : null;
  const line = p.doing ?? p.summary;
  const running = useRunning().count(p.sessions);
  const sess = sessionWords(p);
  return (
    <li className={`today-ws__proj${mine ? " today-ws__proj--ask" : ""}${askHl(asking)}${runHl(!asking && running > 0)}`} data-project={p.id}>
      <a className="today-ws__link" href={projectHash(p.id)}>
        <span className="today-ws__head">
          <span className="today-ws__name">
            {p.name}
            <AskMark kind={asking} />
            <RunMark n={running} />
          </span>
        </span>
        {line && <span className="t-body today-ws__summary">{line}</span>}
        {sess && <span className="t-caption today-ws__sessions">{sess}</span>}
      </a>
      <AskRow face={ask} />
    </li>
  );
}

export function WorkshopNews({ board, quietOpen, onQuiet }: { board: TodayBoard; quietOpen: boolean; onQuiet: () => void }) {
  const t = useT();
  const ps = boardOrder(board.projects);
  const asks = useAsking();
  const waits = (p: BoardProject) => p.approvals > 0 || !!asks.many(p.sessions);
  const awake = ps.filter((p) => !p.folded || waits(p));
  const quiet = ps.filter((p) => p.folded && !waits(p));
  const others = board.others ? othersWords(board.others) : "";
  if (!ps.length && !others) return null;
  return (
    <div className="today-ws" data-part="workshop">
      <Chapter title={t("today.workshop")} link={{ label: t("today.seeAll"), href: "#/workshop" }} className="today-ws__chapter">
        {others && board.others && (
          <a className="today-ws__others" href={othersHash(board.others)} data-block="others">
            <span className="t-label">{t("today.others")}</span>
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
              <span className="t-ui">{t("today.quietProjects")}</span>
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

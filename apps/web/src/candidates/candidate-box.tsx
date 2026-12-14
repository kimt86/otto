// 후보함 펼침(U35b — 공용 부품). 오늘 탭 「후보 N」 줄을 누르면 펼치고, U44 들은 것 대화 상세가 같은 부품으로 그 대화의 후보를 보인다.
// 줄마다: 종류(할 일·약속·기록) · 글 · 날짜(있으면) · 어느 대화에서 나왔나 한 줄(누르면 #/heard/talks/<id>) · 넣기·버리기.
// 부품은 상태 없다(목록·누르는 중 번호를 prop 으로). 단추 일은 candidateActions — 시험은 이것을 가짜 API 로 부른다.
// 넣기·버리기는 pending 줄에만 단추가 있다(이미 넣은·버린 줄은 표시만 — U44 대화 상세는 모든 상태를 보인다).
import { wallClock } from "@otto/shared/tz";
import { talkHash } from "../nav.ts";
import { Button } from "../ui/button.tsx";
import type { Candidate, CandidatesApi } from "./candidates-api.ts";
import "./candidates.css";

const KIND_KO: Record<Candidate["kind"], string> = { todo: "할 일", promise: "약속", record: "기록" };
export const candidateKindText = (k: Candidate["kind"]) => KIND_KO[k] ?? k;

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 「어느 대화에서 나왔나」 한 줄: "12월 8일(화) 14:05 대화, 주간 회의" · 대화가 없으면(손으로 넣은 후보) null */
export function candidateSource(c: Pick<Candidate, "talk">): string | null {
  if (!c.talk) return null;
  const t = Date.parse(c.talk.startedAt);
  const when = Number.isNaN(t)
    ? null
    : (() => {
        const d = wallClock(t);
        return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${DAYS[d.getUTCDay()]}) ${d.toISOString().slice(11, 16)}`;
      })();
  const head = when ? `${when} 대화` : "대화";
  return c.talk.title ? `${head}, ${c.talk.title}` : head;
}

/** 줄 메타(쉼표): "약속, 12월 12일 15:00, 가짜앱" */
export function candidateMeta(c: Pick<Candidate, "kind" | "dueDate" | "dueTime" | "projectName">): string {
  const parts: string[] = [candidateKindText(c.kind)];
  if (c.dueDate) {
    const [, m, d] = c.dueDate.split("-");
    parts.push(`${Number(m)}월 ${Number(d)}일${c.dueTime ? ` ${c.dueTime}` : ""}`);
  }
  if (c.projectName) parts.push(c.projectName);
  return parts.join(", ");
}

export interface CandidateActions {
  accept(id: number): Promise<void>;
  drop(id: number): Promise<void>;
}

/**
 * 넣기·버리기 단추 일. 성공하면 onDecided(core 가 준 바뀐 후보, 넣기면 만든 할 일)를 부른다 — 부르는 쪽이 목록에서 빼고 수를 고친다.
 * busy 는 누르는 중인 번호(두 번 누름 막기 — core 도 pending 에서만 받는다).
 */
export function candidateActions(
  a: Pick<CandidatesApi, "accept" | "drop">,
  o: { onDecided: (c: Candidate, todo: { id: number; title: string } | null) => void; onError: (e: unknown) => void; busy?: (id: number | null) => void },
): CandidateActions {
  const run = async (id: number, f: () => Promise<void>) => {
    o.busy?.(id);
    try {
      await f();
    } catch (e) {
      o.onError(e);
    } finally {
      o.busy?.(null);
    }
  };
  return {
    accept: (id) =>
      run(id, async () => {
        const r = await a.accept(id);
        o.onDecided(r.candidate, r.todo);
      }),
    drop: (id) =>
      run(id, async () => {
        const r = await a.drop(id);
        o.onDecided(r.candidate, null);
      }),
  };
}

const STATUS_KO: Record<Candidate["status"], string> = { pending: "", accepted: "넣음", dropped: "버림" };

export function CandidateBox({
  items,
  act,
  busy = null,
  empty = "기다리는 후보가 없어요",
  showSource = true,
}: {
  /** null 이면 받는 중 */
  items: Candidate[] | null;
  act: CandidateActions;
  busy?: number | null;
  empty?: string;
  /** 대화 상세 안에서는 출처 줄이 그 대화라 끈다(U44) */
  showSource?: boolean;
}) {
  if (!items) return <p className="cand-muted" data-block="candidate-box">후보를 불러오는 중…</p>;
  if (!items.length)
    return (
      <p className="cand-muted" data-block="candidate-box">
        {empty}
      </p>
    );
  return (
    <ul className="cand-box" data-block="candidate-box">
      {items.map((c) => {
        const src = showSource ? candidateSource(c) : null;
        return (
          <li key={c.id} className={`cand-row cand-row--${c.status}`} data-candidate={c.id}>
            <div className="cand-row__main">
              <span className="cand-row__text">{c.text}</span>
              <small className="cand-small">{candidateMeta(c)}</small>
              {src && c.talk && (
                <a className="cand-row__src" href={talkHash(c.talk.id)} data-talk={c.talk.id}>
                  {src}
                </a>
              )}
            </div>
            {c.status === "pending" ? (
              <div className="cand-row__acts">
                <Button size="sm" variant="secondary" icon="plus" busy={busy === c.id} disabled={busy !== null} data-cand-accept={c.id} onClick={() => void act.accept(c.id)}>
                  넣기
                </Button>
                <Button size="sm" variant="ghost" icon="x" disabled={busy !== null} data-cand-drop={c.id} onClick={() => void act.drop(c.id)}>
                  버리기
                </Button>
              </div>
            ) : (
              <small className="cand-small cand-row__state">{STATUS_KO[c.status]}</small>
            )}
          </li>
        );
      })}
    </ul>
  );
}

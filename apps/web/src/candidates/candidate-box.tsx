// 후보함 펼침(U35b — 공용 부품). 오늘 탭 「후보 N」 줄을 누르면 펼치고, U44 들은 것 대화 상세가 같은 부품으로 그 대화의 후보를 보인다.
// 줄마다: 종류(할 일·약속·기록) · 글 · 날짜(있으면) · 어느 대화에서 나왔나 한 줄(누르면 #/heard/talks/<id>) · 넣기·버리기.
// 부품은 상태 없다(목록·누르는 중 번호를 prop 으로). 단추 일은 candidateActions — 시험은 이것을 가짜 API 로 부른다.
// 넣기·버리기는 pending 줄에만 단추가 있다(이미 넣은·버린 줄은 표시만 — U44 대화 상세는 모든 상태를 보인다).
import { wallClock } from "@otto/shared/tz";
import { t, useT } from "../i18n.ts";
import { talkHash } from "../nav.ts";
import { monthDay, monthParam, weekdayShort } from "../today/dates.ts";
import { Button } from "../ui/button.tsx";
import type { Candidate, CandidatesApi } from "./candidates-api.ts";
import "./candidates.css";

const KIND_KO: Record<Candidate["kind"], string> = {
  get todo() {
    return t("today.kindTodo");
  },
  get promise() {
    return t("today.kindPromise");
  },
  get record() {
    return t("today.kindRecord");
  },
  get decision() {
    return t("today.kindDecision");
  },
  get fact() {
    return t("today.kindFact");
  },
  get question() {
    return t("today.kindQuestion");
  },
};
export const candidateKindText = (k: Candidate["kind"]) => KIND_KO[k] ?? k;

/** 「어느 대화에서 나왔나」 한 줄: "12월 8일(화) 14:05 대화, 주간 회의" · 대화가 없으면(손으로 넣은 후보) null */
export function candidateSource(c: Pick<Candidate, "talk">): string | null {
  if (!c.talk) return null;
  const ms = Date.parse(c.talk.startedAt);
  const when = Number.isNaN(ms)
    ? null
    : (() => {
        const d = wallClock(ms);
        return t("today.candWhen", { m: monthParam(d.getUTCMonth() + 1), d: d.getUTCDate(), wd: weekdayShort(d.getUTCDay()), time: d.toISOString().slice(11, 16) });
      })();
  const head = when ? t("today.talkAt", { when }) : t("today.talk");
  return c.talk.title ? `${head}, ${c.talk.title}` : head;
}

/** 줄 메타(쉼표): "약속, 12월 12일 15:00, 가짜앱" */
export function candidateMeta(c: Pick<Candidate, "kind" | "dueDate" | "dueTime" | "projectName">): string {
  const parts: string[] = [candidateKindText(c.kind)];
  if (c.dueDate) {
    const [, m, d] = c.dueDate.split("-");
    parts.push(`${monthDay(Number(m), Number(d))}${c.dueTime ? ` ${c.dueTime}` : ""}`);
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

const STATUS_KO: Record<Candidate["status"], string> = {
  pending: "",
  get accepted() {
    return t("today.candAccepted");
  },
  get dropped() {
    return t("today.candDropped");
  },
  get later() {
    return t("today.candLater");
  },
};

export function CandidateBox({
  items,
  act,
  busy = null,
  empty,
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
  const t = useT();
  if (!items) return <p className="cand-muted" data-block="candidate-box">{t("today.candLoading")}</p>;
  if (!items.length)
    return (
      <p className="cand-muted" data-block="candidate-box">
        {empty ?? t("today.candEmpty")}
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
                  {t("today.candAdd")}
                </Button>
                <Button size="sm" variant="ghost" icon="x" disabled={busy !== null} data-cand-drop={c.id} onClick={() => void act.drop(c.id)}>
                  {t("today.candDrop")}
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

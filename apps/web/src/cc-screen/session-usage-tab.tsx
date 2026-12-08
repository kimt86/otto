// 세션 옆 칸 「사용량」 탭(OTTO U41): 이 세션의 컨텍스트 · 이번 주기 토큰(이 세션 · 이 프로젝트) + 사용량 화면(#/workshop/usage) 링크.
// 자료는 사용량 화면과 같은 GET /api/cc/tokens?range=cycle(core cc/tokens.ts) — 탭이 보일 때만 읽는다. 세션 줄은 새로 처리한 양 상위 10개에 들 때만 있다.
import { useEffect, useState } from "react";
import { freshTokens, type TokenSummary } from "@otto/shared/cc-tokens";
import { api, AuthError, NotFoundError, type CcSession } from "../api.ts";
import { WORKSHOP_USAGE_HASH } from "../nav.ts";
import { ctxText } from "../sessions.tsx";
import { Empty, LinkButton, Skeleton } from "../ui/index.ts";
import { tokenShort } from "./usage.tsx";

/** 이 세션이 속한 프로젝트 이름 후보(relay 는 저장소 폴더 이름을 프로젝트로 적는다) */
const projectNames = (s: Pick<CcSession, "workspace" | "cwd">): string[] => {
  const folder = s.cwd?.replace(/\/+$/, "").split("/").pop() ?? null;
  return [s.workspace, folder].filter((x): x is string => !!x);
};

/** 탭에 보일 줄(순수 함수 — 시험이 본다) */
export function sessionUsageRows(s: Pick<CcSession, "host" | "sessionId" | "workspace" | "cwd" | "ctx">, t: TokenSummary | null): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (s.ctx) rows.push({ label: "컨텍스트", value: ctxText(s.ctx).replace(/^컨텍스트 /, "") });
  if (!t) return rows;
  const mine = t.topSessions.find((x) => x.host === s.host && x.sessionId === s.sessionId);
  rows.push({ label: "이 세션(이번 주기)", value: mine ? tokenShort(freshTokens(mine)) : "상위 10개 밖" });
  const names = projectNames(s);
  const proj = t.byProject.find((p) => names.includes(p.project));
  if (proj) rows.push({ label: `${proj.project} 프로젝트`, value: `${tokenShort(freshTokens(proj))}, 세션 ${proj.sessions}개` });
  rows.push({ label: "전체(이번 주기)", value: tokenShort(freshTokens(t.totals)) });
  return rows;
}

export function SessionUsageTab({ s, refreshKey, onError }: { s: CcSession; refreshKey: number; onError: (e: unknown) => void }) {
  const [data, setData] = useState<TokenSummary | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "old" | "failed">("loading");
  useEffect(() => {
    let alive = true;
    api
      .ccTokens("cycle")
      .then((t) => {
        if (!alive) return;
        setData(t);
        setState("ok");
      })
      .catch((e: unknown) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        setState(e instanceof NotFoundError ? "old" : "failed");
      });
    return () => {
      alive = false;
    };
  }, [refreshKey, onError]);
  const rows = sessionUsageRows(s, data);
  return (
    <section className="ui-card ccs-side-card ccs-usagetab" aria-label="사용량">
      {state === "loading" && !rows.length ? (
        <Skeleton height={80} />
      ) : rows.length ? (
        <dl className="ccs-info">
          {rows.map((r) => (
            <div key={r.label} className="ccs-usagetab__row">
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Empty icon="chart" title={state === "old" ? "OTTO 서버가 아직 옛 버전입니다" : "사용량을 읽지 못했습니다"} />
      )}
      <LinkButton size="sm" variant="ghost" icon="chart" href={WORKSHOP_USAGE_HASH}>
        사용량 화면에서 자세히
      </LinkButton>
    </section>
  );
}

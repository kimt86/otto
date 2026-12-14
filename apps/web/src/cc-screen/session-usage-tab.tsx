// 세션 옆 칸 「사용량」 탭(OTTO U41): 이 세션의 컨텍스트 · 이번 주기 토큰(이 세션 · 이 프로젝트) + 사용량 화면(#/workshop/usage) 링크.
// 자료는 사용량 화면과 같은 GET /api/cc/tokens?range=cycle(core cc/tokens.ts) — 탭이 보일 때만 읽는다. 세션 줄은 새로 처리한 양 상위 10개에 들 때만 있다.
import { useEffect, useState } from "react";
import { freshTokens, type TokenSummary } from "@otto/shared/cc-tokens";
import { api, AuthError, NotFoundError, type CcSession } from "../api.ts";
import { WORKSHOP_USAGE_HASH } from "../nav.ts";
import { ctxText } from "../sessions.tsx";
import { WordLink } from "../design/index.ts";
import { tokenShort } from "./usage.tsx";
import { t as tr, useT } from "../i18n.ts";
import "./usage.css";

/** 이 세션이 속한 프로젝트 이름 후보(relay 는 저장소 폴더 이름을 프로젝트로 적는다) */
const projectNames = (s: Pick<CcSession, "workspace" | "cwd">): string[] => {
  const folder = s.cwd?.replace(/\/+$/, "").split("/").pop() ?? null;
  return [s.workspace, folder].filter((x): x is string => !!x);
};

/** 탭에 보일 줄(순수 함수 — 시험이 본다) */
export function sessionUsageRows(s: Pick<CcSession, "host" | "sessionId" | "workspace" | "cwd" | "ctx">, sum: TokenSummary | null): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  // ctxText 는 앞머리 「컨텍스트 」(en 「Context 」)를 붙인다 — 값 칸에서는 뗀다
  if (s.ctx) rows.push({ label: tr("session.sessionUsageTabContext"), value: ctxText(s.ctx).replace(/^(컨텍스트|Context) /, "") });
  if (!sum) return rows;
  const mine = sum.topSessions.find((x) => x.host === s.host && x.sessionId === s.sessionId);
  rows.push({ label: tr("session.sessionUsageTabThisSession"), value: mine ? tokenShort(freshTokens(mine)) : tr("session.sessionUsageTabNotTop") });
  const names = projectNames(s);
  const proj = sum.byProject.find((p) => names.includes(p.project));
  if (proj) rows.push({ label: tr("session.sessionUsageTabProject", { project: proj.project }), value: tr("session.sessionUsageTabProjectValue", { tokens: tokenShort(freshTokens(proj)), count: proj.sessions }) });
  rows.push({ label: tr("session.sessionUsageTabTotal"), value: tokenShort(freshTokens(sum.totals)) });
  return rows;
}

export function SessionUsageTab({ s, refreshKey, onError }: { s: CcSession; refreshKey: number; onError: (e: unknown) => void }) {
  const t = useT();
  const [data, setData] = useState<TokenSummary | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "old" | "failed">("loading");
  useEffect(() => {
    let alive = true;
    api
      .ccTokens("cycle")
      .then((sum) => {
        if (!alive) return;
        setData(sum);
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
    <section className="ccu-tab" aria-label={t("session.sessionUsageTabLabel")}>
      {rows.length ? (
        <dl className="ccu-tab__rows">
          {rows.map((r) => (
            <div key={r.label} className="ccu-tab__row t-body">
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      ) : state === "loading" ? null : (
        <p className="t-body ccu-tab__none">{state === "old" ? t("session.sessionUsageTabOld") : t("session.sessionUsageTabFailed")}</p>
      )}
      <p className="ccu-tab__more">
        <WordLink label={t("session.sessionUsageTabMore")} href={WORKSHOP_USAGE_HASH} />
      </p>
    </section>
  );
}

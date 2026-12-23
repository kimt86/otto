// 세션 묶음 판(O-98) — 한 세션이 하루에 보낸 보고를 판 하나에. 왼쪽은 그날 보고의 첫 줄들, 오른쪽은 고른 보고(처음엔 가장 새 것).
//   맨 위 띠는 오늘 건너뛰기: 브리핑 · 세션 · 내 말.
import { useContext, useState } from "react";
import { readPage, withoutName, type SayFace } from "@otto/shared/say-page";
import { sessionDisplayName } from "@otto/shared/workspace";
import type { Message } from "../api.ts";
import { AskMark, useAsking } from "../asking.tsx";
import { WordLink } from "../design/words.tsx";
import { useT } from "../i18n.ts";
import { sessionHash } from "../nav.ts";
import { isRunning, RunMark, RunRing } from "../running.tsx";
import { SessionsContext } from "../sessions.tsx";
import { useLayout } from "../shell/frame.tsx";
import { hhmm } from "./conversation-model.ts";
import { Receipts, type ReceiptActs } from "./receipt-line.tsx";
import { answerOf, namesOf, waitsMe, type Bundle, type Jump } from "./say-model.ts";
import { OttoLine } from "./turn.tsx";

/** 왼쪽 목록에 먼저 보이는 보고 수 */
export const REPORTS_FIRST = 6;
/** 폰은 목록이 새 보고 위에 쌓이므로 바로 앞 것까지만 — 결론이 첫 화면에 있게(O-100) */
export const REPORTS_FIRST_PHONE = 2;

/** 지면이 읽는 대화 전체의 값 */
export interface PageData {
  faces: Record<string, SayFace>;
  messages: readonly Message[];
  /** 세션에 바로 보내기(승인 카드 없음 — 사용자가 누른 것이다) */
  toSession: (host: string, sessionId: string, text: string) => Promise<void>;
  /** OTTO 에게 말하기. 답하는 중이면 null */
  toOtto: ((text: string) => void) | null;
}

function useSession(b: Pick<Bundle, "host" | "sessionId">) {
  return useContext(SessionsContext).find((s) => s.host === b.host && s.sessionId === b.sessionId) ?? null;
}
/** 판의 이름: 지금 세션 이름, 목록에 없으면 첫 줄의 `이름` */
function useBundle(b: Bundle, page: PageData) {
  const t = useT();
  const s = useSession(b);
  const last = b.items.at(-1)!;
  const answer = answerOf(last.m, page.faces[last.id]?.asks, page.messages);
  const said = /^`([^`\n]{1,40})`/.exec(readPage(last.m.content).title)?.[1];
  const own = namesOf(s);
  return { s, name: s ? sessionDisplayName(s) : (said ?? t("otto.sayGoneSession")), names: said && !s ? [said] : own, waits: waitsMe(last.m, page.faces[last.id], answer, s) };
}

export function BundlePanel({ b, page, acts, googleBroken, foundId, freshId, docsAt }: { b: Bundle; page: PageData; acts?: ReceiptActs; googleBroken: boolean; foundId: string | null; freshId: string | null; docsAt: (m: Message) => ReadonlySet<string> }) {
  const t = useT();
  const asking = useAsking();
  const { s, name, names, waits } = useBundle(b, page);
  /** 고른 보고. 찾기가 다른 말을 가리키면 풀린다 */
  const [pick, setPick] = useState<{ id: string; found: string | null } | null>(null);
  const [all, setAll] = useState(false);
  const last = b.items.at(-1)!;
  const has = (id: string | null | undefined) => b.items.find((x) => x.id === id);
  const cur = (pick && pick.found === foundId ? has(pick.id) : undefined) ?? has(foundId) ?? last;
  const at = b.items.indexOf(cur);
  const first = useLayout() === "phone" ? REPORTS_FIRST_PHONE : REPORTS_FIRST;
  const from = all ? 0 : Math.max(0, Math.min(b.items.length - first, at));
  const answer = answerOf(cur.m, page.faces[cur.id]?.asks, page.messages, b.items[at + 1]?.at);
  const card = asking.of({ host: b.host, sessionId: b.sessionId, state: s?.state ?? "" });
  const running = !!s && isRunning(s);
  const canSend = cur === last && !!s && s.state !== "ended";
  // 안 보이는 보고에 걸린 승인은 판 아래에 그대로 남긴다(놓치지 않게)
  const waiting = b.items.filter((x) => x !== cur).flatMap((x) => x.receipts.filter((r) => r.state === "asked"));
  return (
    <section className="say-bundle" data-bundle={b.sessionId} data-last={last.id} data-waits={waits || card ? "" : undefined} aria-label={t("otto.sayBundle", { name })}>
      <header className="say-bundle__head">
        <h3>{name}</h3>
        {card ? <AskMark kind={card} /> : waits ? <span className="say-waits">{t("otto.sayWaits")}</span> : running ? <RunMark /> : null}
        <span className="say-bundle__right">
          {t("otto.sayCount", { n: b.items.length })}
          {s && <WordLink label={t("otto.sayOpenSession")} href={sessionHash(b.host, b.sessionId)} />}
        </span>
      </header>
      <div className="say-bundle__in" data-one={b.items.length === 1 ? "" : undefined}>
        {b.items.length > 1 && (
          <div className="say-steps">
            {from > 0 && (
              <button type="button" className="say-steps__more" onClick={() => setAll(true)}>
                {t("otto.sayEarlier", { n: from })}
              </button>
            )}
            <ol>
              {b.items.slice(from).map((x) => (
                <li key={x.id}>
                  <button type="button" aria-current={x === cur || undefined} onClick={() => setPick({ id: x.id, found: foundId })}>
                    <time>
                      {hhmm(x.at)}
                      {x === last ? ` · ${t("otto.sayNewest")}` : ""}
                    </time>
                    <span>{names.reduce((a, n) => withoutName(a, n), readPage(x.m.content).title).replace(/\*\*|`/g, "")}</span>
                    {x === last && waits && <em className="say-waits">{t("otto.sayWaits")}</em>}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="say-bundle__cur" key={cur.id}>
          <OttoLine
            m={cur.m}
            receipts={cur.receipts}
            googleBroken={googleBroken}
            fresh={cur.id === freshId}
            found={cur.id === foundId}
            docs={docsAt(cur.m)}
            {...(acts ? { acts } : {})}
            page={{ face: page.faces[cur.id], names, answer, way: canSend ? { to: name, send: (text) => page.toSession(b.host, b.sessionId, text) } : null }}
          />
          <Receipts items={waiting} {...(acts ? { acts } : {})} />
        </div>
      </div>
    </section>
  );
}

function SessionJump({ j, page, go }: { j: Jump; page: PageData; go: (id: string) => void }) {
  const t = useT();
  const { s, name, waits } = useBundle(j.b!, page);
  const card = useAsking().of({ host: j.b!.host, sessionId: j.b!.sessionId, state: s?.state ?? "" });
  return (
    <button type="button" onClick={() => go(j.id)} data-waits={waits || card ? "" : undefined}>
      {!waits && !card && s && isRunning(s) && <RunRing size={12} label={t("common.running")} />}
      <span>{name}</span>
      <b aria-label={t("otto.sayCount", { n: j.b!.items.length })}>{j.b!.items.length}</b>
      {(waits || card) && <span className="say-waits">{t("otto.sayWaitsShort")}</span>}
    </button>
  );
}

/** 오늘 건너뛰기 띠(위에 붙는다) */
export function JumpStrip({ jumps, page, go }: { jumps: Jump[]; page: PageData; go: (id: string) => void }) {
  const t = useT();
  if (!jumps.length) return null;
  return (
    <nav className="say-strip" aria-label={t("otto.sayJump")}>
      {jumps.map((j) =>
        j.b ? (
          <SessionJump key={j.key} j={j} page={page} go={go} />
        ) : (
          <button key={j.key} type="button" data-kind={j.kind} onClick={() => go(j.id)} title={j.text}>
            {j.kind === "me" ? (
              <>
                <time>{hhmm(j.at)}</time>
                <span>{j.text}</span>
              </>
            ) : (
              t("otto.sayBriefing")
            )}
          </button>
        ),
      )}
    </nav>
  );
}

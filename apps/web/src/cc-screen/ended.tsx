// 「최근 끝난 세션」(설계서 §5.1-8, 접힌 채 시작): 끝남 배지 · 이름 · 호스트 · 폴더 · 끝난 시각 · 목록에서 지우기(계약 5).
// 「끝난 세션 정리」는 보이는 끝난 세션을 모두 지운다. 지우기는 목록에서만 — 호스트의 대화 기록 파일은 그대로 남는다(확인 창).
import { useState } from "react";
import { api, type CcSession } from "../api.ts";
import { folderName, sessionDisplayName, workspaceName } from "@otto/shared/workspace";
import { ago, SessionLabel, sessionHash, sessionKey } from "../sessions.tsx";
import { Badge, Button, Callout, Icon, Sheet, toast, useBusy } from "../ui/index.ts";
import { useT } from "../i18n.ts";

/** 세션들을 목록에서 지운다(하나씩, 실패는 모아서). 지운 수와 실패 까닭들 */
export async function hideSessions(list: CcSession[]): Promise<{ hidden: number; failed: string[] }> {
  let hidden = 0;
  const failed: string[] = [];
  for (const s of list) {
    try {
      await api.ccHide(s.host, s.sessionId);
      hidden++;
    } catch (e) {
      failed.push(`${sessionDisplayName(s)} — ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { hidden, failed };
}

/** 지우기 확인 창 */
export function HideSheet({ targets, onClose, onDone }: { targets: CcSession[] | null; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const [busy, run] = useBusy();
  const n = targets?.length ?? 0;
  const go = () =>
    run(async () => {
      if (!targets) return;
      const r = await hideSessions(targets);
      onClose();
      onDone();
      if (r.failed.length) toast(r.hidden ? t("session.endedHiddenN", { count: r.hidden }) : t("session.endedHideFailed"), { tone: r.hidden ? "warn" : "error", body: r.failed.join(", "), timeout: 7000 });
      else toast(n === 1 ? t("session.endedHiddenOne") : t("session.endedHiddenN", { count: r.hidden }), { tone: "success", ...(n === 1 ? { body: sessionDisplayName(targets[0]!) } : {}), timeout: 3500 });
    });
  return (
    <Sheet
      open={targets !== null}
      onClose={() => !busy && onClose()}
      size="sm"
      title={n === 1 ? t("session.endedConfirmOne") : t("session.endedConfirmN", { count: n })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("session.endedCancel")}
          </Button>
          <Button variant="danger" icon="trash" busy={busy} onClick={() => void go()}>
            {t("session.endedRemove")}
          </Button>
        </>
      }
    >
      <p className="ccs-confirm">
        {n === 1 && targets ? (
          <b className="ccs-confirm__target">
            <SessionLabel s={targets[0]!} />
          </b>
        ) : null}
        {n === 1 ? t("session.endedBodyOne") : t("session.endedBodyN", { count: n })}
      </p>
      <Callout>{t("session.endedKeepFiles")}</Callout>
    </Sheet>
  );
}

export function EndedSection({ sessions, now, showHost, onHidden }: { sessions: CcSession[]; now: number; showHost: boolean; onHidden: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<CcSession[] | null>(null);
  if (sessions.length === 0) return null;
  return (
    <section className="ccs-ended" aria-label={t("session.endedRecent")}>
      <div className="ccs-ended__head">
        <button className="ccs-ended__toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name={open ? "chevronDown" : "chevronRight"} size={14} />
          {t("session.endedRecentN", { count: sessions.length })}
          <span className="ccs-ended__hint">{t("session.endedHint24h")}</span>
        </button>
        <Button variant="ghost" size="sm" icon="trash" title={t("session.endedClearTitle", { count: sessions.length })} onClick={() => setTargets(sessions)}>
          {t("session.endedClear")}
        </Button>
      </div>
      {open && (
        <ul className="ccs-ended__list">
          {sessions.map((s) => (
            <li key={sessionKey(s)} className="ccs-ended__row">
              <a className="ccs-ended__link" href={sessionHash(s)}>
                <Badge tone="muted">{t("session.endedBadge")}</Badge>
                <SessionLabel s={s} className="ccs-ended__name" />
                <span className="ccs-ended__where">{[showHost ? s.host : "", s.cwd && folderName(s.cwd) !== workspaceName(s) ? folderName(s.cwd) : ""].filter(Boolean).join(", ")}</span>
                <time className="ccs-ended__when" dateTime={s.endedAt ?? s.updatedAt}>
                  {ago(s.endedAt ?? s.updatedAt, now)}
                </time>
              </a>
              <Button variant="ghost" size="sm" icon="trash" title={t("session.endedRemoveOne", { name: sessionDisplayName(s) })} onClick={() => setTargets([s])} />
            </li>
          ))}
        </ul>
      )}
      <HideSheet targets={targets} onClose={() => setTargets(null)} onDone={onHidden} />
    </section>
  );
}

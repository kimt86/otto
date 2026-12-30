// 세션 화면 머리·코드 첫 화면 줄의 창들: ⋯ 더보기(시트 — 설계서 §5.1 「세션 메뉴」) · 세션 설정(머리 한 줄 요약 → 모델·effort·모드·업데이트) · 이름 바꾸기 · 종료 확인 · 목록에서 지우기(ended.tsx 의 HideSheet).
// 첫 화면 줄에서 열면(S3 고침 2) 맨 위에 「열기」. 「중단」은 둘 다(세션 화면 머리의 「중단」은 일하는 중에만 보인다).
// 이름 바꾸기는 세션에 /rename(Claude Code·herdr 에도 보이는 진짜 이름 — OTTO 방식), 종료는 쉬는 세션에 /exit(대화 기록은 남음).
// 종료 전에 core 에 막힐 까닭(권한 카드 기다림·작업 중)을 물어 보이고 버튼을 막는다. 사용자가 직접 누르는 것이라 승인 없이, 감사 로그에 남는다.
import { useEffect, useState, type ReactNode } from "react";
import { api, AuthError, type CcSession } from "../api.ts";
import { sessionNameError } from "../cc.ts";
import { sessionDisplayName, workspaceName } from "@otto/shared/workspace";
import { sessionTitle } from "../sessions.tsx";
import { toast } from "../ui/index.ts";
import { Button, Field, Sheet, WordLink } from "../design/index.ts";
import { sessionOwnTitle } from "./session-header.tsx";
import type { SessionTab } from "./panel-tabs.ts";
import { useT } from "../i18n.ts";

export type SheetKind = "more" | "rename" | "close" | "hide" | null;

/** 시트 안 낱말 줄 하나: 이름(body-strong) + 설명(caption). 지우기 같은 것은 인주 낱말(seal).
 *  current 면 오른쪽에 인주 낱말 「지금」(인주 = 지금), aside 를 주면 그 자리에 그 낱말(「바꾸는 중」) */
export function MenuLine({
  label,
  hint,
  onClick,
  disabled = false,
  seal = false,
  current = false,
  aside,
}: {
  label: string;
  hint?: string | undefined;
  onClick: () => void;
  disabled?: boolean;
  seal?: boolean;
  current?: boolean;
  aside?: string | undefined;
}) {
  const t = useT();
  const side = aside ?? (current ? t("session.sessionSheetsNow") : undefined);
  return (
    <li className={`ccs-mline${seal ? " ccs-mline--seal" : ""}${current ? " ccs-mline--now" : ""}`}>
      <button type="button" className="ccs-mline__in" onClick={onClick} disabled={disabled} aria-current={current || undefined}>
        <span className="ccs-mline__label t-body-strong">{label}</span>
        {hint && <span className="ccs-mline__hint t-caption">{hint}</span>}
        {side && <span className="ccs-mline__aside t-caption">{side}</span>}
      </button>
    </li>
  );
}

export function MoreSheet({
  open,
  s,
  canManage,
  narrow,
  onPick,
  onOpen,
  onInterrupt,
  onPopOut,
  views,
  extra,
  onClose,
}: {
  open: boolean;
  s: CcSession;
  canManage: boolean;
  /** 폰(예전 「OTTO 에게 요약」 자리 — 2026-11-01 없앰, 부르는 쪽 모양은 그대로) */
  narrow: boolean;
  onPick: (k: Exclude<SheetKind, "more" | null>) => void;
  /** 카드 메뉴: 세션 화면으로 */
  onOpen?: () => void;
  /** 카드 메뉴: 중단(Esc) — 작업 중·승인 대기일 때만 */
  onInterrupt?: () => void;
  onPopOut?: () => void;
  /** 폰 세션 화면: 보기 목차(대화·정보·터미널·문서…) — 위 탭 줄 대신 */
  views?: { now: SessionTab; items: { id: SessionTab; label: string }[]; onPick: (t: SessionTab) => void } | undefined;
  /** 터미널을 보는 동안의 낱말 줄(찾기·글자 크기) */
  extra?: ReactNode;
  onClose: () => void;
}) {
  void narrow;
  return (
    <Sheet open={open} onClose={onClose} eyebrow={workspaceName(s) || s.host} title={sessionOwnTitle(s)} halfAt={views ? 0.74 : 0.64} within>
      <MoreMenu s={s} canManage={canManage} onPick={onPick} onOpen={onOpen} onInterrupt={onInterrupt} onPopOut={onPopOut} views={views} extra={extra} onClose={onClose} />
    </Sheet>
  );
}

/** ⋯ 시트 안(시험이 그대로 그린다): 폰 보기 목차 + 낱말 줄 */
export function MoreMenu({
  s,
  canManage,
  onPick,
  onOpen,
  onInterrupt,
  onPopOut,
  views,
  extra,
  onClose,
}: {
  s: CcSession;
  canManage: boolean;
  onPick: (k: Exclude<SheetKind, "more" | null>) => void;
  onOpen?: (() => void) | undefined;
  onInterrupt?: (() => void) | undefined;
  onPopOut?: (() => void) | undefined;
  views?: { now: SessionTab; items: { id: SessionTab; label: string }[]; onPick: (t: SessionTab) => void } | undefined;
  /** 터미널을 보는 동안의 낱말 줄(찾기·글자 크기) */
  extra?: ReactNode;
  onClose: () => void;
}) {
  const t = useT();
  const ended = s.state === "ended";
  const stoppable = s.state === "working" || s.state === "needs_attention";
  const run = (f: () => void) => () => {
    onClose();
    f();
  };
  const words = views?.items ?? [];
  return (
    <>
      {extra}
      {views && words.length > 0 && (
        <section className="ccs-mgroup" aria-label={t("session.sessionSheetsViews")}>
          <p className="t-label ccs-mgroup__label">{t("session.sessionSheetsViews")}</p>
          <p className="ccs-views">
            {words.map((v) => (
              <WordLink key={v.id} label={v.label} current={v.id === views.now} onClick={run(() => views.onPick(v.id))} />
            ))}
          </p>
        </section>
      )}
      <section className="ccs-mgroup" aria-label={t("session.sessionSheetsManage")}>
        <ul className="ccs-mlines">
          {onOpen && <MenuLine label={t("session.sessionSheetsOpen")} hint={t("session.sessionSheetsOpenHint")} onClick={run(onOpen)} />}
          <MenuLine label={t("session.sessionSheetsRename")} hint={canManage ? t("session.sessionSheetsRenameHint") : t("session.sessionSheetsCantSend")} disabled={!canManage} onClick={() => onPick("rename")} />
          {onInterrupt && (
            <MenuLine
              label={t("session.sessionSheetsInterrupt")}
              hint={!canManage ? t("session.sessionSheetsCantSend") : stoppable ? t("session.sessionSheetsInterruptHint") : t("session.sessionSheetsInterruptIdle")}
              disabled={!canManage || !stoppable}
              onClick={run(onInterrupt)}
            />
          )}
          {onPopOut && (
            <MenuLine
              label={t("session.sessionSheetsPopOut")}
              hint={s.hostConnected ? undefined : t("session.sessionSheetsPopOutOff")}
              disabled={!s.hostConnected}
              onClick={run(onPopOut)}
            />
          )}
          <MenuLine label={t("session.sessionSheetsEnd")} hint={canManage ? t("session.sessionSheetsEndHint") : t("session.sessionSheetsCantSend")} disabled={!canManage} onClick={() => onPick("close")} />
          <MenuLine label={t("session.sessionSheetsHide")} hint={ended ? t("session.sessionSheetsHideHint") : t("session.sessionSheetsHideOff")} seal disabled={!ended} onClick={() => onPick("hide")} />
        </ul>
      </section>
    </>
  );
}

export function RenameSheet({ open, s, onClose, onError }: { open: boolean; s: CcSession; onClose: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [name, setName] = useState(s.name ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setName(s.name ?? "");
      setProblem(null);
    }
  }, [open, s.name]);
  const nameError = sessionNameError(name);
  const next = name.trim();
  const same = next === (s.name ?? "");
  const waiting = s.state === "needs_attention";
  const save = async () => {
    if (nameError || same || busy || waiting) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.ccRename(s.host, s.sessionId, next);
      onClose();
      toast(t("session.sessionSheetsRenameSent"), { tone: "success", body: t("session.sessionSheetsRenameSentBody", { ws: workspaceName(s), name: next }), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const hint = waiting
    ? t("session.sessionSheetsRenameWaiting")
    : name !== "" && nameError
      ? nameError
      : same
        ? t("session.sessionSheetsRenameSame")
        : `${t("session.sessionSheetsRenamePreview", { from: sessionTitle(s), to: next })}${s.state === "working" ? t("session.sessionSheetsRenameLater") : ""}`;
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={t("session.sessionSheetsRename")} title={sessionOwnTitle(s)} detent="full" within>
      <div className="ccs-sform">
        <p className="t-caption ccs-sform__note">{t("session.sessionSheetsRenameNote")}</p>
        <Field
          label={t("session.sessionSheetsNewName")}
          value={name}
          onChange={setName}
          onSubmit={() => void save()}
          placeholder={sessionTitle(s)}
          autoFocus
          note={
            <span className={name !== "" && nameError ? "t-seal" : undefined} id="ccs-rename-hint">
              {problem ?? hint}
            </span>
          }
        />
        <div className="ccs-sform__acts">
          <Button busy={busy} disabled={!!nameError || same || waiting} onClick={() => void save()}>
            {t("session.sessionSheetsRenameDo")}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function CloseSheet({ open, s, onClose, onClosed, onError }: { open: boolean; s: CcSession; onClose: () => void; onClosed: () => void; onError: (e: unknown) => void }) {
  /** 닫기 전 확인: undefined 확인 중, null 닫아도 됨, 글 = 막힌 까닭 */
  const t = useT();
  const [blocked, setBlocked] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBlocked(undefined);
    setProblem(null);
    api
      .ccCloseCheck(s.host, s.sessionId)
      .then((r) => alive && setBlocked(r.ok ? null : (r.message ?? t("session.sessionSheetsCantEnd"))))
      .catch((e: unknown) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        else setBlocked(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [open, s.host, s.sessionId, s.state, onError]);
  const close = async () => {
    if (blocked !== null || busy) return;
    setBusy(true);
    try {
      const r = await api.ccClose(s.host, s.sessionId);
      onClose();
      onClosed();
      toast(t("session.sessionSheetsEnded"), { tone: "success", body: [sessionDisplayName(s), r.tabClosed ? t("session.sessionSheetsTabClosed") : r.note].filter(Boolean).join(" — "), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={t("session.sessionSheetsEnd")} title={sessionOwnTitle(s)} within>
      <div className="ccs-sform">
        <p className="t-lead ccs-sform__lead">{t("session.sessionSheetsEndAsk")}</p>
        <p className="t-body ccs-sform__body">{t("session.sessionSheetsEndBody")}</p>
        {blocked === undefined ? (
          <p className="t-caption ccs-sform__note">{t("session.sessionSheetsEndChecking")}</p>
        ) : blocked ? (
          <p className="t-caption t-seal ccs-sform__note">{blocked}</p>
        ) : null}
        {problem && <p className="t-caption t-seal ccs-sform__note">{problem}</p>}
        <div className="ccs-sform__acts">
          <Button busy={busy} disabled={blocked !== null} onClick={() => void close()}>
            {t("session.sessionSheetsEndDo")}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/** 세션 설정 시트(모델·모드·effort) 안: 한 줄 안내(caption) · 못 바꾸는 까닭(인주 caption) · 고르는 낱말 줄 · 실패 한 줄 · 덧붙임 설명.
 *  상자(Callout)·아이콘 없이 글자 크기와 괘선으로만 나눈다(docs/design.md §1). */
export function ChoiceBody({ label, note, block, more, problem, children }: { label: string; note: string; block: string | null; more?: string | undefined; problem: string | null; children: ReactNode }) {
  const t = useT();
  return (
    <div className="ccs-choice">
      <p className="t-caption ccs-choice__note">{note}</p>
      {block && (
        <p className="t-caption ccs-choice__block" role="status">
          <span className="t-label ccs-choice__flag">{t("session.sessionSheetsCheck")}</span>
          {block}
        </p>
      )}
      <ul className="ccs-mlines ccs-choice__lines" role="group" aria-label={label}>
        {children}
      </ul>
      {problem && (
        <p className="t-caption ccs-choice__block" role="alert">
          {problem}
        </p>
      )}
      {more && !block && <p className="t-caption ccs-choice__more">{more}</p>}
    </div>
  );
}

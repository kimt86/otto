// 세션 화면 머리·코드 첫 화면 줄의 창들: ⋯ 더보기(시트 — 설계서 §5.1 「세션 메뉴」) · 세션 설정(머리 한 줄 요약 → 모델·effort·모드·업데이트) · 이름 바꾸기 · 종료 확인 · 목록에서 지우기(ended.tsx 의 HideSheet).
// 첫 화면 줄에서 열면(S3 고침 2) 맨 위에 「열기」. 「중단」은 둘 다(세션 화면 머리의 「중단」은 일하는 중에만 보인다), 세션 화면에선 「opencode 로 이어 하기」도 여기(2026-11-12).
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
  const side = aside ?? (current ? "지금" : undefined);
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
  oc,
  views,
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
  /** 세션 화면: 「opencode 로 이어 하기」·「Claude Code 로 돌아가기」(2026-11-12 — 머리 단추를 여기로). 없으면 줄도 없음 */
  oc?: { on: boolean; hint: string; busy: boolean; onToggle: (on: boolean) => void } | undefined;
  /** 폰 세션 화면: 보기 목차(대화·정보·터미널·문서…) — 위 탭 줄 대신 */
  views?: { now: SessionTab; items: { id: SessionTab; label: string }[]; onPick: (t: SessionTab) => void } | undefined;
  onClose: () => void;
}) {
  void narrow;
  return (
    <Sheet open={open} onClose={onClose} eyebrow={workspaceName(s) || s.host} title={sessionOwnTitle(s)} halfAt={views ? 0.74 : 0.64} within>
      <MoreMenu s={s} canManage={canManage} onPick={onPick} onOpen={onOpen} onInterrupt={onInterrupt} onPopOut={onPopOut} oc={oc} views={views} onClose={onClose} />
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
  oc,
  views,
  onClose,
}: {
  s: CcSession;
  canManage: boolean;
  onPick: (k: Exclude<SheetKind, "more" | null>) => void;
  onOpen?: (() => void) | undefined;
  onInterrupt?: (() => void) | undefined;
  onPopOut?: (() => void) | undefined;
  oc?: { on: boolean; hint: string; busy: boolean; onToggle: (on: boolean) => void } | undefined;
  views?: { now: SessionTab; items: { id: SessionTab; label: string }[]; onPick: (t: SessionTab) => void } | undefined;
  onClose: () => void;
}) {
  const ended = s.state === "ended";
  const stoppable = s.state === "working" || s.state === "needs_attention";
  const run = (f: () => void) => () => {
    onClose();
    f();
  };
  // 「opencode」 보기는 낱말 줄에 세우지 않는다 — 뜻 모를 낱말이 혼자 줄을 넘겨 떠 있었다(J4-3).
  // 대신 아래 줄 묶음의 동작 줄: 이어 하는 중이면 「opencode 상태 보기」, 그 보기를 보는 중이면 「지금」.
  const words = views?.items.filter((v) => v.id !== "oc") ?? [];
  const ocView = views?.items.some((v) => v.id === "oc") ? views : undefined;
  const ocStatus = ocView && (oc?.on || ocView.now === "oc");
  return (
    <>
      {views && words.length > 0 && (
        <section className="ccs-mgroup" aria-label="보기">
          <p className="t-label ccs-mgroup__label">보기</p>
          <p className="ccs-views">
            {words.map((v) => (
              <WordLink key={v.id} label={v.label} current={v.id === views.now} onClick={run(() => views.onPick(v.id))} />
            ))}
          </p>
        </section>
      )}
      <section className="ccs-mgroup" aria-label="세션 손질">
        <ul className="ccs-mlines">
          {onOpen && <MenuLine label="열기" hint="세션 화면으로" onClick={run(onOpen)} />}
          <MenuLine label="이름 바꾸기" hint={canManage ? "세션에 /rename 을 보내요" : "지금은 보낼 수 없는 세션이에요"} disabled={!canManage} onClick={() => onPick("rename")} />
          {onInterrupt && (
            <MenuLine
              label="중단"
              hint={!canManage ? "지금은 보낼 수 없는 세션이에요" : stoppable ? "하던 일을 바로 멈춰요" : "도는 중일 때만 멈출 수 있어요"}
              disabled={!canManage || !stoppable}
              onClick={run(onInterrupt)}
            />
          )}
          {oc && <MenuLine label={oc.on ? "Claude Code 로 돌아가기" : "opencode 로 이어 하기"} hint={oc.hint} disabled={oc.busy} onClick={run(() => oc.onToggle(!oc.on))} />}
          {ocStatus && <MenuLine label="opencode 상태 보기" hint="이어 받은 쪽 · 모델 · 쓴 돈" current={ocView.now === "oc"} onClick={run(() => ocView.onPick("oc"))} />}
          {onPopOut && (
            <MenuLine
              label="떠 있는 터미널 창으로 열기"
              hint={s.hostConnected && !ended ? "이 세션 폴더에서 새 셸" : "맥이 연결된 세션에서만"}
              disabled={!s.hostConnected || ended}
              onClick={run(onPopOut)}
            />
          )}
          <MenuLine label="세션 종료" hint={canManage ? "/exit — 대화 기록은 남아요" : "지금은 보낼 수 없는 세션이에요"} disabled={!canManage} onClick={() => onPick("close")} />
          <MenuLine label="목록에서 지우기" hint={ended ? "목록에서만 지워요" : "끝난 세션만 지울 수 있어요"} seal disabled={!ended} onClick={() => onPick("hide")} />
        </ul>
      </section>
    </>
  );
}

export function RenameSheet({ open, s, onClose, onError }: { open: boolean; s: CcSession; onClose: () => void; onError: (e: unknown) => void }) {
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
      toast("이름 바꾸기를 보냈습니다", { tone: "success", body: `${workspaceName(s)}, 「${next}」 — 곧 목록과 머리에 새 이름이 보입니다.`, timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const hint = waiting
    ? "권한·질문에 답을 기다리는 중이라 지금은 바꿀 수 없습니다."
    : name !== "" && nameError
      ? nameError
      : same
        ? "지금 이름과 같습니다."
        : `「${sessionTitle(s)}」 → 「${next}」${s.state === "working" ? " — 작업 중이라 하던 차례가 끝난 뒤 바뀝니다" : ""}`;
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow="이름 바꾸기" title={sessionOwnTitle(s)} detent="full" within>
      <div className="ccs-sform">
        <p className="t-caption ccs-sform__note">세션에 /rename 을 보내요 — Claude Code·herdr 에도 보이는 이름이에요.</p>
        <Field
          label="새 이름"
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
            바꾸기
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function CloseSheet({ open, s, onClose, onClosed, onError }: { open: boolean; s: CcSession; onClose: () => void; onClosed: () => void; onError: (e: unknown) => void }) {
  /** 닫기 전 확인: undefined 확인 중, null 닫아도 됨, 글 = 막힌 까닭 */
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
      .then((r) => alive && setBlocked(r.ok ? null : (r.message ?? "지금은 종료할 수 없습니다")))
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
      toast("세션을 종료했습니다", { tone: "success", body: [sessionDisplayName(s), r.tabClosed ? "빈 herdr 탭도 닫았습니다." : r.note].filter(Boolean).join(" — "), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow="세션 종료" title={sessionOwnTitle(s)} within>
      <div className="ccs-sform">
        <p className="t-lead ccs-sform__lead">Claude Code 에 /exit 를 보내 끝낼까요?</p>
        <p className="t-body ccs-sform__body">하던 일은 멈춰요. 대화 기록은 남고 터미널에서 claude --resume 으로 이어 할 수 있어요.</p>
        {blocked === undefined ? (
          <p className="t-caption ccs-sform__note">종료해도 되는지 보는 중</p>
        ) : blocked ? (
          <p className="t-caption t-seal ccs-sform__note">{blocked}</p>
        ) : null}
        {problem && <p className="t-caption t-seal ccs-sform__note">{problem}</p>}
        <div className="ccs-sform__acts">
          <Button busy={busy} disabled={blocked !== null} onClick={() => void close()}>
            종료
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/** 세션 설정 시트(모델·모드·effort) 안: 한 줄 안내(caption) · 못 바꾸는 까닭(인주 caption) · 고르는 낱말 줄 · 실패 한 줄 · 덧붙임 설명.
 *  상자(Callout)·아이콘 없이 글자 크기와 괘선으로만 나눈다(docs/design.md §1). */
export function ChoiceBody({ label, note, block, more, problem, children }: { label: string; note: string; block: string | null; more?: string | undefined; problem: string | null; children: ReactNode }) {
  return (
    <div className="ccs-choice">
      <p className="t-caption ccs-choice__note">{note}</p>
      {block && (
        <p className="t-caption ccs-choice__block" role="status">
          <span className="t-label ccs-choice__flag">확인 필요</span>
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

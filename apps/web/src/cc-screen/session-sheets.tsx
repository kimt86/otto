// 세션 화면 머리·코드 첫 화면 줄의 창들: ⋯ 더보기(시트 — 설계서 §5.1 「세션 메뉴」) · 세션 설정(머리 한 줄 요약 → 모델·effort·모드·업데이트) · 이름 바꾸기 · 종료 확인 · 목록에서 지우기(ended.tsx 의 HideSheet).
// 첫 화면 줄에서 열면(S3 고침 2) 맨 위에 「열기」. 「중단」은 둘 다(세션 화면 머리의 「중단」은 일하는 중에만 보인다), 세션 화면에선 「opencode 로 이어 하기」도 여기(2026-11-12).
// 이름 바꾸기는 세션에 /rename(Claude Code·herdr 에도 보이는 진짜 이름 — OTTO 방식), 종료는 쉬는 세션에 /exit(대화 기록은 남음).
// 종료 전에 core 에 막힐 까닭(권한 카드 기다림·작업 중)을 물어 보이고 버튼을 막는다. 사용자가 직접 누르는 것이라 승인 없이, 감사 로그에 남는다.
import { useEffect, useState } from "react";
import { api, AuthError, type CcSession } from "../api.ts";
import { SESSION_NAME_MAX, sessionNameError } from "../cc.ts";
import { sessionDisplayName, workspaceName } from "@otto/shared/workspace";
import { SessionLabel, sessionTitle } from "../sessions.tsx";
import { Button, Callout, Sheet, SheetItem, toast } from "../ui/index.ts";

export type SheetKind = "more" | "rename" | "close" | "hide" | null;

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
  onClose: () => void;
}) {
  const ended = s.state === "ended";
  const stoppable = s.state === "working" || s.state === "needs_attention";
  return (
    <Sheet open={open} onClose={onClose} title={<SessionLabel s={s} />} size="sm">
      <div className="ccs-menu">
        {onOpen && (
          <SheetItem
            icon="chevronRight"
            label="열기"
            hint="세션 화면으로"
            onClick={() => {
              onClose();
              onOpen();
            }}
          />
        )}
        <SheetItem icon="pencil" label="이름 바꾸기" hint={canManage ? "세션에 /rename 을 보냅니다" : "보낼 수 없는 세션입니다"} disabled={!canManage} onClick={() => onPick("rename")} />
        {onInterrupt && (
          <SheetItem
            icon="stop"
            label="중단"
            hint={!canManage ? "보낼 수 없는 세션입니다" : stoppable ? "Esc 를 보냅니다" : "작업 중일 때만 중단할 수 있습니다"}
            disabled={!canManage || !stoppable}
            onClick={() => {
              onClose();
              onInterrupt();
            }}
          />
        )}
        {oc && (
          <SheetItem
            icon={oc.on ? "undo" : "bot"}
            label={oc.on ? "Claude Code 로 돌아가기" : "opencode 로 이어 하기"}
            hint={oc.hint}
            disabled={oc.busy}
            onClick={() => {
              onClose();
              oc.onToggle(!oc.on);
            }}
          />
        )}
        {onPopOut && (
          <SheetItem
            icon="terminal"
            label="떠 있는 터미널 창으로 열기"
            hint={s.hostConnected && !ended ? "이 세션 폴더에서 새 셸" : "relay 가 연결된 세션에서만"}
            disabled={!s.hostConnected || ended}
            onClick={() => {
              onClose();
              onPopOut();
            }}
          />
        )}
        <SheetItem icon="power" label="세션 종료" hint={canManage ? "/exit — 대화 기록은 남습니다" : "보낼 수 없는 세션입니다"} disabled={!canManage} onClick={() => onPick("close")} />
        <SheetItem icon="trash" label="목록에서 지우기" hint={ended ? "목록에서만 지웁니다" : "끝난 세션만 지울 수 있습니다"} danger disabled={!ended} onClick={() => onPick("hide")} />
      </div>
    </Sheet>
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
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title="세션 이름 바꾸기"
      subtitle="세션에 /rename 을 보냅니다 — Claude Code·herdr 에도 보이는 이름입니다."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="primary" icon="check" busy={busy} disabled={!!nameError || same || waiting} onClick={() => void save()}>
            저장
          </Button>
        </>
      }
    >
      <p className="ccs-confirm">
        <b className="ccs-confirm__target">
          <SessionLabel s={s} />
        </b>
      </p>
      <form
        className="ccs-field"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="ccs-field__label" htmlFor="ccs-rename">
          이름 <span className="ccs-field__opt">(한 줄, {SESSION_NAME_MAX}자 이내, / 로 시작하지 않게)</span>
        </label>
        <input
          id="ccs-rename"
          className="ccs-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={SESSION_NAME_MAX + 20}
          placeholder={sessionTitle(s)}
          autoComplete="off"
          enterKeyHint="done"
          disabled={busy}
          aria-invalid={name !== "" && !!nameError}
          aria-describedby="ccs-rename-hint"
        />
        <p id="ccs-rename-hint" className={`ccs-field__hint${name !== "" && nameError ? " ccs-field__hint--bad" : ""}`}>
          {hint}
        </p>
        {problem && (
          <p className="ccs-field__hint ccs-field__hint--bad" role="alert">
            {problem}
          </p>
        )}
      </form>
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
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title="세션을 종료할까요?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="danger" icon="power" busy={busy} disabled={blocked !== null} onClick={() => void close()}>
            종료
          </Button>
        </>
      }
    >
      <p className="ccs-confirm">
        <b className="ccs-confirm__target">
          <SessionLabel s={s} />
        </b>
        Claude Code 에 /exit 를 보내 끝냅니다. 하던 일은 멈춥니다. 끝나면 남은 빈 herdr 탭도 닫습니다.
      </p>
      <Callout>대화 기록은 남고, 터미널에서 claude --resume 으로 이어 할 수 있습니다. 끝난 세션으로 목록에 남습니다.</Callout>
      {blocked === undefined ? (
        <p className="ccs-field__hint">종료해도 되는지 확인하는 중…</p>
      ) : blocked ? (
        <Callout tone="amber" icon="alert">
          {blocked}
        </Callout>
      ) : null}
      {problem && (
        <Callout tone="red" icon="xCircle">
          {problem}
        </Callout>
      )}
    </Sheet>
  );
}

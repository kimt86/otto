// OTTO 여러 대화(모모 threads.tsx 에서 옮김): 대화 목록 읽기(useThreads)와 대화 하나의 이름 바꾸기·지우기 시트(ConvMenu — 대화 시트 머리 ⋯ 에서 연다).
// OTTO 에는 대화 주소(모모 #/c/<id>)가 없다 — 대화는 모든 탭 아래 입력칸에서 올라오는 대화 시트 안에서만 열린다(docs/frame.md 「OTTO 대화」, U18).
// 지난 대화는 ⌘K 에서 찾는다. 지우기는 목록에서 빼기(원문은 서버에 남음).
import { useCallback, useEffect, useState } from "react";
import { api, AuthError, type Thread } from "./api.ts";
import { Button, Sheet, SheetItem, toast } from "./ui/index.ts";

/** 이름이 아직 없는 새 대화(첫 글을 보내면 core 가 첫 글 앞부분으로 붙인다) */
export const UNTITLED = "새 대화";
export const convTitle = (t: Pick<Thread, "title">) => t.title.trim() || UNTITLED;

/** 대화 목록. signal 이 바뀌면 다시 읽는다. 옛 core(main 표시 없음)면 여러 대화를 쓰지 않는다(supported false) */
export function useThreads(signal: number, onError: (e: unknown) => void) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(
    () =>
      api
        .threads()
        .then((l) => {
          setThreads(l);
          setLoaded(true);
        })
        .catch((e: unknown) => {
          if (e instanceof AuthError) onError(e);
        }),
    [onError],
  );
  useEffect(() => {
    void reload();
  }, [reload, signal]);
  const supported = threads.some((t) => t.main);
  return { side: supported ? threads.filter((t) => !t.main) : [], supported, loaded, reload };
}

/** 소식의 보고에서 새 대화를 만들고(보고가 첫 글) 그 대화를 연다 — 「이걸로 대화」. onOpen 은 보통 대화 시트 열기(shell/line-events.ts openChatSheet) */
export async function continueReport(messageId: string, onError: (e: unknown) => void, onOpen: (threadId: string) => void): Promise<void> {
  try {
    const t = await api.createThread(messageId);
    onOpen(t.id);
  } catch (e) {
    onError(e);
  }
}

/** 대화 하나의 이름 바꾸기·지우기. 지우면 onArchived(대화 시트는 새 대화로 비운다) */
export function ConvMenu({ t, onClose, onChanged, onArchived, onError }: { t: Thread | null; onClose: () => void; onChanged: () => void; onArchived?: () => void; onError: (e: unknown) => void }) {
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(t?.title ?? "");
    setConfirm(false);
  }, [t]);
  if (!t) return null;
  const rename = async () => {
    const title = name.trim();
    if (!title || title === t.title) return onClose();
    setBusy(true);
    try {
      await api.renameThread(t.id, title);
      onChanged();
      onClose();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  const archive = async () => {
    if (!confirm) return setConfirm(true);
    setBusy(true);
    try {
      await api.archiveThread(t.id);
      onChanged();
      onClose();
      toast("대화를 지웠습니다", { tone: "success", body: convTitle(t), timeout: 2500 });
      onArchived?.();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={() => !busy && onClose()} title={convTitle(t)} size="sm">
      <form
        className="conv-menu__rename"
        onSubmit={(e) => {
          e.preventDefault();
          void rename();
        }}
      >
        <label className="conv-menu__label" htmlFor="conv-name">
          이름
        </label>
        <input id="conv-name" className="mo-input conv-menu__input" value={name} maxLength={80} placeholder={UNTITLED} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" busy={busy && !confirm} disabled={!name.trim()}>
          이름 바꾸기
        </Button>
      </form>
      <SheetItem
        icon="trash"
        danger
        disabled={busy || !!t.busy}
        label={confirm ? "한 번 더 누르면 지웁니다" : "대화 지우기"}
        hint={t.busy ? "OTTO 가 답하는 중에는 지울 수 없습니다" : "목록에서 빠집니다. 대화 기록은 서버에 남습니다."}
        onClick={() => void archive()}
      />
    </Sheet>
  );
}

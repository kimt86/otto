// OTTO 대화 속 세션 보고가 부른 파일(O-121): 글 끝에 한 묶음. 어느 세션의 보고인지 알 때만 — 경로는 그 세션의 기기에서 읽는다.
import { useContext, useMemo } from "react";
import type { Message } from "../api.ts";
import { drawnItems } from "../cc-screen/media-model.ts";
import { MediaGroup } from "../cc-screen/media.tsx";
import { SessionPathContext } from "../cc-screen/path-links.tsx";
import { SessionsContext } from "../sessions.tsx";
import { sourceOf } from "./say-model.ts";

/** 그림만 있는 줄은 뺀다 — 그림은 아래 묶음에 있고, 두면 지면에 빈 칸이 선다 */
export const withoutPictures = (m: Message): Message => (sourceOf(m) ? { ...m, content: m.content.replace(/^[ \t]*!\[[^\]\n]*\]\([^\n]*\)[ \t]*$/gm, "") } : m);

export function SayMedia({ m }: { m: Message }) {
  const src = sourceOf(m);
  const host = src?.host;
  const sessionId = src?.sessionId;
  // 목록에 없는(끝난) 세션이면 폴더를 몰라 절대 경로만 읽는다
  const cwd = useContext(SessionsContext).find((s) => s.host === host && s.sessionId === sessionId)?.cwd ?? null;
  const ctx = useMemo(() => (host && sessionId ? { host, sessionId, cwd } : null), [host, sessionId, cwd]);
  const items = useMemo(() => (ctx ? drawnItems(m.content, ctx) : []), [m.content, ctx]);
  return items.length ? (
    <SessionPathContext.Provider value={ctx}>
      <MediaGroup items={items} />
    </SessionPathContext.Provider>
  ) : null;
}

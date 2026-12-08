// 슬래시 명령 목록 받기(2차 B): 목록이 처음 열릴 때 core 에 묻고(GET …/commands), 세션마다 60초 기억한다.
// 받는 동안·못 받으면(옛 core 404, 옛 relay 409, 실패) 내장 목록(FALLBACK_COMMANDS — core 목록 앞 7개와 같은 상수)만 보인다.
// 실패한 뒤에는 20초 동안 다시 묻지 않는다(목록을 열고 닫을 때마다 묻지 않게). 주기로 묻지 않는다.
import { useEffect, useRef, useState } from "react";
import { api, AuthError, ConflictError, NotFoundError, type CmdItem } from "../api.ts";
import { FALLBACK_COMMANDS } from "./slash.ts";

export const COMMANDS_TTL_MS = 60_000;
export const COMMANDS_RETRY_MS = 20_000;

/** idle: 아직 안 물음 / loading: 묻는 중(내장만 보임) / ok: 받음 / fallback: 못 받음(내장만, 까닭) */
export type CommandsStatus = { kind: "idle" } | { kind: "loading" } | { kind: "ok" } | { kind: "fallback"; why: "old" | "missing" | "error"; reason: string };

export interface CommandsData {
  items: readonly CmdItem[];
  status: CommandsStatus;
}

type Entry = { items: CmdItem[]; at: number } | { failed: Extract<CommandsStatus, { kind: "fallback" }>; at: number };
const cache = new Map<string, Entry>();

/** 시험용: 기억한 목록을 비운다 */
export function resetCommandsCache(): void {
  cache.clear();
}

/** 기억한 값으로 지금 보일 것(없거나 오래됐으면 null — 다시 물어야 함) */
export function cachedCommands(key: string, now: number): CommandsData | null {
  const e = cache.get(key);
  if (!e) return null;
  if ("items" in e) return now - e.at < COMMANDS_TTL_MS ? { items: e.items, status: { kind: "ok" } } : null;
  return now - e.at < COMMANDS_RETRY_MS ? { items: FALLBACK_COMMANDS, status: e.failed } : null;
}

export function useCommands(host: string, sessionId: string, want: boolean, onError: (e: unknown) => void): CommandsData {
  const key = `${host}/${sessionId}`;
  const [data, setData] = useState<CommandsData>(() => cachedCommands(key, Date.now()) ?? { items: FALLBACK_COMMANDS, status: { kind: "idle" } });
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const inflight = useRef<string | null>(null);
  // 받은 답은 그때 보고 있는 세션 것일 때만 보인다(목록을 닫았다 다시 열어도 묻는 중인 답을 놓치지 않게 alive 대신)
  const keyRef = useRef(key);
  keyRef.current = key;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // 다른 세션으로 옮기면 그 세션의 기억으로
  useEffect(() => {
    setData(cachedCommands(key, Date.now()) ?? { items: FALLBACK_COMMANDS, status: { kind: "idle" } });
  }, [key]);

  useEffect(() => {
    if (!want) return;
    const hit = cachedCommands(key, Date.now());
    if (hit) {
      setData(hit);
      return;
    }
    if (inflight.current === key) return;
    inflight.current = key;
    const live = () => mounted.current && keyRef.current === key;
    setData({ items: FALLBACK_COMMANDS, status: { kind: "loading" } });
    api.ccCommands(host, sessionId).then(
      (r) => {
        cache.set(key, { items: r.items, at: Date.now() });
        if (inflight.current === key) inflight.current = null;
        if (live()) setData({ items: r.items, status: { kind: "ok" } });
      },
      (e: unknown) => {
        if (inflight.current === key) inflight.current = null;
        if (e instanceof AuthError) {
          if (live()) onErrorRef.current(e);
          return;
        }
        const reason = e instanceof Error ? e.message : String(e);
        const failed: Extract<CommandsStatus, { kind: "fallback" }> = { kind: "fallback", why: e instanceof ConflictError ? "old" : e instanceof NotFoundError ? "missing" : "error", reason };
        cache.set(key, { failed, at: Date.now() });
        if (live()) setData({ items: FALLBACK_COMMANDS, status: failed });
      },
    );
  }, [key, host, sessionId, want]);

  return data;
}

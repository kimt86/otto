// 구독 사용량 읽기(GET /api/usage) — 「나와 OTTO」 시트의 사용량 줄이 쓴다(옛 rail.tsx useUsageStatus 를 옮김).
// 1분마다(앞에 보일 때)·앱이 다시 앞으로 나올 때·사용량 소식(signal)·계정 바꿈마다 다시 읽는다. on 이 false 면 읽지 않는다.
import { useCallback, useEffect, useState } from "react";
import { ACCOUNT_EVENT } from "../accounts.ts";
import { api, type UsageStatus } from "../api.ts";

export function useUsageStatus(signal: number, on = true): { status: UsageStatus | null; failed: boolean } {
  const [status, setStatus] = useState<UsageStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      api
        .usage()
        .then((s) => {
          setStatus(s);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [],
  );
  useEffect(() => {
    if (on) void load();
  }, [signal, load, on]);
  useEffect(() => {
    if (!on) return;
    const onVisible = () => document.visibilityState === "visible" && void load();
    const t = setInterval(onVisible, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(ACCOUNT_EVENT, onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(ACCOUNT_EVENT, onVisible);
    };
  }, [load, on]);
  return { status, failed };
}

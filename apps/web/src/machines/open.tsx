// 기기의 터미널로 가기(「기기」와 도구 「원격 접속」이 함께 쓴다). core 가 칸을 열거나 이미 열린 칸을 주면 터미널 화면으로 넘어간다.
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthError, ConflictError } from "../api.ts";
import { OttoDot, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { termHash } from "../term/model.ts";
import { refreshTerms } from "../term/use-terms.ts";
import "./machines.css";

/** 열지 못한 까닭 */
export function openWhy(e: unknown, t: ReturnType<typeof useT>): string {
  if (!(e instanceof ConflictError)) return t("workshop.mcOpenFail");
  if (e.body.error === "no_relay") return t("workshop.mcOpenNoRelay");
  if (e.body.error === "hostkey_unknown") return t("workshop.mcWhy_hostkey_unknown");
  if (e.body.error === "off") return t("workshop.mcWhy_off");
  return typeof e.body.message === "string" ? e.body.message : t("workshop.mcOpenFail");
}

export function OpenTerm({ open, onError }: { open: () => Promise<{ host: string; pane: string }>; onError: (e: unknown) => void }) {
  const t = useT();
  const [why, setWhy] = useState<string | null>(null);
  const latest = useRef({ open, onError });
  latest.current = { open, onError };
  const gone = useRef(false);
  const run = useCallback(() => {
    setWhy(null);
    latest.current.open().then(
      ({ host, pane }) => {
        if (gone.current) return;
        refreshTerms();
        // 뒤로 가면 이 자리(다시 여는 자리)가 아니라 그 앞으로
        location.replace(termHash(host, pane));
      },
      (e: unknown) => {
        if (e instanceof AuthError) latest.current.onError(e);
        if (!gone.current) setWhy(openWhy(e, t));
      },
    );
  }, [t]);
  useEffect(() => {
    gone.current = false;
    run();
    return () => void (gone.current = true);
    // 한 번만 연다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return why === null ? (
    <p className="t-ui mc-step" role="status">
      <OttoDot state="thinking" size={8} label="" /> {t("workshop.mcOpening")}
    </p>
  ) : (
    <p className="t-body mc-why" role="alert">
      {why} <WordLink label={t("workshop.mcReopen")} onClick={run} />
    </p>
  );
}

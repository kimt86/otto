import { WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import type { TermHandle } from "./term-view.tsx";
import "./term.css";

/** 글자 크기·찾기 낱말 줄(⋯ 시트 안) — 세션 화면과 같이 쓴다 */
export function TermWords({ term, onClose }: { term: () => TermHandle | null; onClose: () => void }) {
  const t = useT();
  return (
    <p className="ts__words">
      <WordLink
        label={t("terminal.find")}
        onClick={() => {
          onClose();
          term()?.find();
        }}
      />
      <span className="ts__zoom">
        <span className="t-ui">{t("terminal.font")}</span>
        <WordLink label="−" ariaLabel={t("terminal.fontSmaller")} onClick={() => term()?.zoom(-1)} />
        <WordLink label="＋" ariaLabel={t("terminal.fontLarger")} onClick={() => term()?.zoom(1)} />
      </span>
    </p>
  );
}

// 「대화 | 터미널」 — 한 세션을 보는 두 가지. 고른 것은 세션마다 이 브라우저가 기억한다(model.ts).
import { LensRail } from "../design/index.ts";
import { useT } from "../i18n.ts";
import type { SessionPaneView } from "./model.ts";

export function ViewSwitch({ value, onChange }: { value: SessionPaneView; onChange: (v: SessionPaneView) => void }) {
  const t = useT();
  return (
    <div className="tw-switch">
      <LensRail<SessionPaneView>
        label={t("terminal.views")}
        items={[
          { id: "chat", label: t("terminal.chat") },
          { id: "term", label: t("terminal.terminal") },
        ]}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

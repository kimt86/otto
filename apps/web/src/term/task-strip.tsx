// 로그인하러 연 터미널 아래의 띠: 터미널에 나온 주소를 지금 쓰는 브라우저에서 열고, 받은 코드를 넣는다.
// 코드는 그 터미널에 치기만 한다 — 이 화면에도 서버에도 남기지 않는다.
import { useEffect, useState } from "react";
import { Button, Field, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { siteOf } from "./model.ts";
import type { TermHandle } from "./term-view.tsx";

export function LoginStrip({ term }: { term: () => TermHandle | null }) {
  const t = useT();
  const [link, setLink] = useState<string | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => {
    const look = () => setLink(term()?.lastLink() ?? null);
    look();
    const timer = window.setInterval(look, 700);
    return () => window.clearInterval(timer);
  }, [term]);
  // 붙여 넣은 글에 섞인 줄바꿈·제어 글자는 뺀다
  const clean = code.replace(/[\s\p{C}]+/gu, "");
  const put = () => {
    if (!clean) return;
    term()?.enter(clean);
    setCode("");
    term()?.focus();
  };
  return (
    <div className="ts-task">
      <Button disabled={!link} onClick={() => link && window.open(link, "_blank", "noopener,noreferrer")}>
        {link ? t("terminal.loginOpen", { site: siteOf(link) }) : t("terminal.loginWait")}
      </Button>
      <div className="ts-task__code">
        <Field label={t("terminal.loginCode")} value={code} onChange={setCode} onSubmit={put} autoComplete="off" />
        <WordLink label={t("terminal.loginPut")} disabled={!clean} onClick={put} />
      </div>
    </div>
  );
}

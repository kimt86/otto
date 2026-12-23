// 도구(#/tools — O-39, docs/design.md §5.10): OTTO 안에서 만든 작은 앱을 한 곳에.
// 첫 화면 = 도구 줄(이름 · 무엇을 하는지 한 줄 · 살아 있는 사실 한 줄). 줄을 누르면 #/tools/<id> 그 도구 화면.
// 도구 목록은 registry.ts(tools/<id>/tool.ts 를 모음). 자리가 아니다 — 목차 단 아래·폰 전체 메뉴·⌘K 로 들어온다.
import { Suspense, useEffect, useState } from "react";
import { Page } from "../design/page.tsx";
import { OttoDot } from "../design/otto-dot.tsx";
import { EmptyLine, WordLink } from "../design/words.tsx";
import { TOOLS_HASH, toolHash } from "../nav.ts";
import { TOOLS, toolById, type ToolDef } from "./registry.ts";
import { useT } from "../i18n.ts";
import "./tools.css";

type Fact = { text: string; busy?: boolean } | null;

/** 도구 첫 화면 줄들(순수에 가깝게 — 사실은 위에서 받는다) */
export function ToolsHome({ tools, facts }: { tools: ToolDef[]; facts: Record<string, Fact | undefined> }) {
  const t = useT();
  return (
    <Page eyebrow="OTTO" title={t("tools.title")} className="tools-page">
      <p className="t-lead tools-lead">{t("tools.lead")}</p>
      {tools.length === 0 ? (
        <EmptyLine sentence={t("tools.empty")} />
      ) : (
        <ul className="tools-list d-plate">
          {tools.map((tool) => {
            const f = facts[tool.id];
            return (
              <li key={tool.id} className="tools-row">
                <a className="tools-row__in" href={toolHash(tool.id)}>
                  <span className="t-title tools-row__name">{tool.name}</span>
                  <span className="t-body tools-row__desc">{tool.description}</span>
                  {tool.fact && (
                    <span className={`t-caption tools-row__fact${f === undefined ? " tools-row__fact--wait" : ""}`}>
                      {f?.busy && <OttoDot state="thinking" size={8} label={t("tools.working")} />}
                      {f === undefined ? t("tools.reading") : (f?.text ?? t("tools.factFailed"))}
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}

function useFacts(tools: ToolDef[], now: number): Record<string, Fact | undefined> {
  const [facts, setFacts] = useState<Record<string, Fact | undefined>>({});
  useEffect(() => {
    let live = true;
    for (const t of tools) {
      if (!t.fact) continue;
      t.fact(now).then(
        (f) => live && setFacts((x) => ({ ...x, [t.id]: f })),
        () => live && setFacts((x) => ({ ...x, [t.id]: null })),
      );
    }
    return () => {
      live = false;
    };
    // 화면을 열 때 한 번(now 는 분마다 바뀐다 — 그때마다 다시 읽지 않는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tools]);
  return facts;
}

/** #/tools(/<id>(/…)) 자리 */
export function ToolsScreen({ path, now, onError, tools = TOOLS }: { path: string[]; now: number; onError: (e: unknown) => void; tools?: ToolDef[] }) {
  const tool = path.length ? (tools === TOOLS ? toolById(path[0]) : (tools.find((x) => x.id === path[0]) ?? null)) : null;
  const facts = useFacts(tool ? [] : tools, now);
  const t = useT();
  if (path.length && !tool)
    return (
      <Page eyebrow={t("tools.title")} title={t("tools.missingTitle")} className="tools-page">
        <EmptyLine sentence={t("tools.missingSentence")} action={<WordLink label={t("tools.seeAll")} href={TOOLS_HASH} />} />
      </Page>
    );
  if (tool) {
    const Screen = tool.Screen;
    return (
      <Suspense fallback={<p className="t-caption tools-wait">{t("tools.opening", { name: tool.name })}</p>}>
        <Screen path={path.slice(1)} now={now} onError={onError} />
      </Suspense>
    );
  }
  return <ToolsHome tools={tools} facts={facts} />;
}

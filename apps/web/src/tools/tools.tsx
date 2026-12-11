// 도구(#/tools — O-39, docs/design.md §5.10): OTTO 안에서 만든 작은 앱을 한 곳에.
// 첫 화면 = 도구 줄(이름 · 무엇을 하는지 한 줄 · 살아 있는 사실 한 줄). 줄을 누르면 #/tools/<id> 그 도구 화면.
// 도구 목록은 registry.ts(tools/<id>/tool.ts 를 모음). 자리가 아니다 — 목차 단 아래·나와 OTTO 시트·⌘K 로 들어온다.
import { Suspense, useEffect, useState } from "react";
import { Page } from "../design/page.tsx";
import { OttoDot } from "../design/otto-dot.tsx";
import { EmptyLine, WordLink } from "../design/words.tsx";
import { TOOLS_HASH, toolHash } from "../nav.ts";
import { TOOLS, toolById, type ToolDef } from "./registry.ts";
import "./tools.css";

type Fact = { text: string; busy?: boolean } | null;

/** 도구 첫 화면 줄들(순수에 가깝게 — 사실은 위에서 받는다) */
export function ToolsHome({ tools, facts }: { tools: ToolDef[]; facts: Record<string, Fact | undefined> }) {
  return (
    <Page eyebrow="OTTO" title="도구" className="tools">
      <p className="t-lead tools-lead">OTTO 안에서 만든 작은 앱이에요.</p>
      {tools.length === 0 ? (
        <EmptyLine sentence="아직 도구가 없어요." />
      ) : (
        <ul className="tools-list">
          {tools.map((t) => {
            const f = facts[t.id];
            return (
              <li key={t.id} className="tools-row">
                <a className="tools-row__in" href={toolHash(t.id)}>
                  <span className="t-title tools-row__name">{t.name}</span>
                  <span className="t-body tools-row__desc">{t.description}</span>
                  {t.fact && (
                    <span className={`t-caption tools-row__fact${f === undefined ? " tools-row__fact--wait" : ""}`}>
                      {f?.busy && <OttoDot state="thinking" size={8} label="일하는 중" />}
                      {f === undefined ? "읽는 중…" : (f?.text ?? "지금은 못 읽었어요")}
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
  const tool = path.length ? (tools === TOOLS ? toolById(path[0]) : (tools.find((t) => t.id === path[0]) ?? null)) : null;
  const facts = useFacts(tool ? [] : tools, now);
  if (path.length && !tool)
    return (
      <Page eyebrow="도구" title="없는 도구예요" className="tools">
        <EmptyLine sentence="그런 도구는 없어요." action={<WordLink label="도구 모두 보기" href={TOOLS_HASH} />} />
      </Page>
    );
  if (tool) {
    const Screen = tool.Screen;
    return (
      <Suspense fallback={<p className="t-caption tools-wait">「{tool.name}」 여는 중…</p>}>
        <Screen path={path.slice(1)} now={now} onError={onError} />
      </Suspense>
    );
  }
  return <ToolsHome tools={tools} facts={facts} />;
}

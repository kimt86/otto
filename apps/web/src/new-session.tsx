// 새 Claude Code 세션 띄우기 — 맥의 herdr 에 새 탭을 만들고 그 폴더에서 Claude Code 를 띄운다(relay: new-session.ts).
// 꼴은 docs/design.md §3 Sheet(아래에서 오르는 시트, full) + Field(밑줄 입력) + 낱말 고르기 + 주 단추 하나(J1-1, 2026-12-09 새로 짬).
// 목록에는 Claude Code 가 이미 신뢰한 폴더가 보이고, 처음 여는 폴더는 경로를 직접 쓴다. 신뢰 질문이 뜨면 세션 목록 맨 위에 카드로 온다 —
// 사용자가 「신뢰하고 열기」를 누르면 그때 세션이 열린다(OTTO 는 신뢰 질문에 답하지 않음). 사용자가 직접 누르는 것이라 승인 없이 바로 가고, 감사 로그에 남는다.
// 에이전트 고르기(O-55): 그 맥에 설치되고 로그인 「필요」가 아닌 에이전트만 고를 수 있다(기본 Claude Code). 못 고르는 것은 흐리게 + 「설치 안내」(설정 줄).
// Claude 가 아닌 에이전트는 띄운 뒤 화면 보기(#/workshop/agent/…)로 간다. relay 가 다른 에이전트를 모르는 판이면 고르는 줄 자체가 없다(지금과 같음).
import { useEffect, useMemo, useState } from "react";
import { api, AuthError, type CcHost } from "./api.ts";
import { shortPath } from "./sessions.tsx";
import { Button, Field, Sheet, WordLink, WordLinks } from "./design/index.ts";
import {
  agentChoices,
  agentGuideHash,
  agentPaneHash,
  useAgentHosts,
} from "./workshop-agents.ts";
import { toast } from "./ui/index.ts";
import { Dictate } from "./dictate-button.tsx";
import { FolderBrowser, browseStart } from "./folder-browser.tsx";
import { t as tt, useT } from "./i18n.ts";
import "./tasks.css";
import { looseCardHash } from "./nav.ts";

type Folder = { path: string; recent: boolean };

/** 폴더 찾기 칸 → 직접 쓴 경로(/… 또는 ~/…)면 끝 / 를 뗀 경로, 아니면 null */
export function typedPathOf(q: string): string | null {
  const t = q.trim();
  return /^(\/|~(\/|$))/.test(t) ? t.replace(/\/+$/, "") || "/" : null;
}

/** 미리 고른 폴더(프로젝트 방에서 열 때 그 저장소) — 고른 맥이 그 맥일 때만. 목록에 없어도(신뢰 전 폴더) 맨 위 줄로 보인다 */
export function presetFolder(
  host: string,
  initialHost: string | undefined,
  initialPath: string | undefined,
): string | null {
  const p = initialPath?.trim();
  return p && host === initialHost ? p.replace(/\/+$/, "") || "/" : null;
}

export function NewSessionSheet({
  hosts,
  initialHost,
  initialPath,
  onClose,
  onStarted,
  onError,
}: {
  /** 연결된 호스트 */
  hosts: CcHost[];
  /** 처음 고를 맥(프로젝트 방 — 그 저장소의 맥). 연결된 맥에 없으면 첫 맥 */
  initialHost?: string;
  /** 처음 고를 폴더(프로젝트 방 — 그 저장소 폴더) */
  initialPath?: string;
  onClose: () => void;
  /** 띄운 세션(목록에 늦게 나타나면 sessionId 는 null) */
  onStarted: (host: string, sessionId: string | null, note?: string) => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const [host, setHost] = useState(
    initialHost && hosts.some((h) => h.name === initialHost)
      ? initialHost
      : (hosts[0]?.name ?? ""),
  );
  const preset = presetFolder(host, initialHost, initialPath);
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [agent, setAgent] = useState("claude");
  const [browse, setBrowse] = useState(false);
  const { hosts: agentHosts } = useAgentHosts();
  const choices = agentChoices(agentHosts?.find((h) => h.host === host));
  const okChoices = choices.filter((c) => c.ok);
  const offChoices = choices.filter((c) => !c.ok);
  // 고른 에이전트를 이 맥에서 못 쓰면 Claude 로 돌린다
  const agentNow = okChoices.some((c) => c.spec.id === agent)
    ? agent
    : "claude";
  // ACP 로 띄우는 에이전트(O-58): 맥 터미널에 보이지 않는다는 한 줄 · 신뢰 질문 안내 없음
  const acpNow =
    agentNow !== "claude"
      ? (choices.find((c) => c.spec.id === agentNow && c.spec.acp)?.spec
          .short ?? null)
      : null;

  useEffect(() => {
    if (!host) return;
    setFolders(null);
    setPicked(presetFolder(host, initialHost, initialPath));
    api
      .ccFolders(host)
      .then((r) => setFolders(r.folders))
      .catch((e: unknown) => {
        if (e instanceof AuthError) onError(e);
        else setProblem(e instanceof Error ? e.message : String(e));
        setFolders([]);
      });
  }, [host, onError, initialHost, initialPath]);

  const q = filter.trim();
  const typedPath = typedPathOf(q);
  const shown = useMemo(() => {
    // 미리 고른 폴더는 맨 위 줄로 따로 보이니 목록에서 뺀다
    const all = (folders ?? []).filter((f) => f.path !== preset);
    if (!q) return all;
    const needle = q.toLowerCase();
    return all.filter(
      (f) =>
        shortPath(f.path).toLowerCase().includes(needle) ||
        f.path.toLowerCase().includes(needle),
    );
  }, [folders, q, preset]);
  const typedIsListed =
    typedPath !== null &&
    (folders ?? []).some(
      (f) => f.path === typedPath || shortPath(f.path) === typedPath,
    );
  // 둘러보기로 고른 폴더가 목록에 없으면 따로 한 줄로 보인다
  const browsed =
    picked &&
    picked !== preset &&
    !(folders ?? []).some((f) => f.path === picked)
      ? picked
      : null;
  const target =
    picked ??
    (typedPath && !typedIsListed
      ? typedPath
      : shown.length === 1
        ? shown[0]!.path
        : null);

  const start = async () => {
    if (!target || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.ccStartSession(
        host,
        target,
        prompt.trim() || undefined,
        name.trim() || undefined,
        agentNow,
      );
      // ACP 로 띄웠으면(O-58 — relay 가 ACP 세션을 앎) Claude 세션처럼 그 세션 화면으로
      if (agentNow !== "claude" && r.acp && r.sessionId) {
        toast(tt("workshop.newSessionStarted"), {
          tone: r.note ? "warn" : "success",
          body: r.note ?? shortPath(target),
          timeout: 3500,
        });
        onStarted(host, r.sessionId, r.note);
        return;
      }
      if (agentNow !== "claude") {
        toast(tt("workshop.newSessionStarted"), {
          tone: r.note ? "warn" : "success",
          body: r.note ?? shortPath(target),
          timeout: 3500,
        });
        onStarted(host, null, r.note);
        location.hash = agentPaneHash(host, r.pane);
        return;
      }
      if (r.trust) {
        // 신뢰 질문 → 세션 목록 맨 위의 카드. 세션은 사용자가 「신뢰하고 열기」를 누른 뒤에 열린다
        toast(tt("workshop.newSessionTrustToast"), {
          tone: "warn",
          body: tt("workshop.newSessionTrustBody", { path: shortPath(target) }),
          timeout: 6000,
        });
        onStarted(host, null, r.note);
        location.hash = looseCardHash(r.trust.approvalId);
        return;
      }
      toast(tt("workshop.newSessionStarted"), {
        tone: "success",
        body:
          r.note ??
          (r.sessionId
            ? shortPath(target)
            : tt("workshop.newSessionSoon", { path: shortPath(target) })),
        timeout: 3500,
      });
      onStarted(host, r.sessionId, r.note);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      detent="full"
      onClose={() => !busy && onClose()}
      eyebrow={t("workshop.newSessionEyebrow")}
      title={t("workshop.newSessionTitle")}
      foot={
        <div className="tasks-sheet__foot">
          <p className="t-caption tasks-sheet__target">
            {target ? shortPath(target) : t("workshop.newSessionPickFolder")}
          </p>
          <WordLinks
            items={[
              {
                label: t("workshop.newSessionStop"),
                onClick: onClose,
                disabled: busy,
              },
            ]}
          />
          <Button busy={busy} disabled={!target} onClick={() => void start()}>
            {t("workshop.newSessionStart")}
          </Button>
        </div>
      }
    >
      <div className="tasks-sheet">
        <p className="t-body tasks-sheet__lead">
          {acpNow
            ? t("session.acpLead", {
                agent:
                  choices.find((c) => c.spec.id === agentNow)?.spec.name ??
                  acpNow,
              })
            : t("workshop.newSessionLead", {
                agent:
                  choices.find((c) => c.spec.id === agentNow)?.spec.name ??
                  "Claude Code",
              })}
        </p>
        {hosts.length > 1 && (
          <section className="tasks-pick" aria-labelledby="newsession-host">
            <h3 className="t-label tasks-pick__name" id="newsession-host">
              {t("workshop.newSessionWhichMac")}
            </h3>
            <WordLinks
              className="tasks-pick__words"
              items={hosts.map((h) => ({
                label: h.name,
                current: host === h.name,
                disabled: busy,
                onClick: () => setHost(h.name),
              }))}
            />
          </section>
        )}

        {choices.length > 1 && (
          <section className="tasks-pick" aria-labelledby="newsession-agent">
            <h3 className="t-label tasks-pick__name" id="newsession-agent">
              {t("workshop.newSessionWhichAgent")}
            </h3>
            <WordLinks
              className="tasks-pick__words"
              items={okChoices.map((c) => ({
                label: c.spec.name,
                current: agentNow === c.spec.id,
                disabled: busy,
                onClick: () => setAgent(c.spec.id),
              }))}
            />
            {agentNow !== "claude" && (
              <p className="t-caption tasks-agents__note">
                {acpNow
                  ? t("session.acpNotOnMac", { agent: acpNow })
                  : t("workshop.newSessionAgentNote")}
              </p>
            )}
            {offChoices.length > 0 && (
              <ul className="tasks-agents__off">
                {offChoices.map((c) => (
                  <li key={c.spec.id} data-agent={c.spec.id}>
                    <span className="t-ui tasks-agents__name">
                      {c.spec.name}
                    </span>
                    <span className="t-caption tasks-agents__why">
                      {c.why === "needsLogin"
                        ? t("workshop.newSessionAgentNeedsLogin")
                        : t("workshop.newSessionAgentNotInstalled")}
                    </span>
                    <WordLink
                      label={
                        c.why === "needsLogin"
                          ? t("workshop.newSessionAgentLoginGuide")
                          : t("workshop.newSessionAgentGuide")
                      }
                      href={agentGuideHash(c.spec.id)}
                      onClick={onClose}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <div>
          <Field
            label={t("workshop.newSessionFolder")}
            value={filter}
            onChange={(v) => {
              setFilter(v);
              setPicked(null);
            }}
            type="search"
            placeholder={t("workshop.newSessionSearch")}
            note={
              agentNow === "claude"
                ? t("workshop.newSessionFolderNote")
                : acpNow
                  ? t("session.acpFolderNote")
                  : t("workshop.newSessionFolderNoteOther")
            }
          />
          <WordLinks
            items={[
              {
                label: browse
                  ? t("workshop.workshopBrowseClose")
                  : t("workshop.workshopBrowseOpen"),
                disabled: busy,
                onClick: () => setBrowse((v) => !v),
              },
            ]}
          />
          {browse && host && (
            <FolderBrowser
              host={host}
              start={browseStart(picked ?? typedPath ?? "")}
              onPick={(p) => {
                setPicked(p);
                setFilter("");
                setBrowse(false);
              }}
            />
          )}
          {!browse && (
            <ul
              className="tasks-folders"
              aria-label={t("workshop.newSessionFolders")}
              aria-busy={folders === null || undefined}
            >
              {browsed && !q && (
                <li>
                  <button
                    type="button"
                    className="tasks-folder"
                    onClick={() => setPicked(browsed)}
                    disabled={busy}
                    aria-pressed={target === browsed}
                  >
                    <span className="tasks-folder__path">
                      {shortPath(browsed)}
                    </span>
                    <span className="tasks-folder__tag t-caption">
                      {t("workshop.newSessionBrowsed")}
                    </span>
                  </button>
                </li>
              )}
              {preset && !q && (
                <li>
                  <button
                    type="button"
                    className="tasks-folder"
                    onClick={() => setPicked(preset)}
                    disabled={busy}
                    aria-pressed={target === preset}
                  >
                    <span className="tasks-folder__path">
                      {shortPath(preset)}
                    </span>
                    <span className="tasks-folder__tag t-caption">
                      {t("workshop.newSessionThisProject")}
                    </span>
                  </button>
                </li>
              )}
              {typedPath && !typedIsListed && (
                <li>
                  <button
                    type="button"
                    className="tasks-folder"
                    aria-pressed={picked === null}
                    onClick={() => setPicked(null)}
                    disabled={busy}
                  >
                    <span className="tasks-folder__path">{typedPath}</span>
                    <span className="tasks-folder__tag t-caption">
                      {t("workshop.newSessionTyped")}
                    </span>
                  </button>
                </li>
              )}
              {shown.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    className="tasks-folder"
                    onClick={() => setPicked(f.path)}
                    disabled={busy}
                    aria-pressed={target === f.path}
                  >
                    <span className="tasks-folder__path">
                      {shortPath(f.path)}
                    </span>
                    {f.recent && (
                      <span className="tasks-folder__tag t-caption">
                        {t("workshop.newSessionRecent")}
                      </span>
                    )}
                  </button>
                </li>
              ))}
              {folders !== null &&
                shown.length === 0 &&
                !typedPath &&
                !(preset && !q) &&
                !browsed && (
                  <li className="t-caption tasks-folders__none">
                    {t("workshop.newSessionNoMatch")}
                  </li>
                )}
            </ul>
          )}
        </div>

        <Field
          label={t("workshop.newSessionName")}
          value={name}
          onChange={(v) =>
            setName(
              v
                .replace(/[\r\n]/g, "")
                .replace(/^\/+/, "")
                .slice(0, 60),
            )
          }
          placeholder={t("workshop.newSessionNameHint")}
        />
        <Dictate className="tasks-sheet__dict">
          <Field
            label={t("workshop.newSessionPrompt")}
            value={prompt}
            onChange={setPrompt}
            multiline
            placeholder={t("workshop.newSessionPromptHint")}
          />
        </Dictate>

        {problem && (
          <p className="tasks-sheet__problem" role="alert">
            <span className="t-label t-seal">
              {t("workshop.newSessionCheck")}
            </span>
            <span className="t-caption">{problem}</span>
          </p>
        )}
      </div>
    </Sheet>
  );
}

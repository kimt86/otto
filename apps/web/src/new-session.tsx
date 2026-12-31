// 새로 열기(O-120) — 기기 → 무엇을(설치된 CLI · 명령 직접 적기 · 터미널) → 폴더. 기기가 하나면 첫 단계는 없다.
// 꼴은 docs/design.md §3 Sheet(full) + Field + 낱말 고르기 + 주 단추 하나.
//  - Claude 와 표에 있는 CLI 는 세션으로 연다(폴더가 있어야 한다). 처음 여는 폴더의 신뢰 질문은 세션 목록 맨 위에 카드로 온다 — OTTO 는 답하지 않는다.
//  - 명령과 터미널은 지킴이가 있는 기기에서만. 폴더를 비우면 홈이다. 친 명령은 기기마다 이 브라우저에만 기억하고, 비밀처럼 보이면 기억하지 않는다(term/model.ts).
//  - 못 여는 CLI(설치 안 됨·로그인 필요)는 접어 둔다.
import { useEffect, useMemo, useState } from "react";
import { pressKey } from "./term/api.ts";
import { forgetCommand, recentCommands, rememberCommand } from "./term/model.ts";
import { openTerm } from "./term/open.ts";
import { useTerms } from "./term/use-terms.ts";
import { api, AuthError, type CcHost } from "./api.ts";
import { shortPath } from "./sessions.tsx";
import { Button, Field, Icon, Sheet, WordLink, WordLinks } from "./design/index.ts";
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

/** 기기 화면(term-machines) — 기기를 더하는 곳 */
const MACHINES_HASH = "#/workshop/machines";

/** 고른 것이 CLI 가 아닐 때의 이름(에이전트 id 와 겹치지 않는다) */
const SHELL = ":shell";
const COMMAND = ":command";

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

type Place = { host: string; path: string };

/** 고를 기기: 프로젝트 방에서 열면 그 프로젝트의 폴더가 있는 기기만(꺼진 것은 보이되 고를 수 없다), 아니면 연결된 기기 전부 */
export function deviceChoices(connected: string[], places: Place[] | undefined): { name: string; off: boolean }[] {
  const names = places?.length ? [...new Set(places.map((p) => p.host))] : connected;
  return names.map((name) => ({ name, off: !connected.includes(name) }));
}

/** 그 기기에서 미리 보일 폴더들(맨 위 줄). 기기를 바꾸면 그 기기의 프로젝트 폴더로 바뀐다 — 처음 고른 폴더가 먼저 */
export function presetFolders(host: string, initialHost: string | undefined, initialPath: string | undefined, places: Place[] | undefined): string[] {
  const first = presetFolder(host, initialHost, initialPath);
  const rest = (places ?? []).flatMap((p) => presetFolder(host, p.host, p.path) ?? []);
  return [...new Set([...(first ? [first] : []), ...rest])];
}

export function NewSessionSheet({
  hosts,
  initialHost,
  initialPath,
  places,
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
  /** 프로젝트의 폴더 전부(프로젝트 방) — 있으면 기기는 이 가운데서만 고른다 */
  places?: Place[];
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
  const devices = deviceChoices(hosts.map((h) => h.name), places);
  const presets = useMemo(() => presetFolders(host, initialHost, initialPath, places), [host, initialHost, initialPath, places]);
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
  const { hosts: termHosts } = useTerms();
  /** 지킴이가 있는 기기만 터미널과 직접 적은 명령을 연다 */
  const canTerm = !!termHosts.find((h) => h.host === host)?.available;
  const [command, setCommand] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [showOff, setShowOff] = useState(false);
  useEffect(() => setRecent(recentCommands(host)), [host]);
  // 고른 것을 이 기기에서 못 열면 Claude 로 돌린다
  const agentNow = (canTerm && (agent === SHELL || agent === COMMAND)) || okChoices.some((c) => c.spec.id === agent) ? agent : "claude";
  const plain = agentNow === SHELL || agentNow === COMMAND;

  useEffect(() => {
    if (!host) return;
    setFolders(null);
    setPicked(presets[0] ?? null);
    api
      .ccFolders(host)
      .then((r) => setFolders(r.folders))
      .catch((e: unknown) => {
        if (e instanceof AuthError) onError(e);
        else setProblem(e instanceof Error ? e.message : String(e));
        setFolders([]);
      });
  }, [host, onError, presets]);

  const q = filter.trim();
  const typedPath = typedPathOf(q);
  const shown = useMemo(() => {
    // 미리 고른 폴더는 맨 위 줄로 따로 보이니 목록에서 뺀다
    const all = (folders ?? []).filter((f) => !presets.includes(f.path));
    if (!q) return all;
    const needle = q.toLowerCase();
    return all.filter(
      (f) =>
        shortPath(f.path).toLowerCase().includes(needle) ||
        f.path.toLowerCase().includes(needle),
    );
  }, [folders, q, presets]);
  const typedIsListed =
    typedPath !== null &&
    (folders ?? []).some(
      (f) => f.path === typedPath || shortPath(f.path) === typedPath,
    );
  // 둘러보기로 고른 폴더가 목록에 없으면 따로 한 줄로 보인다
  const browsed =
    picked &&
    !presets.includes(picked) &&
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
  const ready = agentNow === COMMAND ? !!command.trim() : agentNow === SHELL || !!target;
  // 같은 것을 두 번 눌러도 하나만 열린다. 내용이 바뀌면 새 누름이다
  const key = useMemo(pressKey, [host, agentNow, command, target]);

  const start = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (plain) {
        const c = command.trim();
        await openTerm(host, { ...(target ? { cwd: target } : {}), ...(agentNow === COMMAND ? { command: c } : {}) }, true, key);
        if (agentNow === COMMAND) rememberCommand(host, c);
        onStarted(host, null);
        return;
      }
      if (!target) return;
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
      title={t("terminal.newTitle")}
      foot={
        <div className="tasks-sheet__foot">
          <p className="t-caption tasks-sheet__target">
            {target ? shortPath(target) : plain ? t("terminal.newHome") : t("terminal.newPick")}
          </p>
          <WordLinks items={[{ label: t("workshop.newSessionStop"), onClick: onClose, disabled: busy }]} />
          <Button busy={busy} disabled={!ready} onClick={() => void start()}>
            {t("terminal.newOpen")}
          </Button>
        </div>
      }
    >
      <div className="tasks-sheet">
        {devices.length > 1 && (
          <section className="tasks-pick" aria-labelledby="newsession-host">
            <h3 className="t-label tasks-pick__name" id="newsession-host">
              {t("terminal.newDevice")}
            </h3>
            <WordLinks
              className="tasks-pick__words"
              items={[
                ...devices.map((d) => ({ label: d.off ? t("terminal.newDeviceOff", { name: d.name }) : d.name, current: host === d.name, disabled: busy || d.off, onClick: () => setHost(d.name) })),
                ...(places?.length ? [] : [{ label: t("terminal.newDeviceAdd"), href: MACHINES_HASH, onClick: onClose }]),
              ]}
            />
          </section>
        )}
        <section className="tasks-pick" aria-labelledby="newsession-agent">
          <h3 className="t-label tasks-pick__name" id="newsession-agent">
            {t("terminal.newWhat")}
          </h3>
          <WordLinks
            className="tasks-pick__words"
            items={[
              ...okChoices.map((c) => ({ label: c.spec.name, current: agentNow === c.spec.id, disabled: busy, onClick: () => setAgent(c.spec.id) })),
              ...(canTerm
                ? [
                    { label: t("terminal.terminal"), current: agentNow === SHELL, disabled: busy, onClick: () => setAgent(SHELL) },
                    { label: t("terminal.newCommand"), current: agentNow === COMMAND, disabled: busy, onClick: () => setAgent(COMMAND) },
                  ]
                : []),
            ]}
          />
          {offChoices.length > 0 && <WordLink label={t("terminal.newOff", { n: offChoices.length })} current={showOff} onClick={() => setShowOff((v) => !v)} />}
          {showOff && (
            <ul className="tasks-agents__off">
              {offChoices.map((c) => (
                <li key={c.spec.id} data-agent={c.spec.id}>
                  <span className="t-ui tasks-agents__name">{c.spec.name}</span>
                  <span className="t-caption tasks-agents__why">{c.why === "needsLogin" ? t("workshop.newSessionAgentNeedsLogin") : t("workshop.newSessionAgentNotInstalled")}</span>
                  <WordLink label={c.why === "needsLogin" ? t("workshop.newSessionAgentLoginGuide") : t("workshop.newSessionAgentGuide")} href={agentGuideHash(c.spec.id)} onClick={onClose} />
                </li>
              ))}
            </ul>
          )}
        </section>
        {agentNow === COMMAND && (
          <div>
            <Field label={t("terminal.newCommand")} value={command} onChange={(v) => setCommand(v.replace(/[\r\n]/g, ""))} onSubmit={() => void start()} placeholder={t("terminal.newCommandHint")} autoFocus />
            {recent.length > 0 && (
              <ul className="new-cmds" aria-label={t("terminal.newRecent")}>
                {recent.map((c) => (
                  <li key={c}>
                    <button type="button" className="new-cmds__pick" onClick={() => setCommand(c)} aria-pressed={command === c} disabled={busy}>
                      {c}
                    </button>
                    <button
                      type="button"
                      className="new-cmds__x"
                      aria-label={t("terminal.newForget", { command: c })}
                      onClick={() => {
                        forgetCommand(host, c);
                        setRecent(recentCommands(host));
                      }}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
              {!q && presets.map((preset) => (
                <li key={preset}>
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
              ))}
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
                !(presets.length && !q) &&
                !browsed && (
                  <li className="t-caption tasks-folders__none">
                    {t("workshop.newSessionNoMatch")}
                  </li>
                )}
            </ul>
          )}
        </div>

        {!plain && (
        <>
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
          placeholder=""
        />
        <Dictate className="tasks-sheet__dict">
          <Field
            label={t("workshop.newSessionPrompt")}
            value={prompt}
            onChange={setPrompt}
            multiline
            placeholder=""
          />
        </Dictate>
        </>
        )}

        {problem && (
          <p className="tasks-sheet__problem" role="alert">
            <span className="t-label t-seal">
              {t("workshop.newSessionCheck")}
            </span>
            <span className="t-caption">{problem}</span>
          </p>
        )}
        {hosts.length < 2 && !places?.length && <WordLink label={t("terminal.newDeviceAdd")} href={MACHINES_HASH} onClick={onClose} />}
      </div>
    </Sheet>
  );
}

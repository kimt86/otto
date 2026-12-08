// ~/.claude/settings.json 의 hooks 에 relay 용 hook 을 넣고 빼는 순수 함수.
// 우리 것은 url(command hook 은 명령 전체)로 알아본다. 기존 hook(herdr 등)은 건드리지 않는다.
// SessionStart 는 http hook 을 지원하지 않아(command·mcp_tool 만) curl 로 같은 내용을 relay 에 넘긴다.
// 모든 hook 에 X-Claude-Entrypoint(CLAUDE_CODE_ENTRYPOINT — 대화형 cli, claude -p 는 sdk-cli)를 실어 relay 가 자동 실행을 거른다.

type HookEntry = { type?: string; url?: string; command?: string; [k: string]: unknown };
type HookGroup = { matcher?: string; hooks?: HookEntry[]; [k: string]: unknown };
export type Settings = { hooks?: Record<string, HookGroup[]>; [k: string]: unknown };

/** relay 가 받는 이벤트와 timeout(초). 권한 요청만 길게 붙잡는다. */
export function relayHookEvents(permissionTimeoutS: number): Record<string, number> {
  return {
    SessionStart: 5,
    SessionEnd: 5,
    UserPromptSubmit: 5,
    Notification: 5,
    Stop: 5,
    StopFailure: 5,
    // 서브 에이전트 시작·끝(계약 2). core 가 hooks.subagent 를 알린 때만 core 로 보낸다
    SubagentStart: 5,
    SubagentStop: 5,
    // 터미널에서 허용된 권한 요청을 알아채는 데만 쓴다(relay 밖으로 나가지 않음)
    PostToolUse: 5,
    PostToolUseFailure: 5,
    PermissionRequest: permissionTimeoutS,
  };
}

export function hookUrl(port: number): string {
  return `http://127.0.0.1:${port}/hooks`;
}

/** SessionStart 용 command hook. 표준출력은 Claude 의 문맥에 들어가므로 아무것도 내지 않고, relay 가 꺼져 있어도 성공으로 끝낸다. */
export function sessionStartCommand(url: string): string {
  return `curl -s -m 2 -o /dev/null -X POST -H 'Content-Type: application/json' -H "X-Herdr-Pane: \${HERDR_PANE_ID:-}" -H "X-Claude-Entrypoint: \${CLAUDE_CODE_ENTRYPOINT:-}" --data-binary @- '${url}' || true`;
}

/** 예전에 설치한 SessionStart 명령(바꿔 넣을 때 우리 것으로 알아보려고) */
function oldSessionStartCommands(url: string): string[] {
  return [`curl -s -m 2 -o /dev/null -X POST -H 'Content-Type: application/json' -H "X-Herdr-Pane: \${HERDR_PANE_ID:-}" --data-binary @- '${url}' || true`];
}

const isOurs = (h: HookEntry, url: string) =>
  (h.type === "http" && h.url === url) ||
  (h.type === "command" && (h.command === sessionStartCommand(url) || oldSessionStartCommands(url).includes(h.command ?? "")));

/** relay hook 을 모두 뺀다. 비게 된 그룹·이벤트도 지운다. */
export function removeRelayHooks(s: Settings, url: string): Settings {
  if (!s.hooks) return s;
  const hooks: Record<string, HookGroup[]> = {};
  for (const [event, groups] of Object.entries(s.hooks)) {
    const kept = groups
      .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h, url)) }))
      .filter((g) => g.hooks.length > 0);
    if (kept.length) hooks[event] = kept;
  }
  const { hooks: _drop, ...rest } = s;
  return Object.keys(hooks).length ? { ...rest, hooks } : rest;
}

/** relay hook 을 넣는다. 이미 있으면 바꿔 넣는다(여러 번 실행해도 같은 결과). */
export function addRelayHooks(s: Settings, url: string, permissionTimeoutS: number): Settings {
  const base = removeRelayHooks(s, url);
  const hooks: Record<string, HookGroup[]> = { ...(base.hooks ?? {}) };
  for (const [event, timeout] of Object.entries(relayHookEvents(permissionTimeoutS))) {
    hooks[event] = [
      ...(hooks[event] ?? []),
      {
        hooks: [
          event === "SessionStart"
            ? { type: "command", command: sessionStartCommand(url), timeout }
            : {
                type: "http",
                url,
                // herdr 안에서 도는 세션이면 pane ID 가 실린다(밖이면 빈 값). 띄운 방식(cli·sdk-cli 등)도 같이
                headers: { "X-Herdr-Pane": "$HERDR_PANE_ID", "X-Claude-Entrypoint": "$CLAUDE_CODE_ENTRYPOINT" },
                allowedEnvVars: ["HERDR_PANE_ID", "CLAUDE_CODE_ENTRYPOINT"],
                timeout,
              },
        ],
      },
    ];
  }
  return { ...base, hooks };
}

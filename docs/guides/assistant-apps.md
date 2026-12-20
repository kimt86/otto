# Using OTTO from other agent apps

OTTO exposes an MCP server, so an assistant app (Claude on claude.ai, Claude Code, Muse, or anything that speaks MCP) can report on your day and projects and, if you allow it, act for you. There is also a small `otto` command for the terminal.

Decision record: [O-75 in docs/decisions.md](../decisions.md) (Korean).

## What an app can do

Every connection is **read** or **read + write**. Read is the default.

| Tool | Scope | What it does |
| --- | --- | --- |
| `otto_today` | read | Today's screen: calendar, briefing, goals, to-dos, projects |
| `otto_schedule` | read | Google Calendar between two days (up to 31 days) |
| `otto_projects` | read | Projects, their Claude Code sessions, cards waiting for you |
| `otto_session` | read | Recent transcript of one session |
| `otto_pending` | read | Cards waiting in OTTO (list only — answer them in the OTTO app) |
| `todo_list`, `records_read`, `sources_search`, … | read | The older read tools |
| `otto_say`, `otto_reply_wait` | write | Talk to OTTO in your one conversation and get its reply |
| `session_send` | write | Send a prompt to a running session, as if you typed it with @ |
| `project_dispatch` | write | Give a project a task; OTTO picks the session or starts a new one. If it isn't sure, it sends nothing and returns the choices |
| `todo_add`, `todo_done` | write | Add or complete a to-do |

The five `otto_*` report tools need a token or OAuth connection made after they were added. Tokens made earlier keep exactly their old tool set (Settings shows them as "Read only (old token)"); make a new token to get the report tools.

Never possible from outside: reading the secret vault, answering approval cards (or a session's permission/question prompt — sending to a session that is waiting for one is refused), and text starting with `!`, `/` or `#` (Claude Code shell mode, slash commands, memory). When you talk to OTTO with `otto_say`, OTTO also cannot change its memory, topic pages, plans or record lines, and cannot read your browser, mail bodies, Drive/Docs/Sheets contents or repository files in that turn. Each connection can have at most 3 `otto_say` messages waiting. Writes OTTO makes during an `otto_say` turn still become approval cards in the OTTO app. Every write from outside shows a notification ("Duet: sent to project …") and is written to the audit log without the message text.

## Connecting

The MCP address is `https://otto-api.akadia.app/mcp` (your `OTTO_PUBLIC_MACHINE_URL` + `/mcp`).

**claude.ai (and the Claude apps):** Settings › Connectors › Add custom connector › paste the address. Claude opens OTTO's consent page (behind your Cloudflare Access login). It shows the app's name, where it will return, and an "also allow writing" box, which is off by default — tick it to let the app talk to OTTO, instruct projects and change to-dos. If the app returns anywhere other than claude.ai, claude.com or this computer, the page shows a strong warning.

**Claude Code:**

```sh
# OAuth (opens the same consent page)
claude mcp add --transport http otto https://otto-api.akadia.app/mcp
# or a token made in OTTO › Settings › Connections › MCP
claude mcp add --transport http otto https://otto-api.akadia.app/mcp --header "Authorization: Bearer <token>"
```

**Muse and other apps:** add a remote (Streamable HTTP) MCP server with the same address. If the app supports OAuth it will open the consent page; otherwise give it a token as an `Authorization: Bearer` header.

**Tokens:** OTTO › Settings › Connections › MCP › name it › tick "also allow writing" if needed › make. The token is shown once. Each token and each OAuth app is listed with its scope and last use, and can be removed or disconnected there.

OAuth details: dynamic client registration, authorization code with PKCE (S256 only), access tokens last 1 hour, refresh tokens 30 days and rotate on every use (a second refresh with the same old token within 30 seconds gets its own new pair; later reuse disconnects the app). Redirects must be https, or http on localhost/127.0.0.1.

## The `otto` command

```sh
pbpaste | node apps/cli/src/main.ts login           # token from Settings › Connections › MCP, stored in the macOS Keychain
node apps/cli/src/main.ts login --url https://otto-api.akadia.app/mcp   # when not on the OTTO Mac
alias otto="node $PWD/apps/cli/src/main.ts"

otto whoami                      # address, read or read + write, tool count
otto today
otto schedule 2026-12-21 2026-12-27
otto projects otto
otto session mac 1f2e… --limit 30
otto pending
otto say "what's left for this week?"
otto send otto "fix the failing web test"        # project → OTTO picks the session
otto send otto "write the release notes" --new   # start a new session in that project
otto send mac/1f2e… "go ahead"                   # one session
otto todo add "call the bank" --due 2026-12-22 --time 10:00
otto todo done 42
otto --json projects             # raw JSON for scripts and other agents
otto call todo_list '{"which":"open"}'      # any tool by name with JSON arguments
```

The token never appears in output or in the process list. Only `https://` addresses, or `http://` on localhost/127.0.0.1, are accepted (exit code 2 otherwise). Address: `--url`, then `OTTO_MCP_URL`, then `~/.config/otto/cli.json` (written by `login --url`), then `http://127.0.0.1:8801/mcp`. Exit codes: 0 ok, 1 tool error, 2 usage, 3 auth (no token, wrong token, read-only token), 4 can't connect. `otto logout` removes the token.

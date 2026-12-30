# Coding agents in the Workshop

[한국어](agents.ko.md)

OTTO's Workshop can start a coding agent on any of your Macs and let you watch and drive it from the phone. Claude Code gets the full experience (conversation view, approval cards, model switching, usage, account switching). Agents that speak the [Agent Client Protocol](https://agentclientprotocol.com) (ACP) — Antigravity (`agy acp`) and OpenCode (`opencode acp`) — open as a **conversation** in OTTO, just like Claude Code: the same session list, conversation view, approval cards, model and mode sheets. Other agents start in a herdr tab, and you drive them through a **screen view**: the agent's terminal with colors, arrow/Enter/Esc/number keys, a text box, and a close button.

Everything here happens on the Mac that runs the OTTO relay. **You install and log in yourself, in a terminal on that Mac.** OTTO never asks for passwords, tokens or API keys for these agents.

## How it works

1. The relay looks for each agent's binary on `PATH`, `~/.local/bin` and `/opt/homebrew/bin` when it starts, every 6 hours, and when you press **Check again** in Settings. It reads the version and, where the CLI has a read-only way to tell, whether you're logged in.
2. **Settings › Agents & accounts** shows one row per agent: version, logged in / needs login / not installed. Expanding a row shows the steps below and the official docs link.
3. **New session** lets you pick any agent that is installed and not "needs login" on that Mac (Claude Code is the default). The relay opens a new herdr tab in the folder you chose and starts the agent with `herdr agent start --kind <kind>`.
4. If the agent shows a question first (for example "Do you trust the contents of this project?"), OTTO does not send your first message into it. Answer it in the screen view, then send your message.

You need herdr 0.7.5 or newer and an up-to-date relay. With an older relay, the agent picker simply doesn't appear and Claude Code works as before.

## Supported agents

| Agent | Vendor | Install | Log in | Check | Docs |
|---|---|---|---|---|---|
| Claude Code | Anthropic | `curl -fsSL https://claude.ai/install.sh \| bash` or `npm install -g @anthropic-ai/claude-code` | `claude auth login` | `claude auth status` | [docs](https://code.claude.com/docs/en/overview) |
| Antigravity CLI | Google | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | `agy login` | `agy login --status` | [docs](https://antigravity.google/docs/getting-started) |
| Gemini CLI | Google | `npm install -g @google/gemini-cli` or `brew install gemini-cli` | on first run | `gemini --version` | [docs](https://geminicli.com/docs/) |
| Codex CLI | OpenAI | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`, `npm install -g @openai/codex` or `brew install --cask codex` | `codex login` | `codex login status` | [docs](https://developers.openai.com/codex) |
| OpenCode | OpenCode | `curl -fsSL https://opencode.ai/v2/install \| bash` or `brew install opencode` | `opencode auth login` | `opencode auth list` | [docs](https://opencode.ai/docs) |
| Grok Build | xAI | `curl -fsSL https://x.ai/cli/unified/install.sh \| bash` | `grok login` | `grok version` | [docs](https://docs.grok.com/build/overview) |
| Cursor Agent | Cursor | see the docs | see the docs | `cursor-agent --version` | [docs](https://cursor.com/cli) |
| GitHub Copilot CLI | GitHub | `npm install -g @github/copilot` or `brew install --cask copilot-cli` | `copilot login` | `copilot --version` | [docs](https://docs.github.com/en/copilot/how-tos/copilot-cli) |

Commands come from each vendor's official docs (December 2026). Where we could not confirm a command, the app shows only the docs link. If a command has changed, follow the official docs; the catalog lives in `packages/shared/src/agents.ts`.

Notes:

- **Antigravity CLI** is Google's successor to Gemini CLI for personal Google accounts. Its Google subscription limits (5-hour and 7-day) show up inside the Antigravity row in Settings.
- **API keys** (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`) work if they are set in the shell that runs the relay. Prefer the vendor's own login when you can.
- **Login status** is read without side effects: `claude auth status --json` (only the logged-in flag is read), `agy login --status` and `codex login status` (exit code). For the other agents, OTTO can't tell, so it shows only the version. Follow the agent's own prompt the first time you start it.

## What OTTO can do with each agent

| | Claude Code | ACP agents (Antigravity, OpenCode) | Other agents |
|---|---|---|---|
| Start a new session from the phone | yes | yes | yes |
| Same session list, project list, service tag on each row | yes | yes | session list only ("Other agents") |
| Conversation view (messages, thoughts, tool rows, plan) | yes | yes | no |
| Approval cards | yes | yes (Allow / Always allow / Deny, as the agent offers them) | no |
| Send, stop, rename, end | yes | yes | screen view |
| Model switching | yes | the agent's own model list | no |
| Mode switching | permission modes | the agent's own modes (e.g. Default, Plan) | no |
| Effort, rewind, subagents, update/restart | yes | no | no |
| Visible in the Mac terminal | yes (herdr tab) | **no** — the agent runs inside the relay | yes (herdr tab) |
| Screen view (colors, keys, text, close) | through the terminal tab | no | yes |
| Usage, accounts | yes | Antigravity shows Google subscription limits | — |
| Remote Control (keep-alive) | yes | no | no |

ACP sessions survive a relay restart: the relay remembers them and reopens the conversation (`session/load`) the next time you open or message it. Attaching files other than images is not available in ACP sessions yet.

## How terminal agents report their status

When an agent runs in a terminal, OTTO reads its status from the CLI's official hooks (or plugin) instead of guessing from the screen. The receiver and the code that edits the settings exist, but they are **not switched on yet**. Once there is a screen for it, OTTO will show what changes and ask before adding anything.

| Agent | Signal | Knows "waiting" | Knows "interrupted" | Added to | Reopen a conversation |
|---|---|---|---|---|---|
| Claude Code | state file | yes | yes | — | `claude --resume <id>` |
| Codex CLI | hooks | yes | yes | `~/.codex/hooks.json` (or `config.toml` if you keep hooks there) | `codex resume <id>` |
| OpenCode 2 | plugin | yes | yes | `~/.config/opencode/plugins/otto-signals/` | `opencode --session <id>` |
| Grok Build | hooks | yes | yes | `~/.grok/hooks/otto-signals.json` | `grok --resume <id>` |
| GitHub Copilot CLI | hooks | yes | no | `~/.copilot/hooks/otto-signals.json` | `copilot --resume=<id>` |
| Gemini CLI | hooks | yes | no | `~/.gemini/settings.json` | `gemini --resume <id>` |
| Antigravity CLI | hooks | no | yes | `~/.gemini/config/hooks.json` | `agy --conversation <id>` |
| Cursor Agent | hooks | no | yes | `~/.cursor/hooks.json` | unknown (not found in the official docs) |

- The table follows the official docs as of December 2026. Only **OpenCode 2.2.5** and **GitHub Copilot CLI 1.0.22** were actually run to watch the signals. The others were tested only with example payloads from the docs.
- Where **"waiting"** is "no", the agent looks busy even while it asks for permission.
- Where **"interrupted"** is "no", the agent keeps its previous status after Esc until you send the next message.
- **Codex CLI** runs a new hook only after you approve it. After adding it, open `/hooks` in Codex and approve it.
- Without a conversation ID, OTTO can use `codex resume --last`, `claude --continue` or `grok --continue` (the latest in this folder). It does not do so when another pane uses the same folder, because that could open the wrong conversation. For the other agents "latest in this folder" is not certain, so OTTO reopens them only by ID.

## Step by step

1. On the Mac that runs the relay, open a terminal and run the **Install** command for your agent.
2. Run the **Log in** command. A browser opens; finish the login there.
3. Run the **Check** command. It should print a version or "logged in".
4. In OTTO, open **Settings › Agents & accounts**, expand the agent and press **Check again**. The row should show the version and "Logged in" (or just the version if OTTO can't tell).
5. In the Workshop, press **New session**, pick the agent and a folder, and start.

## Troubleshooting

- **"relay update needed"**: the relay on that Mac doesn't know about other agents yet. Update OTTO on that Mac and restart the relay.
- **"Not installed" but you installed it**: the relay only looks in `PATH`, `~/.local/bin` and `/opt/homebrew/bin`. Make sure the binary is in one of those, then press **Check again**.
- **The first message didn't arrive**: the agent was asking something (trust prompt, setup). Answer it in the screen view and send the message again.
- **Closing**: **Close** in the screen view closes the herdr tab (or only the pane if the tab has other panes). The agent stops.

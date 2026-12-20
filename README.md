# OTTO

**A single-user life assistant that runs on one home Mac and plans the day with you.**

OTTO sits between a planner, a personal assistant and a remote control for coding agents. It holds a plan ladder (life → year → month → week → today). Todos, records, projects and calendar hang off that plan. An always-on agent keeps everything moving. You talk to it by typing, by voice, or through smart glasses.

It is built by one person, for one person, and runs in production on my own Mac. The UI is in English or Korean, chosen at first run. This README is in English for outside readers.

> Status: personal daily-use software. It is not a hosted service and is not designed for multiple users. It is the successor to an earlier personal assistant (October 2026). OTTO was rebuilt from scratch on a new skeleton in December 2026: about 550 commits and 423 test files in its first week.

---

## Screenshots

All screenshots show the English UI on a test instance filled with generated demo data (`scripts/preview/seed.ts --lang en --tz America/New_York`). No real personal data is shown. One part is still Korean: the morning question on Today, because the daily-question bank has no English version yet (see the roadmap).

| | | |
|:-:|:-:|:-:|
| <img src="docs/screens/today.png" width="250" alt="Today screen on a phone"> | <img src="docs/screens/plan.png" width="250" alt="Weekly plan on a phone"> | <img src="docs/screens/records.png" width="250" alt="Records timeline on a phone"> |
| **Today**: date, a morning question drawn from your plan and records (still Korean), and the morning briefing | **Plan**: this week's goals; progress counts itself from records | **Records**: one timeline for spending, meals, photos, notes and more |
| <img src="docs/screens/workshop-session.png" width="250" alt="A live Claude Code session with an approval card"> | <img src="docs/screens/heard-talk.png" width="250" alt="A summarized conversation"> | <img src="docs/screens/workshop-projects.png" width="250" alt="Workshop project board"> |
| **Workshop**: a live Claude Code session asking to run a risky command; approve from the phone | **Heard**: a captured conversation, summarized with what was decided | **Workshop**: the project board, with the session that needs approval on top |

<img src="docs/screens/today-desktop.png" alt="Today screen on a desktop browser">

**Today on desktop**: navigation with counts on the left, today's calendar and todos around a "now" line in the middle, and the assistant on the right.

## What it does

| Area | What happens |
|---|---|
| **Today** | One screen with the plan ladder (year/month/week goals as one-line rows, today's todos expanded). It also shows a project board, today's calendar and a morning-briefing / evening-wrap-up strip that changes with the time of day. |
| **Plan** | OTTO interviews you to draft a life plan, then year → month → week goals. Progress counts itself from records when it can be counted (spending, income, workouts, reading, meals, todos) and falls back to a checkbox when it cannot. Weekly and monthly reviews are conversations. |
| **Records** | Diary, ledger, meals, workouts, body, reading, travel, notes, photos and user-defined record apps, all in a local SQLite database. |
| **Workshop** | Remote control for Claude Code sessions on any of my machines: live terminal (xterm.js), approvals, model/effort switching, new sessions, file viewer. You can also hand a task to a project from the phone. Other coding agents (Antigravity, Gemini, Codex, OpenCode, Grok, Cursor) start from the same sheet and are driven through a screen view; see the [agent setup guide](docs/guides/agents.md). |
| **Heard** | Any microphone (phone, laptop browser, external mic, or smart glasses) becomes one "mic source". OTTO gives live captions, live translation, conversation summaries, meeting notes, live hints and spoken commands that it detects and runs. |
| **Glasses** | A plugin for Even Realities G2 smart glasses shows a heads-up display with captions, hints, the next calendar item and command results. |
| **Assistant** | A chat agent that has tools over all of the above: todos, plan, records, calendar, Gmail/Drive, projects and code sessions. Write actions show a confirmation card and can be undone. It also exposes an MCP server, so other agents can use OTTO's tools. |
| **Errands** | Hand a web task ("book this", "find that") to a browser agent ([Aside](https://aside.com)) per profile. Watch it go from needs-confirmation → running → done, with push notifications at each turn. |
| **Voice control** | Drive the app hands-free: "press approve", "type … into the session", or "OTTO, …" to hand a request to the assistant. Risky buttons need a spoken yes. |
| **Rhythm & push** | Morning briefing, evening wrap-up and end-of-week/month reviews, delivered as Web Push notifications to the installed PWA. |

## Architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    web[Web PWA<br/>React]
    g2[G2 glasses plugin<br/>Even Hub SDK]
    mic[Any mic<br/>phone / browser / external]
  end

  subgraph mac[Home Mac — always on]
    core[core<br/>Hono + node:sqlite<br/>pluggable model provider]
    asr[asr<br/>local Qwen3-ASR server]
    db[(SQLite)]
  end

  subgraph hosts[Each dev machine]
    relay[relay<br/>node-pty + hooks]
    cc[Claude Code sessions]
  end

  web <--> core
  g2 <--> core
  mic --> core
  core --- db
  core <--> asr
  core <-->|WebSocket| relay
  relay <--> cc
  core <--> google[Google<br/>Calendar · Gmail · Drive · Sheets]
  core <--> stt[Soniox<br/>streaming STT]
```

The home Mac is the brain. Clients only draw screens. Everything stateful (database, agent, schedules, speech pipeline) lives in `core`.

## Repository layout

```
apps/
  core/      Server: HTTP + WebSocket API, agent, modules (plan, todos, records, heard, g2, cc, rhythm, vault, …)
  web/       PWA client (React): Today · Plan · Records · Workshop · Heard
  relay/     Runs on each dev machine; bridges Claude Code sessions (PTY, hooks, files) to core
  g2/        Smart-glasses app for Even Realities G2
  asr/       Local Qwen3-ASR transcription server (Python) for rolling captions
packages/
  shared/    Types and logic shared by core, web, relay and g2 (zod schemas, HUD layout, …)
connectors/
  google/       Google Calendar · Gmail · Drive · Sheets tools
  claude-code/  Claude Code session / project tools
docs/        Vision, decisions and migration plan (Korean)
scripts/     Secret/personal-info check, launchd templates, cutover tools
```

About 230k lines of TypeScript over 1,000+ source files.

## Tech choices

- **Node 25, TypeScript run natively, no build step on the server.** `node:sqlite` for storage, Hono for HTTP, `ws` for sockets.
- **Brain (pluggable model provider):** OTTO's thinking (assistant chat with tools, briefings, hints, translation, plan interviews, record parsing) goes through one provider layer. Each role (`chat`, `light`) can use one of three providers, picked in the app's settings:
  - **Claude Agent SDK**, the default and current production path.
  - **Any OpenAI-compatible API**, with presets for **xAI Grok**, OpenAI and OpenRouter, plus a custom URL. All assistant tools are exposed through function calling.
  - **An installed CLI agent run headless** (`claude -p`, `opencode run`, or a custom command), so an existing subscription can power OTTO. The Claude CLI gets OTTO's tools through OTTO's own MCP server.
- **Tools:** modules register them once, and every provider sees the same set. Every write tool goes through a confirm/undo layer.
- **Speech:** Soniox streaming STT with speaker labels for live use. A local Qwen3-ASR server rewrites rolling captions. Silero VAD runs through `onnxruntime-node`, plus a loudness filter.
- **Web:** React + xterm.js (WebGL) for live terminals, installable PWA, Web Push (VAPID).
- **Secrets:** macOS Keychain only. They are never in files. `scripts/check-secrets.mjs` runs as a git pre-commit and commit-msg hook. It blocks tokens, personal emails, phone numbers and a private word list kept outside the repo.

## How it is built

OTTO is built with coding agents. I set the direction, make the decisions and review. Agents write most of the code under strict rules (see `CLAUDE.md`):

- Work proceeds in numbered units (`docs/migration.md`). A unit is committed only when its tests and the typecheck pass.
- Decisions and their reasons go in `docs/decisions.md`. Open choices get a recommended default and are logged in `docs/open-items.md`. Pitfalls, including attempts that did not work, go in `NOTES.md`.
- Numbers in reports must come from real command output. Measured facts and interpretations are written in separate sentences.

## Roadmap: OTTO for everyone

OTTO is turning from a one-person app into something anyone can self-host. The plan is still one instance per person, so personal data never leaves your own server.

1. **Pluggable brain.** Done: Claude, OpenAI-compatible APIs (Grok and others), and CLI agents.
2. **In-app setup and English UI.** Done: a first-run wizard with language choice and built-in login (passkey or password), so you configure everything in the app instead of in config files. English and Korean are both supported: the UI and OTTO's own messages follow the chosen language, and OTTO answers in that language. Still Korean: the prompts sent to the model (an instruction to answer in English is appended), the voice-command grammar (spoken commands are parsed as Korean), the daily-question bank, and the public legal pages.
3. **One-line install.** A Docker image plus `docker compose up`, on a Mac, a Linux server or a NAS.
4. **Any coding agent in the Workshop.** Started: pick Antigravity, Gemini, Codex, OpenCode, Grok or Cursor when you open a new session, and drive it through a screen view ([guide](docs/guides/agents.md)). Next: conversation view and approval cards for those agents.

## Running it

OTTO is wired to one person's machines and accounts. It is meant to be read, not installed as is. To set up coding agents (Claude Code, Antigravity, Codex and others) on a Mac running the relay, see [docs/guides/agents.md](docs/guides/agents.md). To run the tests:

```sh
pnpm install
pnpm typecheck
pnpm test          # runs packages one at a time
pnpm check-secrets
git config core.hooksPath .githooks   # enable the pre-commit / commit-msg checks
```

To use OTTO from other agent apps (claude.ai, Claude Code, Muse) or from the `otto` terminal command — reports, talking to OTTO, giving projects tasks — see [docs/guides/assistant-apps.md](docs/guides/assistant-apps.md).

Requires Node 25+ and pnpm 12. A real deployment also needs Keychain entries (Anthropic, Soniox, Google OAuth and others), launchd jobs and a tunnel. Those steps are in `docs/cutover.md` (Korean).

## License

No license has been chosen yet. All rights reserved for now.

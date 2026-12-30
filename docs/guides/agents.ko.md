# 작업실의 코딩 에이전트

[English](agents.md)

OTTO 작업실은 어느 맥에서든 코딩 에이전트를 띄우고, 폰에서 보고 다룰 수 있다. Claude Code 는 다 된다(대화 보기, 승인 카드, 모델 바꾸기, 사용량, 계정 바꾸기). [Agent Client Protocol](https://agentclientprotocol.com)(ACP)을 말하는 에이전트 — Antigravity(`agy acp`)·OpenCode(`opencode acp`) — 는 Claude Code 처럼 OTTO 안에서 **대화**로 열린다: 같은 세션 목록, 대화 보기, 승인 카드, 모델·모드 시트. 그 밖의 에이전트는 herdr 탭에서 띄우고 **화면 보기**로 다룬다. 화면 보기에는 그 에이전트의 터미널 화면(색 포함), 화살표·Enter·Esc·숫자 키, 글 보내기 칸, 닫기가 있다.

모든 일은 OTTO relay 가 도는 맥에서 일어난다. **설치와 로그인은 그 맥의 터미널에서 직접 한다.** OTTO 는 이 에이전트들의 비밀번호·토큰·API 키를 받지 않는다.

## 어떻게 도나

1. relay 는 각 에이전트의 실행 파일을 `PATH`, `~/.local/bin`, `/opt/homebrew/bin` 에서 찾는다. 찾는 때는 켤 때, 6시간마다, 설정에서 **다시 살피기**를 누를 때다. 찾으면 판을 읽는다. 읽기만 하는 명령이 있는 CLI 는 로그인 여부도 읽는다.
2. **설정 › 에이전트·계정**에는 에이전트마다 한 줄이 있다. 줄에는 판과 상태(로그인됨 / 로그인 필요 / 설치 안 됨)가 나온다. 줄을 펼치면 아래 단계와 공식 문서 링크가 나온다.
3. **새 세션**에서는 그 맥에 설치되고 「로그인 필요」가 아닌 에이전트를 고를 수 있다(기본은 Claude Code). relay 는 고른 폴더에 herdr 새 탭을 열고 `herdr agent start --kind <kind>` 로 에이전트를 띄운다.
4. 에이전트가 먼저 묻는 창을 띄우면(예: 「Do you trust the contents of this project?」) OTTO 는 첫 요청을 그 창에 넣지 않는다. 화면 보기에서 답한 뒤 요청을 보낸다.

herdr 0.7.5 이상과 최신 relay 가 필요하다. 옛 relay 에서는 에이전트 고르기가 나오지 않고, Claude Code 는 전과 같이 돈다.

## 지원하는 에이전트

| 에이전트 | 회사 | 설치 | 로그인 | 확인 | 문서 |
|---|---|---|---|---|---|
| Claude Code | Anthropic | `curl -fsSL https://claude.ai/install.sh \| bash` 또는 `npm install -g @anthropic-ai/claude-code` | `claude auth login` | `claude auth status` | [문서](https://code.claude.com/docs/en/overview) |
| Antigravity CLI | Google | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | `agy login` | `agy login --status` | [문서](https://antigravity.google/docs/getting-started) |
| Gemini CLI | Google | `npm install -g @google/gemini-cli` 또는 `brew install gemini-cli` | 처음 실행할 때 | `gemini --version` | [문서](https://geminicli.com/docs/) |
| Codex CLI | OpenAI | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`, `npm install -g @openai/codex` 또는 `brew install --cask codex` | `codex login` | `codex login status` | [문서](https://developers.openai.com/codex) |
| OpenCode | OpenCode | `curl -fsSL https://opencode.ai/v2/install \| bash` 또는 `brew install opencode` | `opencode auth login` | `opencode auth list` | [문서](https://opencode.ai/docs) |
| Grok Build | xAI | `curl -fsSL https://x.ai/cli/unified/install.sh \| bash` | `grok login` | `grok version` | [문서](https://docs.grok.com/build/overview) |
| Cursor Agent | Cursor | 문서 참고 | 문서 참고 | `cursor-agent --version` | [문서](https://cursor.com/cli) |
| GitHub Copilot CLI | GitHub | `npm install -g @github/copilot` 또는 `brew install --cask copilot-cli` | `copilot login` | `copilot --version` | [문서](https://docs.github.com/en/copilot/how-tos/copilot-cli) |

명령은 각 회사 공식 문서(2026년 12월)에서 가져왔다. 확인하지 못한 명령은 앱에 넣지 않았고, 공식 문서 링크만 보인다. 명령이 바뀌었으면 공식 문서를 따른다. 목록은 `packages/shared/src/agents.ts` 에 있다.

알아 둘 것:

- **Antigravity CLI** 는 Google 개인 계정용 Gemini CLI 의 다음 판이다. Google 구독 한도(5시간·7일)는 설정의 Antigravity 줄 안에 나온다.
- **API 키**(`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`)는 relay 를 띄우는 셸에 두면 쓰인다. 할 수 있으면 회사 자체 로그인을 쓴다.
- **로그인 여부**는 아무것도 바꾸지 않는 명령으로만 읽는다. `claude auth status --json` 은 로그인 여부 칸만 읽는다. `agy login --status` 와 `codex login status` 는 끝 코드로 읽는다. 나머지 에이전트는 OTTO 가 알 수 없어 판만 보인다. 처음 띄울 때 그 에이전트의 안내를 따른다.

## 에이전트별로 OTTO 에서 되는 것

| | Claude Code | ACP 에이전트(Antigravity·OpenCode) | 그 밖의 에이전트 |
|---|---|---|---|
| 폰에서 새 세션 띄우기 | 됨 | 됨 | 됨 |
| 같은 세션 목록·프로젝트 목록, 줄마다 서비스 표지 | 됨 | 됨 | 세션 목록의 「다른 에이전트」 장만 |
| 대화 보기(요청·생각·도구 줄·계획) | 됨 | 됨 | 안 됨 |
| 승인 카드 | 됨 | 됨(에이전트가 주는 대로 허락·늘 허락·거절) | 안 됨 |
| 보내기·멈추기·이름 바꾸기·끝내기 | 됨 | 됨 | 화면 보기로 |
| 모델 바꾸기 | 됨 | 그 에이전트의 모델 목록 | 안 됨 |
| 모드 바꾸기 | 권한 모드 | 그 에이전트의 모드(예: Default·Plan) | 안 됨 |
| 노력·되감기·서브에이전트·업데이트/재시작 | 됨 | 안 됨 | 안 됨 |
| 맥 터미널에 보임 | 됨(herdr 탭) | **안 보임** — relay 안에서 돈다 | 됨(herdr 탭) |
| 화면 보기(색·키·글·닫기) | 터미널 탭으로 | 안 됨 | 됨 |
| 사용량, 계정 | 됨 | Antigravity 는 Google 구독 한도 | — |
| Remote Control 켜 두기 | 됨 | 안 됨 | 안 됨 |

ACP 세션은 relay 를 다시 켜도 남는다. relay 가 세션을 기억했다가, 다음에 열거나 글을 보낼 때 대화를 다시 연다(`session/load`). ACP 세션에는 아직 그림 말고 다른 파일을 붙일 수 없다.

## 터미널의 에이전트가 상태를 알리는 법

에이전트가 터미널에서 돌 때 OTTO 는 화면을 짐작하지 않고 그 CLI 의 공식 hook(또는 플러그인)이 보내는 신호로 상태를 안다. 받는 곳과 설정에 넣는 코드는 있지만 **아직 켜지 않았다**. 켜는 화면이 나오면, 무엇이 바뀌는지 보인 뒤 허락을 받고 넣는다.

| 에이전트 | 신호 | 「기다림」을 앎 | 「멈춤」을 앎 | 넣는 곳 | 대화 이어 열기 |
|---|---|---|---|---|---|
| Claude Code | 상태 파일 | 됨 | 됨 | — | `claude --resume <id>` |
| Codex CLI | hook | 됨 | 됨 | `~/.codex/hooks.json`(`config.toml` 에 hook 을 적는 사람은 그 파일) | `codex resume <id>` |
| OpenCode 2 | 플러그인 | 됨 | 됨 | `~/.config/opencode/plugins/otto-signals/` | `opencode --session <id>` |
| Grok Build | hook | 됨 | 됨 | `~/.grok/hooks/otto-signals.json` | `grok --resume <id>` |
| GitHub Copilot CLI | hook | 됨 | 안 됨 | `~/.copilot/hooks/otto-signals.json` | `copilot --resume=<id>` |
| Gemini CLI | hook | 됨 | 안 됨 | `~/.gemini/settings.json` | `gemini --resume <id>` |
| Antigravity CLI | hook | 안 됨 | 됨 | `~/.gemini/config/hooks.json` | `agy --conversation <id>` |
| Cursor Agent | hook | 안 됨 | 됨 | `~/.cursor/hooks.json` | 모름(공식 문서에서 찾지 못함) |

- 2026년 12월의 공식 문서로 채웠다. 실제로 띄워 신호를 본 것은 **OpenCode 2.2.5** 와 **GitHub Copilot CLI 1.0.22** 뿐이다. 나머지는 문서의 예시 본문으로만 시험했다.
- **「기다림」이 안 되는 것**은 허락을 물을 때도 「일하는 중」으로 보인다.
- **「멈춤」이 안 되는 것**은 Esc 로 멈춘 뒤에도 다음 요청을 보낼 때까지 앞 상태로 보인다.
- **Codex CLI** 는 새 hook 을 사용자가 허락해야 돌린다. 넣은 뒤 Codex 에서 `/hooks` 를 열어 허락한다.
- 대화 ID 를 모르면 `codex resume --last`·`claude --continue`·`grok --continue`(이 폴더의 가장 최근)를 쓴다. 같은 폴더에 다른 칸이 있으면 남의 대화를 열 수 있어 쓰지 않는다. 나머지 에이전트는 「이 폴더의 가장 최근」이 확실하지 않아 ID 로만 연다.

## 차례대로

1. relay 가 도는 맥에서 터미널을 열고 그 에이전트의 **설치** 명령을 친다.
2. **로그인** 명령을 친다. 브라우저가 열리면 거기서 로그인을 마친다.
3. **확인** 명령을 친다. 판이나 「logged in」이 나와야 한다.
4. OTTO 에서 **설정 › 에이전트·계정**을 열고 그 에이전트를 펼쳐 **다시 살피기**를 누른다. 줄에 판과 「로그인됨」(OTTO 가 알 수 없으면 판만)이 나와야 한다.
5. 작업실에서 **새 세션**을 누르고 에이전트와 폴더를 골라 띄운다.

## 안 될 때

- **「relay 업데이트 필요」**: 그 맥의 relay 가 다른 에이전트를 모르는 판이다. 그 맥의 OTTO 를 올리고 relay 를 다시 켠다.
- **설치했는데 「설치 안 됨」**: relay 는 `PATH`, `~/.local/bin`, `/opt/homebrew/bin` 에서만 찾는다. 실행 파일이 그중 한 곳에 있는지 보고 **다시 살피기**를 누른다.
- **첫 요청이 안 들어갔다**: 에이전트가 무언가를 묻고 있었다(신뢰 창, 처음 설정). 화면 보기에서 답하고 요청을 다시 보낸다.
- **닫기**: 화면 보기의 **닫기**는 herdr 탭을 닫는다(탭에 다른 칸이 있으면 그 칸만). 에이전트가 끝난다.

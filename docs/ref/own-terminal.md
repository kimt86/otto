# OTTO 자체 터미널 — 설계와 약속 (O-120)

사용자 요구(2026-12-30): herdr 의존을 버린다. 세션이 도는 기기가 여럿이어도 OTTO 한 앱에서 한 곳에 있는 세션처럼 관리한다.
기기 추가는 Termius 처럼. 어떤 코딩 CLI 를 띄워도 지원한다. 터미널 세션은 계속 살아 있어야 한다. 상태는 오류 없이 바로 보인다.

정한 것: 「기기」 화면은 WORK 안(TOOL 「원격 접속」과 목록을 합친다). 기기·묶음·열쇠·경유 접속까지 만들고 포트 전달·SFTP·명령 모음은 뒤로 미룬다.
재부팅 뒤에는 같은 대화로 다시 열고 입력을 기다린다(일을 저절로 시키지 않는다). 맥 터미널에서는 `otto attach` 로 붙는다.

## 1. 부품

```
웹 ─ core(8800, hub 8802) ─ relay(기기마다) ─ 유닉스 소켓 ─ 지킴이(기기마다) ─ pty ─ CLI
                             └ 다른 기기의 relay 는 core 쪽에서 연 `ssh -R` 안으로 hub 에 붙는다
```

- **지킴이**(`apps/keeper`, 이름 `@otto/keeper`): pty 를 붙들고 화면을 기억한다. 판단하지 않는다: Claude·승인·상태의 뜻을 모른다. 작게 두고 거의 고치지 않는다.
- **relay**: 지금처럼 hook·기록·상태를 읽는다. herdr 대신 지킴이에 묻는다. 언제든 다시 켜도 된다.
- **core·웹**: 지금 구조 그대로. 기기(host)는 이미 여럿을 받는다.

## 2. 지킴이

- 폴더 `~/.otto-keeper`(0700, `OTTO_KEEPER_DIR` 로 바꿈). 소켓 `run/<세대>.sock`(0600), 세션 기록 `sessions/<id>.json`(0600), 로그. TCP 포트를 열지 않는다.
- 소켓 경로는 104바이트를 넘지 못한다(macOS). 넘으면 까닭을 적고 멈춘다.
- **세대**: 새 판은 옛 지킴이를 끄지 않는다. 새 세대가 새 소켓으로 뜨고 새 세션을 받는다. 옛 세대는 새 세션을 받지 않고, 맡은 세션이 모두 끝나면 스스로 끝난다. 클라이언트는 `run/*.sock` 전부에 붙어 합쳐 본다. 같은 판이면 새로 띄우지 않는다.
- **감독**: launchd(맥)·systemd --user(리눅스)는 짧은 `keeper ensure` 를 띄운다. ensure 는 지금 판의 지킴이가 없을 때만 새 세션(setsid)으로 떼어 띄운다. 감독 작업을 내려도 지킴이는 죽지 않아야 한다(launchd `AbandonProcessGroup`, systemd `KillMode=process`).
- **맥의 허락**: 지킴이는 「OTTO 터미널」 앱(`com.akadia.otto-terminal`) 안에서 돈다. 문서·데스크탑 같은 허락이 node 가 아니라 이 앱에 붙는다. 까닭과 다시 허락해야 하는 때는 `apps/keeper/README.md`.
- **환경**: 세션에 줄 환경은 요청이 정한다. 지킴이 자신의 환경에서 비밀(relay `shellEnv` 규칙)과 `CLAUDE*`·`HERDR*` 를 빼고 `TERM`·`COLORTERM`·`LANG`·`OTTO_PANE_ID`·`HERDR_PANE_ID`(= 칸 이름, 지금 hook 머리말이 이것을 읽는다)를 넣는다. `HERDR_ENV`·`HERDR_SOCKET_PATH` 는 넣지 않는다.
- **칸 이름**: `wk<소문자 36진 id>:p1`. herdr 칸(`w2X:p7`)과 겹치지 않고 지금의 PANE_RE 를 통과한다. 재부팅 뒤 다시 연 세션도 같은 id 를 쓴다.
- **화면**: `@xterm/headless` + serialize. 지난 줄 5,000줄. 붙는 순간의 화면과 그 뒤 출력은 빠짐도 겹침도 없어야 한다(스냅숏을 뜬 지점의 seq 부터 이어 보낸다).
- **여러 화면**: 여럿이 함께 붙는다. 크기는 마지막에 키를 치거나 크기를 바꾼 화면을 따른다. 보기로 붙은 화면(`view: true` — 폰)은 칠 수는 있지만 크기를 바꾸지 않는다.
- **느린 화면**: pty 를 멈추지 않는다. 밀린 양이 1MB 를 넘는 화면에는 쌓인 것을 버리고 스냅숏을 다시 보낸다.
- **쉰다고 끝내지 않는다.** 끝은 프로그램이 끝나거나 사용자가 닫을 때뿐이다. 끝난 세션의 마지막 화면은 24시간 보인다.
- **재부팅·지킴이 죽음**: `sessions/<id>.json` 에 cwd·크기·이름·`resume`(다시 열 명령, relay 가 채움)이 있다. 뜰 때 주인 없는 기록이 있으면 셸을 그 폴더에서 열고 `resume` 이 있으면 그 명령을 친다. 그 밖에는 아무것도 치지 않는다. `restored: true` 로 알린다. 같은 세션을 두 번 열지 않는다(기록에 부팅 번호와 pid·시작 시각).
  연달아 3번 안에 죽으면 멈추고 알린다.

### 약속(프로토콜 1)

소켓 위 프레임: `u32 길이(BE) · u8 종류 · 본문`. 종류 0 = JSON(UTF-8), 1 = 출력(`u8 id 길이 · id · u64 seq · 바이트`), 2 = 입력(`u8 id 길이 · id · 바이트`). 한 프레임 최대 8MB. seq 는 그 세션 출력의 바이트 자리다. 타입·검사는 `packages/shared/src/keeper.ts`(zod)에 두고 지킴이·relay·CLI·웹이 함께 쓴다.

- 요청 `{id, op, …}` → 답 `{id, ok:true, …}` | `{id, ok:false, code, error}`
  - `hello {proto:1, client}` → `{proto, version, gen, pid}`
  - `list` → `{sessions: KeeperSession[]}`
  - `create {cwd, argv?|command?, env?, cols, rows, label?, meta?, resume?}` → `{session}`. argv 는 셸을 거치지 않고 바로, command 는 로그인 셸에 한 줄 친다, 둘 다 없으면 로그인 셸.
  - `attach {session, cols, rows, view?}` → `{session, seq, snapshot(ANSI)}` 그 뒤 종류 1 프레임. `detach {session}`
  - `resize {session, cols, rows}` · `screen {session, format:"text"|"ansi", lines?}` → `{text, cols, rows, cursor}`
  - `text {session, text, enter?, paste?}` — paste 는 괄호 붙여넣기(그 모드가 켜졌을 때만 감싼다) · `keys {session, keys[]}` — 키 이름은 herdr send_keys 와 같은 것(enter·esc·up·…)
  - `procs {session}` → `{shellPid, foreground:[{pid,name}]}` · `kill {session, signal?}` · `remove {session}`(끝난 것만)
  - `set {session, label?, meta?, resume?}` · `shutdown {force?}` — 사는 세션이 있으면 force 없이는 거절
- 소식(모든 연결에) `{ev, …}`: `created`·`changed`(label·meta·title·cols·rows)·`exited {code, signal}`·`removed`·`activity {session, at, busy}`(출력이 나오기 시작함/1.5초 조용해짐)·`screen {session, rev}`(화면이 바뀜, 100ms 에 한 번까지)·`bell`·`notify {text}`(OSC 9·777)
- `KeeperSession`: `{id, pane, label, cwd, argv|null, command|null, pid, startedAt, cols, rows, title, busy, lastOutputAt, exited:{at,code,signal}|null, restored, resume, meta}`

## 3. relay

- `apps/relay/src/terminal.ts` 의 `Terminal` 이 지금 HerdrClient 가 하는 일의 모양이다. 구현은 둘: 지금의 herdr, 새 `keeper-client.ts`. `MixedTerminal` 이 칸 이름 앞(`wk`)으로 나눠 보내고 목록을 합친다. herdr 가 없어도(소켓 없음) 정상이다.
- 칸 ↔ Claude 세션: `~/.claude/sessions/<pid>.json` 의 pid 가 그 칸 pid 의 자손인지로 안다. hook 머리말의 칸 이름은 보조다.
- 상태: Claude 는 상태 파일(O-119)과 hook. 다른 CLI 는 §5. 화면 글자로 상태를 짐작하지 않는다.
- 새 세션은 지킴이에서 연다. Claude 세션의 `resume` 은 `claude --resume <id>`(권한 모드는 다시 맞춘다).
- core 로 새 메시지: `term.*`(attach·input·resize·detach, 출력은 shell-wire 이진 프레임을 넓혀서)와 `screen` 밀어 주기. relay·core caps 로 옛 판과 섞여도 깨지지 않게.
- ACP 세션과 붙잡아 둔 승인은 relay 를 다시 켜도 남는다(§8).

환경 변수(relay 를 띄우는 쪽에 둔다):

- `OTTO_TERMINAL=herdr` — 지킴이를 쓰지 않고 herdr 만 쓴다(되돌리기). 지킴이에서 도는 세션은 그대로 살아 있지만 OTTO 에 보이지 않는다.
- `OTTO_KEEPER_DIR` — 지킴이 폴더(기본 `~/.otto-keeper`). 지킴이와 같은 값이어야 한다.
- `OTTO_CLAUDE_COMMAND` — 지킴이 칸에서 Claude 를 띄우고 이어 여는 명령(기본 `claude`). 시험에서 `claude --setting-sources project --model haiku` 처럼 쓴다.

### 웹이 부를 것 (약속)

타입은 `@otto/shared` 의 `TermInfo`, 프레임은 `@otto/shared/shell-wire`(zod 없음 — 웹 번들에 넣어도 된다). 모두 웹 리스너(Access 뒤)이고 쓰기는 같은 출처만 받는다.
실패는 `{ok:false, message}` 또는 `{error, message?}` 이고 `message` 를 그대로 보인다. `:pane` 은 주소에 넣을 때 `encodeURIComponent`(`wk…:p1` 의 콜론).

**어느 세션에 터미널이 있나.** 세션(`GET /api/cc/sessions`)과 다른 에이전트 칸(`GET /api/agents/panes`)의 `pane` 이 지킴이 칸이면 실제 터미널이 있다: `isKeeperPane(pane)`(= `wk` 로 시작). herdr 칸·칸 없는 세션은 터미널 버튼을 두지 않는다.
거꾸로 터미널에서 세션은 `TermInfo.sessionId`(kind `claude`) 로 간다.

| 하는 일 | 부르는 것 | 답 |
|---|---|---|
| 터미널 목록 | `GET /api/cc/terms` | `{hosts:[{host, connected, available, terms: TermInfo[]}]}`. `available:false` 면 그 기기에 지킴이가 없거나(옛 relay 포함) 못 읽는 중 — 새 터미널 버튼을 끈다 |
| 새 터미널 | `POST /api/cc/terms/:host` `{session?, cwd?, command?, label?, cols, rows, key?}` | `{ok:true, pane}`. `command` 가 없으면 로그인 셸, 있으면 로그인 셸에 그 한 줄을 친다(직접 적은 CLI). 폴더는 `session`(아는 세션의 폴더) 또는 `cwd`, 둘 다 없으면 홈. `key` 는 눌린 횟수를 하나로: 화면이 만든 임의 글(1~100자), 같은 key 면 이미 연 것을 돌려준다 |
| 기기의 터미널 | `POST /api/machines/:id/term` · `POST /api/remote/machines/:id/term` | `{host, pane}`. 이미 열린 칸이 있으면 그것. 설치한 기기는 그 기기의 지킴이에 셸, 그 밖에는 이 맥의 지킴이에 core 가 만든 ssh 한 줄. 그 칸의 `TermInfo.machine` 이 기기 id 다(`self`, 넣지 않은 맥은 `tailnet:<이름>`). 되살아난 ssh 칸은 이 맥의 셸이라 이름 끝에 「(끊김)」을 붙이고, 다시 부르면 새 칸을 연다 |
| 표에 있는 CLI 로 새 세션 | 지금의 `POST /api/cc/hosts/:host/sessions` `{cwd, prompt?, name?, agent?}` | 지금과 같다. 지킴이가 있으면 `pane` 이 지킴이 칸이다 |
| 이름 | `PATCH /api/cc/terms/:host/:pane` `{label}` | `{ok:true}` |
| 끝내기 | `DELETE /api/cc/terms/:host/:pane` | `{ok:true}`. 안의 프로그램도 끝난다. 이미 끝난 것이면 목록에서 뺀다. Claude 세션은 지금의 「세션 닫기」를 쓴다(기록이 정리된다) |
| 붙을 표 | `POST /api/cc/terms/:host/:pane/ticket` | `{token, path}`. 한 번만, 60초 |

`TermInfo`: `{pane, kind: "claude"|"agent"|"command"|"shell", agent, sessionId, label, title, cwd, workspace?, startedAt, cols, rows, busy, lastOutputAt, exited:{at,code,signal,closed?}|null, restored, locked}`. `closed` 는 사용자가 닫은 것 — 셸은 닫혀도 코드 1 로 끝나므로 코드를 보이지 않는다.
상태로 쓸 수 있는 것은 `busy`(글이 나오는 중)·`exited`·`restored`(다시 열림)뿐이다. Claude 는 세션의 상태를, 신호가 있는 CLI 는 `GET /api/agents/panes` 의 `status` 를 쓴다. `unknown` 은 「모름」으로 적는다.

**소식**(`/api/events`): `cc.terms {host}` — 목록이 바뀜, 다시 부른다. `cc.live {host, sessionId, live}` — 아래. 둘 다 지나가는 소식이라 번호(id)가 없고, 끊긴 사이의 것은 다시 오지 않는다(다시 붙으면 한 번 부른다).

**붙기**: `new WebSocket(path)`(`binaryType = "arraybuffer"`) → 첫 메시지로 글 JSON `{token, cols, rows, view, scrollback?}`. `view` 를 빼면 `true`. `scrollback` 은 지난 줄 수(0~5000, 기본 1000). 그 뒤는 모두 이진이고 첫 바이트가 명령이다.

| core → 웹 (`decodeTermServer`) | 뜻 |
|---|---|
| `event ready {pane, view}` | 붙음 |
| `event state {view, cols, rows, locked}` | 칸의 실제 크기와 잠금. 붙은 직후와 바뀔 때마다. **xterm 크기는 늘 이 값**이다 — 다른 화면이 크기를 정했을 수 있다. 화면보다 크면 줄여 보이거나 가로로 민다 |
| `snapshot {cols, rows, data}` | `term.reset()` → `term.resize(cols, rows)` → `term.write(data)`. 처음에 한 번, 밀려서 쌓인 것을 버렸을 때 또 온다 |
| `output {data}` | `term.write(data)` 그대로(UTF-8 바이트) |
| `event exit {code, signal, closed?}` | 프로그램이 끝남(`closed` 면 사용자가 닫음). 마지막 화면은 그대로 둔다. 바로 뒤에 소켓이 1000 으로 닫힌다 |
| `event closed {reason, retry}` | 화면만 떨어짐. `retry:true` 면 새 표를 받아 다시 붙는다(1초부터 늘려서). `false` 면 없는 칸이다 |

| 웹 → core | 뜻 |
|---|---|
| `encodeInput(text)` | `term.onData` 의 글 그대로. 긴 붙여넣기는 `INPUT_CHUNK` 로 나눈다. 보기여도 칠 수 있다(크기만 안 바뀐다). `locked` 면 버려진다 |
| `encodeResize(cols, rows)` | 「이 화면에 맞추기」 상태에서만. 보기이면 버려진다 |
| `encodeMode(view, cols, rows)` | 보기 ↔ 맞추기를 바꾼다. 다시 붙지 않아도 된다. 스냅숏과 `state` 가 새로 온다 |
| `encodePause()` · `encodeResume()` | 못 그린 양이 많을 때(지금 `FlowControl` 그대로). 프로그램은 멈추지 않는다 |

- 폰은 `view:true` 로 붙고 「이 화면에 맞추기」를 누르면 `encodeMode(false, …)`. PC 는 `view:false`.
- `locked:true` 면 입력을 막고 「OTTO 가 조작 중」을 보인다. 보통 몇 초다.
- 터미널이 되묻는 말에 답하지 않는다: xterm 의 `onData` 가 아니라 `parser` 가 만드는 답(DA·DSR·OSC 색)은 끈다. 지킴이가 이미 물음을 빼고 보내므로 보통은 생기지 않는다.
- 표가 틀리거나 늦으면 소켓이 4001 로 닫힌다.

**진행 화면 밀어 주기.** `GET /api/cc/sessions/:host/:sessionId/live` 의 답에 `push:true` 가 있으면 그 뒤 60초 동안 바뀔 때마다 `cc.live` 가 온다(`live` 는 그 답과 같은 모양). 웹은 `push` 가 있으면 물어보기를 20초로 늦춘다(이것이 이어 달라는 뜻도 된다). 없으면(herdr 칸·옛 relay) 지금 간격 그대로다.

**CLI 신호 켜기**(사용자의 CLI 설정 파일에 hook 을 넣는다. 보여 주고 허락받은 뒤에만).

| 하는 일 | 부르는 것 | 답 |
|---|---|---|
| 바뀔 내용 | `GET /api/agents/:host/:agent/signals?on=1`(빼기는 `on=0`) | `{ok:true, state: "on"\|"partial"\|"off"\|"broken", files: string[], changes: [{file, created, deleted, added: string[], removed: string[]}], token}`. 아무것도 쓰지 않는다. `changes` 가 비면 할 일이 없다 |
| 넣기·빼기 | `POST /api/agents/:host/:agent/signals` `{on, token}` | 같은 모양. `token` 은 위에서 받은 것 — 그 사이 파일이 바뀌었으면 쓰지 않고 거절한다 |

`changes` 에는 더하고 빼는 줄만 있다. 나머지 줄은 싣지 않는다(설정 파일에 열쇠가 들어 있을 수 있다). 넣은 뒤 그 CLI 안에서 한 번 더 허락해야 하면 `agentSpec(id).signal.approve` 에 명령이 있다.

## 4. 기기

- core `apps/core/src/machines/`, kv `machines.v1`(마이그레이션 없음): `{id, name, address, port, user, auth:{kind:"key", path}|{kind:"agent"}|{kind:"config", alias}, group, jump, hostKey, installed}`. **열쇠 내용·비밀번호는 어디에도 저장하지 않는다.** 이 맥은 늘 첫 기기다.
- ssh 는 시스템 `/usr/bin/ssh` 를 argv 로 부른다(셸 문자열을 만들지 않는다). `-` 로 시작하는 값은 거절. `BatchMode=yes`, `StrictHostKeyChecking=yes`, OTTO 전용 `UserKnownHostsFile`. 지문은 `ssh-keyscan` 으로 읽어 사용자가 확인한 것만 적는다. 바뀌면 붙지 않고 알린다.
- 비밀번호 기기: 「열쇠 등록하기」를 누르면 `ssh-copy-id` 가 채워진 이 맥의 터미널이 열리고(`POST /api/machines/:id/key-term`), 사용자는 그 기기의 비밀번호만 친다. OTTO 는 비밀번호를 받아 두지도 대신 넣지도 않는다.
- 설치(사용자가 무엇을 어디에 넣는지 본 뒤 허락): `~/.otto-remote/<판>/` 에 relay·지킴이와 필요한 것, 감독 등록, Claude Code hook. relay 토큰은 ssh 표준 입력으로만 넘기고 0600 파일(맥이면 Keychain 이 ssh 에서 잠겨 있을 수 있다)로 둔다. 지울 때는 넣은 것만 정확히 뺀다. settings.json 은 백업한다(`~/.otto-remote/settings.before`).
  - 새 판은 제 폴더에 다 넣고 해시를 맞춘 뒤 `current` 링크를 바꾼다. 새 판의 relay 가 붙지 못하면 앞 판으로 돌아가고, 처음 설치면 넣은 것을 도로 뺀다. 옛 지킴이에 세션이 남아 있으면 그 판의 폴더는 남긴다.
  - 원격 맥에는 hub 에 깔린 「OTTO 터미널」 앱을 서명한 그대로 `~/Applications` 에 넣는다(설치 목록에 보인다). hub 에 없으면 넣지 않는다. 우리가 넣지 않은 앱이 이미 있으면 그대로 둔다. 허락은 그 맥의 화면에서 누른다.
  - 실행 글(`run-relay.sh`·`run-keeper.sh`)에는 node 를 찾은 자리(`/opt/homebrew/bin/node` 등) 그대로 적는다. 링크를 푼 Cellar 의 자리는 `brew upgrade` 뒤에 사라진다.
  - 쓸 node 가 없거나 24.6 미만이면 OTTO 전용 node 를 `~/.otto-remote/node/<판>/` 에 넣는다(설치 목록 첫 줄에 보인다. `node-dist.ts`). hub 가 nodejs.org 배포본을 받아 코드에 적힌 SHA256 으로 확인하고 ssh 로 보내며, 기기에서 해시와 실행을 한 번 더 본다. 그 기기의 node·PATH·셸 설정은 바꾸지 않는다. 지울 때 함께 없어지고, 첫 설치가 끝까지 못 가면 도로 뺀다. 이 hub 의 engines 는 `package.json` 대로 25 이상이다.
  - 막는 것: 전용 node 가 돌지 않는 기기, 따로 설치한 OTTO relay, 깨진 settings.json, 맥에 로그인한 화면이 없음, 리눅스 linger 꺼짐. 저절로 고치지 않고 할 일을 보인다.
- 할 일 칸(`TermInfo.task` = `login:<cli>`·`install:<cli>`·`key:<기기>`): 사용자가 단추를 누르면 표(`shared/agents.ts`)의 공식 명령 한 줄로 터미널을 연다(`POST /api/agents/:host/:agent/task`). 브라우저가 명령을 정하지 못한다. 끝나면 칸도 끝나고 relay 가 로그인 상태와 설치 판을 다시 보낸다.
  - 로그인 칸 아래 띠가 화면에 나온 주소를 지금 쓰는 브라우저에서 열고, 받은 코드를 그 터미널에 친다. 코드는 요청·DB·로그·감사에 자리가 없다. CLI 가 화면에 되비춘 것은 지킴이의 화면 기록(그 기기의 0600 파일)에 들어가므로, 로그인 칸은 끝나고 1분 뒤 기록째 치운다.
- 연결: core 쪽이 기기마다 ssh 하나를 붙들고(`-R` 로 그 기기의 127.0.0.1 포트 → hub 8802) 끊기면 다시 붙는다. 기기에 바깥으로 열린 포트를 만들지 않는다.
- 상태 낱말: 연결됨 · 연결하는 중 · 잠듦이나 꺼짐(닿지 않음) · 막힘(열쇠·지문·판 문제, 까닭과 할 일을 함께).

## 5. 모든 CLI

- 누구나: 띄우기·보기·치기·살아 있기·「글이 나오는 중/조용함/끝남」. 명령을 직접 적을 수 있다. 기다리는지는 모른다고 적는다.
- 신호가 있는 CLI 는 `apps/relay/src/cli-signals/<cli>.ts` 어댑터가 `{pane, agent, sessionId?, state: working|waiting|idle|done|error, message?, at}` 로 바꾼다. 신호는 hookPort 의 `/cli-hooks/<cli>` 로 받는다. 칸은 `OTTO_PANE_ID` 머리말. 사용자의 CLI 설정 파일에는 허락 뒤에만 넣고, 원래 내용을 지키고, 뺄 수 있어야 한다.

## 6. 모든 작업자의 규칙

- 운영을 건드리지 않는다: `~/Projects/otto`(메인 트리) · `data/` · launchd · 포트 8800~8829·7681 · `~/.claude/settings.json` · `~/.otto-relay` · herdr 의 세션. herdr 소켓에 쓰지 않는다. 커밋은 제 브랜치에만, push·배포는 대장만.
- 시험은 임시 폴더·임시 HOME·가짜 ssh. 포트는 맡은 범위만. 프로세스는 제가 띄운 PID 로만 끈다(`pkill`·`killall` 금지).
- 실제 Claude 를 띄워야 하면 `--setting-sources project --model haiku` 로(운영 hook 에 기록이 섞이지 않게), 제 빈 폴더에서, 적게.
- 공개 저장소다: 이름·이메일·테일넷·기기 이름·실제 경로의 계정 이름을 코드·시험·글에 넣지 않는다. 사람에게 보이는 글은 `packages/shared/src/i18n/{ko,en}`(키 양쪽 같게), 코드 안 한글은 `// i18n-ignore`.
- 화면: `docs/design.md` 와 `design/tokens.css` 만. PC 먼저, 폰도 된다. 설명 글을 늘어놓지 않는다. 색만으로 뜻을 전하지 않는다. 1440·1920·390 폭에서 실제로 띄워 본다.
- 끝낼 때: 맡은 것의 시험 + `pnpm typecheck` 통과 → 제 브랜치에 커밋(한국어, 무엇을 왜, 근거, 안 된 방법, 남은 일) → 보고: 만든 것, 직접 확인한 것과 결과, 확인하지 못한 것, 설계와 다르게 한 것과 까닭. 안 된 것을 된 것처럼 적지 않는다.

## 7. 검토 뒤 더한 약속 (2026-12-30, 앞 절과 다르면 이쪽을 따른다)

**지킴이**
- 물음에 답하는 것은 지킴이의 headless 화면 하나뿐이다(DA·DSR·OSC 10/11·DECRQM·XTVERSION). 웹·`otto attach` 는 답을 만들지 않는다. 화면이 몇 개 붙어도 답은 한 번이다.
- `text` 의 답에 `wrapped: boolean` 을 싣는다. 여러 줄인데 괄호 붙여넣기가 꺼져 있으면 `paste: "required"` 요청은 아무것도 쓰지 않고 `not_ready` 로 거절한다. 붙여넣기와 Enter 는 쓰기를 나눈다.
- `keys`: 이름은 대소문자를 가리지 않고, 한 글자는 그대로 친다. 화살표는 DECCKM 을 따른다. 모르는 이름은 아무것도 쓰지 않고 거절한다.
- `create` 에 `key?` — 같은 key 의 세션이 있으면 새로 만들지 않고 그것을 돌려준다.
- `create`·`set` 에 `minCols?` — 화면이 더 좁아도 그 아래로 줄이지 않는다(Claude 칸은 80).
- 세대마다 잠금 하나: 잡은 쪽만 소켓을 연다. 되살리기는 기록을 먼저 차지한 쪽만. 부팅 구별은 맥 `kern.boottime`, 리눅스 `boot_id`.
- 요청이 준 env 도 같은 규칙으로 거른다. 거름은 넓힌다(`*_KEY`·`*_PAT`·`*TOKEN*`·`*SECRET*`·`*PASSWORD*`·`*CREDENTIAL*`·`DATABASE_URL`·`OTTO_*`·`MOMO_*`). `OTTO_PANE_ID` 는 거른 뒤에 넣는다. 기록 파일에는 env 이름만, 로그에는 명령·입력·화면을 적지 않는다.
- 셸에 한 줄 치는 것(`command`·`resume`)은 출력이 조용해진 뒤에 한 번 친다.
- `title`·`notify` 는 길이를 자르고 제어 문자를 뺀다. OSC 52 는 전하지 않는다.
- 깨진 프레임·예외 하나가 지킴이를 죽이지 않는다. 옛 세대는 오래 돈다: 새 클라이언트는 `hello.version` 을 보고 낮춰 쓴다.
- 리눅스는 linger 가 꺼져 있으면 ssh 가 끊길 때 세션이 죽는다. `keeper status` 가 알린다.

**relay·core·웹**
- Claude 칸에 글을 보내기 직전에 앞 프로세스가 그 세션의 Claude 인지 확인한다. 아니면 거절한다. `/exit`·`/rename`·`/remote-control` 도 같은 문을 지난다.
- `wk` 칸은 다른 칸으로 바꾸지 않는다(`currentPane` 은 herdr 칸끼리만).
- 칸 ↔ Claude: `interactive`·`cli` 이고 앞 프로세스인 pid 만. pid 는 실행 파일과 시작 시각까지 맞아야 산 것이다.
- 지킴이나 herdr 한쪽을 못 읽으면 그쪽은 마지막으로 안 값을 싣는다. 끝남으로 바꾸지 않는다.
- relay 가 칸을 자동으로 조작하는 동안 그 칸의 사람 입력은 막고 「OTTO 가 조작 중」을 보인다.
- 폰은 보기로 붙는다. 「이 화면에 맞추기」를 눌러야 크기를 바꾼다.
- `resume` 은 세션 ID·모드·모델·effort·시작 인자가 바뀔 때마다 고치고, 사용자가 끝낸 세션은 비운다.
- 모델·effort 는 상태줄 파일에서 읽는다(`session-model.ts`, 늦어도 5초). 싣지 않으면 Claude Code 가 마지막 답의 모델로 연다. `/model` 로 바꾸고 답이 없던 세션은 옛 모델로 돌아간다(2.1.358 실측). 그 프로세스가 뜨기 전에 쓴 상태줄은 보지 않고, 읽지 못하면 적어 둔 값을 남긴다. 세션 업데이트도 같은 값으로 연다.
- 모드는 hook 과 OTTO 의 모드 바꾸기로 알고, 터미널에서 Shift+Tab 으로 바꾼 것은 화면의 상태 줄로 안다(늦어도 5초). 좁아진 것은 바로 적는다. 넓어진 것은 3초 넘게 지나 다시 읽어도 같을 때만 적는다. 읽지 못하면 그대로 둔다. 화면은 글이 나온 칸만 읽는다.
- 계획 모드는 Shift+Tab 순환에 없을 수 있다(전체 화면이고 폭 110칸 이상으로 뜬 세션, 2.1.358 실측). 그때 OTTO 는 처음 모드로 되돌리고, 사용자가 고르면 `--permission-mode plan` 으로 다시 연다.
- 계획 모드에서는 모델을 고쳐 적지 않는다. 그때 상태줄은 답하는 모델을 보인다. 계획 모드에서 바꾼 모델은 나온 뒤에 적힌다.
- 터미널 내용은 core 를 지나기만 한다: 저장·감사·로그·OTTO 도구·MCP·자동화 어디에도 닿지 않는다.
- git worktree 만들기·치우기는 relay 가 git 으로 한다. 워크스페이스 이름은 `meta.workspace` 로 이어 간다.
- OTTO 전용 셸(`shell.*`)은 없앴다. 터미널은 한 종류다. 옛 core 가 부르면 relay 는 끝났다고 답한다.
- 신호 없는 CLI 에는 「글 보내기」를 두지 않고 실제 터미널 입력만 둔다.

**기기**
- `-R 127.0.0.1:<포트>:127.0.0.1:8802`. 붙은 뒤 그 포트가 원격의 루프백에만 열렸는지 보고 아니면 막는다.
- ssh 는 OTTO 가 만든 전용 설정 파일(`-F`)만 읽는다: 대상·경유 모두 그 안에. `ForwardAgent no`·`ForwardX11 no`·`ControlPath none`·`PermitLocalCommand no`·`ExitOnForwardFailure yes`·`ServerAliveInterval 15`·`ServerAliveCountMax 3`. `kind: "config"` 만 사용자 설정을 읽는다.
- 경유 뒤 기기의 지문은 경유를 거쳐 읽는다.
- 설치 때 기기 id 를 만들어 hello 에 싣고, 다르면 거절한다. 원격 기기의 계정 사용량은 전체 값에 반영하지 않는다(기본). 
- hub 는 hello 전 프레임을 4KB 로 줄이고 틀린 토큰의 횟수를 제한한다.

**세션 옮기기**: 쉬는 중·카드 없음·서브 에이전트 없음·입력칸 빔·백그라운드 셸 없음일 때만. 옛 칸은 새 칸에서 같은 세션 ID·모드·모델·effort 를 확인한 뒤에 닫는다. 대장 세션은 맨 마지막.
옮기기 전에 지킴이 세션 안과 herdr 칸 안에서 문서 폴더·osascript·화면 캡처·Keychain·PATH·ssh-agent 가 같게 되는지 견준다.

**세션 옮기기 — 만든 모양** (`apps/relay/src/move-session.ts` · `move-jobs.ts` · `move-cli.ts` · `claude-args.ts` · `session-work.ts`)
- 지키는 것: 같은 대화를 두 프로세스가 함께 여는 순간이 없다. 여는 일 앞에는 늘 먼저 것이 끝났음을 pid 와 시작 시각으로 본다. 확인하지 못하면 열지 않고 이어 열 명령을 남긴다.
- 걸음: `ready → exiting → gone → opening → opened → checked`(실패면 `undo`). 걸음마다 `<relay 상태 폴더>/move/current.json`(0600)에 적고, relay 가 죽었다 켜지면 그 걸음부터 잇는다.
- 시작 인자는 커널의 argv 로 읽는다(`ps` 는 인자 사이를 빈칸으로 이어 값 속 띄어쓰기와 구별되지 않는다). 대화 고르기·첫 요청은 버리고, 모드·모델·effort 는 지금 값으로 준다. 모르는 인자가 있으면 옮기지 않는다. 옮긴 뒤 지킴이의 `resume` 에도 붙는다(`meta.args`).
- `/exit` 는 글자만 먼저 넣고, 입력칸이 정확히 `/exit` 일 때만 Enter 를 누른다. 끝낼 때 창이 뜨면 Esc 로 취소하고 물러난다.
- 옮기는 동안 core 에는 그 세션을 옛 칸에서 쉬는 모습으로 보낸다. 그 세션의 SessionEnd·SessionStart 는 보내지 않는다. OTTO 의 다른 조작도 그 칸에 치지 못한다(`PaneGate.block`).
- 옛 칸: 그 탭에 칸이 하나뿐이면 탭을, 아니면 그 칸만 닫는다. 작업공간의 마지막 탭이면 작업공간도 닫힌다. `.momo-worktrees` 안의 세션은 그때 셸을 남긴다(작업 폴더를 치우는 일이 herdr 작업공간과 묶여 있다).
- 결과: `moved` 옮김 · `kept` 옛 칸에서 그대로 · `back` 되돌림(옛 칸에서 다시 엶) · `stuck` 닫힌 채로 남음(명령을 남긴다).
- 시키는 법: `node apps/relay/src/move-cli.ts check|move|status [세션…|--all]`. 자기 자신은 `move <세션> --when-idle --then "<글>" [--within <분>]` 로 맡기고 답을 끝낸다. 기한(기본 60분)이 지나면 하지 않고 글도 보내지 않는다. 옮기지 못하고 옛 칸에 남았으면 그 글 대신 까닭을 보낸다. 기다리는 것을 그만두려면 `move/jobs/<할 일 ID>.json` 을 지운다.
- 환경 견줌: `node apps/relay/src/env-check.ts` 를 두 칸에서 돌려 줄을 맞대 본다.
- 전역 설치가 claude 판을 바꾸는 몇 초 동안 `claude` 명령이 없어진다. 없으면 옛 세션을 끝내지 않는다. 끝낸 뒤에 없어지면 최대 1분 기다렸다 연다.
- 예약된 일(CronCreate)과 백그라운드 셸은 이어 열어도 돌아오지 않는다. 그래서 하나라도 있으면 옮기지 않는다. 앞 프로세스에서 만든 것은 이미 없으므로 세지 않는다.
- 그 밖에 뒤에 남은 일은 마지막 Stop hook 의 `background_tasks` 로 본다(`left-tasks.ts`). 도는 것과 모르는 종류는 막고, 까닭에 종류를 적는다. Stop 뒤에 끝난 것은 기록의 끝남 알림으로 뺀다.
- 페이지(artifact) 댓글 지켜보기는 막지 않고 `check` 결과에 알린다. 페이지를 올리면 Claude Code 가 스스로 켜는 일이고 `monitor` 로 실린다. 기록의 `artifact-autoreact-ledger` 줄에 적혀 이어 열면 대개 다시 켜진다(끊긴 뒤 켜지지 않은 세션도 하나 있었다). 옮기는 몇 초 동안 온 댓글이 뒤늦게 전해지는지는 확인하지 못했다.
- 마지막 Stop 은 `<relay 상태 폴더>/last-stops.json`(0600)에 남긴다. 기록에 적힌 차례 끝이 그보다 10초 넘게 늦으면 relay 가 Stop 을 놓친 것이다. 그때는 다음 차례가 끝날 때까지 막는다.
- 계획 모드인 세션은 옮기지 않는다. 그때 상태 줄에는 정한 모델이 아니라 답하는 모델이 나온다(haiku → sonnet, opusplan → opus). 시작 인자 없이 `/model opusplan` 으로 고른 세션은 계획 모드가 아니어도 sonnet 으로 보여 구별하지 못한다.

## 8. relay 를 다시 켤 때 남는 것

**Claude 의 승인·질문** (`apps/relay/src/hooks.ts` · `claude-dialog.ts`)
- hook 연결은 relay 와 함께 끊긴다. Claude 는 그때 제 창으로 물러나 계속 기다린다(2.1.358 실측: kill -9 와 SIGTERM 둘 다).
- 붙잡은 요청은 `<relay 폴더>/held.json`(0600)에 적어 둔다. 새 relay 는 그 세션의 화면에 뜬 창이 그 물음인지 확인한 뒤에만 같은 reqId 로 카드를 보낸다. 답은 그 창에 키로 넣는다.
- 누르기 직전에 창을 다시 읽는다. 다른 물음이면 아무것도 누르지 않는다. 고를 줄에 커서가 선 것을 본 뒤에만 Enter 를 친다. 허락은 「Yes」(계획은 「Yes, manually approve edits」) 줄만 고른다. 「다시 묻지 않기」·「자동 모드」 줄은 고르지 않는다.
- 꺼진 동안 터미널에서 답했으면 카드는 뜨지 않는다. 창에 답하지 못했으면 카드는 실패로 닫히고, 창이 그대로면 새 카드가 뜬다.
- 달라지는 것: 이은 카드의 거절은 창의 「No」 라서 턴이 멈춘다. hook 으로 거절할 때처럼 까닭을 전하고 이어 가지 않는다. 질문의 거절은 Esc 다.
- 남지 않는 것: relay 가 꺼진 동안 새로 생긴 물음에는 카드가 없다(세션은 「답 기다림」으로 보이고 터미널에서 답한다). 창의 모양이 바뀐 새 판의 Claude Code 에서는 카드를 띄우지 않거나 답을 거절한다.

**안내 창** (`notice-dialog.ts`)
- Claude Code 가 저 스스로 띄운 고르기 창(「Autocompact now defaults to …」)은 hook 이 오지 않는다. 상태 파일이 `dialog open` 이고 화면 맨 아래가 아는 꼴이면 질문 카드(toolName `Dialog`)로 올린다. 저절로 고르지 않고, 「추천대로」도 두지 않는다.
- 고른 줄에 커서가 선 것을 본 뒤에만 Enter 를 친다. 「답하지 않기」는 Esc 다. 허락·질문·폴더 신뢰 창과 사용자가 연 명령 창(위 테두리 `▔`)은 올리지 않는다.
- 세션이 서기 전의 창(MCP 서버·API 키)은 상태 파일이 없어 카드가 없다. 터미널 화면에서 고른다.

**ACP 세션** (`acp-hold.ts` · `acp-link.ts` · `acp-host.ts`)
- 에이전트는 relay 의 자식이 아니라 떼어 띄운 `acp-hold` 가 쥔다. 세션마다 하나다. 오간 줄을 메모리에 적어 두고, 새 relay 가 붙으면 처음부터 흘려 준다(`<relay 폴더>/acp/<열쇠>.sock`, 0600).
- 도는 턴, 대화 칸, 기다리는 승인, 꺼진 동안 끝난 턴이 모두 이어진다. 승인의 reqId 가 같아 카드는 하나다.
- `session/load` 로만 잇지 않은 까닭: 도는 턴과 기다리는 승인은 에이전트 프로세스 안에만 있어 다시 불러도 돌아오지 않는다.
- 오간 것이 48MB 를 넘으면 앞을 버린다. 그때는 도는 턴이 끝난 뒤 에이전트를 다시 띄워 `session/load` 로 기록을 받는다.
- 끊기는 것: 기기가 재부팅되거나 `acp-hold` 가 죽으면 도는 턴과 승인은 없어진다. 다음 말에 `session/load` 로 잇는다. relay 가 48시간 붙지 않으면 에이전트를 끝낸다.
- relay 를 업데이트해도 `acp-hold` 와 에이전트는 옛 판 그대로다. 세션을 닫았다 열면 새 판이 된다. 소켓의 모양을 바꾸면 `HOLD_V` 를 올린다.
- systemd 의 relay 는 `KillMode=process` 여야 한다(아니면 함께 죽는다). launchd 는 떼어 띄운 것을 건드리지 않는다.

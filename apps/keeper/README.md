# 터미널 지킴이 (`@otto/keeper`)

터미널 세션(pty)을 붙들고 화면을 기억한다. relay·core 가 다시 켜져도 세션은 그대로 산다. 설계와 약속은 `docs/ref/own-terminal.md`, 타입은 `packages/shared/src/keeper.ts`.

```
node apps/keeper/src/main.ts ensure [--retry] [--take-over]   지금 판이 없으면 떼어 띄운다(함께 여러 번 불러도 하나)
node apps/keeper/src/main.ts status [--json]
node apps/keeper/src/main.ts shutdown [--force]   세션이 있으면 --force 없이는 거절
node apps/keeper/scripts/measure.ts [세션 수]     임시 폴더에서 메모리·CPU·되울림을 잰다
node apps/keeper/scripts/stress.ts                거친 시험 한 판(1분쯤, 임시 폴더)
otto attach [칸|이름] · otto term ls|new|kill      떼는 키는 Ctrl-\
```

## 급할 때

**상태 보기** — `node apps/keeper/src/main.ts status`. 세대마다 pid·세션이 나온다. 로그는 `~/.otto-keeper/keeper.log`.

**멈췄을 때**(`stopped after repeated crashes`) — 뜬 지 1분 안에 3번 잇달아 죽어 멈춘 것이다. 로그의 끝을 보고 `ensure --retry`. 그냥 두어도 10분 뒤에는 다시 떠 본다. 세션 기록은 남아 있어 뜨면 다시 열린다.

**세션이 안 보일 때**
1. `status` 에 지킴이가 없다 → `ensure`. 남은 세션을 네 개씩 다시 연다(서른이면 십몇 초).
2. `not answering` → 그 지킴이가 바쁘거나 막 죽었다. 몇 초 뒤 다시 본다.
3. `status` 에는 있는데 OTTO 에 없다 → 지킴이는 멀쩡하다. relay 쪽을 본다. 급하면 `otto attach`.
4. `used by another checkout` → 다른 체크아웃이 이 폴더를 쓴다. 이쪽이 맡아야 하면 `ensure --take-over`.
5. `keeper.log` 에 「읽지 못한 기록」 → `~/.otto-keeper/sessions/` 의 그 파일이 깨졌다. 지우지 않고 남겨 둔다.

**하지 말 것** — 지킴이를 `kill -9` 하면 안의 프로그램이 모두 끝난다(다시 뜨면 `resume` 만 친다). `shutdown --force` 는 세션을 모두 닫고 되살리지 않는다. 새 판은 `ensure` 만 하면 된다: 옛 세션은 옛 지킴이에 그대로 산다.

## 맥의 허락 — 「OTTO 터미널」 앱

맥은 문서·데스크탑 같은 허락을 프로그램이 아니라 **책임 프로세스**에 붙인다. node 가 책임이면 창에 「node」 로 뜨고 `brew upgrade node` 때 사라진다. 그래서 지킴이는 `~/Applications/OTTO 터미널.app`(`com.akadia.otto-terminal`) 안에서 돈다.

```
scripts/otto-terminal-app.sh install     만들어 깐다. 바뀐 것이 없으면 그대로 둔다
```

서명 신분은 `OTTO_SIGN_IDENTITY` 나 `~/.config/otto/sign-identity` 첫 줄에 적는다. 없으면 adhoc 이다. 상태는 `keeper status` 의 `permissions of` 줄이다(창이 뜨지 않는다).

**맥이 책임을 정하는 법**(macOS 27.3 실측)
- 띄운 쪽의 책임을 물려받는다. setsid 해도, 바로 위 부모가 끝나도 그대로다.
- 책임 프로세스가 끝나면 남은 자손은 저마다 스스로 책임이 된다. 되돌릴 수 없다. → 앱이 지킴이보다 먼저 끝나면 안 된다.
- exec 하면 책임 번호는 같지만 신분은 새 파일의 것이다. → 앱이 node 를 exec 하면 안 된다.
- posix_spawn 의 disclaim 은 띄운 쪽의 책임을 끊는다. 앱은 제 번호 그대로 자신을 disclaim 으로 다시 실행한다. → launchd·`otto term new`·relay 가 띄워도 같다.

**그래서**: 앱이 `libnode` 를 불러 스스로 node 가 된다. 앱과 지킴이가 한 프로세스라 앱만 끝나는 일이 없다. 라이브러리가 없는 node(nodejs.org 판)는 앱이 부모로 남아 기다린다. 이때 앱만 `kill -9` 하면 세션은 살지만 허락은 잃는다.

**다시 허락해야 하는 때**: 서명 팀이 바뀜, 앱 이름표(`com.akadia.otto-terminal`)가 바뀜, adhoc 인데 `mac/` 이나 컴파일러가 바뀌어 다시 만듦, adhoc ↔ 서명으로 바꿈. 팀 서명이면 `mac/main.c` 를 고쳐도 다시 묻지 않게 서명 조건을 「이름표 + 팀」으로 적는다.

앱을 깔기 전에 뜬 지킴이는 세션이 하나도 없을 때 `ensure` 가 앱으로 다시 띄운다. 앱이 상해 못 쓰면 node 로 바로 띄운다(허락 없이라도 세션은 열린다).

이 앱으로는 아무 프로그램이나 띄울 수 있다. 다른 터미널 앱처럼, 허락하면 이 계정에서 도는 프로그램이 그 허락을 빌려 쓸 수 있다.

## 파일

| 파일 | 맡은 것 |
|---|---|
| `keeper.ts` | 소켓·연결·세대·되살리기 |
| `session.ts` | 세션 하나: 출력 모으기, 스냅숏과 seq, 크기, 글·키 |
| `screen.ts` | 화면 기억과 스냅숏(ANSI) 만들기 |
| `stream-filter.ts` | 온전한 제어 문자열만 내보내고, 되묻는 말을 뺀다 |
| `conn.ts` | 연결 하나: 밀림, 읽지 않는 연결 끊기 |
| `client.ts` | 다른 앱이 쓰는 클라이언트: 모든 세대를 합치고, 끊기면 다시 붙는다 |
| `app.ts`·`mac/` | 맥의 허락이 붙는 앱: 그것으로 띄우기, 상태 읽기. C 하나와 이름표·까닭 글 |
| `ensure.ts`·`version.ts`·`lock.ts`·`starts.ts`·`source.ts` | 하나만 띄우기, 세대 이름, 잠금, 잇달아 죽음 세기, 어느 체크아웃의 것인가 |

- 세대 이름은 지킴이가 돌리는 파일의 내용에서 나온다. **주석만 고쳐도 새 세대가 된다**(옛 세대는 맡은 세션이 끝날 때까지 돈다). 할 수 있는 일이 늘면 `KEEPER_VERSION` 을 올린다.
- 세션 기록과 `KeeperSession` 에 칸을 더할 때는 반드시 optional 로. 아니면 판이 다른 지킴이가 서로의 기록을 못 읽는다.
- `@xterm/headless` 의 안쪽을 읽는다. 판을 올리면 `screen.test.ts` 를 돌린다.
- 감독 템플릿: `scripts/launchd/com.akadia.otto-keeper.plist.template`, `scripts/systemd/otto-keeper.*.template`. 등록은 설치기가 한다.
- 리눅스는 node-pty 미리 빌드가 없어 설치할 때 빌드해야 한다(아직 돌려 보지 않았다).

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

## 파일

| 파일 | 맡은 것 |
|---|---|
| `keeper.ts` | 소켓·연결·세대·되살리기 |
| `session.ts` | 세션 하나: 출력 모으기, 스냅숏과 seq, 크기, 글·키 |
| `screen.ts` | 화면 기억과 스냅숏(ANSI) 만들기 |
| `stream-filter.ts` | 온전한 제어 문자열만 내보내고, 되묻는 말을 뺀다 |
| `conn.ts` | 연결 하나: 밀림, 읽지 않는 연결 끊기 |
| `client.ts` | 다른 앱이 쓰는 클라이언트: 모든 세대를 합치고, 끊기면 다시 붙는다 |
| `ensure.ts`·`version.ts`·`lock.ts`·`starts.ts`·`source.ts` | 하나만 띄우기, 세대 이름, 잠금, 잇달아 죽음 세기, 어느 체크아웃의 것인가 |

- 세대 이름은 지킴이가 돌리는 파일의 내용에서 나온다. **주석만 고쳐도 새 세대가 된다**(옛 세대는 맡은 세션이 끝날 때까지 돈다). 할 수 있는 일이 늘면 `KEEPER_VERSION` 을 올린다.
- 세션 기록과 `KeeperSession` 에 칸을 더할 때는 반드시 optional 로. 아니면 판이 다른 지킴이가 서로의 기록을 못 읽는다.
- `@xterm/headless` 의 안쪽을 읽는다. 판을 올리면 `screen.test.ts` 를 돌린다.
- 감독 템플릿: `scripts/launchd/com.akadia.otto-keeper.plist.template`, `scripts/systemd/otto-keeper.*.template`. 등록은 설치기가 한다.
- 리눅스는 node-pty 미리 빌드가 없어 설치할 때 빌드해야 한다(아직 돌려 보지 않았다).

# 터미널 지킴이 (`@otto/keeper`)

터미널 세션(pty)을 붙들고 화면을 기억한다. relay·core 가 다시 켜져도 세션은 그대로 산다. 설계와 약속은 `docs/ref/own-terminal.md`, 타입은 `packages/shared/src/keeper.ts`.

```
node apps/keeper/src/main.ts ensure [--retry]     지금 판이 없으면 떼어 띄운다(함께 여러 번 불러도 하나)
node apps/keeper/src/main.ts status [--json]
node apps/keeper/src/main.ts shutdown [--force]   세션이 있으면 --force 없이는 거절
node apps/keeper/src/measure.ts [세션 수]         임시 폴더에서 메모리·CPU·되울림을 잰다
otto attach [칸|이름] · otto term ls|new|kill      떼는 키는 Ctrl-\
```

| 파일 | 맡은 것 |
|---|---|
| `keeper.ts` | 소켓·연결·세대·되살리기 |
| `session.ts` | 세션 하나: 출력 모으기, 스냅숏과 seq, 크기, 글·키 |
| `screen.ts` | 화면 기억과 스냅숏(ANSI) 만들기 |
| `stream-filter.ts` | 온전한 제어 문자열만 내보내고, 되묻는 말을 뺀다 |
| `client.ts` | 다른 앱이 쓰는 클라이언트: 모든 세대를 합치고, 끊기면 다시 붙는다 |
| `ensure.ts`·`version.ts`·`lock.ts`·`starts.ts` | 하나만 띄우기, 세대 이름, 잠금, 잇달아 죽음 세기 |

- 세대 이름은 지킴이가 돌리는 파일의 내용에서 나온다. **주석만 고쳐도 새 세대가 된다**(옛 세대는 맡은 세션이 끝날 때까지 돈다). 할 수 있는 일이 늘면 `KEEPER_VERSION` 을 올린다.
- `@xterm/headless` 의 안쪽을 읽는다. 판을 올리면 `screen.test.ts` 를 돌린다.
- 감독 템플릿: `scripts/launchd/com.akadia.otto-keeper.plist.template`, `scripts/systemd/otto-keeper.*.template`. 등록은 설치기가 한다.
- 리눅스는 node-pty 미리 빌드가 없어 설치할 때 빌드해야 한다(아직 돌려 보지 않았다).

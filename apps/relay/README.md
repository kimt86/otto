# apps/relay — otto-relay

Claude Code 세션이 도는 호스트(맥)에 하나씩 두는 데몬. 모모 apps/relay 를 옮겨 왔다(U07, docs/migration.md §7).

- Claude Code hook 을 **127.0.0.1:8810 에서만** 받는다(모모 8790 과 안 겹침). `Origin` 헤더가 있거나 JSON 이 아닌 요청은 거부.
- herdr 소켓을 구독해 세션 상태를 본다. core 로는 relay 쪽에서 여는 WebSocket 하나(`ws://127.0.0.1:8802/relay`, core relay 리스너).
- hook 이벤트는 `~/.otto-relay/events.jsonl` 에 쌓았다가 core 가 받았다고(ack) 한 것만 지운다. 다시 붙으면 core 의 lastSeq 다음부터 다시 보낸다.
- 세션 닫기는 `/exit` 를 보낸다(herdr pane.close·tab.close 는 프로세스를 바로 끝냄 — 모모 NOTES 41행).
- 폴더는 `OTTO_RELAY_DIR` 로 바꿀 수 있다. 토큰은 환경 변수 `OTTO_RELAY_TOKEN`(scripts/run-relay.sh 가 Keychain `otto-relay-token` 에서 읽음).

## 설치·해제 (맥)

```
pnpm relay:install <호스트 이름> [--home DIR] [--load]
pnpm relay:hooks [--home DIR]
pnpm relay:uninstall [--home DIR] [--load]
```

- 기본은 **파일만** 쓴다: `<HOME>/.otto-relay/config.json`, `<HOME>/.claude/settings.json`(relay hook·상태줄 중계, 백업 남김),
  `<HOME>/Library/LaunchAgents/com.akadia.otto-relay.plist`, Keychain `otto-relay-token`.
- launchd 에 올리기·내리기는 `--load` 를 줄 때만(저장소에서 launchd 를 부르는 곳은 install.ts 의 허용 구간 하나 — apps/core/src/repo-rules.test.ts).
- 대상 HOME: `--home` > `OTTO_INSTALL_HOME` > 실제 HOME. 에이전트는 실제 HOME 에서 실행하지 않는다 — 시험은 임시 HOME 과 가짜 실행기(install.test.ts).
- 바꿔치기 날 순서(모모 relay 해제 → OTTO install --load)는 docs/cutover.md(U49 몫)에 적는다. docs/open-items.md U07 칸 참고.

## 사용자 저장소 안 이름

`.momo/memos`(세션 메모)·`.momo-worktrees`(작업 폴더)는 이어받기 위해 그대로 쓴다(docs/open-items.md U06·U07).

// relay 설정: ~/.otto-relay/config.json (비밀값 없음). 토큰은 환경 변수 OTTO_RELAY_TOKEN(맥에서는 Keychain otto-relay-token 에서 읽어 넣음 — scripts/run-relay.sh).
// 폴더는 OTTO_RELAY_DIR 로 바꿀 수 있다(시험은 임시 폴더). 모모 relay(~/.momo-relay·8782·8790)와 겹치지 않는다.
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { HostName } from "@otto/shared";
import { z } from "zod";

/** relay 폴더: OTTO_RELAY_DIR 이 있으면 그것, 없으면 <HOME>/.otto-relay */
export function relayDirFor(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  return env.OTTO_RELAY_DIR || path.join(home, ".otto-relay");
}

export const RELAY_DIR = relayDirFor();

export const RelayConfig = z.object({
  host: HostName,
  coreUrl: z.string().regex(/^wss?:\/\//),
  hookPort: z.number().int().min(1024).max(65535),
  /** 권한 요청을 붙잡아 두는 시간(초). PermissionRequest hook timeout 보다 짧아야 한다. */
  holdSeconds: z.number().int().min(10).max(7 * 24 * 3600),
  /** Remote Control 을 늘 켜 둘 ~/Projects 폴더 이름(O-54, remote-control.ts). 없으면 아무것도 안 한다 */
  remoteControlProjects: z.array(z.string().min(1).max(100)).max(50).optional(),
  /** 다른 기기에 설치한 relay 의 기기 id(O-120). core 가 적어 둔 것과 다르면 붙지 못한다 */
  machineId: z.string().min(16).max(64).optional(),
});
export type RelayConfig = z.infer<typeof RelayConfig>;

/**
 * PermissionRequest hook 에 넣는 timeout(초). relay 는 이보다 30초 먼저 "결정 없음"으로 돌려준다.
 * 7일(2026-10-28, 사용자 「사실상 없앤다」 — 카드가 2시간 뒤 만료돼 자고 일어나면 터미널로만 답할 수 있었음).
 * 답 없이 남는 카드는 기한이 아니라 터미널 답·Stop/SessionEnd·세션 연결 끊김으로 거둔다(hooks.ts).
 * 예전: 30분 → 2시간(모모 10-24). Claude Code(2.1.310) 쪽 hook timeout 상한은
 * min(timeout×1000, 2147483647ms) ≈ 24.8일로 보여(가설 — 모모 research/2026-10-24-대화기록/J3-메모.md) 그 안쪽으로 잡았다.
 * 바꾸면 운영 ~/.otto-relay/config.json 의 holdSeconds 는 저절로 안 바뀐다(install 때만 씀).
 */
export const PERMISSION_HOOK_TIMEOUT_S = 7 * 24 * 3600;

/** core relay 리스너는 8802(apps/core config relayPort), hook 은 8810 — 모모(8782·8790)와 같이 떠도 안 겹친다 */
export const DEFAULTS = {
  coreUrl: "ws://127.0.0.1:8802/relay",
  hookPort: 8810,
  holdSeconds: PERMISSION_HOOK_TIMEOUT_S - 30,
} as const;

export function loadRelayConfig(dir = RELAY_DIR): RelayConfig & { dir: string } {
  const raw = JSON.parse(readFileSync(path.join(dir, "config.json"), "utf8")) as unknown;
  return { ...RelayConfig.parse(raw), dir };
}

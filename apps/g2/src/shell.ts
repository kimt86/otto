// 플러그인 첫 진입(0.4.0~ 껍데기). SDK 브리지를 한 번만 띄우고, loader.ts 가 고른 판(서버 판·저장한 판·안에 든 판)을 돌린다.
// 서버 판(dist-remote/app.js)은 SDK 를 따로 넣지 않고 여기 것(globalThis.__momoSdk)을 쓴다(sdk-shim.ts) — SDK 를 바꾸려면 껍데기를 다시 설치.
// 앱(main.ts)은 globalThis.__momoShell 에서 브리지·껍데기 판·src 를 읽고, 화면을 만든 뒤 started() 를 부른다.
import * as sdk from "@evenrealities/even_hub_sdk";
import { fetchText, sha256 } from "./fetch-remote.ts";
import { ShellLoader } from "./loader.ts";

export interface ShellInfo {
  bridge: Awaited<ReturnType<typeof sdk.waitForEvenAppBridge>>;
  build: typeof __G2_BUILD__;
  loader: ShellLoader;
}

const BASE = import.meta.env.VITE_OTTO_G2_HTTP ?? import.meta.env.VITE_MOMO_G2_HTTP ?? "https://otto-api.akadia.app";
const g = globalThis as { __momoSdk?: typeof sdk; __momoShell?: ShellInfo };

async function runCode(code: string): Promise<void> {
  const u = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    await import(/* @vite-ignore */ u);
  } finally {
    URL.revokeObjectURL(u);
  }
}

if (import.meta.env.DEV) {
  // 개발 서버·시험: 껍데기 없이 앱 그대로
  await import("./main.ts");
} else {
  const bridge = await sdk.waitForEvenAppBridge();
  const loader = new ShellLoader(BASE, __G2_BUILD__, {
    get: async (k) => (await bridge.getLocalStorage(k)) ?? "",
    set: (k, v) => bridge.setLocalStorage(k, v),
    fetchText,
    sha256,
    runCode,
    runBundled: async () => {
      await import("./main.ts");
    },
    setTimer: (fn, ms) => void setTimeout(fn, ms),
    now: () => Date.now(),
  });
  g.__momoSdk = sdk;
  g.__momoShell = { bridge, build: __G2_BUILD__, loader };
  await loader.run();
}

#!/usr/bin/env node
// otto CLI 입구(O-75) — 실제 fetch·Keychain·설정 파일로 cli.ts 의 run 을 돌린다. 쓰는 법은 README 「바깥 에이전트에서 OTTO 다루기」.
import { fileConfig, macKeychain, run } from "./cli.ts";

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) process.stderr.write("Paste the OTTO MCP token, then press Enter (input is hidden): ");
  const chunks: Buffer[] = [];
  if (process.stdin.isTTY) {
    // 한 줄만(화면에 찍히지 않게 — 터미널 되울림을 끄고 받는다)
    const { createInterface } = await import("node:readline");
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => {};
    const line = await new Promise<string>((resolve) => rl.once("line", resolve));
    rl.close();
    process.stderr.write("\n");
    return line;
  }
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const argv = process.argv.slice(2);
// 터미널 세션은 OTTO 를 거치지 않고 이 컴퓨터의 지킴이에 바로 붙는다(OTTO 가 꺼져 있어도 된다)
if (argv[0] === "attach" || argv[0] === "term") {
  const { runTerm } = await import("./term.ts");
  process.exitCode = await runTerm(argv);
} else {
  process.exitCode = await run(argv, {
    fetch,
    keychain: macKeychain,
    env: process.env,
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
    readStdin,
    config: fileConfig,
  });
}

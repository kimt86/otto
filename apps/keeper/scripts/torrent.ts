// 시험·측정용: 여러 CLI 처럼 쏟아 낸다. 글자·제어 문자열 가운데서 잘라 쓴다. 끝나면 제목에 「끝」을 적고 기다린다.
import { cut, noise, rng } from "../src/test-util.ts";

const ms = Number(process.argv[2] ?? 2000);
const r = rng(Number(process.argv[3] ?? 7));
const { columns: cols = 100, rows = 30 } = process.stdout;
const until = Date.now() + ms;
const write = (b: Buffer | string) => new Promise<void>((ok) => void process.stdout.write(b, () => ok()));
while (Date.now() < until) {
  for (const c of cut(r, Buffer.from(noise(r, 60, cols, rows, false)), 97)) await write(c);
  if (r() < 0.2) await new Promise((ok) => setTimeout(ok, r() * 5));
}
await write("\x1b[?1049l\x1b[r\x1b[0m\r\n마지막 줄 🙂\r\n\x1b]0;끝\x07");
setInterval(() => {}, 1000);

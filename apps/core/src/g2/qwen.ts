// Qwen3-ASR 서버(apps/asr/qwen_server.py)를 자식 프로세스로 띄우고 받아쓰기를 맡긴다. 127.0.0.1 에서만.
// 문장이 끝난 뒤 20~30초 단락을 다시 받아써 자막을 다듬는 데 쓴다(rolling.ts RollingLine — captions.ts Engines.rolling, 모모 D-14).
// 꺼지면 5초 뒤 다시 띄운다. 파이썬 환경은 apps/asr/.venv(requirements.txt 버전 고정).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import type { Heard } from "./captions.ts";
import { wav } from "./segmenter.ts";

export interface QwenAsrOptions {
  python: string;
  script: string;
  model: string;
  port: number;
  log?: (m: string) => void;
  /** 자식 프로세스 띄우기(시험 주입용). 기본 node:child_process spawn */
  spawn?: typeof spawn;
}

export class QwenAsr {
  private proc: ChildProcess | null = null;
  private stopped = false;
  private readonly o: QwenAsrOptions;

  constructor(o: QwenAsrOptions) {
    this.o = o;
  }

  static available(python: string, script: string, model: string): boolean {
    return existsSync(python) && existsSync(script) && existsSync(model);
  }

  start(): void {
    this.stopped = false;
    const p = (this.o.spawn ?? spawn)(this.o.python, [this.o.script, "--model", this.o.model, "--port", String(this.o.port)], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", PYTHONUNBUFFERED: "1" },
    });
    this.proc = p;
    let tail = "";
    const keep = (d: Buffer) => (tail = (tail + d.toString()).slice(-2000));
    p.stdout?.on("data", (d: Buffer) => {
      keep(d);
      const line = d.toString().trim();
      if (line.startsWith("[qwen-asr]")) this.o.log?.(line);
    });
    p.stderr?.on("data", keep);
    p.on("exit", (code) => {
      if (this.proc === p) this.proc = null;
      if (this.stopped) return;
      this.o.log?.(`qwen-asr(${this.o.port}) 끝남(${code}) — 5초 뒤 다시: ${tail.split("\n").slice(-3).join(" ")}`);
      setTimeout(() => !this.stopped && this.start(), 5000).unref();
    });
  }

  stop(): void {
    this.stopped = true;
    this.proc?.kill();
  }

  /** 한 덩어리 받아쓰기. language 는 힌트(기본 Korean — 영어 말은 그래도 영어로 쓴다). 결과의 language 는 힌트 그대로라 영어 판단엔 쓰지 않는다. */
  async transcribe(pcm: Int16Array, language: "Korean" | "English" = "Korean"): Promise<Heard> {
    const r = await fetch(`http://127.0.0.1:${this.o.port}/transcribe?language=${language}`, {
      method: "POST",
      headers: { "content-type": "audio/wav" },
      body: new Uint8Array(wav(pcm)),
      // 30초 단락이 5~7초, 가끔 헤매면 더 — 넉넉히
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`qwen-asr ${r.status}`);
    const j = (await r.json()) as { text?: string };
    return { text: j.text ?? "" };
  }
}

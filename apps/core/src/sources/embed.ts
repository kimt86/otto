// 글 → 벡터(O-71). 로컬 임베딩 서버(apps/embed/embed_server.py — Python, sentence-transformers, Apple GPU)를 자식 프로세스로 띄워 쓴다.
// i18n-ignore-file — 로그·개발자 오류만
//   - 필요할 때만 띄우고(첫 임베딩·찾기), IDLE_MS 동안 안 쓰면 내린다(모델이 메모리 1~2GB 를 잡으므로).
//   - 서버가 없거나(파이썬 환경·모델 없음) 실패하면 null — 찾기는 낱말 찾기만으로 돈다.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export interface Embedder {
  /** 벡터 표(chunk_vecs.model)에 적는 모델 이름 */
  readonly model: string;
  /** kind query = 질문(Qwen3 는 지시 한 줄을 붙임), doc = 자료 조각. 실패하면 던진다 */
  embed(texts: string[], kind: "query" | "doc"): Promise<Float32Array[]>;
}

/** 이미 떠 있는 서버(주소)에 묻는다 */
export class HttpEmbedder implements Embedder {
  readonly model: string;
  private readonly url: string;
  private readonly timeoutMs: number;
  constructor(url: string, model: string, timeoutMs = 120_000) {
    this.url = url.replace(/\/$/, "");
    this.model = model;
    this.timeoutMs = timeoutMs;
  }

  async embed(texts: string[], kind: "query" | "doc"): Promise<Float32Array[]> {
    if (!texts.length) return [];
    const r = await fetch(`${this.url}/embed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texts, kind }), signal: AbortSignal.timeout(this.timeoutMs) });
    if (!r.ok) throw new Error(`임베딩 서버 ${r.status}`);
    const j = (await r.json()) as { dim: number; vectors: string };
    return splitVectors(Buffer.from(j.vectors, "base64"), j.dim, texts.length);
  }
}

/** base64 로 받은 float32 이어 붙임 → 벡터들 */
export function splitVectors(buf: Buffer, dim: number, n: number): Float32Array[] {
  if (buf.byteLength !== dim * n * 4) throw new Error(`임베딩 크기가 맞지 않음(${buf.byteLength} ≠ ${dim}×${n}×4)`);
  const all = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  return Array.from({ length: n }, (_, i) => all.slice(i * dim, (i + 1) * dim));
}

export interface SidecarOptions {
  python: string;
  script: string;
  /** 모델 폴더(data/models/<이름>) — 이름이 벡터 표의 model 이 된다 */
  modelDir: string;
  port: number;
  idleMs?: number;
  log?: (m: string) => void;
  spawn?: typeof spawn;
}

/** 임베딩 서버 자식 프로세스: 쓸 때 띄우고 한동안 안 쓰면 내린다 */
export class EmbedSidecar implements Embedder {
  readonly model: string;
  private readonly o: SidecarOptions;
  private proc: ChildProcess | null = null;
  private ready: Promise<void> | null = null;
  private idle: NodeJS.Timeout | null = null;
  private readonly http: HttpEmbedder;
  private failedAt = 0;

  constructor(o: SidecarOptions) {
    this.o = o;
    this.model = path.basename(path.resolve(o.modelDir));
    this.http = new HttpEmbedder(`http://127.0.0.1:${o.port}`, this.model);
  }

  static available(o: Pick<SidecarOptions, "python" | "script" | "modelDir">): boolean {
    return existsSync(o.python) && existsSync(o.script) && existsSync(o.modelDir);
  }

  async embed(texts: string[], kind: "query" | "doc"): Promise<Float32Array[]> {
    await this.start();
    this.touch();
    return this.http.embed(texts, kind);
  }

  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), this.o.idleMs ?? 30 * 60_000);
    this.idle.unref();
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    // 방금 실패했으면 1분 동안은 다시 띄우지 않는다(찾기마다 기다리지 않게)
    if (Date.now() - this.failedAt < 60_000) return Promise.reject(new Error("임베딩 서버를 방금 띄우지 못했다"));
    const log = this.o.log ?? (() => {});
    const p = (this.o.spawn ?? spawn)(this.o.python, [this.o.script, "--model", this.o.modelDir, "--port", String(this.o.port)], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", PYTHONUNBUFFERED: "1" },
    });
    this.proc = p;
    let tail = "";
    const keep = (d: Buffer) => (tail = (tail + d.toString()).slice(-2000));
    p.stdout?.on("data", (d: Buffer) => {
      keep(d);
      const line = d.toString().trim();
      if (line.startsWith("[embed]")) log(line);
    });
    p.stderr?.on("data", keep);
    p.on("exit", (code) => {
      if (this.proc === p) {
        this.proc = null;
        this.ready = null;
      }
      if (code) log(`임베딩 서버 끝남(${code}): ${tail.split("\n").slice(-3).join(" ")}`);
    });
    this.ready = (async () => {
      const until = Date.now() + 120_000;
      while (Date.now() < until) {
        if (!this.proc) break;
        try {
          const r = await fetch(`http://127.0.0.1:${this.o.port}/health`, { signal: AbortSignal.timeout(2000) });
          if (r.ok) return;
        } catch {
          /* 아직 */
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
      this.failedAt = Date.now();
      this.stop();
      throw new Error(`임베딩 서버가 뜨지 않음: ${tail.split("\n").slice(-3).join(" ")}`);
    })();
    return this.ready;
  }

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    this.ready = null;
    const p = this.proc;
    this.proc = null;
    p?.kill();
  }
}

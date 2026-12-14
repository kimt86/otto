// 장기 메모리: data/memory/<name>.md. 사람이 직접 열어 고칠 수 있는 평범한 마크다운 파일이다.
// 기억 기준은 docs/MEMORY.md.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

export class MemoryStore {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  /** 경로 탈출 방지: 이름은 소문자·숫자·하이픈만. */
  private file(name: string): string {
    if (!NAME_RE.test(name)) throw new Error(`메모리 이름 형식이 잘못됨: ${name} (소문자·숫자·하이픈)`); // i18n-ignore — 도구 오류(모델이 읽는 글)
    return path.join(this.dir, `${name}.md`);
  }

  list(): string[] {
    return readdirSync(this.dir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => f.slice(0, -3))
      .filter((n) => NAME_RE.test(n))
      .sort();
  }

  read(name: string): string | undefined {
    try {
      return readFileSync(this.file(name), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
  }

  /** 원자적 쓰기(임시 파일 → rename). 사람이 편집기로 연 파일이 반쯤 쓰인 상태로 보이지 않게. */
  write(name: string, content: string): void {
    const target = this.file(name);
    const tmp = `${target}.tmp-${process.pid}`;
    writeFileSync(tmp, content.endsWith("\n") ? content : `${content}\n`, "utf8");
    renameSync(tmp, target);
  }

  append(name: string, text: string): void {
    const prev = this.read(name) ?? `# ${name}\n`;
    this.write(name, `${prev.replace(/\n*$/, "\n")}${text.trim()}\n`);
  }

  delete(name: string): boolean {
    const f = this.file(name);
    try {
      rmSync(f);
      return true;
    } catch {
      return false;
    }
  }

  /** 시스템 프롬프트에 넣을 전체 메모리 묶음. */
  snapshot(): string {
    return this.list()
      .map((n) => `<memory name="${n}">\n${(this.read(n) ?? "").trim()}\n</memory>`)
      .join("\n\n");
  }
}

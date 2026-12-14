// 상태 문서 읽기(계약 4, 설계서의 HANDOFF 패널): 세션 폴더의 CURRENT.md, 없으면 HANDOFF.md 를 읽기 전용으로.
//  - 폴더 밖을 가리키는 파일(symlink 등)은 거절한다 — 진짜 경로(realpath)가 세션 폴더의 진짜 경로 안이어야 한다.
//  - 보통 파일만. 200KB 까지 읽고 넘으면 앞부분만(truncated). 글자 중간에서 자르지 않는다.
import { open, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { MAX_STATUS_DOC_BYTES, STATUS_DOC_NAMES, type StatusDoc } from "@otto/shared";
import { t as tr } from "./i18n.ts";

export type StatusDocResult = { ok: true; doc: StatusDoc } | { ok: false; notFound: true } | { ok: false; error: string };

const isMissing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT" || (e as NodeJS.ErrnoException)?.code === "ENOTDIR";

export async function readStatusDoc(cwd: string, max = MAX_STATUS_DOC_BYTES): Promise<StatusDocResult> {
  if (!path.isAbsolute(cwd)) return { ok: false, error: tr("relay.cwdNotAbsolute") };
  let root: string;
  try {
    root = await realpath(cwd);
    if (!(await stat(root)).isDirectory()) return { ok: false, error: tr("relay.cwdNotDir") };
  } catch {
    return { ok: false, error: tr("relay.cwdMissing") };
  }
  for (const name of STATUS_DOC_NAMES) {
    const p = path.join(cwd, name);
    let real: string;
    try {
      real = await realpath(p);
    } catch (e) {
      if (isMissing(e)) continue;
      return { ok: false, error: tr("relay.statusDocRead", { name }) };
    }
    if (!real.startsWith(root + path.sep)) return { ok: false, error: tr("relay.statusDocOutside", { name }) };
    const fh = await open(real, "r").catch(() => null);
    if (!fh) return { ok: false, error: tr("relay.statusDocOpen", { name }) };
    try {
      const st = await fh.stat();
      if (!st.isFile()) return { ok: false, error: tr("relay.statusDocNotFile", { name }) };
      const want = Math.min(st.size, max);
      const buf = Buffer.alloc(want);
      const { bytesRead } = await fh.read(buf, 0, want, 0);
      const truncated = st.size > max;
      let end = bytesRead;
      // 잘랐으면 끝의 갈린 UTF-8 글자를 뺀다(이어지는 바이트 10xxxxxx 와 그 시작 바이트)
      if (truncated) {
        let i = end - 1;
        while (i > 0 && (buf[i]! & 0xc0) === 0x80) i--;
        const lead = buf[i]!;
        const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
        if (end - i < need) end = i;
      }
      return {
        ok: true,
        doc: { path: p, text: buf.subarray(0, end).toString("utf8"), mtime: st.mtime.toISOString(), ...(truncated ? { truncated: true } : {}) },
      };
    } finally {
      await fh.close();
    }
  }
  return { ok: false, notFound: true };
}

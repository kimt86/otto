// video 모드: vendor/claude-video watch.py(로컬 엔진)로 영상을 받아 장면 프레임과 타임스탬프 자막을 뽑는다(아카디브 _analyze_video).
// 파이썬 표준 라이브러리만 쓰는 스크립트라 시스템 python3 -I -B 로 부른다(가상 환경 없음 — vendor/claude-video/README.md).
// -B: 운영 폴더에 __pycache__ 가 생기면 git 이 더러워져 웹 빌드가 dirty 로 찍힌다(NOTES 함정).
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { t as tr } from "../i18n.ts";

export const WATCH_PY = path.resolve(import.meta.dirname, "../../../../vendor/claude-video/scripts/watch.py");

export class VideoError extends Error {}

export interface WatchResult {
  /** [파일 이름, t] — 시각순 */
  frames: [string, string][];
  framesDir: string;
  transcript: string;
  /** 지울 작업 폴더(우리 작업 폴더 안일 때만) */
  workdir: string | null;
}

export interface WatchOptions {
  python?: string;
  detail?: "efficient" | "balanced" | "token-burner";
  resolution?: number;
  timeoutMs?: number;
}

/** watch.py 출력(마크다운 보고)을 읽는다 — 프레임 3장 미만이면 VideoError */
export function parseWatch(stdout: string, stderr: string, workRoot: string): WatchResult {
  const wm = /^_Work dir: `([^`]+)`/m.exec(stdout) ?? /\[watch\] working dir: (.+)$/m.exec(stderr);
  let workdir = wm ? path.resolve(wm[1]!.trim()) : null;
  const root = path.resolve(workRoot);
  if (workdir && !(workdir + path.sep).startsWith(root + path.sep)) workdir = null; // 우리 폴더 밖이면 지우지 않는다
  const frames = [...stdout.matchAll(/^- `([^`]+\.jpg)` \(t=([\d:]+)/gm)].map((m) => [m[1]!, m[2]!] as const);
  const tm = /^## Transcript\n[\s\S]*?^```\n([\s\S]*?)^```/m.exec(stdout);
  if (frames.length < 3) throw new VideoError(tr("coreWork.workVideoFewFrames", { count: frames.length }));
  return {
    frames: frames.map(([f, t]) => [path.basename(f), t]),
    framesDir: path.dirname(frames[0]![0]),
    transcript: tm ? tm[1]!.trim() : "",
    workdir,
  };
}

export function watchVideo(url: string, workRoot: string, o: WatchOptions = {}): Promise<WatchResult> {
  fs.mkdirSync(workRoot, { recursive: true });
  const args = ["-I", "-B", WATCH_PY, url, "--engine", "local", "--detail", o.detail ?? "balanced", "--resolution", String(o.resolution ?? 512), "--no-whisper", "--out-dir", workRoot];
  return new Promise((resolve, reject) => {
    execFile(o.python ?? "python3", args, { cwd: workRoot, timeout: o.timeoutMs ?? 30 * 60_000, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      let res: WatchResult | null = null;
      let why = "";
      try {
        res = parseWatch(stdout ?? "", stderr ?? "", workRoot);
      } catch (e) {
        why = e instanceof Error ? e.message : String(e);
      }
      if (err || !res) {
        if (res?.workdir) fs.rmSync(res.workdir, { recursive: true, force: true });
        else {
          const wm = /\[watch\] working dir: (.+)$/m.exec(stderr ?? "");
          const wd = wm ? path.resolve(wm[1]!.trim()) : null;
          if (wd && wd.startsWith(path.resolve(workRoot) + path.sep)) fs.rmSync(wd, { recursive: true, force: true });
        }
        const killed = err && (err as { killed?: boolean }).killed;
        reject(new VideoError(killed ? tr("coreWork.workVideoFramesTimeout") : ((stderr || stdout || "").trim().slice(-800) || why || String(err))));
        return;
      }
      // 원본 영상은 프레임만 뽑으면 필요 없다
      if (res.workdir) fs.rmSync(path.join(res.workdir, "download"), { recursive: true, force: true });
      resolve(res);
    });
  });
}

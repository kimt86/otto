// 이미 들은 문장에 목소리 붙이기(O-63, 한 번 쓰는 운영 도구): 보관 중인 소리(data/g2/<날짜>/*.pcm)와 log.jsonl 의 파일·끊김 기록으로 시각을 맞춘다.
// i18n-ignore-file — 운영 도구, 글은 CLI 출력뿐
// 쓰기: node --experimental-strip-types apps/core/src/g2/voice-backfill-cli.ts <자료 폴더> <기기 ID> <YYYY-MM-DD>
// core 는 목소리 장부를 기억해 두므로 이 도구를 돌린 뒤 core 를 다시 켠다. 이미 목소리가 붙은 문장은 건너뛴다.
import { zonedMs } from "@otto/shared/tz";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { RATE } from "./segmenter.ts";
import { seedBook, VoiceBook, VoiceTracker } from "./voice-id.ts";
import { VoiceModel } from "./voiceprint.ts";
import { VoiceSamples } from "./voices.ts";

const [dataDir, deviceId, date] = process.argv.slice(2);
if (!dataDir || !deviceId || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) throw new Error("쓰기: <자료 폴더> <기기 ID> <YYYY-MM-DD>");
const from = zonedMs(date!);
const to = from + 86_400_000;

// 파일마다 소리 조각의 시각: 시작 시각에서 이어지고, 끊긴 곳(gap)에서 건너뛴다
type Part = { at: number; end: number; file: string; offset: number };
const parts: Part[] = [];
type Open = Part & { size: number };
let cur = null as Open | null;
const closePart = (c: Open | null) => {
  if (!c) return;
  const left = (c.size - c.offset) / 2 / (RATE / 1000);
  if (left > 0) parts.push({ at: c.at, end: c.at + left, file: c.file, offset: c.offset });
};
for (const line of readFileSync(path.join(dataDir, "g2", "log.jsonl"), "utf8").split("\n")) {
  if (!line.includes(deviceId!) || !/"t":"(file|gap)"/.test(line)) continue;
  const e = JSON.parse(line) as { t: string; file?: string; capturedAt?: string; from?: string; to?: string };
  if (e.t === "file") {
    closePart(cur);
    cur = null;
    const file = path.join(dataDir, "g2", e.file!);
    if (e.file!.startsWith(date!) && existsSync(file)) cur = { at: Date.parse(e.capturedAt!), end: 0, file, offset: 0, size: readFileSync(file).length };
  } else if (cur) {
    const [a, b] = [Date.parse(e.from!), Date.parse(e.to!)];
    if (a < cur.at) continue; // 파일을 열기 전 끊김
    const n: number = Math.round((a - cur.at) * (RATE / 1000)) * 2;
    if (n > 0) parts.push({ at: cur.at, end: a, file: cur.file, offset: cur.offset });
    cur = { ...cur, at: b, offset: cur.offset + n };
  }
}
closePart(cur);

const cache = new Map<string, Buffer>();
const read = (a: number, b: number): Int16Array => {
  const out: number[] = [];
  for (const p of parts) {
    if (p.end <= a || p.at >= b) continue;
    let buf = cache.get(p.file);
    if (!buf) {
      cache.clear();
      cache.set(p.file, (buf = readFileSync(p.file)));
    }
    const s = p.offset + Math.round((Math.max(a, p.at) - p.at) * (RATE / 1000)) * 2;
    const e = Math.min(buf.length - 1, p.offset + Math.round((Math.min(b, p.end) - p.at) * (RATE / 1000)) * 2);
    for (let i = s; i + 1 < e; i += 2) out.push(buf.readInt16LE(i));
  }
  return Int16Array.from(out);
};

const model = await VoiceModel.load(path.join(dataDir, "models", "wespeaker_en_voxceleb_resnet34_LM.onnx"), console.log);
if (!model) throw new Error("목소리 모델이 없다");
const repo = new Repo(openDb(path.join(dataDir, "otto.db")));
const book = new VoiceBook(repo.db, dataDir);
console.log("이름표로 만든 사람", await seedBook(repo, new VoiceSamples(dataDir), book, model));
let now = from;
const tracker = new VoiceTracker(book, model, { now: () => now, log: console.warn });
const has = new Set((repo.db.prepare("SELECT segment_id FROM voice_segments").all() as { segment_id: number }[]).map((r) => r.segment_id));
let [all, lost] = [0, 0];
for (const s of repo.segmentsBetween(new Date(from).toISOString(), new Date(to).toISOString(), 100_000)) {
  if (has.has(s.id) || repo.getConversation(s.conversationId)?.deviceId !== deviceId) continue;
  const [a, b] = [Date.parse(s.startAt) - 100, Date.parse(s.endAt) + 100];
  now = Math.max(now, a);
  tracker.tick();
  const pcm = read(a, b);
  all++;
  if (pcm.length < ((b - a) * RATE) / 1000 / 2) lost++;
  now = Math.max(now, b);
  tracker.add(deviceId!, s, pcm);
  await tracker.idle();
}
tracker.tick(true);
await tracker.idle();
const n = (q: string) => (repo.db.prepare(q).get() as { n: number }).n;
console.log(`문장 ${all}(소리를 절반도 못 찾음 ${lost}) · 목소리 붙은 문장 ${n("SELECT COUNT(*) AS n FROM voice_segments")} · 그중 이름 ${n("SELECT COUNT(*) AS n FROM voice_segments x JOIN voices v ON v.id = x.voice_id WHERE v.name IS NOT NULL")} · 물을 목소리 ${book.unknown().length}`);

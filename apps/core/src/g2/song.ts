// 음악 찾기(소리 상황, 2026-10-29 사용자 「음악인 경우 음악이 뭔지 알아내는 것」 → 「1번 2번 둘 다」, research/2026-10-27-소리-상황/조사.md 추천 2):
// 소리 분류(g2/sound.ts)가 3초 창마다 「음악이 들렸나」를 알려 주면, 음악이 CLIP_MS(12초) 이어졌을 때 그 12초를 AudD 에 보낸다.
//   - 확정: AudD 표준 답엔 확신도가 없다 — 같은 곡이 두 번 연달아(CONFIRM_MS 뒤 다른 12초) 나와야 남기고 안경에 띄운다(onSong).
//   - 쉬기: 못 맞히면 MISS_MS 뒤 다시, MISS_MAX 번 연달아 못 맞히면 REST_MS 쉰다(가게 배경음악처럼 목록에 없는 곡에 횟수를 쓰지 않게).
//     확정한 뒤엔 RECHECK_MS 마다 곡이 바뀌었나 본다. 음악 아닌 창이 RUN_GAP_MS 이어지면 그 음악 토막은 끝(다음 음악은 처음부터).
//   - 상한: 하루(한국 날짜) 보내기 dailyMax 번(kv 에 세어 core 를 다시 켜도 이어짐). 넘으면 그날은 쉰다.
//   - 보내는 것은 그 12초 소리뿐. 받아 쓴 글은 안 보낸다.
import { localDay } from "@otto/shared/tz";
import type { ListenSong, Repo } from "../db/repo.ts";
import type { SongHit } from "./audd.ts";

export const CLIP_MS = 12_000;
/** 첫 맞힘 뒤 확인하러 다시 보낼 때까지 */
export const CONFIRM_MS = 20_000;
/** 확정 뒤 곡이 바뀌었나 다시 볼 때까지 */
export const RECHECK_MS = 180_000;
/** 못 맞힌 뒤 다시 보낼 때까지 */
export const MISS_MS = 45_000;
/** 연달아 못 맞히면 쉰다 */
export const MISS_MAX = 3;
export const REST_MS = 300_000;
/** 음악 아닌 창이 이만큼 이어지면 음악 토막 끝 */
export const RUN_GAP_MS = 30_000;
/** 하루 보내기 상한 기본(무료 300회·월 1,000회 요금제 안에서 — 메인 판단) */
export const DAILY_MAX = 40;
/** 마지막 음악 창 끝에서 이만큼 안이면 「지금 나오는 곡」 */
export const NOW_MS = 60_000;
/** 분류 창 길이(sound-classify.swift windowDuration) */
export const WINDOW_MS = 3_000;

const dayOf = (ms: number) => localDay(ms);
const countKey = (day: string) => `g2.song_tries.${day}`;
/** 같은 곡인가 — 띄어쓰기·문장부호·대소문자 무시 */
export const songKey = (h: Pick<SongHit, "artist" | "title">) => `${h.artist}\u0000${h.title}`.normalize("NFKC").replace(/[\s.,!?'"’·()[\]-]+/g, "").toLowerCase();

interface Run {
  /** 음악이 이어지기 시작한 창(녹음 시각) */
  start: number;
  lastMusic: number;
  /** 창 끝(녹음 시각)이 이때 이후면 보낸다 */
  nextAt: number;
  misses: number;
  /** 한 번 맞힌 곡(확인 전) */
  candidate: string | null;
  /** 확정한 곡 */
  confirmed: string | null;
  /** 확정한 곡 이름(지금 상황 줄 — nowPlaying) */
  confirmedHit: SongHit | null;
  busy: boolean;
}

export class SongFinder {
  private readonly repo: Repo;
  private readonly recognize: (pcm: Int16Array) => Promise<SongHit | null>;
  private readonly onSong: (s: ListenSong) => void;
  private readonly now: () => number;
  private readonly log: (m: string) => void;
  private readonly dailyMax: number;
  private readonly runs = new Map<string, Run>();

  constructor(deps: {
    repo: Repo;
    recognize: (pcm: Int16Array) => Promise<SongHit | null>;
    /** 확정해 기록한 곡(G2 화면 오른쪽 아래 「가수 - 제목」으로) */
    onSong?: (s: ListenSong) => void;
    now?: () => number;
    log?: (m: string) => void;
    dailyMax?: number;
  }) {
    this.repo = deps.repo;
    this.recognize = deps.recognize;
    this.onSong = deps.onSong ?? (() => {});
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => {});
    this.dailyMax = deps.dailyMax ?? DAILY_MAX;
  }

  /**
   * 지금 나오는 곡(2026-10-30 사용자 「무슨 음악인지 알면 가수-제목 이렇게 띄워줘」 — 안경 맨 아래 지금 상황 줄): 이 음악 토막에서 확정한 곡이고
   * 마지막 음악 창이 NOW_MS 안이며, 다른 곡이 한 번 맞아 확인 중이 아닐 때만. 아니면 null
   */
  nowPlaying(deviceId: string): SongHit | null {
    const run = this.runs.get(deviceId);
    if (!run?.confirmedHit || this.now() - (run.lastMusic + WINDOW_MS) > NOW_MS) return null;
    if (run.candidate && run.candidate !== run.confirmed) return null;
    return run.confirmedHit;
  }

  /** 오늘 보낸 수 */
  tries(day = dayOf(this.now())): number {
    return Number(this.repo.getKv(countKey(day)) ?? 0) || 0;
  }

  /**
   * 분류 창 하나(녹음 시각 at 에 시작한 3초). music: 그 창에 음악이 들렸나.
   * clip(ms): 이 창 끝까지의 마지막 ms 소리(모자라면 null). 보낼 때만 부른다. 끝난 뒤를 기다리는 약속(시험용)
   */
  window(deviceId: string, at: number, music: boolean, clip: (ms: number) => Int16Array | null): Promise<void> {
    let run = this.runs.get(deviceId);
    if (!music) {
      if (run && !run.busy && at - run.lastMusic > RUN_GAP_MS) this.runs.delete(deviceId);
      return Promise.resolve();
    }
    if (!run || at - run.lastMusic > RUN_GAP_MS) {
      run = { start: at, lastMusic: at, nextAt: at, misses: 0, candidate: null, confirmed: null, confirmedHit: null, busy: false };
      this.runs.set(deviceId, run);
    }
    run.lastMusic = at;
    const end = at + WINDOW_MS;
    if (run.busy || end - run.start < CLIP_MS || end < run.nextAt) return Promise.resolve();
    const day = dayOf(this.now());
    const n = this.tries(day);
    if (n >= this.dailyMax) return Promise.resolve();
    const pcm = clip(CLIP_MS);
    if (!pcm) return Promise.resolve();
    this.repo.setKv(countKey(day), String(n + 1));
    run.busy = true;
    return this.ask(deviceId, run, pcm, end).finally(() => {
      run.busy = false;
    });
  }

  private async ask(deviceId: string, run: Run, pcm: Int16Array, end: number): Promise<void> {
    let hit: SongHit | null;
    try {
      hit = await this.recognize(pcm);
    } catch (e) {
      this.log(`음악 찾기 실패: ${e instanceof Error ? e.message : String(e)}`);
      run.nextAt = end + MISS_MS;
      return;
    }
    if (!hit) {
      run.candidate = null;
      run.misses++;
      run.nextAt = end + (run.misses >= MISS_MAX ? REST_MS : MISS_MS);
      if (run.misses >= MISS_MAX) run.misses = 0;
      return;
    }
    run.misses = 0;
    const key = songKey(hit);
    if (key === run.confirmed) {
      run.nextAt = end + RECHECK_MS;
      return;
    }
    if (key !== run.candidate) {
      run.candidate = key;
      run.nextAt = end + CONFIRM_MS;
      return;
    }
    run.confirmed = key;
    run.confirmedHit = hit;
    run.candidate = null;
    run.nextAt = end + RECHECK_MS;
    const s = this.repo.addSong({ deviceId, at: new Date(end).toISOString(), artist: hit.artist, title: hit.title, album: hit.album, link: hit.link });
    this.log(`음악 찾음: 곡 ${s.id}`);
    this.onSong(s);
  }
}

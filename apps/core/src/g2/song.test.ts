import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type ListenSong } from "../db/repo.ts";
import type { SongHit } from "./audd.ts";
import { CONFIRM_MS, MISS_MAX, MISS_MS, NOW_MS, RECHECK_MS, REST_MS, SongFinder, songKey } from "./song.ts";

// 2026-10-29 14:00:00 KST
const T0 = Date.parse("2026-10-29T05:00:00.000Z");
const W = 3000;
const IU: SongHit = { artist: "아이유", title: "밤편지", album: "Palette", link: "https://lis.tn/x" };
const BTS: SongHit = { artist: "BTS", title: "Dynamite", album: null, link: null };

/** 가짜 AudD: 답을 차례로 낸다(다 쓰면 null). 보낸 소리 길이를 남긴다 */
function setup(answers: (SongHit | null | Error)[], o: { dailyMax?: number } = {}) {
  const repo = new Repo(openDb(":memory:"));
  const sent: number[] = [];
  const found: ListenSong[] = [];
  const clock = { t: T0 };
  const f = new SongFinder({
    repo,
    recognize: async (pcm) => {
      sent.push(pcm.length);
      const a = answers.shift() ?? null;
      if (a instanceof Error) throw a;
      return a;
    },
    onSong: (s) => found.push(s),
    now: () => clock.t,
    ...o,
  });
  const clip = (ms: number) => new Int16Array((ms / 1000) * 16_000);
  /** from~to(녹음 시각, T0 기준 ms) 3초 창을 차례로 — music 이 false 면 음악 아닌 창 */
  const play = async (from: number, to: number, music = true) => {
    for (let at = from; at < to; at += W) {
      clock.t = T0 + at + W;
      await f.window("g2-a", T0 + at, music, clip);
    }
  };
  return { repo, f, sent, found, play, clock };
}

describe("SongFinder — 음악이 이어지면 AudD, 두 번 연달아 같은 곡이면 확정", () => {
  it("12초 이어져야 처음 보낸다(12초 소리). 같은 곡 두 번 → 기록·알림 한 번, 그 뒤 3분마다만 다시 본다", async () => {
    const { repo, sent, found, play, f } = setup([IU, IU, IU]);
    await play(0, 9_000);
    expect(sent).toEqual([]);
    await play(9_000, 12_000); // 9~12초 창 끝 = 12초
    expect(sent).toEqual([12 * 16_000]);
    expect(found).toEqual([]);
    // 첫 맞힘 끝(12초) + 20초 뒤 다시
    await play(12_000, 12_000 + CONFIRM_MS - W);
    expect(sent).toHaveLength(1);
    await play(12_000 + CONFIRM_MS - W, 12_000 + CONFIRM_MS);
    expect(sent).toHaveLength(2);
    expect(found.map((s) => [s.artist, s.title, s.album, s.link, s.at])).toEqual([["아이유", "밤편지", "Palette", "https://lis.tn/x", new Date(T0 + 32_000).toISOString()]]);
    expect(repo.songs(new Date(T0).toISOString(), new Date(T0 + 86_400_000).toISOString())).toHaveLength(1);
    // 같은 곡이 이어지면 3분마다 한 번만, 기록은 더 안 늘어남
    await play(32_000, 32_000 + RECHECK_MS);
    expect(sent).toHaveLength(3);
    expect(found).toHaveLength(1);
    expect(f.tries()).toBe(3);
  });

  it("두 번 답이 다르면 확정하지 않고, 곡이 바뀌어 두 번 같으면 새 곡을 남긴다", async () => {
    const { sent, found, play } = setup([IU, BTS, BTS]);
    await play(0, 12_000 + 2 * CONFIRM_MS);
    expect(sent).toHaveLength(3);
    expect(found.map((s) => s.title)).toEqual(["Dynamite"]);
  });

  it("못 맞히면 45초 뒤 다시, 3번 연달아 못 맞히면 5분 쉰다. 오류도 45초 뒤 다시", async () => {
    const { sent, play } = setup([null, new Error("AudD HTTP 500"), null, null]);
    await play(0, 12_000);
    expect(sent).toHaveLength(1);
    await play(12_000, 12_000 + MISS_MS); // 오류
    expect(sent).toHaveLength(2);
    // 오류는 못 맞힘 수를 세지 않는다 → 여기 null 이 2번째
    await play(12_000 + MISS_MS, 12_000 + 2 * MISS_MS);
    expect(sent).toHaveLength(3);
    const third = 12_000 + 2 * MISS_MS;
    // 3번째 null → 그 뒤 5분 쉼
    await play(third, third + MISS_MS);
    expect(sent).toHaveLength(4);
    expect(MISS_MAX).toBe(3);
    const fourth = third + MISS_MS;
    await play(fourth, fourth + REST_MS - W);
    expect(sent).toHaveLength(4);
    await play(fourth + REST_MS - W, fourth + REST_MS);
    expect(sent).toHaveLength(5);
  });

  it("음악이 30초 넘게 끊기면 처음부터(다시 12초 이어져야). 짧은 끊김은 이어 본다", async () => {
    const { sent, play } = setup([null]);
    await play(0, 12_000);
    expect(sent).toHaveLength(1);
    await play(12_000, 18_000, false);
    await play(18_000, 12_000 + MISS_MS); // 6초 끊김은 같은 토막 — 45초 뒤 다시
    expect(sent).toHaveLength(2);
    const at = 12_000 + MISS_MS;
    await play(at, at + 33_000, false);
    await play(at + 33_000, at + 42_000);
    expect(sent).toHaveLength(2);
    await play(at + 42_000, at + 45_000);
    expect(sent).toHaveLength(3);
  });

  it("하루 상한을 넘으면 그날은 안 보낸다(kv 로 세어 다시 켜도 이어짐)", async () => {
    const { sent, play, repo } = setup([null, null], { dailyMax: 2 });
    await play(0, 12_000 + MISS_MS);
    expect(sent).toHaveLength(2);
    await play(12_000 + MISS_MS, 12_000 + 4 * MISS_MS);
    expect(sent).toHaveLength(2);
    expect(repo.getKv("g2.song_tries.2026-10-29")).toBe("2");
  });

  it("소리가 모자라면(clip null) 보내지도 세지도 않는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    let n = 0;
    const f = new SongFinder({ repo, recognize: async () => (n++, null), now: () => T0 });
    for (let at = 0; at < 15_000; at += W) await f.window("g2-a", T0 + at, true, () => null);
    expect(n).toBe(0);
    expect(f.tries()).toBe(0);
  });

  it("songKey: 띄어쓰기·대소문자·문장부호 무시", () => {
    expect(songKey({ artist: "IU", title: "Love wins all" })).toBe(songKey({ artist: "iu", title: "Love Wins All!" }));
    expect(songKey(IU)).not.toBe(songKey(BTS));
  });

  it("nowPlaying: 확정한 곡을 음악이 이어지는 동안(마지막 음악 창 끝 NOW_MS 안)만, 끊겼다 새로 나온 음악은 다시 확정 전까지 null", async () => {
    const { f, play, clock } = setup([IU, IU, BTS]);
    await play(0, 12_000);
    expect(f.nowPlaying("g2-a")).toBeNull(); // 한 번만 맞음
    await play(12_000, 12_000 + CONFIRM_MS);
    expect(f.nowPlaying("g2-a")).toEqual(IU);
    expect(f.nowPlaying("g2-b")).toBeNull();
    // 음악이 끊기면(창 없이 시간만) NOW_MS 뒤 null
    clock.t += NOW_MS + 1;
    expect(f.nowPlaying("g2-a")).toBeNull();
    // 30초 넘게 끊겼다 다시 나온 음악은 새 토막 — 다시 확정하기 전엔 null(여기선 BTS 가 한 번만 맞음)
    const at = 12_000 + CONFIRM_MS + NOW_MS + 1;
    await play(at, at + RECHECK_MS);
    expect(f.nowPlaying("g2-a")).toBeNull();
  });
});

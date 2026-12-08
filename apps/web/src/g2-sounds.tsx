// G2 화면 → 소리·장소 칸 #/heard/sounds(예전 설정 → G2 → 소리 흐름, 소리 상황 1단계, core g2/sound.ts): 글라스 소리를 1분마다 분류한 것을 날짜별로 이어진 토막으로 보인다.
// 잡음·조용함과 1분짜리 토막은 기본으로 숨긴다(「모두 보기」). 받아 쓴 글은 없고 소리 종류만.
import { useCallback, useEffect, useState } from "react";
import { api, AuthError, type G2PlaceDay, type G2SoundDay } from "./api.ts";
import { daySummary, runText, songText, stayText, visibleRuns } from "./sounds.ts";
import { Icon } from "./ui/icon.tsx";

const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function G2Sounds({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  const [day, setDay] = useState(today);
  const [data, setData] = useState<G2SoundDay | null>(null);
  const [places, setPlaces] = useState<G2PlaceDay | null>(null);
  const [all, setAll] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fail = useCallback((e: unknown) => (e instanceof AuthError ? onError(e) : setProblem(e instanceof Error ? e.message : String(e))), [onError]);

  useEffect(() => {
    let alive = true;
    api
      .g2Sounds(day)
      .then((r) => alive && (setData(r), setProblem(null)))
      .catch(fail);
    // 옛 core 엔 없다 — 없으면 머문 곳 칸만 안 그린다
    api
      .g2Places(day)
      .then((r) => alive && setPlaces(r))
      .catch((e: unknown) => (e instanceof AuthError ? onError(e) : alive && setPlaces(null)));
    return () => {
      alive = false;
    };
  }, [day, refreshKey, fail, onError]);

  const runs = data ? visibleRuns(data.runs, all ? { hideNoise: false, minMinutes: 1 } : { hideNoise: true, minMinutes: 2 }) : [];
  return (
    <div className="g2conv">
      <div className="g2conv__head">
        <h3>소리 흐름</h3>
        <div className="row row--tight">
          <button className="link g2conv__nav" onClick={() => setDay(shiftDay(day, -1))} aria-label="전날">
            <Icon name="chevronLeft" size={18} />
          </button>
          <span className="g2conv__day">{day === today() ? "오늘" : day}</span>
          <button className="link g2conv__nav" onClick={() => setDay(shiftDay(day, 1))} disabled={day >= today()} aria-label="다음 날">
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </div>
      {problem && <p className="hint">{problem}</p>}
      {data && !data.on && <p className="hint">소리 분류가 꺼져 있습니다(core 에 분류 도구가 없음).</p>}
      {data && data.runs.length > 0 && <p className="g2conv__when">{daySummary(data.runs) || "잡음·조용함뿐"}</p>}
      {data && data.runs.length === 0 && <p className="hint">이 날 분류한 소리가 없습니다.</p>}
      {runs.length > 0 && (
        <ul className="g2conv__list">
          {runs.map((r) => (
            <li key={r.from} className="g2snd">
              {runText(r)}
            </li>
          ))}
        </ul>
      )}
      {data?.songs && data.songs.length > 0 && (
        <>
          <h3 className="g2snd__h">들은 노래</h3>
          <ul className="g2conv__list">
            {data.songs.map((s) => (
              <li key={s.at} className="g2snd">
                {s.link ? (
                  <a href={s.link} target="_blank" rel="noopener noreferrer">
                    {songText(s)}
                  </a>
                ) : (
                  songText(s)
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {places && (
        <>
          <h3 className="g2snd__h">머문 곳</h3>
          {places.stays.length === 0 ? (
            <p className="hint">{places.points ? `위치 ${places.points}개 — 5분 넘게 머문 곳은 없음` : "이 날 받은 위치가 없습니다(플러그인 0.2.4~, 폰 위치 권한)."}</p>
          ) : (
            <ul className="g2conv__list">
              {places.stays.map((s) => (
                <li key={s.from} className="g2snd">
                  {stayText(s)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {data && data.runs.length > 0 && (
        <label className="check g2snd__all">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          잡음·짧은 토막도 보기
        </label>
      )}
    </div>
  );
}

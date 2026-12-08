// G2 화면 → 목소리 칸 #/heard/voices(2026-10-30 사용자 「목소리 학습 전용 페이지 — 구분되는 목소리 샘플들 보여 주면 거기에 내가 답 줄게」, core g2/voices.ts):
// 모델이 비슷하다고 묶은 목소리 무리마다 샘플 몇 개를 들려주고, 누구 목소리인지 이름을 붙인다(바로 저장). 무리 이름표로 무리 전체에 한 번에 붙일 수도 있다.
// 무리는 모델이 묶은 것이라 한 무리에 여러 사람이 섞일 수 있다 — 샘플마다 따로 고칠 수 있다.
import { useCallback, useEffect, useState } from "react";
import { api, AuthError, type G2VoiceSample, type G2Voices as Voices } from "./api.ts";

/** 늘 먼저 보이는 이름 — 본인 목소리는 「나」(core g2/voices.ts 는 이름을 정하지 않고 붙인 글을 그대로 둔다. talk-insights 의 안경 주인("나")과 같은 말). 실제 이름을 코드에 두지 않는다 */
export const BASE_NAMES = ["나", "모름"];
const when = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ");
export const groupLabel = (g: string, n: number) => (g === "check" ? "확인 — 다른 대화에서 고른 조각" : g === "etc" ? "작은 무리·안 묶인 것" : `무리 ${g.slice(1)}, 조각 ${n}개`);
/** 확인 칸(V6, 2026-11-05 research/2026-10-30-목소리-구별/기준.md): 모델 짐작을 숨기고 하나씩 고른다 — 「이 무리 모두」 없음 */
const CHECK = "check";

export function G2Voices({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  const [data, setData] = useState<Voices | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const fail = useCallback((e: unknown) => (e instanceof AuthError ? onError(e) : setProblem(e instanceof Error ? e.message : String(e))), [onError]);

  useEffect(() => {
    let alive = true;
    api
      .g2Voices()
      .then((r) => alive && (setData(r), setProblem(null)))
      .catch(fail);
    return () => {
      alive = false;
    };
  }, [refreshKey, fail]);

  const setName = useCallback(
    (ids: string[], name: string | null) => {
      setData((d) => (d ? { ...d, samples: d.samples.map((s) => (ids.includes(s.id) ? { ...s, name } : s)), names: name && !d.names.includes(name) ? [...d.names, name] : d.names } : d));
      Promise.all(ids.map((id) => api.g2VoiceName(id, name))).catch(fail);
    },
    [fail],
  );

  const groups: [string, G2VoiceSample[]][] = [];
  for (const s of data?.samples ?? []) {
    const g = groups.find(([k]) => k === s.group);
    if (g) g[1].push(s);
    else groups.push([s.group, [s]]);
  }
  const names = [...new Set([...BASE_NAMES, ...(data?.names ?? [])])];
  const done = data?.samples.filter((s) => s.name).length ?? 0;
  return (
    <div className="g2conv">
      <div className="g2conv__head">
        <h3>목소리</h3>
        {data && data.samples.length > 0 && (
          <span className="g2conv__when">
            {done}/{data.samples.length} 붙임
          </span>
        )}
      </div>
      <p className="hint">들어 보고 누구 목소리인지 골라 주세요. 같은 무리는 모델이 비슷하다고 본 소리라 여러 사람이 섞일 수 있어요. 고르면 바로 저장돼요.</p>
      {problem && <p className="hint">{problem}</p>}
      {data && data.samples.length === 0 && <p className="hint">아직 샘플이 없습니다.</p>}
      {groups.map(([g, ss]) => (
        <section key={g} className="voice">
          <div className="voice__head">
            <h4>{groupLabel(g, ss[0]!.groupSize)}</h4>
            {g !== CHECK && <NamePick names={names} value={null} label="이 무리 모두" onPick={(n) => setName(ss.map((s) => s.id), n)} />}
          </div>
          {g === CHECK && <p className="hint">모델이 짐작한 사람은 숨겼어요. 하나씩 듣고 누구인지 골라 주세요 — 모르면 「모름」.</p>}
          <ul className="g2conv__list">
            {ss.map((s) => (
              <li key={s.id} className="voice__item">
                <audio className="voice__audio" controls preload="none" src={`/api/g2/voices/${s.id}/audio`} />
                <div className="g2conv__when">
                  {when(s.at)}, {s.dur}초
                </div>
                {s.text && <div className="voice__text">「{s.text}…」</div>}
                <NamePick names={names} value={s.name} onPick={(n) => setName([s.id], n)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** 이름 고르기: 있는 이름 칩 + 새 이름 넣기. 고른 칩을 다시 누르면 지움 */
function NamePick({ names, value, label, onPick }: { names: string[]; value: string | null; label?: string; onPick: (n: string | null) => void }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const add = () => {
    const n = text.trim();
    if (n) onPick(n);
    setText("");
    setAdding(false);
  };
  return (
    <div className="chips voice__names" role="group" aria-label={label ?? "누구 목소리"}>
      {label && <span className="voice__label">{label}</span>}
      {names.map((n) => (
        <button key={n} className={`chip ${value === n ? "chip--on" : ""}`} aria-pressed={value === n} onClick={() => onPick(value === n ? null : n)}>
          {n}
        </button>
      ))}
      {adding ? (
        <input
          className="voice__new"
          autoFocus
          value={text}
          maxLength={20}
          placeholder="이름"
          aria-label="새 이름"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
            if (e.key === "Escape") setAdding(false);
          }}
          onBlur={add}
        />
      ) : (
        <button className="chip" onClick={() => setAdding(true)}>
          + 이름
        </button>
      )}
    </div>
  );
}

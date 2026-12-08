// G2 화면 → 힌트 칸 #/heard/hints(실시간 비서 2단계, core g2/suggestions.ts): 들은 약속·기한과 혼잣말 궁금증의 답을 안경에 바로 띄우고, 띄운 것·안 띄운 것을 모두 여기 남긴다.
// 힌트마다 바로 맞음/틀림을 고르지 않고, 나중에 여러 개를 골라 한꺼번에 잘했다/보통/못했다를 매긴다(안 매겨도 된다).
// 위: 지금 띄우기 방식(읽기만), 기간별 점수 수, 점수별 예시. 아래: 목록(장면·점수로 거르기, 고르기, 한 줄 점수 버튼).
// 띄우기 켬/끔·빈도·보이는 시간은 2026-10-28 부터 안경 플러그인 앱에서만 바꾼다(웹 스위치 없앰 — research/2026-10-28-g2-앱-다시/계획.md).
// 점수는 판단 기준을 바꾸지 않는다 — 조정은 docs/hint-tuning.md 대로 제안 → 사용자 승인 → 코드.
// 새 탭 구조(docs/ui-redesign.md)의 모모 홈 "들은 제안" 칸이 생기면 옮길 부품(U3 뒤).
import { useCallback, useEffect, useState } from "react";
import { api, AuthError, type HintRecord, type HintScene, type HintScore, type HintSettings, type HintStats } from "./api.ts";
import {
  daysLeft,
  dueText,
  kindText,
  modeText,
  periodText,
  SCENE_LABEL,
  SCENES,
  SCORE_LABEL,
  SCORES,
  SHOWN_LABEL,
  statRows,
  toggleAll,
} from "./hints.ts";

type Filter = "all" | "none" | HintScore;
const FILTERS: [Filter, string][] = [
  ["all", "전체"],
  ["none", "안 매김"],
  ["good", SCORE_LABEL.good],
  ["ok", SCORE_LABEL.ok],
  ["bad", SCORE_LABEL.bad],
];
const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}초`;

export function G2Hints({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [scene, setScene] = useState<HintScene | "all">("all");
  const [list, setList] = useState<HintRecord[] | null>(null);
  const [settings, setSettings] = useState<HintSettings | null>(null);
  const [keep, setKeep] = useState({ bare: 7, scored: 30 });
  const [by, setBy] = useState<HintStats["by"]>("week");
  const [stats, setStats] = useState<HintStats | null>(null);
  const [examples, setExamples] = useState<Record<HintScore, HintRecord[]> | null>(null);
  const [showExamples, setShowExamples] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);

  const fail = useCallback((e: unknown) => (e instanceof AuthError ? onError(e) : setProblem(e instanceof Error ? e.message : String(e))), [onError]);
  const load = useCallback(() => {
    const sc = scene === "all" ? undefined : scene;
    api
      .g2Hints(filter === "all" ? undefined : filter, sc)
      .then((r) => (setList(r.hints), setSettings(r.settings), setKeep(r.keepDays), setProblem(null)))
      .catch(fail);
    api.g2HintStats(by, sc).then(setStats).catch(fail);
    if (showExamples) api.g2HintExamples(3, sc).then(setExamples).catch(fail);
  }, [filter, scene, by, showExamples, fail]);
  useEffect(() => void load(), [refreshKey, load]);

  const score = (ids: number[], s: HintScore | null) => {
    if (!ids.length) return;
    const set = new Set(ids);
    setList((xs) => xs?.map((x) => (set.has(x.id) ? { ...x, score: s } : x)) ?? xs);
    api
      .g2ScoreHints(ids, s)
      .then(() => load())
      .catch(fail);
  };
  const scoreSelected = (s: HintScore | null) => {
    score([...selected], s);
    setSelected(new Set());
  };
  const toggle = (id: number) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const now = Date.now();
  const visible = list?.map((h) => h.id) ?? [];
  const allPicked = visible.length > 0 && visible.every((id) => selected.has(id));
  const rows = stats ? statRows(stats) : [];

  return (
    <div className="g2conv g2sug">
      <div className="g2conv__head">
        <h3>힌트 기록</h3>
        <span className="g2sug__mode">{settings ? modeText(settings) : ""}</span>
      </div>
      <p className="hint">
        대화에서 들은 약속·기한은 안경 자막 첫 줄에 8초, 혼잣말로 궁금해한 것(뭐더라·왜 그렇지)의 답은 두 줄까지 10초 띄웁니다 — 답을 모르거나 확신이 낮으면 안 띄웁니다.
        보이는 동안 한 번 누르면 담기. 띄운 것·안 띄운 것 모두 여기 남고, 나중에 여러 개를 골라
        잘했다/보통/못했다를 매기면 됩니다. 점수 없는 기록은 {keep.bare}일, 점수를 매겼거나 담은 기록은 {keep.scored}일 뒤 지웁니다(수는 남음).
      </p>
      <p className="hint g2sug__where">안경에 띄우기 켬/끔·빈도·보이는 시간은 안경 플러그인 앱(폰 Even 앱 → OTTO)의 설정에서 바꿉니다.</p>

      {stats && (
        <div className="g2sug__stats">
          <div className="g2hint__statsHead">
            <span>
              점수 수, 최근 {stats.by === "week" ? `${stats.buckets.length}주` : `${stats.buckets.length}일`}
            </span>
            <span className="g2hint__seg" role="group" aria-label="기간 단위">
              {(["week", "day"] as const).map((b) => (
                <button key={b} className={`tag${by === b ? " is-on" : ""}`} aria-pressed={by === b} onClick={() => setBy(b)}>
                  {b === "week" ? "주별" : "날별"}
                </button>
              ))}
            </span>
          </div>
          <table className="g2hint__table">
            <thead>
              <tr>
                <th scope="col">기간</th>
                {SCORES.map((s) => (
                  <th key={s} scope="col">
                    {SCORE_LABEL[s]}
                  </th>
                ))}
                <th scope="col">안 매김</th>
                <th scope="col">띄움</th>
              </tr>
            </thead>
            <tbody>
              <tr className="g2hint__total">
                <th scope="row">합</th>
                {SCORES.map((s) => (
                  <td key={s}>{stats.total[s]}</td>
                ))}
                <td>{stats.total.unscored}</td>
                <td>{stats.total.shown}</td>
              </tr>
              {rows.map((b) => (
                <tr key={b.start}>
                  <th scope="row">{periodText(b, stats.by)}</th>
                  {SCORES.map((s) => (
                    <td key={s}>{b[s]}</td>
                  ))}
                  <td>{b.unscored}</td>
                  <td>{b.shown}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="g2hint__more" aria-expanded={showExamples} onClick={() => setShowExamples((v) => !v)}>
            {showExamples ? "점수별 예시 닫기" : "점수별 예시 보기"}
          </button>
          {showExamples && examples && (
            <div className="g2hint__examples">
              {SCORES.map((s) => (
                <section key={s}>
                  <h4>
                    {SCORE_LABEL[s]} <small>최근 {examples[s].length}</small>
                  </h4>
                  {examples[s].length === 0 && <p className="hint">아직 없음</p>}
                  {examples[s].map((h) => (
                    <p key={h.id} className="g2hint__example">
                      {h.scene === "curious" && <q className="g2sug__quote">{h.quote}</q>}
                      <b>{h.title}</b>
                      {dueText(h) && <em className="g2sug__due">{dueText(h)}</em>}
                      {h.scene !== "curious" && <q className="g2sug__quote">{h.quote}</q>}
                    </p>
                  ))}
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="g2hint__filters" role="group" aria-label="장면으로 거르기">
        {(["all", ...SCENES] as const).map((k) => (
          <button key={k} className={`tag${scene === k ? " is-on" : ""}`} aria-pressed={scene === k} onClick={() => (setScene(k), setSelected(new Set()))}>
            {k === "all" ? "모든 장면" : SCENE_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="g2hint__filters" role="group" aria-label="점수로 거르기">
        {FILTERS.map(([f, label]) => (
          <button key={f} className={`tag${filter === f ? " is-on" : ""}`} aria-pressed={filter === f} onClick={() => (setFilter(f), setSelected(new Set()))}>
            {label}
          </button>
        ))}
      </div>

      {list && list.length > 0 && (
        <div className={`g2hint__bulk${selected.size ? " is-active" : ""}`}>
          <label className="check">
            <input type="checkbox" checked={allPicked} onChange={() => setSelected(toggleAll(selected, visible))} />
            {selected.size ? `${selected.size}개 고름` : "모두 고르기"}
          </label>
          {selected.size > 0 && (
            <span className="g2conv__mine" role="group" aria-label="고른 것에 점수">
              {SCORES.map((s) => (
                <button key={s} className="tag" onClick={() => scoreSelected(s)}>
                  {SCORE_LABEL[s]}
                </button>
              ))}
              <button className="tag" onClick={() => scoreSelected(null)}>
                점수 지우기
              </button>
            </span>
          )}
        </div>
      )}

      {list?.length === 0 && <p className="hint">{filter === "all" && scene === "all" ? "아직 기록이 없습니다." : "이 거르기에 맞는 기록이 없습니다."}</p>}
      <ul className="g2conv__list">
        {list?.map((h) => (
          <li key={h.id} className={h.score ? `is-${h.score}` : undefined}>
            <div className="g2hint__row">
              <label className="g2hint__pickhit">
                <input type="checkbox" className="g2hint__pick" aria-label={`${h.title} 고르기`} checked={selected.has(h.id)} onChange={() => toggle(h.id)} />
              </label>
              <div className="g2sug__item">
                <span className="g2conv__when">
                  {when(h.saidAt)}, {kindText(h)}
                  {h.shown && `, ${SHOWN_LABEL[h.shown]}`}
                  {h.acceptedAt && <b className="g2hint__accepted">, 눌러 담음</b>}
                  {h.confidence !== null && `, 확신 ${Math.round(h.confidence * 100)}%`}
                  {h.lagMs !== null && `, 늦음 ${secs(h.lagMs)}`}
                  <span className="g2sug__left">, {daysLeft(h, keep, now)}일 뒤 지움</span>
                </span>
                {h.scene === "curious" && <q className="g2sug__quote">{h.quote}</q>}
                <span className="g2sug__title">
                  {h.scene === "curious" && <small className="g2hint__answer">답</small>}
                  {h.title}
                  {dueText(h) && <em className="g2sug__due">{dueText(h)}</em>}
                </span>
                {h.scene !== "curious" && <q className="g2sug__quote">{h.quote}</q>}
              </div>
            </div>
            <div className="g2conv__judge">
              <span className="g2conv__reason">{h.conversationId !== null ? `대화 #${h.conversationId}` : ""}</span>
              <span className="g2conv__mine" role="group" aria-label="이 힌트 점수">
                {SCORES.map((s) => (
                  <button key={s} className={`tag${h.score === s ? " is-on" : ""}`} aria-pressed={h.score === s} onClick={() => score([h.id], h.score === s ? null : s)}>
                    {SCORE_LABEL[s]}
                  </button>
                ))}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {problem && <p className="flash flash--bad">{problem}</p>}
    </div>
  );
}

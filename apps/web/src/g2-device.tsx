// G2 화면 → 기기 칸 #/heard/device(2026-10-28 G2 앱 다시 짜기, research/2026-10-28-g2-앱-다시/계획.md): 연결·배터리·착용·마지막 소리·마지막 위치·
// 플러그인 버전을 읽기만 한다. 설정 칸(번역·화면 시간·위쪽 줄·힌트 스위치)은 없다 — 플러그인 설정은 안경 플러그인 앱에서만.
// 예외로 새 글라스 연결 허용(4자리 번호)과 연결한 글라스 해제는 여기 남긴다(설정이 아니라 기기 관리 — 없으면 새 글라스를 붙일 길이 없다).
// 예전 설정 → G2 칸(g2-panel.tsx)의 상태 부분을 옮긴 것.
import { useCallback, useEffect, useState } from "react";
import { api, AuthError, type G2Build, type G2Status } from "./api.ts";
import { Fold } from "./fold.tsx";
import { ago } from "./sessions.tsx";
import { Skeleton } from "./ui/notice.tsx";

const dur = (ms: number) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}분 ${s % 60}초` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
};
const buildLabel = (b: G2Build) =>
  `${b.version} (${b.sha}${b.dirty ? "+" : ""}, ${new Date(b.builtAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })})`;
const pct = (p: number | null) => (p === null ? "-" : `${p >= 99.95 ? 100 : p.toFixed(1)}%`);

/** 지금 플러그인 설정(읽기만) — 바꾸는 곳은 안경 플러그인 앱. 옛 core 에 없는 값은 뺀다 */
export function settingsLine(st: Pick<G2Status, "translate" | "screenSec" | "screenAlways">): string {
  return [
    st.screenSec !== undefined ? `누르면 화면 ${st.screenSec}초` : "",
    st.screenAlways !== undefined ? `위쪽 줄 늘 켜기 ${st.screenAlways ? "켬" : "끔"}` : "",
    st.translate.available ? `영어 번역 ${st.translate.on ? "켬" : "끔"}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

const START_TEXT: Record<string, string> = { none: "아직 안 켬", ok: "켜짐", refused: "거절됨(권한?)", error: "오류" };
const hms = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/** 위치 디버깅: OTTO가 받은 것(마지막 점·오늘 수)과 폰 쪽 상태(플러그인이 10초마다 보고) — 2026-10-27 사용자 「디버깅하게」 */
function LocationDebug({ st, now }: { st: G2Status; now: number }) {
  const l = st.location;
  const lives = st.live.filter((x) => x.stat?.loc);
  return (
    <div className="g2loc">
      <p className="g2live__head">위치</p>
      <p className="g2live__facts">
        {l ? (
          <>
            OTTO가 받은 마지막 점 {hms(l.at)}({ago(l.at, now)}), {l.lat.toFixed(5)}, {l.lon.toFixed(5)}
            {l.acc !== null ? `, ±${Math.round(l.acc)}m` : ""},{" "}
            <a className="g2dev__map" href={`https://map.kakao.com/link/map/마지막위치,${l.lat},${l.lon}`} target="_blank" rel="noreferrer">
              지도
            </a>
          </>
        ) : (
          "OTTO가 받은 위치 없음"
        )}
        {st.locationToday !== undefined ? `, 오늘 ${st.locationToday}개` : ""}
      </p>
      {lives.map((x) => {
        const s = x.stat!.loc!;
        return (
          <p key={x.deviceId} className="g2live__facts">
            폰: 위치 받기 {START_TEXT[s.start] ?? s.start}, 받음 {s.fixes}, 빈 답 {s.empty}, 보냄 {s.sent}, 모아 둠 {s.buffered}
            {s.lastFixAt ? `, 마지막 받음 ${hms(s.lastFixAt)}(${ago(s.lastFixAt, now)})` : ""}
            {s.err ? `, 오류: ${s.err}` : ""}, {ago(x.stat!.at, now)} 보고
          </p>
        );
      })}
      {st.live.length > 0 && lives.length === 0 && <p className="g2live__facts">폰 위치 상태 보고 없음(플러그인 0.2.5 아래)</p>}
    </div>
  );
}

/** 착용·케이스로 마이크를 자동으로 끈 까닭 */
const holdText = (h: "case" | "off" | undefined) => (h === "case" ? "케이스 안이라 마이크 끔" : h === "off" ? "벗어 둬서 마이크 끔" : null);

/** 지금 글라스 한 줄: 배터리·착용·마지막 소리·못 보낸 소리 */
function liveFacts(l: G2Status["live"][number], now: number): string {
  const s = l.stat;
  return [
    typeof s?.battery === "number" ? `배터리 ${s.battery}%${s.charging ? "(충전 중)" : ""}` : "배터리 -",
    s?.wearing === undefined ? "착용 ?" : s.wearing ? "쓰고 있음" : "벗음",
    `마지막 소리 ${l.lastFrameAt ? ago(l.lastFrameAt, now) : "아직 없음"}`,
    s?.bufferedMs ? `못 보낸 소리 ${dur(s.bufferedMs)}` : "",
    s?.skippedMs ? `밀려서 건너뜀 ${dur(s.skippedMs)}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

export function G2Device({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  const [st, setSt] = useState<G2Status | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(
    () =>
      api
        .g2()
        .then((r) => (setSt(r), setProblem(null)))
        .catch((e: unknown) => (e instanceof AuthError ? onError(e) : setProblem(e instanceof Error ? e.message : String(e)))),
    [onError],
  );
  useEffect(() => void load(), [refreshKey, load]);
  // 듣는 중이면 10초마다 새로(받은 소리·비율이 계속 바뀐다)
  const live = (st?.live.length ?? 0) > 0 || (st?.pending.length ?? 0) > 0;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === "visible") void load();
    }, 10_000);
    return () => clearInterval(t);
  }, [live, load]);

  const approve = async (code: string) => {
    setProblem(null);
    try {
      await api.g2Approve(code);
      await load();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    }
  };
  const revoke = async (id: string) => {
    setConfirming(null);
    try {
      await api.g2Revoke(id);
      await load();
    } catch (e) {
      onError(e);
    }
  };

  const has = (st?.devices.length ?? 0) > 0;
  const lives = st?.live ?? [];
  const capCount = lives.reduce((n, l) => n + l.captions.length, 0);
  const gapCount = lives.reduce((n, l) => n + (l.today?.gaps ?? l.gaps.length), 0);
  const settings = st ? settingsLine(st) : "";
  const howTo = (
    <p className="hint">
      글라스에서 OTTO 플러그인을 열면 4자리 연결 번호가 뜹니다. 여기서 허용하면 그 뒤로는 열기만 하면 소리를 보냅니다. 받은 소리는 맥북 <code>data/g2/</code> 에 쌓고
      끊긴 구간을 셉니다.
    </p>
  );

  return (
    <section className="panel g2dev" id="g2-device">
      <p className="hint g2dev__where">
        설정은 안경 플러그인 앱(폰 Even 앱 → OTTO)에서 바꿉니다.{settings ? ` 지금: ${settings}.` : ""}
      </p>
      {!st && !problem && <Skeleton lines={3} height={44} label="기기 상태 불러오는 중" />}
      {st && !has && howTo}
      {st?.pending.map((p) => (
        <div key={p.code} className="g2pair">
          <span className="g2pair__code">{p.code}</span>
          <span className="g2pair__what">새 글라스 연결 요청, {ago(p.at, now)}</span>
          <button className="btn btn--send" onClick={() => void approve(p.code)}>
            허용
          </button>
        </div>
      ))}
      {lives.map((l) => (
        <div key={l.deviceId} className="g2live">
          <p className="g2live__head">
            <span className={`g2dot ${l.stat?.micOn === false ? "" : "g2dot--on"}`} aria-hidden="true" />
            {l.stat?.micOn === false ? `연결됨, ${holdText(l.stat.micHold) ?? "잠시 멈춤"}` : "듣는 중"}, {ago(l.connectedAt, now)} 연결
          </p>
          <p className="g2live__facts">{liveFacts(l, now)}</p>
          <p className="g2live__facts">플러그인 {l.build ? buildLabel(l.build) : "버전 모름(예전 빌드)"}</p>
          {l.outdated && (
            <p className="g2old g2live__facts">
              플러그인 새 설치 파일이 있습니다{st?.latest ? `(${buildLabel(st.latest)})` : ""} — 폰에서 다시 설치하세요.
            </p>
          )}
        </div>
      ))}
      {st && has && lives.length === 0 && <p className="hint">글라스가 지금 연결돼 있지 않습니다.</p>}
      {st && !has && st.pending.length === 0 && <p className="hint">아직 연결한 글라스가 없습니다.</p>}
      {st && st.location !== undefined && <LocationDebug st={st} now={now} />}

      <div className="folds">
        {lives.length > 0 && (
          <Fold id="captions" title="실시간 자막" sum={capCount ? `최근 ${capCount}줄` : "아직 없음"}>
            {lives.map((l) => (
              <div key={l.deviceId} className="g2caps" aria-live="polite">
                {l.captions.length === 0 ? (
                  <p className="hint">말하면 여기에 자막이 쌓입니다.</p>
                ) : (
                  l.captions.map((c) => (
                    <p key={`${c.at}-${c.id}`} className={c.refined ? "g2caps__refined" : undefined} title={c.refined ? "Qwen3 로 다듬은 문단" : undefined}>
                      <time>{new Date(c.at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</time>
                      {c.text}
                      {c.ko && <span className="g2caps__ko">{c.ko}</span>}
                    </p>
                  ))
                )}
              </div>
            ))}
          </Fold>
        )}
        {lives.length > 0 && (
          <Fold id="stats" title="자세한 수치" sum={`받은 소리, 받아쓰기, 끊김 ${gapCount}번`}>
            {lives.map((l) => (
              <div key={l.deviceId}>
                <dl className="g2stats">
                  <dt>이번 연결</dt>
                  <dd>
                    받은 소리 {dur(l.audioMs)}, {pct(l.percent)}, 끊김 {l.gaps.length}번
                  </dd>
                  {l.today && (
                    <>
                      <dt>오늘</dt>
                      <dd>
                        받은 소리 {dur(l.today.audioMs)}, {pct(l.today.percent)}, 끊김 {l.today.gaps}번({dur(l.today.gapMs)}), 연결 끊김 {l.today.disconnects}번
                      </dd>
                      <dt>받아쓰기</dt>
                      <dd>
                        {/* Soniox 는 연결해 둔 시간만큼 요금 — 말할 때만 보내고 있는지 */}
                        클라우드로 보낸 소리 {dur(l.today.sttMs)}, 받은 소리의 {pct(l.today.audioMs ? (l.today.sttMs / l.today.audioMs) * 100 : null)}, 약 $
                        {((l.today.sttMs / 3_600_000) * 0.12).toFixed(2)}
                      </dd>
                      {l.today.vad && (
                        <>
                          <dt>Silero</dt>
                          <dd>
                            말 {dur(l.today.vad.speechMs)}, Silero 로 여닫았다면 {dur(l.today.vad.gateMs)} 보냄, 놓쳤을 말 {l.today.vad.sileroMisses}번(
                            {l.today.vad.sileroMissChars}자), 지금 방식이 놓친 말 {dur(l.today.vad.energyMissMs)}
                          </dd>
                        </>
                      )}
                    </>
                  )}
                </dl>
                {l.gaps.length > 0 && (
                  <details className="g2gaps">
                    <summary>끊긴 구간 {l.gaps.length}개</summary>
                    <ul>
                      {[...l.gaps].reverse().map((g) => (
                        <li key={g.from}>
                          {new Date(g.from).toLocaleTimeString("ko-KR")}, {dur(g.ms)}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
          </Fold>
        )}
      </div>

      {st && (has || st.latest) && (
        <Fold id="advanced" title="고급" sum="연결 방법, 플러그인 설치 파일, 연결한 글라스 해제" advanced>
          {has && howTo}
          <dl className="g2stats">
            {st.latest && (
              <div className="g2stats__pair">
                <dt>마지막 설치 파일</dt>
                <dd>{buildLabel(st.latest)}</dd>
              </div>
            )}
          </dl>
          {has && (
            <ul className="actions">
              {st.devices.map((d) => (
                <li key={d.id}>
                  <span>{d.id === "web-phone-mic" ? "OTTO 앱 폰 마이크" : d.id.slice(0, 11)}</span>
                  <code>{d.connected ? "연결됨" : d.lastSeenAt ? `마지막 연결 ${ago(d.lastSeenAt, now)}` : "아직 연결 안 함"}</code>
                  {confirming === d.id ? (
                    <span className="row row--tight">
                      <button className="btn btn--deny btn--danger" onClick={() => void revoke(d.id)}>
                        해제
                      </button>
                      <button className="link" onClick={() => setConfirming(null)}>
                        취소
                      </button>
                    </span>
                  ) : (
                    <button className="tag" onClick={() => setConfirming(d.id)}>
                      해제
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Fold>
      )}
      {problem && <p className="flash flash--bad">{problem}</p>}
    </section>
  );
}

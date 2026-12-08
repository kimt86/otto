// 「폰 마이크로 듣기」 단추(2026-11-14, phone-mic.ts): 들은 것 첫 화면·「지금 듣는 중」 화면에.
// 꺼짐: 켜기 단추. 듣는 중: 점 · 경과 · 소리 크기 막대 · 「실시간 보기」 · 「멈추기」. 켜는 중·오류도 같은 자리에서.
// 다른 기기가 듣는 중(busy, 12-07 한 번에 하나): 「○○이 이미 듣는 중입니다. 대체할까요?」 시트 — 대체 / 취소. 다른 기기로 넘어가 꺼지면 그 안내 한 줄.
import { useEffect, useState, useSyncExternalStore } from "react";
import { G2_LIVE_HASH } from "./nav.ts";
import { busyTitle, micElapsed, phoneMic, type PhoneMicState } from "./phone-mic.ts";
import { Button } from "./ui/button.tsx";
import { Icon } from "./ui/icon.tsx";
import { Sheet } from "./ui/sheet.tsx";
import "./phone-mic.css";

/** 지금 폰 마이크 상태(앱에 하나) */
export const usePhoneMic = (): PhoneMicState => useSyncExternalStore(phoneMic.subscribe, () => phoneMic.get(), () => phoneMic.get());

/** 상태 → 단추 줄(순수 — 시험이 바로 부른다). live: 「지금 듣는 중」 화면 안이면 「실시간 보기」 링크를 뺀다 */
export function PhoneMicView({
  s,
  now,
  live = false,
  onStart,
  onStop,
  onTakeover = () => {},
}: {
  s: PhoneMicState;
  now: number;
  live?: boolean;
  onStart: () => void;
  /** 멈추기 · busy 에서 취소 */
  onStop: () => void;
  /** busy 에서 대체 */
  onTakeover?: () => void;
}) {
  if (s.kind === "busy")
    return (
      <div className="pmic">
        <button type="button" className="pmic__btn" disabled>
          <Icon name="phone" size={15} />
          대체할지 묻는 중…
        </button>
        <Sheet
          open
          onClose={onStop}
          size="sm"
          title={`${busyTitle(s.active)}. 대체할까요?`}
          footer={
            <>
              <Button variant="secondary" onClick={onStop}>
                취소
              </Button>
              <Button variant="primary" icon="phone" onClick={onTakeover}>
                대체
              </Button>
            </>
          }
        >
          <p className="pmic__ask">소리를 보내는 기기는 한 번에 하나입니다. 대체하면 듣던 기기는 멈추고 이 기기의 마이크로 듣습니다. 취소하면 켜지 않습니다.</p>
        </Sheet>
      </div>
    );
  if (s.kind === "on")
    return (
      <div className="pmic pmic--on" role="status" aria-label="폰 마이크로 듣는 중">
        <i className="pmic__dot" aria-hidden="true" />
        <span className="pmic__text">
          <b>폰 마이크로 듣는 중</b>
          <span className="pmic__sub">
            {micElapsed(now - s.since)}
            {s.link === "connecting" ? ", OTTO에 다시 붙는 중…" : ""}
          </span>
        </span>
        <span className="pmic__level" aria-hidden="true">
          <i style={{ width: `${Math.round(s.level * 100)}%` }} />
        </span>
        {!live && (
          <a className="pmic__go" href={G2_LIVE_HASH}>
            실시간 보기
          </a>
        )}
        <button type="button" className="pmic__btn pmic__btn--stop" onClick={onStop}>
          <Icon name="stop" size={14} />
          멈추기
        </button>
        <p className="pmic__note">화면을 끄거나 다른 앱으로 가면 듣기가 멈춥니다. 듣는 동안 화면이 꺼지지 않게 해 둡니다.</p>
      </div>
    );
  return (
    <div className={`pmic${s.kind === "error" ? " pmic--bad" : ""}`}>
      <button type="button" className="pmic__btn" onClick={onStart} disabled={s.kind === "starting"}>
        <Icon name="phone" size={15} />
        {s.kind === "starting" ? "마이크 켜는 중…" : s.kind === "error" ? "폰 마이크로 다시 듣기" : "폰 마이크로 듣기"}
      </button>
      {s.kind === "error" ? (
        <p className="pmic__note pmic__note--bad" role="alert">
          {s.message}
        </p>
      ) : s.kind === "off" && s.note ? (
        <p className="pmic__note" role="status">
          {s.note}
        </p>
      ) : (
        <span className="pmic__hint">안경 없이 이 기기의 마이크로 듣습니다</span>
      )}
    </div>
  );
}

export function PhoneMicButton({ live = false }: { live?: boolean }) {
  const s = usePhoneMic();
  const [now, setNow] = useState(() => Date.now());
  const on = s.kind === "on";
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return <PhoneMicView s={s} now={now} live={live} onStart={() => void phoneMic.start()} onStop={() => phoneMic.stop()} onTakeover={() => phoneMic.takeover()} />;
}

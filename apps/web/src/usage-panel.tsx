// 설정 › 사용량: 지금 Claude 계정의 5시간·7일 사용률(막대)·초기화 시각·크레딧 한 장.
// 토큰·구독 사용량 자세히(날·프로젝트·세션별)는 작업실 #/workshop/usage 화면 — 여기서 링크만 건다.
import { useEffect, useState } from "react";
import { api, type UsageStatus } from "./api.ts";
import { WORKSHOP_USAGE_HASH } from "./nav.ts";
import { creditsChip, usageBar } from "./usage.ts";
import { SectionTitle } from "./design/legacy/legacy-ui.tsx";
import { Icon } from "./ui/icon.tsx";
import { Skeleton } from "./ui/notice.tsx";

export function UsageBars({ status, failed, now }: { status: UsageStatus | null; failed: boolean; now: number }) {
  const bar = usageBar(status, { now, failed });
  const credits = creditsChip(status);
  if (!status && !failed) return <Skeleton lines={2} height={22} label="사용량 불러오는 중" />;
  return (
    <div className="ui-card__body mo-stack" role="group" aria-label={bar.label}>
      <ul className="mo-kv">
        {bar.windows.map((w) => (
          <li key={w.label} title={w.title}>
            <span className="mo-kv__name">{w.label}</span>
            <span className={`mo-kv__code num usage-stage--${w.stage}`}>{w.text}</span>
            {w.percent !== null && <progress max={100} value={w.percent} aria-label={`${w.label} 사용률`} />}
            <span className="hint">{w.resetAt ? `${w.resetAt} 초기화${w.until ? ` (${w.until} 뒤)` : ""}` : ""}</span>
          </li>
        ))}
      </ul>
      {credits && (
        <p className="hint" title={credits.title}>
          {credits.text} {credits.limit}
        </p>
      )}
      {bar.time && <p className="hint">{bar.time}</p>}
    </div>
  );
}

export function UsagePanel({ onError }: { onError: (e: unknown) => void }) {
  const [status, setStatus] = useState<UsageStatus | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api
      .usage()
      .then((s) => (setStatus(s), setFailed(false)))
      .catch((e: unknown) => {
        setFailed(true);
        onError(e);
      });
  }, [onError]);
  return (
    <section className="mo-sec" aria-labelledby="set-usage">
      <SectionTitle icon="clock" id="set-usage">
        Claude 사용량
      </SectionTitle>
      <div className="ui-card">
        <UsageBars status={status} failed={failed} now={Date.now()} />
        <div className="ui-card__foot">
          <a className="mo-rowlist__row" href={WORKSHOP_USAGE_HASH}>
            <b className="mo-rowlist__label">구독 사용량 자세히</b>
            <span className="mo-rowlist__sum">날·프로젝트·세션별 7일 한도 %</span>
            <Icon name="chevronRight" size={16} className="mo-link__go" />
          </a>
        </div>
      </div>
    </section>
  );
}

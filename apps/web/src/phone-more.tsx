// 폰 「더보기」 시트 — 모모 phone-more.tsx 를 OTTO 틀로 옮김(docs/migration.md U17):
// 넓은 화면 왼쪽 아이콘 줄(rail.tsx)에만 있는 것을 폰에서도 어느 탭에서나 — 찾기(지난 대화·화면) · Claude 계정(바꾸기) · 구독 사용량(5시간·7일, 초기화 시각) · 연결 상태 · 설정.
// 모모는 아래 탭 맨 끝 「더보기」 단추로 열었지만 OTTO 아래 탭은 정확히 다섯이라 폰 머리 오른쪽 단추(App)로 연다. 아이콘 줄에 메뉴를 더하면 여기에도 넣는다(모모 NOTES 23행).
import { AccountNotice, AccountRows, useAccounts } from "./account-menu.tsx";
import "./accounts.css";
import { SWITCH_NOTE } from "./accounts.ts";
import { ConnDot } from "./conn-dot.tsx";
import { SETTINGS_HASH, WORKSHOP_USAGE_HASH } from "./nav.ts";
import { useUsageStatus } from "./rail.tsx";
import { Icon } from "./ui/icon.tsx";
import { Sheet, SheetItem } from "./ui/sheet.tsx";
import { usageRing, type RingModel } from "./usage.ts";
import "./phone-more.css";

/** 구독 사용량 칸(순수): 칸마다 이름 · 막대 · 퍼센트 · 초기화 시각. 누르면 작업실 › 사용량 */
export function MoreUsage({ m, onGo }: { m: RingModel; onGo: () => void }) {
  return (
    <a className="pmore__use" href={WORKSHOP_USAGE_HASH} onClick={onGo} aria-label={m.title}>
      <span className="pmore__head">
        구독 사용량
        <Icon name="chevronRight" size={15} />
      </span>
      {m.windows.map((w) => (
        <span key={w.label} className={`pmore__row pmore__row--${w.stage}`}>
          <span className="pmore__label">{w.label}</span>
          <svg className="pmore__bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect className="pmore__track" x="0" y="0" width="100" height="4" rx="2" />
            {w.percent !== null && <rect className="pmore__fill" x="0" y="0" width={Math.max(2, w.percent)} height="4" rx="2" />}
          </svg>
          <b className="pmore__pct">{w.text}</b>
          <span className="pmore__when">{w.resetAt ? `${w.resetAt} 초기화` : "초기화 시각 모름"}</span>
        </span>
      ))}
      {m.time && <span className="pmore__time">{m.time}</span>}
    </a>
  );
}

function MoreBody({ now, usageKey, settingsDot, onSearch, onClose, onError }: Omit<Props, "open">) {
  const { status, failed } = useUsageStatus(usageKey);
  const { state, switchTo } = useAccounts(onError);
  const go = (hash: string) => {
    onClose();
    location.hash = hash;
  };
  return (
    <div className="pmore">
      <SheetItem
        icon="search"
        label="찾기"
        hint="지난 대화, 화면, 세션"
        onClick={() => {
          onClose();
          onSearch();
        }}
      />
      {state && state.accounts.length > 1 && (
        <section className="pmore__sec" aria-label="Claude 계정">
          <p className="pmore__head">Claude 계정</p>
          <AccountNotice state={state} />
          <AccountRows state={state} switchTo={switchTo} compact />
          <p className="pmore__note">{SWITCH_NOTE}.</p>
        </section>
      )}
      <MoreUsage m={usageRing(status, { now, failed })} onGo={onClose} />
      <div className="pmore__conn">
        <span>연결</span>
        <ConnDot inline />
      </div>
      <SheetItem icon="gear" label="설정" {...(settingsDot ? { hint: "확인할 것이 있습니다" } : {})} onClick={() => go(SETTINGS_HASH)} />
    </div>
  );
}

interface Props {
  open: boolean;
  now: number;
  /** 사용량을 다시 읽게 하는 신호 */
  usageKey: number;
  settingsDot: boolean;
  onSearch: () => void;
  onClose: () => void;
  onError: (e: unknown) => void;
}

export function PhoneMore({ open, ...rest }: Props) {
  return (
    <Sheet open={open} onClose={rest.onClose} title="더보기" size="sm">
      {open && <MoreBody {...rest} />}
    </Sheet>
  );
}

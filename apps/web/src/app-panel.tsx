// 설정 → 앱(docs/settings-ia.md §1.6): 테마(색 테마 여러 벌은 docs/design.md §2.1 로 없앰)(시스템·밝게·어둡게) — 둘 다 이 기기만 → 버전(이 화면·서버, 새로고침) → 위험 구역(완전히 새로 받기).
// 모양(리디자인 S2c): 묶음 제목 + 카드. 테마는 S1 이 넣은 칩을 「테마」 카드로 옮겼다.
import { useEffect, useState } from "react";
import { Badge } from "./design/legacy/legacy-ui.tsx";
import { Button } from "./ui/button.tsx";
import { SectionTitle } from "./design/legacy/legacy-ui.tsx";
import { Icon } from "./ui/icon.tsx";
import { Skeleton } from "./ui/notice.tsx";
import { Tabs } from "./design/legacy/legacy-ui.tsx";
import { readTheme, setTheme, THEME_CHOICES, type ThemeChoice } from "./ui/theme.ts";
import { toast } from "./ui/toast.tsx";
import { hardRefresh, LOCAL, sameBuild, serverBuild, updateAndReload, versionLabel, type Build } from "./version.ts";

export function AppPanel() {
  const [server, setServer] = useState<Build | null | undefined>(undefined);
  const [busy, setBusy] = useState<"reload" | "hard" | null>(null);
  const [asking, setAsking] = useState(false);
  const [theme, setThemeState] = useState<ThemeChoice>(readTheme);
  useEffect(() => {
    void serverBuild().then(setServer);
  }, []);
  const stale = server ? !sameBuild(LOCAL, server) : false;
  return (
    <>
      <section className="mo-sec" aria-labelledby="app-theme-label" id="app">
        <SectionTitle icon="sun" id="app-theme-label">
          테마
        </SectionTitle>
        <div className="ui-card">
          <div className="ui-card__body app-theme">
            <span className="ctheme-label">밝은·어두운</span>
            <Tabs
              mode="filter"
              label="테마"
              items={THEME_CHOICES.map((c) => ({ id: c.id, label: c.label, icon: c.icon }))}
              value={theme}
              onChange={(c) => {
                setTheme(c);
                setThemeState(c);
                toast("테마를 바꿨습니다", { tone: "success", body: THEME_CHOICES.find((x) => x.id === c)?.label ?? c, key: "theme" });
              }}
            />
            <span className="hint">밝은·어두운은 이 기기에만 적용됩니다. 시스템은 기기 설정을 따릅니다.</span>
          </div>
        </div>
      </section>

      <section className="mo-sec" aria-labelledby="app-version">
        <SectionTitle icon="download" id="app-version">
          버전
        </SectionTitle>
        <div className="ui-card">
          <div className="ui-card__body">
            <dl className="mo-dl">
              <dt>이 화면</dt>
              <dd className="num">{versionLabel(LOCAL)}</dd>
              <dt>서버</dt>
              <dd className="num">{server === undefined ? <Skeleton height={18} width={160} label="서버 버전 확인 중" /> : server === null ? "확인하지 못했습니다" : versionLabel(server)}</dd>
            </dl>
          </div>
          <div className="ui-card__foot mo-foot">
            <span className="mo-foot__hint">
              {stale ? (
                <Badge tone="amber" icon="download">
                  새 버전이 올라와 있습니다
                </Badge>
              ) : server ? (
                <>
                  <Icon name="checkCircle" size={15} /> 최신 버전입니다
                </>
              ) : (
                ""
              )}
            </span>
            <Button
              size="sm"
              variant={stale ? "primary" : "secondary"}
              icon="refresh"
              busy={busy === "reload"}
              disabled={busy !== null}
              onClick={() => {
                setBusy("reload");
                void updateAndReload(server);
              }}
            >
              {stale ? "업데이트" : "새로고침"}
            </Button>
          </div>
        </div>
      </section>

      <section className="mo-sec" aria-labelledby="danger-zone">
        <SectionTitle icon="alert" id="danger-zone">
          위험 구역
        </SectionTitle>
        <div className="ui-card ui-card--red mo-danger">
          <div className="mo-danger__row">
            <div className="mo-danger__text">
              <b>완전히 새로 받기</b>
              <span>
                {asking
                  ? "저장해 둔 앱 파일을 지우고 다시 받습니다(대화·알림 설정은 그대로). 지금 할까요?"
                  : "화면이 이상하거나 업데이트가 안 될 때. 저장해 둔 앱 파일을 지우고 다시 받습니다."}
              </span>
            </div>
            <div className="mo-row-btns">
              {asking ? (
                <>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setAsking(false)}>
                    취소
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    busy={busy === "hard"}
                    disabled={busy !== null}
                    onClick={() => {
                      setBusy("hard");
                      void hardRefresh();
                    }}
                  >
                    새로 받기
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="danger-ghost" onClick={() => setAsking(true)}>
                  완전히 새로 받기
                </Button>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

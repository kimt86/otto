// 도구 「영상 → 글」 화면(O-39·O-61, docs/design.md §5.10) — 한 장에 일 전부: 링크 붙여 만들기 · 만드는 중 · 채널 새 영상 · 쓴 글 · 채널.
// 글 읽기는 #/tools/youtube/p/<채널>/<파일> — 같은 장 위에 전체 화면 읽기 지면(ReadingSurface, 일기와 같은 지면)을 덮는다.
// 옛 자리: 기록 「영상 글」 렌즈(대표 자리 「올해 N편 / 목표」·새 영상 줄·글 읽기)와 그 앞의 기록 안 앱(채널 설정·글 목록).
// 데이터는 core /api/videos(U25) 그대로. 글로 만들기·지금 확인·채널 저장은 사용자가 누른 것만 한다(누름 = 승인).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type VideoChannel, type VideoChannelStatus, type VideoJob, type VideoMode, type VideoPostMeta, type VideoRow, type VideoSettings, type VideosData } from "../../api.ts";
import { Chapter, Page } from "../../design/page.tsx";
import { Field } from "../../design/field.tsx";
import { Numeral, Progress } from "../../design/marks.tsx";
import { OttoDot } from "../../design/otto-dot.tsx";
import { Button, EmptyLine, WordLink, WordLinks } from "../../design/words.tsx";
import { loadYearGoal, type YearGoal } from "../../records/writing/goal.ts";
import { ReadingSurface } from "../../records/writing/writing.tsx";
import { toast } from "../../ui/toast.tsx";
import type { ToolScreenProps } from "../registry.ts";
import { language, t as tr, useT } from "../../i18n.ts";
import {
  activeJobs,
  assetSrc,
  countBetween,
  countYear,
  dayText,
  durationText,
  MODE_HINT,
  MODE_LABEL,
  newVideos,
  openJobs,
  parseTimes,
  postDate,
  postBody,
  postOfPath,
  rowState,
  scheduleText,
  seenText,
  thumbSrc,
  videoPostHash,
  weekdayNames,
  weekRange,
  youtubeHash,
} from "./model.ts";
import "./youtube.css";

const MODES: VideoMode[] = ["auto", "subtitle", "video"];
const EVERY: { v: number | null; label: string }[] = [
  { v: 30, get label() { return tr("tools.every30m"); } },
  { v: 60, get label() { return tr("tools.every1h"); } },
  { v: 180, get label() { return tr("tools.every3h"); } },
  { v: 360, get label() { return tr("tools.every6h"); } },
  { v: 1440, get label() { return tr("tools.every1d"); } },
  { v: null, get label() { return tr("tools.everyFixed"); } },
];
const NEW_SHOWN = 6;
const POSTS_SHOWN = 10;
const clock = (iso: string) => new Date(iso).toLocaleString(language() === "en" ? "en-US" : "ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * 영상 썸네일(16:9 작은 상자 — 폰 96px·넓은 화면 128px). 상자 크기가 정해져 있어 그림이 늦게 와도 줄이 밀리지 않는다.
 * ID 가 없거나(옛 글) 그림을 못 받으면 같은 크기 빈 상자 — 줄 맞춤은 그대로, 깨진 그림 표시는 없다.
 */
export function Thumb({ id, href, newTab = false, size = "row" }: { id: string | null | undefined; href?: string; newTab?: boolean; size?: "row" | "cover" }) {
  const src = thumbSrc(id);
  const [bad, setBad] = useState(false);
  const img = src && !bad ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} /> : null;
  const cls = `yt-thumb yt-thumb--${size}${img ? "" : " yt-thumb--none"}`;
  // 그림은 옆 제목 링크와 같은 곳으로 — 같은 링크가 둘이라 탭 순서·화면 읽기에서는 뺀다
  return href ? (
    <a className={cls} href={href} tabIndex={-1} aria-hidden="true" {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}>
      {img}
    </a>
  ) : (
    <span className={cls} aria-hidden="true">
      {img}
    </span>
  );
}

function useData<T>(load: () => Promise<T>, onError: (e: unknown) => void): { data: T | null; failed: boolean; reload: () => Promise<void>; set: (v: T) => void } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const errRef = useRef(onError);
  errRef.current = onError;
  const reload = useCallback(async () => {
    try {
      setData(await loadRef.current());
      setFailed(false);
    } catch (e) {
      setFailed(true);
      errRef.current(e);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, failed, reload, set: setData };
}

export default function YoutubeTool({ path, now, onError }: ToolScreenProps) {
  const vids = useData(() => api.videos(), onError);
  const list = useData(() => api.videoPosts().then((r) => r.posts), onError);
  const [goal, setGoal] = useState<YearGoal | null>(null);
  useEffect(() => {
    void loadYearGoal("videos").then(setGoal);
  }, []);
  const post = postOfPath(path);
  const active = vids.data ? activeJobs(vids.data.jobs).length : 0;
  // 만드는 중이면 4초마다 다시 받는다. 하나가 끝나면(수가 줄면) 글 목록도 다시
  const lastActive = useRef(active);
  useEffect(() => {
    if (active < lastActive.current) void list.reload();
    lastActive.current = active;
    if (!active) return;
    const timer = setInterval(() => void vids.reload(), 4000);
    return () => clearInterval(timer);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = useCallback(() => void vids.reload(), [vids.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useT();

  return (
    <Page eyebrow={t("tools.title")} title={t("tools.ytName")} className="yt">
      <YearHead posts={list.data} goal={goal} now={now} />
      <LinkMaker onMade={changed} />
      {vids.data && openJobs(vids.data.jobs).length > 0 && <Jobs jobs={openJobs(vids.data.jobs)} rows={vids.data.videos} onChanged={changed} onError={onError} />}
      <NewVideos data={vids.data} failed={vids.failed} now={now} onChanged={changed} onRetry={() => void vids.reload()} onError={onError} />
      <Posts posts={list.data} failed={list.failed} now={now} onRetry={() => void list.reload()} />
      {vids.data && <Channels data={vids.data} onSaved={(s, channels) => vids.set({ ...vids.data!, settings: s, channels })} onChanged={changed} onError={onError} />}
      {post && <PostReader folder={post.folder} file={post.file} meta={list.data?.find((p) => p.folder === post.folder && p.file === post.file) ?? null} onError={onError} />}
    </Page>
  );
}

// ── 올해 N편 / 목표(옛 렌즈 대표 자리) ─────────────────────────────

function YearHead({ posts, goal, now }: { posts: VideoPostMeta[] | null; goal: YearGoal | null; now: number }) {
  const year = new Date(now).getFullYear();
  const count = posts ? countYear(posts, now) : null;
  // 계획 목표의 셈(core videos.countPosts)이 있으면 그 값 — 계획 화면과 같은 숫자
  const shown = goal?.current ?? count;
  const target = goal?.target;
  const [from, to] = weekRange(now);
  const week = posts ? countBetween(posts, from, to) : null;
  const t = useT();
  return (
    <section className="yt-year" aria-label={target ? t("tools.yearAriaGoal", { shown: shown ?? 0, target }) : t("tools.yearAria", { count: shown ?? 0 })}>
      <div className="yt-year__count">
        <Numeral value={shown ?? "–"} size="display" {...(target ? {} : { unit: t("tools.postsUnit") })} />
        {target ? <span className="yt-year__of">{t("tools.ofTarget", { target })}</span> : null}
        <span className="t-caption yt-year__sub">
          {t("tools.yearLabel", { year })}
          {week !== null ? t("tools.thisWeek", { count: week }) : ""}
        </span>
      </div>
      {target && shown !== null ? (
        <div className="yt-year__goal">
          <Progress value={shown} max={target} count={false} label={t("tools.goalProgress", { target, shown })} />
          <p className="t-caption yt-year__goaltext">↑ {goal!.text}</p>
        </div>
      ) : null}
    </section>
  );
}

// ── 링크로 만들기 ─────────────────────────────

export function LinkMaker({ onMade, send = api.videoLink }: { onMade: () => void; send?: typeof api.videoLink }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<VideoMode>("auto");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const t = useT();
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr(null);
    setMade(null);
    try {
      const r = await send(text.trim(), mode);
      setMade(r.job.title);
      setText("");
      onMade();
    } catch (e) {
      setErr(errText(e).replace(/\s*\(\d{3}\)$/, ""));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Chapter small title={t("tools.linkTitle")} className="yt-make">
      <Field label={t("tools.linkField")} hideLabel value={text} onChange={setText} onSubmit={() => void submit()} placeholder={t("tools.linkPlaceholder")} note={err ? <span className="t-seal">{err}</span> : MODE_HINT[mode]} />
      <div className="yt-make__row">
        <span className="yt-make__modes" role="group" aria-label={t("tools.modeGroup")}>
          <WordLinks items={MODES.map((m) => ({ label: MODE_LABEL[m], current: mode === m, onClick: () => setMode(m) }))} />
        </span>
        <Button busy={busy} disabled={!text.trim()} onClick={() => void submit()}>
          {t("tools.makePost")}
        </Button>
      </div>
      {made && (
        <p className="t-caption yt-make__done" role="status">
          {t("tools.madeNote", { title: made })}
        </p>
      )}
    </Chapter>
  );
}

// ── 만드는 중 ─────────────────────────────

function Jobs({ jobs, rows, onChanged, onError }: { jobs: VideoJob[]; rows: VideoRow[]; onChanged: () => void; onError: (e: unknown) => void }) {
  const retry = async (j: VideoJob) => {
    try {
      // 받아 둔 목록에 있으면 그 채널로, 링크로 맡긴 것은 링크 길로 다시
      if (rows.some((r) => r.id === j.videoId)) await api.videoWrite(j.videoId);
      else await api.videoLink(j.url ?? j.videoId, j.mode);
    } catch (e) {
      onError(e);
    } finally {
      onChanged();
    }
  };
  const dismiss = async (j: VideoJob) => {
    try {
      await api.videoDismiss(j.videoId);
    } catch (e) {
      onError(e);
    } finally {
      onChanged();
    }
  };
  const t = useT();
  return (
    <Chapter small title={t("tools.jobsTitle")} meta={[activeJobs(jobs).length ? t("tools.jobsActive", { count: activeJobs(jobs).length }) : "", jobs.some((j) => j.status === "failed") ? t("tools.jobsFailed", { count: jobs.filter((j) => j.status === "failed").length }) : ""].filter(Boolean).join(" · ")} className="yt-jobs">
      <ul className="yt-list">
        {jobs.map((j) => (
          <li key={j.videoId} className={`yt-line${j.status === "failed" ? " yt-line--failed" : ""}`}>
            <span className="yt-line__lead" aria-hidden="true">
              {j.status === "failed" ? <span className="yt-line__x" /> : <OttoDot state={j.status === "running" ? "thinking" : "idle"} size={8} label="" />}
            </span>
            <Thumb id={j.videoId} />
            <span className="yt-line__main">
              <span className="t-body yt-line__title">{j.title}</span>
              <span className="t-caption yt-line__sub">
                {j.status === "failed" ? <span className="t-seal">{t("tools.failedPrefix")}{j.error}</span> : [j.channel, j.status === "queued" ? t("tools.queued") : j.step || t("tools.making"), MODE_LABEL[j.mode]].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="yt-line__act">{j.status === "failed" ? <WordLinks items={[{ label: t("tools.retry"), seal: true, onClick: () => void retry(j) }, { label: t("tools.dismiss"), onClick: () => void dismiss(j) }]} /> : <span className="t-caption yt-line__state">{j.status === "running" ? t("tools.making") : t("tools.inLine")}</span>}</span>
          </li>
        ))}
      </ul>
    </Chapter>
  );
}

// ── 채널 새 영상 ─────────────────────────────

function NewVideos({ data, failed, now, onChanged, onRetry, onError }: { data: VideosData | null; failed: boolean; now: number; onChanged: () => void; onRetry: () => void; onError: (e: unknown) => void }) {
  const [all, setAll] = useState(false);
  const [checking, setChecking] = useState(false);
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const t = useT();
  if (!data) return <Chapter small title={t("tools.newTitle")}>{failed ? <WordLinks items={[{ label: t("tools.reload"), onClick: onRetry }]} /> : <p className="t-caption yt-wait">{t("tools.loading")}</p>}</Chapter>;
  const fresh = newVideos(data.videos).filter((v) => rowState(v) !== "queued" && rowState(v) !== "running");
  const shown = all ? fresh : fresh.slice(0, NEW_SHOWN);
  const lastRun = data.channels.map((c) => c.lastRunAt).filter((x): x is string => !!x).sort().at(-1);
  const errors = data.channels.filter((c) => c.error && data.settings.channels.some((s) => s.id === c.id && s.enabled));
  const check = async () => {
    setChecking(true);
    try {
      await api.videosRefresh();
      onChanged();
    } catch (e) {
      onError(e);
    } finally {
      setChecking(false);
    }
  };
  const write = async (id: string) => {
    setAsked((s) => new Set(s).add(id));
    try {
      await api.videoWrite(id);
    } catch (e) {
      onError(e);
    } finally {
      onChanged();
    }
  };
  return (
    <Chapter
      small
      title={t("tools.newTitle")}
      meta={[t("tools.notYetPosts", { count: fresh.length }), lastRun ? t("tools.lastChecked", { when: clock(lastRun) }) : ""].filter(Boolean).join(" · ")}
      link={{ label: checking ? t("tools.checking") : t("tools.checkNow"), onClick: () => void check(), disabled: checking || data.settings.channels.length === 0 }}
      className="yt-new"
    >
      {errors.length > 0 && <p className="t-caption t-seal yt-note">{t("tools.fetchErrors", { names: errors.map((e) => data.settings.channels.find((c) => c.id === e.id)?.name).join(", ") })}</p>}
      {fresh.length === 0 ? (
        <p className="t-caption yt-wait">{data.settings.channels.length ? t("tools.allDone") : t("tools.addChannelsHint")}</p>
      ) : (
        <ul className="yt-list">
          {shown.map((v) => (
            <li key={v.id} className="yt-line">
              <Thumb id={v.id} href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`} newTab />
              <span className="yt-line__main">
                <a className="t-body yt-line__title yt-line__link" href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`} target="_blank" rel="noreferrer">
                  {v.title}
                </a>
                <span className="t-caption yt-line__sub">
                  {rowState(v) === "failed" ? <span className="t-seal">{t("tools.failedPrefix")}{v.job?.error}</span> : [v.channel, durationText(v.duration), seenText(v.seen, now)].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="yt-line__act">
                {asked.has(v.id) ? (
                  <span className="t-caption yt-line__state">
                    <OttoDot state="thinking" size={8} label="" />
                    {t("tools.asked")}
                  </span>
                ) : (
                  <WordLink label={rowState(v) === "failed" ? t("tools.retry") : t("tools.makePost")} seal={rowState(v) === "failed"} onClick={() => void write(v.id)} />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {fresh.length > NEW_SHOWN && <WordLinks className="yt-more" items={[{ label: all ? t("tools.showLess") : t("tools.showMore", { count: fresh.length - NEW_SHOWN }), onClick: () => setAll(!all) }]} />}
    </Chapter>
  );
}

// ── 쓴 글 ─────────────────────────────

export function Posts({ posts, failed, now, onRetry }: { posts: VideoPostMeta[] | null; failed: boolean; now: number; onRetry: () => void }) {
  const [q, setQ] = useState("");
  const [n, setN] = useState(POSTS_SHOWN);
  const needle = q.trim().toLowerCase();
  const sorted = useMemo(() => [...(posts ?? [])].sort((a, b) => postDate(b).localeCompare(postDate(a)) || a.title.localeCompare(b.title, "ko")), [posts]);
  const hits = needle ? sorted.filter((p) => `${p.title} ${p.sourceTitle} ${p.summary} ${p.group}`.toLowerCase().includes(needle)) : sorted;
  const [from, to] = weekRange(now);
  const t = useT();
  return (
    <Chapter small title={t("tools.postsTitle")} meta={posts ? t("tools.postsMeta", { count: posts.length, week: countBetween(posts, from, to) }) : undefined} className="yt-posts">
      {!posts ? (
        failed ? <WordLinks items={[{ label: t("tools.reload"), onClick: onRetry }]} /> : <p className="t-caption yt-wait">{t("tools.loading")}</p>
      ) : posts.length === 0 ? (
        <EmptyLine sentence={t("tools.postsEmpty")} sub={t("tools.postsEmptySub")} />
      ) : (
        <>
          {posts.length > POSTS_SHOWN && <Field label={t("tools.findPosts")} hideLabel type="search" value={q} onChange={setQ} placeholder={t("tools.findPosts")} />}
          <ul className="yt-list">
            {hits.slice(0, n).map((p) => (
              <li key={`${p.folder}/${p.file}`} className="yt-line">
                <Thumb id={p.videoId} href={videoPostHash(p.folder, p.file)} />
                <a className="yt-line__main yt-line__link" href={videoPostHash(p.folder, p.file)}>
                  <span className="t-body yt-line__title yt-line__title--serif">{p.title}</span>
                  <span className="t-caption yt-line__sub">{[p.group, dayText(postDate(p)), p.analysis === "video" ? t("tools.withScenes") : ""].filter(Boolean).join(" · ")}</span>
                </a>
              </li>
            ))}
          </ul>
          {hits.length === 0 && <p className="t-caption yt-wait">{t("tools.noMatch", { q: q.trim() })}</p>}
          {hits.length > n && <WordLinks className="yt-more" items={[{ label: t("tools.morePosts", { count: Math.min(POSTS_SHOWN, hits.length - n) }), onClick: () => setN(n + POSTS_SHOWN) }]} />}
        </>
      )}
    </Chapter>
  );
}

// ── 글 읽기 ─────────────────────────────

function PostReader({ folder, file, meta, onError }: { folder: string; file: string; meta: VideoPostMeta | null; onError: (e: unknown) => void }) {
  const [body, setBody] = useState<{ meta: VideoPostMeta; body: string } | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    setBody(null);
    setMissing(false);
    api.videoPost(folder, file).then(
      (r) => live && setBody(r),
      (e: unknown) => {
        if (!live) return;
        setMissing(true);
        onError(e);
      },
    );
    return () => {
      live = false;
    };
  }, [folder, file]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = body?.meta ?? meta;
  // 닫으면 도구 장으로(바로 들어온 주소·옛 주소여도 같은 자리)
  const close = () => {
    location.hash = youtubeHash;
  };
  const t = useT();
  return (
    <ReadingSurface
      eyebrow={`${t("tools.ytName")}${m?.group ? ` · ${m.group}` : ""}`}
      title={m?.title ?? (missing ? t("tools.postMissing") : t("tools.postLoading"))}
      meta={m ? [dayText(postDate(m)), m.duration ? t("tools.videoLength", { d: durationText(m.duration) }) : "", m.sourceTitle && m.sourceTitle !== m.title ? t("tools.sourceTitle", { title: m.sourceTitle }) : ""].filter(Boolean).join(" · ") : ""}
      md={body ? postBody(body.body) : ""}
      back={t("tools.ytName")}
      imgSrc={(s) => assetSrc(folder, s)}
      onClose={close}
      actions={m?.url ? <WordLink label={t("tools.videoLink")} href={m.url} newTab /> : undefined}
      {...(m?.videoId && thumbSrc(m.videoId) ? { figure: <Thumb id={m.videoId} size="cover" {...(m.url ? { href: m.url, newTab: true } : {})} /> } : {})}
    />
  );
}

// ── 채널 ─────────────────────────────

function Channels({ data, onSaved, onChanged, onError }: { data: VideosData; onSaved: (s: VideoSettings, c: VideoChannelStatus[]) => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<{ channel: VideoChannel; latest: string | null } | null>(null);
  const [findErr, setFindErr] = useState<string | null>(null);
  const status = new Map(data.channels.map((c) => [c.id, c]));
  const s = data.settings;
  const t = useT();
  const save = async (next: VideoSettings, done?: string) => {
    try {
      const r = await api.videoSettings(next);
      onSaved(r.settings, r.channels);
      if (done) toast(done, { tone: "success" });
      onChanged();
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };
  const find = async () => {
    if (!adding.trim()) return;
    setFinding(true);
    setFound(null);
    setFindErr(null);
    try {
      const r = await api.videoLookup(adding.trim());
      if (s.channels.some((c) => c.id === r.channel.id || c.handle.toLowerCase() === r.channel.handle.toLowerCase())) setFindErr(t("tools.alreadyChannel"));
      else setFound(r);
    } catch (e) {
      setFindErr(errText(e).replace(/\s*\(\d{3}\)$/, ""));
    } finally {
      setFinding(false);
    }
  };
  return (
    <Chapter
      small
      title={t("tools.channelsTitle")}
      meta={t("tools.channelsMeta", { count: s.channels.length, state: s.paused ? t("tools.channelsPaused") : t("tools.channelsRunning") })}
      link={{ label: s.paused ? t("tools.resume") : t("tools.pause"), onClick: () => void save({ ...s, paused: !s.paused }) }}
      className="yt-chans"
    >
      <ul className="yt-list">
        {s.channels.map((c) => (
          <ChannelRow key={c.id} c={c} st={status.get(c.id)} paused={s.paused} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} onSave={async (next) => (await save({ ...s, channels: s.channels.map((x) => (x.id === c.id ? next : x)) }, t("tools.channelSaved"))) && setOpen(null)} onRemove={async () => (await save({ ...s, channels: s.channels.filter((x) => x.id !== c.id) }, t("tools.channelRemoved", { name: c.name }))) && setOpen(null)} />
        ))}
      </ul>
      <div className="yt-add">
        <Field label={t("tools.addChannel")} hideLabel value={adding} onChange={setAdding} onSubmit={() => void find()} placeholder={t("tools.addChannelPlaceholder")} note={findErr ? <span className="t-seal">{findErr}</span> : undefined} />
        {found ? (
          <p className="yt-add__found">
            <span className="t-body">{found.channel.name}</span>
            <span className="t-caption yt-line__sub"> @{found.channel.handle}{found.latest ? t("tools.latest", { title: found.latest }) : ""}</span>
            <span className="yt-add__acts">
              <WordLinks
                items={[
                  {
                    label: t("tools.add"),
                    seal: true,
                    onClick: () =>
                      void save({ ...s, channels: [...s.channels, found.channel] }, t("tools.channelAdded", { name: found.channel.name })).then((ok) => {
                        if (!ok) return;
                        setFound(null);
                        setAdding("");
                      }),
                  },
                  { label: t("tools.cancel"), onClick: () => setFound(null) },
                ]}
              />
            </span>
          </p>
        ) : (
          adding.trim() && <WordLinks items={[{ label: finding ? t("tools.finding") : t("tools.find"), onClick: () => void find(), disabled: finding }]} />
        )}
      </div>
    </Chapter>
  );
}

function ChannelRow({ c, st, paused, open, onToggle, onSave, onRemove }: { c: VideoChannel; st: VideoChannelStatus | undefined; paused: boolean; open: boolean; onToggle: () => void; onSave: (c: VideoChannel) => void; onRemove: () => void }) {
  const t = useT();
  const sub = [c.enabled ? scheduleText(c) : t("tools.off"), MODE_LABEL[c.mode], c.enabled && !paused && st?.next ? t("tools.nextRun", { when: clock(st.next) }) : ""].filter(Boolean).join(" · ");
  return (
    <li className={`yt-line yt-chan${c.enabled ? "" : " yt-chan--off"}${open ? " yt-chan--open" : ""}`}>
      <button type="button" className="yt-line__main yt-chan__head" aria-expanded={open} onClick={onToggle}>
        <span className="t-body yt-line__title">{c.name}</span>
        <span className="t-caption yt-line__sub">
          {sub}
          {st?.error ? <span className="t-seal">{t("tools.fetchFailed")}</span> : null}
        </span>
      </button>
      {open && <ChannelEdit c={c} st={st} onSave={onSave} onRemove={onRemove} onCancel={onToggle} />}
    </li>
  );
}

export function ChannelEdit({ c, st, onSave, onRemove, onCancel }: { c: VideoChannel; st: VideoChannelStatus | undefined; onSave: (c: VideoChannel) => void; onRemove: () => void; onCancel: () => void }) {
  const [d, setD] = useState<VideoChannel>(c);
  const [times, setTimes] = useState(c.times.join(", "));
  const [asking, setAsking] = useState(false);
  const t = useT();
  const parsed = parseTimes(times);
  const timesBad = !d.every && !(parsed && parsed.length);
  const patch = (p: Partial<VideoChannel>) => setD({ ...d, ...p });
  const dirty = JSON.stringify({ ...d, times: d.every ? d.times : (parsed ?? d.times) }) !== JSON.stringify(c);
  return (
    <div className="yt-edit">
      <dl className="yt-edit__grid">
        <dt className="t-label">{t("tools.fetchLabel")}</dt>
        <dd>
          <WordLinks items={[{ label: t("tools.on"), current: d.enabled, onClick: () => patch({ enabled: true }) }, { label: t("tools.offShort"), current: !d.enabled, onClick: () => patch({ enabled: false }) }]} />
        </dd>
        <dt className="t-label">{t("tools.modeGroup")}</dt>
        <dd>
          <WordLinks items={MODES.map((m) => ({ label: MODE_LABEL[m], current: d.mode === m, onClick: () => patch({ mode: m }) }))} />
          <p className="t-caption yt-edit__hint">{MODE_HINT[d.mode]}</p>
        </dd>
        <dt className="t-label">{t("tools.howOften")}</dt>
        <dd>
          <WordLinks items={EVERY.map((e) => ({ label: e.label, current: d.every === e.v, onClick: () => patch(e.v ? { every: e.v } : { every: null, times: d.times.length ? d.times : ["06:00"] }) }))} />
          {!d.every && <Field label={t("tools.checkTimes")} hideLabel value={times} onChange={setTimes} placeholder="06:00, 18:00" note={timesBad ? <span className="t-seal">{t("tools.timesFormat")}</span> : undefined} />}
        </dd>
        <dt className="t-label">{t("tools.days")}</dt>
        <dd>
          <span className="yt-edit__days" role="group" aria-label={t("tools.days")}>
            {weekdayNames().map((w, i) => (
              <WordLink
                key={i}
                label={w}
                current={d.days.includes(i)}
                onClick={() => {
                  const next = d.days.includes(i) ? d.days.filter((x) => x !== i) : [...d.days, i].sort();
                  if (next.length) patch({ days: next });
                }}
              />
            ))}
          </span>
        </dd>
      </dl>
      {st?.lastRunAt && <p className="t-caption yt-edit__hint">
          {t("tools.lastChecked", { when: clock(st.lastRunAt) })}
          {st.error ? ` — ${st.error}` : ""}
        </p>}
      {asking ? (
        <WordLinks items={[{ label: t("tools.removeNamed", { name: c.name }), seal: true, onClick: onRemove }, { label: t("tools.cancel"), onClick: () => setAsking(false) }]} />
      ) : (
        <WordLinks
          items={[
            { label: t("tools.save"), seal: true, disabled: !dirty || timesBad, onClick: () => onSave({ ...d, times: d.every ? d.times : parsed! }) },
            { label: t("tools.cancel"), onClick: onCancel },
            { label: t("tools.remove"), onClick: () => setAsking(true) },
          ]}
        />
      )}
    </div>
  );
}

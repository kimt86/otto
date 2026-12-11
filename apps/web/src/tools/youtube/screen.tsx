// 도구 「유튜브 → 글」 화면(O-39, docs/design.md §5.10) — 한 장에 일 전부: 링크 붙여 만들기 · 만드는 중 · 채널 새 영상 · 쓴 글 · 채널.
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
  weekRange,
  youtubeHash,
} from "./model.ts";
import "./youtube.css";

const MODES: VideoMode[] = ["auto", "subtitle", "video"];
const DAYS = "월화수목금토일";
const EVERY: { v: number | null; label: string }[] = [
  { v: 30, label: "30분" },
  { v: 60, label: "1시간" },
  { v: 180, label: "3시간" },
  { v: 360, label: "6시간" },
  { v: 1440, label: "하루" },
  { v: null, label: "정한 시각" },
];
const NEW_SHOWN = 6;
const POSTS_SHOWN = 10;
const clock = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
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
    const t = setInterval(() => void vids.reload(), 4000);
    return () => clearInterval(t);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = useCallback(() => void vids.reload(), [vids.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page eyebrow="도구" title="유튜브 → 글" className="yt">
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
  return (
    <section className="yt-year" aria-label={`올해 글 ${shown ?? 0}편${target ? `, 목표 ${target}편` : ""}`}>
      <div className="yt-year__count">
        <Numeral value={shown ?? "–"} size="display" {...(target ? {} : { unit: "편" })} />
        {target ? <span className="yt-year__of">/ {target}편</span> : null}
        <span className="t-caption yt-year__sub">
          {year}년{week !== null ? ` · 이번 주 ${week}편` : ""}
        </span>
      </div>
      {target && shown !== null ? (
        <div className="yt-year__goal">
          <Progress value={shown} max={target} count={false} label={`목표 ${target}편 가운데 ${shown}편`} />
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
    <Chapter small title="링크로 만들기" className="yt-make">
      <Field label="유튜브 주소" hideLabel value={text} onChange={setText} onSubmit={() => void submit()} placeholder="유튜브 주소 붙이기" note={err ? <span className="t-seal">{err}</span> : MODE_HINT[mode]} />
      <div className="yt-make__row">
        <span className="yt-make__modes" role="group" aria-label="쓰는 법">
          <WordLinks items={MODES.map((m) => ({ label: MODE_LABEL[m], current: mode === m, onClick: () => setMode(m) }))} />
        </span>
        <Button busy={busy} disabled={!text.trim()} onClick={() => void submit()}>
          글로 만들기
        </Button>
      </div>
      {made && (
        <p className="t-caption yt-make__done" role="status">
          맡겼어요 — 「{made}」. 아래 「만드는 중」에 보여요.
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
      else await api.videoLink(j.videoId, j.mode);
    } catch (e) {
      onError(e);
    } finally {
      onChanged();
    }
  };
  return (
    <Chapter small title="만드는 중" meta={[activeJobs(jobs).length ? `${activeJobs(jobs).length}개 진행` : "", jobs.some((j) => j.status === "failed") ? `안 된 것 ${jobs.filter((j) => j.status === "failed").length}` : ""].filter(Boolean).join(" · ")} className="yt-jobs">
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
                {j.status === "failed" ? <span className="t-seal">안 됨 · {j.error}</span> : [j.channel, j.status === "queued" ? "차례 기다림" : j.step || "만드는 중", MODE_LABEL[j.mode]].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="yt-line__act">{j.status === "failed" ? <WordLink label="다시" seal onClick={() => void retry(j)} /> : <span className="t-caption yt-line__state">{j.status === "running" ? "만드는 중" : "차례"}</span>}</span>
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
  if (!data) return <Chapter small title="채널 새 영상">{failed ? <WordLinks items={[{ label: "다시 읽기", onClick: onRetry }]} /> : <p className="t-caption yt-wait">불러오는 중…</p>}</Chapter>;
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
      title="채널 새 영상"
      meta={[`아직 글이 아닌 것 ${fresh.length}`, lastRun ? `마지막 확인 ${clock(lastRun)}` : ""].filter(Boolean).join(" · ")}
      link={{ label: checking ? "확인하는 중…" : "지금 확인", onClick: () => void check(), disabled: checking || data.settings.channels.length === 0 }}
      className="yt-new"
    >
      {errors.length > 0 && <p className="t-caption t-seal yt-note">목록을 못 받은 채널 — {errors.map((e) => data.settings.channels.find((c) => c.id === e.id)?.name).join(", ")}. 다음 시각에 다시 받아요.</p>}
      {fresh.length === 0 ? (
        <p className="t-caption yt-wait">{data.settings.channels.length ? "받아 둔 새 영상이 모두 글이 됐어요." : "채널을 더하면 새 영상이 여기에 쌓여요."}</p>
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
                  {rowState(v) === "failed" ? <span className="t-seal">안 됨 · {v.job?.error}</span> : [v.channel, durationText(v.duration), seenText(v.seen, now)].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="yt-line__act">
                {asked.has(v.id) ? (
                  <span className="t-caption yt-line__state">
                    <OttoDot state="thinking" size={8} label="" />
                    맡김
                  </span>
                ) : (
                  <WordLink label={rowState(v) === "failed" ? "다시" : "글로 만들기"} seal={rowState(v) === "failed"} onClick={() => void write(v.id)} />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {fresh.length > NEW_SHOWN && <WordLinks className="yt-more" items={[{ label: all ? "접기" : `${fresh.length - NEW_SHOWN}개 더 보기`, onClick: () => setAll(!all) }]} />}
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
  return (
    <Chapter small title="쓴 글" meta={posts ? `모두 ${posts.length}편 · 이번 주 ${countBetween(posts, from, to)}편` : undefined} className="yt-posts">
      {!posts ? (
        failed ? <WordLinks items={[{ label: "다시 읽기", onClick: onRetry }]} /> : <p className="t-caption yt-wait">불러오는 중…</p>
      ) : posts.length === 0 ? (
        <EmptyLine sentence="아직 쓴 글이 없어요." sub="위에 유튜브 주소를 붙이면 첫 글을 써요." />
      ) : (
        <>
          {posts.length > POSTS_SHOWN && <Field label="글 찾기" hideLabel type="search" value={q} onChange={setQ} placeholder="글 찾기" />}
          <ul className="yt-list">
            {hits.slice(0, n).map((p) => (
              <li key={`${p.folder}/${p.file}`} className="yt-line">
                <Thumb id={p.videoId} href={videoPostHash(p.folder, p.file)} />
                <a className="yt-line__main yt-line__link" href={videoPostHash(p.folder, p.file)}>
                  <span className="t-body yt-line__title yt-line__title--serif">{p.title}</span>
                  <span className="t-caption yt-line__sub">{[p.group, dayText(postDate(p)), p.analysis === "video" ? "장면 포함" : ""].filter(Boolean).join(" · ")}</span>
                </a>
              </li>
            ))}
          </ul>
          {hits.length === 0 && <p className="t-caption yt-wait">「{q.trim()}」 — 맞는 글이 없어요.</p>}
          {hits.length > n && <WordLinks className="yt-more" items={[{ label: `${Math.min(POSTS_SHOWN, hits.length - n)}편 더 보기`, onClick: () => setN(n + POSTS_SHOWN) }]} />}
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
  return (
    <ReadingSurface
      eyebrow={`유튜브 → 글${m?.group ? ` · ${m.group}` : ""}`}
      title={m?.title ?? (missing ? "글을 찾지 못했어요" : "글 불러오는 중")}
      meta={m ? [dayText(postDate(m)), m.duration ? `영상 ${durationText(m.duration)}` : "", m.sourceTitle && m.sourceTitle !== m.title ? `원본 「${m.sourceTitle}」` : ""].filter(Boolean).join(" · ") : ""}
      md={body ? postBody(body.body) : ""}
      back="유튜브 → 글"
      imgSrc={(s) => assetSrc(folder, s)}
      onClose={close}
      actions={m?.url ? <WordLink label="영상" href={m.url} newTab /> : undefined}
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
      if (s.channels.some((c) => c.id === r.channel.id || c.handle.toLowerCase() === r.channel.handle.toLowerCase())) setFindErr("이미 있는 채널이에요");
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
      title="채널"
      meta={`${s.channels.length}개 · ${s.paused ? "목록 받기 멈춤" : "정한 시각에 새 영상 목록만 받아요(글은 누른 것만)"}`}
      link={{ label: s.paused ? "다시 받기" : "멈추기", onClick: () => void save({ ...s, paused: !s.paused }) }}
      className="yt-chans"
    >
      <ul className="yt-list">
        {s.channels.map((c) => (
          <ChannelRow key={c.id} c={c} st={status.get(c.id)} paused={s.paused} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} onSave={async (next) => (await save({ ...s, channels: s.channels.map((x) => (x.id === c.id ? next : x)) }, "채널을 고쳤어요")) && setOpen(null)} onRemove={async () => (await save({ ...s, channels: s.channels.filter((x) => x.id !== c.id) }, `「${c.name}」을 뺐어요`)) && setOpen(null)} />
        ))}
      </ul>
      <div className="yt-add">
        <Field label="채널 더하기" hideLabel value={adding} onChange={setAdding} onSubmit={() => void find()} placeholder="채널 더하기 — @핸들 또는 채널 주소" note={findErr ? <span className="t-seal">{findErr}</span> : undefined} />
        {found ? (
          <p className="yt-add__found">
            <span className="t-body">{found.channel.name}</span>
            <span className="t-caption yt-line__sub"> @{found.channel.handle}{found.latest ? ` · 최근 「${found.latest}」` : ""}</span>
            <span className="yt-add__acts">
              <WordLinks
                items={[
                  {
                    label: "더하기",
                    seal: true,
                    onClick: () =>
                      void save({ ...s, channels: [...s.channels, found.channel] }, `「${found.channel.name}」을 더했어요`).then((ok) => {
                        if (!ok) return;
                        setFound(null);
                        setAdding("");
                      }),
                  },
                  { label: "그만", onClick: () => setFound(null) },
                ]}
              />
            </span>
          </p>
        ) : (
          adding.trim() && <WordLinks items={[{ label: finding ? "찾는 중…" : "찾기", onClick: () => void find(), disabled: finding }]} />
        )}
      </div>
    </Chapter>
  );
}

function ChannelRow({ c, st, paused, open, onToggle, onSave, onRemove }: { c: VideoChannel; st: VideoChannelStatus | undefined; paused: boolean; open: boolean; onToggle: () => void; onSave: (c: VideoChannel) => void; onRemove: () => void }) {
  const sub = [c.enabled ? scheduleText(c) : "꺼짐", MODE_LABEL[c.mode], c.enabled && !paused && st?.next ? `다음 ${clock(st.next)}` : ""].filter(Boolean).join(" · ");
  return (
    <li className={`yt-line yt-chan${c.enabled ? "" : " yt-chan--off"}${open ? " yt-chan--open" : ""}`}>
      <button type="button" className="yt-line__main yt-chan__head" aria-expanded={open} onClick={onToggle}>
        <span className="t-body yt-line__title">{c.name}</span>
        <span className="t-caption yt-line__sub">
          {sub}
          {st?.error ? <span className="t-seal"> · 목록 못 받음</span> : null}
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
  const parsed = parseTimes(times);
  const timesBad = !d.every && !(parsed && parsed.length);
  const patch = (p: Partial<VideoChannel>) => setD({ ...d, ...p });
  const dirty = JSON.stringify({ ...d, times: d.every ? d.times : (parsed ?? d.times) }) !== JSON.stringify(c);
  return (
    <div className="yt-edit">
      <dl className="yt-edit__grid">
        <dt className="t-label">받기</dt>
        <dd>
          <WordLinks items={[{ label: "켬", current: d.enabled, onClick: () => patch({ enabled: true }) }, { label: "끔", current: !d.enabled, onClick: () => patch({ enabled: false }) }]} />
        </dd>
        <dt className="t-label">쓰는 법</dt>
        <dd>
          <WordLinks items={MODES.map((m) => ({ label: MODE_LABEL[m], current: d.mode === m, onClick: () => patch({ mode: m }) }))} />
          <p className="t-caption yt-edit__hint">{MODE_HINT[d.mode]}</p>
        </dd>
        <dt className="t-label">얼마마다</dt>
        <dd>
          <WordLinks items={EVERY.map((e) => ({ label: e.label, current: d.every === e.v, onClick: () => patch(e.v ? { every: e.v } : { every: null, times: d.times.length ? d.times : ["06:00"] }) }))} />
          {!d.every && <Field label="확인 시각" hideLabel value={times} onChange={setTimes} placeholder="06:00, 18:00" note={timesBad ? <span className="t-seal">「06:00, 18:00」 꼴로 적어 주세요</span> : undefined} />}
        </dd>
        <dt className="t-label">요일</dt>
        <dd>
          <span className="yt-edit__days" role="group" aria-label="요일">
            {[...DAYS].map((w, i) => (
              <WordLink
                key={w}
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
      {st?.lastRunAt && <p className="t-caption yt-edit__hint">마지막 확인 {clock(st.lastRunAt)}{st.error ? ` — ${st.error}` : ""}</p>}
      {asking ? (
        <WordLinks items={[{ label: `「${c.name}」 빼기`, seal: true, onClick: onRemove }, { label: "그만", onClick: () => setAsking(false) }]} />
      ) : (
        <WordLinks
          items={[
            { label: "저장", seal: true, disabled: !dirty || timesBad, onClick: () => onSave({ ...d, times: d.every ? d.times : parsed! }) },
            { label: "그만", onClick: onCancel },
            { label: "빼기", onClick: () => setAsking(true) },
          ]}
        />
      )}
    </div>
  );
}

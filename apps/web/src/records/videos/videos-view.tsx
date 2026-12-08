// 영상 글 앱(U38 — 모모 videos-view.tsx 를 기록 안 「영상 글」 앱으로 옮김). 주소 #/records/videos(/posts·/channels·/v/<영상>·/p/<채널>/<파일>).
// 새 영상: 채널마다 정해진 시각에 받아 둔 최근 영상(썸네일·제목) → 「글로 만들기」를 누른 것만 글로(누름 = 승인). 진행 단계·실패가 줄에 보인다.
// 영상 보기 /v/<id>: youtube-nocookie 틀로 앱 안 재생 + 글이 있으면 그 아래 글. 글: 목록 → 읽기(대표 장면 그림 포함). 채널: 켜기·끄기·모드·확인 일정, 더하기·빼기.
// 모모와 다른 점: 주소 #/youtube 대신 기록 탭 안(path 조각), 공간 머리(PageHead)·첫 화면 한 줄 입력은 기록 공간이 맡음. 데이터는 /api/videos(U25) 그대로.
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, NotFoundError, type VideoChannel, type VideoChannelStatus, type VideoMode, type VideoPostMeta, type VideoRow, type VideoSettings, type VideosData } from "../../api.ts";
import { Badge, Spinner } from "../../design/legacy/legacy-ui.tsx";
import { btnClass, Button, LinkButton } from "../../ui/button.tsx";
import { Icon } from "../../ui/icon.tsx";
import { Callout, Empty, Skeleton } from "../../ui/notice.tsx";
import { Tabs } from "../../design/legacy/legacy-ui.tsx";
import { toast } from "../../ui/toast.tsx";
import { PageHead } from "../kit.tsx";
import type { AppScreenProps } from "../space.tsx";
import { videosRouteOf, videoPostHash,videosPaneHash, videoWatchHash, type VideosPane, anyActive, assetSrc, durationText, embedSrc, MODE_HINT, MODE_LABEL, parseTimes, rowState, scheduleText, seenText } from "./videos-model.ts";

import "./videos.css";

const PANES: { id: VideosPane; label: string; hash: string }[] = [
  { id: "new", label: "새 영상", hash: videosPaneHash("new") },
  { id: "posts", label: "글", hash: videosPaneHash("posts") },
  { id: "channels", label: "채널", hash: videosPaneHash("channels") },
];
const MD_PLUGINS = [remarkGfm];
const MODES: VideoMode[] = ["subtitle", "video", "auto"];
const DAYS = "월화수목금토일";
const EVERY = [30, 60, 120, 180, 360, 720, 1440];
const clock = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export function VideosView({ pane, post, watch, onBack, onError }: { pane: VideosPane; post?: { folder: string; file: string } | undefined; watch?: string | undefined; onBack: () => void; onError: (e: unknown) => void }) {
  if (watch) return <WatchView id={watch} onBack={onBack} onError={onError} />;
  if (post) return <PostReader folder={post.folder} file={post.file} onBack={onBack} onError={onError} />;
  return (
    <div className="videos">
      <div className="videos__column">
        <Tabs
          label="영상 글 칸"
          items={PANES.map((p) => ({ id: p.id, label: p.label, controls: "videos-pane" }))}
          value={pane}
          onChange={(id) => {
            location.hash = PANES.find((p) => p.id === id)!.hash;
          }}
          className="videos__seg"
        />
        <div id="videos-pane" role="tabpanel">
          {pane === "new" ? <NewVideos onError={onError} /> : pane === "posts" ? <PostList onError={onError} /> : <Channels onError={onError} />}
        </div>
      </div>
    </div>
  );
}

function useVideos(onError: (e: unknown) => void) {
  const [data, setData] = useState<VideosData | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await api.videos());
      setFailed(false);
    } catch (e) {
      setFailed(true);
      if (!(e instanceof NotFoundError)) onError(e);
    }
  }, [onError]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, failed, load, setData };
}

function Failed({ what, retry }: { what: string; retry: () => void }) {
  return (
    <Empty
      icon="alert"
      title={`${what}을 불러오지 못했습니다`}
      actions={
        <Button icon="refresh" onClick={retry}>
          다시 시도
        </Button>
      }
    />
  );
}

// ── 새 영상 ─────────────────────────────

function NewVideos({ onError }: { onError: (e: unknown) => void }) {
  const { data, failed, load } = useVideos(onError);
  const [channel, setChannel] = useState<string>("");
  const [checking, setChecking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const active = data ? anyActive(data.videos) : false;
  // 만드는 중이면 4초마다 다시 받는다(core 도 videos.updated 로 알리지만 놓쳐도 보이게)
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [active, load]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  if (!data) return failed ? <Failed what="새 영상" retry={() => void load()} /> : <Skeleton lines={6} label="새 영상 불러오는 중" />;
  const enabled = data.settings.channels.filter((c) => c.enabled);
  const rows = channel ? data.videos.filter((v) => v.channelId === channel) : data.videos;
  const lastRun = data.channels.map((c) => c.lastRunAt).filter((x): x is string => !!x).sort().at(-1);
  const errors = data.channels.filter((c) => c.error && data.settings.channels.some((s) => s.id === c.id && s.enabled));

  const check = async () => {
    setChecking(true);
    try {
      await api.videosRefresh();
      await load();
      toast("새 영상을 확인했습니다", { tone: "success" });
    } catch (e) {
      onError(e);
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <div className="videos__bar">
        <span className="mo-dim videos__bar-text">
          채널 {enabled.length}개{data.settings.paused ? ", 목록 받기 멈춤" : ""}
          {lastRun ? `, 마지막 확인 ${clock(lastRun)}` : ""}
        </span>
        <Button size="sm" icon="refresh" busy={checking} onClick={() => void check()}>
          지금 확인
        </Button>
      </div>
      {errors.length > 0 && (
        <Callout tone="amber">
          목록을 못 받은 채널: {errors.map((e) => data.settings.channels.find((c) => c.id === e.id)?.name).join(", ")} — 다음 시각에 다시 받습니다.
        </Callout>
      )}
      <div className="videos__chips" role="group" aria-label="채널 고르기">
        <ChipButton on={!channel} onClick={() => setChannel("")}>
          모두
        </ChipButton>
        {data.settings.channels.map((c) => (
          <ChipButton key={c.id} on={channel === c.id} onClick={() => setChannel(c.id)}>
            {c.name}
          </ChipButton>
        ))}
      </div>
      {rows.length === 0 ? (
        <Empty icon="play" title="받아 둔 영상이 없습니다">
          「지금 확인」을 누르거나 채널 칸에서 채널을 더하세요.
        </Empty>
      ) : (
        <VideoGrid rows={rows} now={now} onChanged={load} onError={onError} />
      )}
    </>
  );
}

/** 새 영상 카드 목록 */
export function VideoGrid({ rows, now, onChanged, onError }: { rows: VideoRow[]; now: number; onChanged: () => Promise<void>; onError: (e: unknown) => void }) {
  return (
    <ul className="vgrid">
      {rows.map((r) => (
        <VideoCard key={r.id} row={r} now={now} onChanged={onChanged} onError={onError} />
      ))}
    </ul>
  );
}

function ChipButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`videos__chip${on ? " videos__chip--on" : ""}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

export function VideoCard({ row, now, onChanged, onError }: { row: VideoRow; now: number; onChanged: () => Promise<void>; onError: (e: unknown) => void }) {
  const state = rowState(row);
  const dur = durationText(row.duration);
  return (
    <li className={`vcard vcard--${state}`}>
      <a className="vcard__thumb" href={videoWatchHash(row.id)} title="앱에서 보기">
        <img src={`/api/videos/thumb/${row.id}`} alt="" loading="lazy" width={320} height={180} />
        <span className="vcard__play" aria-hidden="true">
          <Icon name="play" size={20} />
        </span>
        {dur && <span className="vcard__dur num">{dur}</span>}
      </a>
      <div className="vcard__body">
        <h3 className="vcard__title">
          <a href={videoWatchHash(row.id)}>{row.title}</a>
        </h3>
        <p className="vcard__meta mo-dim">
          {row.channel}, {seenText(row.seen, now)}
        </p>
        {state === "failed" && <p className="vcard__err">실패: {row.job!.error}</p>}
        {row.job?.note && state !== "failed" && <p className="vcard__note mo-dim">{row.job.note}</p>}
      </div>
      <div className="vcard__act">
        <RowAction row={row} onChanged={onChanged} onError={onError} />
      </div>
    </li>
  );
}

/** 영상 줄의 할 일: 글 읽기 · 차례 기다림 · 만드는 중(단계) · 글로 만들기/다시 만들기 */
function RowAction({ row, onChanged, onError, readHref }: { row: VideoRow; onChanged: () => Promise<void>; onError: (e: unknown) => void; readHref?: boolean }) {
  const [busy, setBusy] = useState(false);
  const state = rowState(row);
  const write = async () => {
    setBusy(true);
    try {
      await api.videoWrite(row.id);
      await onChanged();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
          {state === "post" ? (
            readHref === false ? null : (
            <LinkButton size="sm" variant="primary" icon="book" href={videoPostHash(row.post!.folder, row.post!.file)}>
              글 읽기
            </LinkButton>
            )
          ) : state === "queued" ? (
            <Badge tone="muted" icon="clock">
              차례 기다림
            </Badge>
          ) : state === "running" ? (
            <span className="vcard__step" role="status">
              <Spinner small label="만드는 중" /> {row.job!.step || "만드는 중"}
            </span>
          ) : (
            <Button size="sm" variant={state === "failed" ? "secondary" : "primary"} icon={state === "failed" ? "refresh" : "pencil"} busy={busy} onClick={() => void write()}>
              {state === "failed" ? "다시 만들기" : "글로 만들기"}
            </Button>
          )}
    </>
  );
}

// ── 글 목록 ─────────────────────────────

function PostList({ onError }: { onError: (e: unknown) => void }) {
  const [posts, setPosts] = useState<VideoPostMeta[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState("");
  const [q, setQ] = useState("");
  const load = useCallback(async () => {
    try {
      setPosts((await api.videoPosts()).posts);
      setFailed(false);
    } catch (e) {
      setFailed(true);
      onError(e);
    }
  }, [onError]);
  useEffect(() => {
    void load();
  }, [load]);
  const groups = useMemo(() => [...new Set((posts ?? []).map((p) => p.folder))].sort((a, b) => a.localeCompare(b, "ko")), [posts]);
  if (!posts) return failed ? <Failed what="글 목록" retry={() => void load()} /> : <Skeleton lines={6} label="글 목록 불러오는 중" />;
  const needle = q.trim().toLowerCase();
  const shown = posts.filter((p) => (!group || p.folder === group) && (!needle || `${p.title} ${p.sourceTitle} ${p.summary}`.toLowerCase().includes(needle)));
  return (
    <>
      <div className="videos__bar">
        <label className="mo-search videos__search">
          <Icon name="search" size={16} />
          <input className="mo-input mo-search__input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="글 찾기" aria-label="글 찾기" />
        </label>
        <span className="mo-dim num">{shown.length}편</span>
      </div>
      <div className="videos__chips" role="group" aria-label="채널 고르기">
        <ChipButton on={!group} onClick={() => setGroup("")}>
          모두
        </ChipButton>
        {groups.map((g) => (
          <ChipButton key={g} on={group === g} onClick={() => setGroup(g)}>
            {g}
          </ChipButton>
        ))}
      </div>
      {shown.length === 0 ? (
        <Empty icon="book" title="글이 없습니다" />
      ) : (
        <PostRows posts={shown} />
      )}
    </>
  );
}

/** 만든 글 목록 */
export function PostRows({ posts }: { posts: VideoPostMeta[] }) {
  return (
    <ul className="vposts">
          {posts.map((p) => (
            <li key={`${p.folder}/${p.file}`}>
              <a className="vpost" href={videoPostHash(p.folder, p.file)}>
                {p.videoId && <img className="vpost__thumb" src={`/api/videos/thumb/${p.videoId}`} alt="" loading="lazy" width={120} height={68} />}
                <span className="vpost__text">
                  <span className="vpost__title">{p.title}</span>
                  <span className="vpost__meta mo-dim">
                    {p.group}, {p.published}
                    {p.analysis === "video" ? ", 장면 포함" : ""}
                  </span>
                  {p.summary && <span className="vpost__sum">{p.summary}</span>}
                </span>
              </a>
            </li>
          ))}
        </ul>
  );
}

// ── 글 읽기 ─────────────────────────────

function PostReader({ folder, file, onBack, onError }: { folder: string; file: string; onBack: () => void; onError: (e: unknown) => void }) {
  const [post, setPost] = useState<{ meta: VideoPostMeta; body: string } | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    setPost(null);
    api
      .videoPost(folder, file)
      .then((p) => live && setPost(p))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof NotFoundError) setMissing(true);
        else onError(e);
      });
    return () => {
      live = false;
    };
  }, [folder, file, onError]);
  return (
    <div className="videos vread">
      <header className="vread__head">
        <button type="button" className={btnClass({ variant: "ghost", size: "sm" })} onClick={onBack}>
          <Icon name="chevronLeft" size={16} /> 글
        </button>
        {post?.meta.videoId && (
          <a className={btnClass({ variant: "secondary", size: "sm" })} href={videoWatchHash(post.meta.videoId)}>
            <Icon name="play" size={16} /> 영상 보기
          </a>
        )}
      </header>
      {missing ? (
        <Empty icon="alert" title="글을 찾지 못했습니다" />
      ) : !post ? (
        <Skeleton lines={10} label="글 불러오는 중" />
      ) : (
        <PostBody folder={folder} body={post.body} />
      )}
    </div>
  );
}

/** 글 본문(마크다운) — 장면 그림은 core 주소로, 링크는 새 창 */
function PostBody({ folder, body }: { folder: string; body: string }) {
  const components = useMemo<Components>(
    () => ({
      img: ({ src, alt }) => <img src={assetSrc(folder, typeof src === "string" ? src : "")} alt={typeof alt === "string" ? alt : ""} loading="lazy" />,
      a: ({ href, children }) => (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      ),
    }),
    [folder],
  );
  return (
    <article className="vread__body md">
      <Markdown remarkPlugins={MD_PLUGINS} components={components}>
        {body}
      </Markdown>
    </article>
  );
}

// ── 영상 보기 ─────────────────────────────

/** 앱 안 유튜브 재생 틀(youtube-nocookie). Referer 는 이 틀에만 출처만 — 페이지 기본(no-referrer)이면 유튜브가 재생을 거절한다 */
export function YouTubePlayer({ id, title }: { id: string; title: string }) {
  return (
    <div className="vplayer">
      <iframe
        className="vplayer__frame"
        src={embedSrc(id)}
        title={title || "영상"}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}

function WatchView({ id, onBack, onError }: { id: string; onBack: () => void; onError: (e: unknown) => void }) {
  const { data, failed, load } = useVideos(onError);
  const [post, setPost] = useState<{ meta: VideoPostMeta; body: string } | null>(null);
  const [olderPost, setOlderPost] = useState<VideoPostMeta | null | undefined>(undefined);
  const row = data?.videos.find((v) => v.id === id) ?? null;
  const active = row ? anyActive([row]) : false;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [active, load]);
  // 받아 둔 목록에 없는 영상(예전 글에서 온 것)은 글 목록에서 찾는다
  useEffect(() => {
    if (!data || row) return;
    let live = true;
    api
      .videoPosts()
      .then((r) => live && setOlderPost(r.posts.find((p) => p.videoId === id) ?? null))
      .catch(() => live && setOlderPost(null));
    return () => {
      live = false;
    };
  }, [data, row, id]);
  const where = row?.post ?? (olderPost ? { folder: olderPost.folder, file: olderPost.file } : null);
  useEffect(() => {
    if (!where) return;
    let live = true;
    api
      .videoPost(where.folder, where.file)
      .then((p) => live && setPost(p))
      .catch((e: unknown) => live && !(e instanceof NotFoundError) && onError(e));
    return () => {
      live = false;
    };
  }, [where?.folder, where?.file, onError]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = row?.title ?? olderPost?.sourceTitle ?? post?.meta.sourceTitle ?? "";
  const channel = row?.channel ?? olderPost?.group ?? "";
  const dur = durationText(row?.duration ?? olderPost?.duration ?? null);
  return (
    <div className="videos vread vwatch">
      <header className="vread__head">
        <button type="button" className={btnClass({ variant: "ghost", size: "sm" })} onClick={onBack}>
          <Icon name="chevronLeft" size={16} /> 뒤로
        </button>
        <a className={btnClass({ variant: "ghost", size: "sm" })} href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer">
          <Icon name="external" size={16} /> 유튜브에서 열기
        </a>
      </header>
      <YouTubePlayer id={id} title={title} />
      <div className="vwatch__info">
        {title && <h2 className="vwatch__title">{title}</h2>}
        <p className="vcard__meta mo-dim">
          {[channel, dur].filter(Boolean).join(", ")}
        </p>
        {row && rowState(row) !== "post" && (
          <div className="vwatch__act">
            <RowAction row={row} onChanged={load} onError={onError} readHref={false} />
          </div>
        )}
        {row && rowState(row) === "failed" && <p className="vcard__err">실패: {row.job!.error}</p>}
        {!data && failed && <Failed what="영상 정보" retry={() => void load()} />}
      </div>
      {post && where && (
        <>
          <hr className="vwatch__rule" />
          <PostBody folder={where.folder} body={post.body} />
        </>
      )}
    </div>
  );
}

// ── 채널 설정 ─────────────────────────────

function Channels({ onError }: { onError: (e: unknown) => void }) {
  const { data, failed, load, setData } = useVideos(onError);
  const [draft, setDraft] = useState<VideoSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [add, setAdd] = useState("");
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<{ channel: VideoChannel; latest: string | null } | null>(null);
  useEffect(() => {
    if (data && !draft) setDraft(structuredClone(data.settings));
  }, [data, draft]);
  if (!data || !draft) return failed ? <Failed what="채널 설정" retry={() => void load()} /> : <Skeleton lines={6} label="채널 설정 불러오는 중" />;
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.settings);
  const status = new Map<string, VideoChannelStatus>(data.channels.map((c) => [c.id, c]));
  const patch = (id: string, p: Partial<VideoChannel>) => setDraft({ ...draft, channels: draft.channels.map((c) => (c.id === id ? { ...c, ...p } : c)) });

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.videoSettings(draft);
      setData({ ...data, settings: r.settings, channels: r.channels });
      setDraft(structuredClone(r.settings));
      toast("채널 설정을 저장했습니다", { tone: "success" });
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  };
  const find = async () => {
    setFinding(true);
    setFound(null);
    try {
      const r = await api.videoLookup(add);
      if (draft.channels.some((c) => c.id === r.channel.id || c.handle.toLowerCase() === r.channel.handle.toLowerCase())) toast("이미 있는 채널입니다", { tone: "error" });
      else setFound(r);
    } catch (e) {
      onError(e);
    } finally {
      setFinding(false);
    }
  };

  return (
    <>
      <div className="videos__bar">
        <label className="videos__check">
          <input type="checkbox" checked={!draft.paused} onChange={(e) => setDraft({ ...draft, paused: !e.target.checked })} /> 정해진 시각에 새 영상 목록 받기
        </label>
        <Button size="sm" variant="primary" icon="check" busy={saving} disabled={!dirty} onClick={() => void save()}>
          저장
        </Button>
      </div>
      <p className="mo-dim videos__help">목록만 받고 글은 자동으로 쓰지 않습니다. 모드는 「글로 만들기」를 눌렀을 때 어떻게 쓸지입니다.</p>
      <ul className="vchans">
        {draft.channels.map((c) => {
          const st = status.get(c.id);
          return (
            <li key={c.id} className={`ui-card vchan${c.enabled ? "" : " vchan--off"}`}>
              <div className="vchan__row">
                <label className="videos__check">
                  <input type="checkbox" checked={c.enabled} onChange={(e) => patch(c.id, { enabled: e.target.checked })} aria-label={`${c.name} 켜기`} />
                </label>
                <input className="mo-input vchan__name" value={c.name} maxLength={40} onChange={(e) => patch(c.id, { name: e.target.value })} aria-label="채널 이름" />
                <a className="mo-dim vchan__handle" href={`https://www.youtube.com/${c.handle.startsWith("UC") ? `channel/${c.handle}` : `@${c.handle}`}`} target="_blank" rel="noreferrer">
                  @{c.handle}
                </a>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="trash"
                  title={`${c.name} 빼기`}
                  onClick={() => setDraft({ ...draft, channels: draft.channels.filter((x) => x.id !== c.id) })}
                />
              </div>
              <div className="vchan__row" role="radiogroup" aria-label={`${c.name} 모드`}>
                {MODES.map((m) => (
                  <ChipButton key={m} on={c.mode === m} onClick={() => patch(c.id, { mode: m })}>
                    {MODE_LABEL[m]}
                  </ChipButton>
                ))}
                <span className="mo-dim vchan__hint">{MODE_HINT[c.mode]}</span>
              </div>
              <div className="vchan__row">
                <select
                  className="mo-input vchan__every"
                  value={c.every ?? 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    patch(c.id, v ? { every: v } : { every: null, times: c.times.length ? c.times : ["06:00"] });
                  }}
                  aria-label="확인 간격"
                >
                  {EVERY.map((m) => (
                    <option key={m} value={m}>
                      {m % 60 === 0 ? `${m / 60}시간마다` : `${m}분마다`}
                    </option>
                  ))}
                  <option value={0}>정한 시각에</option>
                </select>
                {!c.every && <TimesInput value={c.times} onChange={(times) => patch(c.id, { times })} />}
                <span className="vchan__days" role="group" aria-label="요일">
                  {[...DAYS].map((d, i) => (
                    <ChipButton
                      key={d}
                      on={c.days.includes(i)}
                      onClick={() => {
                        const next = c.days.includes(i) ? c.days.filter((x) => x !== i) : [...c.days, i].sort();
                        if (next.length) patch(c.id, { days: next });
                      }}
                    >
                      {d}
                    </ChipButton>
                  ))}
                </span>
              </div>
              <p className="mo-dim vchan__status">
                {scheduleText(c)}
                {st?.next && c.enabled && !draft.paused ? `, 다음 ${clock(st.next)}` : ""}
                {st?.lastRunAt ? `, 마지막 ${clock(st.lastRunAt)}` : ""}
              </p>
              {st?.error && <p className="vcard__err">{st.error}</p>}
            </li>
          );
        })}
      </ul>
      <div className="ui-card vchan vchan--add">
        <div className="vchan__row">
          <input className="mo-input vchan__name" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="@핸들 또는 채널 주소" aria-label="더할 채널" />
          <Button size="sm" icon="search" busy={finding} disabled={!add.trim()} onClick={() => void find()}>
            찾기
          </Button>
        </div>
        {found && (
          <div className="vchan__row">
            <span>
              <b>{found.channel.name}</b> <span className="mo-dim">@{found.channel.handle}{found.latest ? `, 최근: ${found.latest}` : ""}</span>
            </span>
            <Button
              size="sm"
              variant="primary"
              icon="plus"
              onClick={() => {
                setDraft({ ...draft, channels: [...draft.channels, found.channel] });
                setFound(null);
                setAdd("");
              }}
            >
              더하기
            </Button>
          </div>
        )}
        <p className="mo-dim videos__help">더한 뒤 「저장」을 눌러야 반영됩니다. 새 채널은 다음 확인 시각부터 목록을 받습니다(바로 보려면 새 영상 칸 「지금 확인」).</p>
      </div>
    </>
  );
}

function TimesInput({ value, onChange }: { value: string[]; onChange: (t: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  const parsed = parseTimes(text);
  return (
    <input
      className={`mo-input vchan__times${parsed && parsed.length ? "" : " vchan__times--bad"}`}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const p = parseTimes(e.target.value);
        if (p && p.length) onChange(p);
      }}
      placeholder="06:00, 18:00"
      aria-label="확인 시각"
    />
  );
}

/** 기록 앱 화면 자리(#/records/videos/…) — 레지스트리 「영상 글」 앱(표 없음, /api/videos 를 씀) */
export default function VideosApp({ app, path, onError }: AppScreenProps) {
  const route = videosRouteOf(path);
  const deep = !!(route.watch || route.post);
  return (
    <>
      <PageHead title={app.name} icon={app.icon} {...(deep ? { back: { label: route.post ? "글" : "영상 글", href: videosPaneHash(route.post ? "posts" : "new") } } : {})} />
      <div className="nls__pad">
        <VideosView
          pane={route.pane}
          post={route.post}
          watch={route.watch}
          onBack={() => {
            location.hash = videosPaneHash(route.post ? "posts" : "new");
          }}
          onError={onError}
        />
      </div>
    </>
  );
}

// 영상 글 렌즈(D2-5, docs/design.md §5.3) — 본 영상을 글로 남긴 것.
// 대표 자리: 「올해 17편 / 24」(해 목표가 있으면 / 목표) + 진척 선 + 새 영상 줄(「글로 만들기」·만드는 중·다시).
// 줄: 영상 제목 + caption 「글 만들어짐 · 채널」. 펼침: 요약(명조) + 「글 읽기 · 영상 보기」 — 글은 전체 화면 읽기 지면.
import { useState } from "react";
import { api, type VideoPostMeta, type VideoRow } from "../../../api.ts";
import { Progress, Numeral } from "../../../design/marks.tsx";
import { OttoDot } from "../../../design/otto-dot.tsx";
import { WordLink, WordLinks } from "../../../design/words.tsx";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import { assetSrc, durationText, rowState, seenText } from "../../videos/videos-model.ts";
import { loadYearGoal } from "../../writing/goal.ts";
import { cached, forget, inRange, lensChanged, todayIso } from "../../writing/lens-kit.ts";
import { useLoad } from "../../writing/use-load.ts";
import { ReadingSurface } from "../../writing/writing.tsx";
import "./lens.css";

const posts = () => cached("seen:posts", 30_000, () => api.videoPosts());
/** 글이 생긴 날(만든 날, 없으면 올라온 날) */
export const postDate = (p: VideoPostMeta) => (p.created || p.published || "").slice(0, 10);

export function seenEntries(list: VideoPostMeta[], range: DateRange): Entry[] {
  return list.filter((p) => inRange(postDate(p), range)).map((p) => ({ id: `seen-${p.folder}-${p.file}`, lens: "seen", date: postDate(p), title: p.title, raw: p }));
}

async function load(range: DateRange): Promise<Entry[]> {
  return seenEntries((await posts()).posts, range);
}

function Line({ entry }: { entry: Entry }) {
  const p = entry.raw as VideoPostMeta;
  return (
    <span className="seen-line">
      <span className="seen-line__title">{p.title}</span>
      <span className="t-caption seen-line__sub">{["글 만들어짐", p.group, p.duration ? durationText(p.duration) : ""].filter(Boolean).join(" · ")}</span>
    </span>
  );
}

function PostReader({ p, onClose }: { p: VideoPostMeta; onClose: () => void }) {
  const body = useLoad(() => api.videoPost(p.folder, p.file), [p.folder, p.file]);
  return (
    <ReadingSurface
      eyebrow={`영상 글 · ${p.group}`}
      title={p.title}
      meta={[postDate(p), p.duration ? durationText(p.duration) : ""].filter(Boolean).join(" · ")}
      md={body.data ? body.data.body.replace(/^---[\s\S]*?---\s*/, "").replace(/^#\s+.*\n+/, "") : ""}
      imgSrc={(s) => assetSrc(p.folder, s)}
      onClose={onClose}
      actions={p.url ? <WordLink label="영상" href={p.url} /> : undefined}
    />
  );
}

function Editor({ entry, onDone }: { entry: Entry; onDone(): void }) {
  const p = entry.raw as VideoPostMeta;
  const [reading, setReading] = useState(false);
  return (
    <div className="seen-edit">
      {p.summary && <p className="t-lead seen-edit__summary">{p.summary}</p>}
      <WordLinks items={[{ label: "글 읽기", seal: true, onClick: () => setReading(true) }, ...(p.url ? [{ label: "영상 보기", href: p.url }] : []), { label: "접기", onClick: onDone }]} />
      {reading && <PostReader p={p} onClose={() => setReading(false)} />}
    </div>
  );
}

/** 새 영상 한 줄의 오른쪽: 글로 만들기 · 차례 · 만드는 중 · 다시 */
function VideoAct({ v, onWrite }: { v: VideoRow; onWrite: (id: string) => void }) {
  const s = rowState(v);
  if (s === "running" || s === "queued")
    return (
      <span className="seen-new__state t-caption">
        <OttoDot state="thinking" size={8} label="" />
        {s === "running" ? "만드는 중" : "차례"}
      </span>
    );
  if (s === "failed") return <WordLink label="다시" seal onClick={() => onWrite(v.id)} />;
  return <WordLink label="글로 만들기" onClick={() => onWrite(v.id)} />;
}

export const newVideos = (rows: VideoRow[]) => rows.filter((v) => rowState(v) !== "post");

function Head() {
  const year = todayIso().slice(0, 4);
  const list = useLoad(() => posts(), []);
  const goal = useLoad(() => loadYearGoal("videos"), []);
  const vids = useLoad(() => cached("seen:videos", 10_000, () => api.videos()), []);
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const count = list.data ? list.data.posts.filter((p) => postDate(p).startsWith(`${year}-`)).length : null;
  const shown = goal.data?.current ?? count;
  const target = goal.data?.target;
  const fresh = newVideos(vids.data?.videos ?? []).slice(0, 5);
  const write = async (id: string) => {
    setAsked((s) => new Set(s).add(id));
    try {
      await api.videoWrite(id);
    } finally {
      forget("seen:");
      vids.reload();
      lensChanged("seen");
    }
  };
  return (
    <section className="seen-head" aria-label="영상 글">
      <p className="t-label lens-eyebrow seen-head__eyebrow">{year} · 영상 글</p>
      <div className="seen-head__count">
        <Numeral value={shown ?? "–"} {...(target ? {} : { unit: "편" })} label={`올해 영상 글 ${shown ?? 0}편${target ? `, 목표 ${target}편` : ""}`} />
        {target ? <span className="seen-head__of">/ {target}편</span> : null}
      </div>
      {target && shown !== null ? (
        <div className="seen-head__progress">
          <Progress value={shown} max={target} count={false} label={`목표 ${target}편 가운데 ${shown}편`} />
          <p className="t-caption seen-head__goal">↑ {goal.data!.text}</p>
        </div>
      ) : null}
      {fresh.length > 0 && (
        <div className="seen-new">
          <p className="t-label seen-new__label">새 영상 {newVideos(vids.data!.videos).length}</p>
          <ul className="seen-new__list">
            {fresh.map((v) => (
              <li key={v.id} className="seen-new__row">
                <span className="seen-new__main">
                  <span className="seen-new__title">{v.title}</span>
                  <span className="t-caption seen-new__sub">{[v.channel, durationText(v.duration), seenText(v.seen, Date.now())].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="seen-new__act">{asked.has(v.id) && rowState(v) === "none" ? <span className="t-caption seen-new__state"><OttoDot state="thinking" size={8} label="" />맡김</span> : <VideoAct v={v} onWrite={(id) => void write(id)} />}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const seen: LensDef = {
  id: "seen",
  label: "영상 글",
  grain: "--grain-seen",
  order: 80,
  load,
  Head,
  Line,
  Editor,
  dayValue: (entries) => entries.length,
};

export default seen;

// 사진 렌즈(D2-5, docs/design.md §5.3).
// 대표 자리: 사진 모자이크(최근 것부터, 첫 장과 몇 장은 크게) + 「이번 달 N장 · 사진 넣기」. 사진은 모서리 4, 상자·테두리 없음.
// 줄: 그날 사진을 한 줄로 묶어 caption 「사진 6장」 + 높이 72 사진 띠. 펼침: 그날 사진마다 설명 고치기·지우기.
import { useRef, useState, type CSSProperties } from "react";
import { Field } from "../../../design/field.tsx";
import { WordLink, WordLinks } from "../../../design/words.tsx";
import { photoFileUrl, photosApi, type PhotoInfo } from "../../extra-api.ts";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import { cached, dayLabel, inRange, lensChanged, localStamp, todayIso } from "../../writing/lens-kit.ts";
import { useLoad } from "../../writing/use-load.ts";
import "./lens.css";

/** HEIC 는 브라우저가 못 그린다 */
const canPreview = (p: PhotoInfo) => p.ext.toLowerCase() !== "heic";

const all = () => cached("photo:all", 15_000, () => photosApi.list({ limit: 500 }));

/** 사진을 찍은(없으면 올린) 이 기기 날짜·시각 */
export const photoStamp = (p: PhotoInfo) => localStamp(p.takenAt) ?? localStamp(p.createdAt);

/** 구간 안 사진을 날마다 한 줄로(새 사진 먼저) */
export function photoDays(photos: PhotoInfo[], range: DateRange): Entry[] {
  const byDay = new Map<string, { time: string; photos: PhotoInfo[] }>();
  for (const p of photos) {
    const s = photoStamp(p);
    if (!s || !inRange(s.date, range)) continue;
    const day = byDay.get(s.date) ?? { time: s.time, photos: [] };
    day.photos.push(p);
    if (s.time > day.time) day.time = s.time;
    byDay.set(s.date, day);
  }
  return [...byDay].map(([date, d]) => {
    const sorted = [...d.photos].sort((a, b) => (photoStamp(b)?.time ?? "").localeCompare(photoStamp(a)?.time ?? ""));
    const cap = sorted.find((p) => p.caption)?.caption;
    return { id: `photo-${date}`, lens: "photo", date, time: d.time, title: cap ? `${cap}${sorted.length > 1 ? ` 외 ${sorted.length - 1}장` : ""}` : `사진 ${sorted.length}장`, raw: sorted };
  });
}

async function load(range: DateRange): Promise<Entry[]> {
  return photoDays((await all()).photos, range);
}

function Thumb({ p, className }: { p: PhotoInfo; className?: string }) {
  return canPreview(p) ? (
    <img className={className} src={photoFileUrl(p.id)} alt={p.caption || "사진"} loading="lazy" decoding="async" />
  ) : (
    <span className={`${className ?? ""} photo-thumb--none t-caption`}>{p.ext.toUpperCase()}</span>
  );
}

function Line({ entry }: { entry: Entry }) {
  const photos = entry.raw as PhotoInfo[];
  return (
    <span className="photo-line">
      <span className="t-caption photo-line__cap">{entry.title}</span>
      <span className="photo-line__strip">
        {photos.slice(0, 8).map((p) => (
          <Thumb key={p.id} p={p} className="photo-line__img" />
        ))}
        {photos.length > 8 && <span className="photo-line__more t-caption">+{photos.length - 8}</span>}
      </span>
    </span>
  );
}

function PhotoEdit({ p }: { p: PhotoInfo }) {
  const [cap, setCap] = useState(p.caption);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <figure className="photo-edit">
      <Thumb p={p} className="photo-edit__img" />
      <figcaption className="photo-edit__cap">
        <Field
          label="설명"
          hideLabel
          value={cap}
          placeholder="설명"
          onChange={setCap}
          onSubmit={async (v) => {
            await photosApi.patch(p.id, { caption: v });
            lensChanged("photo");
          }}
        />
        <WordLinks
          items={[
            {
              label: "설명 저장",
              disabled: cap === p.caption,
              onClick: async () => {
                await photosApi.patch(p.id, { caption: cap });
                lensChanged("photo");
              },
            },
            {
              label: "지우기",
              onClick: async () => {
                await photosApi.remove(p.id);
                setGone(true);
                lensChanged("photo");
              },
            },
          ]}
        />
      </figcaption>
    </figure>
  );
}

function Editor({ entry, onDone }: { entry: Entry; onDone(): void }) {
  return (
    <div className="photo-editor">
      {(entry.raw as PhotoInfo[]).map((p) => (
        <PhotoEdit key={p.id} p={p} />
      ))}
      <WordLink label="접기" onClick={onDone} />
    </div>
  );
}

/** 모자이크 칸 크기: 첫 장 2×2, 그 뒤 일곱 장마다 하나 2×2, 가로로 긴 사진은 2×1 */
export function tileOf(p: PhotoInfo, i: number): "big" | "wide" | "one" {
  if (i === 0 || i % 7 === 0) return "big";
  if (p.width && p.height && p.width / p.height > 1.45) return "wide";
  return "one";
}

function Head() {
  const today = todayIso();
  const photos = useLoad(() => all(), []);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const list = [...(photos.data?.photos ?? [])].sort((a, b) => {
    const x = photoStamp(a);
    const y = photoStamp(b);
    return `${y?.date}${y?.time}`.localeCompare(`${x?.date}${x?.time}`);
  });
  const month = list.filter((p) => photoStamp(p)?.date.startsWith(today.slice(0, 7))).length;
  const shown = list.slice(0, 15);
  const last = shown[0] ? photoStamp(shown[0]) : null;
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of [...files]) await photosApi.upload(f);
      lensChanged("photo");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="photo-head" aria-label="사진">
      <div className="photo-head__top">
        <p className="t-label photo-head__eyebrow">{Number(today.slice(5, 7))}월 · 사진</p>
        <p className="photo-head__count">
          <span className="photo-head__n">{photos.data ? month : "–"}</span>
          <span className="photo-head__unit">장</span>
        </p>
        {last && <p className="t-caption photo-head__last">마지막 · {dayLabel(last.date)}</p>}
      </div>
      {shown.length > 0 ? (
        <div className="photo-mosaic-wrap">
        <div className="photo-mosaic">
          {shown.map((p, i) => (
            <figure key={p.id} className={`photo-mosaic__tile is-${tileOf(p, i)}`} style={{ "--i": i } as CSSProperties}>
              <Thumb p={p} className="photo-mosaic__img" />
            </figure>
          ))}
        </div>
        </div>
      ) : (
        photos.data && <p className="t-lead photo-head__empty">찍은 사진을 넣으면 날짜 자리에 놓여요.</p>
      )}
      <input ref={file} className="d-sr" type="file" accept="image/*" multiple onChange={(e) => void upload(e.currentTarget.files)} tabIndex={-1} aria-hidden="true" />
      <WordLinks className="photo-head__acts" items={[{ label: busy ? "올리는 중" : "사진 넣기", disabled: busy, onClick: () => file.current?.click() }]} />
    </section>
  );
}

const photo: LensDef = {
  id: "photo",
  label: "사진",
  grain: "--grain-place",
  order: 60,
  load,
  Head,
  Line,
  Editor,
  dayValue: (entries) => entries.reduce((n, e) => n + (e.raw as PhotoInfo[]).length, 0),
  summary: (entries) => `사진 ${entries.reduce((n, e) => n + (e.raw as PhotoInfo[]).length, 0)}장`,
};

export default photo;

// 본문 속 첨부 동영상·녹음(U39 — 모모 nanalog/media.tsx 를 옮김). 본문 줄이 `[이름.mov](/api/…)` 하나뿐이면 viewer.tsx 가 이 카드를 그린다.
// 눌러야 재생(그 전엔 동영상을 받지 않는다 — 첫 장면 기억을 살피는 중에는 재생 단추만), 첫 장면은 같은 출처 주소의 <video preload="metadata" #t=0.1> 를 소리 없이 놓아 담고
// 브라우저 캐시에 기억한다(poster.ts — 다음에 열 땐 서버에 다시 안 묻는다). 못 푸는 형식이면 「새 창에서 열기」 링크.
// 바꾼 것: 모모는 드라이브 파일 id·드라이브 미리보기·길이·크기(lib mediaInfo)·「드라이브에서 보기」였다. OTTO 는 같은 출처 주소 하나가 파일 자리라 그 주소가 기억 열쇠이고, 길이·크기 줄은 없다.
import { useEffect, useState } from "react";
import { Icon } from "../ui/icon.tsx";
import { cachedPoster, grabFrame, savePoster, type Poster } from "./poster.ts";

export type MediaKind = "video" | "audio";

/** 미리보기 자리 동영상 주소 — 첫 장면(0.1초)에서 멈춘 채 보인다(앞 구간만 받는다) */
export const posterSrc = (src: string) => `${src}#t=0.1`;

export function MediaView({ m }: { m: { kind: MediaKind; src: string; name: string } }) {
  const [play, setPlay] = useState(false);
  const [failed, setFailed] = useState(false);
  // 첫 장면: null = 기억을 살피는 중(아직 동영상을 받지 않는다)
  const [poster, setPoster] = useState<Poster | null>(null);
  useEffect(() => {
    if (m.kind !== "video") return;
    let alive = true;
    cachedPoster(m.src).then(
      (p) => alive && setPoster(p),
      () => alive && setPoster({ kind: "load" }),
    );
    return () => {
      alive = false;
    };
  }, [m.src, m.kind]);
  const name = (
    <span className="nlm-name">
      {m.kind === "video" ? "🎬" : "🎙️"} {m.name}
    </span>
  );
  const open = (
    <a className="nlm-drive" href={m.src} target="_blank" rel="noreferrer">
      새 창에서 열기 <Icon name="external" size={13} />
    </a>
  );
  if (failed)
    return (
      <div className="nlm nlm--off">
        {name}
        <span className="nlm-note">이 브라우저에서 틀 수 없는 형식이에요 — {open}</span>
      </div>
    );
  if (play)
    return (
      <div className="nlm nlm--on">
        {m.kind === "video" ? (
          <video className="nlm-player" controls autoPlay playsInline preload="metadata" src={m.src} onError={() => setFailed(true)} />
        ) : (
          <audio className="nlm-player" controls autoPlay preload="metadata" src={m.src} onError={() => setFailed(true)} />
        )}
        <span className="nlm-row">
          {name}
          {open}
        </span>
      </div>
    );
  return (
    <button type="button" className="nlm nlm--idle" onClick={() => setPlay(true)} aria-label={`${m.name} 재생`}>
      <span className="nlm-thumb">
        {poster?.kind === "image" && <img className="nlm-poster" src={poster.url} alt="" />}
        {poster?.kind === "load" && (
          <video
            className="nlm-poster"
            src={posterSrc(m.src)}
            muted
            playsInline
            preload="metadata"
            tabIndex={-1}
            aria-hidden="true"
            onLoadedData={(e) => {
              const v = e.currentTarget;
              // #t=0.1 로 옮겨 간 뒤의 장면을 담는다(아직이면 옮겨 간 다음에)
              const take = () => void grabFrame(v).then((b) => b && savePoster(m.src, b));
              if (v.seeking) v.addEventListener("seeked", take, { once: true });
              else take();
            }}
            onError={(e) => {
              // 이 브라우저가 못 푸는 형식(MEDIA_ERR_SRC_NOT_SUPPORTED)만 「없음」으로 기억 — 연결 문제는 다음에 다시 해 본다
              if (e.currentTarget.error?.code === 4) void savePoster(m.src, null);
            }}
          />
        )}
        <span className="nlm-play" aria-hidden="true">
          <Icon name="play" size={22} />
        </span>
      </span>
      {name}
    </button>
  );
}

// OTTO 말의 마크다운 조판 — turn.tsx(말)와 say-page.tsx(지면)가 함께 쓴다.
import type { Components } from "react-markdown";
import { safeUrl } from "../otto-chat.ts";

/** 비서가 답에 넣는 카카오톡 사진 주소(core modules/kakaotalk.ts 가 중계) */
const KAKAO_PHOTO = /^\/api\/kakaotalk\/media\/[0-9a-f]{40}$/;

/** OTTO 말 마크다운 → 지면 조판(상자 없음). 링크는 https 만 새 창 */
export const MD: Components = {
  a: ({ href, children }) => {
    const url = safeUrl(href) ?? (href?.startsWith("#/") ? href : null);
    return url ? (
      <a className="otto-says__link" href={url} {...(url.startsWith("https") ? { target: "_blank", rel: "noreferrer" } : {})}>
        {children}
      </a>
    ) : (
      <>{children}</>
    );
  },
  h1: ({ children }) => <p className="otto-says__head">{children}</p>,
  h2: ({ children }) => <p className="otto-says__head">{children}</p>,
  h3: ({ children }) => <p className="otto-says__head">{children}</p>,
  pre: ({ children }) => <pre className="otto-says__code">{children}</pre>,
  // 그림은 숨긴다. 카카오톡 사진(O-76)만 보인다 — core 가 열쇠 모양을 보고 중계하는 같은 주소
  img: ({ src, alt }) =>
    typeof src === "string" && KAKAO_PHOTO.test(src) ? (
      <a className="otto-says__photo" href={src} target="_blank" rel="noreferrer">
        <img src={src} alt={alt ?? ""} loading="lazy" decoding="async" />
      </a>
    ) : null,
};

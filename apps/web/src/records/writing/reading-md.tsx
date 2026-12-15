// 읽기 지면의 마크다운 본문(도구 「유튜브 → 글」 등). 일기 블록(DocBody)은 제목·목록·문단만 알아
// 굵게·인용·표·링크가 날글자로 보였다 → react-markdown + GFM(표·취소선·자동 링크)으로 그린다.
import Markdown, { type Components } from "react-markdown";
import { MD_PLUGINS } from "../../markdown-links.ts";
import { safeUrl } from "../../otto-chat.ts";

function components(imgSrc: (s: string) => string): Components {
  return {
    a: ({ href, children }) => {
      const url = safeUrl(href) ?? (href?.startsWith("#/") ? href : null);
      return url ? (
        <a href={url} {...(url.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
          {children}
        </a>
      ) : (
        <>{children}</>
      );
    },
    img: ({ src, alt }) => (typeof src === "string" && src ? <img src={imgSrc(src)} alt={alt ?? ""} loading="lazy" /> : null),
    // 넓은 표는 지면 폭 안에서 옆으로 밀어 본다(폰 가로 넘침 0)
    table: ({ children }) => (
      <div className="reading-md__table">
        <table>{children}</table>
      </div>
    ),
  };
}

export function ReadingMarkdown({ md, imgSrc = (s) => s }: { md: string; imgSrc?: (src: string) => string }) {
  return (
    <div className="reading-md">
      <Markdown remarkPlugins={MD_PLUGINS} components={components(imgSrc)}>
        {md}
      </Markdown>
    </div>
  );
}

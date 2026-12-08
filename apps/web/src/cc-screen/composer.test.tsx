// 입력창 첨부 목록(사진 썸네일 + 파일 칩)의 실제 마크업과 빼기 버튼, 보낸 뒤 토스트 글.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AttachList, sentPreview, type AttachedFile } from "./composer.tsx";

const file = (id: string, name: string, size: number, mime = "application/pdf"): AttachedFile => ({ id, size, file: { mime, name, data: "JVBERi0=" } });
const files = [file("p1", "설계서.pdf", 2.3 * 1024 * 1024), file("p2", "OTTO Claude Code 화면 입력창 PDF 첨부 상세 설계서 최종본 v3.pdf", 340 * 1024), file("m1", "메모.md", 512, "text/markdown")];
const image = { id: "i1", preview: "data:image/png;base64,AAAA", img: { mime: "image/png" as const, data: "AAAA" } };

/** 요소 나무에서 button 을 모두 찾는다(훅 없는 컴포넌트라 함수로 불러 펼칠 수 있다) */
function buttons(node: ReactNode): ReactElement<{ onClick: () => void; "aria-label": string }>[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<{ children?: ReactNode; onClick: () => void; "aria-label": string }>;
  return [...(el.type === "button" ? [el] : []), ...buttons(el.props.children)];
}

describe("파일 칩(계약 6: 아무 파일)", () => {
  it("확장자 · 이름(길면 가운데 줄임) · 크기 · 빼기 버튼, 사진 썸네일과 함께", () => {
    const html = renderToStaticMarkup(<AttachList images={[image]} files={files} onRemoveImage={() => {}} onRemoveFile={() => {}} />);
    expect(html).toContain('class="ccs-composer__thumb"');
    expect(html.match(/class="ccs-composer__chip"/g)).toHaveLength(3);
    expect(html).toContain('ccs-composer__chip-name">설계서.pdf<');
    expect(html).toContain('ccs-composer__chip-ext" aria-hidden="true">PDF<');
    expect(html).toContain('ccs-composer__chip-ext" aria-hidden="true">MD<');
    expect(html).toContain('ccs-composer__chip-size">2.3MB<');
    expect(html).toContain('ccs-composer__chip-size">340KB<');
    expect(html).toContain('ccs-composer__chip-size">512B<');
    // 긴 이름: 칩에는 줄인 것, 전체 이름은 title 과 빼기 버튼 이름에
    expect(html).toMatch(/ccs-composer__chip-name">OTTO Claude[^<]*…[^<]*v3\.pdf</);
    expect(html).toContain('title="OTTO Claude Code 화면 입력창 PDF 첨부 상세 설계서 최종본 v3.pdf"');
    expect(html).toContain('aria-label="설계서.pdf 빼기"');
    // 파일은 썸네일(img)로 그리지 않는다
    expect(html.match(/<img/g)).toHaveLength(1);
  });

  it("빼기 버튼은 그 칩의 id 로 onRemoveFile, 사진은 onRemoveImage", () => {
    const onRemoveFile = vi.fn();
    const onRemoveImage = vi.fn();
    const bs = buttons(AttachList({ images: [image], files, onRemoveImage, onRemoveFile }));
    expect(bs.map((b) => b.props["aria-label"])).toEqual(["사진 빼기", "설계서.pdf 빼기", `${files[1]!.file.name} 빼기`, "메모.md 빼기"]);
    bs[2]!.props.onClick();
    expect(onRemoveFile).toHaveBeenCalledWith("p2");
    bs[0]!.props.onClick();
    expect(onRemoveImage).toHaveBeenCalledWith("i1");
    expect(onRemoveFile).toHaveBeenCalledTimes(1);
  });

  it("아무것도 없으면 그리지 않는다", () => {
    expect(renderToStaticMarkup(<AttachList images={[]} files={[]} onRemoveImage={() => {}} onRemoveFile={() => {}} />)).toBe("");
  });
});

describe("보낸 뒤 토스트 본문", () => {
  it("글 앞 60자(넘으면 …) · 첨부 수", () => {
    expect(sentPreview("짧은  지시\n둘째 줄", 0)).toBe("짧은 지시 둘째 줄");
    expect(sentPreview("가".repeat(70), 2)).toBe(`${"가".repeat(60)}…, 첨부 2개`);
    expect(sentPreview("", 1)).toBe("첨부 1개");
  });
});

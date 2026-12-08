// OTTO U47: 모모 apps/web/src/nanalog/lib/doc/blocks.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import { driveFileId, mediaOf, parseDoc, textBlock } from './blocks.ts';

describe('사진의 드라이브 원본', () => {
  it('넣을 때 쓴 주소에서 파일 id 를 읽는다', () => {
    expect(driveFileId('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjK_lm-no')).toBe('1AbCdEfGhIjK_lm-no');
    expect(driveFileId('https://drive.google.com/file/d/1AbCdEfGhIjK/view')).toBe('1AbCdEfGhIjK');
    expect(driveFileId('https://example.com/a.jpg?id=1AbCdEfGhIjK')).toBeNull();
    expect(driveFileId(undefined)).toBeNull();
  });
  it('사진 문단은 미리보기 주소와 원본 파일을 함께 든다', () => {
    const doc = {
      revisionId: 'r',
      title: 't',
      inlineObjects: {
        a: { inlineObjectProperties: { embeddedObject: { imageProperties: { contentUri: 'https://docs.google.com/docs-images-rt/x?key=k', sourceUri: 'https://drive.google.com/uc?export=download&id=1FileIdFileId' } } } },
        b: { inlineObjectProperties: { embeddedObject: { imageProperties: { contentUri: 'https://lh7-rt.googleusercontent.com/y' } } } },
      },
      body: {
        content: [
          { startIndex: 1, endIndex: 3, paragraph: { elements: [{ inlineObjectElement: { inlineObjectId: 'a' } }, { textRun: { content: '\n' } }] } },
          { startIndex: 3, endIndex: 5, paragraph: { elements: [{ inlineObjectElement: { inlineObjectId: 'b' } }, { textRun: { content: '\n' } }] } },
        ],
      },
    };
    const [a, b] = parseDoc(doc).blocks.map((p) => p.block);
    expect(a).toEqual({ kind: 'image', objectId: 'a', uri: 'https://docs.google.com/docs-images-rt/x?key=k', file: '1FileIdFileId' });
    expect(b).toEqual({ kind: 'image', objectId: 'b', uri: 'https://lh7-rt.googleusercontent.com/y' });
  });
});

describe('첨부 동영상·녹음 줄', () => {
  const linked = {
    revisionId: 'r',
    title: 't',
    body: {
      content: [
        {
          startIndex: 1,
          endIndex: 18,
          paragraph: { elements: [{ textRun: { content: '🎬 IMG_5091.mov', textStyle: { link: { url: 'https://drive.google.com/file/d/1VideoFileId/view' } } } }, { textRun: { content: '\n' } }] },
        },
      ],
    },
  };
  it('글에 걸린 링크를 문단과 함께 읽는다', () => {
    expect(parseDoc(linked).blocks[0].block).toEqual({ kind: 'text', text: '🎬 IMG_5091.mov', style: 'NORMAL_TEXT', bullet: false, link: 'https://drive.google.com/file/d/1VideoFileId/view' });
  });
  it('옛 앱에서 옮긴 링크 줄 → 동영상', () => {
    expect(mediaOf(parseDoc(linked).blocks[0].block)).toEqual({ kind: 'video', file: '1VideoFileId', name: 'IMG_5091.mov' });
  });
  it('나날이가 넣은 "📎 이름 주소" 줄 → 녹음·동영상', () => {
    expect(mediaOf(textBlock('📎 회의 녹음.m4a https://drive.google.com/file/d/1AudioFileId/view'))).toEqual({ kind: 'audio', file: '1AudioFileId', name: '회의 녹음.m4a' });
    expect(mediaOf(textBlock('📎 clip.MP4 https://drive.google.com/file/d/1VideoFileId/view'))?.kind).toBe('video');
  });
  it('동영상·소리가 아니거나 드라이브 파일이 아니면 아니다', () => {
    expect(mediaOf(textBlock('📎 표.pdf https://drive.google.com/file/d/1PdfFileIdX/view'))).toBeNull();
    expect(mediaOf({ kind: 'text', text: '🎬 a.mov', style: 'NORMAL_TEXT', bullet: false, link: 'https://example.com/a.mov' })).toBeNull();
    expect(mediaOf(textBlock('오늘 찍은 a.mov 는 나중에'))).toBeNull();
  });
});

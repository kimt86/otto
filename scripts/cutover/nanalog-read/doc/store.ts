// OTTO U47 어댑터 — 모모 nanalog/lib/doc/store.ts 자리에 둔다. 복사한 파일이 아니다.
// 원본은 본문 문서를 구글에 읽고 쓰는 저장소(gapi·드라이브)라 가져오기에는 필요 없고, 복사한 spec 들이 타입 DocHome 만 import 한다.
// 그래서 타입 하나만 원본과 같은 모양으로 둔다(값 export 없음 — 가져오기는 구글을 scripts/cutover/google-records/source.ts 로만 부른다).

/** 본문들이 사는 곳(원본 doc/store.ts 의 DocHome 과 같은 모양) */
export interface DocHome {
  key: string;
  path: [name: string, prop: string][];
}

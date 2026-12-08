// 부품 견본 지면(#/design)을 열어도 되나: 시험 모드는 늘 127.0.0.1 에 묶인다
// (core: OTTO_ACCESS=off 는 바인드 127.0.0.1 + OTTO_TEST_MODE=1 에서만). 운영 주소에서는 열리지 않는다.
export function galleryAllowed(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

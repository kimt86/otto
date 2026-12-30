// 터미널 화면 연결(term/socket.ts)이 쓰는 주소와 프레임 한도.

/** 붙여넣기 한 프레임 한도(core 는 MAX_SHELL_INPUT 글자로 다시 나눈다) */
export const INPUT_CHUNK = 30_000;

export function wsUrl(path: string, loc: Pick<Location, "protocol" | "host"> = location): string {
  return `${loc.protocol === "https:" ? "wss:" : "ws:"}//${loc.host}${path}`;
}

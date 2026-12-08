// 임시(U05 에서 모모 connectors/google 전체로 바꾼다): core 비밀 저장소가 쓰는 인터페이스만 먼저 둔다.
/** 비밀값 저장소. core 는 Keychain 구현을, 시험은 메모리 구현을 넣는다. */
export interface SecretStore {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

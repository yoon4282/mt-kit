/**
 * 4자리 PIN 해시. 전광판 저장소에 PIN 원문을 남기지 않기 위한 용도 (닉네임 도용 방지 수준의 가벼운 보호).
 * salt 로 참가자 ID 를 섞어 같은 PIN 이 같은 해시가 되지 않게 함.
 */
export const isValidPin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4}$/.test(pin);

export function hashPin(pin: string, salt: string): string {
  // FNV-1a 32bit ×2 (서로 다른 시드) → 16자리 hex
  const run = (seed: number) => {
    let h = seed;
    const str = `${salt}|${pin}|mtkit`;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return run(2166136261) + run(0x9747b28c);
}
